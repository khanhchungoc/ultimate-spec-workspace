import { SPEC_FOLDERS_VIEW_PATH, type SpecFolderSetup, type SpecLevelsMode } from '../../../shared/src/specs.ts';
import type { StorageAdapter, UserSettings } from '../adapter.ts';
import { findSpecVisuals, visualsMarkdown, wireframesMarkdown, type SpecVisual } from '../markdown/specVisuals.ts';
import { mergeStatuses, statusRows, type SpecItem } from '../specBoard.ts';
import { headingSections } from '../specFile.ts';
import { isFolderGone, isInLazy, readFolderTree } from '../specFolders.ts';
import { isSpecInput } from '../specSidecars.ts';
import { collectSpecLinks, realSpecPath, resolveSpecLinks, type OutsideLink } from '../specLinks.ts';
import { createSpecSource, type SpecSource } from '../specSource.ts';
import { specSummary } from '../specSummary.ts';
import { ALL_SPECS, BOARD_VIEW_PATH, buildSpecModel, findDeletedSpecs, type SpecModel } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import { createBoardTickets } from './boardTickets.ts';
import { createBoardTimes } from './boardTimes.ts';
import { createBoardPage, type BoardPageController, type BoardPageData, type BoardPageState, type SpecTab } from './boardPage.ts';
import { collectTreeFilePaths } from './fileActivity.ts';
import { isMarkdownFile, type FileBrowserController } from './fileBrowser.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg } from './icons.ts';
import type { createLinkActionController } from './linkPreview.ts';
import { createOutsideNotice } from './outsideLinksNotice.ts';
import { openRemoteUrl } from './remoteCommentsFeature.ts';
import { showSpecColumns } from './specColumns.ts';
import { createSpecConfigFile, createSpecPins, createTeamSetupSync } from './specConfigFile.ts';
import { labelSpecRefs } from './specHeaderExtras.ts';
import { createSpecFoldersView } from './specFoldersView.ts';
import { specFiles, type SpecFiles } from './specTree.ts';
import { ticketStatusStore } from './ticketStatus.ts';
import type { StoryMapData } from './storyMap.ts';

export interface SpecBoardDeps {
  adapter: StorageAdapter;
  docEl: HTMLElement;
  rootEl: HTMLElement;
  /** What scrolls the page. */
  scroller: { scrollTop: number };
  /** These two are made after the board, so read them only when needed. */
  readonly fileBrowser: Pick<FileBrowserController, 'changeOf' | 'markSeen' | 'setSpecState' | 'setBoardScope'>;
  readonly linkController: Pick<
    ReturnType<typeof createLinkActionController>,
    'preview' | 'previewVisuals' | 'previewSection'
  >;
  /** Takes down what another page left in the document. */
  clearPage(): void;
  loadFile(path: string, headingSlug?: string | null, options?: { view?: SpecTab }): Promise<void>;
  /** The user picked a tab on the page of a spec. */
  selectTab(tab: SpecTab): void;
  /** The open board is that of a spec file, so its page takes the place of the board. */
  showSpecPage(page: SpecPageTarget): void;
  /** Draws Home again when it is open: it shows the specs too. */
  updateHome(): void;
  /** Notifies the document view when the spec model updates. */
  onModelChange?(): void;
  flashStatus(text: string): void;
  scheduleStickyUpdate(): void;
  updateNavUi(): void;
  /** The file list was not read yet, or files changed after that. */
  isFileListStale(): boolean;
  refreshWorkspaceTree(): Promise<unknown>;
  isPageHidden(): boolean;
}

/** The file of an item, and its heading if the item is inside the file. */
export interface SpecPageTarget {
  path: string;
  heading: string | null;
}

export interface SpecBoard {
  /** Shows the header and tabs of a spec file in `container`, with its Board, List or Files. */
  renderItemPage(container: HTMLElement, key: string, tab: SpecTab, tabs: boolean): void;
  /** The files for the Files tab of an item. */
  fileCount(key: string): number;
  /** Null if the item of this scope has no file of its own. */
  pageOf(scope: string): SpecPageTarget | null;
  /** Where the last visit of this Board or List was scrolled to. */
  savedScroll(): number;
  /** Spec names over the paths in the read-only header of a preview. */
  decorateSheet(body: HTMLElement, path: string): void;
  /** Shared by the file drawer and the board page. Null when the host cannot read many files at once. */
  readonly source: SpecSource | null;
  /** The files that `source` reads. */
  paths(): Promise<string[]>;
  model(): SpecModel | null;
  /** No specs yet, and no error either. */
  isLoading(): boolean;
  /** The specs for the story map on Home. Null until the times of the files are known. */
  homeMap(): StoryMapData | null;

  /** Key of the item on the board. */
  scope(): string;
  /** Marks the item in the file drawer, and in the VS Code sidebar through the saved setting. */
  setScope(scope: string): void;
  /** True when the given virtual path is owned by the Specs view (Board or Spec Folders). */
  handles(path: string): boolean;
  label(scope: string): string;
  open(scope: string, search?: string): void;
  /** Opens the Spec Folders configuration page in the main tab. */
  openFolders(dir: string, mode: SpecLevelsMode): void;
  /** Offers a dragged file or folder to an open Spec folders page. */
  offerExample(path: string): void;
  openInNewTab: ((scope: string) => void) | undefined;
  render(): void;
  destroyPage(): void;

  /** Reads the specs again if the open page shows them. */
  refresh(): Promise<void>;
  /** Loads the spec model once even when the open file is not a spec or tree fetch has not finished yet. */
  ensureLoaded(): Promise<void>;
  /** The same, for a page that was just opened: also reads the file list when it is old. */
  showCurrent(): void;
  /** New and deleted files also change the file list, which refreshes the specs by itself. */
  noteChanges(paths: readonly string[]): void;
  catchUpAfterHidden(): void;
  /** Draws the board again if the change mark of one of its files changed. */
  updateChangeMarks(): void;
  /** Narrows the sidebar and the board to this folder ('' for all specs). */
  pickFolder(dir: string): void;
  saveSetting(patch: Partial<UserSettings>): void;
}

/** The description of the item of a page. Null for a group, a folder, a table row, or an item without text. */
export function boardAbout(
  model: SpecModel | null,
  scope: string,
  deleted: readonly SpecItem[],
  textOf: (path: string) => string
): { summary: string } | null {
  const item = model?.items.get(scope);
  if (!item?.path || item.row || deleted.includes(item)) return null;
  const text = textOf(item.path);
  const own = item.heading === null ? text : headingSections(text).get(item.heading) ?? '';
  // A heading alone says nothing more than the title.
  if (!own.replace(/^\s*#.*/, '').trim()) return null;
  const inside = new Set<string>();
  for (const other of model!.items.values()) {
    if (other.path === item.path && other !== item && other.heading !== null && !other.row) inside.add(other.heading);
  }
  return { summary: specSummary(own, inside) };
}

/** What the card of each item can show. It needs the texts of the files. */
export function findBoardVisuals(items: readonly SpecItem[], textOf: (path: string) => string): Map<string, SpecVisual[]> {
  const visuals = new Map<string, SpecVisual[]>();
  /** Items inside one file share its sections. */
  const sections = new Map<string, Map<string, string>>();
  /** The wireframes of linked Markdown files. Another spec shows its own on its own card. */
  const wireframes = new Map<string, string>(items.map(({ path }) => [path ?? '', '']));
  const linkedWireframes = (path: string): string => {
    let found = wireframes.get(path);
    if (found === undefined) wireframes.set(path, (found = wireframesMarkdown(textOf(path), path)));
    return found;
  };
  for (const { key, path, heading, row } of items) {
    // A table row has no section of its own.
    if (!path || row) continue;
    let text = textOf(path);
    if (heading !== null) {
      let found = sections.get(path);
      if (!found) sections.set(path, (found = headingSections(text)));
      text = found.get(heading) ?? '';
    }
    const found = findSpecVisuals(text, path, linkedWireframes);
    if (found.length > 0) visuals.set(key, found);
  }
  return visuals;
}

/** The Markdown files of the workspace, plus those of a picked folder that is not read yet. One path for each file. */
async function specPathsFor(session: AppSession, adapter: StorageAdapter, setup: SpecFolderSetup) {
  const paths = session.knownFiles.filter(isSpecInput);
  let links = session.knownLinks;
  const root = setup.roots?.[0];
  if (root && adapter.listDir && isInLazy(root, new Set(session.knownLazyDirs))) {
    const inside = await readFolderTree((dir) => adapter.listDir!(dir), root);
    for (const path of collectTreeFilePaths(inside)) if (isSpecInput(path)) paths.push(path);
    links = collectSpecLinks(inside, new Map(links));
  }
  return resolveSpecLinks([...new Set(paths)].sort(), links, setup);
}

/** Tells about the links that lead out of the workspace. */
function createBoardNotice(adapter: StorageAdapter, flashStatus: (text: string) => void, openFolders: () => void) {
  return createOutsideNotice({
    copyPath: (path) => {
      void adapter.copyToClipboard(path);
      flashStatus('Copied path');
    },
    openFolders,
    allow: adapter.allowSpecLinks && (async (links) => {
      await adapter.allowSpecLinks!(links);
      flashStatus('Allowed');
    }),
  });
}

/** The Specs part of the app: reads the specs of the workspace, and shows them on the Board. */
export function createSpecBoard(session: AppSession, deps: SpecBoardDeps): SpecBoard {
  const {
    adapter, docEl, rootEl, scroller, clearPage, loadFile, updateHome, flashStatus,
    scheduleStickyUpdate, updateNavUi, isFileListStale, refreshWorkspaceTree, isPageHidden,
  } = deps;

  /** Shared by the file drawer and the board page. */
  const specSource = adapter.readMarkdownFiles ? createSpecSource((paths) => adapter.readMarkdownFiles!(paths), { saved: adapter.savedSpecs }) : null;
  let activeBoardPage: BoardPageController | null = null;
  /** Where `activeBoardPage` is, and what it shows if that is the page of a spec file. */
  let pageContainer: HTMLElement | null = null;
  let itemPage: { key: string; tab: SpecTab; tabs: boolean } | null = null;
  /** Where each tab of the board of an item without a file was scrolled to. */
  const places = new Map<SpecTab, number>();
  let filesScope = ''; // The item without a file whose Files tab is open. Unlike Board and List, it is not saved.
  let boardScope = ALL_SPECS;
  /** Search, cards shown and scroll position, for Back. */
  let savedBoard: { scope: string; state: BoardPageState } | null = null;
  /** A board that a search result opens, with the search that it starts with. */
  let opening: { scope: string; query: string } | null = null;
  /** The boards that a search result led away from, for Back. */
  const returnStates = new Map<string, BoardPageState>();
  /** The scope of `activeBoardPage`: `boardScope` changes before the page does. */
  let pageScope = '';
  let boardModel: SpecModel | null = null;
  /** What `boardModel` was made of. */
  let boardItems: SpecItem[] | null = null;
  let boardStatuses = '';
  let boardFailed = false;
  /** The same change marks as in the file list, by path. A new map only if a mark changed. */
  let boardChanges: ReadonlyMap<string, FileChangeState> = new Map();
  let boardVisuals: ReadonlyMap<string, readonly SpecVisual[]> = new Map();
  /** The items that `boardVisuals` was made of. */
  let boardVisualsOf: readonly SpecItem[] | null = null;
  const boardTickets = createBoardTickets((path) => textOf(path));
  const ticketStatuses = adapter.capabilities.remoteComments ? ticketStatusStore(adapter.remoteComments) : null;
  ticketStatuses?.subscribe(() => {
    if (!activeBoardPage) return;
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    else redrawItemPage();
  });
  /** Specs changed while this tab was hidden. */
  let specsStale = false;
  /** The files in the folders of stories, and what they were made of. */
  let boardFiles: SpecFiles = new Map();
  let boardFilesOf: readonly unknown[] = [];
  const boardTimes = createBoardTimes(session, { adapter, updateHome, renderBoard: () => renderBoardView() });
  /** Specs that were just deleted. They stay on the board for a moment, crossed out. */
  let boardDeleted: SpecItem[] = [];
  let deletedTimer: ReturnType<typeof setTimeout> | null = null;
  let boardSeq = 0;
  /** The search that is on the board. Each newer one is shown, not only the last: files can change all the time. */
  let shownBoardSeq = 0;
  let boardTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshInFlight: Promise<void> | null = null;
  let ensureInFlight: Promise<void> | null = null;

  const textOf = (path: string): string => specSource?.textOf(path) ?? '';

  const configFile = createSpecConfigFile(adapter);
  const pins = createSpecPins(session, { changed: () => redrawPins(), save: (pinnedSpecs) => saveSpecSetting({ pinnedSpecs }) });
  const syncTeamSetup = createTeamSetupSync(session, adapter, (specFolders) => {
    saveSpecSetting({ specFolders });
    deps.fileBrowser.setSpecState?.(session.settings);
  });

  /** Links that lead out of the workspace: their files are not read, the board tells about them. */
  let boardOutside: OutsideLink[] = [];
  const outsideNotice = createBoardNotice(adapter, flashStatus, () => openFoldersView('', 'change'));
  const showOutsideNotice = (focused: Element | null | undefined = docEl.ownerDocument?.activeElement, host = docEl) =>
    outsideNotice.render(host, boardOutside, session.multiRoot, focused);

  const handlesPath = (path: string): boolean => path === BOARD_VIEW_PATH || path === SPEC_FOLDERS_VIEW_PATH;

  const boardLabel = (scope: string): string => {
    if (scope === SPEC_FOLDERS_VIEW_PATH) return 'Spec folders';
    const node = boardModel?.nodes.get(scope);
    return node ? `Board: ${node.title}` : 'Board';
  };

  function saveSpecSetting(patch: Partial<UserSettings>) {
    session.settings = { ...session.settings, ...patch };
    void adapter.saveSettings(session.settings);
  }

  /** Marks the item in the file drawer, and in the VS Code sidebar through the saved setting. */
  function setBoardScope(scope: string) {
    boardScope = scope;
    deps.fileBrowser.setBoardScope?.(scope);
    if (session.settings.specScope !== scope) saveSpecSetting({ specScope: scope });
  }

  function pageOf(scope: string): SpecPageTarget | null {
    const item = boardModel?.items.get(scope);
    return item?.path && !item.row && !boardDeleted.includes(item) ? { path: item.path, heading: item.heading } : null;
  }

  function openBoardView(scope: string, search?: string) {
    if (session.activePath === BOARD_VIEW_PATH && boardScope === scope) return;
    opening = search === undefined ? null : { scope, query: search };
    if (opening && activeBoardPage) returnStates.set(boardScope, activeBoardPage.getState());
    filesScope = '';
    places.clear();
    void loadFile(BOARD_VIEW_PATH, scope);
  }

  function openFoldersView(dir: string, mode: SpecLevelsMode) {
    foldersView.request(dir, mode);
    if (session.activePath === SPEC_FOLDERS_VIEW_PATH) {
      foldersView.render();
      return;
    }
    void loadFile(SPEC_FOLDERS_VIEW_PATH, null);
  }

  /** The VS Code sidebar cannot drop on this page, so it tells what was dragged out of it. */
  function offerExample(path: string) {
    if (session.activePath === SPEC_FOLDERS_VIEW_PATH) foldersView.offer(path);
  }

  const openBoardInNewTab = adapter.openInNewTab
    ? (scope: string, view?: SpecTab) => {
        const page = pageOf(scope);
        if (page) void adapter.openInNewTab!(page.path, page.heading, undefined, view ?? 'auto');
        else void adapter.openInNewTab!(BOARD_VIEW_PATH, scope);
      }
    : undefined;

  function destroyBoardPage() {
    foldersView.destroy();
    if (!activeBoardPage) return;
    places.clear();
    // A page that shows the file has no search or scroll of its own to keep.
    if (itemPage?.tab !== 'spec') savedBoard = { scope: boardScope, state: activeBoardPage.getState() };
    activeBoardPage.destroy();
    activeBoardPage = null;
    pageContainer = null;
    itemPage = null;
    saveSpecSetting({ specScope: '' });
  }

  function readBoardChanges(): typeof boardChanges {
    const next = new Map<string, FileChangeState>();
    const read = (path: string | null) => {
      const change = path ? deps.fileBrowser.changeOf(path) : null;
      if (change) next.set(path!, change);
    };
    for (const { path } of boardItems ?? []) read(path);
    for (const visuals of boardVisuals.values()) for (const { path } of visuals) read(path);
    for (const { path } of boardDeleted) if (path) next.set(path, { kind: 'deleted', updating: false });
    if (JSON.stringify([...next]) !== JSON.stringify([...boardChanges])) boardChanges = next;
    return boardChanges;
  }

  function readBoardFiles(): SpecFiles {
    if (boardFilesOf[0] !== boardItems || boardFilesOf[1] !== session.knownFiles) {
      boardFilesOf = [boardItems, session.knownFiles];
      const next = specFiles(boardItems ?? [], session.knownFiles);
      if (JSON.stringify([...next]) !== JSON.stringify([...boardFiles])) boardFiles = next;
    }
    return boardFiles;
  }

  /** Column widths of the list, next to those of the tables. */
  const BOARD_WIDTHS = BOARD_VIEW_PATH;

  function saveBoardWidths(widths: number[] | undefined) {
    const { [BOARD_WIDTHS]: _old, ...others } = session.settings.tableColWidths ?? {};
    saveSpecSetting({ tableColWidths: widths ? { ...others, [BOARD_WIDTHS]: widths } : others });
  }

  /** In the same tab, so that Back returns to the board. */
  const openFromBoard = (path: string, heading: string | null) =>
    // The open file is not read again: that would drop unsaved edits.
    void loadFile(path, heading, path === session.activePath ? { view: 'spec' } : undefined);

  function previewFile(path: string) {
    deps.linkController.preview(path, undefined, () => docEl.querySelector(`[data-bp-file="${CSS.escape(path)}"]`));
    deps.fileBrowser.markSeen(path);
  }

  function openVisuals(key: string) {
    const visuals = boardVisuals.get(key);
    const item = boardModel?.items.get(key);
    if (!visuals || !item?.path) return;
    deps.linkController.previewVisuals(
      item.path,
      visualsMarkdown(visuals),
      { title: `Visuals in ${item.title}`, level: item.level, parts: visuals },
      () => docEl.querySelector(`[data-bp-visuals="${CSS.escape(key)}"]`),
      openFromBoard
    );
    for (const visual of visuals) if (visual.path) deps.fileBrowser.markSeen(visual.path);
  }

  function mountPage(container: HTMLElement, view: SpecTab) {
    const data: BoardPageData = { model: boardModel, failed: boardFailed, scope: boardScope, sort: session.settings.specSort ?? 'priority', times: adapter.getFileMtimes ? boardTimes.all() : undefined, view, changes: readBoardChanges(), pinning: pins.canEdit(), folder: session.settings.specFolders?.roots?.[0], visuals: boardVisuals, files: readBoardFiles(), tickets: boardTickets(boardVisuals, boardItems, boardModel?.unmarked, session.knownFiles, session.settings.remoteComments), ticketStatus: ticketStatuses?.lookup(), about: boardAbout(boardModel, boardScope, boardDeleted, textOf), widths: session.settings.tableColWidths?.[BOARD_WIDTHS], page: itemPage ? { tabs: itemPage.tabs } : undefined };
    if (activeBoardPage && pageContainer !== container) destroyBoardPage();
    const given = opening?.scope === boardScope ? { query: opening.query, scrollTop: 0 } : returnStates.get(boardScope);
    // The open page is of another board and has another search, so it is not reused.
    if (activeBoardPage && given && pageScope !== boardScope) {
      activeBoardPage.destroy();
      activeBoardPage = null;
    }
    pageScope = boardScope;
    if (activeBoardPage) {
      activeBoardPage.update(data);
    } else {
      pageContainer = container;
      if (given) {
        savedBoard = { scope: boardScope, state: { shown: {}, expanded: [], ...given } };
        opening = null;
        returnStates.delete(boardScope);
      }
      activeBoardPage = createBoardPage(
        container,
        data,
        {
          previewFile,
          openVisuals,
          openTicket: (url) => openRemoteUrl(adapter, url),
          peekSpec: (path, heading, findOpener) => {
            deps.linkController.previewSection(path, heading, findOpener, openFromBoard);
            deps.fileBrowser.markSeen(path);
          },
          openScope: openBoardView,
          showAllFolders: () => pickSpecFolder(''),
          togglePin: (key) => void pins.toggle(key),
          openFileInNewTab: adapter.openInNewTab ? (path, heading) => void adapter.openInNewTab!(path, heading) : undefined,
          openScopeInNewTab: openBoardInNewTab,
          copyPath: (path) => {
            void adapter.copyToClipboard(path, path);
            flashStatus('Copied path');
          },
          onSortChange: (specSort) => {
            saveSpecSetting({ specSort });
            void boardTimes.refresh();
          },
          onViewChange: (view) => {
            if (itemPage) return deps.selectTab(view);
            if (view === 'spec') return;
            places.set(filesScope === boardScope ? 'files' : session.settings.specView ?? 'board', scroller.scrollTop);
            filesScope = view === 'files' ? boardScope : ''; if (view !== 'files') saveSpecSetting({ specView: view });
            renderBoardView();
            scroller.scrollTop = places.get(view) ?? 0;
          },
          openTabInNewTab: adapter.openInNewTab
            ? (view) => {
                const page = pageOf(boardScope);
                if (itemPage && page) void adapter.openInNewTab!(page.path, page.heading, undefined, view);
                else openBoardInNewTab?.(boardScope);
              }
            : undefined,
          openColumns: () => void openColumns(),
          onWidthsChange: saveBoardWidths,
        },
        savedBoard?.scope === boardScope ? savedBoard.state : itemPage ? {} : { scrollTop: 0 },
        scroller
      );
    }
    // The page of a spec has the same notice above its header as the board. A story has no board, so it has none.
    const above = itemPage?.tabs ? container.parentElement : null;
    if (above) showOutsideNotice(container.ownerDocument.activeElement, above);
  }

  function renderBoardView() {
    const page = pageOf(boardScope);
    if (page) return deps.showSpecPage(page);
    const focused = docEl.ownerDocument?.activeElement;
    clearPage();
    mountPage(docEl, filesScope === boardScope ? 'files' : session.settings.specView ?? 'board');
    showOutsideNotice(focused, docEl);
    scheduleStickyUpdate();
  }

  function renderItemPage(container: HTMLElement, key: string, tab: SpecTab, tabs: boolean) {
    // Another item starts with its own search and open rows.
    if (activeBoardPage && (pageContainer !== container || itemPage?.key !== key)) destroyBoardPage();
    itemPage = { key, tab, tabs };
    if (boardScope !== key) setBoardScope(key);
    mountPage(container, tab);
    if (boardItems) void readBoardTexts(boardItems, shownBoardSeq);
  }

  /** Fills the open page of a spec with fresh data. */
  function redrawItemPage() {
    if (itemPage && pageContainer && boardModel?.items.has(itemPage.key)) mountPage(pageContainer, itemPage.tab);
  }

  const foldersView = createSpecFoldersView(session, {
    adapter, docEl, clearPage, loadFile, flashStatus, scheduleStickyUpdate,
    source: specSource, configFile,
    items: () => boardItems,
    failed: () => boardFailed,
    paths: async (setup) => (await specPathsFor(session, adapter, setup)).paths,
    saveSetting: saveSpecSetting,
    showInFileList: () => deps.fileBrowser.setSpecState?.(session.settings),
    refresh: () => refreshSpecs(),
    openBoard: openBoardView,
  });

  function renderActiveSpecView() {
    // Any redraw of the tab comes here. The choices on an open page must survive it.
    if (session.activePath === SPEC_FOLDERS_VIEW_PATH) foldersView.sync();
    else renderBoardView();
  }

  /** Home, the Board, Spec Folders and the path of an open spec need the specs. */
  const showsSpecs = () =>
    handlesPath(session.activePath) || !session.activePath || isMarkdownFile(session.activePath);

  function showCurrentSpecs() {
    if (!specSource) return;
    // A new file list calls `refreshSpecs`.
    if (isFileListStale()) void refreshWorkspaceTree().catch(() => specsFailed());
    else void refreshSpecs();
  }

  function specsFailed() {
    if (boardModel) return;
    boardFailed = true;
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    else if (session.activePath === SPEC_FOLDERS_VIEW_PATH && !docEl.querySelector('.sb-sfp-form')) foldersView.render();
    updateHome();
  }

  function setBoardModel(items: readonly SpecItem[]) {
    boardModel = buildSpecModel(items, session.settings.specStatuses, pins.current());
    updateHome();
    deps.onModelChange?.();
  }

  function redrawPins() { // Changed pins show at once, on the board and on Home.
    if (!boardModel) return;
    setBoardModel([...(boardItems ?? []), ...boardDeleted]);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    else redrawItemPage();
  }

  function setBoardVisuals(items: readonly SpecItem[]) {
    boardVisuals = findBoardVisuals(items, textOf);
    boardVisualsOf = items;
  }

  async function readBoardTexts(items: readonly SpecItem[], seq: number) {
    if ((session.activePath !== BOARD_VIEW_PATH && !itemPage) || boardVisualsOf === items) return;
    // Without the texts, the board works as before, only without visuals and summary.
    await specSource!.readTexts().catch(() => undefined);
    if (seq < shownBoardSeq || !specSource!.hasTexts()) return;
    setBoardVisuals(items);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    else redrawItemPage();
  }

  function refreshSpecs(force = false): Promise<void> {
    // Before the first file list, an empty result would look like "the item on the board is gone".
    if (!specSource || isFileListStale() || (!force && !showsSpecs())) return Promise.resolve();
    const run = (async () => {
      await syncTeamSetup();
      void boardTimes.refresh();
      const seq = ++boardSeq;
      let items: SpecItem[];
      try {
        const root = session.settings.specFolders?.roots?.[0];
        if (root && session.knownPaths.size > 0 && isFolderGone(root, session.knownPaths, new Set(session.knownLazyDirs))) {
          saveSpecSetting({ specFolders: { ...session.settings.specFolders, roots: [] } });
          deps.fileBrowser.setSpecState?.(session.settings);
        }
        items = await specSource.load(await boardPaths(), session.settings.specFolders);
        pins.refresh();
      } catch {
        if (seq === boardSeq) specsFailed();
        return;
      }
      if (seq < shownBoardSeq) return;
      shownBoardSeq = seq;
      const statuses = JSON.stringify(session.settings.specStatuses ?? null);
      // The links can change while the specs stay the same.
      if (session.activePath === BOARD_VIEW_PATH && activeBoardPage) showOutsideNotice();
      if (items === boardItems && statuses === boardStatuses && boardModel?.pinned === pins.current()) {
        // A file that is no spec can still be in the folder of a story.
        if (session.activePath === BOARD_VIEW_PATH && boardFilesOf[1] !== session.knownFiles) renderBoardView();
        else if (session.activePath === SPEC_FOLDERS_VIEW_PATH) foldersView.sync();
        else redrawItemPage();
        void readBoardTexts(items, seq);
        return;
      }
      const known = new Set(session.knownFiles);
      for (const item of items) if (item.path) known.add(item.path);
      const gone = findDeletedSpecs([...(boardItems ?? []), ...boardDeleted], items, known);
      if (gone.some((item) => !boardDeleted.includes(item))) scheduleDeletedOut();
      boardDeleted = gone;
      // Saved specs come without texts: the board shows first, and gets the visuals and summary after that.
      if (items !== boardItems && specSource.hasTexts()) setBoardVisuals(items);
      boardItems = items;
      boardStatuses = statuses;
      setBoardModel([...items, ...boardDeleted]);
      boardFailed = false;
      // The item on the board is outside the picked folder, or gone.
      if (!itemPage && boardScope !== ALL_SPECS && !boardModel?.nodes.has(boardScope)) setBoardScope(ALL_SPECS);
      if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
      else if (session.activePath === SPEC_FOLDERS_VIEW_PATH) foldersView.sync();
      else redrawItemPage();
      scheduleStickyUpdate();
      updateNavUi();
      void readBoardTexts(items, seq);
    })();
    refreshInFlight = run;
    void run.finally(() => {
      if (refreshInFlight === run) refreshInFlight = null;
    });
    return run;
  }

  function ensureLoaded(): Promise<void> {
    if (!specSource || boardModel) return Promise.resolve();
    if (ensureInFlight) return ensureInFlight;
    const run = (async () => {
      if (isFileListStale()) {
        try {
          await refreshWorkspaceTree();
        } catch {
          specsFailed();
          return;
        }
      }
      if (refreshInFlight) await refreshInFlight;
      else if (!boardModel && !isFileListStale()) await refreshSpecs(true);
    })();
    ensureInFlight = run;
    void run.finally(() => {
      if (ensureInFlight === run) ensureInFlight = null;
    });
    return run;
  }

  /** The files of the saved setup. */
  async function boardPaths(): Promise<string[]> {
    const found = await specPathsFor(session, adapter, session.settings.specFolders ?? {});
    boardOutside = found.outside;
    return [...found.paths];
  }

  /** Asks which column each status belongs to. The choice counts for the whole workspace, so a picked folder does not narrow the list. */
  async function openColumns() {
    if (!specSource) return;
    let items: SpecItem[];
    try {
      items = await specSource.load(await boardPaths(), { ...session.settings.specFolders, roots: [] });
    } catch {
      flashStatus('Could not read the specs');
      return;
    }
    const answer = await showSpecColumns(rootEl, statusRows(items, session.settings.specStatuses));
    if (!answer) return;
    saveSpecSetting({ specStatuses: mergeStatuses(session.settings.specStatuses, answer.columns, answer.reset) });
    deps.fileBrowser.setSpecState?.(session.settings);
    await refreshSpecs();
    // The board was drawn again, so the new button takes the focus.
    docEl.querySelector<HTMLElement>('[data-bp-options]')?.focus();
  }

  /** Narrows the sidebar and the board to this folder ('' for all specs). */
  function pickSpecFolder(dir: string) {
    saveSpecSetting({
      specFolders: { ...session.settings.specFolders, roots: dir ? [dir] : [] },
      ...(dir ? { specsOpen: true } : {}),
    });
    deps.fileBrowser.setSpecState?.(session.settings);
    void refreshSpecs();
  }

  /** Fades the deleted cards out, then draws the board without them. */
  function scheduleDeletedOut() {
    const DELETED_MS = 5000;
    const FADE_MS = 400;
    if (deletedTimer) clearTimeout(deletedTimer);
    const fade = (on: boolean) => docEl.querySelector('.sb-bp')?.classList.toggle('is-clearing', on);
    fade(false);
    deletedTimer = setTimeout(() => {
      fade(true);
      deletedTimer = setTimeout(() => {
        deletedTimer = null;
        boardDeleted = [];
        setBoardModel(boardItems ?? []);
        if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
        else redrawItemPage();
        fade(false);
        updateNavUi();
      }, FADE_MS);
    }, DELETED_MS);
  }

  /** New and deleted files also change the file list, which refreshes the specs by itself. */
  function noteSpecChanges(paths: readonly string[]) {
    const changed = paths.filter(isSpecInput);
    if (!specSource || changed.length === 0) return;
    // The board reads the real path of a file, also when the change came through a link.
    specSource.drop([...changed, ...changed.flatMap((path) => realSpecPath(path, session.knownLinks) ?? [])]);
    if (boardTimer) clearTimeout(boardTimer);
    boardTimer = setTimeout(() => {
      boardTimer = null;
      // Many hidden tabs must not all read the files again after one change.
      if (isPageHidden()) specsStale = true;
      else void refreshSpecs();
    }, 300);
  }

  return {
    renderItemPage, fileCount: (key) => readBoardFiles().get(key)?.files.length ?? 0,
    pageOf,
    savedScroll: () => (savedBoard?.scope === boardScope ? savedBoard.state.scrollTop ?? 0 : 0),
    decorateSheet(body, path) {
      const header = body.querySelector<HTMLElement>('.sb-spec-hdr');
      if (header && boardModel) labelSpecRefs(header, boardModel, path, session.knownFiles);
    },
    source: specSource,
    paths: boardPaths,
    model: () => boardModel,
    isLoading: () => Boolean(specSource && !boardModel && !boardFailed),
    homeMap: () => (boardModel && boardTimes.isReady() ? { specs: boardModel, changes: readBoardChanges(), times: boardTimes.all(), togglePin: pins.canEdit() ? (key: string) => void pins.toggle(key) : undefined } : null),
    scope: () => boardScope,
    setScope: setBoardScope,
    handles: handlesPath,
    label: boardLabel,
    open: openBoardView,
    openFolders: openFoldersView,
    offerExample,
    openInNewTab: openBoardInNewTab,
    render: renderActiveSpecView,
    destroyPage: destroyBoardPage,
    refresh: () => refreshSpecs(),
    ensureLoaded,
    showCurrent: showCurrentSpecs,
    noteChanges: noteSpecChanges,
    catchUpAfterHidden() {
      if (!specsStale) return;
      specsStale = false;
      void refreshSpecs();
    },
    updateChangeMarks() {
      if (activeBoardPage && session.activePath === BOARD_VIEW_PATH && boardChanges !== readBoardChanges()) renderBoardView();
      else redrawItemPage();
    },
    pickFolder: pickSpecFolder,
    saveSetting: saveSpecSetting,
  };
}
