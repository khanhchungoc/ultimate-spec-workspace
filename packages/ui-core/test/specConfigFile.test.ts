import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePinnedSpecs } from '../../shared/src/specPins.ts';
import { isSpecConfigPath } from '../../shared/src/specs.ts';
import type { StorageAdapter } from '../src/adapter.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createSpecConfigFile, createSpecPins } from '../src/ui/specConfigFile.ts';

const FILE = '.spec-explorer.yaml';

/** A host with one team file. `text` null: there is none. */
function host(text: string | null, over: Partial<StorageAdapter> = {}) {
  const disk = { text, writes: 0 };
  const flashes: string[] = [];
  let changes = 0;
  const adapter = {
    capabilities: {},
    readTextFile: async () => {
      if (disk.text === null) throw new Error(`File not found: ${FILE}`);
      return disk.text;
    },
    saveFile: async (_: string, content: string) => {
      disk.text = content;
      disk.writes++;
    },
    listTree: async () => (disk.text === null ? [] : [{ name: FILE, path: FILE, kind: 'file' as const }]),
    ...over,
  } as unknown as StorageAdapter;
  const session = createAppSession();
  if (text !== null) session.knownPaths = new Set([FILE]);
  const pins = createSpecPins(session, adapter, createSpecConfigFile(adapter), {
    changed: () => changes++,
    flashStatus: (t) => flashes.push(t),
  });
  return { disk, flashes, pins, session, adapter, changes: () => changes, onDisk: () => parsePinnedSpecs(disk.text ?? '') };
}

test('a pin makes the file if there is none', async () => {
  const h = host(null);
  await h.pins.refresh();
  assert.deepEqual([...h.pins.current()], []);
  await h.pins.toggle('a.md');
  assert.deepEqual(h.onDisk(), ['a.md']);
  // The file list does not have the new file yet.
  await h.pins.refresh();
  assert.deepEqual([...h.pins.current()], ['a.md']);
});

test('a file that is there but cannot be read is never written', async () => {
  const cases: Partial<StorageAdapter>[] = [
    { readTextFile: async () => { throw new Error('EACCES: permission denied'); } },
    // VS Code says "not found" for any failed stat: the file list is the second guard.
    { readTextFile: async () => { throw new Error(`File not found: ${FILE}`); } },
    { readTextFile: async () => { throw new Error(`File not found: ${FILE}`); }, listTree: async () => { throw new Error('no list'); } },
  ];
  for (const over of cases) {
    const h = host('autoDetect: true\n', over);
    await h.pins.toggle('a.md');
    assert.equal(h.disk.writes, 0);
    assert.deepEqual([...h.pins.current()], []);
    assert.deepEqual(h.flashes, ['Could not save the pin']);
  }
});

test('a failed save restores the pins and tells', async () => {
  const h = host('pinned:\n  - a.md\n', { saveFile: async () => { throw new Error('disk full'); } });
  await h.pins.refresh();
  await h.pins.toggle('b.md');
  assert.deepEqual([...h.pins.current()], ['a.md']);
  await h.pins.toggle('a.md');
  assert.deepEqual([...h.pins.current()], ['a.md']);
  assert.deepEqual(h.flashes, ['Could not save the pin', 'Could not save the pin']);
});

test('two quick toggles both land, and the pins of others and of unknown items stay', async () => {
  const h = host('autoDetect: true\npinned:\n  - gone/old.md\n');
  await h.pins.refresh();
  // A teammate pins one after the last read.
  h.disk.text += '  - theirs.md\n';
  await Promise.all([h.pins.toggle('a.md'), h.pins.toggle('b.md')]);
  assert.deepEqual(h.onDisk(), ['gone/old.md', 'theirs.md', 'a.md', 'b.md']);
  assert.deepEqual([...h.pins.current()].sort(), ['a.md', 'b.md', 'gone/old.md', 'theirs.md']);
  await h.pins.toggle('a.md');
  assert.deepEqual(h.onDisk(), ['gone/old.md', 'theirs.md', 'b.md']);
  assert.match(h.disk.text!, /^autoDetect: true\n/);
});

test('a read that started before a change does not undo it', async () => {
  let release = () => {};
  const h = host('pinned:\n  - a.md\n');
  const read = h.adapter.readTextFile!;
  let held = true;
  h.adapter.readTextFile = async (path) => {
    const text = await read(path);
    if (held) {
      held = false;
      await new Promise<void>((resolve) => (release = resolve));
    }
    return text;
  };
  const refresh = h.pins.refresh();
  await h.pins.toggle('b.md');
  release();
  await refresh;
  assert.ok(h.pins.current().has('b.md'));
});

test('pins cannot be changed in a read-only folder', () => {
  assert.equal(host('', { capabilities: { readOnly: true } as never }).pins.canEdit(), false);
  assert.equal(host('').pins.canEdit(), true);
});

const createAdapterRead = (disk: Map<string, string>) => async (name: string, doc: string) => {
  const text = disk.get(doc.slice(0, doc.length - name.length) + name);
  if (text === undefined) throw new Error(`File not found: ${name}`);
  return text;
};

/** A host with several workspace folders: `files` by their path with the folder prefix. */
function manyHost(folders: string[], files: Record<string, string>, over: Partial<StorageAdapter> = {}) {
  const disk = new Map(Object.entries(files));
  const flashes: string[] = [];
  const tree = () =>
    folders.map((folder) => ({
      name: folder, path: folder, kind: 'dir' as const, workspaceRoot: true,
      children: disk.has(`${folder}/${FILE}`) ? [{ name: FILE, path: `${folder}/${FILE}`, kind: 'file' as const }] : [],
    }));
  const adapter = {
    capabilities: {},
    // As the host: the name is looked up next to the document.
    readTextFile: createAdapterRead(disk),
    saveFile: async (path: string, content: string) => void disk.set(path, content),
    listTree: async () => tree(),
    ...over,
  } as unknown as StorageAdapter;
  const session = createAppSession();
  session.multiRoot = true;
  session.rootFolders = folders;
  session.knownPaths = new Set(Object.keys(files));
  const pins = createSpecPins(session, adapter, createSpecConfigFile(adapter), { changed: () => undefined, flashStatus: (t) => flashes.push(t) });
  const onDisk = (folder: string) => parsePinnedSpecs(disk.get(`${folder}/${FILE}`) ?? '');
  return { adapter, disk, flashes, pins, session, onDisk, keys: () => [...pins.current()].sort() };
}

test('with several folders, each pin is in the file of its folder, without the prefix', async () => {
  const h = manyHost(['a b #1', 'a b #1 (2)'], { [`a b #1/${FILE}`]: 'pinned:\n  - old.md\n', [`a b #1/sub/${FILE}`]: 'pinned:\n  - deep.md\n' });
  await h.pins.refresh();
  assert.deepEqual(h.keys(), ['a b #1/old.md']);
  await h.pins.toggle('a b #1 (2)/epics/x.md#part');
  assert.deepEqual(h.onDisk('a b #1 (2)'), ['epics/x.md#part']);
  // Byte for byte as when the folder is open alone.
  const alone = host(null);
  await alone.pins.toggle('epics/x.md#part');
  assert.equal(h.disk.get(`a b #1 (2)/${FILE}`), alone.disk.text);
  assert.deepEqual(h.onDisk('a b #1'), ['old.md']);
  await h.pins.refresh();
  assert.deepEqual(h.keys(), ['a b #1 (2)/epics/x.md#part', 'a b #1/old.md']);
  await h.pins.toggle('a b #1/old.md');
  assert.deepEqual(h.onDisk('a b #1'), []);
  assert.deepEqual(h.keys(), ['a b #1 (2)/epics/x.md#part']);
});

test('an unreadable file keeps the pins of its folder and is not written; the others work', async () => {
  let broken = false;
  const locked = manyHost(['a', 'b'], { [`a/${FILE}`]: 'pinned:\n  - one.md\n', [`b/${FILE}`]: 'pinned:\n  - two.md\n' });
  const read = locked.adapter.readTextFile!;
  locked.adapter.readTextFile = async (name, doc) => {
    if (broken && doc === `a/${FILE}`) throw new Error('EACCES: permission denied');
    return read(name, doc);
  };
  await locked.pins.refresh();
  broken = true;
  locked.disk.set(`b/${FILE}`, 'pinned:\n  - three.md\n');
  await locked.pins.refresh();
  assert.deepEqual(locked.keys(), ['a/one.md', 'b/three.md']);
  await locked.pins.toggle('a/new.md');
  assert.equal(locked.disk.get(`a/${FILE}`), 'pinned:\n  - one.md\n');
  assert.deepEqual(locked.flashes, ['Could not save the pin']);
  await locked.pins.toggle('b/new.md');
  assert.deepEqual(locked.onDisk('b'), ['three.md', 'new.md']);
  assert.ok(locked.keys().includes('b/new.md') && !locked.keys().includes('a/new.md'));
});

test('a failed save restores the pin, and quick pins all land', async () => {
  const h = manyHost(['a', 'b'], {});
  await Promise.all([h.pins.toggle('a/1.md'), h.pins.toggle('b/2.md'), h.pins.toggle('a/3.md')]);
  assert.deepEqual(h.onDisk('a'), ['1.md', '3.md']);
  assert.deepEqual(h.onDisk('b'), ['2.md']);
  assert.deepEqual(h.keys(), ['a/1.md', 'a/3.md', 'b/2.md']);
  const full = manyHost(['a', 'b'], {}, { saveFile: async () => { throw new Error('disk full'); } });
  await full.pins.toggle('b/x.md');
  assert.deepEqual(full.keys(), []);
  assert.deepEqual(full.flashes, ['Could not save the pin']);
});

test('a folder that is not read, or gone, does not make its file look missing', async () => {
  const notFound = { readTextFile: async () => { throw new Error(`File not found: ${FILE}`); } };
  const roots = [{ name: 'a', path: 'a', kind: 'dir' as const, workspaceRoot: true, lazy: true }];
  const listed = [{ name: FILE, path: `a/${FILE}`, kind: 'file' as const }];
  for (const over of [
    { ...notFound, listTree: async () => roots, listDir: async () => listed },
    { ...notFound, listTree: async () => roots },
    { ...notFound, listTree: async () => [] },
  ]) {
    const h = manyHost(['a'], { [`a/${FILE}`]: 'autoDetect: true\n' }, over);
    await h.pins.toggle('a/1.md');
    assert.equal(h.disk.get(`a/${FILE}`), 'autoDetect: true\n');
    assert.deepEqual(h.flashes, ['Could not save the pin']);
  }
});

test('folders added or removed are used by the next refresh, and an item without a folder is not pinned', async () => {
  const h = manyHost(['a', 'b'], { [`a/${FILE}`]: 'pinned:\n  - 1.md\n', [`b/${FILE}`]: 'pinned:\n  - 2.md\n' });
  await h.pins.refresh();
  h.session.rootFolders = ['b'];
  await h.pins.refresh();
  assert.deepEqual(h.keys(), ['b/2.md']);
  const before = new Map(h.disk);
  await h.pins.toggle('a');
  await h.pins.toggle('elsewhere/x.md');
  assert.deepEqual(h.disk, before);
});

test('only a file at the top of a workspace folder is a team file', () => {
  assert.equal(isSpecConfigPath(FILE, []), true);
  assert.equal(isSpecConfigPath(`sub/${FILE}`, []), false);
  assert.equal(isSpecConfigPath(`a/${FILE}`, ['a', 'b']), true);
  assert.equal(isSpecConfigPath(`a/sub/${FILE}`, ['a', 'b']), false);
  assert.equal(isSpecConfigPath(FILE, ['a', 'b']), false);
});
