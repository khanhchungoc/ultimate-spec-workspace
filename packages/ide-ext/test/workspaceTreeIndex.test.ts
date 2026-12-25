import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { walkSpecTree } from '../src/specTree.ts';
import {
  areFileTreesEqual,
  clearPersistedWorkspaceIndex,
  createScanQueue,
  fillUnreadFolders,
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
    version: 1,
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
    version: 1,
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

test('fillUnreadFolders keeps the files of closed folders during a rescan', async (t) => {
  const root = tempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (rel: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), 'x');
  };
  for (const rel of ['open/old.md', 'open/closed/001/story.us.md', 'closed/002/story.us.md', 'gone/a.md', 'ignored/x.md']) write(rel);
  const lazy = { isLazyDir: (rel: string) => rel === 'ignored', isInsideLazyDir: () => false };
  const walk = (shallow: boolean) =>
    walkSpecTree(root, root, '', () => false, Infinity, lazy, undefined, {
      shallow,
      expandedDirs: new Set(['open']),
      includeOsHidden: false,
    });

  const known = await walk(false);
  assert.equal(areFileTreesEqual(await walk(true), known), false);
  assert.equal(areFileTreesEqual(fillUnreadFolders(await walk(true), known), known), true);

  write('open/new.md');
  write('brand-new/b.md');
  fs.rmSync(path.join(root, 'open/old.md'));
  fs.rmSync(path.join(root, 'gone'), { recursive: true });
  const filled = fillUnreadFolders(await walk(true), known);
  const open = filled.find((n) => n.name === 'open')!;
  assert.deepEqual(open.children!.map((n) => n.name), ['closed', 'new.md']);
  assert.equal(open.children![0].children![0].children![0].path, 'open/closed/001/story.us.md');
  assert.equal(filled.some((n) => n.name === 'gone'), false);
  // Nothing is known about these, so they stay "not read yet".
  assert.equal(filled.find((n) => n.name === 'brand-new')!.lazy, true);
  assert.equal(filled.find((n) => n.name === 'ignored')!.lazy, true);
});

test('fillUnreadFolders without a full walk returns the tree as it is', () => {
  const shallow = [{ kind: 'dir' as const, name: 'docs', path: 'docs', children: [], lazy: true }];
  assert.deepEqual(fillUnreadFolders(shallow, undefined), shallow);
});

test('createScanQueue ends each scan under constant changes, one at a time', async () => {
  const ends: (() => void)[] = [];
  const queue = createScanQueue<number>(() => {
    const id = ends.length + 1;
    return new Promise((resolve) => ends.push(() => resolve(id)));
  });
  const first = queue.request('');
  assert.equal(queue.request(''), first, 'nothing changed: join the running scan');

  queue.markChanged();
  const second = queue.request('');
  queue.markChanged();
  assert.equal(queue.request(''), second, 'later changes share the scan that has not started');
  assert.equal(ends.length, 1);

  ends[0]();
  assert.equal(await first, 1);
  // Between two scans, a request must not start a third one beside the second.
  assert.equal(queue.request(''), second);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ends.length, 2);
  ends[1]();
  assert.equal(await second, 2);
});

test('createScanQueue goes on after a scan that failed', async () => {
  let runs = 0;
  const queue = createScanQueue<string>(async () => {
    if (++runs === 1) throw new Error('disk');
    return 'ok';
  });
  const first = queue.request('');
  queue.markChanged();
  const second = queue.request('');
  await assert.rejects(first, /disk/);
  assert.equal(await second, 'ok');
  assert.equal(await queue.request(''), 'ok');
});
