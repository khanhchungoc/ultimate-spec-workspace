import test from 'node:test';
import assert from 'node:assert/strict';
import type { FileTreeNode } from '../src/adapter.ts';
import { compactSingleChildDirs, filterTreeByGitChanges, formatCompactMtime, gitStatusToMarkerKind, sortTreeNodes } from '../src/ui/fileTreeFilter.ts';
import { isLikelyMediaFolder } from '../src/ui/gitSetupDialog.ts';

test('gitStatusToMarkerKind maps all GitChangeStatus values', () => {
  assert.equal(gitStatusToMarkerKind('conflicted'), 'conflicted');
  assert.equal(gitStatusToMarkerKind('added'), 'created');
  assert.equal(gitStatusToMarkerKind('untracked'), 'created');
  assert.equal(gitStatusToMarkerKind('deleted'), 'deleted');
  assert.equal(gitStatusToMarkerKind('modified'), 'changed');
});

test('filterTreeByGitChanges keeps only changed files and their ancestor folders', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [
        { name: 'a.md', path: 'specs/a.md', kind: 'file' },
        { name: 'b.md', path: 'specs/b.md', kind: 'file' },
      ],
    },
    {
      name: 'empty-dir',
      path: 'empty-dir',
      kind: 'dir',
      children: [{ name: 'c.md', path: 'empty-dir/c.md', kind: 'file' }],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  const filtered = filterTreeByGitChanges(tree, new Set(['specs/b.md', 'README.md']));
  assert.deepEqual(filtered, [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [{ name: 'b.md', path: 'specs/b.md', kind: 'file' }],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ]);
});

test('sortTreeNodes orders by updated time descending including folder newest descendant', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'older-dir',
      path: 'older-dir',
      kind: 'dir',
      children: [{ name: 'old.md', path: 'older-dir/old.md', kind: 'file' }],
    },
    {
      name: 'newer-dir',
      path: 'newer-dir',
      kind: 'dir',
      children: [
        { name: 'mid.md', path: 'newer-dir/mid.md', kind: 'file' },
        { name: 'hot.md', path: 'newer-dir/hot.md', kind: 'file' },
      ],
    },
    { name: 'root-recent.md', path: 'root-recent.md', kind: 'file' },
  ];

  const mtimes = new Map<string, number>([
    ['older-dir/old.md', 100],
    ['newer-dir/mid.md', 200],
    ['newer-dir/hot.md', 500],
    ['root-recent.md', 300],
  ]);

  const sorted = sortTreeNodes(tree, 'updated', mtimes);
  assert.deepEqual(
    sorted.map((n) => n.path),
    ['newer-dir', 'root-recent.md', 'older-dir']
  );
  assert.deepEqual(
    sorted[0].children?.map((n) => n.path),
    ['newer-dir/hot.md', 'newer-dir/mid.md']
  );
});

test('isLikelyMediaFolder identifies raw photo/media folders vs spec folders', () => {
  assert.equal(isLikelyMediaFolder('photos'), true);
  assert.equal(isLikelyMediaFolder('Images'), true);
  assert.equal(isLikelyMediaFolder('workspace/assets'), true);
  assert.equal(isLikelyMediaFolder('specs'), false);
  assert.equal(isLikelyMediaFolder('requirements'), false);
});

test('filterTreeByGitChanges prunes deep unrelated branches and handles empty inputs', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'a',
      path: 'a',
      kind: 'dir',
      children: [
        {
          name: 'b',
          path: 'a/b',
          kind: 'dir',
          children: [{ name: 'target.md', path: 'a/b/target.md', kind: 'file' }],
        },
        {
          name: 'other',
          path: 'a/other',
          kind: 'dir',
          children: [{ name: 'skip.md', path: 'a/other/skip.md', kind: 'file' }],
        },
      ],
    },
  ];
  assert.deepEqual(filterTreeByGitChanges(tree, new Set()), []);
  assert.deepEqual(filterTreeByGitChanges([], new Set(['a/b/target.md'])), []);
  assert.deepEqual(filterTreeByGitChanges(tree, new Set(['a/b/target.md'])), [
    {
      name: 'a',
      path: 'a',
      kind: 'dir',
      children: [
        {
          name: 'b',
          path: 'a/b',
          kind: 'dir',
          children: [{ name: 'target.md', path: 'a/b/target.md', kind: 'file' }],
        },
      ],
    },
  ]);
});

test('formatCompactMtime formats recent, relative, and older dates', () => {
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  assert.equal(formatCompactMtime(0, now), '');
  assert.equal(formatCompactMtime(now - 20_000, now), 'just now');
  assert.equal(formatCompactMtime(now - 15 * 60_000, now), '15m ago');
  assert.equal(formatCompactMtime(now - 3 * 3600_000, now), '3h ago');
  assert.equal(formatCompactMtime(now - 26 * 3600_000, now), 'yesterday');
  assert.equal(formatCompactMtime(now - 4 * 86_400_000, now), '4d ago');
  assert.equal(formatCompactMtime(Date.UTC(2026, 10, 2, 12, 0, 0), now), 'Nov 2');
  assert.equal(formatCompactMtime(Date.UTC(2025, 10, 2, 12, 0, 0), now), 'Nov 2, 2025');
});

test('compactSingleChildDirs collapses single-child folder chains into one row', () => {
  const tree: FileTreeNode[] = [
    {
      name: '.workspace',
      path: '.workspace',
      kind: 'dir',
      children: [
        {
          name: 'main-work-stream',
          path: '.workspace/main-work-stream',
          kind: 'dir',
          children: [
            {
              name: 'wbs',
              path: '.workspace/main-work-stream/wbs',
              kind: 'dir',
              children: [
                { name: '1.0.md', path: '.workspace/main-work-stream/wbs/1.0.md', kind: 'file' },
                { name: '2.0.md', path: '.workspace/main-work-stream/wbs/2.0.md', kind: 'file' },
              ],
            },
          ],
        },
      ],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ];

  assert.deepEqual(compactSingleChildDirs(tree), [
    {
      name: '.workspace/main-work-stream/wbs',
      path: '.workspace/main-work-stream/wbs',
      kind: 'dir',
      children: [
        { name: '1.0.md', path: '.workspace/main-work-stream/wbs/1.0.md', kind: 'file' },
        { name: '2.0.md', path: '.workspace/main-work-stream/wbs/2.0.md', kind: 'file' },
      ],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' },
  ]);
});

test('compactSingleChildDirs stops at branches and symlinks but compacts nested single chains', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'a',
      path: 'a',
      kind: 'dir',
      children: [
        { name: 'root.md', path: 'a/root.md', kind: 'file' },
        {
          name: 'b',
          path: 'a/b',
          kind: 'dir',
          children: [
            {
              name: 'c',
              path: 'a/b/c',
              kind: 'dir',
              children: [{ name: 'leaf.md', path: 'a/b/c/leaf.md', kind: 'file' }],
            },
          ],
        },
      ],
    },
    {
      name: 'link-dir',
      path: 'link-dir',
      kind: 'dir',
      symlink: true,
      children: [
        {
          name: 'inner',
          path: 'link-dir/inner',
          kind: 'dir',
          children: [{ name: 'x.md', path: 'link-dir/inner/x.md', kind: 'file' }],
        },
      ],
    },
  ];

  const compacted = compactSingleChildDirs(tree);
  assert.equal(compacted[0].name, 'a');
  assert.equal(compacted[0].children?.[1].name, 'b/c');
  assert.equal(compacted[0].children?.[1].path, 'a/b/c');
  assert.equal(compacted[1].name, 'link-dir');
  assert.equal(compacted[1].children?.[0].name, 'inner');
});
