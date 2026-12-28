import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePinnedSpecs } from '../../shared/src/specPins.ts';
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

test('pins cannot be changed in a read-only folder or with several workspace folders', () => {
  assert.equal(host('', { capabilities: { readOnly: true } as never }).pins.canEdit(), false);
  const many = host('');
  assert.equal(many.pins.canEdit(), true);
  many.session.multiRoot = true;
  assert.equal(many.pins.canEdit(), false);
});
