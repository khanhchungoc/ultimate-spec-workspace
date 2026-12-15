import test from 'node:test';
import assert from 'node:assert/strict';
import type { FileTreeNode } from '../src/adapter.ts';
import {
  compactSingleChildDirs,
  filterTreeByGitChanges,
  formatCompactMtime,
  gitStatusToMarkerKind,
  groupGitChangesByRepo,
  sortTreeNodes,
  unwrapRepoRootNodes,
} from '../src/ui/fileTreeFilter.ts';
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

test('groupGitChangesByRepo groups changes per repo in sorted order and separates conflicts', () => {
  const groups = groupGitChangesByRepo([
    { path: 'web/src/a.md', status: 'modified', staged: false, repoRoot: '/repos/web', repoName: 'web' },
    { path: 'api/spec.md', status: 'conflicted', staged: false, repoRoot: '/repos/api', repoName: 'api' },
    { path: 'api/readme.md', status: 'untracked', staged: false, repoRoot: '/repos/api', repoName: 'api' },
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].repoName, 'api');
  assert.equal(groups[0].totalCount, 2);
  assert.deepEqual([...groups[0].conflictPaths], ['api/spec.md']);
  assert.deepEqual([...groups[0].normalPaths], ['api/readme.md']);

  assert.equal(groups[1].repoName, 'web');
  assert.equal(groups[1].totalCount, 1);
  assert.deepEqual([...groups[1].conflictPaths], []);
  assert.deepEqual([...groups[1].normalPaths], ['web/src/a.md']);
});

test('groupGitChangesByRepo derives fallback repoName from repoRoot and handles ungrouped changes', () => {
  const groups = groupGitChangesByRepo([
    { path: 'a.md', status: 'modified', staged: false, repoRoot: '/work/my-repo' },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].repoName, 'my-repo');

  const ungrouped = groupGitChangesByRepo([
    { path: 'a.md', status: 'modified', staged: false },
  ]);
  assert.equal(ungrouped.length, 1);
  assert.equal(ungrouped[0].repoRoot, '');
  assert.equal(ungrouped[0].repoName, '');
});

test('unwrapRepoRootNodes strips redundant leading repo folders while preserving file paths', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'backend',
      path: 'backend',
      kind: 'dir',
      children: [
        {
          name: 'docs',
          path: 'backend/docs',
          kind: 'dir',
          children: [{ name: 'api.md', path: 'backend/docs/api.md', kind: 'file' }],
        },
      ],
    },
  ];

  const unwrapped = unwrapRepoRootNodes(tree, 'backend');
  assert.equal(unwrapped.length, 1);
  assert.equal(unwrapped[0].name, 'docs');
  assert.equal(unwrapped[0].path, 'backend/docs');
  assert.equal(unwrapped[0].children?.[0].path, 'backend/docs/api.md');

  // Does not unwrap when folder name does not match repoName.
  assert.deepEqual(unwrapRepoRootNodes(tree, 'frontend'), tree);
});

test('filterTreeBySearchQuery matches folders, paths, and fuzzy queries and caps large results', async () => {
  const { filterTreeBySearchQuery } = await import('../src/ui/fileTreeFilter.ts');
  const tree: FileTreeNode[] = [
    {
      name: 'docs',
      path: 'docs',
      kind: 'dir',
      children: [
        { name: 'guide.md', path: 'docs/guide.md', kind: 'file' },
        { name: 'password-rules.md', path: 'docs/password-rules.md', kind: 'file' },
      ],
    },
    {
      name: 'notes',
      path: 'notes',
      kind: 'dir',
      children: [{ name: 'index.md', path: 'notes/index.md', kind: 'file' }],
    },
  ];

  // Plain word matches folder by name without matching files inside by ancestor path
  const byDir = filterTreeBySearchQuery(tree, 'docs');
  assert.equal(byDir.totalMatches, 1);
  assert.equal(byDir.matchedDirs.has('docs'), true);
  assert.equal(byDir.nodes.length, 1);
  assert.equal(byDir.nodes[0].path, 'docs');
  assert.deepEqual(byDir.nodes[0].children, []);

  // Slash switches to path-aware matching
  const byPath = filterTreeBySearchQuery(tree, 'docs/guide');
  assert.equal(byPath.totalMatches, 1);
  assert.equal(byPath.matchedFiles.has('docs/guide.md'), true);
  assert.equal(byPath.matchedDirs.has('docs'), false);
  assert.equal(byPath.nodes[0].children?.[0].path, 'docs/guide.md');

  // Fuzzy subsequence matches filenames across nested folders
  const byFuzzy = filterTreeBySearchQuery(tree, 'pwrule');
  assert.equal(byFuzzy.totalMatches, 1);
  assert.equal(byFuzzy.matchedFiles.has('docs/password-rules.md'), true);

  // Large result sets cap to maxMatches ranked by highest score
  const many: FileTreeNode[] = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir',
      children: [
        ...Array.from({ length: 80 }, (_, i) => ({
          name: `other-item-${i}.md`,
          path: `specs/other-item-${i}.md`,
          kind: 'file' as const,
        })),
        { name: 'item.md', path: 'specs/item.md', kind: 'file' as const },
      ],
    },
  ];
  const capped = filterTreeBySearchQuery(many, 'item', 5);
  assert.equal(capped.totalMatches, 81);
  assert.equal(capped.shownMatches, 5);
  assert.equal(capped.capped, true);
  assert.equal(capped.matchedFiles.has('specs/item.md'), true);
});

