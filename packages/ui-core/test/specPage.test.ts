import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { SpecItem } from '../src/specBoard.ts';
import { BOARD_VIEW_PATH, buildSpecModel } from '../src/specView.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createNavigationHistory } from '../src/ui/navigationHistory.ts';
import type { SpecBoard } from '../src/ui/specBoardView.ts';
import { createSpecPage, defaultTab, hasTabs, pageItem } from '../src/ui/specPage.ts';

function item(key: string, extra: Partial<SpecItem> = {}): SpecItem {
  return {
    key, path: key, heading: null, level: 'story', id: key, title: key, status: '', priority: '',
    kind: null, parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null, ...extra,
  };
}
const epic = item('e.md', { level: 'epic' });
const bare = item('bare.md', { level: 'epic' });
const story = item('s.md', { parent: epic.key });
const inside = item('e.md#one', { path: 'e.md', heading: 'one', parent: epic.key });
const row = item('e.md#row', { path: 'e.md', heading: 'row', parent: epic.key, row: true });
const lone = item('many.md#a', { path: 'many.md', heading: 'a' });
const model = buildSpecModel([epic, bare, story, inside, row, lone]);
const get = (key: string) => model.items.get(key)!;

test('the item of a page is the one at the heading, else that of the file', () => {
  assert.equal(pageItem(model, 'e.md', null)?.key, 'e.md');
  assert.equal(pageItem(model, 'e.md', 'one')?.key, 'e.md#one');
  assert.equal(pageItem(model, 'e.md', 'no-such-heading')?.key, 'e.md');
  assert.equal(pageItem(model, 'e.md', 'row')?.key, 'e.md', 'a table row has no page');
  assert.equal(pageItem(model, 'many.md', null), null, 'a file that only holds items');
  assert.equal(pageItem(model, 'other.md', null), null);
});

test('a page opens on Board, and on Spec if the board is empty or the item is a story', () => {
  assert.equal(defaultTab(model, get('e.md')), 'board');
  assert.equal(defaultTab(model, get('bare.md')), 'spec');
  assert.equal(defaultTab(model, get('s.md')), 'spec');
  assert.equal(hasTabs(model, get('bare.md')), true, 'a parent keeps Board and List');
  assert.equal(hasTabs(model, get('s.md')), false);
});

type FakeEl = {
  className: string;
  innerHTML: string;
  hidden: boolean;
  parentElement: FakeEl | HTMLElement | null;
  childrenList: FakeEl[];
  attrs: Record<string, string>;
  setAttribute(name: string, val: string): void;
  appendChild(child: FakeEl): void;
  addEventListener(): void;
  querySelector(selector: string): FakeEl | null;
  remove(): void;
};

const previousDocument = globalThis.document;
globalThis.document = {
  createElement: () => {
    const el: FakeEl = {
      className: '',
      innerHTML: '',
      hidden: false,
      parentElement: null,
      childrenList: [],
      attrs: {},
      setAttribute(name: string, val: string) {
        el.attrs[name] = val;
      },
      appendChild(child: FakeEl) {
        child.parentElement = el;
        el.childrenList.push(child);
      },
      addEventListener() {},
      querySelector: (selector: string) =>
        el.childrenList.find((child) => child.className !== '' && selector.includes(child.className)) ?? null,
      remove() {
        if (el.parentElement && 'childrenList' in el.parentElement) {
          const list = (el.parentElement as unknown as { childrenList: FakeEl[] }).childrenList;
          const idx = list.indexOf(el);
          if (idx !== -1) list.splice(idx, 1);
        }
        el.parentElement = null;
      },
    };
    return el;
  },
} as unknown as Document;
after(() => void (globalThis.document = previousDocument));

/** A page controller on fakes: the tabs it draws, and the files of each item. */
function openPage(files = 0) {
  const session = createAppSession();
  const drawn: string[] = [];
  const scrolledTo: string[] = [];
  const classes = new Set<string>();
  const navHistory = createNavigationHistory();
  const counts = { doc: 0, tab: 0, appends: 0 };
  const scroller = { scrollTop: 0 };
  const pendingPaints: Array<{ run: () => void; cancelled: boolean }> = [];
  const host = {
    appendChild: (el: { parentElement?: unknown }) => {
      el.parentElement = host;
      counts.appends += 1;
    },
  } as unknown as HTMLElement;
  const docChildren: FakeEl[] = [];
  const docEl = {
    scrollTop: 0,
    childrenList: docChildren,
    appendChild(el: FakeEl) {
      el.parentElement = docEl as unknown as HTMLElement;
      docChildren.push(el);
    },
    replaceChildren(...els: FakeEl[]) {
      for (const prev of docChildren) prev.parentElement = null;
      docChildren.length = 0;
      for (const el of els) docEl.appendChild(el);
    },
    querySelector: (selector: string) =>
      docChildren.find((el) => selector.includes(el.className) && el.className !== '') ?? null,
  };
  let page: ReturnType<typeof createSpecPage>;
  page = createSpecPage(session, {
    rootEl: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c), toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) } } as unknown as HTMLElement,
    docEl: docEl as unknown as HTMLElement,
    scroller,
    navHistory,
    board: {
      model: () => model,
      fileCount: () => files,
      renderItemPage: (_el: HTMLElement, key: string, tab: string) => void drawn.push(`${key} ${tab}`),
      pageOf: (scope: string) => (scope === 'e.md' ? { path: 'e.md', heading: null } : null),
      scope: () => 'e.md',
    } as unknown as SpecBoard,
    renderDocument: () => {
      counts.doc += 1;
      page.clear();
      page.render(host, session.activePath);
    },
    renderTab: () => {
      counts.tab += 1;
      page.render(host, session.activePath);
    },
    loadFile: async () => undefined,
    scrollToHeading: (slug: string) => void scrolledTo.push(slug),
    commitEditor: () => undefined,
    updateNavUi: () => undefined,
    schedulePaint: (run) => {
      const entry = { run, cancelled: false };
      pendingPaints.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
  });
  const show = (path: string, view?: Parameters<typeof page.open>[2], heading: string | null = null, spot = false) => {
    page.open(path, heading, view, spot);
    session.activePath = path;
    page.clear();
    return page.render(host, path);
  };
  const showDeferred = (path: string, view?: Parameters<typeof page.open>[2], heading: string | null = null, spot = false) => {
    page.open(path, heading, view, spot);
    session.activePath = path;
    page.clear();
    assert.equal(page.shouldDefer(path), true);
    page.mountDeferred(false);
  };
  const hasLoading = () => docChildren.some((el) => el.className === 'sb-spec-doc-loading');
  const flushNextPaint = () => {
    const next = pendingPaints.shift();
    if (next && !next.cancelled) next.run();
  };
  return { page, session, drawn, scrolledTo, classes, navHistory, counts, show, showDeferred, hasLoading, flushNextPaint, pendingPaints, docChildren, host, scroller };
}

test('Details is closed on each spec page, a click is not saved, and other files keep the saved choice', () => {
  const { page, show, host } = openPage();
  assert.equal(page.detailsCollapsed(), undefined, 'no page yet: the saved choice applies');
  assert.equal(page.setDetailsCollapsed(false), false, 'so the app saves it');
  show('e.md', 'spec');
  assert.equal(page.detailsCollapsed(), true);
  assert.equal(page.setDetailsCollapsed(false), true, 'the app does not save it');
  assert.equal(page.detailsCollapsed(), false);
  // A redraw of the same page keeps it open, another page starts closed again.
  page.clear();
  page.render(host, 'e.md');
  assert.equal(page.detailsCollapsed(), false);
  show('s.md');
  assert.equal(page.detailsCollapsed(), true);
  show('e.md');
  assert.equal(page.detailsCollapsed(), true);
  show('many.md');
  assert.equal(page.detailsCollapsed(), undefined, 'a file without its own header');
});

test('the tab of an open: default, a place in the text, and a tab the item does not have', () => {
  const { page, drawn, classes, show } = openPage();
  assert.equal(show('e.md'), false, 'Board hides the file');
  assert.equal(page.hidesFile(), true);
  assert.ok(classes.has('sb-spec-board-tab'));
  assert.equal(show('e.md', undefined, 'one', true), true, 'a search result shows the text');
  assert.equal(show('s.md', 'board'), true, 'a story has no Board');
  assert.equal(show('s.md', 'files'), true, 'and no Files tab without files');
  assert.deepEqual(drawn, ['e.md board', 'e.md#one spec', 's.md spec', 's.md spec']);
  assert.equal(classes.has('sb-spec-board-tab'), false);
});

test('a story with files can show Files, and a jump to a place in the text leaves it', () => {
  const { page, drawn, classes, counts, show } = openPage(2);
  assert.equal(show('s.md'), true, 'it opens on Spec');
  page.select('files');
  assert.equal(page.tab(), 'files');
  assert.equal(page.hidesFile(), true);
  assert.ok(classes.has('sb-spec-board-tab'));
  assert.equal(drawn.at(-1), 's.md files');
  page.reveal();
  assert.equal(page.tab(), 'spec');
  assert.equal(page.hidesFile(), false);
  assert.equal(classes.has('sb-spec-board-tab'), false);
  assert.equal(drawn.at(-1), 's.md spec');
  assert.equal(counts.doc, 0);
  assert.equal(counts.tab, 2);
});

test('select, reveal, and switchItem use renderTab without renderDocument or re-attaching pageEl', () => {
  const { page, drawn, scrolledTo, classes, navHistory, counts, show } = openPage(2);
  navHistory.push('e.md', null, 'auto');
  assert.equal(show('e.md'), false);
  assert.equal(page.tab(), 'board');
  assert.equal(navHistory.current()?.view, 'board');
  assert.equal(counts.appends, 1);

  page.select('list');
  page.select('files');
  page.select('spec');
  assert.equal(page.tab(), 'spec');
  assert.equal(page.hidesFile(), false);
  assert.equal(classes.has('sb-spec-board-tab'), false);
  assert.equal(navHistory.current()?.view, 'spec');
  assert.equal(counts.tab, 3);
  assert.equal(counts.doc, 0);
  assert.equal(counts.appends, 1, 'pageEl stays attached in host across tab switches');

  page.select('board');
  assert.equal(page.hidesFile(), true);
  assert.ok(classes.has('sb-spec-board-tab'));
  page.reveal();
  assert.equal(page.tab(), 'spec');
  assert.equal(page.hidesFile(), false);
  assert.equal(classes.has('sb-spec-board-tab'), false);
  page.reveal();
  assert.equal(counts.tab, 5, 'reveal on spec tab is a no-op');

  assert.equal(page.switchItem('e.md', 'one', 'spec', true), true);
  assert.equal(navHistory.current()?.headingSlug, 'one');
  assert.equal(navHistory.current()?.view, 'spec');
  assert.deepEqual(scrolledTo, ['one']);
  assert.equal(drawn.at(-1), 'e.md#one spec');
  assert.equal(counts.tab, 6);
  assert.equal(counts.doc, 0);
  assert.equal(counts.appends, 1);
});

test('deferred body on Board/List/Files builds with loading indicator on first Spec switch and reuses afterwards', () => {
  const { page, session, scrolledTo, classes, counts, showDeferred, hasLoading, flushNextPaint, docChildren } = openPage(2);
  showDeferred('e.md', 'board', 'overview');
  assert.equal(page.isDeferred(), true);
  assert.equal(page.hidesFile(), true);
  assert.equal(hasLoading(), false);

  // Switching between Board, List, and Files keeps the body deferred.
  page.select('list');
  page.select('files');
  assert.equal(page.isDeferred(), true);
  assert.equal(counts.doc, 0);
  assert.equal(hasLoading(), false);

  // First switch to Spec shows the loading indicator and yields before building.
  page.select('spec');
  assert.equal(page.tab(), 'spec');
  assert.equal(page.hidesFile(), false);
  assert.equal(classes.has('sb-spec-board-tab'), false);
  assert.equal(hasLoading(), true);
  const loading = docChildren.find((el) => el.className === 'sb-spec-doc-loading');
  assert.equal(loading?.attrs.role, 'status');
  assert.match(loading?.innerHTML ?? '', /sb-search-spinner/);
  assert.equal(counts.doc, 0, 'body build waits for paint');

  // Completing the scheduled callback clears the loading indicator, builds once, and scrolls to heading.
  flushNextPaint();
  assert.equal(hasLoading(), false);
  assert.equal(page.isDeferred(), false);
  assert.equal(counts.doc, 1);
  assert.deepEqual(scrolledTo, ['overview']);

  // Repeat Spec -> Board -> Spec switches do not show loading or rebuild the document.
  page.select('board');
  page.select('spec');
  assert.equal(hasLoading(), false);
  assert.equal(counts.doc, 1);
  assert.equal(session.activePath, 'e.md');
});

test('switching back to Board or opening another file cancels a pending deferred build', () => {
  const { page, counts, showDeferred, hasLoading, flushNextPaint, pendingPaints, show } = openPage(2);
  showDeferred('e.md', 'board');
  page.select('spec');
  assert.equal(hasLoading(), true);
  assert.equal(pendingPaints.length, 1);

  // User switches back to Board before paint fires.
  page.select('board');
  assert.equal(hasLoading(), false);
  assert.equal(pendingPaints[0].cancelled, true);
  assert.equal(page.isDeferred(), true);
  flushNextPaint();
  assert.equal(counts.doc, 0);

  // User switches to Spec, then navigates to another file before paint fires.
  page.select('spec');
  assert.equal(hasLoading(), true);
  show('s.md');
  assert.equal(hasLoading(), false);
  assert.equal(page.isDeferred(), false);
  flushNextPaint();
  assert.equal(counts.doc, 0);
});

test('reveal() builds a deferred spec synchronously right away', () => {
  const { page, counts, showDeferred, hasLoading, classes } = openPage(2);
  showDeferred('e.md', 'board');
  assert.equal(page.isDeferred(), true);

  page.reveal();
  assert.equal(page.tab(), 'spec');
  assert.equal(page.hidesFile(), false);
  assert.equal(classes.has('sb-spec-board-tab'), false);
  assert.equal(page.isDeferred(), false);
  assert.equal(hasLoading(), false);
  assert.equal(counts.doc, 1);
});

test('switchItem to spec while deferred shows loading and scrolls after paint', () => {
  const { page, counts, scrolledTo, showDeferred, hasLoading, flushNextPaint } = openPage(2);
  showDeferred('e.md', 'board');
  assert.equal(page.switchItem('e.md', 'one', 'spec', true), true);
  assert.equal(hasLoading(), true);
  assert.equal(counts.doc, 0);

  flushNextPaint();
  assert.equal(hasLoading(), false);
  assert.equal(page.isDeferred(), false);
  assert.equal(counts.doc, 1);
  assert.deepEqual(scrolledTo, ['one']);
});

test('each tab keeps its own scroll place: the first visit starts at the top, a return goes back', () => {
  const { page, show, scroller } = openPage(2);
  show('e.md');
  scroller.scrollTop = 300;
  page.select('list');
  assert.equal(scroller.scrollTop, 0, 'first visit');
  scroller.scrollTop = 50;
  page.select('board');
  assert.equal(scroller.scrollTop, 300);
  page.select('list');
  assert.equal(scroller.scrollTop, 50);

  show('s.md');
  show('e.md');
  scroller.scrollTop = 10;
  page.select('list');
  assert.equal(scroller.scrollTop, 0, 'another file cleared the places');
});

test('a remembered scroll place wins over the heading', () => {
  const { page, show, showDeferred, flushNextPaint, scrolledTo, scroller } = openPage(2);
  show('e.md', 'board', 'intro');
  page.select('spec');
  assert.deepEqual(scrolledTo, ['intro'], 'first visit of Spec goes to the heading');
  scroller.scrollTop = 400;
  page.select('board');
  page.select('spec');
  assert.equal(scroller.scrollTop, 400);
  assert.deepEqual(scrolledTo, ['intro']);

  // The same when the body is built late, after the file was loaded again behind Board.
  page.select('board');
  showDeferred('e.md', 'board', 'intro');
  page.select('spec');
  assert.equal(scroller.scrollTop, 0, 'the loading note is at the top');
  flushNextPaint();
  assert.equal(scroller.scrollTop, 400);
  assert.deepEqual(scrolledTo, ['intro']);
});

test('the load of the board of a spec file becomes the load of that file', () => {
  const { page } = openPage();
  assert.deepEqual(page.redirect(BOARD_VIEW_PATH, 'e.md', undefined), { path: 'e.md', headingSlug: null, view: 'auto' });
  assert.deepEqual(page.redirect(BOARD_VIEW_PATH, 'e.md', 'list'), { path: 'e.md', headingSlug: null, view: 'list' });
  assert.deepEqual(page.redirect(BOARD_VIEW_PATH, ':all', undefined), { path: BOARD_VIEW_PATH, headingSlug: ':all', view: undefined });
});
