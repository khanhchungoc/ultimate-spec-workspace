import test from 'node:test';
import assert from 'node:assert/strict';
import { createColumnSearch, type ColumnSearchHost } from '../src/ui/columnSearch.ts';
import type { ColumnBrowser } from '../src/ui/columnBrowser.ts';
import type { SuggestGroup, SuggestItem } from '../src/search.ts';
import { StubEl } from './stubDom.ts';

const file = (path: string): SuggestItem => ({ group: 'files', id: `file:${path}`, label: path, path, kind: 'file', score: 10 });
const files = (items: SuggestItem[]): SuggestGroup => ({ kind: 'files', title: 'Files', items });
const folders = (...names: string[]): SuggestGroup => ({
  kind: 'folders',
  title: 'Folders',
  items: names.map((n) => ({ group: 'folders' as const, id: `folder:${n}`, label: n, path: n, kind: 'dir' as const, score: 5 })),
});

/** The search box on a column browser that only records which folder it shows. */
function mount(over: Partial<ColumnSearchHost> = {}) {
  const made: StubEl[] = [];
  const doc = { createElement: () => made[made.push(new StubEl(doc)) - 1] };
  const el = new StubEl(doc);
  const shown: string[] = [];
  const log: string[] = [];
  const queries: Array<[string, string]> = [];
  let columnsFocused = 0;
  const browser = {
    el,
    focus: () => columnsFocused++,
    showFile: (path: string) => shown.push(`file:${path}`),
    show(dir: string) {
      shown.push(dir);
      box.setFolder(dir);
    },
  };
  const host: ColumnSearchHost = {
    getSuggestions: (q, within) => {
      queries.push([q, within]);
      return [files([file('docs/spec.md')])];
    },
    getScope: () => 'spec',
    setScope: (scope) => log.push(`scope:${scope}`),
    recentQueries: () => [],
    recordQuery: (q) => log.push(`record:${q}`),
    onSelect: (item) => log.push(`select:${item.path}`),
    onOpenPath: (path) => {
      log.push(`path:${path}`);
    },
    ...over,
  };
  const box = createColumnSearch(browser as unknown as ColumnBrowser, host, {
    rootName: () => 'my-specs',
    picked: () => log.push('picked'),
    cleared: () => log.push('cleared'),
  });
  box.setFolder('');
  const [field, quick, results] = made;
  const input = field.querySelector('input');
  const scope = field.querySelector('.sb-colb-scope');

  const type = (text: string) => {
    input.value = text;
    input.fire('input');
  };
  /** A key in the box: the event goes on to the row around it unless stopped. */
  const key = (name: string) => {
    let stopped = false;
    const e = { key: name, preventDefault() {}, stopPropagation: () => (stopped = true) };
    input.fire('keydown', e);
    if (!stopped) field.fire('keydown', e);
    return stopped;
  };
  const press = (sel: string, dataset: Record<string, string> = {}, extra: Record<string, unknown> = {}) => {
    const target = { dataset, closest: (s: string) => (s === sel ? target : null), getAttribute: () => null };
    results.fire('click', { target, stopPropagation() {}, ...extra });
  };
  return {
    box, el, input, field, quick, results, shown, log, queries, type, key, press,
    label: () => scope.querySelector('span').textContent,
    widen: field.querySelector('.sb-colb-widen'),
    columnsFocused: () => columnsFocused,
  };
}

const wait = () => new Promise((r) => setTimeout(r, 200));

test('the label and the placeholder name the folder that the columns have selected', () => {
  const s = mount();
  assert.equal(s.label(), 'my-specs');
  assert.equal(s.widen.hidden, true);
  assert.equal(s.input.attrs.get('aria-label'), 'Search the whole workspace');

  s.box.setFolder('docs/plans');
  assert.equal(s.label(), 'plans');
  assert.equal(s.widen.hidden, false);
  assert.equal(s.input.attrs.get('aria-label'), 'Search in plans');
  s.type('a');
  assert.deepEqual(s.queries.at(-1), ['a', 'docs/plans']);
});

test('the searched folder stays while text is typed, also when the columns get another one', () => {
  const s = mount();
  s.box.setFolder('docs');
  s.type('spec');
  s.box.setFolder('archive');
  assert.equal(s.label(), 'docs');
  s.type('specs');
  assert.deepEqual(s.queries.at(-1), ['specs', 'docs']);
  s.type('');
  assert.equal(s.label(), 'archive', 'the empty box follows the columns again');
});

test('the × on the label widens to the workspace and keeps the text', () => {
  const s = mount();
  s.box.setFolder('docs');
  s.type('spec');
  s.widen.fire('click');
  assert.deepEqual(s.shown, ['']);
  assert.equal(s.input.value, 'spec');
  assert.equal(s.label(), 'my-specs');
  assert.deepEqual(s.queries.at(-1), ['spec', '']);
  assert.equal(s.widen.hidden, true);
  assert.ok(s.input.focused > 0);
});

test('Escape empties the box and shows the columns first, then goes on to close them', () => {
  const s = mount();
  s.type('spec');
  assert.equal(s.results.hidden, false);
  assert.equal(s.el.classes.has('is-searching'), true);
  assert.equal(s.box.active(), true);

  assert.equal(s.key('Escape'), true, 'the dropdown must not get this one');
  assert.equal(s.input.value, '');
  assert.equal(s.results.hidden, true);
  assert.equal(s.el.classes.has('is-searching'), false);
  assert.ok(s.log.includes('cleared'));

  let stopped = false;
  s.field.fire('keydown', { key: 'Escape', preventDefault() {}, stopPropagation: () => (stopped = true) });
  assert.equal(stopped, false);
});

test('arrows choose a result and Enter opens it; with an empty box ArrowDown enters the columns', () => {
  const s = mount();
  s.key('ArrowDown');
  assert.equal(s.columnsFocused(), 1);

  s.type('spec');
  s.key('ArrowDown');
  assert.match(s.input.attrs.get('aria-activedescendant') ?? '', /-0$/);
  s.key('Enter');
  assert.deepEqual(s.log.filter((l) => l !== 'cleared'), ['record:spec', 'picked', 'select:docs/spec.md']);
  assert.equal(s.input.value, '');
});

test('a pasted path opens; text that opens nothing goes to the full search of the folder', () => {
  const full: Array<Array<string | undefined>> = [];
  const opens = mount({ onFullSearch: (q, within) => full.push([q, within]) });
  opens.type('docs/spec.md:12');
  opens.key('Enter');
  assert.ok(opens.log.includes('path:docs/spec.md:12'));
  assert.equal(full.length, 0);

  const misses = mount({ onOpenPath: () => false, onFullSearch: (q, within) => full.push([q, within]) });
  misses.box.setFolder('docs');
  misses.type('no/such.md');
  misses.key('Enter');
  assert.deepEqual(full, [['no/such.md', 'docs']]);
});

test('a pasted link is suggested for as the text that the app makes of it', () => {
  const s = mount({ cleanQuery: (q) => q.replace('file://', '') });
  s.type('file://docs');
  assert.deepEqual(s.queries.at(-1), ['docs', '']);
});

test('late text results of an older query are ignored, and a new query or reset aborts the search', async () => {
  const signals: AbortSignal[] = [];
  const answers: Array<{ resolve(g: SuggestGroup[]): void; reject(e: unknown): void }> = [];
  const s = mount({
    searchText: (_q, _within, signal) => {
      signals.push(signal);
      return new Promise((resolve, reject) => answers.push({ resolve, reject }));
    },
  });
  const textHits = (snippet: string): SuggestGroup[] => [
    { kind: 'text', title: 'Text matches', items: [{ group: 'text', id: snippet, label: snippet, path: 'a.md', score: 1, line: 1 }] },
  ];
  s.type('refund');
  await wait();
  s.type('refunds');
  assert.equal(signals[0].aborted, true);
  await wait();
  answers[1].resolve(textHits('newer answer'));
  await wait();
  answers[0].resolve(textHits('older answer'));
  await wait();
  assert.match(s.results.innerHTML, /newer answer/);
  assert.doesNotMatch(s.results.innerHTML, /older answer/);

  s.type('refunded');
  await wait();
  answers[2].reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
  await wait();
  // A cancelled search is not shown as a failure.
  assert.doesNotMatch(s.results.innerHTML, /Text search failed/);
  s.box.reset();
  assert.equal(signals[2].aborted, true);
});

test('Show more expands a group with the keyboard, and a new query collapses it', () => {
  const s = mount({ getSuggestions: () => [files(Array.from({ length: 12 }, (_, i) => file(`f${i}.md`)))] });
  s.type('f');
  assert.match(s.results.innerHTML, /Show 7 more files/);
  for (let i = 0; i < 6; i++) s.key('ArrowDown');
  s.key('Enter');
  assert.equal(s.log.some((l) => l.startsWith('select:')), false, 'Enter on Show more opens nothing');
  assert.doesNotMatch(s.results.innerHTML, /Show 7 more files/);
  s.type('f1');
  assert.match(s.results.innerHTML, /Show 7 more files/);
});

test('a recent search chip searches again, and a bookmark chip opens', () => {
  const bookmark: SuggestItem = { group: 'bookmarks', id: 'b', label: 'Notes', path: 'notes.md', score: 1 };
  const s = mount({
    recentQueries: () => ['auth'],
    getSuggestions: (q) => (q ? [files([file('docs/auth.md')])] : [{ kind: 'bookmarks', title: 'Bookmarks', items: [bookmark] }]),
  });
  s.box.reset();
  assert.match(s.quick.innerHTML, /data-recent-query="auth"/);
  assert.match(s.quick.innerHTML, /data-bookmark="0"[^>]*>Notes</);
  const chip = (dataset: Record<string, string>) => {
    const target = { dataset, closest: (sel: string) => (sel === '.sb-addr-recent-chip' ? target : null) };
    s.quick.fire('click', { target });
  };
  chip({ recentQuery: 'auth' });
  assert.equal(s.input.value, 'auth');
  assert.match(s.results.innerHTML, /docs\/auth\.md/);
  chip({ bookmark: '0' });
  assert.ok(s.log.includes('select:notes.md'));
});

test('a bookmark chip keeps the columns on what the app shows, and else is selected', () => {
  const bookmark = (id: string): SuggestItem => ({ group: 'bookmarks', id, label: id, path: `docs/${id}`, score: 1 });
  const items = ['plans', 'a.md', 'gone.md'].map(bookmark);
  const s = mount({
    getSuggestions: () => [{ kind: 'bookmarks', title: 'Bookmarks', items }],
    openBookmarkInColumns: (item) => (item.id === 'gone.md' ? null : { path: item.path, isDir: item.id === 'plans' }),
  });
  s.box.reset();
  const click = (index: string) => {
    const target = { dataset: { bookmark: index }, closest: (sel: string) => (sel === '.sb-addr-recent-chip' ? target : null) };
    s.quick.fire('click', { target });
  };
  click('0');
  click('1');
  assert.deepEqual(s.shown, ['docs/plans', 'file:docs/a.md']);
  assert.equal(s.log.includes('picked'), false, 'the dropdown is not told to close');
  click('2');
  assert.deepEqual(s.shown.length, 2);
  assert.ok(s.log.includes('picked'));
  assert.ok(s.log.includes('select:docs/gone.md'));
});

test('the folder button of a result empties the box and shows that folder in the columns', () => {
  const s = mount({ getSuggestions: () => [folders('docs')] });
  s.type('doc');
  assert.match(s.results.innerHTML, /sb-addr-folder-search/);
  s.press('.sb-addr-folder-search', { folderPath: 'docs' });
  assert.equal(s.input.value, '');
  assert.deepEqual(s.shown, ['docs']);
  assert.equal(s.label(), 'docs');
});

test('folders of the results expand in place, down to a file that opens', () => {
  const tree: Record<string, { name: string; path: string; kind: 'file' | 'dir' }[]> = {
    docs: [
      { name: 'sub', path: 'docs/sub', kind: 'dir' },
      { name: 'intro.md', path: 'docs/intro.md', kind: 'file' },
    ],
    'docs/sub': [{ name: 'deep.md', path: 'docs/sub/deep.md', kind: 'file' }],
    empty: [],
  };
  const s = mount({ getSuggestions: () => [folders('docs', 'empty')], getFolderChildren: (dir) => tree[dir] ?? [] });
  s.type('d');
  assert.doesNotMatch(s.results.innerHTML, /intro\.md/);
  s.press('.sb-addr-folder-toggle', { toggleDirKey: 'folder:docs', toggleDirPath: 'docs' });
  assert.match(s.results.innerHTML, /intro\.md/);
  s.key('ArrowDown');
  s.key('ArrowDown');
  s.key('Enter');
  assert.match(s.results.innerHTML, /deep\.md/);
  s.key('ArrowDown');
  s.key('Enter');
  assert.ok(s.log.includes('select:docs/sub/deep.md'));

  s.type('e');
  s.press('.sb-addr-folder-toggle', { toggleDirKey: 'folder:empty', toggleDirPath: 'empty' });
  assert.match(s.results.innerHTML, /Empty folder/);
});

test('folder children that load late are shown, and a failed load says so', async () => {
  const loaded = new Map<string, { name: string; path: string; kind: 'file' | 'dir' }[]>();
  let resolve!: () => void;
  let reject!: () => void;
  const s = mount({
    getSuggestions: () => [folders('vendor', 'broken')],
    getFolderChildren: (dir) => loaded.get(dir),
    loadFolderChildren: (dir) =>
      new Promise((ok, fail) => {
        if (dir === 'vendor') {
          resolve = () => {
            loaded.set(dir, [{ name: 'pkg.md', path: 'vendor/pkg.md', kind: 'file' }]);
            ok([]);
          };
        } else reject = () => fail(new Error('disk error'));
      }),
  });
  s.type('v');
  s.press('.sb-addr-folder-toggle', { toggleDirKey: 'folder:vendor', toggleDirPath: 'vendor' });
  assert.match(s.results.innerHTML, /Loading…/);
  resolve();
  await wait();
  assert.match(s.results.innerHTML, /pkg\.md/);
  s.press('.sb-addr-folder-toggle', { toggleDirKey: 'folder:broken', toggleDirPath: 'broken' });
  reject();
  await wait();
  assert.match(s.results.innerHTML, /Could not load folder/);
});

test('a middle click opens a file result in a new tab', () => {
  const tabs: string[] = [];
  const s = mount({ onSelectInNewTab: (item) => tabs.push(item.path) });
  s.type('spec');
  let prevented = false;
  const target = { dataset: { addrIdx: '0' }, closest: (sel: string) => (sel === '.sb-addr-item' ? target : null) };
  s.results.fire('auxclick', { button: 1, target, preventDefault: () => (prevented = true), stopPropagation() {} });
  assert.equal(prevented, true);
  assert.deepEqual(tabs, ['docs/spec.md']);
  assert.equal(s.log.some((l) => l.startsWith('select:')), false);
});
