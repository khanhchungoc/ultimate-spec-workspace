import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UPDATING_WINDOW_MS,
  createFileActivityTracker,
  mergeDeletedFiles,
} from '../src/ui/fileActivity.ts';
import type { FileTreeNode } from '../src/adapter.ts';

test('file activity: updating only within the window after the last event', () => {
  let t = 1000;
  const tracker = createFileActivityTracker(() => t);
  assert.equal(tracker.isUpdating('a.md'), false);
  tracker.record('a.md', 'a.md');
  assert.equal(tracker.isUpdating('a.md'), true);
  t += UPDATING_WINDOW_MS - 1;
  tracker.record('a.md', 'a.md'); // a burst of writes extends the window
  t += UPDATING_WINDOW_MS - 1;
  assert.equal(tracker.isUpdating('a.md'), true);
  t += 1;
  assert.equal(tracker.isUpdating('a.md'), false);
});

test('file activity: the open file is marked only while updating', () => {
  let t = 0;
  const tracker = createFileActivityTracker(() => t);
  tracker.record('open.md', 'open.md');
  assert.deepEqual(tracker.stateOf('open.md'), { kind: 'changed', updating: true });
  t += UPDATING_WINDOW_MS;
  assert.equal(tracker.stateOf('open.md'), null);
});

test('file activity: other files keep their marker until opened', () => {
  let t = 0;
  const tracker = createFileActivityTracker(() => t);
  tracker.record('other.md', 'open.md');
  t += UPDATING_WINDOW_MS;
  assert.deepEqual(tracker.stateOf('other.md'), { kind: 'changed', updating: false });
  tracker.markSeen('other.md');
  assert.equal(tracker.stateOf('other.md'), null);
});

test('file activity: kinds merge so delete-and-recreate reads as updated', () => {
  const tracker = createFileActivityTracker(() => 0);
  tracker.record('new.md', '', 'created');
  tracker.record('new.md', '', 'changed');
  assert.equal(tracker.stateOf('new.md')?.kind, 'created');

  tracker.record('saved.md', '', 'deleted');
  tracker.record('saved.md', '', 'created');
  assert.equal(tracker.stateOf('saved.md')?.kind, 'changed');

  tracker.record('gone.md', '', 'deleted');
  assert.equal(tracker.stateOf('gone.md')?.kind, 'deleted');
  assert.deepEqual(tracker.deletedPaths(), ['gone.md']);

  tracker.record('temp.md', '', 'created');
  tracker.record('temp.md', '', 'deleted'); // came and went: no trace
  assert.equal(tracker.stateOf('temp.md'), null);
});

test('file activity: folders reflect files inside them', () => {
  let t = 0;
  const tracker = createFileActivityTracker(() => t);
  tracker.record('docs/api/spec.md', 'readme.md');
  assert.deepEqual(tracker.stateUnder('docs'), { updating: true });
  assert.deepEqual(tracker.stateUnder('docs/api'), { updating: true });
  assert.equal(tracker.stateUnder('doc'), null); // prefix of a name, not a folder
  t += UPDATING_WINDOW_MS;
  assert.deepEqual(tracker.stateUnder('docs'), { updating: false });
  tracker.markSeen('docs/api/spec.md');
  assert.equal(tracker.stateUnder('docs'), null);
});

test('mergeDeletedFiles keeps deleted files where they were', () => {
  const tree: FileTreeNode[] = [
    { name: 'docs', path: 'docs', kind: 'dir', children: [{ name: 'a.md', path: 'docs/a.md', kind: 'file' }] },
    { name: 'root.md', path: 'root.md', kind: 'file' },
  ];
  const merged = mergeDeletedFiles(tree, ['docs/b.md', 'gone/dir/c.md', 'docs/a.md']);
  assert.deepEqual(
    merged[0].children?.map((n) => n.path),
    ['docs/a.md', 'docs/b.md'] // a.md exists again, so no duplicate
  );
  assert.equal(merged.at(-1)?.name, 'gone/dir/c.md');
  assert.equal(tree[0].children?.length, 1); // input untouched
});

test('file activity: replayed events keep their original time', () => {
  let t = 100_000;
  const tracker = createFileActivityTracker(() => t);
  tracker.record('old.md', '', 'changed', t - UPDATING_WINDOW_MS); // long finished
  assert.deepEqual(tracker.stateOf('old.md'), { kind: 'changed', updating: false });
  tracker.record('recent.md', '', 'created', t - 1000); // still being written
  assert.deepEqual(tracker.stateOf('recent.md'), { kind: 'created', updating: true });
  t += UPDATING_WINDOW_MS - 1000;
  assert.equal(tracker.isUpdating('recent.md'), false);
  tracker.record('recent.md', '', 'changed', t - 5 * UPDATING_WINDOW_MS); // an older event never rewinds the clock
  assert.equal(tracker.isUpdating('recent.md'), false);
});
