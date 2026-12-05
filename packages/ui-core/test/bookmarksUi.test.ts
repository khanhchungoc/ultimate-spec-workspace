import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKMARKS_MIN_HEIGHT,
  clampBookmarksHeight,
  defaultBookmarksHeight,
  renderBookmarkTreeHtml,
} from '../src/ui/bookmarksPane.ts';
import { renderHomePageHtml } from '../src/ui/homePage.ts';
import { createAddressBar, looksLikePath, renderSuggestionsHtml } from '../src/ui/addressBar.ts';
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

test('renderHomePageHtml renders header, search box, recent bookmarks, tree, and recent files', () => {
  const b1 = makeBookmark({ id: 'b1', absPath: '/workspace/docs/a.md', label: 'Spec A' });
  const b2 = makeBookmark({ id: 'b2', absPath: '/other/missing.md', label: 'Missing Spec' });
  const html = renderHomePageHtml({
    bookmarks: [b1, b2],
    folders: [],
    recentBookmarkIds: ['b1'],
    recentFiles: ['docs/a.md', 'docs/deleted.md'],
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs/a.md']),
    hintText: 'Pick a file or search.',
  });

  assert.match(html, /Ultimate Spec Explorer/);
  assert.match(html, /Pick a file or search\./);
  assert.match(html, /data-home-search/);
  assert.match(html, /Recent Bookmarks/);
  assert.match(html, /sb-home-card"[^>]*data-bookmark-id="b1"/);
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
    recentBookmarkIds: ['b-miss', 'b-ok'],
    recentFiles: [],
    workspaceRoot: ROOT,
    knownPaths: new Set(['docs/a.md']),
  });
  assert.ok(html.indexOf('data-bookmark-id="b-ok"') < html.indexOf('data-bookmark-id="b-miss"'));
  assert.match(html, /sb-home-tree-folder"[^>]*draggable="true"/);
  assert.match(html, /sb-home-tree-bookmark"[^>]*draggable="true"/);
});

test('renderHomePageHtml omits Recent Bookmarks and Recent Files when empty', () => {
  const html = renderHomePageHtml({
    bookmarks: [],
    folders: [],
    recentBookmarkIds: [],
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

test('createAddressBar keyboard navigation, star toggle, and Esc restore', () => {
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
  const star = el.querySelector('.sb-addr-star');
  const dropdown = el.querySelector('.sb-addr-dropdown');

  bar.setPath('docs/intro.md');
  assert.equal(input.value, 'docs/intro.md');

  bar.setBookmarked(false, false);
  assert.equal(star.hidden, true);

  bar.setBookmarked(true, true);
  assert.equal(star.hidden, false);
  assert.equal(star.attrs.get('aria-pressed'), 'true');
  star.fire('click');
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
