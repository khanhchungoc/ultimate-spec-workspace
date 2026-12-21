import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FULL_SEARCH_TEXT_LIMIT,
  SEARCH_VIEW_PATH,
  TEXT_GROUP_COLLAPSED_LIMIT,
  groupTextHitsByFile,
  type SuggestGroup,
  type TextHit,
} from '../src/search.ts';
import { deriveRecentPaths, markVisitEdited, recordVisit } from '../src/accessHistory.ts';
import { createAddressBar, renderSearchFooterHtml } from '../src/ui/addressBar.ts';
import { isImeComposingEnter } from '../src/ui/searchShared.ts';
import { renderSearchPageResultsHtml } from '../src/ui/searchPage.ts';

test('groupTextHitsByFile groups by path, sorts files by best score, and sorts hits by line', () => {
  const hits: TextHit[] = [
    { path: 'docs/other.md', line: 40, snippet: 'mentions authentication loosely in a long paragraph here' },
    { path: 'docs/auth.md', line: 25, snippet: 'auth flow second occurrence' },
    { path: 'docs/auth.md', line: 5, snippet: 'auth' },
    { path: 'src/app.ts', line: 10, snippet: 'auth in code file' },
  ];

  const specGrouped = groupTextHitsByFile(hits, 'auth', { scope: 'spec' });
  assert.deepEqual(
    specGrouped.map((g) => g.path),
    ['docs/auth.md', 'docs/other.md']
  );
  assert.deepEqual(
    specGrouped[0].hits.map((h) => h.line),
    [5, 25]
  );

  const fullGrouped = groupTextHitsByFile(hits, 'auth', { scope: 'full' });
  assert.equal(fullGrouped.some((g) => g.path === 'src/app.ts'), true);

  const scoped = groupTextHitsByFile(hits, 'auth', { scope: 'spec', withinPath: 'docs/other.md' });
  assert.deepEqual(scoped.map((g) => g.path), ['docs/other.md']);
  assert.deepEqual(groupTextHitsByFile(hits, '   '), []);
});

test('accessHistory ignores SEARCH_VIEW_PATH', () => {
  const afterVisit = recordVisit([], { path: SEARCH_VIEW_PATH, now: 1000 });
  assert.equal(afterVisit.length, 0);

  const afterEdit = markVisitEdited([], SEARCH_VIEW_PATH, 1000);
  assert.equal(afterEdit.length, 0);

  const recents = deriveRecentPaths([
    { id: '1', path: SEARCH_VIEW_PATH, visitedAt: 2000 },
    { id: '2', path: 'specs/auth.md', visitedAt: 1000 },
  ]);
  assert.deepEqual(recents, ['specs/auth.md']);
});

test('renderSearchFooterHtml includes View all results button when showFullSearch is true', () => {
  const hidden = renderSearchFooterHtml('spec', '');
  assert.equal(hidden.includes('View all results'), false);

  const shown = renderSearchFooterHtml('spec', 'docs', { showFullSearch: true });
  assert.equal(shown.includes('sb-addr-view-all'), true);
  assert.equal(shown.includes('View all results'), true);
});

test('isImeComposingEnter catches native isComposing and Safari keyCode 229', () => {
  assert.equal(isImeComposingEnter({ isComposing: true, keyCode: 13 } as KeyboardEvent), true);
  assert.equal(isImeComposingEnter({ isComposing: false, keyCode: 229 } as KeyboardEvent), true);
  assert.equal(isImeComposingEnter({ isComposing: false, keyCode: 13 } as KeyboardEvent), false);
});

test('renderSearchPageResultsHtml renders grouped text hits, collapse/expand limits, and escapes XSS', () => {
  const manyHits: TextHit[] = Array.from({ length: TEXT_GROUP_COLLAPSED_LIMIT + 2 }, (_, idx) => ({
    path: 'specs/payments.md',
    line: idx + 1,
    snippet: idx === 0 ? '<script>alert(1)</script> refund rule' : `refund rule line ${idx + 1}`,
    headingSlug: idx === 0 ? 'bad<tag>' : undefined,
  }));
  const textGroups = groupTextHitsByFile(manyHits, 'refund', { scope: 'spec' });

  const collapsed = renderSearchPageResultsHtml(
    {
      query: 'refund',
      withinPath: '',
      scope: 'spec',
      activeTab: 'all',
      status: 'complete',
      groups: [],
      textGroups,
      textHitCount: manyHits.length,
      textCapped: true,
      recentQueries: [],
      expandedGroups: new Set(),
      collapsedTextFiles: new Set(),
      expandedTextFiles: new Set(),
      activeIndex: -1,
      inputId: 'q',
    },
    true
  );

  assert.equal(collapsed.html.includes('<script>'), false);
  assert.equal(collapsed.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(collapsed.html.includes('#bad&lt;tag&gt;'), true);
  assert.equal(collapsed.html.includes('Show 2 more matches'), true);
  assert.equal(collapsed.html.includes(`first ${FULL_SEARCH_TEXT_LIMIT} text matches`), true);
  assert.equal(collapsed.navItems.length, TEXT_GROUP_COLLAPSED_LIMIT);

  const expanded = renderSearchPageResultsHtml(
    {
      query: 'refund',
      withinPath: '',
      scope: 'spec',
      activeTab: 'all',
      status: 'complete',
      groups: [],
      textGroups,
      textHitCount: manyHits.length,
      textCapped: false,
      recentQueries: [],
      expandedGroups: new Set(),
      collapsedTextFiles: new Set(),
      expandedTextFiles: new Set(['specs/payments.md']),
      activeIndex: -1,
      inputId: 'q',
    },
    true
  );
  assert.equal(expanded.navItems.length, manyHits.length);
  assert.equal(expanded.html.includes('Show 2 more matches'), false);

  const hiddenFile = renderSearchPageResultsHtml(
    {
      query: 'refund',
      withinPath: '',
      scope: 'spec',
      activeTab: 'all',
      status: 'complete',
      groups: [],
      textGroups,
      textHitCount: manyHits.length,
      textCapped: false,
      recentQueries: [],
      expandedGroups: new Set(),
      collapsedTextFiles: new Set(['specs/payments.md']),
      expandedTextFiles: new Set(),
      activeIndex: -1,
      inputId: 'q',
    },
    true
  );
  assert.equal(hiddenFile.navItems.length, 0);
  assert.equal(hiddenFile.html.includes('aria-expanded="false"'), true);
});

test('renderSearchPageResultsHtml renders folder inline expansion alongside Search in this folder', () => {
  const groups: SuggestGroup[] = [
    {
      kind: 'folders',
      title: 'Folders',
      items: [
        {
          group: 'folders',
          id: 'folder:specs',
          label: 'specs',
          path: 'specs',
          kind: 'dir',
          score: 100,
        },
      ],
      total: 1,
    },
  ];

  const rendered = renderSearchPageResultsHtml(
    {
      query: 'spec',
      withinPath: '',
      scope: 'spec',
      activeTab: 'all',
      status: 'searching',
      groups,
      textGroups: [],
      textHitCount: 0,
      textCapped: false,
      recentQueries: [],
      expandedGroups: new Set(),
      collapsedTextFiles: new Set(),
      expandedTextFiles: new Set(),
      folderBrowse: {
        expandedFolders: new Set(['folder:specs']),
        getFolderChildren: (dir) =>
          dir === 'specs' ? [{ name: 'auth.md', path: 'specs/auth.md', kind: 'file' }] : [],
      },
      activeIndex: -1,
      inputId: 'q',
    },
    true
  );

  assert.equal(rendered.html.includes('data-toggle-dir-path="specs"'), true);
  assert.equal(rendered.html.includes('data-folder-path="specs"'), true);
  assert.equal(rendered.html.includes('auth.md'), true);
  assert.equal(rendered.html.includes('role="progressbar"'), true);
  assert.equal(rendered.navItems.length, 2);
});

test('renderSearchPageResultsHtml renders empty state and escapes query', () => {
  const rendered = renderSearchPageResultsHtml(
    {
      query: '<img src=x>',
      withinPath: '',
      scope: 'spec',
      activeTab: 'all',
      status: 'complete',
      groups: [],
      textGroups: [],
      textHitCount: 0,
      textCapped: false,
      recentQueries: [],
      expandedGroups: new Set(),
      collapsedTextFiles: new Set(),
      expandedTextFiles: new Set(),
      activeIndex: -1,
      inputId: 'q',
    },
    true
  );
  assert.equal(rendered.html.includes('<img src=x>'), false);
  assert.equal(rendered.html.includes('No results for "&lt;img src=x&gt;"'), true);
});

test('search-page.css hides right-side row actions until hover/focus and keeps file headers without hover tint', () => {
  const css = readFileSync(new URL('../src/styles/search-page.css', import.meta.url), 'utf8');
  assert.match(css, /@media\s*\(hover:\s*hover\)[\s\S]*?\.sb-sp-row-actions\s*\{[\s\S]*?opacity:\s*0;/);
  assert.match(css, /\.sb-sp-row:hover\s*>\s*\.sb-sp-row-actions/);
  assert.match(css, /\.sb-sp-file-head:hover\s*>\s*\.sb-sp-row-actions/);
  assert.equal(/\.sb-sp-file-head:hover\s*\{/.test(css), false);
});

test('addressBar closes dropdown on capture-phase pointerdown and window blur and cleans up listeners', () => {
  const docCalls: Array<{ type: string; capture: boolean; removed?: boolean }> = [];
  const winCalls: Array<{ type: string; removed?: boolean }> = [];
  const docListeners = new Map<string, (e: unknown) => void>();
  const winListeners = new Map<string, () => void>();

  const makeEl = () => {
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    const el: Record<string, unknown> = {
      className: '',
      value: '',
      hidden: false,
      innerHTML: '',
      clientWidth: 200,
      scrollWidth: 100,
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        toggle: (c: string, force?: boolean) => (force ?? !classes.has(c) ? classes.add(c) : classes.delete(c)),
        contains: (c: string) => classes.has(c),
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      removeAttribute: (k: string) => attrs.delete(k),
      addEventListener: () => {},
      removeEventListener: () => {},
      querySelectorAll: () => [],
      appendChild: () => {},
      contains: () => false,
      focus: () => {},
      select: () => {},
      blur: () => {},
    };
    el.querySelector = () => el;
    return el;
  };

  const doc = {
    createElement: () => makeEl(),
    defaultView: {
      addEventListener: (type: string, cb: () => void) => {
        winCalls.push({ type });
        winListeners.set(type, cb);
      },
      removeEventListener: (type: string) => {
        winCalls.push({ type, removed: true });
      },
    },
    addEventListener: (type: string, cb: (e: unknown) => void, capture?: boolean) => {
      docCalls.push({ type, capture: Boolean(capture) });
      docListeners.set(type, cb);
    },
    removeEventListener: (type: string, _cb: (e: unknown) => void, capture?: boolean) => {
      docCalls.push({ type, capture: Boolean(capture), removed: true });
    },
  };

  const bar = createAddressBar(doc as unknown as Document, {
    getSuggestions: () => [],
    onSelect: () => {},
    onOpenPath: () => {},
    onToggleBookmark: () => {},
  });

  const pdCall = docCalls.find((c) => c.type === 'pointerdown' && !c.removed);
  assert.ok(pdCall && pdCall.capture === true, 'expected capture-phase pointerdown listener');
  assert.ok(winListeners.has('blur'), 'expected window blur listener');

  bar.setPath('specs/auth.md');
  bar.focus();
  assert.equal(bar.el.classList.contains('is-open'), true);

  winListeners.get('blur')!();
  assert.equal(bar.el.classList.contains('is-open'), false);

  bar.focus();
  assert.equal(bar.el.classList.contains('is-open'), true);
  docListeners.get('pointerdown')!({ target: {} });
  assert.equal(bar.el.classList.contains('is-open'), false);

  bar.destroy();
  assert.ok(docCalls.some((c) => c.type === 'pointerdown' && c.capture === true && c.removed));
  assert.ok(winCalls.some((c) => c.type === 'blur' && c.removed));
});

