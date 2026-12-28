import { parseSpecConfigYaml, serializeSpecConfigYaml } from '../../../shared/src/specConfigYaml.ts';
import { MARKDOWN_RE, SPEC_CONFIG_FILE, SPEC_FOLDERS_VIEW_PATH, type SpecLevelsMode } from '../../../shared/src/specs.ts';
import type { StorageAdapter, UserSettings } from '../adapter.ts';
import { findSpecVisuals, visualsMarkdown, wireframesMarkdown, type SpecVisual } from '../markdown/specVisuals.ts';
import { mergeStatuses, statusRows, underRoots, type SpecItem } from '../specBoard.ts';
import { levelRows, mergeLevels, type LevelChoices } from '../specClues.ts';
import { headingSections } from '../specFile.ts';
import { isFolderGone, isInLazy, readFolderTree } from '../specFolders.ts';
import { isSpecInput } from '../specSidecars.ts';
import { createSpecSource, type SpecSource } from '../specSource.ts';
import { specSummary, type SpecFact } from '../specSummary.ts';
import { ALL_SPECS, BOARD_VIEW_PATH, buildSpecModel, findDeletedSpecs, type SpecModel } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import { createBoardPage, type BoardPageController, type BoardPageState } from './boardPage.ts';
import { collectTreeFilePaths } from './fileActivity.ts';
import { isMarkdownFile, type FileBrowserController } from './fileBrowser.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg } from './icons.ts';
import type { createLinkActionController } from './linkPreview.ts';
import { showSpecColumns } from './specColumns.ts';
import { extractCompactFactsFromMarkdown, watchSpecHeaderClamp } from './specFileHeader.ts';
import { decorateSpecHeader, labelSpecRefs, specRefLabel } from './specHeaderExtras.ts';
import { createSpecFoldersPage, type SpecFoldersPageController } from './specFoldersPage.ts';
import { specFiles, type SpecFiles } from './specTree.ts';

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
  loadFile(path: string, headingSlug?: string | null): Promise<void>;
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

export interface SpecBoard {
  /** Fills the header of a spec tab with spec names, visuals and files. */
  decorateHeader(header: HTMLElement, path: string): void;
  /** The same names and the description clamp for the read-only header in a preview. */
  decorateSheet(body: HTMLElement, path: string): void;
  /** Shared by the file drawer and the board page. Null when the host cannot read many files at once. */
  readonly source: SpecSource | null;
  model(): SpecModel | null;
  /** No specs yet, and no error either. */
  isLoading(): boolean;
  /** The specs for the story map on Home. Null until the times of the files are known. */
  homeMap(): { specs: SpecModel; changes: ReadonlyMap<string, FileChangeState>; times: ReadonlyMap<string, number> } | null;

  /** Key of the item on the board. */
  scope(): string;
  /** Marks the item in the file drawer, and in the VS Code sidebar through the saved setting. */
  setScope(scope: string): void;
  /** True when the given virtual path is owned by the Specs view (Board or Spec Folders). */
  handles(path: string): boolean;
  label(scope: string): string;
  open(scope: string): void;
  /** Opens the Spec Folders configuration page in the main tab. */
  openFolders(dir: string, mode: SpecLevelsMode): void;
  /** Offers a dragged file or folder to an open Spec folders page. */
  offerExample(path: string): void;
  openInNewTab: ((scope: string) => void) | undefined;
  render(): void;
  destroyPage(): void;

  /** Reads the specs again if the open page shows them. */
  refresh(): Promise<void>;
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

/** The summary and metadata of the item on the board. Null for a group, a folder, a table row, or an item without text. */
export function boardAbout(
  model: SpecModel | null,
  scope: string,
  deleted: readonly SpecItem[],
  textOf: (path: string) => string,
  files: readonly string[] = []
): { summary: string; facts: SpecFact[] } | null {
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
  // The fields of a file are about the whole file, not about an item inside it.
  const label = (key: string, value: string) => specRefLabel(model!, item.path!, files, key, value);
  return { summary: specSummary(own, inside), facts: item.heading === null ? extractCompactFactsFromMarkdown(own, label) : [] };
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

/** The Specs part of the app: reads the specs of the workspace, and shows them on the Board. */
export function createSpecBoard(session: AppSession, deps: SpecBoardDeps): SpecBoard {
  const {
    adapter,
    docEl,
    rootEl,
    scroller,
    clearPage,
    loadFile,
    updateHome,
    flashStatus,
    scheduleStickyUpdate,
    updateNavUi,
    isFileListStale,
    refreshWorkspaceTree,
    isPageHidden,
  } = deps;

  /** Shared by the file drawer and the board page. */
  const specSource = adapter.readMarkdownFiles ? createSpecSource((paths) => adapter.readMarkdownFiles!(paths), { saved: adapter.savedSpecs }) : null;
  let activeBoardPage: BoardPageController | null = null;
  let activeFoldersPage: SpecFoldersPageController | null = null;
  let foldersReq: { dir: string; mode: SpecLevelsMode } = { dir: '', mode: 'change' };
  let foldersReturnTo = '';
  let boardScope = ALL_SPECS;
  /** Search, cards shown and scroll position, for Back. */
  let savedBoard: { scope: string; state: BoardPageState } | null = null;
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
  /** Specs changed while this tab was hidden. */
  let specsStale = false;
  /** The files in the folders of stories, and what they were made of. */
  let boardFiles: SpecFiles = new Map();
  let boardFilesOf: readonly unknown[] = [];
  /** When the Markdown files last changed, for Home and for the sort by last update. A new map only if a time changed. */
  let boardTimes: ReadonlyMap<string, number> = new Map();
  let boardTimesLoading = false;
  let boardTimesStale = false;
  /** The times were read once, or cannot be read. */
  let boardTimesReady = false;
  /** Specs that were just deleted. They stay on the board for a moment, crossed out. */
  let boardDeleted: SpecItem[] = [];
  let deletedTimer: ReturnType<typeof setTimeout> | null = null;
  let boardSeq = 0;
  /** The search that is on the board. Each newer one is shown, not only the last: files can change all the time. */
  let shownBoardSeq = 0;
  let boardTimer: ReturnType<typeof setTimeout> | null = null;

  const textOf = (path: string): string => specSource?.textOf(path) ?? '';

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

  function openBoardView(scope: string) {
    if (session.activePath === BOARD_VIEW_PATH && boardScope === scope) return;
    void loadFile(BOARD_VIEW_PATH, scope);
  }

  function openFoldersView(dir: string, mode: SpecLevelsMode) {
    if (session.activePath !== SPEC_FOLDERS_VIEW_PATH) foldersReturnTo = session.activePath;
    foldersReq = { dir, mode };
    if (session.activePath === SPEC_FOLDERS_VIEW_PATH) {
      renderFoldersView();
      return;
    }
    void loadFile(SPEC_FOLDERS_VIEW_PATH, null);
  }

  /** The VS Code sidebar cannot drop on this page, so it tells what was dragged out of it. */
  function offerExample(path: string) {
    if (session.activePath === SPEC_FOLDERS_VIEW_PATH) activeFoldersPage?.offer(path);
  }

  const openBoardInNewTab = adapter.openInNewTab
    ? (scope: string) => void adapter.openInNewTab!(BOARD_VIEW_PATH, scope)
    : undefined;

  function destroyBoardPage() {
    if (activeFoldersPage) {
      activeFoldersPage.destroy();
      activeFoldersPage = null;
    }
    if (!activeBoardPage) return;
    savedBoard = { scope: boardScope, state: activeBoardPage.getState() };
    activeBoardPage.destroy();
    activeBoardPage = null;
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

  /** Reads the times only while Home or the board uses them. Calls during a read lead to one more read. */
  async function refreshBoardTimes() {
    boardTimesStale = true;
    if (boardTimesLoading) return;
    boardTimesLoading = true;
    try {
      while (boardTimesStale && adapter.getFileMtimes && (!session.activePath || (session.activePath === BOARD_VIEW_PATH && session.settings.specSort === 'updated'))) {
        boardTimesStale = false;
        const found = Object.entries(await adapter.getFileMtimes()).filter(([path, time]) => isMarkdownFile(path) && Number.isFinite(time));
        if (found.length === boardTimes.size && found.every(([path, time]) => boardTimes.get(path) === time)) continue;
        boardTimes = new Map(found);
        if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
        else if (boardTimesReady) updateHome();
      }
    } catch {
      // The last known times stay. Without any, the board uses the ID order.
    } finally {
      boardTimesLoading = false;
      if (!boardTimesReady) {
        boardTimesReady = true;
        updateHome();
      }
    }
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
  const openFromBoard = (path: string, heading: string | null) => void loadFile(path, heading);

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

  /** Open file lists in the header of a spec tab. They stay open when the header is drawn again. */
  const headerOpenFiles = new Set<string>();
  /** The items whose texts were asked for, for the visuals in that header. */
  let headerTextsFor: readonly SpecItem[] | null = null;

  async function readHeaderTexts(items: readonly SpecItem[]) {
    headerTextsFor = items;
    await specSource!.readTexts().catch(() => undefined);
    if (items !== boardItems || !specSource!.hasTexts()) return;
    setBoardVisuals(items);
    decorateOpenHeader();
  }

  function decorateHeader(header: HTMLElement, path: string) {
    if (!boardModel) return;
    if (boardItems && boardVisualsOf !== boardItems && headerTextsFor !== boardItems) void readHeaderTexts(boardItems);
    const marks = { model: boardModel, changes: readBoardChanges(), visuals: boardVisuals, files: readBoardFiles() };
    decorateSpecHeader(header, path, { marks, knownFiles: session.knownFiles, openFiles: headerOpenFiles }, { previewFile, openVisuals, redraw: decorateOpenHeader });
  }

  function decorateOpenHeader() {
    const header = docEl.querySelector?.<HTMLElement>('.sb-spec-hdr:not(.is-sheet)');
    if (header && !handlesPath(session.activePath)) decorateHeader(header, session.activePath);
  }

  function decorateSheet(body: HTMLElement, path: string) {
    const header = body.querySelector<HTMLElement>('.sb-spec-hdr');
    if (!header) return;
    if (boardModel) labelSpecRefs(header, boardModel, path, session.knownFiles);
    watchSpecHeaderClamp(header);
  }

  function renderBoardView() {
    clearPage();
    const data = { model: boardModel, failed: boardFailed, scope: boardScope, sort: session.settings.specSort ?? 'priority', times: adapter.getFileMtimes ? boardTimes : undefined, view: session.settings.specView ?? 'board', changes: readBoardChanges(), visuals: boardVisuals, files: readBoardFiles(), about: boardAbout(boardModel, boardScope, boardDeleted, textOf, session.knownFiles), widths: session.settings.tableColWidths?.[BOARD_WIDTHS] };
    if (activeBoardPage) {
      activeBoardPage.update(data);
    } else {
      activeBoardPage = createBoardPage(
        docEl,
        data,
        {
          previewFile,
          openVisuals,
          peekSpec: (path, heading, findOpener) => {
            deps.linkController.previewSection(path, heading, findOpener, openFromBoard);
            deps.fileBrowser.markSeen(path);
          },
          openScope: openBoardView,
          openFileInNewTab: adapter.openInNewTab ? (path, heading) => void adapter.openInNewTab!(path, heading) : undefined,
          openScopeInNewTab: openBoardInNewTab,
          copyPath: (path) => {
            void adapter.copyToClipboard(path, path);
            flashStatus('Copied path');
          },
          onSortChange: (specSort) => {
            saveSpecSetting({ specSort });
            void refreshBoardTimes();
          },
          onViewChange: (specView) => saveSpecSetting({ specView }),
          openColumns: () => void openColumns(),
          onWidthsChange: saveBoardWidths,
        },
        savedBoard?.scope === boardScope ? savedBoard.state : { scrollTop: 0 },
        scroller
      );
    }
    renderBoardFolder();
    scheduleStickyUpdate();
  }

  let configFileLoaded = false;

  async function syncTeamConfigFile() {
    if (configFileLoaded || !adapter.readTextFile || !session.knownPaths.has(SPEC_CONFIG_FILE)) return;
    configFileLoaded = true;
    const existing = session.settings.specFolders;
    const hasLocal = Boolean(
      existing?.autoDetect === false ||
        Object.keys(existing?.levels ?? {}).length > 0 ||
        Object.keys(existing?.templates ?? {}).length > 0
    );
    if (hasLocal) return;
    try {
      const raw = await adapter.readTextFile(SPEC_CONFIG_FILE);
      const parsed = parseSpecConfigYaml(raw);
      if (parsed) {
        saveSpecSetting({ specFolders: { ...existing, ...parsed } });
        deps.fileBrowser.setSpecState?.(session.settings);
      }
    } catch {
      // Ignore unreadable config files.
    }
  }

  /** All Markdown files of the workspace, and their folders. */
  function buildPickOptions(): { path: string; kind: 'file' | 'folder' }[] {
    // A picked folder can have files that the file list does not know.
    const paths = new Set([...session.knownFiles.filter((path) => MARKDOWN_RE.test(path)), ...(specSource?.files() ?? []).map(({ path }) => path)]);
    const files = [...paths].map((path) => ({ path }));
    const dirs = new Set<string>();
    for (const { path } of files) {
      const parts = path.split('/').slice(0, -1);
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    return [
      ...[...dirs].sort().map((path) => ({ path, kind: 'folder' as const })),
      ...files.map(({ path }) => ({ path, kind: 'file' as const })).sort((a, b) => a.path.localeCompare(b.path)),
    ];
  }

  /** The files on the Spec folders page. */
  let foldersFiles: readonly string[] = [];

  /** Shows the Spec folders page, or tells it about new files. VS Code first gives a part of the files, and the rest later. */
  function syncFoldersView() {
    const files = session.knownFiles;
    const same = files.length === foldersFiles.length && files.every((file, i) => file === foldersFiles[i]);
    const isShown = activeFoldersPage !== null && docEl.querySelector('.sb-sfp-form') !== null;
    if (isShown && same) return;
    foldersFiles = files;
    if (!isShown || !activeFoldersPage!.filesChanged()) renderFoldersView();
  }

  function renderFoldersView() {
    foldersFiles = session.knownFiles;
    clearPage();
    if (activeFoldersPage) {
      activeFoldersPage.destroy();
      activeFoldersPage = null;
    }
    if (!specSource) {
      docEl.innerHTML = '<div class="sb-page sb-sfp"><p class="sb-sfp-empty">Spec folders are not available in this host.</p></div>';
      return;
    }
    if (boardItems === null && !boardFailed) {
      docEl.innerHTML = '<div class="sb-page sb-sfp"><p class="sb-sfp-empty">Loading workspace folders…</p></div>';
      return;
    }
    const { dir, mode } = foldersReq;
    const setup = session.settings.specFolders ?? {};
    const source = specSource;
    activeFoldersPage = createSpecFoldersPage(docEl, {
      rows: (below) => levelRows(source.files(), source.clues(), boardItems ?? [], setup, below, mode !== 'ask'),
      mode,
      dir,
      initialAutoDetect: setup.autoDetect !== false,
      initialTemplates: setup.templates,
      initialParentRules: setup.parentRules,
      pickOptions: buildPickOptions,
      unreadFolders: () => session.knownLazyDirs.length,
      readFiles: async () => {
        try {
          // Also files that came in after the last look.
          await specSource!.load(await boardPaths(), session.settings.specFolders);
          await specSource!.readTexts();
        } catch {
          // An example then teaches only its name and place.
        }
        return specSource!.parsedFiles();
      },
      openFilePath: foldersReturnTo && isMarkdownFile(foldersReturnTo) ? foldersReturnTo : undefined,
      preview: async (draft) =>
        underRoots(
          await specSource.preview({
            ...setup,
            levels: mergeLevels(setup.levels, draft.choices),
            autoDetect: draft.autoDetect,
            templates: draft.autoDetect ? undefined : draft.templates,
            parentRules: draft.autoDetect ? undefined : draft.parentRules,
          }),
          draft.dir ? [draft.dir] : []
        ),
      onSave: async (draft, found) => {
        const levels = mergeLevels(session.settings.specFolders?.levels, draft.choices);
        // "Open as Specs" on a folder where all is ignored must not narrow the whole list to that folder.
        const picked = found > 0 || draft.dir !== dir ? draft.dir : (session.settings.specFolders?.roots?.[0] ?? '');
        const nextSetup = {
          ...session.settings.specFolders,
          levels,
          roots: picked ? [picked] : [],
          autoDetect: draft.autoDetect,
          templates: draft.autoDetect || Object.keys(draft.templates).length === 0 ? undefined : draft.templates,
          parentRules: draft.autoDetect || draft.parentRules.length === 0 ? undefined : draft.parentRules,
        };
        saveSpecSetting({
          specFolders: nextSetup,
          ...(picked ? { specsOpen: true } : {}),
        });
        void adapter.saveFile?.(SPEC_CONFIG_FILE, serializeSpecConfigYaml(nextSetup)).catch(() => undefined);
        deps.fileBrowser.setSpecState?.(session.settings);
        await refreshSpecs();
        flashStatus(found > 0 ? `Spec folders saved — ${found} ${found === 1 ? 'spec' : 'specs'}` : 'Spec folders saved');
        if (mode !== 'change' && found > 0) openBoardView(ALL_SPECS);
        else if (foldersReturnTo && foldersReturnTo !== SPEC_FOLDERS_VIEW_PATH) void loadFile(foldersReturnTo, null);
        else openBoardView(ALL_SPECS);
      },
      onCancel: () => {
        const target = foldersReturnTo && foldersReturnTo !== SPEC_FOLDERS_VIEW_PATH ? foldersReturnTo : '';
        void loadFile(target, null);
      },
    });
    scheduleStickyUpdate();
  }

  function renderActiveSpecView() {
    // Any redraw of the tab comes here. The choices on an open page must survive it.
    if (session.activePath === SPEC_FOLDERS_VIEW_PATH) syncFoldersView();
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
    else if (session.activePath === SPEC_FOLDERS_VIEW_PATH && !activeFoldersPage) renderFoldersView();
    updateHome();
  }

  function setBoardModel(items: readonly SpecItem[]) {
    boardModel = buildSpecModel(items, session.settings.specStatuses);
    updateHome();
    deps.onModelChange?.();
    decorateOpenHeader();
  }

  function setBoardVisuals(items: readonly SpecItem[]) {
    boardVisuals = findBoardVisuals(items, textOf);
    boardVisualsOf = items;
  }

  async function readBoardTexts(items: readonly SpecItem[], seq: number) {
    if (session.activePath !== BOARD_VIEW_PATH || boardVisualsOf === items) return;
    // Without the texts, the board works as before, only without visuals and summary.
    await specSource!.readTexts().catch(() => undefined);
    if (seq < shownBoardSeq || !specSource!.hasTexts()) return;
    setBoardVisuals(items);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
  }

  async function refreshSpecs() {
    // Before the first file list, an empty result would look like "the item on the board is gone".
    if (!specSource || isFileListStale() || !showsSpecs()) return;
    await syncTeamConfigFile();
    void refreshBoardTimes();
    const seq = ++boardSeq;
    let items: SpecItem[];
    try {
      const root = session.settings.specFolders?.roots?.[0];
      if (root && session.knownPaths.size > 0 && isFolderGone(root, session.knownPaths, new Set(session.knownLazyDirs))) {
        saveSpecSetting({ specFolders: { ...session.settings.specFolders, roots: [] } });
        deps.fileBrowser.setSpecState?.(session.settings);
      }
      items = await specSource.load(await boardPaths(), session.settings.specFolders);
    } catch {
      if (seq === boardSeq) specsFailed();
      return;
    }
    if (seq < shownBoardSeq) return;
    shownBoardSeq = seq;
    const statuses = JSON.stringify(session.settings.specStatuses ?? null);
    if (items === boardItems && statuses === boardStatuses) {
      // A file that is no spec can still be in the folder of a story.
      if (session.activePath === BOARD_VIEW_PATH && boardFilesOf[1] !== session.knownFiles) renderBoardView();
      else if (session.activePath === SPEC_FOLDERS_VIEW_PATH) syncFoldersView();
      else decorateOpenHeader();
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
    if (boardScope !== ALL_SPECS && !boardModel?.nodes.has(boardScope)) setBoardScope(ALL_SPECS);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    else if (session.activePath === SPEC_FOLDERS_VIEW_PATH) syncFoldersView();
    scheduleStickyUpdate();
    updateNavUi();
    void readBoardTexts(items, seq);
  }

  /** The Markdown files of the workspace, plus those of a picked folder that is not read yet. */
  async function boardPaths(): Promise<string[]> {
    const paths = session.knownFiles.filter(isSpecInput);
    const root = session.settings.specFolders?.roots?.[0];
    if (root && adapter.listDir && isInLazy(root, new Set(session.knownLazyDirs))) {
      const inside = await readFolderTree((dir) => adapter.listDir!(dir), root);
      for (const path of collectTreeFilePaths(inside)) if (isSpecInput(path)) paths.push(path);
    }
    return [...new Set(paths)].sort();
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

  /** Above the board: which folder it shows, and the way back to all specs. */
  function renderBoardFolder() {
    docEl.querySelector('.sb-bp-folder')?.remove();
    const root = session.settings.specFolders?.roots?.[0];
    if (!root) return;
    const bar = document.createElement('div');
    bar.className = 'sb-bp-folder';
    bar.innerHTML = `${iconSvg('folder', 14)}<span></span><button type="button" class="sb-btn sb-btn-compact">Show all specs</button>`;
    const label = bar.querySelector('span');
    if (label) label.textContent = `Folder: ${root}`;
    bar.querySelector('button')?.addEventListener('click', () => {
      pickSpecFolder('');
      if (session.activePath === BOARD_VIEW_PATH) renderBoardFolder();
    });
    docEl.prepend?.(bar);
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
        fade(false);
      }, FADE_MS);
    }, DELETED_MS);
  }

  /** New and deleted files also change the file list, which refreshes the specs by itself. */
  function noteSpecChanges(paths: readonly string[]) {
    const changed = paths.filter(isSpecInput);
    if (!specSource || changed.length === 0) return;
    specSource.drop(changed);
    if (boardTimer) clearTimeout(boardTimer);
    boardTimer = setTimeout(() => {
      boardTimer = null;
      // Many hidden tabs must not all read the files again after one change.
      if (isPageHidden()) specsStale = true;
      else void refreshSpecs();
    }, 300);
  }

  return {
    decorateHeader, decorateSheet,
    source: specSource,
    model: () => boardModel,
    isLoading: () => Boolean(specSource && !boardModel && !boardFailed),
    homeMap: () => (boardModel && boardTimesReady ? { specs: boardModel, changes: readBoardChanges(), times: boardTimes } : null),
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
    refresh: refreshSpecs,
    showCurrent: showCurrentSpecs,
    noteChanges: noteSpecChanges,
    catchUpAfterHidden() {
      if (!specsStale) return;
      specsStale = false;
      void refreshSpecs();
    },
    updateChangeMarks() {
      if (activeBoardPage && session.activePath === BOARD_VIEW_PATH && boardChanges !== readBoardChanges()) renderBoardView();
      else decorateOpenHeader();
    },
    pickFolder: pickSpecFolder,
    saveSetting: saveSpecSetting,
  };
}
