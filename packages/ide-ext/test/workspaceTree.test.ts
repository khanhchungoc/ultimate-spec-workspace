import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { walkSpecTree } from '../src/specTree.ts';
import { areFileTreesEqual } from '../src/workspaceTreeIndex.ts';
import { createScanQueue, createWorkspaceTree, fillUnreadFolders } from '../src/workspaceTree.ts';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ws-tree-'));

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

/** A workspace with one closed folder that holds a story. */
function openWorkspace(root: string, indexPath = '') {
  let changes = 0;
  const tree = createWorkspaceTree({
    getRoots: () => [{ rootPath: root, prefix: '' }],
    getExpandedDirs: () => new Set(),
    loadIgnoredDirs: async () => {},
    build: (_roots, opts) => walkSpecTree(root, root, '', () => false, Infinity, null, undefined, { ...opts, includeOsHidden: false }),
    indexPath: () => indexPath,
    ignoredDirsOf: () => null,
    restoreIgnoredDirs: () => {},
    setIndexing: () => {},
    onChanged: () => changes++,
  });
  const stories = async () => {
    const dir = (await tree.list(root)).find((n) => n.name === 'closed');
    return dir?.children?.map((n) => n.name) ?? [];
  };
  return { tree, stories, changes: () => changes };
}

test('the list keeps closed folders after each change, and finds new and deleted files in them', async (t) => {
  const root = tempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'closed'));
  fs.writeFileSync(path.join(root, 'closed/a.us.md'), 'x');
  const ws = openWorkspace(root);
  await ws.tree.listAll(root);
  assert.deepEqual(await ws.stories(), ['a.us.md']);

  for (let i = 0; i < 5; i++) {
    ws.tree.invalidate();
    assert.deepEqual(await ws.stories(), ['a.us.md']);
  }
  await ws.tree.listAll(root);

  const before = ws.changes();
  fs.writeFileSync(path.join(root, 'closed/b.us.md'), 'x');
  fs.rmSync(path.join(root, 'closed/a.us.md'));
  ws.tree.invalidate();
  await ws.tree.listAll(root);
  assert.deepEqual(await ws.stories(), ['b.us.md']);
  assert.ok(ws.changes() > before, 'the pages are told');

  ws.tree.reset();
  assert.deepEqual(await ws.stories(), [], 'after a reset, closed folders wait for a new full scan');
  await ws.tree.listAll(root);
});

test('a change during the start does not empty the list: the saved list fills it', async (t) => {
  const root = tempDir();
  const store = tempDir();
  t.after(() => [root, store].forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
  fs.mkdirSync(path.join(root, 'closed'));
  fs.writeFileSync(path.join(root, 'closed/a.us.md'), 'x');
  const indexPath = path.join(store, 'index.json');
  await openWorkspace(root, indexPath).tree.listAll(root);
  for (let i = 0; i < 100 && !fs.existsSync(indexPath); i++) await new Promise((r) => setTimeout(r, 20));

  const next = openWorkspace(root, indexPath);
  const first = next.stories();
  next.tree.invalidate();
  assert.deepEqual(await first, ['a.us.md']);
  await next.tree.listAll(root);
});
