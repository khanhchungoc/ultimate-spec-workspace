import test from 'node:test';
import assert from 'node:assert/strict';
import { createExternalChangeTracker, isChatEditingDiffScheme } from '../src/chatDiffIntercept.ts';

test('isChatEditingDiffScheme matches AI chat diff schemes and ignores git/file diffs', () => {
  assert.equal(isChatEditingDiffScheme('chat-editing-snapshot-text-model'), true);
  assert.equal(isChatEditingDiffScheme('chat-editing-text-model'), true);
  assert.equal(isChatEditingDiffScheme('CHAT-EDITING-CUSTOM'), true);
  assert.equal(isChatEditingDiffScheme('vscode-chat-code-block'), true);

  assert.equal(isChatEditingDiffScheme('git'), false);
  assert.equal(isChatEditingDiffScheme('file'), false);
  assert.equal(isChatEditingDiffScheme('untitled'), false);
  assert.equal(isChatEditingDiffScheme(''), false);
  assert.equal(isChatEditingDiffScheme(undefined), false);
});

test('createExternalChangeTracker marks, consumes once, clears on save, and expires', () => {
  const tracker = createExternalChangeTracker(1000);
  const key = 'c:\\repo\\glossary.md';

  assert.equal(tracker.has(key, 100), false);
  assert.equal(tracker.consume(key, 100), false);

  tracker.markChanged(key, 100);
  assert.equal(tracker.has(key, 500), true);
  assert.equal(tracker.consume(key, 500), true);
  // Consuming removes the mark so subsequent normal re-opens stay regular.
  assert.equal(tracker.has(key, 500), false);
  assert.equal(tracker.consume(key, 500), false);

  // Own save clears pending external change mark.
  tracker.markChanged(key, 600);
  tracker.clear(key);
  assert.equal(tracker.consume(key, 700), false);

  // Stale marks expire after TTL.
  tracker.markChanged(key, 1000);
  assert.equal(tracker.has(key, 2001), false);
  assert.equal(tracker.consume(key, 2001), false);
});
