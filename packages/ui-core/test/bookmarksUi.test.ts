import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKMARKS_MIN_HEIGHT,
  clampBookmarksHeight,
  createBookmarksPane,
  defaultBookmarksHeight,
  renderBookmarkTreeHtml,
} from '../src/ui/bookmarksPane.ts';
import type { SpecItem } from '../src/specBoard.ts';
import { buildSpecModel } from '../src/specView.ts';
import { homeBoardHtml, mountHomePage, renderHomePageHtml } from '../src/ui/homePage.ts';
import {
  buildSuggestSections,
  createAddressBar,
  looksLikePath,
  renderRecentSearchesHtml,
  renderSearchFooterHtml,
  renderSuggestionsHtml,
  renderWithinBannerHtml,
} from '../src/ui/addressBar.ts';
import { buildBookmarkTree, type Bookmark, type BookmarkFolder, type BookmarkTreeNode } from '../src/bookmarks.ts';
import type { SuggestGroup, SuggestItem } from '../src/search.ts';

const ROOT = '/workspace';

function makeBookmark(overrides: Partial<Bookmark> & { id: string; absPath: string; label: string }): Bookmark {
  return {
    kind: 'file',
    createdAt: 1000,
    ...overrides,
  };
}

function makeFolder(overrides: Partial<BookmarkFolder> & { id: string; name: string }): BookmarkFolder {
  return {
    createdAt: 1000,
    ...overrides,
  };
}

test('renderBookmarkTreeHtml renders empty state when tree is empty', () => {
  const html = renderBookmarkTreeHtml([], {
    workspaceRoot: ROOT,
    knownPaths: new Set(),
  });
  assert.match(html, /No bookmarks yet\./);
});

test('renderBookmarkTreeHtml renders nested folders, missing state, and escapes HTML', () => {
  const folder = makeFolder({ id: 'f1', name: 'Specs <Core>' });
  const okBm = makeBookmark({
    id: 'b1',
    absPath: '/workspace/docs/spec.md',
    label: 'Auth & Login',
    anchor: { headingSlug: 'overview' },
    parentId: 'f1',
  });
  const missingBm = makeBookmark({
    id: 'b2',
    absPath: '/other/gone.md',
    label: 'Old Spec',
  });

  const nodes: BookmarkTreeNode[] = [
    { kind: 'folder', folder, children: [{ kind: 'bookmark', bookmark: okBm }] },
    { kind: 'bookmark', bookmark: missingBm },
  ];

  const html = renderBookmarkTreeHtml(nodes, {
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs/spec.md']),
  });

  assert.match(html, /Specs &lt;Core&gt;/);
  assert.match(html, /Auth &amp; Login/);
  assert.match(html, /data-folder-id="f1"/);
  assert.match(html, /title="docs\/spec\.md#overview"/);
  assert.match(html, /sb-bm-item is-missing"[^>]*data-bookmark-id="b2"[^>]*title="Not in this workspace"/);
});

test('renderBookmarkTreeHtml hides children of collapsed folders', () => {
  const folder = makeFolder({ id: 'f1', name: 'Hidden' });
  const child = makeBookmark({ id: 'b1', absPath: '/workspace/a.md', label: 'Child File', parentId: 'f1' });
  const nodes: BookmarkTreeNode[] = [
    { kind: 'folder', folder, children: [{ kind: 'bookmark', bookmark: child }] },
  ];

  const html = renderBookmarkTreeHtml(nodes, {
    workspaceRoot: ROOT,
    knownPaths: new Set(['a.md']),
    collapsedFolderIds: new Set(['f1']),
  });

  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /Child File/);
});

test('bookmarks pane height clamping mirrors outline pane rules', () => {
  assert.equal(defaultBookmarksHeight(600, 800), 200);
  assert.equal(clampBookmarksHeight(10, 600), BOOKMARKS_MIN_HEIGHT);
  assert.equal(clampBookmarksHeight(900, 600), 460);
});

test('renderHomePageHtml renders header, search box, tree, and recent files (no Recent Bookmarks)', () => {
  const b1 = makeBookmark({ id: 'b1', absPath: '/workspace/docs/a.md', label: 'Spec A' });
  const b2 = makeBookmark({ id: 'b2', absPath: '/other/missing.md', label: 'Missing Spec' });
  const html = renderHomePageHtml({
    bookmarks: [b1, b2],
    folders: [],
    recentFiles: ['docs/a.md', 'docs/deleted.md'],
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs/a.md']),
    hintText: 'Pick a file or search.',
  });

  assert.match(html, /Ultimate Spec Explorer/);
  assert.match(html, /Pick a file or search\./);
  assert.match(html, /data-home-search/);
  assert.doesNotMatch(html, /Recent Bookmarks/);
  assert.match(html, /sb-home-tree-bookmark is-missing"[^>]*title="Not in this workspace"/);
  assert.match(html, /Recent Files/);
  assert.match(html, /data-rel-path="docs\/a\.md"/);
  assert.doesNotMatch(html, /docs\/deleted\.md/);
});

test('renderBookmarkTreeHtml puts missing bookmarks after available ones', () => {
  const missingBm = makeBookmark({ id: 'b-miss', absPath: '/other/gone.md', label: 'Gone' });
  const okBm = makeBookmark({ id: 'b-ok', absPath: '/workspace/docs/a.md', label: 'Alive' });
  const nodes: BookmarkTreeNode[] = [
    { kind: 'bookmark', bookmark: missingBm },
    { kind: 'bookmark', bookmark: okBm },
  ];
  const html = renderBookmarkTreeHtml(nodes, {
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs/a.md']),
  });
  assert.ok(html.indexOf('data-bookmark-id="b-ok"') < html.indexOf('data-bookmark-id="b-miss"'));
});

test('renderHomePageHtml puts missing bookmarks last and marks rows draggable', () => {
  const missingBm = makeBookmark({ id: 'b-miss', absPath: '/other/gone.md', label: 'Gone' });
  const okBm = makeBookmark({ id: 'b-ok', absPath: '/workspace/docs/a.md', label: 'Alive' });
  const html = renderHomePageHtml({
    bookmarks: [missingBm, okBm],
    folders: [makeFolder({ id: 'f1', name: 'Core' })],
    recentFiles: [],
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs/a.md']),
  });
  assert.ok(html.indexOf('data-bookmark-id="b-ok"') < html.indexOf('data-bookmark-id="b-miss"'));
  assert.match(html, /sb-home-tree-folder"[^>]*draggable="true"/);
  assert.match(html, /sb-home-tree-bookmark"[^>]*draggable="true"/);
});

test('homeBoardHtml shows progress, and nothing without specs', () => {
  const item = (key: string, level: SpecItem['level'], status: string) =>
    ({ key, id: key, title: key, level, status, path: `${key}.md`, heading: null, parent: null, priority: '' }) as SpecItem;
  assert.equal(homeBoardHtml(null), '');
  assert.equal(homeBoardHtml(buildSpecModel([])), '');
  const html = homeBoardHtml(buildSpecModel([item('US-1', 'story', 'Done'), item('US-2', 'story', 'Draft')]));
  assert.match(html, /data-home-action="open-board"/);
  assert.match(html, /1 of 2 closed/);
  // Epics alone have no stories to count.
  const epics = homeBoardHtml(buildSpecModel([item('EP-1', 'epic', 'Draft')]));
  assert.match(epics, /Spec board/);
  assert.doesNotMatch(epics, /closed/);
});

test('renderHomePageHtml omits Recent Files when empty', () => {
  const html = renderHomePageHtml({
    bookmarks: [],
    folders: [],
    recentFiles: [],
    workspaceRoot: ROOT,
    knownPaths: new Set(),
  });

  assert.doesNotMatch(html, /Recent Bookmarks/);
  assert.doesNotMatch(html, /Recent Files/);
  assert.match(html, /No bookmarks yet/);
});

test('renderSuggestionsHtml renders grouped options with ARIA attributes and missing class', () => {
  const groups: SuggestGroup[] = [
    {
      kind: 'bookmarks',
      title: 'Bookmarks',
      items: [
        { group: 'bookmarks', id: 'bm1', label: 'API <v2>', path: '/other/api.md', missing: true, score: 10 },
      ],
    },
    {
      kind: 'files',
      title: 'Files',
      items: [
        { group: 'files', id: 'f1', label: 'spec.md', path: 'docs/spec.md', kind: 'file', score: 8 },
      ],
    },
  ];

  const html = renderSuggestionsHtml(groups, 1, 'opt');
  assert.match(html, /API &lt;v2&gt;/);
  assert.match(html, /Not in this workspace/);
  assert.match(html, /id="opt-0" class="sb-addr-item is-missing" role="option" aria-selected="false"/);
  assert.match(html, /id="opt-1" class="sb-addr-item is-active" role="option" aria-selected="true"/);
});

test('renderSuggestionsHtml shows folder-search buttons only for existing folders when enabled', () => {
  const groups: SuggestGroup[] = [
    {
      kind: 'folders',
      title: 'Folders',
      items: [{ group: 'folders', id: 'd1', label: 'docs', path: 'docs', kind: 'dir', score: 5 }],
    },
    {
      kind: 'bookmarks',
      title: 'Bookmarks',
      items: [
        { group: 'bookmarks', id: 'b1', label: 'gone', path: '/x/gone', kind: 'dir', missing: true, score: 4 },
        { group: 'bookmarks', id: 'b2', label: 'a.md', path: 'a.md', kind: 'file', score: 3 },
      ],
    },
  ];
  const on = renderSuggestionsHtml(groups, -1, 'o', '', { folderSearch: true });
  assert.equal(on.match(/sb-addr-folder-search/g)?.length, 1);
  assert.match(on, /data-folder-path="docs"/);
  assert.doesNotMatch(renderSuggestionsHtml(groups, -1, 'o'), /sb-addr-folder-search/);
});

test('renderSuggestionsHtml shows search progress and failure, and highlights matches safely', () => {
  const groups: SuggestGroup[] = [
    { kind: 'files', title: 'Files', items: [{ group: 'files', id: 'f', label: 'Login <b>.md', path: 'login.md', score: 1 }] },
  ];
  assert.match(renderSuggestionsHtml([], -1, 'o', 'x', { status: 'searching' }), /Searching workspace files/);
  assert.match(renderSuggestionsHtml(groups, -1, 'o', 'login', { status: 'error' }), /Text search failed/);
  assert.match(renderSuggestionsHtml(groups, -1, 'o', 'login', { status: 'complete' }), /Search complete/);
  const html = renderSuggestionsHtml(groups, -1, 'o', 'login');
  assert.match(html, /<mark class="sb-search-highlight">Login<\/mark> &lt;b&gt;\.md/);
});

test('renderSearchFooterHtml marks the active scope and escapes the folder chip', () => {
  const html = renderSearchFooterHtml('full', 'docs/<x>');
  assert.match(html, /role="switch" aria-checked="true" data-scope-toggle/);
  assert.match(html, /<b>docs\/&lt;x&gt;<\/b>/);
  assert.match(html, /sb-addr-within-clear/);
  const specHtml = renderSearchFooterHtml('spec', '');
  assert.match(specHtml, /role="switch" aria-checked="false" data-scope-toggle/);
  assert.doesNotMatch(specHtml, /sb-addr-within/);
});

test('renderHomePageHtml offers folder search only on available folder bookmarks', () => {
  const dir = makeBookmark({ id: 'd', absPath: '/workspace/docs', label: 'Docs', kind: 'dir' });
  const file = makeBookmark({ id: 'f', absPath: '/workspace/docs/a.md', label: 'A' });
  const gone = makeBookmark({ id: 'g', absPath: '/other/dir', label: 'Gone', kind: 'dir' });
  const data = {
    bookmarks: [dir, file, gone],
    folders: [],
    recentFiles: [],
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs', 'docs/a.md']),
  };
  const withSearch = renderHomePageHtml(data, { showFolderSearch: true });
  assert.equal(withSearch.match(/data-home-action="search-folder"/g)?.length, 1);
  assert.match(withSearch, /data-folder-path="docs"/);
  assert.doesNotMatch(renderHomePageHtml(data), /search-folder/);
});

test('looksLikePath distinguishes paths from free-text queries', () => {
  assert.equal(looksLikePath('docs/spec.md'), true);
  assert.equal(looksLikePath('README.md'), true);
  assert.equal(looksLikePath('authentication flow'), false);
  assert.equal(looksLikePath(''), false);
});

type Handler = (e: unknown) => void;
class StubEl {
  children = new Map<string, StubEl>();
  style: Record<string, string> = {};
  listeners = new Map<string, Handler[]>();
  attrs = new Map<string, string>();
  classes = new Set<string>();
  hidden = false;
  innerHTML = '';
  value = '';
  title = '';
  focused = false;
  classList = {
    toggle: (c: string, on?: boolean) => ((on ?? !this.classes.has(c)) ? this.classes.add(c) : this.classes.delete(c)),
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
  };
  set className(v: string) {
    this.classes = new Set(v.split(' ').filter(Boolean));
  }
  addEventListener(t: string, fn: Handler) {
    this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]);
  }
  removeEventListener(t: string, fn: Handler) {
    this.listeners.set(t, (this.listeners.get(t) ?? []).filter((f) => f !== fn));
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  querySelector(sel: string) {
    if (!this.children.has(sel)) this.children.set(sel, new StubEl());
    return this.children.get(sel)!;
  }
  querySelectorAll() {
    return [];
  }
  appended: StubEl[] = [];
  appendChild(child: StubEl) {
    this.appended.push(child);
  }
  contains() {
    return false;
  }
  focus() {
    this.focused = true;
  }
  blur() {
    this.focused = false;
  }
  select() {}
  fire(t: string, e: unknown = {}) {
    (this.listeners.get(t) ?? []).forEach((fn) => fn(e));
  }
}

test('createAddressBar keyboard navigation, bookmark toggle, and Esc restore', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;

  const selected: SuggestItem[] = [];
  let toggled = 0;
  const item: SuggestItem = { group: 'files', id: 'f1', label: 'spec.md', path: 'docs/spec.md', score: 10 };

  const bar = createAddressBar(doc, {
    getSuggestions: () => [{ kind: 'files', title: 'Files', items: [item] }],
    onSelect: (it) => selected.push(it),
    onOpenPath: () => {},
    onToggleBookmark: () => {
      toggled++;
    },
  });

  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const bookmarkBtn = el.querySelector('.sb-addr-bookmark');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  bar.setPath('docs/intro.md');
  assert.equal(input.value, 'docs/intro.md');

  bar.setBookmarked(false, false);
  assert.equal(bookmarkBtn.hidden, true);

  bar.setBookmarked(true, true);
  assert.equal(bookmarkBtn.hidden, false);
  assert.equal(bookmarkBtn.attrs.get('aria-pressed'), 'true');
  bookmarkBtn.fire('click');
  assert.equal(toggled, 1);

  bar.focus();
  assert.equal(dropdown.hidden, false);
  assert.equal(input.attrs.get('aria-expanded'), 'true');

  input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  assert.match(input.attrs.get('aria-activedescendant') ?? '', /-0$/);

  input.fire('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].path, 'docs/spec.md');
  assert.equal(dropdown.hidden, true);

  // Esc restores current path
  bar.focus();
  input.value = 'something else';
  input.fire('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(input.value, 'docs/intro.md');
  assert.equal(dropdown.hidden, true);

  bar.destroy();
});

test('createAddressBar shows its dropdown under a bound Home search input and returns it on close', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  const item: SuggestItem = { group: 'files', id: 'f1', label: 'spec.md', path: 'docs/spec.md', score: 10 };
  const selected: SuggestItem[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: () => [{ kind: 'files', title: 'Files', items: [item] }],
    onSelect: (it) => selected.push(it),
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const dropdown = el.querySelector('.sb-addr-dropdown');
  const field = el.querySelector('.sb-addr-field');

  const anchor = new StubEl();
  const homeInput = Object.assign(new StubEl(), { closest: () => homeInput, parentElement: anchor });
  const root = new StubEl();
  bar.bindSearchRoot(root as unknown as HTMLElement, '[data-home-search]');

  root.fire('focusin', { target: homeInput });
  assert.deepEqual(anchor.appended, [dropdown]);
  assert.equal(dropdown.hidden, false);
  assert.equal(homeInput.attrs.get('aria-expanded'), 'true');

  homeInput.value = 'spec';
  root.fire('keydown', { target: homeInput, key: 'ArrowDown', preventDefault() {} });
  root.fire('keydown', { target: homeInput, key: 'Enter', preventDefault() {} });
  assert.equal(selected[0]?.path, 'docs/spec.md');
  assert.equal(dropdown.hidden, true);
  assert.equal(field.appended.at(-1), dropdown);

  bar.destroy();
});

test('createAddressBar lifts the folder limit when it closes', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  let within = 'docs';
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    getSearchWithin: () => within,
    onSearchWithinChange: (p) => {
      within = p;
    },
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  bar.focus();
  assert.equal(within, 'docs');
  bar.close();
  assert.equal(within, '');
  bar.destroy();
});

function manyFiles(n: number): SuggestGroup {
  return {
    kind: 'files',
    title: 'Files',
    items: Array.from({ length: n }, (_, i) => ({
      group: 'files' as const,
      id: `f${i}`,
      label: `f${i}.md`,
      path: `f${i}.md`,
      kind: 'file' as const,
      score: n - i,
    })),
  };
}

test('buildSuggestSections shows 5 per group with a Show more row, all 30 when expanded', () => {
  const group = manyFiles(30);
  const [collapsed] = buildSuggestSections([group]);
  assert.equal(collapsed.rows.length, 6);
  assert.deepEqual(collapsed.rows[5], { type: 'more', group: 'files', label: 'Show 25 more files' });
  assert.equal(collapsed.note, undefined);

  const [open] = buildSuggestSections([group], new Set(['files']));
  assert.equal(open.rows.length, 30);
  assert.ok(open.rows.every((r) => r.type === 'item'));
  assert.equal(open.note, undefined);

  // Exactly 5 results: nothing to expand.
  assert.equal(buildSuggestSections([manyFiles(5)])[0].rows.length, 5);
});

test('buildSuggestSections tells the user when an expanded group was still cut off', () => {
  const cut = { ...manyFiles(30), total: 75 };
  assert.match(buildSuggestSections([cut], new Set(['files']))[0].note ?? '', /Refine your search/);
  assert.equal(buildSuggestSections([cut])[0].note, undefined);
});

test('renderSuggestionsHtml numbers the Show more row as the next option', () => {
  const html = renderSuggestionsHtml([manyFiles(12)], 5, 'o');
  assert.match(html, /id="o-5" class="sb-addr-item sb-addr-more is-active" role="option" aria-selected="true" data-addr-idx="5">Show 7 more files</);
  assert.doesNotMatch(html, /id="o-6"/);
  assert.match(renderSuggestionsHtml([manyFiles(12)], -1, 'o', '', { expanded: new Set(['files']) }), /id="o-11"/);
});

test('createAddressBar expands a group with the keyboard and resets on a new query', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  const selected: SuggestItem[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: () => [manyFiles(12)],
    onSelect: (it) => selected.push(it),
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  bar.focus();
  assert.match(dropdown.innerHTML, /Show 7 more files/);
  for (let i = 0; i < 6; i++) input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  input.fire('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(selected.length, 0, 'Enter on Show more must not open anything');
  assert.doesNotMatch(dropdown.innerHTML, /Show 7 more files/);
  assert.match(dropdown.innerHTML, /id="[^"]*-11"/);

  input.value = 'f';
  input.fire('input');
  assert.match(dropdown.innerHTML, /Show 7 more files/);
  bar.destroy();
});

test('renderSuggestionsHtml distinguishes empty query prompt from non-empty no-match text', () => {
  assert.match(
    renderSuggestionsHtml([], -1, 'o', ''),
    /Type to search files or bookmarks, or enter a path…/
  );
  assert.match(
    renderSuggestionsHtml([], -1, 'o', '   '),
    /Type to search files or bookmarks, or enter a path…/
  );
  assert.match(
    renderSuggestionsHtml([], -1, 'o', 'missing-query'),
    /No matching files or bookmarks\./
  );
});

test('renderRecentSearchesHtml renders recent chips with escaped query values', () => {
  assert.equal(renderRecentSearchesHtml([]), '');
  const html = renderRecentSearchesHtml(['auth', 'a<b>"c']);
  assert.match(html, /class="sb-addr-recents" role="group" aria-label="Recent searches"/);
  assert.match(html, /class="sb-addr-recents-label">Recent<\/span>/);
  assert.match(html, /data-recent-query="auth">auth<\/button>/);
  assert.match(html, /data-recent-query="a&lt;b&gt;&quot;c">a&lt;b&gt;&quot;c<\/button>/);
});

test('createAddressBar preserves selection on first mouseup after focus', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  let selectCalls = 0;
  (input as unknown as { select: () => void }).select = () => {
    selectCalls++;
  };
  bar.setPath('docs/spec.md');

  input.fire('focus');
  assert.equal(selectCalls, 2);

  let prevented = false;
  input.fire('mouseup', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(selectCalls, 3);

  // Subsequent mouseup without a fresh focus should not re-select
  let prevented2 = false;
  input.fire('mouseup', { preventDefault() { prevented2 = true; } });
  assert.equal(prevented2, false);
  assert.equal(selectCalls, 3);
  bar.destroy();
});

test('createAddressBar clear button shows when open with text and clears/refreshes on click', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  const queries: string[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: (q) => {
      queries.push(q);
      return [];
    },
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const clearBtn = el.querySelector('.sb-addr-clear');

  bar.setPath('docs/spec.md');

  input.fire('focus');
  assert.equal(clearBtn.hidden, false);

  let focusCalls = 0;
  (input as unknown as { focus: () => void }).focus = () => {
    focusCalls++;
  };
  clearBtn.fire('click');
  assert.equal(input.value, '');
  assert.equal(clearBtn.hidden, true);
  assert.equal(focusCalls, 1);
  assert.equal(queries.at(-1), '');
  bar.destroy();
});

test('createAddressBar records recent queries and clicking a recent chip restores and searches', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  const queries: string[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: (q) => {
      queries.push(q);
      return [
        {
          kind: 'files',
          title: 'Files',
          items: [{ id: 'f1', kind: 'file', group: 'files', label: 'auth.md', path: 'docs/auth.md', score: 1 }],
        },
      ];
    },
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  input.value = 'auth';
  input.fire('input');
  input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  input.fire('keydown', { key: 'Enter', preventDefault() {} });

  // Reopen with empty query to see recent searches
  input.value = '';
  input.fire('focus');
  assert.match(dropdown.innerHTML, /sb-addr-recents/);
  assert.match(dropdown.innerHTML, /data-recent-query="auth"/);

  const chip = {
    dataset: { recentQuery: 'auth' },
    closest(sel: string) {
      return sel === '.sb-addr-recent-chip' ? this : null;
    },
  };
  dropdown.fire('click', { target: chip });
  assert.equal(input.value, 'auth');
  assert.equal(queries.at(-1), 'auth');
  bar.destroy();
});

test('renderWithinBannerHtml returns empty when inactive and renders back banner for active folder', () => {
  assert.equal(renderWithinBannerHtml(''), '');
  const html = renderWithinBannerHtml('docs/<auth>');
  assert.match(html, /^<div class="sb-addr-within-bar" role="status">/);
  assert.match(html, /class="sb-addr-within-back"/);
  assert.match(html, /← Back/);
  assert.match(html, /In <b>docs\/&lt;auth&gt;<\/b>/);
});

test('createAddressBar folder search clears query, shows back banner, and Back restores query and scope', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  let within = '';
  const bar = createAddressBar(doc, {
    getSuggestions: () => [
      {
        kind: 'folders',
        title: 'Folders',
        items: [{ id: 'dir1', kind: 'dir', group: 'folders', label: 'docs', path: 'docs', score: 1 }],
      },
    ],
    getSearchWithin: () => within,
    onSearchWithinChange: (next) => {
      within = next;
    },
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  input.value = 'doc';
  input.fire('input');

  const folderBtn = {
    dataset: { folderPath: 'docs' },
    closest(sel: string) {
      return sel === '.sb-addr-folder-search' ? this : null;
    },
  };
  dropdown.fire('click', { target: folderBtn, stopPropagation() {} });
  assert.equal(within, 'docs');
  assert.equal(input.value, '');
  assert.match(dropdown.innerHTML, /sb-addr-within-bar/);
  assert.match(dropdown.innerHTML, /← Back/);

  const backBtn = {
    closest(sel: string) {
      return sel === '.sb-addr-within-back' ? this : null;
    },
  };
  dropdown.fire('click', { target: backBtn });
  assert.equal(within, '');
  assert.equal(input.value, 'doc');
  assert.doesNotMatch(dropdown.innerHTML, /sb-addr-within-bar/);
  bar.destroy();
});

test('createAddressBar Backspace on empty input and Escape step out of folder search before closing', () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  let within = '';
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    getSearchWithin: () => within,
    onSearchWithinChange: (next) => {
      within = next;
    },
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  input.value = 'spec';
  input.fire('input');

  const enterFolder = (folderPath: string) => {
    dropdown.fire('click', {
      target: {
        dataset: { folderPath },
        closest(sel: string) {
          return sel === '.sb-addr-folder-search' ? this : null;
        },
      },
      stopPropagation() {},
    });
  };

  enterFolder('docs');
  assert.equal(within, 'docs');
  assert.equal(input.value, '');

  // Backspace on empty input exits folder search and restores previous query
  input.fire('keydown', { key: 'Backspace', preventDefault() {} });
  assert.equal(within, '');
  assert.equal(input.value, 'spec');
  assert.equal(el.classList.contains('is-open'), true);

  // Re-enter folder search, then press Escape twice: first exits folder search, second closes
  enterFolder('docs');
  assert.equal(within, 'docs');
  input.fire('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(within, '');
  assert.equal(input.value, 'spec');
  assert.equal(el.classList.contains('is-open'), true);

  input.fire('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(el.classList.contains('is-open'), false);
  bar.destroy();
});

test('createAddressBar hides Ctrl+L shortcut when input text overflows', () => {
  const doc = {
    createElement: () => new StubEl(),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Document;
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input') as unknown as {
    value: string;
    clientWidth: number;
    scrollWidth: number;
  };
  const shortcut = el.querySelector('.sb-addr-shortcut');

  input.clientWidth = 120;
  input.scrollWidth = 120;
  bar.setPath('short.md');
  assert.equal(shortcut.hidden, false);

  input.scrollWidth = 240;
  bar.setPath('docs/architecture/very-long-spec-filename.md');
  assert.equal(shortcut.hidden, true);

  input.scrollWidth = 80;
  bar.setPath('a.md');
  assert.equal(shortcut.hidden, false);
  bar.destroy();
});

test('renderSuggestionsHtml shows folder expand toggles and nested tree rows when folderBrowse is provided', () => {
  const groups: SuggestGroup[] = [
    {
      kind: 'folders',
      title: 'Folders',
      items: [{ group: 'folders', id: 'folder:docs', label: 'docs', path: 'docs', kind: 'dir', score: 10 }],
    },
    {
      kind: 'bookmarks',
      title: 'Bookmarks',
      items: [
        { group: 'bookmarks', id: 'bm:gone', label: 'gone', path: '/x/gone', kind: 'dir', missing: true, score: 5 },
      ],
    },
  ];
  const tree: Record<string, { name: string; path: string; kind: 'file' | 'dir' }[]> = {
    docs: [
      { name: 'specs', path: 'docs/specs', kind: 'dir' },
      { name: 'readme.md', path: 'docs/readme.md', kind: 'file' },
    ],
    'docs/specs': [{ name: 'api.md', path: 'docs/specs/api.md', kind: 'file' }],
  };

  assert.doesNotMatch(renderSuggestionsHtml(groups, -1, 'o'), /sb-addr-folder-toggle/);

  const collapsedHtml = renderSuggestionsHtml(groups, -1, 'o', '', {
    folderBrowse: {
      expandedFolders: new Set(),
      getFolderChildren: (p) => tree[p] ?? [],
    },
  });
  assert.equal(collapsedHtml.match(/sb-addr-folder-toggle/g)?.length, 1);
  assert.match(collapsedHtml, /data-toggle-dir-key="folder:docs"/);
  assert.match(collapsedHtml, /sb-tree-chevron/);
  assert.doesNotMatch(collapsedHtml, /readme\.md/);

  const expandedHtml = renderSuggestionsHtml(groups, -1, 'o', '', {
    folderSearch: true,
    folderBrowse: {
      expandedFolders: new Set(['folder:docs', 'folder:docs>docs/specs']),
      getFolderChildren: (p) => tree[p] ?? [],
    },
  });
  assert.match(expandedHtml, /aria-expanded="true"/);
  assert.match(expandedHtml, /sb-addr-tree-dir[^>]*style="--sb-depth:1"/);
  assert.match(expandedHtml, /sb-addr-tree-file[^>]*style="--sb-depth:2"/);
  assert.match(expandedHtml, /sb-tree-spacer/);
  assert.match(expandedHtml, /api\.md/);
  assert.match(expandedHtml, /readme\.md/);
});

test('createAddressBar expands folders inline, browses nested subfolders, and selects nested files', () => {
  const doc = {
    createElement: () => new StubEl(),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Document;
  const selected: SuggestItem[] = [];
  const tree: Record<string, { name: string; path: string; kind: 'file' | 'dir' }[]> = {
    docs: [
      { name: 'sub', path: 'docs/sub', kind: 'dir' },
      { name: 'intro.md', path: 'docs/intro.md', kind: 'file' },
    ],
    'docs/sub': [{ name: 'deep.md', path: 'docs/sub/deep.md', kind: 'file' }],
    empty: [],
  };
  const bar = createAddressBar(doc, {
    getSuggestions: () => [
      {
        kind: 'folders',
        title: 'Folders',
        items: [
          { group: 'folders', id: 'folder:docs', label: 'docs', path: 'docs', kind: 'dir', score: 10 },
          { group: 'folders', id: 'folder:empty', label: 'empty', path: 'empty', kind: 'dir', score: 8 },
        ],
      },
    ],
    getFolderChildren: (dirPath) => tree[dirPath] ?? [],
    onSelect: (item) => selected.push(item),
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  input.value = 'd';
  input.fire('input');
  assert.doesNotMatch(dropdown.innerHTML, /intro\.md/);

  // Click chevron button on top-level folder "docs"
  dropdown.fire('click', {
    target: {
      dataset: { toggleDirKey: 'folder:docs', toggleDirPath: 'docs' },
      closest(sel: string) {
        return sel === '.sb-addr-folder-toggle' ? this : null;
      },
    },
    stopPropagation() {},
  });
  assert.match(dropdown.innerHTML, /sub/);
  assert.match(dropdown.innerHTML, /intro\.md/);
  assert.equal(selected.length, 0);
  assert.equal(el.classList.contains('is-open'), true);

  // Keyboard ArrowDown twice lands on nested folder "sub" (idx 1), Enter expands it
  input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  input.fire('keydown', { key: 'Enter', preventDefault() {} });
  assert.match(dropdown.innerHTML, /deep\.md/);

  // ArrowDown once lands on "deep.md" (idx 2), Enter selects it and closes dropdown
  input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  input.fire('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].path, 'docs/sub/deep.md');
  assert.equal(el.classList.contains('is-open'), false);

  // Reopen and expand empty folder -> shows "Empty folder"
  input.value = 'e';
  input.fire('input');
  dropdown.fire('click', {
    target: {
      dataset: { toggleDirKey: 'folder:empty', toggleDirPath: 'empty' },
      closest(sel: string) {
        return sel === '.sb-addr-folder-toggle' ? this : null;
      },
    },
    stopPropagation() {},
  });
  assert.match(dropdown.innerHTML, /Empty folder/);
  bar.destroy();
});

test('createAddressBar loads lazy folder children and handles errors and stale responses', async () => {
  const doc = {
    createElement: () => new StubEl(),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Document;
  const loaded = new Map<string, { name: string; path: string; kind: 'file' | 'dir' }[]>();
  let resolveLazy!: (items: { name: string; path: string; kind: 'file' | 'dir' }[]) => void;
  let rejectBroken!: (err: Error) => void;

  const bar = createAddressBar(doc, {
    getSuggestions: () => [
      {
        kind: 'folders',
        title: 'Folders',
        items: [
          { group: 'folders', id: 'folder:vendor', label: 'vendor', path: 'vendor', kind: 'dir', score: 10 },
          { group: 'folders', id: 'folder:broken', label: 'broken', path: 'broken', kind: 'dir', score: 9 },
        ],
      },
    ],
    getFolderChildren: (dirPath) => loaded.get(dirPath),
    loadFolderChildren: (dirPath) =>
      new Promise((resolve, reject) => {
        if (dirPath === 'vendor') {
          resolveLazy = (items) => {
            loaded.set(dirPath, items);
            resolve(items);
          };
        } else {
          rejectBroken = reject;
        }
      }),
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  input.value = 'v';
  input.fire('input');

  dropdown.fire('click', {
    target: {
      dataset: { toggleDirKey: 'folder:vendor', toggleDirPath: 'vendor' },
      closest(sel: string) {
        return sel === '.sb-addr-folder-toggle' ? this : null;
      },
    },
    stopPropagation() {},
  });
  assert.match(dropdown.innerHTML, /Loading…/);

  resolveLazy([{ name: 'pkg.md', path: 'vendor/pkg.md', kind: 'file' }]);
  await Promise.resolve();
  assert.match(dropdown.innerHTML, /pkg\.md/);

  dropdown.fire('click', {
    target: {
      dataset: { toggleDirKey: 'folder:broken', toggleDirPath: 'broken' },
      closest(sel: string) {
        return sel === '.sb-addr-folder-toggle' ? this : null;
      },
    },
    stopPropagation() {},
  });
  rejectBroken(new Error('disk error'));
  await Promise.resolve();
  await Promise.resolve();
  assert.match(dropdown.innerHTML, /Could not load folder/);
  bar.destroy();
});

test('createAddressBar middle click opens file results in a new tab', () => {
  const doc = {
    createElement: () => new StubEl(),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Document;
  const selected: string[] = [];
  const selectedInNewTab: string[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: () => [
      {
        kind: 'files',
        title: 'Files',
        items: [
          { group: 'files', id: 'file:specs/a.md', label: 'a.md', path: 'specs/a.md', kind: 'file', score: 10 },
        ],
      },
      {
        kind: 'folders',
        title: 'Folders',
        items: [
          { group: 'folders', id: 'folder:specs', label: 'specs', path: 'specs', kind: 'dir', score: 5 },
        ],
      },
    ],
    onSelect: (item) => selected.push(item.path),
    onSelectInNewTab: (item) => selectedInNewTab.push(item.path),
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  input.value = 'specs';
  input.fire('input');

  let prevented = false;
  dropdown.fire('auxclick', {
    button: 1,
    target: {
      dataset: { addrIdx: '0' },
      closest(sel: string) {
        return sel === '.sb-addr-item' ? this : null;
      },
    },
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {},
  });
  assert.equal(prevented, true);
  assert.deepEqual(selected, []);
  assert.deepEqual(selectedInNewTab, ['specs/a.md']);
  bar.destroy();
});

test('renderBookmarkTreeHtml renders browseable pinned folders only when pinnedMode is enabled', () => {
  const dirBm = makeBookmark({ id: 'b-dir', absPath: '/workspace/specs', label: 'Specs', kind: 'dir' });
  const fileBm = makeBookmark({ id: 'b-file', absPath: '/workspace/README.md', label: 'README', kind: 'file' });
  const tree = buildBookmarkTree([], [dirBm, fileBm]);
  const fileTree = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir' as const,
      children: [
        {
          name: 'auth',
          path: 'specs/auth',
          kind: 'dir' as const,
          children: [{ name: 'login.md', path: 'specs/auth/login.md', kind: 'file' as const }],
        },
        { name: 'overview.md', path: 'specs/overview.md', kind: 'file' as const },
      ],
    },
    { name: 'README.md', path: 'README.md', kind: 'file' as const },
  ];
  const knownPaths = new Set(['specs', 'specs/auth', 'specs/auth/login.md', 'specs/overview.md', 'README.md']);

  // Flag OFF: standard flat bookmark button, no toggle-pinned-dir, regular file icon for files.
  const offHtml = renderBookmarkTreeHtml(tree, {
    workspaceRoot: ROOT,
    knownPaths,
    pinnedMode: false,
    fileTree,
  });
  assert.doesNotMatch(offHtml, /toggle-pinned-dir/);
  assert.match(offHtml, /data-bm-action="open-bookmark" data-bookmark-id="b-dir"/);
  assert.match(offHtml, /sb-tree-file-icon" data-tone="doc"/);

  // Flag ON (collapsed): folder shows toggle-pinned-dir and data-ws-dir-path.
  const onCollapsed = renderBookmarkTreeHtml(tree, {
    workspaceRoot: ROOT,
    knownPaths,
    pinnedMode: true,
    fileTree,
    expandedPinnedDirs: new Set(),
  });
  assert.match(onCollapsed, /data-bm-action="toggle-pinned-dir"/);
  assert.match(onCollapsed, /data-ws-dir-path="specs"/);
  assert.doesNotMatch(onCollapsed, /overview\.md/);

  // Flag ON (expanded): renders child folders and files in place, highlighting activePath.
  const onExpanded = renderBookmarkTreeHtml(tree, {
    workspaceRoot: ROOT,
    knownPaths,
    pinnedMode: true,
    fileTree,
    activePath: 'specs/overview.md',
    expandedPinnedDirs: new Set(['b-dir:specs', 'b-dir:specs/auth']),
  });
  assert.match(onExpanded, /data-ws-file-path="specs\/overview\.md"/);
  assert.match(onExpanded, /sb-bm-ws-file is-active/);
  assert.match(onExpanded, /data-ws-file-path="specs\/auth\/login\.md"/);
});

test('createBookmarksPane in pinnedMode expands folders, opens files, moves on folder drop, and pins on body drop', () => {
  const openedFiles: string[] = [];
  const moved: Array<{ paths: string[]; targetDir: string; copy?: boolean }> = [];
  const pinned: Array<{ paths: string[]; targetFolderId?: string }> = [];

  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;

  const pane = createBookmarksPane(doc, {
    openBookmark: () => {},
    createFolder: () => {},
    renameBookmark: () => {},
    removeBookmark: () => {},
    renameFolder: () => {},
    deleteFolder: () => {},
    moveBookmark: () => {},
    moveFolder: () => {},
    openFile: (p) => openedFiles.push(p),
    moveTreePaths: (paths, targetDir, copy) => moved.push({ paths, targetDir, copy }),
    pinTreePaths: (paths, targetFolderId) => pinned.push({ paths, targetFolderId }),
  });

  const dirBm = makeBookmark({ id: 'b-dir', absPath: '/workspace/specs', label: 'Specs', kind: 'dir' });
  const fileTree = [
    {
      name: 'specs',
      path: 'specs',
      kind: 'dir' as const,
      children: [{ name: 'overview.md', path: 'specs/overview.md', kind: 'file' as const }],
    },
    { name: 'draft.md', path: 'draft.md', kind: 'file' as const },
  ];
  pane.setState({ open: true });
  pane.setData({
    bookmarks: [dirBm],
    folders: [],
    workspaceRoot: ROOT,
    knownPaths: new Set(['specs', 'specs/overview.md', 'draft.md']),
    pinnedMode: true,
    fileTree,
    activePath: '',
  });

  const body = (pane.el as unknown as StubEl).querySelector('.sb-fb-bookmarks-body');
  // Toggle pinned folder open.
  body.fire('click', {
    target: {
      dataset: { bmAction: 'toggle-pinned-dir', pinnedKey: 'b-dir:specs', wsDirPath: 'specs' },
      closest(sel: string) {
        return sel === '[data-bm-action]' ? this : null;
      },
    },
  });
  assert.match(body.innerHTML, /overview\.md/);

  // Click child file opens it.
  body.fire('click', {
    target: {
      dataset: { bmAction: 'open-ws-file', wsFilePath: 'specs/overview.md' },
      closest(sel: string) {
        return sel === '[data-bm-action]' ? this : null;
      },
    },
  });
  assert.deepEqual(openedFiles, ['specs/overview.md']);

  // Dropping a workspace file onto a pinned folder moves it there.
  body.fire('drop', {
    altKey: false,
    preventDefault() {},
    dataTransfer: {
      types: ['application/x-spec-browser-paths'],
      getData(mime: string) {
        return mime === 'application/x-spec-browser-paths' ? JSON.stringify(['draft.md']) : '';
      },
    },
    target: {
      dataset: { wsDirPath: 'specs' },
      closest(sel: string) {
        return sel === '[data-ws-dir-path]' ? this : null;
      },
    },
  });
  assert.deepEqual(moved, [{ paths: ['draft.md'], targetDir: 'specs', copy: false }]);

  // Dropping a workspace file onto the bookmarks background pins it.
  body.fire('drop', {
    altKey: false,
    preventDefault() {},
    dataTransfer: {
      types: ['application/x-spec-browser-paths'],
      getData(mime: string) {
        return mime === 'application/x-spec-browser-paths' ? JSON.stringify(['draft.md']) : '';
      },
    },
    target: {
      dataset: {},
      closest() {
        return null;
      },
    },
  });
  assert.deepEqual(pinned, [{ paths: ['draft.md'], targetFolderId: undefined }]);
});

test('createAddressBar copy button shows when path is set, hides while open, and copies current path', () => {
  const doc = {
    createElement: () => new StubEl(),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Document;
  const copied: string[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
    onCopyPath: (path) => copied.push(path),
  });
  const el = bar.el as unknown as StubEl;
  const copyBtn = el.querySelector('.sb-addr-copy');
  assert.ok(copyBtn);
  assert.equal(copyBtn.hidden, true);

  bar.setPath('specs/auth/login.md');
  assert.equal(copyBtn.hidden, false);

  let prevented = false;
  let stopped = false;
  copyBtn.fire('mousedown', {
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);

  let clickStopped = false;
  copyBtn.fire('click', {
    stopPropagation() { clickStopped = true; },
  });
  assert.equal(clickStopped, true);
  assert.deepEqual(copied, ['specs/auth/login.md']);
  assert.equal(copyBtn.attrs.get('data-copied'), 'true');
  assert.equal(copyBtn.title, 'Copied');

  bar.focus();
  assert.equal(copyBtn.hidden, true);
  bar.close();
  assert.equal(copyBtn.hidden, false);

  bar.setPath('');
  assert.equal(copyBtn.hidden, true);
  bar.destroy();
});

test('formatNavbarPaths shows relative path for workspace and Windows paths and full path on focus', async () => {
  const { readFileSync } = await import('node:fs');
  const { formatNavbarPaths } = await import('../src/ui/addressBar.ts');

  assert.deepEqual(
    formatNavbarPaths('specs/auth/login.md', 'C:\\Users\\me\\dlp'),
    { displayPath: 'specs/auth/login.md', fullPath: 'C:/Users/me/dlp/specs/auth/login.md' }
  );
  assert.deepEqual(
    formatNavbarPaths('c:/Users/me/dlp/.workspace/out/vision.md', 'C:\\Users\\me\\dlp'),
    { displayPath: '.workspace/out/vision.md', fullPath: 'c:/Users/me/dlp/.workspace/out/vision.md' }
  );
  assert.deepEqual(
    formatNavbarPaths('c:/Users/me/other/doc.md', 'C:/Users/me/dlp'),
    { displayPath: '../other/doc.md', fullPath: 'c:/Users/me/other/doc.md' }
  );
  assert.deepEqual(formatNavbarPaths('', 'C:/Users/me/dlp'), { displayPath: '', fullPath: '' });

  const doc = {
    createElement: () => new StubEl(),
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Document;
  const copied: string[] = [];
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
    onCopyPath: (path) => copied.push(path),
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input')!;
  const copyBtn = el.querySelector('.sb-addr-copy')!;

  const { displayPath, fullPath } = formatNavbarPaths('specs/auth/login.md', 'C:/Users/me/dlp');
  bar.setPath(displayPath, fullPath);
  assert.equal(input.value, 'specs/auth/login.md');
  assert.equal(input.title, 'C:/Users/me/dlp/specs/auth/login.md');

  bar.focus();
  assert.equal(input.value, 'C:/Users/me/dlp/specs/auth/login.md');

  bar.close();
  assert.equal(input.value, 'specs/auth/login.md');

  copyBtn.fire('click', { stopPropagation() {} });
  assert.deepEqual(copied, ['C:/Users/me/dlp/specs/auth/login.md']);
  bar.destroy();

  const navCss = readFileSync(new URL('../src/styles/bookmarks-nav.css', import.meta.url), 'utf8');
  assert.match(navCss, /\.sb-addr-bar:not\(\.is-open\)\s+\.sb-addr-copy:not\(\[hidden\]\),[\s\S]*?display:\s*none;/);
});



test('Home search box opens Search on click, typing or Enter, but not on focus alone', () => {
  const container = new StubEl();
  const queries: Array<string | undefined> = [];
  mountHomePage(
    container as unknown as HTMLElement,
    { bookmarks: [], folders: [], recentFiles: [], workspaceRoot: '', knownPaths: new Set() },
    { onOpenBookmark: () => {}, onOpenFile: () => {}, onOpenSearch: (q) => queries.push(q) }
  );
  const input = { value: '', dataset: {}, closest: (sel: string) => (sel === '[data-home-search]' ? input : null) };

  container.fire('focusin', { type: 'focusin', target: input });
  container.fire('keydown', { type: 'keydown', key: 'Tab', target: input });
  assert.deepEqual(queries, []);

  container.fire('keydown', { type: 'keydown', key: 'Enter', target: input });
  input.value = 'r';
  container.fire('input', { type: 'input', isComposing: true, target: input });
  container.fire('input', { type: 'input', target: input });
  assert.deepEqual(queries, [undefined, 'r']);
});

test('createAddressBar aborts the running search on a new query and on close', async () => {
  const docStub = new StubEl();
  const doc = {
    createElement: () => new StubEl(),
    addEventListener: docStub.addEventListener.bind(docStub),
    removeEventListener: docStub.removeEventListener.bind(docStub),
  } as unknown as Document;
  const signals: AbortSignal[] = [];
  const rejects: Array<(err: unknown) => void> = [];
  const bar = createAddressBar(doc, {
    getSuggestions: () => [],
    searchText: (_query, opts) => {
      signals.push(opts!.signal!);
      return new Promise((_resolve, reject) => rejects.push(reject));
    },
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });
  const el = bar.el as unknown as StubEl;
  const input = el.querySelector('.sb-addr-input');
  const dropdown = el.querySelector('.sb-addr-dropdown');
  const wait = () => new Promise((r) => setTimeout(r, 200));

  bar.focus();
  input.value = 'refund';
  input.fire('input');
  await wait();
  input.value = 'refunds';
  input.fire('input');
  assert.equal(signals[0].aborted, true);
  await wait();

  // A cancelled search is not shown as a failure or as "no matches".
  rejects[1](Object.assign(new Error('cancelled'), { name: 'AbortError' }));
  await new Promise((r) => setTimeout(r, 0));
  assert.doesNotMatch(dropdown.innerHTML, /Text search failed|No matching/);

  bar.close();
  assert.equal(signals[1].aborted, true);
  bar.destroy();
});
