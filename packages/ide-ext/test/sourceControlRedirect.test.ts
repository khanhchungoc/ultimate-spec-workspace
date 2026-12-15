import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSourceControlRedirectTracker,
  isGitUriScheme,
  resolveGitUriTargetPath,
} from '../src/sourceControlRedirect.ts';

test('isGitUriScheme matches only the git URI scheme', () => {
  assert.equal(isGitUriScheme('git'), true);
  assert.equal(isGitUriScheme('GIT'), true);
  assert.equal(isGitUriScheme('file'), false);
  assert.equal(isGitUriScheme('chat-editing-snapshot-text-model'), false);
  assert.equal(isGitUriScheme(''), false);
  assert.equal(isGitUriScheme(undefined), false);
  assert.equal(isGitUriScheme(null), false);
});

test('resolveGitUriTargetPath prefers query.path and falls back to fsPath', () => {
  assert.equal(
    resolveGitUriTargetPath({
      fsPath: '/repo/old.md',
      query: JSON.stringify({ path: '/repo/spec.md', ref: '~' }),
    }),
    '/repo/spec.md'
  );
  assert.equal(
    resolveGitUriTargetPath({
      fsPath: 'C:\\repo\\spec.md',
      query: JSON.stringify({ path: 'C:\\repo\\spec.md', ref: 'HEAD' }),
    }),
    'C:\\repo\\spec.md'
  );
  assert.equal(
    resolveGitUriTargetPath({ fsPath: '/repo/spec.md', query: 'not-json' }),
    '/repo/spec.md'
  );
  assert.equal(
    resolveGitUriTargetPath({ fsPath: '/repo/spec.md', query: JSON.stringify({ path: '   ', ref: '~' }) }),
    '/repo/spec.md'
  );
  assert.equal(
    resolveGitUriTargetPath({ fsPath: '/repo/spec.md' }),
    '/repo/spec.md'
  );
});

test('source control redirect tracker deduplicates diff closes and consumes target opens once', () => {
  const tracker = createSourceControlRedirectTracker(1000);
  const key = '/repo/spec.md';

  // First git: side starts closing the broken side-by-side diff.
  assert.equal(tracker.beginClosingDiff(key, 100), true);
  assert.equal(tracker.isClosingDiff(key, 110), true);

  // Second git: side (staged diff) or sibling file: side sees closingDiff and deduplicates.
  assert.equal(tracker.beginClosingDiff(key, 120), false);
  assert.equal(tracker.isClosingDiff(key, 120), true);

  // Transition to opening the real Spec Explorer tab.
  tracker.beginOpeningTarget(key, 200);
  assert.equal(tracker.isClosingDiff(key, 210), false);
  assert.equal(tracker.consumeOpeningTarget(key, 220), true);

  // Consuming clears the marker so later opens behave normally.
  assert.equal(tracker.consumeOpeningTarget(key, 230), false);
});

test('source control redirect tracker expires stale entries and supports explicit clear', () => {
  const tracker = createSourceControlRedirectTracker(500);
  const key = '/repo/spec.md';

  assert.equal(tracker.beginClosingDiff(key, 100), true);
  assert.equal(tracker.isClosingDiff(key, 601), false);
  // After expiry, a new Source Control click can start cleanly.
  assert.equal(tracker.beginClosingDiff(key, 602), true);

  tracker.beginOpeningTarget(key, 700);
  assert.equal(tracker.consumeOpeningTarget(key, 1201), false);

  tracker.beginOpeningTarget(key, 1300);
  tracker.clear(key);
  assert.equal(tracker.consumeOpeningTarget(key, 1310), false);
});
