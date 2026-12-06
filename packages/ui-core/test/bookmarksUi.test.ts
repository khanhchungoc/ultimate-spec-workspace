import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKMARKS_MIN_HEIGHT,
  clampBookmarksHeight,
  createBookmarksPane,
  defaultBookmarksHeight,
  renderBookmarkTreeHtml,
} from '../src/ui/bookmarksPane.ts';
import { renderHomePageHtml } from '../src/ui/homePage.ts';
import {
  buildSuggestSections,
  createAddressBar,
  looksLikePath,
  renderSearchFooterHtml,
  renderSuggestionsHtml,
} from '../src/ui/addressBar.ts';
import type { Bookmark, BookmarkFolder, BookmarkTreeNode } from '../src/bookmarks.ts';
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
  assert.match(html, /data-scope="full" aria-pressed="true"/);
  assert.match(html, /data-scope="spec" aria-pressed="false"/);
  assert.match(html, /<b>docs\/&lt;x&gt;<\/b>/);
  assert.match(html, /sb-addr-within-clear/);
  assert.doesNotMatch(renderSearchFooterHtml('spec', ''), /sb-addr-within/);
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

test('buildSuggestSections shows 8 per group with a Show more row, all 30 when expanded', () => {
  const group = manyFiles(30);
  const [collapsed] = buildSuggestSections([group]);
  assert.equal(collapsed.rows.length, 9);
  assert.deepEqual(collapsed.rows[8], { type: 'more', group: 'files', label: 'Show 22 more files' });
  assert.equal(collapsed.note, undefined);

  const [open] = buildSuggestSections([group], new Set(['files']));
  assert.equal(open.rows.length, 30);
  assert.ok(open.rows.every((r) => r.type === 'item'));
  assert.equal(open.note, undefined);

  // Exactly 8 results: nothing to expand.
  assert.equal(buildSuggestSections([manyFiles(8)])[0].rows.length, 8);
});

test('buildSuggestSections tells the user when an expanded group was still cut off', () => {
  const cut = { ...manyFiles(30), total: 75 };
  assert.match(buildSuggestSections([cut], new Set(['files']))[0].note ?? '', /Refine your search/);
  assert.equal(buildSuggestSections([cut])[0].note, undefined);
});

test('renderSuggestionsHtml numbers the Show more row as the next option', () => {
  const html = renderSuggestionsHtml([manyFiles(12)], 8, 'o');
  assert.match(html, /id="o-8" class="sb-addr-item sb-addr-more is-active" role="option" aria-selected="true" data-addr-idx="8">Show 4 more files</);
  assert.doesNotMatch(html, /id="o-9"/);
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
  assert.match(dropdown.innerHTML, /Show 4 more files/);
  for (let i = 0; i < 9; i++) input.fire('keydown', { key: 'ArrowDown', preventDefault() {} });
  input.fire('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(selected.length, 0, 'Enter on Show more must not open anything');
  assert.doesNotMatch(dropdown.innerHTML, /Show 4 more files/);
  assert.match(dropdown.innerHTML, /id="[^"]*-11"/);

  input.value = 'f';
  input.fire('input');
  assert.match(dropdown.innerHTML, /Show 4 more files/);
  bar.destroy();
});

test('createBookmarksPane Enter + focusout does not create duplicate folder or commit on Escape', () => {
  class BmInputStub extends StubEl {
    dataset: Record<string, string> = {};
    override attrs = new Map<string, string>();
    hasAttribute(k: string) {
      return this.attrs.has(k);
    }
    closest(sel: string) {
      return sel === '.sb-bm-inline-input' ? this : null;
    }
  }

  class BmBodyStub extends StubEl {
    activeInput: BmInputStub | null = null;
    constructor() {
      super();
      let htmlVal = '';
      Object.defineProperty(this, 'innerHTML', {
        get: () => htmlVal,
        set: (html: string) => {
          htmlVal = html;
          if (html.includes('sb-bm-inline-input')) {
            const inp = new BmInputStub();
            if (html.includes('data-bm-new-folder-parent')) {
              inp.attrs.set('data-bm-new-folder-parent', '');
              inp.dataset.bmNewFolderParent = '';
            }
            const kindMatch = html.match(/data-bm-edit-kind="([^"]+)"/);
            const idMatch = html.match(/data-bm-edit-id="([^"]+)"/);
            if (kindMatch && idMatch) {
              inp.dataset.bmEditKind = kindMatch[1];
              inp.dataset.bmEditId = idMatch[1];
            }
            this.activeInput = inp;
          } else {
            this.activeInput = null;
          }
        },
      });
    }
    override querySelector(sel: string) {
      if (sel === '.sb-bm-inline-input') return this.activeInput as unknown as StubEl;
      return super.querySelector(sel);
    }
  }

  const bodyEl = new BmBodyStub();
  const rootEl = Object.assign(new StubEl(), { style: { height: '' } });
  const origQuery = rootEl.querySelector.bind(rootEl);
  rootEl.querySelector = (sel: string) => (sel === '.sb-fb-bookmarks-body' ? bodyEl : origQuery(sel));

  const doc = {
    createElement: () => rootEl,
    defaultView: { innerHeight: 800 },
  } as unknown as Document;

  const created: Array<{ name: string; parentId?: string }> = [];
  const renamed: Array<{ id: string; name: string }> = [];

  const pane = createBookmarksPane(doc, {
    openBookmark: () => {},
    createFolder: (name, parentId) => {
      created.push({ name, parentId });
      // Simulate synchronous focusout fired when DOM detaches the input during render/data update
      if (bodyEl.activeInput) bodyEl.fire('focusout', { target: bodyEl.activeInput });
    },
    renameBookmark: () => {},
    removeBookmark: () => {},
    renameFolder: (id, name) => renamed.push({ id, name }),
    deleteFolder: () => {},
    moveBookmark: () => {},
    moveFolder: () => {},
  });

  pane.setData({
    bookmarks: [],
    folders: [makeFolder({ id: 'f1', name: 'Existing' })],
    workspaceRoot: ROOT,
    knownPaths: new Set(),
  });

  const addBtn = rootEl.querySelector('.sb-fb-bookmarks-add');
  addBtn.fire('click');
  const input1 = bodyEl.activeInput!;
  assert.ok(input1, 'inline new-folder input should be rendered');
  input1.value = 'Specs';
  bodyEl.fire('keydown', { key: 'Enter', target: input1, preventDefault() {} });
  // Also simulate a post-render focusout on the detached input
  bodyEl.fire('focusout', { target: input1 });
  assert.equal(created.length, 1, 'Enter + focusout must create only one folder');
  assert.equal(created[0].name, 'Specs');

  // Escape followed by focusout must not create a folder
  addBtn.fire('click');
  const input2 = bodyEl.activeInput!;
  input2.value = 'Canceled';
  bodyEl.fire('keydown', { key: 'Escape', target: input2, preventDefault() {} });
  bodyEl.fire('focusout', { target: input2 });
  assert.equal(created.length, 1, 'Escape + focusout must not create a folder');

  // Inline rename Enter + focusout must rename only once
  const renameTarget = Object.assign(new StubEl(), {
    dataset: { bmAction: 'rename-folder', folderId: 'f1' },
    closest: (sel: string) => (sel === '[data-bm-action]' ? renameTarget : null),
  });
  bodyEl.fire('click', { target: renameTarget });
  const input3 = bodyEl.activeInput!;
  assert.ok(input3, 'inline rename input should be rendered');
  input3.value = 'Renamed';
  bodyEl.fire('keydown', { key: 'Enter', target: input3, preventDefault() {} });
  bodyEl.fire('focusout', { target: input3 });
  assert.equal(renamed.length, 1, 'Enter + focusout must rename only once');
});

test('createAddressBar Escape closes empty suggestions dropdown after input is cleared', () => {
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
  const dropdown = el.querySelector('.sb-addr-dropdown');

  bar.setPath('a.md');
  bar.focus();
  assert.equal(dropdown.hidden, false);

  // Clear input -> suggestions are empty, dropdown stays open
  input.value = '';
  input.fire('input');
  assert.equal(dropdown.hidden, false);
  assert.match(dropdown.innerHTML, /No matching files/);

  // Escape must close the empty suggestions dropdown
  input.fire('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(dropdown.hidden, true);
  assert.equal(input.attrs.get('aria-expanded'), 'false');

  // Also test document-level Escape when focus is not on input
  bar.focus();
  input.value = '';
  input.fire('input');
  assert.equal(dropdown.hidden, false);
  docStub.fire('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(dropdown.hidden, true);

  bar.destroy();
});
