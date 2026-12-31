import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StorageAdapter, UserSettings } from '../src/adapter.ts';
import { detectSpecs } from '../src/specBoard.ts';
import { ALL_SPECS, BOARD_VIEW_PATH, buildSpecModel } from '../src/specView.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { boardAbout, createSpecBoard, findBoardVisuals, type SpecBoardDeps } from '../src/ui/specBoardView.ts';

const EPIC = 'epics/booking/booking.epic.md';
const STORY = 'epics/booking/s1/s1.us.md';
const FILES: Record<string, string> = {
  [EPIC]: '---\nid: EPIC-1\nstatus: todo\n---\n# Booking\n\nBook a room online.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n',
  [STORY]: '---\nid: US-1\nstatus: done\n---\n# Pay\n',
};
const items = detectSpecs(Object.entries(FILES).map(([path, text]) => ({ path, text })) as Parameters<typeof detectSpecs>[0]);
const textOf = (path: string) => FILES[path] ?? '';
const keyOf = (path: string) => items.find((item) => item.path === path)!.key;

/** The board of a workspace with Home open, and what it asked of the app. */
function openWorkspace(over: { deps?: Partial<SpecBoardDeps>; adapter?: Partial<StorageAdapter> } = {}) {
  const session = createAppSession();
  session.knownFiles = Object.keys(FILES);
  const did: string[] = [];
  let reads = 0;
  const board = createSpecBoard(session, {
    adapter: {
      capabilities: {},
      readMarkdownFiles: async (paths: string[]) => {
        reads++;
        return paths.map((path) => ({ path, text: textOf(path) }));
      },
      saveSettings: async (settings: UserSettings) => void did.push(`saved scope ${settings.specScope}`),
      ...over.adapter,
    } as unknown as StorageAdapter,
    docEl: {} as HTMLElement,
    rootEl: {} as HTMLElement,
    scroller: { scrollTop: 0 },
    fileBrowser: { changeOf: () => null, markSeen: () => undefined, setBoardScope: (scope) => void did.push(`marked ${scope}`) },
    linkController: {} as SpecBoardDeps['linkController'],
    clearPage: () => undefined,
    loadFile: async (path, heading) => void did.push(`open ${path} ${heading}`),
    updateHome: () => did.push('home'),
    selectTab: () => undefined,
    showSpecPage: (page) => did.push(`page ${page.path}`),
    flashStatus: () => undefined,
    scheduleStickyUpdate: () => undefined,
    updateNavUi: () => undefined,
    isFileListStale: () => false,
    refreshWorkspaceTree: async () => undefined,
    isPageHidden: () => false,
    ...over.deps,
  });
  return { session, board, did, reads: () => reads };
}

test('the board tells what the open item is about', () => {
  const model = buildSpecModel(items);
  const about = boardAbout(model, keyOf(EPIC), [], textOf);
  assert.match(about?.summary ?? '', /Book a room online/);
  assert.equal(boardAbout(model, keyOf(STORY), [], () => '# Pay\n'), null, 'a title alone says nothing');
  assert.equal(boardAbout(model, keyOf(EPIC), [model.items.get(keyOf(EPIC))!], textOf), null, 'it was deleted');
  assert.equal(boardAbout(model, ALL_SPECS, [], textOf), null);
  assert.equal(boardAbout(null, keyOf(EPIC), [], textOf), null);
});

test('only cards with a diagram or picture get visuals', () => {
  const visuals = findBoardVisuals(items, textOf);
  assert.deepEqual([...visuals.keys()], [keyOf(EPIC)]);
  assert.equal(findBoardVisuals(items, () => '').size, 0, 'without texts there is nothing to show');
});

test('Home gets the specs once they and the times of the files are read', async () => {
  const { board, did } = openWorkspace();
  assert.equal(board.isLoading(), true);
  assert.equal(board.homeMap(), null);
  await board.refresh();
  assert.equal(board.isLoading(), false);
  assert.equal(board.homeMap()?.specs, board.model());
  assert.equal(board.label(keyOf(EPIC)), 'Board: Booking');
  assert.ok(did.includes('home'));
});

test('the specs are read only when a page shows them and the file list is known', async () => {
  const stale = openWorkspace({ deps: { isFileListStale: () => true } });
  await stale.board.refresh();
  assert.equal(stale.reads(), 0);

  const other = openWorkspace();
  other.session.activePath = 'src/main.py';
  await other.board.refresh();
  assert.equal(other.reads(), 0);

  const old = openWorkspace({ adapter: { readMarkdownFiles: undefined } });
  assert.equal(old.board.source, null);
  assert.equal(old.board.isLoading(), false, 'nothing will come');
});

test('a hidden tab reads the changed specs when it is shown again', async () => {
  let hidden = true;
  const { board, reads } = openWorkspace({ deps: { isPageHidden: () => hidden } });
  await board.refresh();
  const before = reads();
  board.noteChanges(['notes.txt', STORY]);
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(reads(), before);
  hidden = false;
  board.catchUpAfterHidden();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(reads() > before);
});

test('the open board item is saved and marked, and does not open twice', () => {
  const { session, board, did } = openWorkspace();
  board.setScope('a.epic.md');
  assert.deepEqual(did, ['marked a.epic.md', 'saved scope a.epic.md']);
  assert.equal(board.scope(), 'a.epic.md');
  did.length = 0;
  session.activePath = BOARD_VIEW_PATH;
  board.open('a.epic.md');
  board.open(ALL_SPECS);
  assert.deepEqual(did, [`open ${BOARD_VIEW_PATH} ${ALL_SPECS}`]);
});

test('the board of an item with a file is the page of that file', async () => {
  const shown: unknown[] = [];
  const { session, board } = openWorkspace({ deps: { showSpecPage: (page) => void shown.push(page) } });
  await board.refresh();
  assert.deepEqual(board.pageOf(keyOf(EPIC)), { path: EPIC, heading: null });
  assert.equal(board.pageOf(ALL_SPECS), null);
  assert.equal(board.pageOf('gone.md'), null);
  board.setScope(keyOf(EPIC));
  session.activePath = BOARD_VIEW_PATH;
  await board.refresh();
  assert.deepEqual(shown.at(-1), { path: EPIC, heading: null });
});

test('the empty board tells about linked folders outside the workspace, and follows the links', async () => {
  let notice: { innerHTML: string; parentElement?: unknown } | null = null;
  const part = () => ({ innerHTML: '', textContent: '', value: '', focus() {} });
  const docEl = {
    innerHTML: '',
    ownerDocument: {
      activeElement: null,
      createElement: () => ({ innerHTML: '', setAttribute: () => undefined, addEventListener: () => undefined, contains: () => false, remove: () => void (notice = null) }),
    },
    querySelector: (selector: string) => (selector === '.sb-bp-outside' ? notice : part()),
    querySelectorAll: () => [],
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    prepend: (el: { innerHTML: string; parentElement?: unknown }) => {
      el.parentElement = docEl;
      notice = el;
    },
  };
  const asked: string[][] = [];
  const { session, board } = openWorkspace({
    deps: { docEl: docEl as unknown as HTMLElement },
    adapter: {
      readMarkdownFiles: async (paths: string[]) => {
        asked.push(paths);
        return [];
      },
    },
  });
  session.activePath = BOARD_VIEW_PATH;
  session.knownFiles = ['out/a.md'];
  session.knownLinks = new Map([['out', { real: '/shared/specs' }]]);
  await board.refresh();
  const html = () => notice?.innerHTML ?? '';
  assert.match(html(), /1 linked folder is not on the board/);
  assert.deepEqual(asked.flat(), [], 'the host is not asked for files outside');

  // The specs stay the same (none), only the links change.
  session.knownFiles = ['out/a.md', 'more/b.md'];
  session.knownLinks = new Map([...session.knownLinks, ['more', { real: '/shared/more' }]]);
  await board.refresh();
  assert.match(html(), /2 linked folders are not on the board/);

  session.settings.specFolders = { levels: { out: 'ignore', more: 'ignore' } };
  await board.refresh();
  assert.equal(notice, null);
  board.destroyPage();
});

test('pins come from personal workspace settings and ignore the team file', async () => {
  const team = `pinned:\n  - ${keyOf(EPIC)}\n`;
  const { session, board } = openWorkspace({ adapter: { readTextFile: async () => team } });
  session.knownPaths = new Set(['.spec-explorer.yaml']);
  session.settings = { ...session.settings, pinnedSpecs: ['personal.md'] };
  await board.refresh();
  assert.deepEqual([...board.model()!.pinned], ['personal.md']);
  board.noteChanges(['.spec-explorer.yaml']);
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.deepEqual([...board.model()!.pinned], ['personal.md']);
});

test('a board opened from a search result starts with the search, and Back has the first one again', async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const inputs: string[] = [];
  let html = '';
  const docEl = {
    scrollTop: 0,
    get innerHTML() { return html; },
    set innerHTML(next: string) {
      html = next;
      const query = /data-bp-input="query"[^>]*value="([^"]*)"/.exec(next);
      if (query) inputs.push(query[1]);
    },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    querySelector: () => null,
    querySelectorAll: () => [],
    contains: () => false,
  };
  const { session, board } = openWorkspace({ deps: { docEl: docEl as unknown as HTMLElement } });
  // A story without a file of its own epic keeps the parent without a file: its board is reused.
  session.knownFiles = [STORY];
  await board.refresh();
  const parent = [...board.model()!.nodes.keys()].find((key) => key !== ALL_SPECS && !board.pageOf(key))!;
  const show = (scope: string) => {
    board.setScope(scope);
    session.activePath = BOARD_VIEW_PATH;
    board.render();
  };
  show(ALL_SPECS);
  listeners.get('input')!({ target: { value: 'us-1', getAttribute: () => 'query' } });
  board.open(parent, 'pay');
  show(parent);
  assert.equal(inputs.at(-1), 'pay');
  show(ALL_SPECS);
  assert.equal(inputs.at(-1), 'us-1');
  board.destroyPage();
});
