import test from 'node:test';
import assert from 'node:assert/strict';
import type { StorageAdapter } from '../../ui-core/src/adapter.ts';
import { createSpecConfigFile } from '../../ui-core/src/ui/specConfigFile.ts';
import { joinPath, normalizePath } from '../src/folderStore.ts';
import { createFsAccessStore, MAX_WEB_READ_BYTES } from '../src/fsAccessStore.ts';
import { createMemoryStore } from '../src/memoryStore.ts';
import type { FolderStore } from '../src/folderStore.ts';
import {
  forgetFolder,
  isReviewedCopyExpired,
  loadFolder,
  matchFolderId,
  MAX_REVIEWED_AGE_MS,
  reviewedCopies,
  saveFolder,
} from '../src/savedFolder.ts';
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
  const rewritten: (string[] | undefined)[] = [];
  adapter.onFilesRewritten!((paths) => rewritten.push(paths));
  await adapter.saveFile('docs/a.md', '# A2');
  assert.deepEqual(rewritten, [['docs/a.md']], 'the spec board reads the saved file again');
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
  await adapter.openInNewTab!('__sb_board__', 'epics/a.epic.md');
  assert.deepEqual(calls.tabs.at(-1), ['__sb_board__', 'epics/a.epic.md'], 'a board is not a file');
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
  assert.deepEqual(await adapter.getSettings(), {
    fontSize: 'medium',
    theme: 'auto',
    diffMode: 'sticky',
    outsideChangeHighlights: false,
    ideTheme: 'dark',
  });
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
  await store.writeBytes('docs/flow.html', enc.encode('v2-updated'));
  await adapter.checkForChanges();
  assert.deepEqual(events[0].htmlDiagrams, { 'flow.html': 'v2-updated' });
});

test('an edit right after the spec board read a file is noticed', async () => {
  const { adapter, store } = setup({ 'a.md': 'old' });
  const activity: string[] = [];
  adapter.onFileActivity!((p) => activity.push(p));
  await adapter.listTree();
  await adapter.readMarkdownFiles!(['a.md']);
  await store.writeBytes('a.md', enc.encode('new text'));
  await adapter.checkForChanges(false);
  assert.deepEqual(activity, ['a.md']);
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
      headingTrail: ['Overview', 'Payment Flow'],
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

test('openExternalUrl validates allowed schemes (http, https, mailto) and blocks unsafe schemes', async () => {
  const opened: string[] = [];
  const { adapter } = setup({}, { openExternalUrl: (u) => void opened.push(u) });

  await adapter.openExternalUrl!('https://example.com/docs');
  await adapter.openExternalUrl!('  http://example.com  ');
  await adapter.openExternalUrl!('MAILTO:team@example.com');
  assert.deepEqual(opened, ['https://example.com/docs', 'http://example.com', 'MAILTO:team@example.com']);

  for (const bad of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'vbscript:msgbox(1)', '']) {
    await assert.rejects(adapter.openExternalUrl!(bad), /Blocked external URL/);
  }
  assert.equal(opened.length, 3);
});

test('read-only mode exposes capabilities.readOnly and blocks all mutating operations', async () => {
  const { adapter, store } = setup({ 'docs/a.md': '# A', 'docs/d.html': '<svg/>' }, { readOnly: true });
  assert.equal(adapter.capabilities.readOnly, true);

  // Reading still works
  assert.equal(await adapter.readFile('docs/a.md'), '# A');
  assert.deepEqual(await adapter.readHtmlDiagrams('docs/a.md', ['d.html']), { 'd.html': '<svg/>' });

  // Mutating operations are rejected with a plain-English error
  await assert.rejects(adapter.saveFile('docs/a.md', '# B'), /Folder opened in read-only mode/);
  await assert.rejects(adapter.saveHtmlDiagram('docs/a.md', 'd.html', '<svg id="2"/>'), /Folder opened in read-only mode/);
  await assert.rejects(adapter.saveReviewSnip!('snip.png', btoa('png')), /Folder opened in read-only mode/);
  await assert.rejects(adapter.clearReviewSnips!(), /Folder opened in read-only mode/);

  // Underlying content untouched
  assert.equal(new TextDecoder().decode(await store.readBytes('docs/a.md')), '# A');
});

test('clearAllLocalData clears reviewed copies, saved folder, settings, and access history', async () => {
  const { kept, reviewedCopies: rc } = copiesEnv({ 'memory\u0000a.md': 'old' });
  let folderForgotten = false;
  let storageCleared = false;
  const settingsEvents: string[] = [];
  const historyEvents: number[] = [];
  const { adapter } = setup(
    { 'a.md': 'a' },
    {
      reviewedCopies: { ...rc, clear: async () => void kept.clear() },
      forgetFolder: async () => void (folderForgotten = true),
      clearLocalStorage: () => void (storageCleared = true),
    }
  );
  adapter.onSettingsChanged!((s) => settingsEvents.push(s.fontSize));
  adapter.onAccessHistoryChanged!((h) => historyEvents.push(h.length));

  await adapter.clearAllLocalData!();
  assert.equal(kept.size, 0);
  assert.equal(folderForgotten, true);
  assert.equal(storageCleared, true);
  assert.deepEqual(settingsEvents, ['medium']);
  assert.deepEqual(historyEvents, [0]);
});

/** Minimal in-memory IndexedDB mock sufficient to exercise savedFolder.ts directly in Node. */
function installFakeIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();
  const req = <T>(result: T): IDBRequest<T> => {
    const r = { result, error: null, onsuccess: null as (() => void) | null, onerror: null as (() => void) | null };
    queueMicrotask(() => r.onsuccess?.());
    return r as unknown as IDBRequest<T>;
  };
  const makeStore = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name)!;
    return {
      get: (k: string) => req(map.get(k)),
      put: (v: unknown, k: string) => {
        map.set(k, v);
        return req(k);
      },
      delete: (k: string) => {
        map.delete(k);
        return req(undefined);
      },
      clear: () => {
        map.clear();
        return req(undefined);
      },
      count: () => req(map.size),
      getAllKeys: () => req([...map.keys()]),
      createIndex: () => ({}),
      index: (_idx: string) => ({
        getAllKeys: (range?: { upper: number; upperOpen?: boolean } | null, count?: number) => {
          const sorted = [...map.entries()]
            .map(([k, v]) => ({ k, used: (v as { used: number }).used }))
            .sort((a, b) => a.used - b.used);
          const filtered = range
            ? sorted.filter((e) => (range.upperOpen ? e.used < range.upper : e.used <= range.upper))
            : sorted;
          const keys = (count !== undefined ? filtered.slice(0, count) : filtered).map((e) => e.k);
          return req(keys);
        },
      }),
    };
  };
  const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
  const prevRange = (globalThis as Record<string, unknown>).IDBKeyRange;
  (globalThis as Record<string, unknown>).IDBKeyRange = {
    upperBound: (upper: number, upperOpen = false) => ({ upper, upperOpen }),
  };
  (globalThis as Record<string, unknown>).indexedDB = {
    open: () => {
      const db = {
        objectStoreNames: { contains: (n: string) => stores.has(n) },
        createObjectStore: (n: string) => makeStore(n),
        transaction: (n: string) => ({ objectStore: () => makeStore(n) }),
        close: () => {},
      };
      const r = {
        result: db,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
      };
      queueMicrotask(() => {
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
  return () => {
    (globalThis as Record<string, unknown>).indexedDB = prevIDB;
    (globalThis as Record<string, unknown>).IDBKeyRange = prevRange;
  };
}

test('reviewed copies auto-expire after 30 days and reviewedCopies.clear/forgetFolder wipe IndexedDB', async () => {
  assert.equal(isReviewedCopyExpired(1000, 1000 + MAX_REVIEWED_AGE_MS), false);
  assert.equal(isReviewedCopyExpired(1000, 1000 + MAX_REVIEWED_AGE_MS + 1), true);

  const restore = installFakeIndexedDB();
  try {
    const t0 = 1_700_000_000_000;
    await reviewedCopies.set('proj\u0000old.md', 'old text', t0);
    await reviewedCopies.set('proj\u0000fresh.md', 'fresh text', t0 + 10 * 24 * 60 * 60 * 1000);

    const tAfter31Days = t0 + MAX_REVIEWED_AGE_MS + 1000;
    // Reading an expired copy returns null and deletes it
    assert.equal(await reviewedCopies.get('proj\u0000old.md', tAfter31Days), null);
    // Fresh copy (21 days old) is still returned
    assert.equal(await reviewedCopies.get('proj\u0000fresh.md', tAfter31Days), 'fresh text');

    // Add another old copy and verify keys()/size() prune it
    await reviewedCopies.set('proj\u0000stale.md', 'stale', t0);
    assert.deepEqual(await reviewedCopies.keys('proj\u0000', tAfter31Days), ['proj\u0000fresh.md']);
    assert.equal(await reviewedCopies.size(tAfter31Days), 1);

    // reviewedCopies.clear & forgetFolder
    await saveFolder({ name: 'demo' } as unknown as FileSystemDirectoryHandle);
    assert.ok(await loadFolder());
    await reviewedCopies.clear();
    await forgetFolder();
    assert.equal(await reviewedCopies.size(tAfter31Days), 0);
    assert.equal(await loadFolder(), null);
  } finally {
    restore();
  }
});

test('fsAccessStore.readBytes enforces 50 MB cap before calling file.arrayBuffer()', async () => {
  let arrayBufferCalls = 0;
  const makeRoot = (size: number, content = new Uint8Array([1, 2, 3])) =>
    ({
      name: 'mock-root',
      getFileHandle: async () => ({
        getFile: async () => ({
          size,
          lastModified: 1,
          arrayBuffer: async () => {
            arrayBufferCalls++;
            return content.buffer;
          },
        }),
      }),
    }) as unknown as FileSystemDirectoryHandle;

  const overLimit = createFsAccessStore(makeRoot(MAX_WEB_READ_BYTES + 1));
  await assert.rejects(overLimit.readBytes('huge.bin'), /too large/i);
  assert.equal(arrayBufferCalls, 0, 'arrayBuffer must not be called when file exceeds size cap');

  const atLimit = createFsAccessStore(makeRoot(MAX_WEB_READ_BYTES, new Uint8Array([9, 8])));
  const bytes = await atLimit.readBytes('ok.bin');
  assert.deepEqual([...bytes], [9, 8]);
  assert.equal(arrayBufferCalls, 1);
});

test('memoryStore.createDir tracks empty folders and uses Date.now() for initial modifiedAt', async () => {
  const before = Date.now();
  const store = createMemoryStore({ 'a.md': '# A' });
  const after = Date.now();
  const info = await store.info('a.md');
  assert.ok(info && info.modifiedAt >= before && info.modifiedAt <= after);

  await store.createDir('empty/nested');
  assert.deepEqual(await store.list(''), [
    { name: 'a.md', kind: 'file' },
    { name: 'empty', kind: 'dir' },
  ]);
  assert.deepEqual(await store.list('empty'), [{ name: 'nested', kind: 'dir' }]);
  assert.deepEqual(await store.list('empty/nested'), []);

  await store.remove('empty');
  assert.deepEqual(await store.list(''), [{ name: 'a.md', kind: 'file' }]);
});

test('fileOp: newFile and newFolder create items, emit treeChanged and activity, and reject duplicates', async () => {
  const { adapter, store } = setup({ 'docs/existing.md': '# Existing' });
  let reloads = 0;
  const activity: [string, string][] = [];
  adapter.onTreeChanged!(() => reloads++);
  adapter.onFileActivity!((p, k) => activity.push([p, k ?? 'changed']));

  const createdFile = await adapter.fileOp!({ op: 'newFile', dir: 'docs', name: 'notes' });
  assert.deepEqual(createdFile, { paths: ['docs/notes.md'] });
  assert.equal(await adapter.readFile('docs/notes.md'), '# notes\n');

  const createdFolder = await adapter.fileOp!({ op: 'newFolder', dir: 'docs', name: 'empty-sub' });
  assert.deepEqual(createdFolder, { paths: ['docs/empty-sub'] });
  const tree = await adapter.listTree();
  assert.equal(tree[0].children?.some((c) => c.name === 'empty-sub' && c.kind === 'dir'), true);

  assert.equal(reloads, 2);
  assert.deepEqual(activity, [['docs/notes.md', 'created']]);

  await assert.rejects(adapter.fileOp!({ op: 'newFile', dir: 'docs', name: 'existing.md' }), /already exists/);
  await assert.rejects(adapter.fileOp!({ op: 'newFolder', dir: 'docs', name: 'empty-sub' }), /already exists/);
  await assert.rejects(adapter.fileOp!({ op: 'newFile', dir: '', name: 'bad/name' }), /not a valid/);
  assert.ok(await store.info('docs/notes.md'));
});

test('fileOp: rename and move rewrite relative Markdown links and track open file', async () => {
  const confirms: string[] = [];
  const { adapter, store, calls } = setup(
    {
      'docs/a.md': '# A\nSee [b](./b.md)\n',
      'docs/b.md': '# B\nBack to [a](./a.md)\n',
      'index.md': '# Home\nLink: [B](docs/b.md#top)\n',
    },
    {
      confirm: async (req) => {
        confirms.push(req.title);
        return req.buttons[0].id;
      },
    }
  );
  await adapter.openFile('docs/b.md');
  const switched: string[] = [];
  adapter.onSwitchFile!((p) => switched.push(p));

  const renamed = await adapter.fileOp!({ op: 'rename', path: 'docs/b.md', newName: 'beta.md' });
  assert.deepEqual(renamed, { paths: ['docs/beta.md'] });
  assert.equal(confirms.includes('Update links?'), true);
  assert.equal(await store.info('docs/b.md'), null);
  assert.match(await adapter.readFile('docs/a.md'), /\[b\]\(\.\/beta\.md\)/);
  assert.match(await adapter.readFile('index.md'), /\[B\]\(docs\/beta\.md#top\)/);
  assert.equal(await adapter.getActivePath(), 'docs/beta.md');
  assert.deepEqual(switched, ['docs/beta.md']);
  assert.equal(calls.shown.at(-1), 'docs/beta.md');

  await adapter.fileOp!({ op: 'newFolder', dir: '', name: 'archive' });
  const moved = await adapter.fileOp!({ op: 'move', paths: ['docs/beta.md'], targetDir: 'archive' });
  assert.deepEqual(moved, { paths: ['archive/beta.md'] });
  assert.match(await adapter.readFile('docs/a.md'), /\.\.\/archive\/beta\.md/);
  assert.match(await adapter.readFile('archive/beta.md'), /\.\.\/docs\/a\.md/);
});

test('fileOp: copy, duplicate, clipboard/paste, and delete with confirmation', async () => {
  let deleteChoice: string | null = null;
  const { adapter, store, calls } = setup(
    {
      'docs/a.md': '# A\nSee [b](./b.md)\n',
      'docs/b.md': '# B\n',
    },
    {
      confirm: async (req) => {
        if (req.title.startsWith('Delete')) return deleteChoice;
        return req.buttons[0].id;
      },
    }
  );

  // Duplicate creates "a copy.md" and keeps relative link to ./b.md
  const dup = await adapter.fileOp!({ op: 'duplicate', paths: ['docs/a.md'] });
  assert.deepEqual(dup, { paths: ['docs/a copy.md'] });
  assert.match(await adapter.readFile('docs/a copy.md'), /\.\/b\.md/);

  // Copy to root rewrites ./b.md -> ./docs/b.md
  const copied = await adapter.fileOp!({ op: 'copy', paths: ['docs/a.md'], targetDir: '' });
  assert.deepEqual(copied, { paths: ['a.md'] });
  assert.match(await adapter.readFile('a.md'), /\.\/docs\/b\.md/);

  // Clipboard copy + paste
  await adapter.fileOp!({ op: 'clipboard', paths: ['docs/b.md'], cut: false });
  const pasted = await adapter.fileOp!({ op: 'paste', targetDir: '' });
  assert.deepEqual(pasted, { paths: ['b.md'] });

  // Delete cancelled
  deleteChoice = null;
  await adapter.fileOp!({ op: 'delete', paths: ['b.md'] });
  assert.ok(await store.info('b.md'));

  // Delete confirmed
  deleteChoice = 'delete';
  await adapter.fileOp!({ op: 'delete', paths: ['b.md'] });
  assert.equal(await store.info('b.md'), null);

  // copyPath, copyText, reveal (no-op)
  await adapter.fileOp!({ op: 'copyPath', paths: ['docs/a.md'] });
  await adapter.fileOp!({ op: 'copyText', text: 'hello' });
  // The list's own copy comes first: it replaces files copied in the OS.
  assert.deepEqual(calls.copied, ['docs/b.md', 'docs/a.md', 'hello']);
  assert.deepEqual(await adapter.fileOp!({ op: 'reveal', path: 'docs/a.md' }), { paths: [] });
});

test('fileOp: import, pickImport, and read-only enforcement', async () => {
  const { adapter } = setup(
    {},
    {
      pickImportFiles: async () => [{ name: 'picked.txt', bytes: enc.encode('hi') }],
    }
  );
  const imported = await adapter.fileOp!({
    op: 'import',
    targetDir: 'in',
    files: [{ name: 'note.md', base64: btoa('# Note') }],
  });
  assert.deepEqual(imported, { paths: ['in/note.md'] });
  assert.equal(await adapter.readFile('in/note.md'), '# Note');

  const picked = await adapter.fileOp!({ op: 'pickImport', targetDir: 'in' });
  assert.deepEqual(picked, { paths: ['in/picked.txt'] });
  assert.equal(await adapter.readFile('in/picked.txt'), 'hi');

  const ro = setup({}, { readOnly: true }).adapter;
  await assert.rejects(ro.fileOp!({ op: 'newFile', dir: '', name: 'x.md' }), /read-only/i);
});

test('savePastedAsset: saves into <docDir>/assets/ for root and nested docs with collision dedup', async () => {
  const { adapter, store } = setup({
    'doc.md': '# Root',
    'specs/a/doc.md': '# Nested',
  });
  let treeReloads = 0;
  adapter.onTreeChanged!(() => treeReloads++);

  // Root-level doc -> writes assets/<name> and returns assets/<name>
  const p1 = await adapter.savePastedAsset('doc.md', 'pasted-20261209-221500.png', btoa('img-1'));
  assert.equal(p1, 'assets/pasted-20261209-221500.png');
  assert.equal(new TextDecoder().decode(await store.readBytes('assets/pasted-20261209-221500.png')), 'img-1');

  // Collision deduplication: -2, -3
  const p2 = await adapter.savePastedAsset('doc.md', 'pasted-20261209-221500.png', btoa('img-2'));
  assert.equal(p2, 'assets/pasted-20261209-221500-2.png');
  assert.equal(new TextDecoder().decode(await store.readBytes('assets/pasted-20261209-221500-2.png')), 'img-2');

  const p3 = await adapter.savePastedAsset('doc.md', 'pasted-20261209-221500.png', btoa('img-3'));
  assert.equal(p3, 'assets/pasted-20261209-221500-3.png');

  // Nested doc -> writes specs/a/assets/<name> and returns relative assets/<name>
  const nested = await adapter.savePastedAsset('specs/a/doc.md', 'diagram.webp', btoa('webp-bytes'));
  assert.equal(nested, 'assets/diagram.webp');
  assert.equal(new TextDecoder().decode(await store.readBytes('specs/a/assets/diagram.webp')), 'webp-bytes');
  assert.equal(treeReloads, 4);
});

test('savePastedAsset: sanitizes filenames, blocks traversal, enforces 50 MB limit and read-only', async () => {
  const { adapter, store } = setup({ 'specs/a/doc.md': '# Nested' });

  // Path components stripped from fileName so ../evil.png cannot escape assets/
  const evil = await adapter.savePastedAsset('specs/a/doc.md', '../evil.png', btoa('safe'));
  assert.equal(evil, 'assets/evil.png');
  assert.equal(await store.info('specs/a/evil.png'), null);
  assert.equal(await store.info('evil.png'), null);
  assert.ok(await store.info('specs/a/assets/evil.png'));

  // Empty/dot names fall back to pasted.png; unsafe chars & extensions sanitized
  assert.equal(await adapter.savePastedAsset('specs/a/doc.md', '..', btoa('a')), 'assets/pasted.png');
  assert.equal(await adapter.savePastedAsset('specs/a/doc.md', '', btoa('b')), 'assets/pasted-2.png');
  assert.equal(
    await adapter.savePastedAsset('specs/a/doc.md', 'My Shot (1).HTML', btoa('c')),
    'assets/My-Shot-1.png'
  );

  // Path traversal in docRelativePath is rejected
  await assert.rejects(adapter.savePastedAsset('../outside.md', 'img.png', btoa('x')), /outside/i);
  await assert.rejects(adapter.savePastedAsset('', 'img.png', btoa('x')), /outside/i);

  // >50 MB payload rejected before write
  const oversizeB64 = 'A'.repeat(Math.ceil(((50 * 1024 * 1024 + 3) * 4) / 3));
  await assert.rejects(adapter.savePastedAsset('specs/a/doc.md', 'huge.png', oversizeB64), /50 MB/);
  assert.equal(await store.info('specs/a/assets/huge.png'), null);

  // Read-only mode rejected
  const ro = setup({ 'doc.md': '' }, { readOnly: true }).adapter;
  await assert.rejects(ro.savePastedAsset('doc.md', 'img.png', btoa('x')), /read-only/i);
});


test('searchText skips .msg files and preserves exact ordered hits across parallel batches', async () => {
  const files: Record<string, string> = { 'mail.msg': 'needle in msg' };
  for (let i = 0; i < 20; i++) {
    const num = String(i).padStart(2, '0');
    files[`docs/f${num}.md`] = `# Heading ${num}\n\nLine with needle ${num}.\n`;
  }
  const { adapter } = setup(files);
  const fullHits = await adapter.searchText!('needle', { scope: 'full', limit: 25 });
  assert.equal(fullHits.some((h) => h.path === 'mail.msg'), false);
  assert.equal(fullHits.length, 20);
  assert.deepEqual(
    fullHits.map((h) => h.path),
    Array.from({ length: 20 }, (_, i) => `docs/f${String(i).padStart(2, '0')}.md`)
  );
  const capped = await adapter.searchText!('needle', { scope: 'full', limit: 5 });
  assert.equal(capped.length, 5);
  assert.deepEqual(
    capped.map((h) => h.path),
    Array.from({ length: 5 }, (_, i) => `docs/f${String(i).padStart(2, '0')}.md`)
  );
});

test('import op creates nested folders and empty directories, renames colliding root once, and rejects traversal', async () => {
  const { adapter, store } = setup({
    'specs/existing/old.md': '# Old',
  });

  // Drop a new folder with nested file + empty subfolder into specs
  const res1 = await adapter.fileOp!({
    op: 'import',
    targetDir: 'specs',
    dirs: ['pack', 'pack/empty-sub', 'pack/nested'],
    files: [
      { name: 'pack/readme.md', base64: btoa('# Pack') },
      { name: 'pack/nested/spec.md', base64: btoa('# Nested') },
      { name: 'loose.md', base64: btoa('# Loose') },
    ],
  });
  assert.deepEqual(res1.paths, ['specs/pack', 'specs/loose.md']);
  assert.equal(await adapter.readFile('specs/pack/readme.md'), '# Pack');
  assert.equal(await adapter.readFile('specs/pack/nested/spec.md'), '# Nested');
  assert.equal(await adapter.readFile('specs/loose.md'), '# Loose');
  assert.deepEqual(await store.list('specs/pack/empty-sub'), []);

  // Dropping a folder whose top-level name collides renames the root folder once for all children
  const res2 = await adapter.fileOp!({
    op: 'import',
    targetDir: 'specs',
    dirs: ['existing', 'existing/sub'],
    files: [{ name: 'existing/sub/new.md', base64: btoa('# New') }],
  });
  assert.deepEqual(res2.paths, ['specs/existing 2']);
  assert.equal(await adapter.readFile('specs/existing/old.md'), '# Old');
  assert.equal(await adapter.readFile('specs/existing 2/sub/new.md'), '# New');

  // Path traversal and invalid segments are rejected
  await assert.rejects(
    adapter.fileOp!({
      op: 'import',
      targetDir: 'specs',
      files: [{ name: '../escape.md', base64: btoa('x') }],
    }),
    /not a valid/i
  );
  await assert.rejects(
    adapter.fileOp!({
      op: 'import',
      targetDir: 'specs',
      dirs: ['ok', 'bad/../../escape'],
      files: [],
    }),
    /not a valid/i
  );
  await assert.rejects(
    adapter.fileOp!({
      op: 'import',
      targetDir: 'specs',
      files: [{ name: 'a\\b.md', base64: btoa('x') }],
    }),
    /not a valid/i
  );
});

test('fileOp: a folder with an unreadable part is not moved, renamed or copied', async () => {
  const store = failingStore({ 'd/a.md': 'A', 'd/sub/b.md': 'B', 'to/x.md': 'X' }, ['d/sub']);
  const adapter = adapterFor(store);
  await assert.rejects(adapter.fileOp!({ op: 'rename', path: 'd', newName: 'e' }), /Cannot read everything/);
  await assert.rejects(adapter.fileOp!({ op: 'move', paths: ['d'], targetDir: 'to' }), /Cannot read everything/);
  await assert.rejects(adapter.fileOp!({ op: 'copy', paths: ['d'], targetDir: 'to' }), /Cannot read everything/);
  assert.notEqual(await store.info('d/a.md'), null);
  assert.notEqual(await store.info('d/sub/b.md'), null);
  assert.equal(await store.info('e/a.md'), null);
  assert.equal(await store.info('to/d/a.md'), null);
});

test('fsAccessStore.list: strict rejects a listing that stops part way', async () => {
  const handle = {
    name: 'root',
    async *values() {
      yield { name: 'a.md', kind: 'file' };
      throw new Error('locked');
    },
  } as unknown as FileSystemDirectoryHandle;
  const store = createFsAccessStore(handle);
  assert.deepEqual(await store.list(''), [{ name: 'a.md', kind: 'file' }]);
  await assert.rejects(store.list('', { strict: true }), /locked/);
});

test('fileOp: moving two items with the same name into one folder moves nothing', async () => {
  const { adapter, store } = setup({ 'a/x.md': 'A', 'b/X.md': 'B', 'c/y.md': 'Y' });
  await assert.rejects(adapter.fileOp!({ op: 'move', paths: ['a/x.md', 'b/X.md'], targetDir: 'c' }), /Two of the selected/);
  assert.equal(await adapter.readFile('a/x.md'), 'A');
  assert.equal(await adapter.readFile('b/X.md'), 'B');
  assert.equal(await store.info('c/x.md'), null);
});

test('fileOp: an edit made while the link question is open is kept', async () => {
  const files = { 'a.md': '[b](b.md)\n', 'b.md': '# B\n' };
  const { adapter, store } = setup(files, {
    confirm: async (req) => {
      await store.writeBytes('a.md', new TextEncoder().encode('[b](b.md)\nagent edit\n'));
      return req.buttons[0].id;
    },
  });
  await adapter.fileOp!({ op: 'rename', path: 'b.md', newName: 'c.md' });
  assert.equal(await adapter.readFile('a.md'), '[b](c.md)\nagent edit\n');
});

test('fileOp: renaming the open file tells the page which path it had', async () => {
  const { adapter } = setup({ 'a.md': '# A' });
  await adapter.openFile('a.md');
  const seen: unknown[] = [];
  adapter.onSwitchFile!((path, _heading, opts) => seen.push([path, opts]));
  await adapter.fileOp!({ op: 'rename', path: 'a.md', newName: 'b.md' });
  assert.deepEqual(seen, [['b.md', { movedFrom: 'a.md' }]]);
});

test('searchText: an aborted search rejects with AbortError and stops reading', async () => {
  const inner = createMemoryStore(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`f${i}.md`, 'needle'])));
  const stop = new AbortController();
  let reads = 0;
  const adapter = adapterFor({
    ...inner,
    readBytes: async (p) => {
      reads++;
      stop.abort();
      return inner.readBytes(p);
    },
  });
  await assert.rejects(adapter.searchText!('needle', { signal: stop.signal }), { name: 'AbortError' });
  assert.ok(reads <= 8, `read ${reads} files`);
});

test('reviewed copies and history use the folder id, and other tabs are told', async () => {
  const { kept, reviewedCopies } = copiesEnv({ 'memory\u0000a.md': 'first folder' });
  const told: string[] = [];
  const histories: string[] = [];
  const { adapter } = setup(
    { 'a.md': '# A' },
    {
      reviewedCopies,
      workspaceKey: 'memory\u00012',
      announceReviewed: (p) => told.push(p),
      onReviewedElsewhere: (cb) => (cb('../x.md'), cb('a.md'), () => {}),
      storeAccessHistory: (key) => void histories.push(key),
    }
  );
  assert.equal(await adapter.getReviewedCopy!('a.md'), null);
  await adapter.saveReviewedCopy!('a.md', 'second');
  await adapter.deleteReviewedCopy!('a.md');
  await adapter.saveAccessHistory!([]);
  assert.equal(kept.get('memory\u0000a.md'), 'first folder');
  assert.deepEqual(told, ['a.md', 'a.md']);
  assert.deepEqual(histories, ['memory\u00012']);
  const heard: string[] = [];
  adapter.onReviewedCopyChanged!((p) => heard.push(p));
  assert.deepEqual(heard, ['a.md']);
});

test('the first folder with a name keeps the bare name; a second one gets its own id', async () => {
  const handle = (name: string, disk: string) =>
    ({ name, disk, isSameEntry: async (o: { disk: string }) => o.disk === disk }) as unknown as FileSystemDirectoryHandle;
  const first = handle('docs', '/a');
  assert.deepEqual(await matchFolderId(first, []), { id: 'docs', isNew: true });
  const known = [{ id: 'docs', handle: first }];
  assert.deepEqual(await matchFolderId(handle('docs', '/a'), known), { id: 'docs', isNew: false });
  assert.deepEqual(await matchFolderId(handle('docs', '/b'), known, () => 'u'), { id: 'docs\u0001u', isNew: true });
});

test('link updates keep a BOM and leave files that are not UTF-8 untouched', async () => {
  const { adapter, store } = setup({ 'b.md': '# B\n' });
  const bom = [0xef, 0xbb, 0xbf];
  await store.writeBytes('bom.md', new Uint8Array([...bom, ...enc.encode('[b](b.md)\n')]));
  const latin1 = new Uint8Array([0xe9, 0x20, ...enc.encode('[b](b.md)\n')]);
  await store.writeBytes('latin.md', latin1);
  await adapter.fileOp!({ op: 'rename', path: 'b.md', newName: 'c.md' });
  assert.deepEqual([...(await store.readBytes('bom.md'))], [...bom, ...enc.encode('[b](c.md)\n')]);
  assert.deepEqual(await store.readBytes('latin.md'), latin1);
  await adapter.fileOp!({ op: 'copy', paths: ['latin.md'], targetDir: 'sub' });
  assert.deepEqual(await store.readBytes('sub/latin.md'), latin1);
});

test('images with the same name in different folders get separate addresses', async () => {
  const { adapter } = setup(
    { 'a/logo.png': 'a', 'b/logo.png': 'b' },
    { assetUrl: (_name, _bytes, path) => path }
  );
  assert.equal(await adapter.getAssetUrl!('a/logo.png'), 'a/logo.png');
  assert.equal(await adapter.getAssetUrl!('b/logo.png'), 'b/logo.png');
});

test('a write made while the file is being read is still reported', async () => {
  const inner = createMemoryStore({ 'a.md': 'v1' });
  let race = true;
  const adapter = adapterFor({
    ...inner,
    readBytes: async (p) => {
      const bytes = await inner.readBytes(p);
      if (race) {
        race = false;
        await inner.writeBytes(p, enc.encode('v2 longer'));
      }
      return bytes;
    },
  });
  const seen: string[] = [];
  adapter.onExternalChange((e) => seen.push(e.content));
  await adapter.openFile('a.md');
  assert.equal(await adapter.readFile('a.md'), 'v1');
  await adapter.checkForChanges(false);
  assert.deepEqual(seen, ['v2 longer']);
});

test('a slow sweep of closed files waits 10 times as long before the next', async () => {
  const inner = createMemoryStore({ 'b.md': 'b' });
  let t = 1000;
  let stats = 0;
  const adapter = createWebAdapter(
    {
      ...inner,
      info: async (p) => {
        stats++;
        t += 2000;
        return inner.info(p);
      },
    },
    {
      initialPath: '', initialHeading: null, loadSettings: () => null, storeSettings: () => {},
      getTheme: () => 'dark', onThemeChange: () => {}, copyText: async () => {}, showingFile: () => {},
      openTab: () => {}, openRaw: () => {}, assetUrl: (n) => n, now: () => t,
    }
  );
  await adapter.listTree();
  await adapter.checkForChanges(false);
  t += 19000;
  await adapter.checkForChanges(false);
  assert.equal(stats, 1);
  t += 1000;
  await adapter.checkForChanges(false);
  assert.equal(stats, 2);
});

test('getFileMtimes reports Markdown files only', async () => {
  const { adapter, store } = setup({ 'docs/a.md': 'a', 'n.txt': 't' });
  assert.deepEqual(await adapter.getFileMtimes!(), {
    'docs/a.md': (await store.info('docs/a.md'))!.modifiedAt,
  });
});

test('readMarkdownFiles returns readable Markdown inside the folder only', async () => {
  const { adapter } = setup({
    'docs/a.md': '# A',
    'b.markdown': '# B',
    'c.txt': 'text',
    'big.md': 'x'.repeat(1024 * 1024 + 1),
  });
  const files = await adapter.readMarkdownFiles!([
    'docs/a.md', 'missing.md', 'b.markdown', 'c.txt', 'big.md', '../x.md', '/abs.md', 'C:/x.md',
  ]);
  assert.deepEqual(files, [
    { path: 'docs/a.md', text: '# A' },
    { path: 'b.markdown', text: '# B' },
  ]);
});

test('spec board settings are kept for each opened folder', async () => {
  let saved: string | null = null;
  const open = (workspaceKey: string) =>
    setup({}, { workspaceKey, loadSettings: () => saved, storeSettings: (json) => void (saved = json) }).adapter;
  const a = open('a');
  const b = open('b');

  await a.saveSettings({ ...(await a.getSettings()), theme: 'dark', specsOpen: false, specScope: 'a.md' });
  assert.equal((await b.getSettings()).specsOpen, undefined);
  assert.equal((await b.getSettings()).theme, 'dark');

  await b.saveSettings({ ...(await b.getSettings()), specScope: 'b.md' });
  assert.equal((await a.getSettings()).specScope, 'a.md');
  assert.equal((await a.getSettings()).specsOpen, false);
  assert.equal((await b.getSettings()).specScope, 'b.md');
  assert.equal(JSON.parse(saved!).specsOpen, undefined);
});

test('a new tab keeps the asked tab of a spec page, and the page address gives it to the first load', async () => {
  const opened: unknown[][] = [];
  const { adapter } = setup({ 'docs/b.md': '' }, { initialView: 'list', openTab: (...args) => void opened.push(args) });
  assert.equal(adapter.initialView, 'list');
  await adapter.openInNewTab!('docs/b.md', null, undefined, 'spec');
  assert.deepEqual(opened, [['docs/b.md', null, 'spec']]);
});

test('a new tab with an empty path opens Home', async () => {
  const { adapter, calls } = setup({});
  await adapter.openInNewTab!('');
  assert.deepEqual(calls.tabs, [['', null]]);
});

test('a nested .spec-explorer.yaml next to the open file never stands in for the one at the top', async () => {
  const nested = 'pinned:\n  - theirs.md\n';
  const { adapter } = setup({ 'sub/a.md': '# A', 'sub/.spec-explorer.yaml': nested });
  await adapter.openFile('sub/a.md');
  const file = createSpecConfigFile(adapter);
  assert.equal(await file.read(), '');
  await file.update((old) => `${old}pinned:\n  - mine.md\n`);
  assert.equal(await adapter.readFile('.spec-explorer.yaml'), 'pinned:\n  - mine.md\n');
  assert.equal(await adapter.readFile('sub/.spec-explorer.yaml'), nested);
  assert.equal(await file.read(), 'pinned:\n  - mine.md\n');
});
