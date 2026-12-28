import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  areFileTreesEqual,
  clearPersistedWorkspaceIndex,
  loadPersistedWorkspaceIndex,
  savePersistedWorkspaceIndex,
  type PersistedWorkspaceIndex,
} from '../src/workspaceTreeIndex.ts';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws-tree-index-'));
}

test('savePersistedWorkspaceIndex and loadPersistedWorkspaceIndex round-trip single and multi-root snapshots', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'nested', 'workspace-tree-cache.json');

  const data: PersistedWorkspaceIndex = {
    version: 2,
    roots: [
      {
        rootPath: '/repo/a',
        prefix: 'a',
        ignoredDirs: ['node_modules', 'dist'],
        tree: [
          { kind: 'dir', name: 'docs', path: 'a/docs', children: [{ kind: 'file', name: 'spec.md', path: 'a/docs/spec.md' }] },
          { kind: 'dir', name: 'dist', path: 'a/dist', children: [], lazy: true },
        ],
      },
      {
        rootPath: '/repo/b',
        prefix: 'b',
        ignoredDirs: null,
        tree: [{ kind: 'file', name: 'README.md', path: 'b/README.md' }],
      },
    ],
  };

  const saved = await savePersistedWorkspaceIndex(filePath, data);
  assert.equal(saved, true);

  const loaded = await loadPersistedWorkspaceIndex(filePath, [
    { rootPath: '/repo/a', prefix: 'a' },
    { rootPath: '/repo/b', prefix: 'b' },
  ]);
  assert.deepEqual(loaded, data);

  // Mismatched roots must reject the cached snapshot.
  assert.equal(
    await loadPersistedWorkspaceIndex(filePath, [{ rootPath: '/repo/a', prefix: '' }]),
    null
  );

  await clearPersistedWorkspaceIndex(filePath);
  assert.equal(fs.existsSync(filePath), false);
});

test('loadPersistedWorkspaceIndex returns null for corrupt JSON or wrong version, and save respects maxBytes', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'cache.json');

  fs.writeFileSync(filePath, '{corrupt');
  assert.equal(await loadPersistedWorkspaceIndex(filePath, [{ rootPath: '/repo', prefix: '' }]), null);

  fs.writeFileSync(filePath, JSON.stringify({ version: 99, roots: [] }));
  assert.equal(await loadPersistedWorkspaceIndex(filePath, [{ rootPath: '/repo', prefix: '' }]), null);

  const oversized: PersistedWorkspaceIndex = {
    version: 2,
    roots: [
      {
        rootPath: '/repo',
        prefix: '',
        ignoredDirs: [],
        tree: Array.from({ length: 50 }, (_, i) => ({ kind: 'file', name: `f${i}.md`, path: `f${i}.md` })),
      },
    ],
  };
  const saved = await savePersistedWorkspaceIndex(filePath, oversized, 100);
  assert.equal(saved, false);
});

test('areFileTreesEqual detects structural, lazy, and hidden diffs accurately', () => {
  const a = [
    { kind: 'dir' as const, name: 'docs', path: 'docs', children: [{ kind: 'file' as const, name: 'a.md', path: 'docs/a.md' }] },
  ];
  const b = [
    { kind: 'dir' as const, name: 'docs', path: 'docs', children: [{ kind: 'file' as const, name: 'a.md', path: 'docs/a.md' }] },
  ];
  const shallow = [
    { kind: 'dir' as const, name: 'docs', path: 'docs', children: [], lazy: true },
  ];
  const hiddenDiff = [
    { kind: 'dir' as const, name: 'docs', path: 'docs', hidden: true, children: [{ kind: 'file' as const, name: 'a.md', path: 'docs/a.md' }] },
  ];

  assert.equal(areFileTreesEqual(a, b), true);
  assert.equal(areFileTreesEqual(a, shallow), false);
  assert.equal(areFileTreesEqual(a, hiddenDiff), false);
});

test('areFileTreesEqual notices a link that leads elsewhere', () => {
  const tree = (link: { real: string; inside?: string; top?: string; around?: boolean }) => [
    { kind: 'dir' as const, name: 'x', path: 'x', symlink: true, link, children: [] },
  ];
  const before = tree({ real: '/r/specs', top: '/r' });
  assert.equal(areFileTreesEqual(before, tree({ real: '/r/specs', top: '/r' })), true);
  for (const after of [{ real: '/r/other', top: '/r' }, { real: '/r/specs' }, { real: '/r/specs', top: '/r', inside: 'specs' }, { real: '/r/specs', top: '/r', around: true }]) {
    assert.equal(areFileTreesEqual(before, tree(after)), false, JSON.stringify(after));
  }
});

test('a saved index of version 1 is not used: its links say nothing about their target', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'cache.json');
  const roots = [{ rootPath: '/repo', prefix: '', ignoredDirs: null, tree: [] }];
  for (const [version, used] of [[1, false], [2, true]] as const) {
    fs.writeFileSync(filePath, JSON.stringify({ version, roots }));
    assert.equal(Boolean(await loadPersistedWorkspaceIndex(filePath, [{ rootPath: '/repo', prefix: '' }])), used);
  }
});
