import test from 'node:test';
import assert from 'node:assert/strict';
import type { StorageAdapter } from '../../ui-core/src/adapter.ts';
import { joinPath, normalizePath } from '../src/folderStore.ts';
import { createMemoryStore } from '../src/memoryStore.ts';
import type { FolderStore } from '../src/folderStore.ts';
import { createWebAdapter, type WebHostEnv } from '../src/webAdapter.ts';

function setup(files: Record<string, string>, envOverrides: Partial<WebHostEnv> = {}) {
  const store = createMemoryStore(files);
  const calls = { shown: [] as string[], tabs: [] as [string, string | null][], raw: [] as string[], copied: [] as string[] };
  let settings: string | null = null;
  const env: WebHostEnv = {
    initialPath: '',
    initialHeading: null,
    loadSettings: () => settings,
    storeSettings: (json) => void (settings = json),
    getTheme: () => 'dark',
    onThemeChange: () => {},
    copyText: async (t) => void calls.copied.push(t),
    showingFile: (p) => void calls.shown.push(p),
    openTab: (p, h) => void calls.tabs.push([p, h]),
    openRaw: (name) => void calls.raw.push(name),
    assetUrl: (name) => `blob:${name}`,
    ...envOverrides,
  };
  return { store, calls, adapter: createWebAdapter(store, env) };
}

const enc = new TextEncoder();

test('paths never leave the opened folder', () => {
  assert.equal(normalizePath('docs/./a/../b.md'), 'docs/b.md');
  assert.equal(normalizePath('docs\\b.md'), 'docs/b.md');
  assert.equal(normalizePath('../secret.md'), null);
  assert.equal(normalizePath('/etc/passwd'), null);
  assert.equal(normalizePath('C:/x.md'), null);
  assert.equal(joinPath('docs', '../../x.md'), null);
  assert.equal(joinPath('docs/a', '../img/p.png'), 'docs/img/p.png');
});

test('keeps the shared viewer contract: every required method is present', () => {
  const { adapter } = setup({});
  const required: (keyof StorageAdapter)[] = [
    'getActivePath', 'listTree', 'readFile', 'saveFile', 'openFile', 'readHtmlDiagrams',
    'saveHtmlDiagram', 'copyToClipboard', 'openMergeEditor', 'getSettings', 'saveSettings', 'onExternalChange',
  ];
  for (const name of required) assert.equal(typeof adapter[name], 'function', name);
  assert.deepEqual(adapter.capabilities, { gitHistory: false, gitFetch: false, gitPush: false, dockedFilePanel: true });
});

test('file list: folders first, sorted, build and hidden folders skipped', async () => {
  const { adapter } = setup({
    'z.md': '',
    'a.md': '',
    'docs/spec.md': '',
    'node_modules/pkg/readme.md': '',
    '.git/HEAD': '',
    '.spec-review/snips/x.png': '',
  });
  assert.deepEqual(await adapter.listTree(), [
    { name: 'docs', path: 'docs', kind: 'dir', children: [{ name: 'spec.md', path: 'docs/spec.md', kind: 'file' }] },
    { name: 'a.md', path: 'a.md', kind: 'file' },
    { name: 'z.md', path: 'z.md', kind: 'file' },
  ]);
});

test('read and save a file; outside paths are refused', async () => {
  const { adapter, store } = setup({ 'docs/a.md': '# A' });
  assert.equal(await adapter.readFile('docs/a.md'), '# A');
  await adapter.saveFile('docs/a.md', '# A2');
  assert.equal(new TextDecoder().decode(await store.readBytes('docs/a.md')), '# A2');
  await assert.rejects(adapter.saveFile('../evil.md', 'x'), /outside/);
  await assert.rejects(adapter.readFile('missing.md'), /not found/i);
});

test('linked files resolve next to the document first, then from the folder top', async () => {
  const { adapter } = setup({
    'docs/a.md': '',
    'docs/img.txt': 'near',
    'img.txt': 'top',
    'shared/b.txt': 'b',
  });
  assert.equal(await adapter.readTextFile!('img.txt', 'docs/a.md'), 'near');
  assert.equal(await adapter.readTextFile!('shared/b.txt', 'docs/a.md'), 'b');
  await assert.rejects(adapter.readTextFile!('../../etc/passwd', 'docs/a.md'), /not found/i);
  const info = await adapter.getFileInfo!('img.txt', 'docs/a.md');
  assert.equal(info.name, 'img.txt');
  assert.equal(info.size, 4);
  assert.equal(await adapter.getAssetUrl!('img.txt', 'docs/a.md'), 'blob:img.txt');
});

test('opening a file updates the page address; new tabs only for viewable files', async () => {
  const { adapter, calls } = setup({ 'docs/a.md': '', 'docs/b.md': '', 'docs/brief.docx': '' });
  await adapter.openFile('docs/a.md');
  assert.equal(await adapter.getActivePath(), 'docs/a.md');
  assert.deepEqual(calls.shown, ['docs/a.md']);
  await adapter.openInNewTab!('b.md', 'intro', 'docs/a.md');
  await adapter.openInNewTab!('brief.docx', null, 'docs/a.md');
  assert.deepEqual(calls.tabs, [['docs/b.md', 'intro'], ['docs/brief.docx', null]]);
  assert.deepEqual(calls.raw, []);
});

test('file and heading from the page address open first, heading only once', async () => {
  const { adapter } = setup({ 'docs/a.md': '' }, { initialPath: 'docs/a.md', initialHeading: 'scope' });
  assert.equal(await adapter.getActivePath(), 'docs/a.md');
  assert.equal(await adapter.consumeInitialHeading!('docs/a.md'), 'scope');
  assert.equal(await adapter.consumeInitialHeading!('docs/a.md'), null);
});

test('back/forward switches file, but not to the file already shown', async () => {
  const { adapter } = setup({ 'a.md': '', 'b.md': '' });
  const seen: [string, string | null | undefined][] = [];
  adapter.onSwitchFile!((p, h) => seen.push([p, h]));
  await adapter.openFile('a.md');
  adapter.navigate('a.md', null);
  adapter.navigate('b.md', 'x');
  adapter.navigate('../out.md', null);
  assert.deepEqual(seen, [['b.md', 'x']]);
});

test('settings: defaults, saved values, broken saved text ignored', async () => {
  const { adapter } = setup({});
  assert.deepEqual(await adapter.getSettings(), { fontSize: 'medium', theme: 'auto', diffMode: 'sticky', ideTheme: 'dark' });
  await adapter.saveSettings({ fontSize: 'large', theme: 'light' });
  assert.equal((await adapter.getSettings()).fontSize, 'large');
  const broken = setup({}, { loadSettings: () => '{oops' }).adapter;
  assert.equal((await broken.getSettings()).fontSize, 'medium');
});

test('HTML diagrams read and save next to the document, never outside', async () => {
  const { adapter, store } = setup({ 'docs/a.md': '', 'docs/d/flow.html': '<svg/>' });
  const saved: string[] = [];
  adapter.onDiagramSaved!((p) => saved.push(p));
  assert.deepEqual(await adapter.readHtmlDiagrams('docs/a.md', ['d/flow.html', 'd/missing.html']), {
    'd/flow.html': '<svg/>',
  });
  await adapter.saveHtmlDiagram('docs/a.md', 'd/flow.html', '<svg id="2"/>');
  assert.equal(new TextDecoder().decode(await store.readBytes('docs/d/flow.html')), '<svg id="2"/>');
  assert.deepEqual(saved, ['d/flow.html']);
  await assert.rejects(adapter.saveHtmlDiagram('docs/a.md', '../../x.html', ''), /outside/);
});

test('review snips: saved in an ignored folder, bad names refused, cleared', async () => {
  const { adapter, store } = setup({});
  const path = await adapter.saveReviewSnip!('snip-1.png', btoa('png'));
  assert.equal(path, '.spec-review/snips/snip-1.png');
  assert.equal(new TextDecoder().decode(await store.readBytes(path)), 'png');
  assert.equal(new TextDecoder().decode(await store.readBytes('.spec-review/.gitignore')), '*\n');
  await assert.rejects(adapter.saveReviewSnip!('../x.png', ''), /Invalid/);
  await adapter.clearReviewSnips!();
  assert.equal(await store.info(path), null);
});

test('outside edits to the open file are reported when the tab comes back', async () => {
  const { adapter, store } = setup({ 'a.md': 'one' });
  const events: { path: string; content: string }[] = [];
  const activity: [string, string][] = [];
  adapter.onExternalChange((e) => events.push(e));
  adapter.onFileActivity!((p, k) => activity.push([p, k ?? 'changed']));
  await adapter.listTree();
  await adapter.openFile('a.md');
  await adapter.readFile('a.md');

  await adapter.checkForChanges();
  assert.equal(events.length, 0, 'no change, no event');

  await adapter.saveFile('a.md', 'mine');
  await adapter.checkForChanges();
  assert.equal(events.length, 0, 'own saves are not outside edits');

  await store.writeBytes('a.md', enc.encode('theirs'));
  await adapter.checkForChanges();
  assert.deepEqual(events, [{ path: 'a.md', content: 'theirs' }]);
  assert.deepEqual(activity, [['a.md', 'changed']]);
});

test('outside edits to a diagram of the open document resend the diagrams', async () => {
  const { adapter, store } = setup({ 'docs/a.md': 'doc', 'docs/flow.html': 'v1' });
  const events: { htmlDiagrams?: Record<string, string> }[] = [];
  adapter.onExternalChange((e) => events.push(e));
  await adapter.openFile('docs/a.md');
  await adapter.readFile('docs/a.md');
  await adapter.readHtmlDiagrams('docs/a.md', ['flow.html']);
  await store.writeBytes('docs/flow.html', enc.encode('v2'));
  await adapter.checkForChanges();
  assert.deepEqual(events[0].htmlDiagrams, { 'flow.html': 'v2' });
});

test('new and deleted files refresh the file list', async () => {
  const { adapter, store } = setup({ 'a.md': '', 'b.md': '' });
  let reloads = 0;
  const activity: [string, string][] = [];
  adapter.onTreeChanged!(() => reloads++);
  adapter.onFileActivity!((p, k) => activity.push([p, k ?? 'changed']));
  await adapter.listTree();
  await adapter.checkForChanges();
  assert.equal(reloads, 0);
  await store.writeBytes('c.md', enc.encode(''));
  await store.remove('b.md');
  await adapter.checkForChanges(false);
  assert.equal(reloads, 0, 'quick check leaves the file list alone');
  await adapter.checkForChanges();
  assert.equal(reloads, 1);
  assert.deepEqual(activity, [['c.md', 'created'], ['b.md', 'deleted']]);
});

/** Memory folder whose `list` fails for the given folders. */
function failingStore(files: Record<string, string>, failing: string[]): FolderStore {
  const inner = createMemoryStore(files);
  return {
    ...inner,
    list: async (dir) => {
      if (failing.includes(dir)) throw new Error('locked');
      return inner.list(dir);
    },
  };
}
const adapterFor = (store: FolderStore) =>
  createWebAdapter(store, {
    initialPath: '', initialHeading: null, loadSettings: () => null, storeSettings: () => {},
    getTheme: () => 'dark', onThemeChange: () => {}, copyText: async () => {}, showingFile: () => {},
    openTab: () => {}, openRaw: () => {}, assetUrl: (n) => n,
  });

test('a subfolder that cannot be listed keeps its siblings and shows no children', async () => {
  const adapter = adapterFor(failingStore({ 'a/x.md': '', 'b/y.md': '', 'c/z.md': '', 'top.md': '' }, ['b']));
  assert.deepEqual(await adapter.listTree(), [
    { name: 'a', path: 'a', kind: 'dir', children: [{ name: 'x.md', path: 'a/x.md', kind: 'file' }] },
    { name: 'b', path: 'b', kind: 'dir', children: [] },
    { name: 'c', path: 'c', kind: 'dir', children: [{ name: 'z.md', path: 'c/z.md', kind: 'file' }] },
    { name: 'top.md', path: 'top.md', kind: 'file' },
  ]);
});

test('a top folder that cannot be listed rejects with a clear message', async () => {
  const store = failingStore({ 'a.md': '' }, ['']);
  await assert.rejects(adapterFor(store).listTree(), /Could not read the folder "memory": locked/);
});

test('heavy tool folders are skipped', async () => {
  const names = ['.venv', 'venv', '.next', '.nuxt', '.gradle', '.terraform'];
  const files: Record<string, string> = { 'keep/a.md': '' };
  for (const n of names) files[`${n}/x.md`] = '';
  const tree = await adapterFor(createMemoryStore(files)).listTree();
  assert.deepEqual(tree.map((n) => n.name), ['keep']);
});

test('a folder with only subfolders lists them', async () => {
  const tree = await adapterFor(createMemoryStore({ 'b/1.md': '', 'a/2.md': '', 'a/sub/3.md': '' })).listTree();
  assert.deepEqual(tree.map((n) => [n.name, n.kind]), [['a', 'dir'], ['b', 'dir']]);
  assert.equal(tree[0].children?.[0].name, 'sub');
});

test('reviewed copies are kept per folder and path through the host storage', async () => {
  const kept = new Map<string, string>();
  const reviewedCopies = {
    get: async (k: string) => kept.get(k) ?? null,
    set: async (k: string, t: string) => void kept.set(k, t),
  };
  const { adapter } = setup({ 'docs/a.md': '# A' }, { reviewedCopies });
  assert.equal(await adapter.getReviewedCopy!('docs/a.md'), null);
  await adapter.saveReviewedCopy!('docs//./a.md', 'reviewed');
  assert.equal(await adapter.getReviewedCopy!('docs/a.md'), 'reviewed');
  assert.equal(kept.size, 1);
  assert.ok([...kept.keys()][0].endsWith('\u0000docs/a.md'));
  await assert.rejects(adapter.saveReviewedCopy!('../outside.md', 'x'), /outside the opened folder/);
});

test('without browser storage, reviewed copies read as none', async () => {
  const { adapter } = setup({ 'a.md': '# A' });
  assert.equal(await adapter.getReviewedCopy!('a.md'), null);
  await adapter.saveReviewedCopy!('a.md', 'x'); // no-op, no error
  assert.equal(await adapter.getReviewedCopy!('a.md'), null);
});

function copiesEnv(initial: Record<string, string> = {}) {
  const kept = new Map<string, string>(Object.entries(initial));
  return {
    kept,
    reviewedCopies: {
      get: async (k: string) => kept.get(k) ?? null,
      set: async (k: string, t: string) => void kept.set(k, t),
      delete: async (k: string) => void kept.delete(k),
      keys: async (p: string) => [...kept.keys()].filter((k) => k.startsWith(p)),
      size: async () => kept.size,
    },
  };
}

test('deleteReviewedCopy uses the same folder + path key', async () => {
  const { kept, reviewedCopies } = copiesEnv();
  const { adapter } = setup({ 'docs/a.md': '# A' }, { reviewedCopies });
  await adapter.saveReviewedCopy!('docs/a.md', 'x');
  assert.equal(kept.size, 1);
  await adapter.deleteReviewedCopy!('docs//a.md');
  assert.equal(kept.size, 0);
  await assert.rejects(adapter.deleteReviewedCopy!('../x.md'), /outside/);
});

test('scan: baseline, changed, CRLF equal, oversize, deleted, skipped folders', async () => {
  const { kept, reviewedCopies } = copiesEnv({
    'memory\u0000same.md': 'a\nb',
    'memory\u0000diff.md': 'old',
    'memory\u0000gone.md': 'x',
    'other\u0000gone2.md': 'x',
  });
  const big = 'x'.repeat(2 * 1024 * 1024 + 1);
  const { adapter } = setup(
    { 'same.md': 'a\r\nb', 'diff.md': 'new', 'new.MD': 'fresh', 'big.md': big, 'n.txt': 't', 'node_modules/p/r.md': 'z' },
    { reviewedCopies }
  );
  const res = await adapter.scanReviewedCopies!();
  assert.deepEqual(res, { changed: ['diff.md'], deleted: ['gone.md'], untracked: 1 });
  assert.equal(kept.get('memory\u0000new.MD'), 'fresh');
  assert.equal(kept.get('memory\u0000diff.md'), 'old', 'changed copies are left alone');
  assert.equal(kept.has('memory\u0000node_modules/p/r.md'), false);
});

test('scan: at the copy limit, new files are untracked and nothing is evicted', async () => {
  const filler: Record<string, string> = {};
  for (let i = 0; i < 5000; i++) filler[`other\u0000f${i}.md`] = '';
  const { kept, reviewedCopies } = copiesEnv(filler);
  const { adapter } = setup({ 'a.md': 'a' }, { reviewedCopies });
  assert.deepEqual(await adapter.scanReviewedCopies!(), { changed: [], deleted: [], untracked: 1 });
  assert.equal(kept.size, 5000);
});

test('scan without browser storage finds nothing', async () => {
  const { adapter } = setup({ 'a.md': 'a' });
  assert.deepEqual(await adapter.scanReviewedCopies!(), { changed: [], deleted: [], untracked: 0 });
});

test('closed Markdown files: change event once per change, none on first sighting, sweep every 5 s', async () => {
  let t = 1000;
  const { adapter, store } = setup({ 'a.md': 'a', 'b.md': 'b', 'c.txt': 'c' }, { now: () => t });
  const activity: [string, string][] = [];
  adapter.onFileActivity!((p, k) => activity.push([p, k ?? 'changed']));
  await adapter.listTree();
  await adapter.openFile('a.md');
  await adapter.checkForChanges();
  assert.equal(activity.length, 0, 'first sighting only records');

  await store.writeBytes('b.md', enc.encode('b2'));
  await store.writeBytes('c.txt', enc.encode('c2'));
  await store.writeBytes('a.md', enc.encode('a2')); // open file: handled by its own check
  t += 4000;
  await adapter.checkForChanges();
  assert.ok(!activity.some(([p]) => p === 'b.md'), 'throttled inside 5 s');

  t += 1000;
  await adapter.checkForChanges();
  assert.deepEqual(activity.filter(([p]) => p === 'b.md'), [['b.md', 'changed']]);
  assert.ok(!activity.some(([p]) => p === 'c.txt'));

  t += 5000;
  await adapter.checkForChanges();
  assert.equal(activity.filter(([p]) => p === 'b.md').length, 1, 'no repeat without a new change');
});

test('getWorkspaceRoot returns the picked folder name', async () => {
  const { adapter } = setup({});
  assert.equal(await adapter.getWorkspaceRoot!(), 'memory');
  const named = adapterFor(createMemoryStore({}, 'my-specs'));
  assert.equal(await named.getWorkspaceRoot!(), 'my-specs');
});

test('onSettingsChanged fires when saveSettings runs and supports unsubscribe', async () => {
  const { adapter } = setup({});
  const seen: string[] = [];
  const off = adapter.onSettingsChanged!((s) => seen.push(s.fontSize));
  await adapter.saveSettings({ fontSize: 'large', theme: 'light' });
  off();
  await adapter.saveSettings({ fontSize: 'small', theme: 'dark' });
  assert.deepEqual(seen, ['large']);
});

test('searchText finds matches in md, txt, json with markdown headingSlug and excludes code files', async () => {
  const { adapter } = setup({
    'docs/spec.md': '# Overview\n\nIntro paragraph.\n\n## Payment Flow\n\nHandle checkout token here.\n',
    'notes.txt': 'Reminder: CHECKOUT token expires in 5m.',
    'config.json': '{"feature": "checkout-v2"}',
    'src/app.ts': 'const checkout = true;',
    'src/Service.cs': 'public class Checkout {}',
    'scripts/run.py': 'checkout = 1',
  });

  const hits = await adapter.searchText!('checkout');
  assert.deepEqual(hits, [
    {
      path: 'docs/spec.md',
      line: 7,
      snippet: 'Handle checkout token here.',
      headingSlug: 'payment-flow',
    },
    {
      path: 'config.json',
      line: 1,
      snippet: '{"feature": "checkout-v2"}',
    },
    {
      path: 'notes.txt',
      line: 1,
      snippet: 'Reminder: CHECKOUT token expires in 5m.',
    },
  ]);

  assert.deepEqual(await adapter.searchText!('   '), []);

  assert.deepEqual((await adapter.searchText!('checkout', { scope: 'spec' })).map((hit) => hit.path).sort(), [
    'config.json', 'docs/spec.md', 'notes.txt',
  ]);
  assert.deepEqual((await adapter.searchText!('checkout', { scope: 'full' })).map((hit) => hit.path).sort(), [
    'config.json', 'docs/spec.md', 'notes.txt', 'scripts/run.py', 'src/Service.cs', 'src/app.ts',
  ]);
  assert.deepEqual((await adapter.searchText!('checkout', { scope: 'full', withinPath: 'docs' })).map((hit) => hit.path), [
    'docs/spec.md',
  ]);
});

test('searchText respects limit and skips binary files (extension and NUL bytes)', async () => {
  const { adapter, store } = setup({
    'a.md': '# Section\nneedle one\nneedle two\nneedle three',
    'b.txt': 'needle four',
    'image.png': 'needle in png',
    'archive.zip': 'needle in zip',
    'raw.dat': 'placeholder',
  });
  await store.writeBytes('raw.dat', new Uint8Array([0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0x00, 0x78]));

  const all = await adapter.searchText!('needle');
  assert.deepEqual(
    all.map((h) => [h.path, h.line, h.headingSlug]),
    [
      ['a.md', 2, 'section'],
      ['a.md', 3, 'section'],
      ['a.md', 4, 'section'],
      ['b.txt', 1, undefined],
    ]
  );

  const limited = await adapter.searchText!('needle', { limit: 2 });
  assert.equal(limited.length, 2);
  assert.deepEqual(limited.map((h) => h.line), [2, 3]);
});

test('searchText spec scope includes csv; files over the size limit are skipped', async () => {
  const { adapter } = setup({
    'data/rows.csv': 'id,name\n1,needle\n',
    'big.md': `needle ${'x'.repeat(10 * 1024 * 1024 + 1)}`,
    'small.md': 'needle',
  });
  const paths = (await adapter.searchText!('needle')).map((h) => h.path).sort();
  assert.deepEqual(paths, ['data/rows.csv', 'small.md']);
});
