import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAX_TRACKED_PATHS,
  UPDATING_WINDOW_MS,
  collectTreeFilePaths,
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

test('file activity: enforces maxPaths cap by evicting oldest entries', () => {
  assert.equal(DEFAULT_MAX_TRACKED_PATHS, 1000);
  let t = 1000;
  const tracker = createFileActivityTracker(() => t, 3);

  tracker.record('a.md', '', 'changed', 100);
  tracker.record('b.md', '', 'changed', 200);
  tracker.record('c.md', '', 'changed', 200);
  assert.equal(tracker.size(), 3);

  // Adding a 4th evicts 'a.md' (smallest timestamp: 100)
  tracker.record('d.md', '', 'changed', 300);
  assert.equal(tracker.size(), 3);
  assert.equal(tracker.stateOf('a.md'), null);
  assert.notEqual(tracker.stateOf('b.md'), null);
  assert.notEqual(tracker.stateOf('c.md'), null);
  assert.notEqual(tracker.stateOf('d.md'), null);

  // Adding a 5th breaks tie (b.md vs c.md, both at 200) by insertion order: evicts 'b.md'
  tracker.record('e.md', '', 'changed', 400);
  assert.equal(tracker.size(), 3);
  assert.equal(tracker.stateOf('b.md'), null);
  assert.notEqual(tracker.stateOf('c.md'), null);
  assert.notEqual(tracker.stateOf('d.md'), null);
  assert.notEqual(tracker.stateOf('e.md'), null);
});

test('file activity: prune removes vanished, stale-seen, and reappeared deleted entries', () => {
  let t = 1000;
  const tracker = createFileActivityTracker(() => t);

  tracker.record('keep.md', 'active.md', 'changed'); // unseen, exists
  tracker.record('vanished.md', 'active.md', 'changed'); // unseen, missing from tree
  tracker.record('active.md', 'active.md', 'changed'); // seen, will stop updating
  tracker.record('ghost.md', 'active.md', 'deleted'); // unseen deleted ghost
  tracker.record('reappeared.md', 'active.md', 'deleted'); // deleted, then reappears in tree
  tracker.record('dismissed-ghost.md', 'active.md', 'deleted'); // deleted, seen while updating

  tracker.markSeen('dismissed-ghost.md');
  t += UPDATING_WINDOW_MS; // window expires for all entries

  const existing = new Set(['keep.md', 'active.md', 'reappeared.md']);
  assert.equal(tracker.prune(existing), true);

  // Preserved: existing unseen file + unseen deleted ghost not in tree
  assert.deepEqual(tracker.stateOf('keep.md'), { kind: 'changed', updating: false });
  assert.deepEqual(tracker.stateOf('ghost.md'), { kind: 'deleted', updating: false });
  assert.deepEqual(tracker.deletedPaths(), ['ghost.md']);

  // Removed: vanished non-deleted, active seen+expired, reappeared deleted, dismissed+expired deleted
  assert.equal(tracker.stateOf('vanished.md'), null);
  assert.equal(tracker.stateOf('active.md'), null);
  assert.equal(tracker.stateOf('reappeared.md'), null);
  assert.equal(tracker.stateOf('dismissed-ghost.md'), null);
  assert.equal(tracker.size(), 2);

  // Pruning again with nothing to remove returns false
  assert.equal(tracker.prune(existing), false);
});

test('collectTreeFilePaths collects all file paths recursively', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir',
      children: [
        { name: 'a.md', path: 'docs/a.md', kind: 'file' },
        {
          name: 'sub',
          path: 'docs/sub',
          kind: 'dir',
          children: [{ name: 'b.md', path: 'docs/sub/b.md', kind: 'file' }],
        },
      ],
    },
    { name: 'empty', path: 'empty', kind: 'dir' },
    { name: 'root.md', path: 'root.md', kind: 'file' },
  ];

  const paths = collectTreeFilePaths(tree);
  assert.deepEqual([...paths].sort(), ['docs/a.md', 'docs/sub/b.md', 'root.md']);
  assert.equal(collectTreeFilePaths([]).size, 0);
});

test('doesChangeAffectVisibleTree checks root, expanded folders, and active filter', async () => {
  const { doesChangeAffectVisibleTree } = await import('../src/ui/fileBrowser.ts');
  const expanded = new Set(['docs', 'docs/specs']);

  assert.equal(doesChangeAffectVisibleTree([''], expanded, ''), true);
  assert.equal(doesChangeAffectVisibleTree(['docs'], expanded, ''), true);
  assert.equal(doesChangeAffectVisibleTree(['collapsed/sub'], expanded, ''), false);
  assert.equal(doesChangeAffectVisibleTree(['collapsed/sub', 'docs/specs'], expanded, ''), true);
  assert.equal(doesChangeAffectVisibleTree(['collapsed/sub'], expanded, 'spec'), true);
  assert.equal(doesChangeAffectVisibleTree(['collapsed/sub'], expanded, '   '), false);
  assert.equal(doesChangeAffectVisibleTree([], expanded, ''), false);
});

test('external rename or move suppresses deleted ghost row in both event orders', () => {
  let t = 10_000;
  const tracker = createFileActivityTracker(() => t);

  // Delete then create in same folder (e.g. AI adds numeric prefix)
  tracker.record('specs/in-life-advances.md', 'active.md', 'deleted');
  t += 50;
  tracker.record('specs/8.0-in-life-advances.md', 'active.md', 'created');
  assert.deepEqual(tracker.deletedPaths(), []);
  assert.equal(tracker.stateOf('specs/in-life-advances.md'), null);
  assert.deepEqual(tracker.stateOf('specs/8.0-in-life-advances.md'), { kind: 'created', updating: true });

  // Create then delete across folders (file moved to another folder)
  t += 3000;
  tracker.record('archive/repayments.md', 'active.md', 'created');
  t += 80;
  tracker.record('specs/repayments.md', 'active.md', 'deleted');
  assert.deepEqual(tracker.deletedPaths(), []);
  assert.equal(tracker.stateOf('specs/repayments.md'), null);
  assert.deepEqual(tracker.stateOf('archive/repayments.md'), { kind: 'created', updating: true });

  // Genuine delete with no matching create within the rename window still shows as deleted
  t += 3000;
  tracker.record('specs/removed.md', 'active.md', 'deleted');
  t += 2500;
  tracker.record('specs/unrelated.md', 'active.md', 'created');
  assert.deepEqual(tracker.deletedPaths(), ['specs/removed.md']);
  assert.deepEqual(tracker.stateOf('specs/removed.md'), { kind: 'deleted', updating: true });
});

