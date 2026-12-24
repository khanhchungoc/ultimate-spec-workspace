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
import { createAddressBar, renderSearchFooterHtml, renderSuggestionsHtml } from '../src/ui/addressBar.ts';
import {
  commonDirPrefix,
  formatHeadingTrail,
  isImeComposingEnter,
  middleTruncatePath,
  renderScopeSwitchHtml,
} from '../src/ui/searchShared.ts';
import { mountSearchPage, renderSearchPageResultsHtml } from '../src/ui/searchPage.ts';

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
  assert.equal(collapsed.html.includes('sb-sp-heading-chip'), false);
  assert.equal(collapsed.html.includes('#bad&lt;tag&gt;'), false);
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
  assert.match(css, /\.sb-sp-tab\.is-empty:not\(\.is-active\)/);
  assert.match(css, /\.sb-doc\s+\.sb-search-page\s+:is\([\s\S]*?cursor:\s*pointer;/);
  assert.equal(css.includes('.sb-sp-heading-chip'), false);
  assert.equal(css.includes('.sb-sp-back-btn'), false);
  const navCss = readFileSync(new URL('../src/styles/bookmarks-nav.css', import.meta.url), 'utf8');
  assert.match(navCss, /\.sb-addr-scope\s*\{[\s\S]*?border:\s*none;/);
  assert.equal(/\.sb-addr-scope:hover\s*\{/.test(navCss), false);
  assert.equal(/\.sb-addr-scope\[aria-checked="true"\]\s*\{/.test(navCss), false);
  assert.match(navCss, /\.sb-addr-scope\[aria-checked="true"\]\s+\.sb-addr-scope-track\s*\{[\s\S]*?background:\s*var\(--sb-accent\);/);
  assert.match(navCss, /\.sb-addr-scope\[aria-checked="true"\]\s+\.sb-addr-scope-thumb\s*\{[\s\S]*?background:\s*var\(--sb-accent-fg\);/);
});

test('renderScopeSwitchHtml renders a single accessible toggle switch with one label', () => {
  const specHtml = renderScopeSwitchHtml('spec');
  assert.equal(specHtml.includes('role="switch"'), true);
  assert.equal(specHtml.includes('aria-checked="false"'), true);
  assert.equal(specHtml.includes('All files'), true);
  assert.equal(specHtml.includes('Spec files'), false);

  const fullHtml = renderScopeSwitchHtml('full');
  assert.equal(fullHtml.includes('aria-checked="true"'), true);
  assert.equal(fullHtml.includes('data-scope-toggle'), true);

  const footer = renderSearchFooterHtml('full', '');
  assert.equal(footer.includes('role="switch"'), true);
  assert.equal(footer.includes('aria-checked="true"'), true);
});

test('mountSearchPage marks 0-result pills is-empty, toggles scope, collapses sections, and selects clicked text hit', async () => {
  let clickHandler: ((e: Event) => void) | null = null;
  const makeSlot = () => ({ innerHTML: '', value: '', hidden: false, focus: () => {}, select: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  const slots: Record<string, ReturnType<typeof makeSlot>> = {
    input: makeSlot(),
    clear: makeSlot(),
    scope: makeSlot(),
    within: makeSlot(),
    tabs: makeSlot(),
    summary: makeSlot(),
    results: makeSlot(),
  };
  const container = {
    innerHTML: '',
    querySelector: (sel: string) => {
      if (sel.startsWith('#sb-search-page-input-')) return slots.input;
      if (sel === '[data-sp-clear]') return slots.clear;
      if (sel === '.sb-sp-scope-slot') return slots.scope;
      if (sel === '.sb-sp-within-slot') return slots.within;
      if (sel === '.sb-sp-tabs-slot') return slots.tabs;
      if (sel === '.sb-sp-summary-slot') return slots.summary;
      if (sel === '.sb-sp-results') return slots.results;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener: (type: string, cb: (e: Event) => void) => {
      if (type === 'click') clickHandler = cb;
    },
    removeEventListener: () => {},
  };

  const scopeChanges: string[] = [];
  const selected: Array<{ path: string; line?: number; headingSlug?: string }> = [];
  const controller = mountSearchPage(
    container as unknown as HTMLElement,
    { searchScope: 'spec' },
    { query: 'refund' },
    {
      getSuggestions: () => [
        {
          kind: 'files',
          title: 'Files',
          items: [{ group: 'files', id: 'file:specs/refund.md', label: 'refund.md', path: 'specs/refund.md', kind: 'file', score: 10 }],
          total: 1,
        },
      ],
      searchText: async () => [
        { path: 'specs/refund.md', line: 12, snippet: 'refund rule', headingSlug: 'rules' },
      ],
      onSearchScopeChange: (scope) => scopeChanges.push(scope),
      onSelect: (item) => selected.push({ path: item.path, line: item.line, headingSlug: item.headingSlug }),
      onClose: () => {},
    }
  );

  assert.equal(container.innerHTML.includes('data-sp-back'), false);

  await new Promise((r) => setTimeout(r, 0));

  assert.match(slots.tabs.innerHTML, /data-sp-tab="folders"[^>]*>/);
  assert.match(slots.tabs.innerHTML, /sb-sp-tab is-empty" data-sp-tab="folders"/);
  assert.doesNotMatch(slots.tabs.innerHTML, /sb-sp-tab is-empty" data-sp-tab="files"/);
  assert.doesNotMatch(slots.tabs.innerHTML, /sb-sp-tab is-empty" data-sp-tab="text"/);

  const toggleTarget = { closest: (sel: string) => (sel === '[data-scope-toggle]' ? {} : null) };
  clickHandler!({ target: toggleTarget, stopPropagation: () => {} } as unknown as Event);
  assert.deepEqual(scopeChanges, ['full']);

  await new Promise((r) => setTimeout(r, 0));

  // Collapse the Files section: heading stays with count, rows hide, state records it
  const collapseFilesBtn = { dataset: { toggleSection: 'files' } };
  const collapseFilesTarget = { closest: (sel: string) => (sel === '[data-toggle-section]' ? collapseFilesBtn : null) };
  clickHandler!({ target: collapseFilesTarget, stopPropagation: () => {} } as unknown as Event);
  assert.equal(controller.getState().collapsedSections.includes('files'), true);
  assert.match(slots.results.innerHTML, /data-toggle-section="files" aria-expanded="false"/);
  assert.equal(slots.results.innerHTML.includes('class="sb-sp-list"'), false);

  // Expand the Files section again
  clickHandler!({ target: collapseFilesTarget, stopPropagation: () => {} } as unknown as Event);
  assert.equal(controller.getState().collapsedSections.includes('files'), false);
  assert.equal(slots.results.innerHTML.includes('class="sb-sp-list"'), true);

  // Collapse and re-expand Text matches section
  const collapseTextBtn = { dataset: { toggleSection: 'text' } };
  const collapseTextTarget = { closest: (sel: string) => (sel === '[data-toggle-section]' ? collapseTextBtn : null) };
  clickHandler!({ target: collapseTextTarget, stopPropagation: () => {} } as unknown as Event);
  assert.match(slots.results.innerHTML, /data-toggle-section="text" aria-expanded="false"/);
  assert.equal(slots.results.innerHTML.includes('class="sb-sp-hit-row"'), false);
  clickHandler!({ target: collapseTextTarget, stopPropagation: () => {} } as unknown as Event);

  const hitMatch = slots.results.innerHTML.match(/class="sb-sp-hit-row" data-sp-idx="(\d+)"/);
  assert.ok(hitMatch, 'expected rendered text hit row with data-sp-idx');
  const hitBtn = { dataset: { spIdx: hitMatch[1] } };
  const hitTarget = { closest: (sel: string) => (sel === '[data-sp-idx]' ? hitBtn : null) };
  clickHandler!({ target: hitTarget, ctrlKey: false, metaKey: false, stopPropagation: () => {} } as unknown as Event);
  assert.deepEqual(selected, [{ path: 'specs/refund.md', line: 12, headingSlug: 'rules' }]);

  controller.destroy();
});

test('navbar settings dropdown no longer renders sb-search-page-btn', () => {
  const appSrc = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  assert.equal(appSrc.includes('sb-search-page-btn'), false);
  assert.equal(appSrc.includes('searchPageBtnEl'), false);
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

test('path and heading trail helpers keep differing segments and cap trail depth', () => {
  assert.equal(formatHeadingTrail(['Guide', 'Billing', 'Refunds'], 2), '… › Billing › Refunds');
  assert.equal(formatHeadingTrail(['Guide', 'Billing'], 2), 'Guide › Billing');
  assert.equal(formatHeadingTrail([], 2), '');

  assert.equal(commonDirPrefix(['docs/features/v1/billing.md', 'docs/features/v2/billing.md']), 'docs/features');
  assert.equal(commonDirPrefix(['docs/features/v1/billing.md']), '');
  assert.equal(commonDirPrefix(['docs/a.md', 'notes/b.md']), '');

  const truncated = middleTruncatePath('docs/features/2026/payments/v2/checkout/spec.md', 32);
  assert.ok(truncated.startsWith('docs/…/'));
  assert.ok(truncated.endsWith('checkout/spec.md') || truncated.endsWith('spec.md'));

  const v1 = middleTruncatePath('project-baseline-v1/specs/user-stories/published/356067-email-scheme-updates-approved-email', 52);
  const v2 = middleTruncatePath('project-baseline-v2/specs/user-stories/published/356067-email-scheme-updates-approved-email', 52);
  assert.ok(v1.startsWith('project-baseline-v1/…'));
  assert.ok(v2.startsWith('project-baseline-v2/…'));
  assert.notEqual(v1, v2);
  assert.ok(v1.length <= 52);
  assert.ok(v2.length <= 52);
});

test('searchPage and addressBar render heading trails without line numbers and dim common prefixes', () => {
  const hits: TextHit[] = [
    {
      path: 'docs/features/v1/billing.md',
      line: 42,
      snippet: 'Refund token handling',
      headingSlug: 'refund-rules',
      headingTrail: ['Billing', 'Checkout', 'Refund rules'],
    },
    {
      path: 'docs/features/v2/notes.txt',
      line: 9,
      snippet: 'Refund token note',
    },
  ];
  const textGroups = groupTextHitsByFile(hits, 'refund', { scope: 'spec' });
  const pageHtml = renderSearchPageResultsHtml(
    {
      query: 'refund',
      withinPath: '',
      scope: 'spec',
      activeTab: 'all',
      status: 'complete',
      groups: [],
      textGroups,
      textHitCount: hits.length,
      textCapped: false,
      recentQueries: [],
      expandedGroups: new Set(),
      collapsedTextFiles: new Set(),
      expandedTextFiles: new Set(),
      activeIndex: -1,
      inputId: 'sp-in',
    },
    true
  ).html;

  assert.match(pageHtml, /sb-sp-hit-heading sb-truncate">… › Checkout › <mark class="sb-search-highlight">Refund<\/mark> rules</);
  assert.equal(pageHtml.includes('L42'), false);
  assert.equal(pageHtml.includes('L9'), false);
  assert.match(pageHtml, /sb-path-shared">docs\/features\/</);
  assert.match(pageHtml, /sb-path-diff">v2</);

  const textGroup: SuggestGroup = {
    kind: 'text',
    title: 'Text matches',
    items: textGroups.flatMap((g) => g.hits),
  };
  const navHtml = renderSuggestionsHtml([textGroup], -1, 'opt', 'refund');
  assert.match(navHtml, /sb-heading-trail">… › Checkout › <mark class="sb-search-highlight">Refund<\/mark> rules</);
  assert.equal(navHtml.includes(':42'), false);
  assert.equal(navHtml.includes(':9'), false);
  assert.match(navHtml, /notes\.txt/);
});



test('mountSearchPage keeps focus across a redraw and cancels superseded searches', async () => {
  // Every redraw of the results replaces the controls, so the focused node leaves the page.
  let generation = 0;
  let clickHandler: ((e: Event) => void) | null = null;
  const doc = { activeElement: null as unknown };
  const focused: string[] = [];
  const control = (attr: string, value: string) => ({
    generation,
    getAttribute: (name: string) => (name === attr ? value : null),
    focus: () => focused.push(`${attr}=${value}@${generation}`),
  });
  const makeSlot = () => ({ innerHTML: '', value: '', hidden: false, focus: () => {}, select: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  const slots = new Map<string, ReturnType<typeof makeSlot>>();
  const results = { ...makeSlot() };
  Object.defineProperty(results, 'innerHTML', { get: () => '', set: () => { generation++; } });
  const container = {
    innerHTML: '',
    ownerDocument: doc,
    contains: (node: { generation: number }) => node.generation === generation,
    querySelector: (sel: string) => {
      if (sel === '.sb-sp-results') return results;
      if (!slots.has(sel)) slots.set(sel, makeSlot());
      return slots.get(sel)!;
    },
    querySelectorAll: (sel: string) =>
      sel === '[data-sp-tab]' ? [control('data-sp-tab', 'all'), control('data-sp-tab', 'files')] : [],
    addEventListener: (type: string, cb: (e: Event) => void) => {
      if (type === 'click') clickHandler = cb;
    },
    removeEventListener: () => {},
  };
  const signals: AbortSignal[] = [];
  const rejects: Array<(err: unknown) => void> = [];
  const controller = mountSearchPage(
    container as unknown as HTMLElement,
    { searchScope: 'spec' },
    { query: 'refund' },
    {
      getSuggestions: () => [],
      searchText: (_query, opts) => {
        signals.push(opts.signal!);
        return new Promise((_resolve, reject) => rejects.push(reject));
      },
      onSearchScopeChange: () => {},
      onSelect: () => {},
    }
  );

  doc.activeElement = control('data-sp-tab', 'files');
  const tab = { dataset: { spTab: 'files' } };
  clickHandler!({ target: { closest: (sel: string) => (sel === '[data-sp-tab]' ? tab : null) } } as unknown as Event);
  assert.deepEqual(focused, [`data-sp-tab=files@${generation}`]);

  doc.activeElement = null;
  clickHandler!({ target: { closest: (sel: string) => (sel === '[data-scope-toggle]' ? {} : null) } } as unknown as Event);
  assert.equal(signals[0].aborted, true);

  await new Promise((r) => setTimeout(r, 0));
  rejects[1](Object.assign(new Error('cancelled'), { name: 'AbortError' }));
  await new Promise((r) => setTimeout(r, 0));
  assert.doesNotMatch(slots.get('.sb-sp-summary-slot')!.innerHTML, /failed/);

  controller.destroy();
  assert.equal(signals[1].aborted, true);
});
