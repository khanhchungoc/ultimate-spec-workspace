import test from 'node:test';
import assert from 'node:assert/strict';
import { UPDATING_WINDOW_MS, createFileActivityTracker } from '../src/ui/fileActivity.ts';

test('file activity: updating only within the window after the last write', () => {
  let t = 1000;
  const tracker = createFileActivityTracker(() => t);
  assert.equal(tracker.isUpdating('a.md'), false);
  tracker.record('a.md', 'a.md');
  assert.equal(tracker.isUpdating('a.md'), true);
  t += UPDATING_WINDOW_MS - 1;
  assert.equal(tracker.isUpdating('a.md'), true);
  tracker.record('a.md', 'a.md'); // a burst of writes extends the window
  t += UPDATING_WINDOW_MS - 1;
  assert.equal(tracker.isUpdating('a.md'), true);
  t += 1;
  assert.equal(tracker.isUpdating('a.md'), false);
});

test('file activity: files changed while not open stay flagged until opened', () => {
  const tracker = createFileActivityTracker(() => 0);
  tracker.record('open.md', 'open.md');
  tracker.record('other.md', 'open.md');
  assert.equal(tracker.hasUnseenChange('open.md'), false);
  assert.equal(tracker.hasUnseenChange('other.md'), true);
  tracker.markSeen('other.md');
  assert.equal(tracker.hasUnseenChange('other.md'), false);
});

test('file activity: folders reflect changes to files inside them', () => {
  let t = 0;
  const tracker = createFileActivityTracker(() => t);
  tracker.record('docs/api/spec.md', 'readme.md');
  assert.equal(tracker.isUpdatingUnder('docs'), true);
  assert.equal(tracker.isUpdatingUnder('docs/api'), true);
  assert.equal(tracker.isUpdatingUnder('doc'), false); // prefix of a name, not a folder
  t += UPDATING_WINDOW_MS;
  assert.equal(tracker.isUpdatingUnder('docs'), false);
  assert.equal(tracker.hasUnseenChangeUnder('docs'), true);
  tracker.markSeen('docs/api/spec.md');
  assert.equal(tracker.hasUnseenChangeUnder('docs'), false);
});
