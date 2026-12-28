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

const previousDocument = globalThis.document;
globalThis.document = { createElement: () => ({ className: '', innerHTML: '', addEventListener() {}, querySelector: () => null }) } as unknown as Document;
after(() => void (globalThis.document = previousDocument));

/** A page controller on fakes: the tabs it draws, and the files of each item. */
function openPage(files = 0) {
  const session = createAppSession();
  const drawn: string[] = [];
  const classes = new Set<string>();
  const navHistory = createNavigationHistory();
  const page = createSpecPage(session, {
    rootEl: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c), toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) } } as unknown as HTMLElement,
    docEl: {} as HTMLElement,
    navHistory,
    board: {
      model: () => model,
      fileCount: () => files,
      renderItemPage: (_el: HTMLElement, key: string, tab: string) => void drawn.push(`${key} ${tab}`),
      pageOf: (scope: string) => (scope === 'e.md' ? { path: 'e.md', heading: null } : null),
      scope: () => 'e.md',
    } as unknown as SpecBoard,
    renderDocument: () => undefined,
    loadFile: async () => undefined,
    scrollToHeading: () => undefined,
    commitEditor: () => undefined,
    updateNavUi: () => undefined,
  });
  const host = { appendChild: () => undefined } as unknown as HTMLElement;
  const show = (path: string, view?: Parameters<typeof page.open>[2], heading: string | null = null, spot = false) => {
    page.open(path, heading, view, spot);
    session.activePath = path;
    page.clear();
    return page.render(host, path);
  };
  return { page, session, drawn, classes, show, host };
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
  const { page, drawn, show } = openPage(2);
  assert.equal(show('s.md'), true, 'it opens on Spec');
  page.select('files');
  assert.equal(show('s.md', 'files'), false);
  assert.equal(page.tab(), 'files');
  page.reveal();
  assert.equal(page.tab(), 'spec');
  assert.equal(drawn.at(-1), 's.md files');
});

test('the load of the board of a spec file becomes the load of that file', () => {
  const { page } = openPage();
  assert.deepEqual(page.redirect(BOARD_VIEW_PATH, 'e.md', undefined), { path: 'e.md', headingSlug: null, view: 'auto' });
  assert.deepEqual(page.redirect(BOARD_VIEW_PATH, 'e.md', 'list'), { path: 'e.md', headingSlug: null, view: 'list' });
  assert.deepEqual(page.redirect(BOARD_VIEW_PATH, ':all', undefined), { path: BOARD_VIEW_PATH, headingSlug: ':all', view: undefined });
});
