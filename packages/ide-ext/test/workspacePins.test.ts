/** The pins with several workspace folders, on real folders and with the path rules of the extension. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parsePinnedSpecs } from '../../shared/src/specPins.ts';
import type { StorageAdapter } from '../../ui-core/src/adapter.ts';
import { createAppSession } from '../../ui-core/src/ui/appSession.ts';
import { createSpecConfigFile, createSpecPins } from '../../ui-core/src/ui/specConfigFile.ts';
import { isProtectedConfigPath } from '../src/safeFiles.ts';
import { uniqueFolderPrefixes, walkSpecTree } from '../src/specTree.ts';
import { resolveInRoots, resolveReadable } from '../src/workspacePaths.ts';

const FILE = '.spec-explorer.yaml';

/** `dirs` under one temp folder, open as one workspace. The adapter does what the extension host does. */
async function workspace(dirs: string[], files: Record<string, string>) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pins-'));
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true });
    fs.writeFileSync(path.join(base, rel), text);
  };
  for (const dir of dirs) fs.mkdirSync(path.join(base, dir), { recursive: true });
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  const prefixes = uniqueFolderPrefixes(dirs.map((dir) => path.basename(dir)));
  const roots = dirs.map((dir, i) => ({ rootPath: path.join(base, dir), prefix: prefixes[i] }));
  const resolve = (rel: string) => resolveInRoots(rel, roots);
  const listTree = () =>
    Promise.all(
      roots.map(async (r) => ({
        name: r.prefix, path: r.prefix, kind: 'dir' as const, workspaceRoot: true,
        children: await walkSpecTree(r.rootPath, r.rootPath, r.prefix, () => false),
      }))
    );
  const adapter = {
    capabilities: {},
    listTree,
    readTextFile: async (rel: string, doc?: string) => {
      const target = await resolveReadable(rel, doc, '', resolve);
      if (!target || !fs.existsSync(target.resolved)) throw new Error(`File not found: ${rel}`);
      return fs.readFileSync(target.resolved, 'utf8');
    },
    saveFile: async (rel: string, content: string) => {
      const target = resolve(rel);
      if (!target || isProtectedConfigPath(target.resolved, target.rootDir)) throw new Error('Blocked save');
      fs.writeFileSync(target.resolved, content);
    },
  } as unknown as StorageAdapter;
  const session = createAppSession();
  const known = (nodes: readonly { path: string; children?: any[] }[]): string[] =>
    nodes.flatMap((node) => [node.path, ...known(node.children ?? [])]);
  const tree = await listTree();
  session.multiRoot = true;
  session.rootFolders = tree.map((node) => node.path);
  session.knownPaths = new Set(known(tree));
  const flashes: string[] = [];
  const pins = createSpecPins(session, adapter, createSpecConfigFile(adapter), { changed: () => undefined, flashStatus: (t) => flashes.push(t) });
  const onDisk = (dir: string) => parsePinnedSpecs(fs.readFileSync(path.join(base, dir, FILE), 'utf8'));
  return { base, pins, flashes, onDisk, keys: () => [...pins.current()].sort(), done: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('new and existing team files of several folders, with odd names', async () => {
  const dirs = ['x/app', 'y/app', 'my specs #1', 'x/app/nested'];
  const w = await workspace(dirs, {
    [`x/app/${FILE}`]: 'pinned:\n  - old.md\n',
    // Deeper files never count, also not one in a sub-folder with the name of the workspace folder.
    [`y/app/app (2)/${FILE}`]: 'pinned:\n  - trap.md\n',
    [`my specs #1/deep/${FILE}`]: 'pinned:\n  - trap.md\n',
  });
  try {
    await w.pins.refresh();
    assert.deepEqual(w.keys(), ['app/old.md']);
    await w.pins.toggle('app (2)/a.md');
    await w.pins.toggle('my specs #1/epics/b.md');
    // A folder inside another one: the prefix of the item names the owner.
    await w.pins.toggle('app/nested/c.md');
    await w.pins.toggle('nested/d.md');
    assert.deepEqual(w.flashes, []);
    assert.deepEqual(w.onDisk('y/app'), ['a.md']);
    assert.deepEqual(w.onDisk('my specs #1'), ['epics/b.md']);
    assert.deepEqual(w.onDisk('x/app'), ['old.md', 'nested/c.md']);
    assert.deepEqual(w.onDisk('x/app/nested'), ['d.md']);
    await w.pins.refresh();
    assert.deepEqual(w.keys(), ['app (2)/a.md', 'app/nested/c.md', 'app/old.md', 'my specs #1/epics/b.md', 'nested/d.md']);
  } finally {
    w.done();
  }
});

test('a path without a folder prefix is refused', () => {
  const roots = [{ rootPath: '/a', prefix: 'a' }, { rootPath: '/b', prefix: 'b' }];
  assert.equal(resolveInRoots(FILE, roots), null);
  assert.equal(resolveInRoots('a/../x', roots), null);
  assert.equal(resolveInRoots(`b/${FILE}`, roots)?.resolved, path.resolve('/b', FILE));
});
