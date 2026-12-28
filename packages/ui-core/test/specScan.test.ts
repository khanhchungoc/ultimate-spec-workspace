import test from 'node:test';
import assert from 'node:assert/strict';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import type { SpecFolderSetup } from '../../shared/src/specs.ts';
import { collectSpecLinks, resolveSpecLinks } from '../src/specLinks.ts';
import { scanSpecs, type SpecScanHost } from '../src/specScan.ts';
import { isSpecInput } from '../src/specSidecars.ts';
import { createSpecSource, type FoundSpecs, type SavedSpecStore } from '../src/specSource.ts';
import { collectTreeFilePaths } from '../src/ui/fileActivity.ts';

const story = (id: string) => `---\nid: ${id}\nstatus: Draft\n---\n# ${id}\n`;
const file = (path: string): FileTreeNode => ({ kind: 'file', name: path.split('/').pop()!, path });
const dir = (path: string, children: FileTreeNode[], more: Partial<FileTreeNode> = {}): FileTreeNode => ({ kind: 'dir', name: path.split('/').pop()!, path, children, ...more });

const TREE: FileTreeNode[] = [
  dir('a', [file('a/us-1.us.md'), file('a/notes.txt')]),
  dir('b', [file('b/us-2.us.md'), file('b/us-3.us.md')]),
  dir('link', [file('link/us-1.us.md')], { symlink: true, link: { real: '/ws/a', inside: 'a' } }),
  dir('out', [file('out/us-9.us.md')], { symlink: true, link: { real: '/shared' } }),
  dir('around', [file('around/x.md')], { symlink: true, link: { real: '/', around: true } }),
];

function setUp() {
  const reads: string[] = [];
  const host: SpecScanHost = {
    read: async (paths) => (reads.push(...paths), paths.map((path) => ({ path, text: story(path), stamp: '1' }))),
    listDir: async () => [],
  };
  const keys: string[] = [];
  const kept = new Map<string, FoundSpecs>();
  const saved: SavedSpecStore = {
    load: async (setup, paths) => {
      keys.push(JSON.stringify([setup, paths]));
      return kept.get(keys.at(-1)!);
    },
    save: async (setup, files, found) => void kept.set(JSON.stringify([setup, files.map(([path]) => path)]), found),
  };
  return { reads, keys, host, saved };
}

test('the file list reuses what the scan saved', async () => {
  for (const setup of [{}, { roots: ['link'] }, { levels: { b: 'ignore' as const } }] satisfies SpecFolderSetup[]) {
    const { reads, keys, host, saved } = setUp();
    await scanSpecs(TREE, setup, host, saved);
    const read = reads.length;
    // As `specPaths` and `refreshSpecs` of the file list ask.
    const paths = resolveSpecLinks([...collectTreeFilePaths(TREE)].filter(isSpecInput).sort(), collectSpecLinks(TREE), setup).paths;
    await createSpecSource(host.read, { saved }).load(paths, { ...setup, roots: [] });
    assert.equal(keys[1], keys[0], JSON.stringify(setup));
    assert.equal(reads.length, read, 'no file is read again');
  }
});

test('the count is of the picked folder, and a gone folder counts as no pick', async () => {
  const { host } = setUp();
  assert.deepEqual(await scanSpecs(TREE, {}, host), { count: 3, outside: 1 });
  assert.equal((await scanSpecs(TREE, { roots: ['b'] }, host))?.count, 2);
  assert.equal((await scanSpecs(TREE, { roots: ['link'] }, host))?.count, 1);
  assert.equal((await scanSpecs(TREE, { roots: ['gone'] }, host))?.count, 3);
});

test('a picked folder that the list did not read is read', async () => {
  const { host } = setUp();
  host.listDir = async (path) => (path === 'lazy' ? [file('lazy/us-7.us.md')] : []);
  assert.equal((await scanSpecs([dir('lazy', [], { lazy: true })], { roots: ['lazy'] }, host))?.count, 1);
});

test('more than 10,000 spec files are not scanned', async () => {
  const { host, reads } = setUp();
  const many = Array.from({ length: 10_001 }, (_, i) => file(`n${i}.md`));
  assert.equal(await scanSpecs(many, {}, host), null);
  assert.equal(reads.length, 0);
});
