import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKMARKS_MIN_HEIGHT,
  clampBookmarksHeight,
  createBookmarksPane,
  defaultBookmarksHeight,
  renderBookmarkTreeHtml,
} from '../src/ui/bookmarksPane.ts';
import { mountHomePage, renderHomePageHtml } from '../src/ui/homePage.ts';
import { createAddressBar, formatNavbarPaths } from '../src/ui/addressBar.ts';
import { buildSuggestSections, renderSearchFooterHtml, renderSuggestionsHtml } from '../src/ui/suggestList.ts';
import { renderRecentSearchesHtml, renderWithinBannerHtml } from '../src/ui/searchShared.ts';
import { looksLikePath } from '../src/pastedPath.ts';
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
  assert.match(html, /Recent files/);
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

test('renderSearchFooterHtml marks the active scope', () => {
  const html = renderSearchFooterHtml('full');
  assert.match(html, /role="switch" aria-checked="true" data-scope-toggle/);
  const specHtml = renderSearchFooterHtml('spec');
  assert.match(specHtml, /role="switch" aria-checked="false" data-scope-toggle/);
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
  /** Home parses its new page in a `template` before it replaces the old one. */
  get ownerDocument(): { createElement(): StubEl } {
    return { createElement: () => new StubEl() };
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

function addressDoc(): Document {
  return { createElement: () => new StubEl(), addEventListener() {}, removeEventListener() {} } as unknown as Document;
}

test('the address bar opens the search, shows the path and toggles its bookmark', () => {
  let searches = 0;
  let toggled = 0;
  const bar = createAddressBar(addressDoc(), {
    rootName: () => 'my-specs',
    onOpenSearch: () => searches++,
    onToggleBookmark: () => toggled++,
  });
  const el = bar.el as unknown as StubEl;
  const open = el.querySelector('.sb-addr-open');
  const bookmarkBtn = el.querySelector('.sb-addr-bookmark');
  const field = el.querySelector('.sb-addr-field');

  bar.setPath('docs/intro.md');
  assert.equal(open.title, 'docs/intro.md');
  open.fire('click');
  field.fire('click', { target: field });
  field.fire('click', { target: open });
  assert.equal(searches, 2, 'the button and the gaps open it, once each');

  bar.setBookmarked(false, false);
  assert.equal(bookmarkBtn.hidden, true);
  bar.setBookmarked(true, true);
  assert.equal(bookmarkBtn.hidden, false);
  assert.equal(bookmarkBtn.attrs.get('aria-pressed'), 'true');
  bookmarkBtn.fire('click');
  assert.equal(toggled, 1);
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

test('renderWithinBannerHtml returns empty when inactive and renders back banner for active folder', () => {
  assert.equal(renderWithinBannerHtml(''), '');
  const html = renderWithinBannerHtml('docs/<auth>');
  assert.match(html, /^<div class="sb-addr-within-bar" role="status">/);
  assert.match(html, /class="sb-addr-within-back"/);
  assert.match(html, /← Back/);
  assert.match(html, /In <b>docs\/&lt;auth&gt;<\/b>/);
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

test('createAddressBar copy button shows when a path is set and copies it, without the workspace item', () => {
  const copied: string[] = [];
  const bar = createAddressBar(addressDoc(), {
    rootName: () => 'my-specs',
    onOpenSearch: () => {},
    onToggleBookmark: () => {},
    onCopyPath: (path) => copied.push(path),
  });
  const copyBtn = (bar.el as unknown as StubEl).querySelector('.sb-addr-copy');
  bar.setPath('');
  assert.equal(copyBtn.hidden, true);
  bar.setPath('specs/auth/login.md');
  assert.equal(copyBtn.hidden, false);

  let prevented = false;
  let stopped = false;
  copyBtn.fire('mousedown', { preventDefault: () => (prevented = true), stopPropagation: () => (stopped = true) });
  assert.equal(prevented && stopped, true);
  let clickStopped = false;
  copyBtn.fire('click', { stopPropagation: () => (clickStopped = true) });
  assert.equal(clickStopped, true);
  assert.deepEqual(copied, ['specs/auth/login.md']);
  assert.equal(copyBtn.attrs.get('data-copied'), 'true');
  assert.equal(copyBtn.title, 'Copied');

  bar.setPath('');
  assert.equal(copyBtn.hidden, true);
  bar.destroy();
});

test('formatNavbarPaths shows relative path for workspace and Windows paths, the bar copies the relative one', async () => {
  const { readFileSync } = await import('node:fs');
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

  const multiRoots = [
    { prefix: 'ultimate-spec-workspace', rootPath: 'c:/Users/me/ultimate/ultimate-spec-workspace' },
    { prefix: 'other-repo', rootPath: 'c:/Users/me/ultimate/other-repo' },
  ];
  assert.deepEqual(
    formatNavbarPaths('ultimate-spec-workspace/README.md', 'c:/Users/me/ultimate/ultimate-spec-workspace', multiRoots),
    { displayPath: 'ultimate-spec-workspace/README.md', fullPath: 'c:/Users/me/ultimate/ultimate-spec-workspace/README.md' }
  );
  assert.deepEqual(
    formatNavbarPaths('other-repo/docs/a.md', 'c:/Users/me/ultimate/ultimate-spec-workspace', multiRoots),
    { displayPath: 'other-repo/docs/a.md', fullPath: 'c:/Users/me/ultimate/other-repo/docs/a.md' }
  );

  const copied: string[] = [];
  const bar = createAddressBar(addressDoc(), {
    rootName: () => 'dlp',
    onOpenSearch: () => {},
    onToggleBookmark: () => {},
    onCopyPath: (path) => copied.push(path),
  });
  const el = bar.el as unknown as StubEl;
  const { displayPath, fullPath } = formatNavbarPaths('specs/auth/login.md', 'C:/Users/me/dlp');
  bar.setPath(displayPath, fullPath);
  assert.equal(el.querySelector('.sb-addr-open').title, 'C:/Users/me/dlp/specs/auth/login.md');
  el.querySelector('.sb-addr-copy').fire('click', { stopPropagation() {} });
  assert.deepEqual(copied, ['specs/auth/login.md']);
  bar.destroy();

  const navCss = readFileSync(new URL('../src/styles/bookmarks-nav.css', import.meta.url), 'utf8');
  assert.match(navCss, /\.sb-addr-bar\s+\.sb-addr-copy:not\(\[hidden\]\),[^{}]*\{[^}]*visibility:\s*hidden;/);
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
