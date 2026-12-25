import type { FileOp, FileOpResult, FileTreeNode, GitCommitAndPushResult, GitDiscardResult, GitSetupState, GitWorkingChange } from '../adapter.ts';
import {
  DEFAULT_TREE_SEARCH_LIMIT,
  compactSingleChildDirs,
  filterTreeByGitChanges,
  filterTreeBySearchQuery,
  formatCompactMtime,
  fileChangeState,
  isInGitRepo,
  type FileChangeState,
  groupGitChangesByRepo,
  sortTreeNodes,
  unwrapRepoRootNodes,
  type GitRepoChangeGroup,
  type TreeSearchResult,
} from './fileTreeFilter.ts';
import { showConfirmDialog } from './confirmDialog.ts';
import { showCommitDialog } from './commitDialog.ts';
import { showGitSetupDialog } from './gitSetupDialog.ts';
import { attachFileManagement, parentDir, workspaceMarkdownLink, type FileMenuAction, type SpecsMenuState } from './fileManage.ts';
export type { FileMenuAction };
import { escapeHtml } from '../markdown/escapeHtml.ts';
import {
  TREE_BASE_PAD,
  TREE_ICON,
  treeChevronHtml,
  treeFileIconHtml,
  treeIndentStep,
  iconSvg,
} from './icons.ts';
import { foldSticky, middleTruncate, stickyChain, treeLabelHtml, treeMiddleLabelHtml } from './treeNames.ts';
import { animateFolderCollapse, animateFolderExpand } from './motion.ts';
import {
  computeCollapseMinHeight,
  getDirectParentDir,
  findDirNode,
  isTreeDirCollapsed,
  maxTreeDepth,
  restoreExpandedDirs,
  shrinkCollapseMinHeight,
} from './treeScroll.ts';
import {
  UPDATING_WINDOW_MS,
  collectTreeFilePaths,
  createFileActivityTracker,
  mergeDeletedFiles,
  type FileActivityKind,
} from './fileActivity.ts';
import { underRoots, type SpecFolderSetup, type SpecItem, type StatusSetup } from '../specBoard.ts';
import { foldersOfFiles, isFolderGone, isInLazy, readFolderTree, summarizeFolders, type FolderClue } from '../specFolders.ts';
import { levelRows, mergeLevels, type LevelChoices, type WeakFile } from '../specClues.ts';
import { showSpecLevels, type LevelsMode } from './specLevels.ts';
import { createSpecSection, type SpecStatus } from './specSection.ts';
import { attachPaneResize, PANE_MIN_HEIGHT } from './paneResize.ts';
import type { SpecSource } from '../specSource.ts';
import { isSpecInput } from '../specSidecars.ts';
import { isSpecialView } from '../accessHistory.ts';
import { ALL_SPECS, BOARD_VIEW_PATH, buildSpecModel, type SpecModel } from '../specView.ts';
import {
  buildSpecTree,
  findSpecRows,
  isSpecPath,
  specRowAttrs,
  specRowLeadHtml,
  specFiles,
  type SpecRow,
  type SpecTreeNode,
} from './specTree.ts';
import {
  createBookmarksPane,
  type BookmarksPaneController,
  type BookmarksPaneHost,
  type BookmarksPaneState,
} from './bookmarksPane.ts';
import {
  collectKnownPaths,
  normalizePath,
  type Bookmark,
  type BookmarkFolder,
} from '../bookmarks.ts';
import {
  changeMarkerHtml,
  groupNoteSlot,
  noMatchHtml,
  reviewCountPillHtml,
  pickCrumbTail,
} from './fileBrowserChrome.ts';
import { attachOverlayScrollbar } from './overlayScrollbar.ts';

/**
 * The file browser: header, filter, frozen folder rows, tree
 * and live change markers. ONE component, mounted in two places:
 * the spec browser's Files drawer and the VS Code sidebar view. Anything
 * either place shows comes from here, so features never drift apart.
 * Host-specific chrome (drawer pin/close/resize) is added by the host into
 * `headerActionsEl`; keep any such difference minimal and documented.
 */

export interface FileBrowserBookmarksHost extends BookmarksPaneHost {
  addBookmarkFromTree(relPath: string, kind: 'file' | 'dir', specs?: boolean): void;
}

export interface FileOpenOptions {
  compareHead?: boolean;
  /** A story of the Specs section: it opens in the tab of the spec board, if there is one. */
  inBoardTab?: boolean;
}

export interface FileBrowserHost {
  listTree(): Promise<FileTreeNode[]>;
  /** Reads everything again and reports it to all pages, this one too. */
  refreshFiles?(): Promise<void>;
  /** One level of a `lazy` folder (dependency / build folder), read when it is opened. */
  listDir?(path: string): Promise<FileTreeNode[]>;
  /** Open a file, optionally at a heading. */
  open(path: string, headingSlug: string | null, opts?: FileOpenOptions): void;
  /** Open the host IDE's native diff or merge editor for unsupported or conflicted files. */
  openNativeDiff?(path: string): Promise<void>;
  /** Uncommitted / staged / conflicted Git changes in the workspace. */
  getGitStatus?(): Promise<GitWorkingChange[]>;
  getGitSetupState?(): Promise<GitSetupState>;
  initGitFolders?(paths: string[], dontAskAgain?: boolean): Promise<{ initialized: string[]; error?: string }>;
  setGitSetupDontAsk?(value: boolean): Promise<void>;
  onGitStatusChanged?(callback: (changes: GitWorkingChange[]) => void): () => void;
  suggestCommitMessage?(repoRoot?: string): Promise<{ message: string; error?: string }>;
  commitAndPush?(opts?: { generateMessage?: boolean; message?: string; repoRoot?: string }): Promise<GitCommitAndPushResult>;
  discardChanges?(path?: string, repoRoot?: string): Promise<GitDiscardResult>;
  getFileMtimes?(): Promise<Record<string, number>>;
  saveFileSort?(sort: 'name' | 'updated'): void;
  saveHiddenPaths?(paths: string[]): void;
  showNotice?(message: string): void;
  /** Open a file in a new tab, optionally at a heading. */
  openInNewTab?(path: string, headingSlug: string | null): void | Promise<void>;
  /** Persist the expanded folders. */
  saveExpandedDirs(dirs: string[]): void;
  /** Persist main drill-down folder and split pane state (open folder, ratio, collapsed). */
  saveBrowseState?(state: FileBrowserBrowseState): void;
  /** Bookmarks pane & tree context-menu bookmarking. */
  bookmarks?: FileBrowserBookmarksHost;
  /** Tree context-menu "Search in This Folder". */
  searchFolder?(relPath: string): void;
  /** Activity changed (lets the host refresh things like an "Updating" badge). */
  onActivityChange?(): void;
  /** Review mode: the user asked for a whole-file note (button or N key on a file row). */
  onAddFileNote?(path: string, anchor: { top: number; left: number; bottom: number; right: number }): void;
  /** File management (rename, move, copy, delete, add files...). Without it the list is read-only. */
  fileOp?(op: FileOp): Promise<FileOpResult>;
  /** Delegate right-click menu to VS Code's native `webview/context` menu (sidebar only). */
  nativeContextMenu?: boolean;
  /** Whether OS reveal ("Reveal in File Explorer / Finder") is supported. Defaults to true. */
  canReveal?: boolean;
  addWorkspaceFolder?(): Promise<void>;
  removeWorkspaceFolder?(dirPath?: string): Promise<void>;
  /** Absolute workspace root path on disk, used to emit file:// URIs on drag. */
  getWorkspaceRoot?(): string;
  /** The Specs section and spec icons. Without it, the list shows files only. */
  specs?: {
    source: SpecSource;
    openBoard(scope: string): void;
    /** Opens the Spec Folders configuration page in the main tab instead of a narrow sidebar dialog. */
    openLevels?(dir: string, mode: LevelsMode): void;
    save(patch: FileBrowserSpecState): void;
  };
}

/** Saved choices of the spec board that the list needs. */
export interface FileBrowserSpecState {
  /** Unset: open. */
  specsOpen?: boolean;
  specsHeight?: number;
  specFolders?: SpecFolderSetup;
  specStatuses?: StatusSetup;
}

/** Review mode state shown in the tree: per-file note counts and the add-note affordance. */
export interface FileBrowserReviewState {
  active: boolean;
  /** Notes per file path. Folders show the sum of their files. */
  counts: ReadonlyMap<string, number>;
}

/** Persisted navigation and split-pane state for the file browser. */
export interface FileBrowserBrowseState {
  browseDir: string;
  splitBrowseDir: string | null;
  splitRatio: number;
  splitCollapsed: boolean;
}

export interface FileBrowserController {
  readonly el: HTMLElement;
  /** Host-specific buttons go here (after the shared collapse-all button). */
  readonly headerActionsEl: HTMLElement;
  readonly searchEl: HTMLInputElement;
  /** Reload the tree from the host, then render. */
  reload(): Promise<void>;
  render(): void;
  /** The file open in the browser. */
  setActivePath(path: string): void;
  /** Restore saved main drill-down folder and split-pane state. */
  setBrowseState?(state: Partial<FileBrowserBrowseState> | undefined): void;
  setBookmarksData(data: {
    bookmarks: readonly Bookmark[];
    folders: readonly BookmarkFolder[];
    workspaceRoot: string;
    knownPaths?: ReadonlySet<string>;
  }): void;
  setBookmarksState(state: Partial<BookmarksPaneState> | undefined): void;
  setPinnedBookmarksMode?(enabled: boolean): void;
  setFolderDrillDownMode?(enabled: boolean): void;
  /** Expand a folder and its ancestors, persist, re-render, and scroll it into view. */
  revealFolder(relPath: string): void;
  /** Returns true if the expanded folder set actually changed. */
  setExpandedDirs(dirs: readonly string[] | undefined): boolean;
  setFileSort?(sort: 'name' | 'updated'): void;
  setHiddenPaths?(paths: readonly string[] | undefined): void;
  setGitChanges?(changes: readonly GitWorkingChange[]): void;
  /** `ageMs`: how long ago it happened (events replayed after the fact). */
  recordActivity(path: string, kind?: FileActivityKind, ageMs?: number): void;
  /** Record a batch of activity events with a single UI update and conditional tree refresh. */
  /** Files that the app itself saved. Without paths, any file can have new text. */
  noteRewrittenFiles?(paths?: readonly string[]): void;
  recordActivityBatch(
    events: readonly { path: string; kind: FileActivityKind }[],
    changedDirs: readonly string[]
  ): void;
  isUpdating(path: string): boolean;
  /** The change that the file's row shows, for the same mark on the board. */
  changeOf(path: string): FileChangeState | null;
  /** The user saw the file without opening it, for example in the preview sheet. */
  markSeen(path: string): void;
  setReviewState(state: FileBrowserReviewState): void;
  setIndexing?(active: boolean): void;
  setSpecState?(state: FileBrowserSpecState): void;
  /** The board now shows this item: mark its row. */
  setBoardScope?(scope: string): void;
  /** Narrow the Specs section and the board to this folder. */
  openAsSpecs?(relPath: string): void;
  runMenuAction(action: FileMenuAction, targetPath?: string | null): void;
}

export function isMarkdownFile(filePath: string): boolean {
  return /\.(md|markdown)$/i.test(filePath);
}

export function isHiddenTreeNode(node: Pick<FileTreeNode, 'name' | 'hidden'>): boolean {
  return node.hidden === true;
}

export function doesChangeAffectVisibleTree(
  changedDirs: readonly string[],
  expandedDirs: ReadonlySet<string>,
  filterText: string
): boolean {
  if (filterText.trim()) return true;
  return changedDirs.some((d) => d === '' || expandedDirs.has(d));
}


function collectDirPaths(nodes: FileTreeNode[]): string[] {
  const dirs: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'dir') {
      dirs.push(n.path);
      if (n.children?.length) dirs.push(...collectDirPaths(n.children));
    }
  }
  return dirs;
}

function countTreeNodes(nodes: FileTreeNode[]): number {
  let count = 0;
  for (const n of nodes) {
    count += 1;
    if (n.children?.length) count += countTreeNodes(n.children);
  }
  return count;
}

/** Minimum characters before sidebar search filters the tree (matches navbar search). */
const MIN_FILTER_CHARS = 2;
/** How long typing must pause before a large tree is filtered (matches navbar search debounce). */
const FILTER_PAUSE_MS = 150;
let nextFilterNoteId = 0;

export function createFileBrowser(doc: Document, host: FileBrowserHost): FileBrowserController {
  let review: FileBrowserReviewState = { active: false, counts: new Map() };
  const filterNoteId = `sb-fb-filter-note-${++nextFilterNoteId}`;
  const el = doc.createElement('div');
  el.className = 'sb-file-browser';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Workspace files');
  el.innerHTML = `
    <div class="sb-drawer-header">
      <span class="sb-drawer-title">Workspace Files</span>
      <div class="sb-seg sb-fb-view-tabs" role="group" aria-label="File view filter" hidden>
        <button class="sb-seg-btn sb-fb-all-btn" type="button" aria-pressed="true">All</button>
        <button class="sb-seg-btn sb-fb-changes-btn" type="button" aria-pressed="false" title="Show only uncommitted changes"><span>Changes</span><span class="sb-fb-changes-count" data-zero="true">0</span></button>
      </div>
      <div class="sb-drawer-header-actions">
        <button class="sb-btn sb-btn-compact sb-fb-collapse-all" type="button" aria-label="Collapse all folders" title="Collapse all folders">${iconSvg('collapse-all', 14)}</button>
        <div class="sb-fb-more-wrap">
          <button class="sb-btn sb-btn-compact sb-fb-more-btn" type="button" aria-label="Workspace folder actions" aria-haspopup="menu" aria-expanded="false" title="More actions">${iconSvg('more', 14)}</button>
          <div class="sb-menu sb-fb-more-menu" role="menu" hidden>
            <button class="sb-menu-item sb-fb-more-item sb-fb-refresh" type="button" role="menuitem" title="Refresh files">${iconSvg('reopen', 14)}<span>Refresh</span></button>
            <button class="sb-menu-item sb-fb-more-item sb-fb-names-toggle" type="button" role="menuitemcheckbox" aria-checked="false" title="Single-line names">${iconSvg('minus', 14)}<span>Single-line</span><span class="sb-fb-more-check" aria-hidden="true">${iconSvg('check', 13)}</span></button>
            <button class="sb-menu-item sb-fb-more-item sb-fb-add-workspace-folder" type="button" role="menuitem" title="Add folder to workspace">${iconSvg('folder-plus', 14)}<span>Add folder</span></button>
            <button class="sb-menu-item sb-fb-more-item sb-fb-remove-workspace-folder" type="button" role="menuitem" title="Remove folder from workspace">${iconSvg('folder-minus', 14)}<span>Remove folder</span></button>
          </div>
        </div>
      </div>
    </div>
    <div class="sb-fb-filter" hidden>
      <span class="sb-fb-filter-icon" aria-hidden="true">${iconSvg('search', 14)}</span>
      <input class="sb-drawer-search" type="text" placeholder="Filter files" aria-label="Filter files" aria-describedby="${filterNoteId}" autocomplete="off" spellcheck="false" />
      <button class="sb-fb-filter-clear sb-icon-btn is-sm" type="button" aria-label="Clear filter" title="Clear filter" hidden>${iconSvg('close', 12)}</button>
    </div>
    <div id="${filterNoteId}" class="sb-fb-filter-note" role="status" aria-live="polite" hidden></div>
    <div class="sb-tree-wrap">
      <div class="sb-fb-changes-bar" hidden>
        <div class="sb-fb-changes-bar-actions">
          <span class="sb-fb-repos-summary sb-truncate" hidden></span>
          <button class="sb-btn sb-btn-compact primary sb-fb-commit-push-btn" type="button" title="Auto-generate commit message (via Source Control), stage all, commit & push" aria-label="Commit & Push">${iconSvg('upload', 13)}<span>Commit &amp; Push</span></button>
          <button class="sb-btn sb-btn-compact sb-fb-discard-all-btn" type="button" title="Discard all uncommitted changes" aria-label="Discard all uncommitted changes">${iconSvg('undo', 13)}</button>
          <button class="sb-btn sb-btn-compact sb-fb-sort-btn" type="button" aria-label="Order by updated time" aria-pressed="false" title="Order by updated time">${iconSvg('clock', 14)}</button>
        </div>
        <div class="sb-fb-conflict-notice" role="status" hidden>${iconSvg('git-conflict', 13)}<span></span></div>
      </div>
      <div class="sb-fb-busy sb-fb-search-busy" role="progressbar" aria-label="Filtering files" hidden><div class="sb-fb-busy-bar"></div></div>
      <span class="sb-sr-only sb-fb-index-status" role="status" aria-live="polite"></span>
      <div class="sb-tree-sticky" aria-hidden="true" hidden><div class="sb-tree-sticky-inner"></div></div>
      <div class="sb-tree"></div>
      <div class="sb-tree-scrollbar" aria-hidden="true" hidden><div class="sb-tree-scrollbar-thumb"></div></div>
    </div>`;
  const splitPaneEl = doc.createElement('div');
  splitPaneEl.className = 'sb-fb-split-pane';
  splitPaneEl.setAttribute('role', 'region');
  splitPaneEl.setAttribute('aria-label', 'Split folder browser');
  splitPaneEl.hidden = true;
  splitPaneEl.innerHTML =
    `<div class="sb-fb-split-bar" role="separator" aria-orientation="horizontal" aria-label="Resize split folder pane" tabindex="0"></div>` +
    `<div class="sb-tree sb-fb-split-tree"></div>` +
    `<div class="sb-tree-scrollbar sb-fb-split-scrollbar" aria-hidden="true" hidden><div class="sb-tree-scrollbar-thumb"></div></div>`;
  const splitBarEl = splitPaneEl.querySelector('.sb-fb-split-bar') as HTMLElement;
  const splitTreeEl = splitPaneEl.querySelector('.sb-fb-split-tree') as HTMLElement;
  const splitScrollbarEl = splitPaneEl.querySelector('.sb-fb-split-scrollbar') as HTMLElement | null;
  const splitScrollbarThumbEl = splitPaneEl.querySelector('.sb-fb-split-scrollbar .sb-tree-scrollbar-thumb') as HTMLElement | null;
  el.appendChild(splitPaneEl);

  /** Title row of the files while the Specs section fills the sidebar. */
  const filesBarEl = doc.createElement('button');
  filesBarEl.type = 'button';
  filesBarEl.className = 'sb-fb-files-bar';
  filesBarEl.hidden = true;
  filesBarEl.setAttribute('aria-expanded', 'false');
  filesBarEl.innerHTML = `${iconSvg('chevron-right', 14)}<span>Files</span>`;
  filesBarEl.addEventListener('click', () => {
    specSection?.setFull(false);
    collapseAllBtnEl.focus();
  });
  el.appendChild(filesBarEl);

  const specSection = host.specs
    ? createSpecSection(doc, {
        available: () => roomBelowFiles(),
        save: (patch) => saveSpecs(patch),
        layout: () => {
          render();
          layoutSplitPane();
        },
        showAll: () => void setPickedFolder(''),
        retry: () => retrySpecs(),
        collapseAll: () => collapseAllSpecs(),
        changeLevels: () => void openLevels(pickedFolder(), 'change'),
        setUp: () => void openLevels('', 'setup'),
        // The bar above the changed files stays, like the header and the filter.
        listMin: () => (changesBarEl.hidden ? 0 : changesBarEl.offsetHeight || 0),
        listSqueezed: (on) => el.classList.toggle('is-list-squeezed', on),
        filesFolded: (on) => {
          if (filesBarEl.hidden === !on) return;
          filesBarEl.hidden = !on;
          el.classList.toggle('is-files-folded', on);
        },
        bookmarkFolder: host.bookmarks
          ? () => host.bookmarks!.addBookmarkFromTree(pickedFolder(), 'dir', true)
          : undefined,
      })
    : null;
  if (specSection) el.appendChild(specSection.el);

  const bookmarksPane: BookmarksPaneController | null = host.bookmarks
    ? createBookmarksPane(doc, {
        ...host.bookmarks,
        openBookmark: (bookmark, resolution) => {
          const asSpecs = bookmark.kind === 'dir' && bookmark.specs === true;
          if (resolution.status === 'ok' && folderDrillDownMode && !asSpecs) {
            if (bookmark.kind === 'dir') {
              specSection?.setFull(false);
              focusFolder(resolution.relPath);
            } else {
              focusFolder(getDirectParentDir(resolution.relPath), resolution.relPath);
            }
          }
          host.bookmarks!.openBookmark(bookmark, resolution);
        },
        openDir: (dirPath) => {
          specSection?.setFull(false);
          if (folderDrillDownMode) focusFolder(dirPath);
        },
        openFile: (relPath) => {
          if (folderDrillDownMode) focusFolder(getDirectParentDir(relPath), relPath);
          activateFile(relPath, null);
        },
        openFileInNewTab: (relPath, headingSlug) => {
          if (folderDrillDownMode) focusFolder(getDirectParentDir(relPath), relPath);
          fileActivity.markSeen(relPath);
          if (host.openInNewTab) void host.openInNewTab(relPath, headingSlug ?? null);
          else activateFile(relPath, headingSlug ?? null);
        },
        loadLazyDir: (dirPath) => loadLazyDir(dirPath),
        moveTreePaths: (paths, targetDir, copy) => {
          if (!host.fileOp) return;
          void host
            .fileOp({ op: copy ? 'copy' : 'move', paths, targetDir })
            .then(() => reload())
            .catch((err) => {
              host.showNotice?.(err instanceof Error ? err.message : String(err));
            });
        },
        pinTreePaths: (paths) => {
          for (const p of paths) {
            const isDir = Boolean(findDirNode(cachedTree, p));
            host.bookmarks?.addBookmarkFromTree(p, isDir ? 'dir' : 'file');
          }
        },
      })
    : null;
  if (bookmarksPane) el.appendChild(bookmarksPane.el);
  const SPLIT_MIN_HEIGHT = PANE_MIN_HEIGHT;
  let splitRatio = 0.5;
  let splitCollapsed = false;
  let splitBrowseDir: string | null = null;
  let splitBrowseHistory: string[] = [];
  let splitBrowseForward: string[] = [];
  let splitBreadcrumbsExpanded = false;
  let splitCrumbsBuild: ((tail: number | null, peekFirst?: boolean) => string) | null = null;
  let splitSegmentCount = 0;
  const splitShownHiddenDirs = new Set<string>();

  /** Where the file list starts, or ends if it is folded into its title row. */
  const listTop = (): number =>
    (filesBarEl.hidden ? treeWrapEl.getBoundingClientRect().top : filesBarEl.getBoundingClientRect().bottom) - el.getBoundingClientRect().top;

  /** Height below the filter row that the list and the panes under it share. */
  function roomBelowFiles(): number {
    const top = listTop();
    const bookmarksH = bookmarksPane && !bookmarksPane.el.hidden ? bookmarksPane.el.offsetHeight || 0 : 0;
    return Math.max(0, (el.clientHeight || 0) - top - bookmarksH);
  }

  /** Room for the split pane and the list: a folded Specs section takes its title row. */
  function getSplitAvailableHeight(): number {
    const specsH = specSection && !specSection.el.hidden ? specSection.el.offsetHeight || 0 : 0;
    return Math.max(0, roomBelowFiles() - specsH);
  }

  function layoutSplitPane() {
    if (!splitShown()) {
      splitPaneEl.hidden = true;
      el.classList.remove('is-split');
      splitPaneEl.classList.remove('is-collapsed');
      splitPaneEl.style.height = '';
      return;
    }
    splitPaneEl.hidden = false;
    el.classList.add('is-split');
    splitPaneEl.classList.toggle('is-collapsed', splitCollapsed);
    if (splitCollapsed) {
      splitPaneEl.style.height = '';
      fitSplitCrumbs();
      return;
    }
    const avail = getSplitAvailableHeight();
    if (avail > 0) {
      const minH = Math.min(SPLIT_MIN_HEIGHT, Math.floor(avail / 2));
      const maxH = Math.max(minH, avail - minH);
      const h = Math.round(Math.max(minH, Math.min(maxH, avail * splitRatio)));
      splitPaneEl.style.height = `${h}px`;
      splitBarEl.setAttribute('aria-valuemin', String(minH));
      splitBarEl.setAttribute('aria-valuemax', String(maxH));
      splitBarEl.setAttribute('aria-valuenow', String(h));
    }
    fitSplitCrumbs();
  }

  /** The bottom panes' height limits depend on the room left under the filter row. */
  function layoutBottomPanes() {
    const room = el.clientHeight - listTop();
    bookmarksPane?.layout(room);
    specSection?.layout();
    layoutSplitPane();
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(layoutBottomPanes).observe(el);

  const headerActionsEl = el.querySelector('.sb-drawer-header-actions') as HTMLElement;
  const viewTabsEl = el.querySelector('.sb-fb-view-tabs') as HTMLElement;
  const allBtnEl = el.querySelector('.sb-fb-all-btn') as HTMLButtonElement;
  const filterRowEl = el.querySelector('.sb-fb-filter') as HTMLElement;
  const changesBtnEl = el.querySelector('.sb-fb-changes-btn') as HTMLButtonElement;
  const changesCountEl = el.querySelector('.sb-fb-changes-count') as HTMLElement;
  const sortBtnEl = el.querySelector('.sb-fb-sort-btn') as HTMLButtonElement;
  const changesBarEl = el.querySelector('.sb-fb-changes-bar') as HTMLElement;
  const reposSummaryEl = el.querySelector('.sb-fb-repos-summary') as HTMLElement;
  const commitPushBtnEl = el.querySelector('.sb-fb-commit-push-btn') as HTMLButtonElement;
  const discardAllBtnEl = el.querySelector('.sb-fb-discard-all-btn') as HTMLButtonElement;
  const conflictNoticeEl = el.querySelector('.sb-fb-conflict-notice') as HTMLElement;
  const refreshBtnEl = el.querySelector('.sb-fb-refresh') as HTMLButtonElement | null;
  const collapseAllBtnEl = el.querySelector('.sb-fb-collapse-all') as HTMLButtonElement;
  const moreWrapEl = el.querySelector('.sb-fb-more-wrap') as HTMLElement;
  const moreBtnEl = el.querySelector('.sb-fb-more-btn') as HTMLButtonElement;
  const moreMenuEl = el.querySelector('.sb-fb-more-menu') as HTMLElement;
  const addWorkspaceFolderBtnEl = el.querySelector('.sb-fb-add-workspace-folder') as HTMLButtonElement;
  const removeWorkspaceFolderBtnEl = el.querySelector('.sb-fb-remove-workspace-folder') as HTMLButtonElement;
  const searchEl = el.querySelector('.sb-drawer-search') as HTMLInputElement;
  const filterClearEl = el.querySelector('.sb-fb-filter-clear') as HTMLButtonElement;
  const filterNoteEl = el.querySelector('.sb-fb-filter-note') as HTMLElement | null;
  const stickyEl = el.querySelector('.sb-tree-sticky') as HTMLElement;
  const stickyInnerEl = el.querySelector('.sb-tree-sticky-inner') as HTMLElement;
  const treeEl = el.querySelector('.sb-tree') as HTMLElement;
  const treeWrapEl = el.querySelector('.sb-tree-wrap') as HTMLElement;
  const scrollbarEl = el.querySelector('.sb-tree-scrollbar') as HTMLElement | null;
  const scrollbarThumbEl = el.querySelector('.sb-tree-scrollbar-thumb') as HTMLElement | null;
  const searchBusyEl = el.querySelector('.sb-fb-search-busy') as HTMLElement;
  const indexStatusEl = el.querySelector('.sb-fb-index-status') as HTMLElement | null;

  const searchExpandedDirs = new Set<string>();
  const searchCollapsedDirs = new Set<string>();
  let lastRenderedFilter = '';
  let lastSearchResult: TreeSearchResult | null = null;

  function activeFilterQuery(): string {
    const q = searchEl.value.trim();
    return q.length >= MIN_FILTER_CHARS ? q : '';
  }

  function syncFilterNote(searchRes: TreeSearchResult | null = lastSearchResult) {
    if (!filterNoteEl) return;
    const rawQ = searchEl.value.trim();
    if (rawQ.length === 1) {
      filterNoteEl.textContent = 'Type at least 2 characters to search';
      filterNoteEl.hidden = false;
      return;
    }
    if (rawQ.length >= MIN_FILTER_CHARS && searchRes?.capped) {
      filterNoteEl.textContent = isIndexing
        ? `Showing top ${searchRes.shownMatches} of ${searchRes.totalMatches} matches — still indexing folders…`
        : `Showing top ${searchRes.shownMatches} of ${searchRes.totalMatches} matches — type more to narrow`;
      filterNoteEl.hidden = false;
      return;
    }
    if (rawQ.length >= MIN_FILTER_CHARS && isIndexing) {
      filterNoteEl.textContent = 'Still indexing workspace folders…';
      filterNoteEl.hidden = false;
      return;
    }
    filterNoteEl.textContent = '';
    filterNoteEl.hidden = true;
  }

  viewTabsEl.hidden = !host.getGitStatus;
  sortBtnEl.hidden = !host.getFileMtimes;
  addWorkspaceFolderBtnEl.hidden = !host.addWorkspaceFolder;
  removeWorkspaceFolderBtnEl.hidden = !host.removeWorkspaceFolder;
  const namesToggleEl = el.querySelector('.sb-fb-names-toggle') as HTMLElement;
  const NAMES_KEY = 'sb-fb-single-line-names';
  const setSingleLineNames = (on: boolean) => {
    treeWrapEl.classList.toggle('is-single-line', on);
    splitPaneEl.classList.toggle('is-single-line', on);
    namesToggleEl.setAttribute('aria-checked', String(on));
    syncMiddleTruncation(treeEl);
    if (splitShown()) syncMiddleTruncation(splitTreeEl);
    updateSticky();
  };
  namesToggleEl.addEventListener('click', () => {
    const on = namesToggleEl.getAttribute('aria-checked') !== 'true';
    try {
      localStorage.setItem(NAMES_KEY, on ? '1' : '0');
    } catch {
      /* storage unavailable: setting lasts for this session */
    }
    moreMenuEl.hidden = true;
    moreBtnEl.setAttribute('aria-expanded', 'false');
    setSingleLineNames(on);
  });
  moreBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = moreMenuEl.hidden;
    moreMenuEl.hidden = !opening;
    moreBtnEl.setAttribute('aria-expanded', String(opening));
  });
  let drillBreadcrumbsExpanded = false;
  let drillCrumbsBuild: ((tail: number | null, peekFirst?: boolean) => string) | null = null;
  let drillSegmentCount = 0;
  /**
   * Keeps row 1 ancestors on one line with the root folder always shown before "…".
   * `is-fitted` then shortens long names instead of wrapping; `is-expanded` wraps the full path.
   */
  function fitCrumbsIn(
    container: HTMLElement,
    build: ((tail: number | null, peekFirst?: boolean) => string) | null,
    expanded: boolean,
    middleAncestorCount: number
  ) {
    const crumbsEl = container.querySelector<HTMLElement>('.sb-fb-drill-ancestors');
    const first = crumbsEl?.firstElementChild as HTMLElement | null | undefined;
    if (!crumbsEl || !build) return;
    crumbsEl.classList.toggle('is-expanded', expanded);
    crumbsEl.classList.remove('is-fitted'); // measure with wrapping on
    if (expanded) return;
    if (middleAncestorCount < 2) {
      crumbsEl.classList.add('is-fitted');
      return;
    }
    const lineH = first?.offsetHeight;
    if (typeof crumbsEl.scrollHeight !== 'number' || !lineH) return; // no layout (hidden or test stub)
    const tail = pickCrumbTail(middleAncestorCount, (t) => {
      crumbsEl.innerHTML = build(t);
      return crumbsEl.scrollHeight <= lineH + 2;
    });
    if (tail !== null && tail < middleAncestorCount) {
      crumbsEl.innerHTML = build(tail + 1, true);
      if (crumbsEl.scrollHeight <= lineH + 2) {
        crumbsEl.classList.add('is-fitted');
        return;
      }
    }
    crumbsEl.innerHTML = build(tail);
    crumbsEl.classList.add('is-fitted');
  }
  function fitDrillCrumbs() {
    fitCrumbsIn(treeEl, drillCrumbsBuild, drillBreadcrumbsExpanded, drillSegmentCount);
  }
  function fitSplitCrumbs() {
    fitCrumbsIn(splitTreeEl, splitCrumbsBuild, splitBreadcrumbsExpanded, splitSegmentCount);
  }
  doc.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!moreMenuEl.hidden && !moreWrapEl.contains(target as Node)) {
      moreMenuEl.hidden = true;
      moreBtnEl.setAttribute('aria-expanded', 'false');
    }
    if (drillBreadcrumbsExpanded && !target?.closest?.('.sb-fb-drill-crumbs')) {
      drillBreadcrumbsExpanded = false;
      render();
    }
  });
  refreshBtnEl?.addEventListener('click', () => {
    moreMenuEl.hidden = true;
    moreBtnEl.setAttribute('aria-expanded', 'false');
    if (host.refreshFiles) {
      void host.refreshFiles().catch(() => reload());
      return;
    }
    host.specs?.source.drop();
    void reload();
  });
  addWorkspaceFolderBtnEl.addEventListener('click', () => {
    moreMenuEl.hidden = true;
    moreBtnEl.setAttribute('aria-expanded', 'false');
    void host.addWorkspaceFolder?.().then(() => reload());
  });
  removeWorkspaceFolderBtnEl.addEventListener('click', () => {
    moreMenuEl.hidden = true;
    moreBtnEl.setAttribute('aria-expanded', 'false');
    void host.removeWorkspaceFolder?.().then(() => reload());
  });

  let cachedTree: FileTreeNode[] = [];
  let specState: FileBrowserSpecState = {};
  /** All specs found, before the picked folder narrows them. Null until a search for them ends. */
  let allSpecs: SpecItem[] | null = null;
  /** What `specModel` was made of. */
  let shownSpecs: SpecItem[] | null = null;
  let shownRoots = '';
  let shownFiles: FileTreeNode[] | null = null;
  /** The rows in the section now, or null if they were changed in place. */
  let drawnSpecs: string | null = null;
  let specItems: SpecItem[] = [];
  let folderSummary: Map<string, FolderClue> | null = null;
  /** Files with one clue only. The user can say what their folders hold. */
  let weakFiles: WeakFile[] = [];
  /** Folders with Markdown files below them: they can be set up as specs. */
  let markdownFolders = new Set<string>();
  let hasMarkdown = false;
  let splitWasBlocked = false;
  let specFailed = false;
  /** A folder that is not read yet is being read for specs. */
  let specLooking = false;
  let treeLoaded = false;
  let specLastCollapsed: string[] = [];
  let specModel: SpecModel | null = null;
  let specTree: SpecTreeNode[] = [];
  let specDirPaths: string[] = [];
  /** Item whose board is open ('' while a file is open). */
  let boardScope = '';
  const specOf = (node: FileTreeNode): SpecRow | undefined => (node as Partial<SpecTreeNode>).spec;
  const pickedFolder = (): string => specState.specFolders?.roots?.[0] ?? '';
  const hasLevels = (): boolean => Object.keys(specState.specFolders?.levels ?? {}).length > 0;
  const hasSpecs = (): boolean => Boolean(allSpecs?.length);
  /** No split view while the Specs section is open and has specs; its folder is kept. */
  const splitBlocked = (): boolean => Boolean(specSection?.isOpen()) && hasSpecs();
  const splitShown = (): boolean => splitBrowseDir !== null && !splitBlocked();
  const isSpecRowActive = (spec: SpecRow): boolean =>
    boardScope ? spec.key === boardScope : Boolean(activePath) && !spec.target?.isDir && spec.target?.path === activePath;
  /** Parent item of the marked spec row, whose guide line stands out. */
  const activeSpecDir = (): string => {
    const row = findSpecRows(specTree, isSpecRowActive)[0];
    return row ? getDirectParentDir(row.path) : '';
  };
  /** Folder of the open file, whose row and guide line stand out. */
  const activeRowDir = (): string => getDirectParentDir(activePath);
  let revealTimer: ReturnType<typeof setTimeout> | null = null;
  let revealedEl: HTMLElement | null = null;
  let bookmarksRaw: {
    bookmarks: readonly Bookmark[];
    folders: readonly BookmarkFolder[];
    workspaceRoot: string;
    knownPaths?: ReadonlySet<string>;
  } | null = null;
  let pinnedBookmarksMode = false;
  let folderDrillDownMode = true;
  let currentBrowseDir = '';
  const browseHistory: string[] = [];
  const browseForward: string[] = [];
  function syncBookmarksPane() {
    if (!bookmarksPane || !bookmarksRaw) return;
    bookmarksPane.setData({
      bookmarks: bookmarksRaw.bookmarks,
      folders: bookmarksRaw.folders,
      workspaceRoot: bookmarksRaw.workspaceRoot,
      knownPaths: cachedTree.length > 0 ? collectKnownPaths(cachedTree) : (bookmarksRaw.knownPaths ?? collectKnownPaths(cachedTree)),
      pinnedMode: pinnedBookmarksMode,
      fileTree: cachedTree,
      activePath,
    });
  }
  /** Shown instead of the list until a tree has loaded, or when loading failed. */
  let statusText: string | null = 'Loading files…';
  let activePath = '';
  const expandedDirs = new Set<string>();
  const changesCollapsedDirs = new Set<string>();
  const shownHiddenDirs = new Set<string>();
  let userHiddenPaths = new Set<string>();
  const isPlumbingFile = (node: Pick<FileTreeNode, 'name' | 'kind'>): boolean =>
    node.kind === 'file' && (node.name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(node.name));
  const isNodeHidden = (node: Pick<FileTreeNode, 'name' | 'path' | 'hidden' | 'kind'>): boolean =>
    !isSpecPath(node.path) && (isHiddenTreeNode(node) || userHiddenPaths.has(node.path) || (folderDrillDownMode && isPlumbingFile(node)));
  function toggleHidePath(targetPath: string) {
    const clean = normalizePath(targetPath).replace(/\/+$/, '');
    if (!clean) return;
    const label = clean.split('/').pop() || clean;
    if (userHiddenPaths.has(clean)) {
      userHiddenPaths.delete(clean);
      host.showNotice?.(`Shown ${label} in view`);
    } else {
      userHiddenPaths.add(clean);
      host.showNotice?.(`Hidden ${label} from view`);
    }
    host.saveHiddenPaths?.(Array.from(userHiddenPaths));
    render();
  }
  const fileActivity = createFileActivityTracker();
  const fileActivityTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Lazy folders being read right now. */
  const lazyLoading = new Set<string>();
  /** Lazy folders already loaded by user expansion, preserved across background tree refreshes. */
  const loadedLazyDirs = new Map<string, FileTreeNode[]>();
  let isReloading = false;
  let isFiltering = false;
  let isIndexing = false;
  let lastIndexAnnouncement = '';
  function syncBusyBar() {
    const active = isReloading || isFiltering || isIndexing;
    searchBusyEl.hidden = !active;
    if (isFiltering) searchBusyEl.setAttribute('aria-label', 'Filtering files');
    else if (isIndexing) searchBusyEl.setAttribute('aria-label', 'Indexing workspace files');
    else searchBusyEl.setAttribute('aria-label', 'Loading files');
  }
  function setIndexStatus(message: string) {
    if (!indexStatusEl) return;
    if (!message) {
      indexStatusEl.textContent = '';
      return;
    }
    const next = message === lastIndexAnnouncement ? `${message}\u00A0` : message;
    lastIndexAnnouncement = message;
    indexStatusEl.textContent = next;
  }
  function preserveLoadedLazyDirs(nodes: FileTreeNode[]): void {
    if (loadedLazyDirs.size === 0) return;
    for (const node of nodes) {
      if (node.kind !== 'dir') continue;
      if (node.lazy && loadedLazyDirs.has(node.path)) {
        node.children = loadedLazyDirs.get(node.path)!;
        node.lazy = false;
      } else if (node.children?.length) {
        preserveLoadedLazyDirs(node.children);
      }
    }
  }
  const selection = new Set<string>();
  let changesOnly = false;
  let sortMode: 'name' | 'updated' = 'name';
  let commitInFlight = false;
  let discardInFlight = false;
  const gitChangesMap = new Map<string, GitWorkingChange>();
  const gitDirSet = new Set<string>();
  const fileMtimes = new Map<string, number>();
  let trackedGitRoots: string[] = [];
  let gitInstalled = true;
  let gitSetupState: GitSetupState | null = null;
  let gitSetupInFlight: Promise<GitSetupState | null> | null = null;
  let lastGitChangesKey = '';
  let gitChangesVersion = 0;
  let mtimesInFlight: Promise<void> | null = null;
  let changesSwitchSeq = 0;
  let cachedTreeMaxDepth = 0;
  let cachedTreeNodeCount = 0;
  let cachedDirPaths: string[] = [];
  let renderedMtimes = new Map<string, number>();
  let renderNow = Date.now();

  function updateTreeDerivedCaches() {
    cachedTreeMaxDepth = maxTreeDepth(cachedTree);
    cachedTreeNodeCount = countTreeNodes(cachedTree);
    cachedDirPaths = collectDirPaths(cachedTree);
  }

  function applyGitSetupState(state: GitSetupState | null | undefined) {
    if (!state) return;
    gitSetupState = state;
    gitInstalled = state.gitInstalled;
    trackedGitRoots = state.trackedRoots;
  }

  function refreshGitSetupState(): Promise<GitSetupState | null> {
    if (!host.getGitSetupState) return Promise.resolve(null);
    if (gitSetupInFlight) return gitSetupInFlight;
    const p = host
      .getGitSetupState()
      .then((state) => {
        applyGitSetupState(state);
        return state;
      })
      .catch(() => null)
      .finally(() => {
        if (gitSetupInFlight === p) gitSetupInFlight = null;
      });
    gitSetupInFlight = p;
    return p;
  }

  function isDirGitTracked(dirPath: string): boolean {
    return isInGitRepo(dirPath, { gitInstalled, trackedRoots: trackedGitRoots });
  }

  function conflictCount(): number {
    let n = 0;
    for (const c of gitChangesMap.values()) {
      if (c.status === 'conflicted') n++;
    }
    return n;
  }

  const collapsedRepos = new Set<string>();
  let gitRepoGroups: GitRepoChangeGroup[] = [];
  let commitRepoInFlight: string | null = null;
  let discardRepoInFlight: string | null = null;

  function isMultiRepoChanges(): boolean {
    return gitRepoGroups.length >= 2;
  }

  function syncChangesUi() {
    const count = gitChangesMap.size;
    const conflicts = conflictCount();
    const multiRepo = isMultiRepoChanges();
    changesCountEl.textContent = String(count);
    changesCountEl.dataset.zero = String(count === 0);
    allBtnEl.setAttribute('aria-pressed', String(!changesOnly));
    changesBtnEl.setAttribute('aria-pressed', String(changesOnly));
    changesBtnEl.title = changesOnly
      ? `Showing ${count} uncommitted ${count === 1 ? 'change' : 'changes'}`
      : `Show only uncommitted changes (${count})`;
    changesBarEl.hidden =
      !changesOnly ||
      count === 0 ||
      (!multiRepo && !host.commitAndPush && !host.discardChanges && !host.getFileMtimes && conflicts === 0);
    reposSummaryEl.hidden = !multiRepo;
    if (multiRepo) {
      reposSummaryEl.textContent = `${gitRepoGroups.length} repositories`;
    }
    commitPushBtnEl.hidden = multiRepo || conflicts > 0 || !host.commitAndPush;
    commitPushBtnEl.disabled = commitInFlight || discardInFlight || conflicts > 0;
    discardAllBtnEl.hidden = multiRepo || !host.discardChanges;
    discardAllBtnEl.disabled = commitInFlight || discardInFlight;
    discardAllBtnEl.setAttribute('aria-busy', String(discardInFlight && !discardRepoInFlight));
    conflictNoticeEl.hidden = multiRepo || conflicts === 0;
    if (!multiRepo && conflicts > 0) {
      const span = conflictNoticeEl.querySelector('span');
      if (span) span.textContent = `Resolve ${conflicts} ${conflicts === 1 ? 'conflict' : 'conflicts'} to commit`;
    }
  }

  function gitChangesKey(changes: readonly GitWorkingChange[]): string {
    if (changes.length === 0) return '';
    return changes
      .map((c) => `${c.path}\0${c.status}\0${c.staged ? '1' : '0'}\0${c.repoRoot ?? ''}\0${c.repoName ?? ''}`)
      .sort()
      .join('\n');
  }

  function applyGitChanges(changes: readonly GitWorkingChange[]) {
    const nextKey = gitChangesKey(changes);
    if (nextKey === lastGitChangesKey) return;
    lastGitChangesKey = nextKey;
    gitChangesVersion++;
    gitChangesMap.clear();
    gitDirSet.clear();
    for (const c of changes) {
      gitChangesMap.set(c.path, c);
      const parts = c.path.split('/');
      for (let i = 1; i < parts.length; i++) {
        gitDirSet.add(parts.slice(0, i).join('/'));
      }
    }
    gitRepoGroups = groupGitChangesByRepo(gitChangesMap.values());
    syncChangesUi();
    if (changesOnly) {
      host.onActivityChange?.();
      render();
      if (sortMode === 'updated') {
        refreshMtimesAndRender(false);
      }
    } else {
      updateActivityUi();
    }
  }

  function refreshMtimesAndRender(renderIfUnchanged = true) {
    if (!host.getFileMtimes) {
      if (changesOnly && renderIfUnchanged) render();
      return;
    }
    if (mtimesInFlight) return;
    const p = host
      .getFileMtimes()
      .then((map) => {
        let changed = false;
        let validCount = 0;
        const entries = Object.entries(map);
        for (const [path, t] of entries) {
          if (typeof t !== 'number' || !Number.isFinite(t)) continue;
          validCount++;
          if (fileMtimes.get(path) !== t) {
            changed = true;
          }
        }
        if (validCount !== fileMtimes.size) changed = true;
        if (changed) {
          fileMtimes.clear();
          for (const [path, t] of entries) {
            if (typeof t === 'number' && Number.isFinite(t)) fileMtimes.set(path, t);
          }
        }
        if (changesOnly && sortMode === 'updated' && (changed || (renderIfUnchanged && cachedTree.length > 0))) {
          render();
        }
      })
      .catch(() => {
        if (changesOnly && sortMode === 'updated' && renderIfUnchanged && cachedTree.length > 0) render();
      })
      .finally(() => {
        if (mtimesInFlight === p) mtimesInFlight = null;
      });
    mtimesInFlight = p;
  }

  allBtnEl.addEventListener('click', () => {
    specSection?.setFull(false);
    changesSwitchSeq++;
    if (!changesOnly) return;
    changesOnly = false;
    syncChangesUi();
    render();
  });

  function switchToChangesView() {
    changesOnly = true;
    syncChangesUi();
    render();
    if (sortMode === 'updated') {
      refreshMtimesAndRender(fileMtimes.size === 0);
    }
    if (host.getGitStatus) {
      void host.getGitStatus().then(applyGitChanges).catch(() => {});
    }
  }

  changesBtnEl.addEventListener('click', () => {
    specSection?.setFull(false);
    if (changesOnly) return;
    const seq = ++changesSwitchSeq;
    const needsSetupPrompt =
      Boolean(host.getGitSetupState) &&
      gitChangesMap.size === 0 &&
      (!gitSetupState ||
        !gitSetupState.gitInstalled ||
        (gitSetupState.untrackedFolders.length > 0 && !gitSetupState.dontAskAgain));

    if (!needsSetupPrompt) {
      switchToChangesView();
      return;
    }

    void (async () => {
      const state = gitSetupState ?? (await refreshGitSetupState());
      if (seq !== changesSwitchSeq || changesOnly) return;
      if (state && !state.gitInstalled) {
        await showConfirmDialog(el, {
          title: 'Version tracking needs Git',
          message:
            'Git is not installed on this computer yet. Install Git to track document changes and keep version history.',
          buttons: [{ id: 'ok', label: 'OK', primary: true }],
        });
        return;
      }
      if (state && state.untrackedFolders.length > 0 && !state.dontAskAgain) {
        const choice = await showGitSetupDialog(el, state.untrackedFolders);
        if (seq !== changesSwitchSeq || changesOnly) return;
        if (choice.confirmed && choice.selectedPaths.length > 0 && host.initGitFolders) {
          const initRes = await host.initGitFolders(choice.selectedPaths, choice.dontAskAgain);
          if (initRes.error) host.showNotice?.(initRes.error);
          await refreshGitSetupState();
        } else if (choice.dontAskAgain) {
          if (gitSetupState) gitSetupState = { ...gitSetupState, dontAskAgain: true };
          void host.setGitSetupDontAsk?.(true);
        }
      }
      if (seq !== changesSwitchSeq || changesOnly) return;
      switchToChangesView();
    })();
  });

  sortBtnEl.addEventListener('click', () => {
    sortMode = sortMode === 'updated' ? 'name' : 'updated';
    sortBtnEl.setAttribute('aria-pressed', String(sortMode === 'updated'));
    sortBtnEl.title = sortMode === 'updated' ? 'Ordered by updated time (click for name order)' : 'Order by updated time';
    host.saveFileSort?.(sortMode);
    if (sortMode === 'updated') {
      if (fileMtimes.size > 0) {
        render();
        refreshMtimesAndRender(false);
      } else {
        refreshMtimesAndRender(true);
      }
    } else {
      render();
    }
  });

  function fallbackCommitMessage(repoRoot?: string): string {
    const paths = repoRoot
      ? Array.from(gitChangesMap.values())
          .filter((c) => (c.repoRoot ?? '') === repoRoot)
          .map((c) => c.path)
      : Array.from(gitChangesMap.keys());
    if (paths.length === 0) return 'Update specs';
    if (paths.length === 1) {
      const name = paths[0].split('/').pop() || paths[0];
      return `Update ${name}`;
    }
    return `Update ${paths.length} files`;
  }

  function runCommitAndPush(repoRoot?: string, repoName?: string) {
    if (!host.commitAndPush || commitInFlight || discardInFlight) return;
    commitInFlight = true;
    commitRepoInFlight = repoRoot ?? null;
    syncChangesUi();
    if (isMultiRepoChanges()) render();
    const labelEl = !repoRoot ? commitPushBtnEl.querySelector('span') : null;
    if (labelEl) labelEl.textContent = 'Preparing…';
    const changeCount = repoRoot
      ? (gitRepoGroups.find((g) => g.repoRoot === repoRoot)?.totalCount ?? gitChangesMap.size)
      : gitChangesMap.size;
    void (async () => {
      try {
        let initialMessage = fallbackCommitMessage(repoRoot);
        if (host.suggestCommitMessage) {
          const suggested = await host.suggestCommitMessage(repoRoot).catch(() => null);
          if (suggested?.error) {
            host.showNotice?.(suggested.error);
            return;
          }
          if (suggested?.message?.trim()) {
            initialMessage = suggested.message.trim();
          }
        }
        const message = await showCommitDialog(el, {
          initialMessage,
          changeCount,
          repoName,
        });
        if (!message) return;
        if (labelEl) labelEl.textContent = 'Committing…';
        const res = await host.commitAndPush!({ message, ...(repoRoot ? { repoRoot } : {}) });
        const scopeSuffix = repoName ? ` (${repoName})` : '';
        if (res.committed && res.pushed) {
          host.showNotice?.(`Committed & pushed${scopeSuffix}${res.message ? `: ${res.message}` : ''}`);
          if (host.getGitStatus) void host.getGitStatus().then(applyGitChanges).catch(() => {});
        } else if (res.committed && res.noRemote) {
          host.showNotice?.(
            `Saved version locally${scopeSuffix}${res.message ? `: ${res.message}` : ''} (no remote connected)`
          );
          if (host.getGitStatus) void host.getGitStatus().then(applyGitChanges).catch(() => {});
        } else if (res.committed && !res.pushed) {
          host.showNotice?.(`Committed locally${scopeSuffix}, push failed: ${res.error ?? 'unknown error'}`);
          if (host.getGitStatus) void host.getGitStatus().then(applyGitChanges).catch(() => {});
        } else if (res.error) {
          host.showNotice?.(res.error);
        }
      } catch (err) {
        host.showNotice?.(`Commit & Push failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        commitInFlight = false;
        commitRepoInFlight = null;
        syncChangesUi();
        if (labelEl) labelEl.textContent = 'Commit & Push';
        if (isMultiRepoChanges() && changesOnly) render();
      }
    })();
  }

  commitPushBtnEl.addEventListener('click', () => {
    const singleRepo = gitRepoGroups.length === 1 && gitRepoGroups[0].repoRoot ? gitRepoGroups[0].repoRoot : undefined;
    runCommitAndPush(singleRepo);
  });

  function runDiscardChanges(targetPath?: string, repoRoot?: string, repoName?: string) {
    if (!host.discardChanges || discardInFlight || commitInFlight) return;
    discardInFlight = true;
    discardRepoInFlight = repoRoot ?? null;
    syncChangesUi();
    if (isMultiRepoChanges()) render();
    void host
      .discardChanges(targetPath, repoRoot)
      .then((res) => {
        if (res.discarded) {
          host.showNotice?.(
            targetPath
              ? `Discarded changes in ${targetPath}`
              : repoName
                ? `Discarded all uncommitted changes in ${repoName}`
                : 'Discarded all uncommitted changes'
          );
          if (host.getGitStatus) void host.getGitStatus().then(applyGitChanges).catch(() => {});
          void reload();
        } else if (res.error) {
          host.showNotice?.(res.error);
        }
      })
      .catch((err) => {
        host.showNotice?.(`Discard failed: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        discardInFlight = false;
        discardRepoInFlight = null;
        syncChangesUi();
        if (isMultiRepoChanges() && changesOnly) render();
      });
  }

  discardAllBtnEl.addEventListener('click', () => {
    const singleRepo = gitRepoGroups.length === 1 && gitRepoGroups[0].repoRoot ? gitRepoGroups[0].repoRoot : undefined;
    runDiscardChanges(undefined, singleRepo);
  });

  if (host.getGitSetupState) void refreshGitSetupState();
  if (host.getGitStatus) {
    void host.getGitStatus().then(applyGitChanges).catch(() => {});
  }
  host.onGitStatusChanged?.((changes) => applyGitChanges(changes));

  // ---- change markers -------------------------------------------------------

  /** Row class and marker for a file-list row (file or folder). */
  function fileActivityMarker(path: string, isDir: boolean): { cls: string; html: string; kindKey: string } {
    if (isDir) {
      // Inside a git repo, git is the single source of truth for change dots (matches the Changes tab).
      const activity = isDirGitTracked(path) ? null : fileActivity.stateUnder(path);
      if (gitDirSet.has(path)) {
        const marker = changeMarkerHtml(true, { updating: activity?.updating ?? false });
        return { ...marker, kindKey: 'folder' };
      }
      const marker = changeMarkerHtml(true, activity);
      return { ...marker, kindKey: marker.html ? 'folder' : '' };
    }
    const change = changeOf(path);
    return { ...changeMarkerHtml(false, change), kindKey: change?.kind ?? '' };
  }

  function changeOf(path: string): FileChangeState | null {
    return fileChangeState(fileActivity.stateOf(path), gitChangesMap.get(path), isDirGitTracked(parentDir(path)));
  }

  /** Syncs activity markers in place on visible rows. */
  function updateActivityUi() {
    host.onActivityChange?.();
    [treeEl, splitTreeEl, ...(specSection ? [specSection.treeEl] : [])]
      .flatMap((pane) =>
        Array.from(
          pane.querySelectorAll<HTMLElement>(
            '.sb-tree-item[data-open-path], .sb-tree-dir[data-toggle-dir], .sb-tree-item[data-dismiss-deleted]'
          )
        )
      )
      .forEach((node) => {
        const isSpec = node.dataset.specKey !== undefined;
        if (isSpec && (node.dataset.specPath === undefined || node.dataset.specDir !== undefined)) return;
        const isDir = !isSpec && node.dataset.toggleDir !== undefined;
        const path = node.dataset.specPath ?? node.dataset.toggleDir ?? node.dataset.openPath ?? node.dataset.dismissDeleted ?? '';
        const marker = fileActivityMarker(path, isDir);
        const wantChange = marker.cls.includes('has-change');
        const wantUpdating = marker.cls.includes('is-updating');
        const hadUpdating = node.classList.contains('is-updating');
        if (node.classList.contains('has-change') !== wantChange) node.classList.toggle('has-change', wantChange);
        if (hadUpdating !== wantUpdating) node.classList.toggle('is-updating', wantUpdating);
        if (!isDir) {
          const wantGitDeleted = gitChangesMap.get(path)?.status === 'deleted';
          if (node.classList.contains('is-git-deleted') !== wantGitDeleted) {
            node.classList.toggle('is-git-deleted', wantGitDeleted);
          }
        }
        const badges = node.querySelector<HTMLElement>(':scope > .sb-tree-badges');
        const existingChange = badges?.querySelector<HTMLElement>(':scope > .sb-tree-change') ?? null;
        const existingKind = existingChange?.dataset.kind ?? '';
        if (existingKind === marker.kindKey && hadUpdating === wantUpdating) {
          return;
        }
        if (isSpec) drawnSpecs = null;
        existingChange?.remove();
        if (marker.html) {
          let targetBadges = badges;
          if (!targetBadges) {
            node.insertAdjacentHTML('beforeend', '<span class="sb-tree-badges"></span>');
            targetBadges = node.querySelector<HTMLElement>(':scope > .sb-tree-badges');
          }
          targetBadges?.insertAdjacentHTML('beforeend', marker.html);
        } else if (badges && !badges.firstElementChild) {
          badges.remove();
        }
      });
  }

  let treeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  /** New or deleted files change the tree itself: reload it (debounced for bursts). */
  function scheduleTreeRefresh() {
    if (treeRefreshTimer) clearTimeout(treeRefreshTimer);
    treeRefreshTimer = setTimeout(() => {
      treeRefreshTimer = null;
      void reload();
    }, 300);
  }

  const affectsVisibleTree = (changedDirs: readonly string[]) =>
    doesChangeAffectVisibleTree(changedDirs, expandedDirs, activeFilterQuery());

  function recordActivity(path: string, kind: FileActivityKind = 'changed', ageMs = 0) {
    noteSpecChanges([{ path, kind }]);
    fileActivity.record(path, activePath, kind, Date.now() - ageMs);
    if (kind !== 'changed') {
      const parentDir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (affectsVisibleTree([parentDir])) scheduleTreeRefresh();
    }
    updateActivityUi();
    if (ageMs >= UPDATING_WINDOW_MS) return;
    clearTimeout(fileActivityTimers.get(path));
    fileActivityTimers.set(
      path,
      setTimeout(() => {
        fileActivityTimers.delete(path);
        updateActivityUi();
      }, UPDATING_WINDOW_MS + 50 - ageMs)
    );
  }

  function recordActivityBatch(
    events: readonly { path: string; kind: FileActivityKind }[],
    changedDirs: readonly string[]
  ) {
    noteSpecChanges(events);
    const now = Date.now();
    for (const ev of events) {
      fileActivity.record(ev.path, activePath, ev.kind, now);
      clearTimeout(fileActivityTimers.get(ev.path));
      fileActivityTimers.set(
        ev.path,
        setTimeout(() => {
          fileActivityTimers.delete(ev.path);
          updateActivityUi();
        }, UPDATING_WINDOW_MS + 50)
      );
    }
    if (events.length > 0) updateActivityUi();
    if (changedDirs.length > 0 && affectsVisibleTree(changedDirs)) {
      scheduleTreeRefresh();
    }
  }

  // ---- rendering --------------------------------------------------------------

  function isDrillDownActive(): boolean {
    return folderDrillDownMode && !changesOnly && !activeFilterQuery();
  }

  let lastCollapsedDirs: string[] = [];

  function activeCollapseDirPaths(): string[] {
    if (!isDrillDownActive() || !currentBrowseDir) return cachedDirPaths;
    const prefix = `${currentBrowseDir}/`;
    return cachedDirPaths.filter((d) => d.startsWith(prefix));
  }

  function restorableCollapsedDirs(scopeDirs: readonly string[]): string[] {
    if (lastCollapsedDirs.length === 0) return [];
    const allowed = new Set(scopeDirs);
    return lastCollapsedDirs.filter((d) => allowed.has(d));
  }

  function updateCollapseAllButton() {
    const dirs = activeCollapseDirPaths();
    const anyExpanded = dirs.some((d) => expandedDirs.has(d));
    const canRestore = !anyExpanded && restorableCollapsedDirs(dirs).length > 0;
    collapseAllBtnEl.innerHTML = iconSvg(canRestore ? 'expand-all' : 'collapse-all', 14);
    collapseAllBtnEl.disabled = !anyExpanded && !canRestore;
    collapseAllBtnEl.title = canRestore ? 'Restore previously opened folders' : 'Collapse all folders';
    collapseAllBtnEl.setAttribute('aria-label', collapseAllBtnEl.title);
  }

  // ---- frozen folder rows ---------------------------------------------------
  // The parent folders of the rows at the top stay frozen above them as real rows at their own
  // indent, so the guide lines run up into them. Up to 40% of the list's height; past that the
  // folders just below the top one fold into a "more folders" row (click to show them all).

  const STICKY_ROW = 22;
  let stickyAll = false;
  let lastStickyKey = '';
  const rowPath = (row: HTMLElement) =>
    row.dataset.toggleDir ??
    row.dataset.openPath ??
    row.dataset.dismissDeleted ??
    (row.dataset.toggleHidden !== undefined
      ? row.dataset.toggleHidden
        ? `${row.dataset.toggleHidden}/(hidden)`
        : ''
      : '');
  const parentsOf = (path: string) => {
    const parts = path.split('/');
    return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
  };

  function getDrillBarHeight(): number {
    const drillBar = treeEl.querySelector<HTMLElement>('.sb-fb-drill-bar');
    return drillBar ? drillBar.offsetHeight : 0;
  }

  function hideSticky() {
    if (stickyEl.hidden) return;
    stickyEl.hidden = true;
    stickyEl.style.top = '';
    stickyInnerEl.innerHTML = '';
    lastStickyKey = '';
    const drillOffset = getDrillBarHeight();
    treeEl.style.scrollPaddingTop = drillOffset > 0 ? `${drillOffset + 4}px` : '';
  }

  function computeScrolledDir(container: HTMLElement): string {
    if (container.scrollTop <= 0) return '';
    const rowEls = Array.from(container.querySelectorAll<HTMLElement>('.sb-tree-item'));
    if (!rowEls.length) return '';
    const drillBar = container.querySelector<HTMLElement>('.sb-fb-drill-bar');
    const drillOffset = drillBar ? drillBar.offsetHeight : 0;
    const viewTop = container.getBoundingClientRect().top + drillOffset;
    const dirEls = new Map<string, HTMLElement>();
    container.querySelectorAll<HTMLElement>('.sb-tree-dir').forEach((d) => dirEls.set(d.dataset.toggleDir ?? '', d));
    const visibleParentsOf = (path: string) => parentsOf(path).filter((p) => dirEls.has(p));
    let lo = 0;
    let hi = rowEls.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rowEls[mid].getBoundingClientRect().bottom > viewTop + 1) hi = mid;
      else lo = mid + 1;
    }
    const topRow = rowEls[lo];
    if (!topRow) return '';
    const chain = stickyChain(
      visibleParentsOf(rowPath(topRow)).map((path) => {
        const d = dirEls.get(path);
        return {
          path,
          top: d ? d.getBoundingClientRect().top : Number.POSITIVE_INFINITY,
        };
      }),
      viewTop,
      STICKY_ROW
    );
    return chain.length > 0 ? chain[chain.length - 1] : '';
  }

  let lastMainScrollCrumb = '';
  let lastSplitScrollCrumb = '';

  function syncScrollBreadcrumb(container: HTMLElement, baseDir: string, canGoBack: boolean, isSplitPane: boolean) {
    const drillBar = container.querySelector<HTMLElement>('.sb-fb-drill-bar');
    if (!drillBar) return;
    const scrolledDir = computeScrolledDir(container);
    const displayDir = scrolledDir || baseDir;
    const prev = isSplitPane ? lastSplitScrollCrumb : lastMainScrollCrumb;
    if (displayDir === prev) return;
    if (isSplitPane) lastSplitScrollCrumb = displayDir;
    else lastMainScrollCrumb = displayDir;
    const nextHtml = renderDrillBarHtml({
      dir: displayDir,
      canGoBack,
      isSplitPane,
      setCrumbsBuild: (fn) => {
        if (isSplitPane) splitCrumbsBuild = fn;
        else drillCrumbsBuild = fn;
      },
      setSegmentCount: (n) => {
        if (isSplitPane) splitSegmentCount = n;
        else drillSegmentCount = n;
      },
    });
    drillBar.outerHTML = nextHtml;
    if (isSplitPane) fitSplitCrumbs();
    else fitDrillCrumbs();
    const updatedBar = container.querySelector<HTMLElement>('.sb-fb-drill-bar');
    if (updatedBar) {
      container.style.scrollPaddingTop = updatedBar.offsetHeight > 0 ? `${updatedBar.offsetHeight + 4}px` : '';
    }
  }

  function updateSticky() {
    hideSticky();
    syncScrollBreadcrumb(
      treeEl,
      currentBrowseDir,
      Boolean(currentBrowseDir) || browseHistory.length > 0,
      false
    );
  }

  function updateSplitBreadcrumb() {
    if (splitBrowseDir === null) return;
    syncScrollBreadcrumb(
      splitTreeEl,
      splitBrowseDir,
      Boolean(splitBrowseDir) || splitBrowseHistory.length > 0,
      true
    );
  }

  stickyEl.addEventListener('click', (e) => {
    if (handleCopyMdClick(e)) return;
    const row = (e.target as HTMLElement).closest('.sb-tree-item') as HTMLElement | null;
    if (!row) return;
    if (row.dataset.stickyMore) {
      stickyAll = true;
      lastStickyKey = '';
      updateSticky();
      return;
    }
    const target = row.dataset.stickyDir ? findDirEl(row.dataset.stickyDir) : undefined;
    if (!target) return;
    // Scroll so the folder's own row sits where its frozen copy is (below the drill bar).
    const index = Array.from(stickyInnerEl.children).indexOf(row);
    const drillOffset = getDrillBarHeight();
    treeEl.scrollTop += target.getBoundingClientRect().top - (treeEl.getBoundingClientRect().top + drillOffset + index * STICKY_ROW);
  });

  /** Trailing badges stay pinned to the right edge of the visible pane when the list scrolls sideways. */
  function badgesHtml(inner: string): string {
    return inner ? `<span class="sb-tree-badges">${groupNoteSlot(inner)}</span>` : '';
  }

  /** Hover-only action buttons float over the right edge so row labels never shift or re-truncate on hover. */
  function hoverActionsHtml(inner: string): string {
    return inner ? `<span class="sb-tree-hover-actions">${inner}</span>` : '';
  }

  function reviewCountHtml(path: string, isDir: boolean): string {
    let n = 0;
    if (isDir) {
      const prefix = `${path}/`;
      for (const [p, c] of review.counts) if (p === path || p.startsWith(prefix)) n += c;
    } else {
      n = review.counts.get(path) ?? 0;
    }
    return reviewCountPillHtml(n);
  }

  function reviewAddBtnHtml(path: string, isDir = false): string {
    if (!review.active || !host.onAddFileNote) return '';
    // Mouse affordance only; keyboard users press N on the focused row.
    const target = isDir ? 'folder' : 'file';
    return `<button class="sb-tree-note-btn sb-icon-btn is-sm" type="button" tabindex="-1" aria-hidden="true" data-add-file-note="${escapeHtml(path)}" title="Add a note on this ${target}">${iconSvg('comment', 12)}</button>`;
  }

  function copyPathBtnHtml(path: string, isDir = false): string {
    // Review mode has its own row button (add a note); one button per row is enough.
    if (review.active) return '';
    const target = isDir ? 'folder' : 'file';
    return `<button class="sb-tree-copy-btn sb-icon-btn is-sm" type="button" tabindex="-1" aria-hidden="true" data-copy-md-path="${escapeHtml(path)}" title="Cite to AI: copy a Markdown link to this ${target}">${iconSvg('cite', 12)}</button>`;
  }

  function discardBtnHtml(path: string, isDir = false): string {
    if (!changesOnly || !host.discardChanges) return '';
    const hasChange = isDir ? gitDirSet.has(path) : gitChangesMap.has(path);
    if (!hasChange) return '';
    const target = isDir ? 'folder' : 'file';
    return `<button class="sb-tree-discard-btn sb-icon-btn is-sm" type="button" tabindex="-1" aria-hidden="true" data-discard-path="${escapeHtml(path)}" title="Discard changes in this ${target}" aria-label="Discard changes in this ${target}">${iconSvg('undo', 12)}</button>`;
  }

  /** Selection and drag attributes for a file or folder row (file management only). */
  function manageAttrs(path: string): { cls: string; attrs: string } {
    if (!host.fileOp) return { cls: '', attrs: '' };
    const sel = selection.has(path);
    return { cls: sel ? ' is-selected' : '', attrs: ` draggable="true" aria-selected="${String(sel)}"` };
  }

  /** Depth of the deepest row drawn by the last `renderTree` (sets the indent step). */
  let renderedMaxDepth = 0;

  function rowTimeMeta(n: FileTreeNode): { badgeHtml: string; titleText: string } {
    if (!changesOnly || sortMode !== 'updated') return { badgeHtml: '', titleText: '' };
    const mtime = renderedMtimes.get(n.path) ?? fileMtimes.get(n.path) ?? n.mtimeMs ?? 0;
    if (!Number.isFinite(mtime) || mtime <= 0) return { badgeHtml: '', titleText: '' };
    const compact = n.kind === 'file' ? formatCompactMtime(mtime, renderNow) : '';
    const full = new Date(mtime).toLocaleString();
    return {
      badgeHtml: compact ? `<span class="sb-tree-mtime" aria-hidden="true">${escapeHtml(compact)}</span>` : '',
      titleText: `Updated ${full}`,
    };
  }

  function rowTitleAttr(parts: string[]): string {
    const joined = parts.filter(Boolean).join(' · ');
    return joined ? ` title="${escapeHtml(joined)}"` : '';
  }

  const renderedDirNodes = new Map<string, { node: FileTreeNode; depth: number }>();

  /** Folder rows drawn in the split pane (depths are relative to its folder). */
  const splitDirNodes = new Map<string, { node: FileTreeNode; depth: number }>();
  /** Where the rows being built go. Only the main list shows the Changes tree. */
  let renderPane: 'main' | 'split' | 'specs' = 'main';

  function renderFor<T>(pane: 'split' | 'specs', build: () => T): T {
    renderPane = pane;
    try {
      return build();
    } finally {
      renderPane = 'main';
    }
  }

  /** One row of the Specs tree: a file list row with an ID, a count, and its own click target. */
  function specRowHtml(n: FileTreeNode, spec: SpecRow, depth: number, cls: string, attrs: string, leadHtml: string, filter: string): string {
    const file = spec.target && !spec.target.isDir ? spec.target.path : '';
    const marker = file ? fileActivityMarker(file, false) : { cls: '', html: '' };
    const actions = spec.target ? hoverActionsHtml(copyPathBtnHtml(spec.target.path, spec.target.isDir)) : '';
    const notes = file ? reviewCountHtml(file, false) + reviewAddBtnHtml(file) : '';
    const current = cls.split(' ').includes('active') ? ' aria-current="page"' : '';
    return `<div class="sb-tree-item ${cls}${marker.cls}" role="button" tabindex="0"${current}${rowTitleAttr([spec.title])}${attrs}${specRowAttrs(spec)} style="--sb-depth:${depth}">${leadHtml}<span class="sb-tree-item-label">${treeLabelHtml(n.name, filter || undefined)}</span>${badgesHtml(actions + notes + marker.html)}</div>`;
  }

  function renderTreeNode(
    n: FileTreeNode,
    filter: string,
    depth: number,
    _omitSpacer = false,
    activeParentDir = activeRowDir(),
    matchedDirs?: ReadonlySet<string>
  ): string {
    const q = filter.trim();
    if (n.kind === 'dir') {
      renderedMaxDepth = Math.max(renderedMaxDepth, depth);
      if (renderPane !== 'specs') (renderPane === 'split' ? splitDirNodes : renderedDirNodes).set(n.path, { node: n, depth });
      const inChangesTree = changesOnly && renderPane === 'main';
      let isCollapsed: boolean;
      let childrenHtml = '';
      let isDirMatched = false;
      if (q) {
        const hasFilteredChildren = (n.children?.length ?? 0) > 0;
        isDirMatched = matchedDirs ? matchedDirs.has(n.path) : false;
        isCollapsed = hasFilteredChildren
          ? searchCollapsedDirs.has(n.path)
          : !searchExpandedDirs.has(n.path);
        if (!isCollapsed) {
          if (hasFilteredChildren) {
            childrenHtml = renderTree(n.children ?? [], filter, depth + 1, n.path, activeParentDir, matchedDirs);
          } else {
            const realDir = findDirNode(cachedTree, n.path);
            if (realDir?.lazy) loadLazyDir(n.path);
            childrenHtml = renderTree(realDir?.children ?? [], '', depth + 1, n.path, activeParentDir);
          }
        }
      } else {
        isCollapsed = inChangesTree
          ? changesCollapsedDirs.has(n.path)
          : isTreeDirCollapsed(n.path, expandedDirs, '');
        // Rows under closed folders are never shown: skip building them (big trees redraw fast).
        if (!isCollapsed && n.lazy && !inChangesTree) loadLazyDir(n.path);
        childrenHtml = isCollapsed ? '' : renderTree(n.children ?? [], '', depth + 1, n.path, activeParentDir);
      }
      const isActiveParent = Boolean(activeParentDir) && n.path === activeParentDir;
      // Every folder on the open file's path keeps its guide line visible (others show on hover).
      const isActiveAncestor = Boolean(activeParentDir) && activeParentDir.startsWith(`${n.path}/`);
      const activeParentCls = isActiveParent ? ' is-active-parent' : isActiveAncestor ? ' is-active-ancestor' : '';
      const spec = specOf(n);
      const folderIcon = spec
        ? specRowLeadHtml(spec, !isCollapsed)
        : `<span class="sb-tree-type-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(isCollapsed ? 'folder' : 'folder-open', TREE_ICON)}</span>`;
      const symlinkCls = n.symlink ? ' is-symlink' : '';
      const symlinkIcon = n.symlink
        ? `<span class="sb-tree-symlink-icon" aria-hidden="true">${iconSvg('link', 11)}</span>`
        : '';
      if (spec) {
        const wrap = isCollapsed
          ? ''
          : `<div class="sb-tree-children" data-dir-children="${escapeHtml(n.path)}" style="--sb-depth:${depth}">${childrenHtml}</div>`;
        const cls = `${activeParentCls}${isSpecRowActive(spec) ? ' active' : ''}`;
        return `${specRowHtml(n, spec, depth, `sb-tree-dir${cls}`, ` aria-expanded="${String(!isCollapsed)}" data-toggle-dir="${escapeHtml(n.path)}"`, folderIcon, isDirMatched ? filter : '')}${wrap}`;
      }
      const dirMarker = fileActivityMarker(n.path, true);
      const timeMeta = rowTimeMeta(n);
      const childrenWrap = isCollapsed
        ? ''
        : `<div class="sb-tree-children" data-dir-children="${escapeHtml(n.path)}" style="--sb-depth:${depth}">${childrenHtml}</div>`;
      const dirManage = manageAttrs(n.path);
      const dirTitle = rowTitleAttr([
        n.symlink ? 'Symbolic link folder' : '',
        timeMeta.titleText,
        review.active && host.onAddFileNote ? 'Press N to add a note on this folder' : '',
      ]);
      const dirHoverActions = hoverActionsHtml(discardBtnHtml(n.path, true) + copyPathBtnHtml(n.path, true));
      const rootAttr = n.workspaceRoot ? ' data-workspace-root="1"' : '';
      return `<div class="sb-tree-item sb-tree-dir${activeParentCls}${symlinkCls}${dirMarker.cls}${dirManage.cls}" role="button" tabindex="0" aria-expanded="${String(!isCollapsed)}"${dirTitle}${dirManage.attrs} data-toggle-dir="${escapeHtml(n.path)}"${rootAttr} style="--sb-depth:${depth}">${folderIcon}<span class="sb-tree-item-label">${treeLabelHtml(n.name, isDirMatched ? filter : undefined)}</span>${symlinkIcon}${badgesHtml(timeMeta.badgeHtml + dirHoverActions + reviewCountHtml(n.path, true) + reviewAddBtnHtml(n.path, true) + dirMarker.html)}</div>${childrenWrap}`;
    }
    renderedMaxDepth = Math.max(renderedMaxDepth, depth);
    const spec = specOf(n);
    if (spec) {
      return specRowHtml(n, spec, depth, isSpecRowActive(spec) ? 'active' : '', ` data-open-path="${escapeHtml(n.path)}"`, specRowLeadHtml(spec, null), filter);
    }
    const isActive = n.path === activePath;
    const activeCls = isActive ? ' active' : '';
    const marker = fileActivityMarker(n.path, false);
    const gitDeletedCls = gitChangesMap.get(n.path)?.status === 'deleted' ? ' is-git-deleted' : '';
    if (changesOnly && fileActivity.stateOf(n.path)?.kind === 'deleted') {
      // Ghost row: only shown in Changes only mode.
      const ghostIcon = treeFileIconHtml(n.path);
      return `<div class="sb-tree-item is-deleted${marker.cls}" role="button" tabindex="0" data-dismiss-deleted="${escapeHtml(n.path)}" title="Deleted outside the browser. Click to dismiss." style="--sb-depth:${depth}">${ghostIcon}<span class="sb-tree-item-label">${treeLabelHtml(n.name, filter)}</span>${badgesHtml(marker.html)}</div>`;
    }
    const ariaCurrent = isActive ? ' aria-current="page"' : '';
    const fileIcon = treeFileIconHtml(n.path);
    const symlinkCls = n.symlink ? ' is-symlink' : '';
    const symlinkIcon = n.symlink
      ? `<span class="sb-tree-symlink-icon" aria-hidden="true">${iconSvg('link', 11)}</span>`
      : '';
    const timeMeta = rowTimeMeta(n);
    const fileTitle = rowTitleAttr([
      n.symlink ? 'Symbolic link file' : '',
      timeMeta.titleText,
      review.active && host.onAddFileNote ? 'Press N to add a note on this whole file' : '',
    ]);
    const fileManage = manageAttrs(n.path);
    const fileHoverActions = hoverActionsHtml(discardBtnHtml(n.path, false) + copyPathBtnHtml(n.path));
    return `<div class="sb-tree-item${activeCls}${symlinkCls}${gitDeletedCls}${marker.cls}${fileManage.cls}" role="button" tabindex="0"${ariaCurrent}${fileTitle}${fileManage.attrs} data-open-path="${escapeHtml(n.path)}" style="--sb-depth:${depth}">${fileIcon}<span class="sb-tree-item-label">${treeLabelHtml(n.name, filter)}</span>${symlinkIcon}${badgesHtml(timeMeta.badgeHtml + fileHoverActions + reviewCountHtml(n.path, false) + reviewAddBtnHtml(n.path) + marker.html)}</div>`;
  }

  function renderTree(
    nodes: FileTreeNode[],
    filter: string,
    depth = 0,
    parentPath = '',
    activeParentDir = activeRowDir(),
    matchedDirs?: ReadonlySet<string>
  ): string {
    const q = filter.trim();
    if (q || (changesOnly && renderPane === 'main')) {
      return nodes.map((n) => renderTreeNode(n, filter, depth, false, activeParentDir, matchedDirs)).join('');
    }
    const visible: FileTreeNode[] = [];
    const hidden: FileTreeNode[] = [];
    for (const n of nodes) {
      if (isNodeHidden(n)) hidden.push(n);
      else visible.push(n);
    }
    const visibleHtml = visible.map((n) => renderTreeNode(n, filter, depth, false, activeParentDir, matchedDirs)).join('');
    if (!hidden.length) return visibleHtml;
    const isHiddenShown = (renderPane === 'split' ? splitShownHiddenDirs : shownHiddenDirs).has(parentPath);
    const toggleHtml = `<div class="sb-tree-item sb-tree-hidden-toggle" role="button" tabindex="0" aria-expanded="${String(isHiddenShown)}" data-toggle-hidden="${escapeHtml(parentPath)}" style="--sb-depth:${depth}">${treeChevronHtml(isHiddenShown)}<span class="sb-tree-item-label">${treeLabelHtml('(show hidden)')}</span></div>`;
    if (!isHiddenShown) return visibleHtml + toggleHtml;
    const hiddenHtml = hidden.map((n) => renderTreeNode(n, filter, depth + 1, false, activeParentDir, matchedDirs)).join('');
    return `${visibleHtml}${toggleHtml}<div class="sb-tree-children sb-tree-hidden-children" data-hidden-children="${escapeHtml(parentPath)}" style="--sb-depth:${depth}">${hiddenHtml}</div>`;
  }

  function findDirEl(dirPath: string, pane: HTMLElement = treeEl): HTMLElement | undefined {
    return Array.from(pane.querySelectorAll<HTMLElement>('.sb-tree-dir')).find(
      (node) => node.dataset.toggleDir === dirPath
    );
  }

  // ---- deep trees: indent step, 2-line middle truncation, hover tooltip ------

  let indentStep = 16;
  let appliedIndentStep = -1;
  let lastIndentClientWidth = -1;
  let lastIndentMaxDepth = -1;
  let lastTruncationWidth = -1;
  let lastTruncationSingleLine = false;

  /** One indent step for the whole tree; rows, frozen rows and guides read it from `--sb-indent`. */
  function applyIndent() {
    const width = treeEl.clientWidth;
    if (width === lastIndentClientWidth && renderedMaxDepth === lastIndentMaxDepth) return;
    lastIndentClientWidth = width;
    lastIndentMaxDepth = renderedMaxDepth;
    indentStep = treeIndentStep(renderedMaxDepth, width);
    if (indentStep !== appliedIndentStep) {
      appliedIndentStep = indentStep;
      treeWrapEl.style.setProperty('--sb-indent', `${indentStep}px`);
    }
  }

  function isLabelOverflowing(head: HTMLElement): boolean {
    return (
      (head.clientHeight > 0 && head.scrollHeight > head.clientHeight + 1) ||
      (head.clientWidth > 0 && head.scrollWidth > head.clientWidth + 1)
    );
  }

  function syncRowNativeTitle(row: HTMLElement, truncatedName: string | null) {
    if (row.dataset.baseTitle === undefined) {
      row.dataset.baseTitle = row.getAttribute?.('title') ?? '';
    }
    const base = row.dataset.baseTitle;
    const next = truncatedName ? (base ? `${truncatedName} · ${base}` : truncatedName) : base;
    if (next) row.setAttribute?.('title', next);
    else row.removeAttribute?.('title');
  }

  let truncationJobId = 0;
  const truncationBatchTimers = new Set<ReturnType<typeof setTimeout>>();

  function clearDeferredTruncation() {
    truncationJobId++;
    for (const timer of truncationBatchTimers) clearTimeout(timer);
    truncationBatchTimers.clear();
  }

  /**
   * Names wrap up to 2 lines in CSS. If a name still overflows 2 lines, render a
   * middle-truncated view (`.sb-label-mid`) while keeping the full text in
   * `.sb-label-head` for screen readers, copy, find-in-page, and native tooltips.
   * In single-line mode, CSS truncates the end with ellipsis instead of middle truncation.
   * Uses batched read/write wavefront passes to avoid per-row forced synchronous reflows.
   */
  function syncMiddleTruncation(scopeEl: HTMLElement = treeEl) {
    const query = activeFilterQuery();
    const singleLine = treeWrapEl.classList.contains('is-single-line');
    if (scopeEl === treeEl) {
      clearDeferredTruncation();
      lastTruncationWidth = treeEl.clientWidth;
      lastTruncationSingleLine = singleLine;
    }
    const rows = scopeEl.querySelectorAll<HTMLElement>('.sb-tree-item');
    const candidates: Array<{ row: HTMLElement; label: HTMLElement; head: HTMLElement }> = [];
    for (const row of rows) {
      if (row.classList.contains('sb-tree-sticky-more') || row.classList.contains('sb-tree-hidden-toggle')) continue;
      const label = row.querySelector<HTMLElement>('.sb-tree-item-label');
      const head = row.querySelector<HTMLElement>('.sb-label-head');
      if (!label || !head || label.querySelector('input')) continue;
      if (label.classList.contains('is-middle-truncated')) {
        label.classList.remove('is-middle-truncated');
        delete label.dataset.truncated;
        label.querySelector('.sb-label-mid')?.remove();
      }
      candidates.push({ row, label, head });
    }
    if (candidates.length === 0) return;

    const runBatch = (batch: Array<{ row: HTMLElement; label: HTMLElement; head: HTMLElement }>) => {
      const titleUpdates: Array<[HTMLElement, string | null]> = [];
      const pendingSetup: Array<{
        row: HTMLElement;
        label: HTMLElement;
        fullName: string;
        totalChars: number;
        maxHeight: number;
        maxWidth: number;
      }> = [];

      // Read pass: measure overflow and container dimensions before any DOM mutations.
      for (const { row, label, head } of batch) {
        if (isLabelOverflowing(head)) {
          const fullName = head.textContent ?? '';
          if (singleLine) {
            titleUpdates.push([row, fullName.trim() || null]);
          } else {
            const totalChars = Array.from(fullName).length;
            if (totalChars <= 4) {
              titleUpdates.push([row, null]);
            } else {
              pendingSetup.push({
                row,
                label,
                fullName,
                totalChars,
                maxHeight: head.clientHeight,
                maxWidth: label.clientWidth || head.clientWidth,
              });
            }
          }
        } else {
          titleUpdates.push([row, null]);
        }
      }

      for (const [row, name] of titleUpdates) {
        syncRowNativeTitle(row, name);
      }
      if (pendingSetup.length === 0) return;

      // Write pass: create `.sb-label-mid` nodes and set initial binary-search midpoints.
      interface OverflowTask {
        row: HTMLElement;
        fullName: string;
        maxHeight: number;
        maxWidth: number;
        lo: number;
        hi: number;
        best: number;
        mid: number;
        midEl: HTMLElement;
        fits: boolean;
      }
      let active: OverflowTask[] = [];
      for (const item of pendingSetup) {
        const lo = 4;
        const hi = item.totalChars - 1;
        const mid = (lo + hi) >> 1;
        const midEl = doc.createElement('span');
        midEl.className = 'sb-label-mid';
        midEl.setAttribute('aria-hidden', 'true');
        midEl.textContent = middleTruncate(item.fullName, mid);
        item.label.classList.add('is-middle-truncated');
        item.label.dataset.truncated = '1';
        item.label.appendChild(midEl);
        active.push({
          row: item.row,
          fullName: item.fullName,
          maxHeight: item.maxHeight,
          maxWidth: item.maxWidth,
          lo,
          hi,
          best: 4,
          mid,
          midEl,
          fits: false,
        });
      }

      // Wavefront binary search: 1 layout pass per round across all overflowing rows.
      while (active.length > 0) {
        for (const task of active) {
          const fitsHeight = task.maxHeight <= 0 || !(task.midEl.scrollHeight > task.maxHeight + 1);
          const fitsWidth = task.maxWidth <= 0 || !(task.midEl.scrollWidth > task.maxWidth + 1);
          task.fits = fitsHeight && fitsWidth;
        }
        const nextActive: OverflowTask[] = [];
        for (const task of active) {
          if (task.fits) {
            task.best = task.mid;
            task.lo = task.mid + 1;
          } else {
            task.hi = task.mid - 1;
          }
          if (task.lo <= task.hi) {
            task.mid = (task.lo + task.hi) >> 1;
            task.midEl.textContent = middleTruncate(task.fullName, task.mid);
            nextActive.push(task);
          } else {
            task.midEl.innerHTML = treeMiddleLabelHtml(task.fullName, task.best, query || undefined);
            syncRowNativeTitle(task.row, task.fullName.trim() || null);
          }
        }
        active = nextActive;
      }
    };

    const SYNC_BATCH_LIMIT = 100;
    if (candidates.length <= SYNC_BATCH_LIMIT || treeEl.clientHeight <= 0) {
      runBatch(candidates);
      return;
    }

    const treeRect = treeEl.getBoundingClientRect();
    if (treeRect.height <= 0) {
      runBatch(candidates);
      return;
    }
    const nearTop = treeRect.top - 160;
    const nearBottom = treeRect.bottom + 160;
    const immediate: typeof candidates = [];
    const deferred: typeof candidates = [];
    for (const c of candidates) {
      const r = c.row.getBoundingClientRect();
      if (r.bottom >= nearTop && r.top <= nearBottom) immediate.push(c);
      else deferred.push(c);
    }
    if (immediate.length > 0) runBatch(immediate);
    if (deferred.length === 0) return;

    const jobId = truncationJobId;
    let offset = 0;
    const CHUNK_SIZE = 120;
    const pump = () => {
      if (jobId !== truncationJobId || !treeEl.contains(scopeEl)) return;
      const slice = deferred.slice(offset, offset + CHUNK_SIZE);
      offset += CHUNK_SIZE;
      if (slice.length > 0) runBatch(slice);
      if (offset < deferred.length) {
        const timer = setTimeout(() => {
          truncationBatchTimers.delete(timer);
          pump();
        }, 16);
        truncationBatchTimers.add(timer);
      }
    };
    const timer = setTimeout(() => {
      truncationBatchTimers.delete(timer);
      pump();
    }, 16);
    truncationBatchTimers.add(timer);
  }

  try {
    if (localStorage.getItem(NAMES_KEY) === '1') setSingleLineNames(true);
  } catch {
    /* storage unavailable */
  }

  const treeScrollbar =
    scrollbarEl && scrollbarThumbEl
      ? attachOverlayScrollbar({
          scroller: treeEl,
          trackEl: scrollbarEl,
          thumbEl: scrollbarThumbEl,
        })
      : null;

  const splitTreeScrollbar =
    splitScrollbarEl && splitScrollbarThumbEl
      ? attachOverlayScrollbar({
          scroller: splitTreeEl,
          trackEl: splitScrollbarEl,
          thumbEl: splitScrollbarThumbEl,
        })
      : null;

  if (typeof ResizeObserver !== 'undefined') {
    // Resizing fires this every frame. Cheap work runs once per frame; the per-row
    // truncation scan (forces layout for every row) waits until resizing pauses.
    let resizeFrame = 0;
    let truncationTimer: ReturnType<typeof setTimeout> | undefined;
    new ResizeObserver(() => {
      applyIndent();
      if (!resizeFrame) {
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = 0;
          updateSticky();
          fitDrillCrumbs();
          fitSplitCrumbs();
          treeScrollbar?.sync();
          splitTreeScrollbar?.sync();
        });
      }
      if (
        treeEl.clientWidth !== lastTruncationWidth ||
        treeWrapEl.classList.contains('is-single-line') !== lastTruncationSingleLine
      ) {
        clearTimeout(truncationTimer);
        truncationTimer = setTimeout(() => {
          syncMiddleTruncation(treeEl);
          if (splitBrowseDir !== null) syncMiddleTruncation(splitTreeEl);
        }, 100);
      }
    }).observe(treeEl);
  }

  // Temporary bottom min-height on `.sb-tree-inner` so collapsing a long folder
  // while scrolled down does not let the browser clamp `scrollTop` and pull the
  // collapsed folder downward. Shrinks and clears as the user scrolls back up.
  let collapseMinHeight = 0;

  function getTreePaddingY(): number {
    const view = doc.defaultView;
    if (!view || typeof view.getComputedStyle !== 'function') return 0;
    const cs = view.getComputedStyle(treeEl);
    const top = Number.parseFloat(cs.paddingTop) || 0;
    const bottom = Number.parseFloat(cs.paddingBottom) || 0;
    return top + bottom;
  }

  function applyCollapseMinHeight() {
    const innerEl = treeEl.firstElementChild as HTMLElement | null;
    if (!innerEl) return;
    innerEl.style.minHeight = collapseMinHeight > 0 ? `${collapseMinHeight}px` : '';
  }

  function clearCollapseMinHeight() {
    if (collapseMinHeight === 0) return;
    collapseMinHeight = 0;
    applyCollapseMinHeight();
  }

  function pinScrollBeforeCollapse(childrenEl: HTMLElement | null) {
    const collapsedHeight = childrenEl
      ? Math.max(childrenEl.scrollHeight || 0, childrenEl.getBoundingClientRect?.().height || 0)
      : 0;
    const next = computeCollapseMinHeight({
      scrollTop: treeEl.scrollTop,
      clientHeight: treeEl.clientHeight,
      scrollHeight: treeEl.scrollHeight,
      collapsedHeight,
      treePaddingY: getTreePaddingY(),
      currentMinHeight: collapseMinHeight,
    });
    if (next !== collapseMinHeight) {
      collapseMinHeight = next;
      applyCollapseMinHeight();
    }
  }

  function syncCollapseMinHeightOnScroll() {
    if (collapseMinHeight <= 0) return;
    const next = shrinkCollapseMinHeight({
      scrollTop: treeEl.scrollTop,
      clientHeight: treeEl.clientHeight,
      treePaddingY: getTreePaddingY(),
      currentMinHeight: collapseMinHeight,
    });
    if (next !== collapseMinHeight) {
      collapseMinHeight = next;
      applyCollapseMinHeight();
      treeScrollbar?.sync();
    }
  }

  /** Keep keyboard focus on the same row across a redraw (shortcuts act on the focused row). */
  function keepRowFocus(pane: HTMLElement): () => void {
    const focused = pane.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    if (!focused) return () => {};
    const focusKeys = ['toggleDir', 'openPath', 'dismissDeleted', 'toggleHidden'] as const;
    const focusKeyOf = (node: HTMLElement) =>
      focusKeys.map((k) => (node.dataset[k] !== undefined ? `1:${node.dataset[k]}` : '0')).join('\u0000');
    const focusKey = focusKeyOf(focused);
    return () => {
      const again = Array.from(pane.querySelectorAll<HTMLElement>('.sb-tree-item')).find(
        (node) => focusKeyOf(node) === focusKey
      );
      again?.focus({ preventScroll: true });
    };
  }

  function render(expandedDirPath?: string) {
    // While a name is typed in the list, wait: re-rendering would drop it (it re-renders when done).
    if (manage?.isEditing()) return;
    const restoreFocus = keepRowFocus(treeEl);
    const activeQ = activeFilterQuery();
    let searchResult: TreeSearchResult | null = null;
    // Same indent step whether folders are open or closed (rows under closed folders are not built).
    renderedMaxDepth = activeQ || changesOnly ? 0 : cachedTreeMaxDepth;
    renderedDirNodes.clear();
    const activeParentDir = activeRowDir();
    renderNow = Date.now();
    renderedMtimes = new Map<string, number>();
    const deletedSet = new Set<string>();
    if (changesOnly) {
      for (const [p, c] of gitChangesMap) {
        if (c.status === 'deleted') deletedSet.add(p);
      }
    }
    let viewTree = mergeDeletedFiles(cachedTree, [...deletedSet]);
    let conflictsHtml = '';
    let hasNonConflictChanges = false;
    let multiRepoHtml = '';
    if (changesOnly && isMultiRepoChanges()) {
      const sections: string[] = [];
      let multiRepoTotal = 0;
      let multiRepoShown = 0;
      let multiRepoCapped = false;
      for (const group of gitRepoGroups) {
        const isCollapsed = collapsedRepos.has(group.repoRoot);
        const repoLabel = group.repoName || group.repoRoot || 'Repository';
        const escRoot = escapeHtml(group.repoRoot);
        const escName = escapeHtml(repoLabel);
        let groupConflictsHtml = '';
        if (group.conflictPaths.size > 0) {
          const conflictNodes: FileTreeNode[] = [];
          for (const p of group.conflictPaths) {
            const name = p.split('/').pop() || p;
            conflictNodes.push({ name, path: p, kind: 'file' });
          }
          const sortedConflicts =
            sortMode === 'updated'
              ? sortTreeNodes(conflictNodes, 'updated', fileMtimes, renderedMtimes)
              : conflictNodes;
          const conflictSearch = activeQ
            ? filterTreeBySearchQuery(sortedConflicts, activeQ, DEFAULT_TREE_SEARCH_LIMIT)
            : null;
          if (conflictSearch) {
            multiRepoTotal += conflictSearch.totalMatches;
            multiRepoShown += conflictSearch.shownMatches;
            multiRepoCapped = multiRepoCapped || conflictSearch.capped;
          }
          const rowsHtml = renderTree(
            conflictSearch ? conflictSearch.nodes : sortedConflicts,
            activeQ,
            0,
            '',
            activeParentDir,
            conflictSearch?.matchedDirs
          );
          if (rowsHtml) {
            groupConflictsHtml = `<div class="sb-fb-conflicts-group"><div class="sb-fb-section-header is-conflict">Merge Conflicts (${group.conflictPaths.size})</div>${rowsHtml}</div>`;
          }
        }
        let repoTree = filterTreeByGitChanges(viewTree, group.normalPaths);
        repoTree = unwrapRepoRootNodes(repoTree, group.repoName);
        if (sortMode === 'updated') {
          repoTree = sortTreeNodes(repoTree, 'updated', fileMtimes, renderedMtimes);
        }
        repoTree = compactSingleChildDirs(repoTree);
        const repoSearch = activeQ
          ? filterTreeBySearchQuery(repoTree, activeQ, DEFAULT_TREE_SEARCH_LIMIT)
          : null;
        if (repoSearch) {
          multiRepoTotal += repoSearch.totalMatches;
          multiRepoShown += repoSearch.shownMatches;
          multiRepoCapped = multiRepoCapped || repoSearch.capped;
        }
        const rowsHtml = renderTree(
          repoSearch ? repoSearch.nodes : repoTree,
          activeQ,
          0,
          '',
          activeParentDir,
          repoSearch?.matchedDirs
        );
        const bodyHtml = `${groupConflictsHtml}${rowsHtml}`;
        if (activeQ && !bodyHtml) continue;

        const busy = commitInFlight || discardInFlight;
        const isCommittingThis = commitInFlight && commitRepoInFlight === group.repoRoot;
        const isDiscardingThis = discardInFlight && discardRepoInFlight === group.repoRoot;
        const commitBtnHtml =
          group.conflictPaths.size > 0
            ? `<span class="sb-fb-repo-conflict" title="Resolve ${group.conflictPaths.size} ${group.conflictPaths.size === 1 ? 'conflict' : 'conflicts'} in ${escName} to commit">${iconSvg('git-conflict', 12)}<span>${group.conflictPaths.size}</span></span>`
            : host.commitAndPush
              ? `<button class="sb-btn sb-btn-compact primary sb-fb-repo-commit-btn" type="button" data-repo-commit="${escRoot}" data-repo-name="${escName}" title="Commit &amp; Push ${escName}" aria-label="Commit &amp; Push ${escName}"${busy ? ' disabled' : ''}>${iconSvg('upload', 12)}<span>${isCommittingThis ? '…' : 'Commit'}</span></button>`
              : '';
        const discardBtnHtml = host.discardChanges
          ? `<button class="sb-btn sb-btn-compact sb-fb-repo-discard-btn" type="button" data-repo-discard="${escRoot}" data-repo-name="${escName}" title="Discard all uncommitted changes in ${escName}" aria-label="Discard changes in ${escName}" aria-busy="${String(isDiscardingThis)}"${busy ? ' disabled' : ''}>${iconSvg('undo', 12)}</button>`
          : '';
        sections.push(
          `<div class="sb-fb-repo-group" data-repo-group="${escRoot}">` +
            `<div class="sb-fb-repo-header">` +
              `<button class="sb-fb-repo-toggle" type="button" data-repo-toggle="${escRoot}" aria-expanded="${String(!isCollapsed)}">` +
                `${treeChevronHtml(!isCollapsed)}` +
                `<span class="sb-fb-repo-name sb-truncate" title="${escName}">${escName}</span>` +
                `<span class="sb-fb-repo-count">${group.totalCount}</span>` +
              `</button>` +
              `<div class="sb-fb-repo-actions">${commitBtnHtml}${discardBtnHtml}</div>` +
            `</div>` +
            `<div class="sb-fb-repo-body"${isCollapsed ? ' hidden' : ''}>${bodyHtml}</div>` +
          `</div>`
        );
      }
      if (activeQ) {
        searchResult = {
          nodes: [],
          matchedDirs: new Set(),
          matchedFiles: new Set(),
          totalMatches: multiRepoTotal,
          shownMatches: multiRepoShown,
          capped: multiRepoCapped,
        };
      }
      multiRepoHtml = sections.join('');
    } else if (changesOnly) {
      const conflictPaths = new Set<string>();
      const normalPaths = new Set<string>();
      for (const [p, c] of gitChangesMap) {
        if (c.status === 'conflicted') conflictPaths.add(p);
        else normalPaths.add(p);
      }
      if (conflictPaths.size > 0) {
        const conflictNodes: FileTreeNode[] = [];
        for (const p of conflictPaths) {
          const name = p.split('/').pop() || p;
          conflictNodes.push({ name, path: p, kind: 'file' });
        }
        const sortedConflicts =
          sortMode === 'updated'
            ? sortTreeNodes(conflictNodes, 'updated', fileMtimes, renderedMtimes)
            : conflictNodes;
        const conflictSearch = activeQ
          ? filterTreeBySearchQuery(sortedConflicts, activeQ, DEFAULT_TREE_SEARCH_LIMIT)
          : null;
        const rowsHtml = renderTree(
          conflictSearch ? conflictSearch.nodes : sortedConflicts,
          activeQ,
          0,
          '',
          activeParentDir,
          conflictSearch?.matchedDirs
        );
        if (rowsHtml) {
          conflictsHtml = `<div class="sb-fb-conflicts-group"><div class="sb-fb-section-header is-conflict">Merge Conflicts (${conflictPaths.size})</div>${rowsHtml}</div>`;
        }
      }
      viewTree = filterTreeByGitChanges(viewTree, normalPaths);
      hasNonConflictChanges = normalPaths.size > 0;
      if (sortMode === 'updated') {
        viewTree = sortTreeNodes(viewTree, 'updated', fileMtimes, renderedMtimes);
      }
      viewTree = compactSingleChildDirs(viewTree);
    }
    const isDrillDown = (folderDrillDownMode || splitShown()) && !changesOnly && !activeQ;

    function renderDrillDownView(nodes: FileTreeNode[]): string {
      const resolved = nodes.length > 0 ? resolveExistingDir(nodes, currentBrowseDir) : { dir: currentBrowseDir, dirNode: undefined };
      if (nodes.length > 0) currentBrowseDir = resolved.dir;
      return buildFolderDrillViewHtml({
        nodes,
        dir: resolved.dir,
        dirNode: resolved.dirNode,
        canGoBack: Boolean(resolved.dir) || browseHistory.length > 0,
        activeParentDir,
        hiddenSet: shownHiddenDirs,
        setCrumbsBuild: (fn) => {
          drillCrumbsBuild = fn;
        },
        setSegmentCount: (n) => {
          drillSegmentCount = n;
        },
      });
    }

    let treeHtml: string;
    if (changesOnly && isMultiRepoChanges()) {
      treeHtml = multiRepoHtml;
    } else if (isDrillDown) {
      treeHtml = renderDrillDownView(viewTree);
    } else if (activeQ) {
      searchResult = filterTreeBySearchQuery(viewTree, activeQ, DEFAULT_TREE_SEARCH_LIMIT);
      treeHtml = renderTree(searchResult.nodes, activeQ, 0, '', activeParentDir, searchResult.matchedDirs);
    } else {
      treeHtml = renderTree(viewTree, '', 0, '', activeParentDir);
    }
    if (conflictsHtml) {
      const changesSection =
        treeHtml && hasNonConflictChanges
          ? `<div class="sb-fb-section-header">Changes</div>${treeHtml}`
          : treeHtml;
      treeHtml = `${conflictsHtml}${changesSection}`;
    }
    const body = statusText
      ? statusText === 'Loading files…'
        ? `<div class="sb-tree-empty sb-tree-loading" role="status"><span class="sb-search-spinner" aria-hidden="true"></span><span>${escapeHtml(statusText)}</span></div>`
        : `<div class="sb-tree-empty" role="status">${escapeHtml(statusText)}</div>`
      : !treeHtml && changesOnly && !activeQ
        ? `<div class="sb-tree-empty" role="status">No uncommitted changes</div>`
        : !treeHtml && activeQ
          ? noMatchHtml(activeQ)
          : treeHtml;
    const prevScrollTop = treeEl.scrollTop;
    treeEl.innerHTML = `<div class="sb-tree-inner">${body}</div>`;
    applyCollapseMinHeight();
    if (treeEl.scrollTop !== prevScrollTop) treeEl.scrollTop = prevScrollTop;
    applyIndent();
    syncMiddleTruncation();
    fitDrillCrumbs();
    lastRenderedFilter = activeQ;
    lastSearchResult = searchResult;
    syncFilterNote(searchResult);
    restoreFocus();
    if (expandedDirPath) {
      const childrenEl = treeEl.querySelector(
        `.sb-tree-children[data-dir-children="${CSS.escape(expandedDirPath)}"]`
      ) as HTMLElement | null;
      animateFolderExpand(childrenEl, {
        onComplete: () => {
          updateSticky();
          treeScrollbar?.sync();
        },
      });
    }
    lastStickyKey = '';
    updateSticky();
    treeScrollbar?.sync();
    renderSpecs();
    renderSplitPane();
  }

  function resolveExistingDir(
    nodes: FileTreeNode[],
    rawDir: string
  ): { dir: string; dirNode: FileTreeNode | undefined } {
    let dir = rawDir;
    let dirNode: FileTreeNode | undefined = dir ? findDirNode(nodes, dir) : undefined;
    while (dir && !dirNode) {
      dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
      dirNode = dir ? findDirNode(nodes, dir) : undefined;
    }
    return { dir, dirNode };
  }

  function renderDrillBarHtml(opts: {
    dir: string;
    canGoBack: boolean;
    isSplitPane?: boolean;
    setCrumbsBuild: (fn: (tail: number | null, peekFirst?: boolean) => string) => void;
    setSegmentCount: (n: number) => void;
  }): string {
    const { dir, canGoBack, isSplitPane } = opts;
    const parts = dir ? dir.split('/') : [];
    const segments = parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join('/'),
      isLast: idx === parts.length - 1,
    }));
    // Several workspace folders: the root is the list of them, so it must not take the name of the first one.
    const multiRoot = cachedTree.some((n) => n.workspaceRoot);
    const rawRoot = multiRoot ? '' : (host.getWorkspaceRoot?.() || bookmarksRaw?.workspaceRoot || '').replace(/[\\/]+$/, '');
    const homeName = rawRoot.split(/[\\/]/).pop() || 'Workspace';
    const atRoot = segments.length === 0;
    const homeTitle = atRoot ? rawRoot || homeName : `Go to ${homeName}${multiRoot ? ' (all folders)' : ' (top folder)'}`;
    const homeHtml =
      `<button type="button" class="sb-fb-drill-crumb sb-fb-drill-home${atRoot ? ' is-current' : ''}" data-drill-nav="" data-drill-drop-dir="" aria-label="${escapeHtml(atRoot ? homeName : homeTitle)}" title="${escapeHtml(homeTitle)}">` +
      `${iconSvg('home', 13)}<span class="sb-fb-drill-home-label sb-truncate">${escapeHtml(homeName)}</span></button>`;
    const backBtnHtml = `<button type="button" class="sb-fb-drill-back sb-icon-btn is-sm" data-drill-back="1" aria-label="Back to previous folder" title="Back"${canGoBack ? '' : ' disabled'}>${iconSvg('arrow-left', 13)}</button>`;
    const navLabel = isSplitPane ? 'Split folder path' : 'Folder path';
    const expandedAttr = isSplitPane ? ` aria-expanded="${String(!splitCollapsed)}" title="Click empty space or double-click header to collapse/expand"` : '';
    const closeBtnHtml = isSplitPane
      ? `<button type="button" class="sb-fb-split-close sb-icon-btn is-sm" data-split-close="1" aria-label="Close split folder" title="Close split folder">${iconSvg('close', 13)}</button>`
      : '';

    const renderCrumb = (item: { name: string; path: string; isLast: boolean; title?: string }, extraClass = '') =>
      `<button type="button" class="sb-fb-drill-crumb${item.isLast ? ' is-current' : ''}${extraClass}"${findDirNode(cachedTree, item.path)?.workspaceRoot ? ' data-workspace-root="1"' : ''} data-drill-nav="${escapeHtml(item.path)}" data-drill-drop-dir="${escapeHtml(item.path)}" title="${escapeHtml(item.title ?? item.path)}">${escapeHtml(item.name)}</button>`;
    const sepHtml = `<span class="sb-fb-drill-sep" aria-hidden="true">›</span>`;

    // Back and Home keep the same place at every depth.
    const barHtml = (rowClass: string, path: string, below = '') =>
      `<div class="sb-fb-drill-bar ${rowClass}" role="navigation" aria-label="${navLabel}"${expandedAttr}>` +
      `<div class="sb-fb-drill-grid">${backBtnHtml}` +
      `<div class="sb-fb-drill-row">${homeHtml}${path}${closeBtnHtml}</div>${below}</div></div>`;

    if (segments.length <= 1) {
      opts.setCrumbsBuild(() => '');
      opts.setSegmentCount(0);
      return barHtml('is-single-row', atRoot ? '' : sepHtml + renderCrumb(segments[0], ' sb-fb-drill-current'));
    }
    const ancestors = segments.slice(0, -1);
    const rootSeg = ancestors[0];
    const middleAncestors = ancestors.slice(1);
    const currentSeg = segments[segments.length - 1];
    const buildAncestors = (tail: number | null, peekFirst = false) => {
      const rootHtml = renderCrumb(rootSeg, ' sb-fb-drill-root');
      if (tail === null || tail >= middleAncestors.length) {
        return rootHtml + middleAncestors.map((s) => sepHtml + renderCrumb(s)).join('');
      }
      const shown = middleAncestors.slice(-tail);
      return (
        rootHtml +
        sepHtml +
        `<button type="button" class="sb-fb-drill-crumb sb-fb-drill-ellipsis" data-drill-ellipsis="1" aria-expanded="false" aria-label="Show full folder path" title="Show full folder path">…</button>` +
        shown.map((s, idx) => sepHtml + renderCrumb(s, peekFirst && idx === 0 ? ' is-peek' : '')).join('')
      );
    };
    opts.setCrumbsBuild(buildAncestors);
    opts.setSegmentCount(middleAncestors.length);
    return barHtml(
      'is-two-row',
      `${sepHtml}<div class="sb-fb-drill-crumbs sb-fb-drill-ancestors">${buildAncestors(null)}</div>`,
      renderCrumb(currentSeg, ' sb-fb-drill-current')
    );
  }

  function buildFolderDrillViewHtml(opts: {
    nodes: FileTreeNode[];
    dir: string;
    dirNode: FileTreeNode | undefined;
    canGoBack: boolean;
    activeParentDir: string;
    hiddenSet: Set<string>;
    isSplitPane?: boolean;
    setCrumbsBuild: (fn: (tail: number | null, peekFirst?: boolean) => string) => void;
    setSegmentCount: (n: number) => void;
  }): string {
    const { nodes, dir, dirNode, activeParentDir, hiddenSet, isSplitPane } = opts;
    if (isSplitPane) lastSplitScrollCrumb = dir;
    else lastMainScrollCrumb = dir;
    const barHtml = renderDrillBarHtml(opts);

    if (dirNode?.lazy) {
      loadLazyDir(dir);
      return `${barHtml}<div class="sb-tree-empty sb-tree-loading" role="status"><span class="sb-search-spinner" aria-hidden="true"></span><span>Loading folder…</span></div>`;
    }
    const list = dirNode ? (dirNode.children ?? []) : nodes;
    const visible: FileTreeNode[] = [];
    const hidden: FileTreeNode[] = [];
    for (const n of list) {
      if (isNodeHidden(n)) hidden.push(n);
      else visible.push(n);
    }
    const visibleHtml = visible.map((n) => renderTreeNode(n, '', 0, false, activeParentDir)).join('');
    let hiddenHtml = '';
    if (hidden.length > 0) {
      const isHiddenShown = hiddenSet.has(dir);
      const toggleHtml = `<div class="sb-tree-item sb-tree-hidden-toggle" role="button" tabindex="0" aria-expanded="${String(isHiddenShown)}" data-toggle-hidden="${escapeHtml(dir)}" style="--sb-depth:0">${treeChevronHtml(isHiddenShown)}<span class="sb-tree-item-label">${treeLabelHtml(`(${hidden.length} hidden)`)}</span></div>`;
      hiddenHtml = isHiddenShown
        ? `${toggleHtml}<div class="sb-tree-children sb-tree-hidden-children" data-hidden-children="${escapeHtml(dir)}" style="--sb-depth:0">${hidden.map((n) => renderTreeNode(n, '', 1, false, activeParentDir)).join('')}</div>`
        : toggleHtml;
    }
    const rowsHtml = visibleHtml + hiddenHtml;
    return `${barHtml}${rowsHtml || '<div class="sb-tree-empty" role="status">This folder is empty.</div>'}`;
  }

  function renderSplitPane() {
    if (!splitShown()) return;
    if (cachedTree.length === 0) return;
    if (manage?.isEditing()) return;
    const resolved = resolveExistingDir(cachedTree, splitBrowseDir!);
    splitBrowseDir = resolved.dir;
    const activeParentDir = activePath.includes('/') ? activePath.slice(0, activePath.lastIndexOf('/')) : '';
    splitDirNodes.clear();
    const html = renderFor('split', () => buildFolderDrillViewHtml({
      nodes: cachedTree,
      dir: resolved.dir,
      dirNode: resolved.dirNode,
      canGoBack: Boolean(resolved.dir) || splitBrowseHistory.length > 0,
      activeParentDir,
      hiddenSet: splitShownHiddenDirs,
      isSplitPane: true,
      setCrumbsBuild: (fn) => {
        splitCrumbsBuild = fn;
      },
      setSegmentCount: (n) => {
        splitSegmentCount = n;
      },
    }));
    const restoreFocus = keepRowFocus(splitTreeEl);
    const prevScrollTop = splitTreeEl.scrollTop;
    splitTreeEl.innerHTML = `<div class="sb-tree-inner">${html}</div>`;
    if (splitTreeEl.scrollTop !== prevScrollTop) splitTreeEl.scrollTop = prevScrollTop;
    fitSplitCrumbs();
    syncMiddleTruncation(splitTreeEl);
    restoreFocus();
    splitTreeScrollbar?.sync();
    updateSplitBreadcrumb();
  }

  function openSplitFolder(dirPath: string) {
    const clean = normalizePath(dirPath).replace(/^\//, '');
    if (splitBlocked()) return;
    const wasClosed = splitBrowseDir === null;
    if (!wasClosed && splitBrowseDir !== clean) {
      splitBrowseHistory.push(splitBrowseDir!);
      splitBrowseForward = [];
    }
    splitBrowseDir = clean;
    splitBreadcrumbsExpanded = false;
    splitCollapsed = false;
    if (wasClosed) splitRatio = 0.5;
    persistBrowseState();
    layoutBottomPanes();
    render();
    splitTreeEl.scrollTop = 0;
  }

  function closeSplitFolder() {
    if (splitBrowseDir === null) return;
    splitBrowseDir = null;
    splitCollapsed = false;
    splitBrowseHistory = [];
    splitBrowseForward = [];
    splitBreadcrumbsExpanded = false;
    splitCrumbsBuild = null;
    splitSegmentCount = 0;
    splitTreeEl.innerHTML = '';
    persistBrowseState();
    layoutBottomPanes();
    render();
  }

  function toggleSplitCollapsed() {
    if (splitBrowseDir === null) return;
    splitCollapsed = !splitCollapsed;
    persistBrowseState();
    layoutBottomPanes();
    const bar = splitTreeEl.querySelector('.sb-fb-drill-bar');
    if (bar) bar.setAttribute('aria-expanded', String(!splitCollapsed));
  }

  function navigateSplitDir(targetDir: string) {
    if (splitBrowseDir === null) return;
    const clean = normalizePath(targetDir).replace(/^\//, '');
    if (clean === splitBrowseDir) {
      splitTreeEl.scrollTop = 0;
      updateSplitBreadcrumb();
      return;
    }
    splitBrowseHistory.push(splitBrowseDir);
    splitBrowseForward = [];
    splitBrowseDir = clean;
    splitBreadcrumbsExpanded = false;
    splitTreeEl.scrollTop = 0;
    persistBrowseState();
    renderSplitPane();
  }

  function stepSplitBack() {
    if (splitBrowseDir === null) return;
    const prev = splitBrowseHistory.pop();
    if (prev !== undefined) {
      splitBrowseForward.push(splitBrowseDir);
      splitBrowseDir = prev;
    } else if (splitBrowseDir) {
      splitBrowseForward.push(splitBrowseDir);
      splitBrowseDir = splitBrowseDir.includes('/')
        ? splitBrowseDir.slice(0, splitBrowseDir.lastIndexOf('/'))
        : '';
    } else {
      return;
    }
    splitBreadcrumbsExpanded = false;
    splitTreeEl.scrollTop = 0;
    persistBrowseState();
    renderSplitPane();
  }

  function stepSplitForward() {
    if (splitBrowseDir === null) return;
    const next = splitBrowseForward.pop();
    if (next === undefined) return;
    splitBrowseHistory.push(splitBrowseDir);
    splitBrowseDir = next;
    splitBreadcrumbsExpanded = false;
    splitTreeEl.scrollTop = 0;
    persistBrowseState();
    renderSplitPane();
  }

  /** Reads an opened lazy folder (dependency / build folder) one level, then redraws. */
  function loadLazyDir(dirPath: string) {
    if (!host.listDir || lazyLoading.has(dirPath)) return;
    lazyLoading.add(dirPath);
    void host
      .listDir(dirPath)
      .then((children) => {
        loadedLazyDirs.set(dirPath, children);
        const node = findDirNode(cachedTree, dirPath);
        if (!node) return;
        node.children = children;
        node.lazy = false;
        updateTreeDerivedCaches();
        updateCollapseAllButton();
        syncBookmarksPane();
        const renderedEntry = renderedDirNodes.get(dirPath);
        const childrenEl =
          !manage?.isEditing() &&
          !changesOnly &&
          !activeFilterQuery() &&
          expandedDirs.has(dirPath) &&
          renderedEntry &&
          !(folderDrillDownMode && currentBrowseDir === dirPath)
            ? (treeEl.querySelector(
                `.sb-tree-children[data-dir-children="${CSS.escape(dirPath)}"]`
              ) as HTMLElement | null)
            : null;
        if (childrenEl && treeEl.contains(childrenEl) && renderedEntry) {
          renderedEntry.node = node;
          childrenEl.innerHTML = renderTree(children, '', renderedEntry.depth + 1, dirPath);
          applyIndent();
          syncMiddleTruncation(childrenEl);
          animateFolderExpand(childrenEl, {
            onComplete: () => {
              updateSticky();
              treeScrollbar?.sync();
            },
          });
          lastStickyKey = '';
          updateSticky();
          treeScrollbar?.sync();
          renderSplitPane();
        } else {
          render();
        }
      })
      .catch(() => undefined)
      .finally(() => lazyLoading.delete(dirPath));
  }

  let reloadSeq = 0;
  /**
   * The reload that is on screen. Each newer answer is shown, not only the last one: while files
   * change all the time, the last one is always still on its way.
   */
  let shownReload = 0;
  async function reload() {
    const seq = ++reloadSeq;
    isReloading = true;
    syncBusyBar();
    if (cachedTree.length === 0) {
      statusText = 'Loading files…';
      render();
    }
    try {
      const nextTree = await host.listTree();
      if (seq < shownReload) return;
      shownReload = seq;
      preserveLoadedLazyDirs(nextTree);
      cachedTree = nextTree;
      treeLoaded = true;
      updateTreeDerivedCaches();
      statusText = cachedTree.length ? null : 'This folder has no files.';
      fileActivity.prune(collectTreeFilePaths(cachedTree));
    } catch (err) {
      if (seq !== reloadSeq) return;
      cachedTree = [];
      updateTreeDerivedCaches();
      statusText = `Could not load files: ${err instanceof Error ? err.message : String(err)}`;
      treeLoaded = false;
      specFailed = true;
      syncSpecUi();
    } finally {
      if (seq === reloadSeq) {
        isReloading = false;
        syncBusyBar();
      }
    }
    updateCollapseAllButton();
    syncBookmarksPane();
    render();
    void refreshSpecs();
  }

  // ---- Specs section --------------------------------------------------------------

  /** Longer than this and the search counts as failed, so no spinner stays for ever. */
  const SPEC_TIMEOUT_MS = 60_000;
  let specSeq = 0;
  /** The search that is on screen, see `shownReload`. */
  let shownSpecSeq = 0;
  let specTimer: ReturnType<typeof setTimeout> | null = null;

  function lazyDirs(nodes: readonly FileTreeNode[], found = new Set<string>()): Set<string> {
    for (const n of nodes) {
      if (n.lazy) found.add(n.path);
      else if (n.children) lazyDirs(n.children, found);
    }
    return found;
  }

  /** The Markdown files of the list, plus those of a picked folder that is not read yet. */
  async function specPaths(): Promise<string[]> {
    const paths = collectTreeFilePaths(cachedTree);
    const root = pickedFolder();
    if (root && host.listDir && isInLazy(root, lazyDirs(cachedTree))) await readLazyDir(root, paths);
    return [...paths].filter(isSpecInput).sort();
  }

  async function readLazyDir(dirPath: string, paths?: Set<string>) {
    const children = await readFolderTree((dir) => host.listDir!(dir), dirPath);
    const node = findDirNode(cachedTree, dirPath);
    if (node) {
      node.children = children;
      node.lazy = false;
      loadedLazyDirs.set(dirPath, children);
      updateTreeDerivedCaches();
    }
    if (paths) for (const path of collectTreeFilePaths(children)) paths.add(path);
  }

  /** Reads the Markdown files that are new or changed, then finds the specs again. */
  async function refreshSpecs() {
    if (!host.specs || !treeLoaded) return;
    const seq = ++specSeq;
    dropMissingFolder();
    specFailed = false;
    syncSpecUi();
    let items: SpecItem[];
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // All specs: the picked folder narrows them here, so the folder menu knows every folder.
      const { levels, parents } = specState.specFolders ?? {};
      items = await Promise.race([
        specPaths().then((paths) => host.specs!.source.load(paths, { levels, parents })),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('timeout')), SPEC_TIMEOUT_MS);
        }),
      ]);
    } catch {
      if (seq !== specSeq) return;
      specFailed = true;
      syncSpecUi();
      return;
    } finally {
      clearTimeout(timeout);
    }
    if (seq < shownSpecSeq) return;
    shownSpecSeq = seq;
    if (items !== allSpecs) {
      allSpecs = items;
      const files = host.specs.source.files();
      weakFiles = host.specs.source.clues();
      markdownFolders = foldersOfFiles(files);
      hasMarkdown = files.length > 0;
      folderSummary = summarizeFolders(items, weakFiles);
    }
    showSpecs();
    syncSpecUi();
  }

  /** A picked folder that was moved or deleted: back to all specs. */
  function dropMissingFolder() {
    const root = pickedFolder();
    // While folders are still indexed, the list is not complete.
    if (!root || !treeLoaded || isIndexing) return;
    if (isFolderGone(root, collectKnownPaths(cachedTree), lazyDirs(cachedTree))) saveSpecs({ specFolders: { ...specState.specFolders, roots: [] } });
  }

  function saveSpecs(patch: FileBrowserSpecState) {
    specState = { ...specState, ...patch };
    host.specs?.save(patch);
  }

  /** A changed, new or deleted Markdown file can change the specs, also in a closed folder. */
  function noteSpecChanges(events: readonly { path: string; kind: FileActivityKind }[]) {
    const changed = events.filter((ev) => isSpecInput(ev.path));
    if (!host.specs || changed.length === 0) return;
    host.specs.source.drop(changed.map((ev) => ev.path));
    if (changed.some((ev) => ev.kind !== 'changed')) {
      scheduleTreeRefresh();
      return;
    }
    if (specTimer) clearTimeout(specTimer);
    specTimer = setTimeout(() => {
      specTimer = null;
      void refreshSpecs();
    }, 300);
  }

  /** The app itself saved these files: only the specs need them. Without paths, the list reloads by itself. */
  function noteRewrittenFiles(paths?: readonly string[]) {
    if (paths) noteSpecChanges(paths.map((path) => ({ path, kind: 'changed' })));
    else host.specs?.source.drop();
  }

  /** Makes the section's rows again if the specs or the picked folder changed. */
  function showSpecs() {
    if (!allSpecs) return;
    const roots = specState.specFolders?.roots ?? [];
    const rootsKey = JSON.stringify(roots);
    if (specModel && shownSpecs === allSpecs && shownRoots === rootsKey && shownFiles === cachedTree) return;
    shownSpecs = allSpecs;
    shownRoots = rootsKey;
    shownFiles = cachedTree;
    specItems = underRoots(allSpecs, roots);
    specModel = buildSpecModel(specItems, specState.specStatuses);
    specTree = buildSpecTree(specModel, specFiles(specItems, collectTreeFilePaths(cachedTree)));
    specDirPaths = collectDirPaths(specTree);
    openSpecParents();
    render();
  }

  function specStatus(): SpecStatus {
    if (specFailed) return 'error';
    if (specLooking || !allSpecs) return 'loading';
    if (!hasSpecs()) return hasMarkdown ? 'setup' : 'none';
    if (specItems.length === 0) return 'empty';
    return null;
  }

  function renderSpecs() {
    if (!specSection) return;
    const tree = specSection.treeEl;
    let html = '';
    if (specSection.isOpen() && specModel && hasSpecs()) {
      html = renderFor('specs', () => renderTree(specTree, '', 0, '', activeSpecDir()));
    }
    // Thousands of rows: only draw them again if something changed. CSS cuts the long names off.
    if (html !== drawnSpecs) {
      drawnSpecs = html;
      const restoreFocus = keepRowFocus(tree);
      const prevScrollTop = tree.scrollTop;
      tree.innerHTML = `<div class="sb-tree-inner">${html}</div>`;
      if (tree.scrollTop !== prevScrollTop) tree.scrollTop = prevScrollTop;
      restoreFocus();
    }
    syncSpecHeader();
    specSection.syncScrollbar();
  }

  function syncSpecHeader() {
    const anyExpanded = specDirPaths.some((d) => expandedDirs.has(d));
    const canRestore = !anyExpanded && specLastCollapsed.some((d) => specDirPaths.includes(d));
    specSection?.update({
      folder: pickedFolder(),
      status: specStatus(),
      collapseLabel: canRestore ? 'Restore previously opened items' : anyExpanded ? 'Collapse all items' : '',
      levels: hasSpecs() || hasLevels(),
      hasSpecs: hasSpecs(),
    });
  }

  /** The section and an open folder menu follow the search for specs. */
  function syncSpecUi() {
    renderSpecs();
    if (splitWasBlocked !== splitBlocked()) {
      splitWasBlocked = splitBlocked();
      // The split pane closes or returns, and the list gets its room back.
      render();
    }
    layoutBottomPanes();
    manage?.syncSpecsMenu();
  }

  function collapseAllSpecs() {
    const open = specDirPaths.filter((d) => expandedDirs.has(d));
    if (open.length > 0) {
      specLastCollapsed = open;
      open.forEach((d) => expandedDirs.delete(d));
    } else {
      specLastCollapsed.filter((d) => specDirPaths.includes(d)).forEach((d) => expandedDirs.add(d));
      specLastCollapsed = [];
    }
    persistExpandedDirs();
    renderSpecs();
  }

  function retrySpecs() {
    specFailed = false;
    if (!treeLoaded) {
      void reload();
      return;
    }
    host.specs?.source.drop();
    void refreshSpecs();
  }

  /** Asks what the folders below `dir` hold ('' is the workspace). */
  async function openLevels(dir: string, mode: LevelsMode) {
    if (host.specs?.openLevels) {
      host.specs.openLevels(dir, mode);
      return;
    }
    const source = host.specs!.source;
    const setup = specState.specFolders ?? {};
    const rows = levelRows(source.files(), weakFiles, allSpecs ?? [], setup, dir, mode !== 'ask');
    const answer = await showSpecLevels(el, {
      rows,
      mode,
      count: async (choices: LevelChoices) =>
        underRoots(await source.preview({ ...setup, levels: mergeLevels(setup.levels, choices) }), dir ? [dir] : []),
    });
    if (!answer) return;
    const levels = mergeLevels(specState.specFolders?.levels, answer.choices);
    // Nothing to show in the folder: keep the old pick.
    // A set-up of the whole workspace shows all specs, and their board.
    const pick = mode !== 'change' && answer.found ? dir : pickedFolder();
    await setPickedFolder(pick, { levels });
    if (mode === 'setup' && !dir && answer.found) host.specs!.openBoard(ALL_SPECS);
  }

  /** Opens the section on this folder ('' for all specs). */
  async function setPickedFolder(dir: string, more?: Pick<SpecFolderSetup, 'levels'>) {
    saveSpecs({
      specFolders: { ...specState.specFolders, ...more, roots: dir ? [dir] : [] },
      ...(dir ? { specsOpen: true } : {}),
    });
    if (dir) specSection?.setOpen(true);
    showSpecs();
    syncSpecUi();
    await refreshSpecs();
    // The split pane or the list may have changed with the section.
    render();
    specSection?.treeEl.querySelector<HTMLElement>('.sb-tree-item')?.focus();
  }

  /** Reads a folder that is not in the list yet, then opens it if it holds specs. */
  async function lookForSpecs(dir: string) {
    const name = dir.split('/').pop() || dir;
    specLooking = true;
    syncSpecUi();
    try {
      await readLazyDir(dir);
      render();
      await refreshSpecs();
    } catch {
      host.showNotice?.(`Could not read ${name}`);
      return;
    } finally {
      specLooking = false;
      syncSpecUi();
    }
    const clue = folderSummary?.get(dir);
    if (clue?.state === 'clear') await setPickedFolder(dir);
    else if (clue) await openLevels(dir, 'ask');
    else if (markdownFolders.has(dir)) await openLevels(dir, 'setup');
    else host.showNotice?.(`No specs found in ${name}`);
  }

  /** What the folder menu offers for specs. Only looks up what is in memory. */
  function specsMenuState(dir: string): SpecsMenuState | null {
    if (!host.specs) return null;
    if (dir === pickedFolder()) return 'showAll';
    const clue = folderSummary?.get(dir);
    if (clue) return clue.state === 'clear' ? 'open' : 'ask';
    if (host.listDir && findDirNode(cachedTree, dir)?.lazy) return 'look';
    if (folderSummary) return markdownFolders.has(dir) ? 'setup' : null;
    return specFailed ? 'failed' : 'looking';
  }

  function runSpecsMenu(state: SpecsMenuState, dir: string) {
    if (state === 'open') void setPickedFolder(dir);
    else if (state === 'ask') void openLevels(dir, 'ask');
    else if (state === 'setup') void openLevels(dir, 'setup');
    else if (state === 'showAll') void setPickedFolder('');
    else if (state === 'look') void lookForSpecs(dir);
    else if (state === 'failed') retrySpecs();
  }

  /** Opens the items above the marked one, so that it is always visible. */
  function openSpecParents() {
    let changed = false;
    for (const row of findSpecRows(specTree, isSpecRowActive)) {
      for (const dir of parentsOf(row.path)) {
        if (!isSpecPath(dir) || expandedDirs.has(dir)) continue;
        expandedDirs.add(dir);
        changed = true;
      }
    }
    if (changed) persistExpandedDirs();
  }

  function revealSpecRow(block: ScrollLogicalPosition) {
    if (!specSection?.isOpen()) return;
    specSection.treeEl.querySelector<HTMLElement>('.sb-tree-item[data-spec-key].active')?.scrollIntoView?.({ block });
  }

  function setBoardScope(scope: string) {
    boardScope = scope;
    openSpecParents();
    renderSpecs();
    revealSpecRow('nearest');
  }

  function toggleSpecNode(path: string) {
    const tree = specSection!.treeEl;
    const childrenOf = () =>
      tree.querySelector(`.sb-tree-children[data-dir-children="${CSS.escape(path)}"]`) as HTMLElement | null;
    if (!expandedDirs.has(path)) {
      expandedDirs.add(path);
      persistExpandedDirs();
      renderSpecs();
      animateFolderExpand(childrenOf(), { onComplete: () => specSection!.syncScrollbar() });
      return;
    }
    expandedDirs.delete(path);
    persistExpandedDirs();
    drawnSpecs = null;
    const row = findDirEl(path, tree);
    if (row) setDirRowExpanded(row, false);
    animateFolderCollapse(childrenOf(), () => renderSpecs());
  }

  /** Goes into the folder of a spec in the file list above. The view of changes and a filter stay on. */
  function browseToSpec(path: string, isDir: boolean) {
    const dir = isDir ? path : parentDir(path);
    if (dir !== currentBrowseDir) navigateDrillDir(dir);
    const row = isDir ? null : treeEl.querySelector<HTMLElement>(`[data-open-path="${CSS.escape(path)}"]`);
    if (!row) return;
    row.scrollIntoView?.({ block: 'nearest' });
    pulseRevealedRow(row);
  }

  /**
   * Everything up to the end of the icon opens a branch, and so does the whole row of a folder. The rest of
   * the row opens the item's board, or a file, and shows its folder in the file list above.
   */
  function activateSpecRow(row: HTMLElement, rawTarget: HTMLElement, clientX?: number) {
    const { toggleDir, specKey, specPath, specStory, specHeading, specFile, specDir } = row.dataset;
    const onLead = (): boolean =>
      Boolean(rawTarget.closest('.sb-tree-chevron, .sb-tree-type-icon')) ||
      (clientX !== undefined && clientX <= (row.querySelector('.sb-tree-type-icon')?.getBoundingClientRect().right ?? 0));
    if (toggleDir && (specFile || onLead())) {
      toggleSpecNode(toggleDir);
      return;
    }
    if (specPath) browseToSpec(specPath, specDir !== undefined);
    if (specFile && specPath) activateFile(specPath, null, { inBoardTab: true });
    else if (specStory && specPath) activateFile(specPath, specHeading ?? null, { inBoardTab: true });
    else {
      setBoardScope(specKey || ALL_SPECS);
      host.specs?.openBoard(specKey || ALL_SPECS);
    }
  }

  if (specSection) {
    const specTreeEl = specSection.treeEl;
    specTreeEl.addEventListener('click', (e) => {
      const rawTarget = e.target as HTMLElement;
      if (handleRowButtons(e)) return;
      const row = rawTarget.closest('[data-spec-key]') as HTMLElement | null;
      if (row) activateSpecRow(row, rawTarget, e.clientX);
    });
    specTreeEl.addEventListener('keydown', (e) => {
      if (handleNoteKey(e)) return;
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      const row = (e.target as HTMLElement).closest('[data-spec-key]') as HTMLElement | null;
      if (!row) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        // Enter opens the board here, so the arrow keys open and close a branch.
        if (!row.dataset.toggleDir || (row.getAttribute('aria-expanded') === 'true') === (e.key === 'ArrowRight')) return;
        e.preventDefault();
        toggleSpecNode(row.dataset.toggleDir);
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      activateSpecRow(row, e.target as HTMLElement);
    });
    specTreeEl.addEventListener('mousedown', (e) => {
      if (e.button === 1 && (e.target as HTMLElement).closest('[data-spec-key]')) e.preventDefault();
    });
    specTreeEl.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const row = (e.target as HTMLElement).closest('[data-spec-key]') as HTMLElement | null;
      const path = row && !row.dataset.specDir ? row.dataset.specPath : '';
      if (!path) return;
      e.preventDefault();
      e.stopPropagation();
      fileActivity.markSeen(path);
      const heading = row!.dataset.specHeading ?? null;
      if (host.openInNewTab) void host.openInNewTab(path, heading);
      else activateFile(path, heading);
    });
    if (typeof ResizeObserver !== 'undefined') {
      // Bookmarks that open, close or resize change the room for the section.
      if (bookmarksPane) new ResizeObserver(layoutBottomPanes).observe(bookmarksPane.el);
      new ResizeObserver(() => specSection.syncScrollbar()).observe(specTreeEl);
    }
  }

  // ---- interactions -------------------------------------------------------------

  let isSavingExpandedDirs = false;
  function persistExpandedDirs() {
    isSavingExpandedDirs = true;
    try {
      host.saveExpandedDirs(Array.from(expandedDirs));
    } finally {
      isSavingExpandedDirs = false;
    }
  }

  function persistBrowseState() {
    host.saveBrowseState?.({
      browseDir: currentBrowseDir,
      splitBrowseDir,
      splitRatio,
      splitCollapsed,
    });
  }

  function activateFile(filePath: string, headingSlug: string | null, opts?: FileOpenOptions) {
    // Opening clears its change marker, also for files shown outside the spec browser.
    fileActivity.markSeen(filePath);
    updateActivityUi();
    if (changesOnly) {
      const change = gitChangesMap.get(filePath);
      if (change) {
        if ((change.status === 'conflicted' || !isMarkdownFile(filePath)) && host.openNativeDiff) {
          void host.openNativeDiff(filePath);
          return;
        }
        host.open(filePath, headingSlug, { compareHead: true });
        return;
      }
    }
    host.open(filePath, headingSlug, opts);
  }

  function setDirRowExpanded(rowEl: HTMLElement, expanded: boolean) {
    rowEl.setAttribute('aria-expanded', String(expanded));
    const iconHost = rowEl.querySelector('.sb-tree-folder-icon');
    if (iconHost) iconHost.innerHTML = iconSvg(expanded ? 'folder-open' : 'folder', TREE_ICON);
    const chevronHost = rowEl.querySelector('.sb-tree-chevron');
    if (chevronHost) chevronHost.innerHTML = iconSvg(expanded ? 'chevron-down' : 'chevron-right', TREE_ICON);
  }

  /** Draw a folder's rows under its row, in the main tree or the split pane. */
  function insertDirChildren(
    dirRow: HTMLElement,
    dirPath: string,
    entry: { node: FileTreeNode; depth: number },
    inSplit: boolean
  ): HTMLElement {
    setDirRowExpanded(dirRow, true);
    const existingNext = dirRow.nextElementSibling as HTMLElement | null;
    if (existingNext?.classList.contains('sb-tree-children') && existingNext.dataset.dirChildren === dirPath) {
      existingNext.remove();
    }
    if (entry.node.lazy && (inSplit || !changesOnly)) loadLazyDir(dirPath);
    const build = () =>
      entry.node.lazy ? '' : renderTree(entry.node.children ?? [], '', entry.depth + 1, dirPath);
    const childrenEl = doc.createElement('div');
    childrenEl.className = 'sb-tree-children';
    childrenEl.setAttribute('data-dir-children', dirPath);
    childrenEl.style.setProperty('--sb-depth', String(entry.depth));
    childrenEl.innerHTML = inSplit ? renderFor('split', build) : build();
    dirRow.after(childrenEl);
    applyIndent();
    syncMiddleTruncation(childrenEl);
    return childrenEl;
  }

  /** A folder was opened or closed in one pane: show the same state in the other one. */
  function mirrorDirState(dirPath: string, intoSplit: boolean) {
    // The main tree only follows `expandedDirs` outside the Changes and filtered views.
    if (intoSplit ? splitBrowseDir === null : changesOnly || activeFilterQuery()) return;
    if (manage?.isEditing()) return;
    const pane = intoSplit ? splitTreeEl : treeEl;
    const dirRow = findDirEl(dirPath, pane);
    if (!dirRow) return;
    const entry = (intoSplit ? splitDirNodes : renderedDirNodes).get(dirPath);
    if (!expandedDirs.has(dirPath)) {
      setDirRowExpanded(dirRow, false);
      const childrenEl = pane.querySelector(
        `.sb-tree-children[data-dir-children="${CSS.escape(dirPath)}"]`
      ) as HTMLElement | null;
      if (childrenEl && typeof childrenEl.remove === 'function') childrenEl.remove();
    } else if (entry && typeof dirRow.after === 'function') {
      insertDirChildren(dirRow, dirPath, entry, intoSplit);
    } else if (intoSplit) {
      renderSplitPane();
    } else {
      render();
    }
  }

  function toggleFolderNode(dirPath: string, dirEl?: HTMLElement | null, inSplit = false) {
    const activeQ = inSplit ? '' : activeFilterQuery();
    if (activeQ) {
      const renderedEntry = renderedDirNodes.get(dirPath);
      const hasFilteredChildren = (renderedEntry?.node.children?.length ?? 0) > 0;
      if (hasFilteredChildren) {
        if (searchCollapsedDirs.has(dirPath)) searchCollapsedDirs.delete(dirPath);
        else searchCollapsedDirs.add(dirPath);
      } else {
        if (searchExpandedDirs.has(dirPath)) searchExpandedDirs.delete(dirPath);
        else searchExpandedDirs.add(dirPath);
      }
      render();
      return;
    }
    const inChangesTree = changesOnly && !inSplit;
    const pane = inSplit ? splitTreeEl : treeEl;
    const syncScrollUi = () => {
      if (inSplit) {
        updateSplitBreadcrumb();
        splitTreeScrollbar?.sync();
      } else {
        lastStickyKey = '';
        updateSticky();
        treeScrollbar?.sync();
      }
    };
    const expanding = inChangesTree ? changesCollapsedDirs.has(dirPath) : !expandedDirs.has(dirPath);
    const targetDirEl = dirEl ?? findDirEl(dirPath, pane);
    if (expanding) {
      const anchorTopBefore = targetDirEl
        ? targetDirEl.getBoundingClientRect().top - pane.getBoundingClientRect().top
        : null;
      if (inChangesTree) {
        changesCollapsedDirs.delete(dirPath);
      } else {
        expandedDirs.add(dirPath);
        persistExpandedDirs();
        updateCollapseAllButton();
      }
      const renderedEntry = (inSplit ? splitDirNodes : renderedDirNodes).get(dirPath);
      const canIncrementalExpand =
        !manage?.isEditing() &&
        Boolean(renderedEntry) &&
        Boolean(targetDirEl && pane.contains(targetDirEl)) &&
        typeof targetDirEl?.after === 'function';
      if (canIncrementalExpand && renderedEntry && targetDirEl) {
        const childrenEl = insertDirChildren(targetDirEl, dirPath, renderedEntry, inSplit);
        animateFolderExpand(childrenEl, { onComplete: syncScrollUi });
        syncScrollUi();
      } else if (inSplit) {
        renderSplitPane();
      } else {
        render(dirPath);
      }
      if (!inChangesTree) mirrorDirState(dirPath, !inSplit);
      if (anchorTopBefore !== null) {
        const afterEl = canIncrementalExpand && targetDirEl && pane.contains(targetDirEl)
          ? targetDirEl
          : findDirEl(dirPath, pane);
        if (afterEl) {
          const delta =
            afterEl.getBoundingClientRect().top - pane.getBoundingClientRect().top - anchorTopBefore;
          if (Math.abs(delta) > 0.5) {
            pane.scrollTop += delta;
            syncScrollUi();
          }
        }
      }
      return;
    }
    if (inChangesTree) {
      changesCollapsedDirs.add(dirPath);
    } else {
      expandedDirs.delete(dirPath);
      persistExpandedDirs();
      updateCollapseAllButton();
    }
    if (targetDirEl) {
      setDirRowExpanded(targetDirEl, false);
    }
    if (!inChangesTree) mirrorDirState(dirPath, !inSplit);
    const childrenEl = pane.querySelector(
      `.sb-tree-children[data-dir-children="${CSS.escape(dirPath)}"]`
    ) as HTMLElement | null;
    if (!inSplit) pinScrollBeforeCollapse(childrenEl);
    animateFolderCollapse(childrenEl, () => {
      if (inChangesTree ? changesCollapsedDirs.has(dirPath) : !expandedDirs.has(dirPath)) {
        if (childrenEl && pane.contains(childrenEl) && typeof childrenEl.remove === 'function') {
          childrenEl.remove();
          syncScrollUi();
        } else if (inSplit) {
          renderSplitPane();
        } else {
          render();
        }
      }
    });
  }

  function toggleHiddenSection(dirPath: string, toggleEl?: HTMLElement | null) {
    const expanding = !shownHiddenDirs.has(dirPath);
    if (expanding) {
      shownHiddenDirs.add(dirPath);
      render();
      const childrenEl = treeEl.querySelector(
        `.sb-tree-children[data-hidden-children="${CSS.escape(dirPath)}"]`
      ) as HTMLElement | null;
      animateFolderExpand(childrenEl, {
        onComplete: () => {
          updateSticky();
          treeScrollbar?.sync();
        },
      });
      return;
    }
    shownHiddenDirs.delete(dirPath);
    if (toggleEl) {
      toggleEl.setAttribute('aria-expanded', 'false');
      const chevronHost = toggleEl.querySelector('.sb-tree-chevron');
      if (chevronHost) chevronHost.innerHTML = iconSvg('chevron-right', TREE_ICON);
    }
    const childrenEl = treeEl.querySelector(
      `.sb-tree-children[data-hidden-children="${CSS.escape(dirPath)}"]`
    ) as HTMLElement | null;
    pinScrollBeforeCollapse(childrenEl);
    animateFolderCollapse(childrenEl, () => {
      if (!shownHiddenDirs.has(dirPath)) {
        render();
      }
    });
  }

  function dismissDeletedRow(rawTarget: HTMLElement): boolean {
    const ghost = rawTarget.closest('[data-dismiss-deleted]') as HTMLElement | null;
    if (!ghost?.dataset.dismissDeleted) return false;
    fileActivity.markSeen(ghost.dataset.dismissDeleted);
    render();
    return true;
  }

  function navigateDrillDir(nextDir: string, recordHistory = true) {
    const clean = normalizePath(nextDir).replace(/^\//, '');
    const changed = clean !== currentBrowseDir;
    if (recordHistory && changed) {
      browseHistory.push(currentBrowseDir);
      if (browseHistory.length > 40) browseHistory.shift();
      browseForward.length = 0;
    }
    drillBreadcrumbsExpanded = false;
    currentBrowseDir = clean;
    if (changed) persistBrowseState();
    clearCollapseMinHeight();
    updateCollapseAllButton();
    render();
    treeEl.scrollTop = 0;
  }

  function stepDrillBack(): boolean {
    if (browseHistory.length > 0) {
      const prev = browseHistory.pop()!;
      browseForward.push(currentBrowseDir);
      if (browseForward.length > 40) browseForward.shift();
      navigateDrillDir(prev, false);
      return true;
    }
    if (!currentBrowseDir) return false;
    const parent = currentBrowseDir.includes('/')
      ? currentBrowseDir.slice(0, currentBrowseDir.lastIndexOf('/'))
      : '';
    browseForward.push(currentBrowseDir);
    if (browseForward.length > 40) browseForward.shift();
    navigateDrillDir(parent, false);
    return true;
  }

  function stepDrillForward(): boolean {
    if (browseForward.length === 0) return false;
    const next = browseForward.pop()!;
    browseHistory.push(currentBrowseDir);
    if (browseHistory.length > 40) browseHistory.shift();
    navigateDrillDir(next, false);
    return true;
  }

  const createDirDblClickGuard = () => {
    let prev = '';
    let last = '';
    return {
      recordClick(dirPath: string) {
        prev = last;
        last = dirPath;
      },
      reset() {
        prev = '';
        last = '';
      },
      allowDive(dirPath: string): boolean {
        if (prev !== dirPath || last !== dirPath) return false;
        prev = '';
        last = '';
        return true;
      },
    };
  };
  const mainDirDblClick = createDirDblClickGuard();
  const splitDirDblClick = createDirDblClickGuard();

  function activateFromEvent(rawTarget: HTMLElement): boolean {
    if (dismissDeletedRow(rawTarget)) return true;
    const backBtn = rawTarget.closest('[data-drill-back]') as HTMLElement | null;
    if (backBtn) {
      stepDrillBack();
      return true;
    }
    const ellipsisBtn = rawTarget.closest('[data-drill-ellipsis]') as HTMLElement | null;
    if (ellipsisBtn) {
      drillBreadcrumbsExpanded = true;
      render();
      return true;
    }
    const navCrumb = rawTarget.closest('[data-drill-nav]') as HTMLElement | null;
    if (navCrumb && navCrumb.dataset.drillNav !== undefined) {
      if (navCrumb.dataset.drillNav !== currentBrowseDir) {
        navigateDrillDir(navCrumb.dataset.drillNav);
      } else {
        // The path follows the scroll position, so this folder can be open but scrolled past.
        treeEl.scrollTop = 0;
        updateSticky();
      }
      return true;
    }
    const hiddenTarget = rawTarget.closest('[data-toggle-hidden]') as HTMLElement | null;
    if (hiddenTarget && hiddenTarget.dataset.toggleHidden !== undefined) {
      toggleHiddenSection(hiddenTarget.dataset.toggleHidden, hiddenTarget);
      return true;
    }
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (dirTarget?.dataset.toggleDir) {
      const dirPath = dirTarget.dataset.toggleDir;
      mainDirDblClick.recordClick(dirPath);
      toggleFolderNode(dirPath, dirTarget);
      return true;
    }
    mainDirDblClick.reset();
    const target = rawTarget.closest('[data-open-path]') as HTMLElement | null;
    if (target?.dataset.openPath) {
      activateFile(target.dataset.openPath, null);
      return true;
    }
    return false;
  }

  function focusFolder(dirPath: string, targetOpenPath?: string) {
    if (changesOnly) {
      changesSwitchSeq++;
      changesOnly = false;
      syncChangesUi();
    }
    const clean = normalizePath(dirPath).replace(/^\//, '');
    if (folderDrillDownMode && !activeFilterQuery()) {
      navigateDrillDir(clean);
      if (targetOpenPath) {
        const esc = (v: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v);
        const row = treeEl.querySelector<HTMLElement>(`[data-open-path="${esc(targetOpenPath)}"]`);
        row?.scrollIntoView?.({ block: 'nearest' });
      }
      return;
    }
    expandedDirs.clear();
    if (clean) {
      for (const dir of parentsOf(clean)) expandedDirs.add(dir);
      expandedDirs.add(clean);
      revealHiddenAncestors(clean);
    }
    if (targetOpenPath) revealHiddenAncestors(targetOpenPath);
    persistExpandedDirs();
    updateCollapseAllButton();
    render();
    const esc = (v: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v);
    const rowSel = targetOpenPath
      ? `[data-open-path="${esc(targetOpenPath)}"]`
      : clean
        ? `.sb-tree-dir[data-toggle-dir="${esc(clean)}"]`
        : '';
    if (rowSel) {
      const row = treeEl.querySelector<HTMLElement>(rowSel);
      row?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  treeEl.addEventListener('dblclick', (e) => {
    if (changesOnly) return;
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget || rawTarget.closest('button') || rawTarget.closest('input')) return;
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (!dirTarget?.dataset.toggleDir) return;
    const dirPath = dirTarget.dataset.toggleDir;
    // Ignore browser dblclick when the two clicks landed on different rows (e.g. layout shift after collapsing a folder).
    if (!mainDirDblClick.allowDive(dirPath)) return;
    focusFolder(dirPath);
  });

  treeEl.addEventListener('mousedown', (e) => {
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget || rawTarget.closest('button') || rawTarget.closest('input')) return;
    if (e.button === 0 && e.detail >= 2 && rawTarget.closest('[data-toggle-dir]')) {
      e.preventDefault();
      return;
    }
    if (e.button !== 1) return;
    if (rawTarget.closest('[data-open-path]') || rawTarget.closest('[data-toggle-dir]')) e.preventDefault();
  });

  treeEl.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget || rawTarget.closest('button') || rawTarget.closest('input')) return;
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (dirTarget?.dataset.toggleDir) {
      e.preventDefault();
      e.stopPropagation();
      openSplitFolder(dirTarget.dataset.toggleDir);
      return;
    }
    const target = rawTarget.closest('[data-open-path]') as HTMLElement | null;
    const path = target?.dataset.openPath;
    if (!path) return;
    e.preventDefault();
    e.stopPropagation();
    fileActivity.markSeen(path);
    if (host.openInNewTab) void host.openInNewTab(path, null);
    else activateFile(path, null);
  });

  function activateSplitFromEvent(rawTarget: HTMLElement): boolean {
    if (dismissDeletedRow(rawTarget)) return true;
    if (rawTarget.closest('[data-split-close]')) {
      closeSplitFolder();
      return true;
    }
    if (rawTarget.closest('[data-drill-back]')) {
      stepSplitBack();
      return true;
    }
    if (rawTarget.closest('[data-drill-ellipsis]')) {
      splitBreadcrumbsExpanded = true;
      renderSplitPane();
      return true;
    }
    const navCrumb = rawTarget.closest('[data-drill-nav]') as HTMLElement | null;
    if (navCrumb && navCrumb.dataset.drillNav !== undefined) {
      navigateSplitDir(navCrumb.dataset.drillNav);
      return true;
    }
    const hiddenTarget = rawTarget.closest('[data-toggle-hidden]') as HTMLElement | null;
    if (hiddenTarget && hiddenTarget.dataset.toggleHidden !== undefined) {
      const key = hiddenTarget.dataset.toggleHidden;
      if (splitShownHiddenDirs.has(key)) splitShownHiddenDirs.delete(key);
      else splitShownHiddenDirs.add(key);
      renderSplitPane();
      return true;
    }
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (dirTarget?.dataset.toggleDir) {
      const dirPath = dirTarget.dataset.toggleDir;
      splitDirDblClick.recordClick(dirPath);
      toggleFolderNode(dirPath, dirTarget, true);
      return true;
    }
    const fileTarget = rawTarget.closest('[data-open-path]') as HTMLElement | null;
    if (fileTarget?.dataset.openPath) {
      activateFile(fileTarget.dataset.openPath, null);
      return true;
    }
    splitDirDblClick.reset();
    return false;
  }

  splitTreeEl.addEventListener('click', (e) => {
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget) return;
    if (handleRowClick(e)) return;
    if (activateSplitFromEvent(rawTarget)) return;
    if (rawTarget.closest('.sb-fb-drill-bar') && !rawTarget.closest('button')) {
      toggleSplitCollapsed();
    }
  });

  splitTreeEl.addEventListener('scroll', () => {
    updateSplitBreadcrumb();
  }, { passive: true });

  const SPLIT_WHEEL_SCALE = 0.45;
  splitTreeEl.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey || e.deltaY === 0) return;
    const maxScroll = splitTreeEl.scrollHeight - splitTreeEl.clientHeight;
    if (maxScroll <= 0) return;
    const deltaPx =
      e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * splitTreeEl.clientHeight : e.deltaY;
    const atTop = splitTreeEl.scrollTop <= 0 && deltaPx < 0;
    const atBottom = splitTreeEl.scrollTop >= maxScroll && deltaPx > 0;
    if (atTop || atBottom) return;
    e.preventDefault();
    splitTreeEl.scrollTop = Math.max(0, Math.min(maxScroll, splitTreeEl.scrollTop + deltaPx * SPLIT_WHEEL_SCALE));
  }, { passive: false });

  splitTreeEl.addEventListener('dblclick', (e) => {
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget || rawTarget.closest('button') || rawTarget.closest('input')) return;
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (dirTarget?.dataset.toggleDir) {
      if (!splitDirDblClick.allowDive(dirTarget.dataset.toggleDir)) return;
      navigateSplitDir(dirTarget.dataset.toggleDir);
      return;
    }
    if (rawTarget.closest('.sb-fb-drill-bar')) {
      toggleSplitCollapsed();
    }
  });

  splitTreeEl.addEventListener('mousedown', (e) => {
    if (e.button === 3 || e.button === 4) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.button !== 1) return;
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget || rawTarget.closest('button') || rawTarget.closest('input')) return;
    if (rawTarget.closest('[data-open-path]') || rawTarget.closest('[data-toggle-dir]')) e.preventDefault();
  });

  splitTreeEl.addEventListener('mouseup', (e) => {
    if (e.button === 3) {
      e.preventDefault();
      e.stopPropagation();
      stepSplitBack();
    } else if (e.button === 4) {
      e.preventDefault();
      e.stopPropagation();
      stepSplitForward();
    }
  });

  splitTreeEl.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget || rawTarget.closest('button') || rawTarget.closest('input')) return;
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (dirTarget?.dataset.toggleDir) {
      e.preventDefault();
      e.stopPropagation();
      navigateSplitDir(dirTarget.dataset.toggleDir);
      return;
    }
    const fileTarget = rawTarget.closest('[data-open-path]') as HTMLElement | null;
    if (!fileTarget?.dataset.openPath) return;
    e.preventDefault();
    e.stopPropagation();
    const path = fileTarget.dataset.openPath;
    fileActivity.markSeen(path);
    if (host.openInNewTab) void host.openInNewTab(path, null);
    else activateFile(path, null);
  });

  splitTreeEl.addEventListener('keydown', (e) => {
    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget) return;
    if (handleNoteKey(e)) return;
    // Ctrl/Cmd+Backspace is a delete shortcut (file management), not "back".
    if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !rawTarget.closest('input')) {
      e.preventDefault();
      e.stopPropagation();
      stepSplitBack();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (rawTarget.closest('button')) return;
      if (activateSplitFromEvent(rawTarget)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });

  // Tabbing onto a row selects it, so Delete, F2 and cut act on what has focus.
  splitTreeEl.addEventListener('keyup', (e) => {
    if (e.key === 'Tab') manage?.selectRow(e.target);
  });

  attachPaneResize(splitBarEl, splitPaneEl, {
    available: getSplitAvailableHeight,
    current: () => splitPaneEl.offsetHeight || getSplitAvailableHeight() * splitRatio,
    set: (height, avail) => {
      splitRatio = height / avail;
      layoutSplitPane();
    },
    done: persistBrowseState,
    enabled: () => splitBrowseDir !== null,
  });

  collapseAllBtnEl.addEventListener('click', () => {
    clearCollapseMinHeight();
    const dirs = activeCollapseDirPaths();
    const anyExpanded = dirs.some((d) => expandedDirs.has(d));
    if (anyExpanded) {
      lastCollapsedDirs = dirs.filter((d) => expandedDirs.has(d));
      // In the full file list, folders that no longer exist go too.
      if (dirs === cachedDirPaths) expandedDirs.forEach((d) => !isSpecPath(d) && expandedDirs.delete(d));
      else dirs.forEach((d) => expandedDirs.delete(d));
    } else {
      const restorable = restorableCollapsedDirs(dirs);
      if (restorable.length === 0) return;
      restorable.forEach((d) => expandedDirs.add(d));
      lastCollapsedDirs = [];
    }
    persistExpandedDirs();
    updateCollapseAllButton();
    render();
  });

  const isEditableKeyTarget = (target: EventTarget | null): boolean => {
    const node = target as HTMLElement | null;
    if (!node) return false;
    const tag = node.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (node.isContentEditable) return true;
    return typeof node.closest === 'function'
      ? Boolean(node.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'))
      : false;
  };

  const handleDrillHistoryKey = (e: KeyboardEvent) => {
    if (!isDrillDownActive() || e.isComposing || manage?.isEditing() || isEditableKeyTarget(e.target)) return;
    if (specSection?.el.contains?.(e.target as Node | null)) return;
    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      if (stepDrillBack()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  };

  const handleDrillMouseDown = (e: MouseEvent) => {
    if (!isDrillDownActive() || (e.button !== 3 && e.button !== 4)) return;
    e.preventDefault();
  };

  const handleDrillMouseUp = (e: MouseEvent) => {
    if (!isDrillDownActive() || (e.button !== 3 && e.button !== 4)) return;
    const moved = e.button === 3 ? stepDrillBack() : stepDrillForward();
    if (moved) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  el.addEventListener('keydown', handleDrillHistoryKey);
  el.addEventListener('mousedown', handleDrillMouseDown);
  el.addEventListener('mouseup', handleDrillMouseUp);
  if (host.nativeContextMenu) {
    doc.addEventListener('keydown', (e) => {
      if (el.contains?.(e.target as Node | null)) return;
      handleDrillHistoryKey(e);
    });
    doc.addEventListener('mousedown', (e) => {
      if (el.contains?.(e.target as Node | null)) return;
      handleDrillMouseDown(e);
    });
    doc.addEventListener('mouseup', (e) => {
      if (el.contains?.(e.target as Node | null)) return;
      handleDrillMouseUp(e);
    });
  }

  let filterTimer: ReturnType<typeof setTimeout> | null = null;
  /** Trees at least this big redraw slowly: wait for a typing pause and show a loading bar meanwhile. */
  const SLOW_TREE_NODES = 500;

  function onFilterChanged() {
    clearCollapseMinHeight();
    filterClearEl.hidden = searchEl.value === '';
    if (filterTimer) {
      clearTimeout(filterTimer);
      filterTimer = null;
    }
    const activeQ = activeFilterQuery();
    searchCollapsedDirs.clear();
    if (!activeQ) {
      searchExpandedDirs.clear();
      isFiltering = false;
      syncBusyBar();
      if (lastRenderedFilter) {
        render();
      } else {
        lastSearchResult = null;
        syncFilterNote(null);
      }
      return;
    }
    if (cachedTreeNodeCount < SLOW_TREE_NODES) {
      isFiltering = false;
      syncBusyBar();
      render();
      return;
    }
    isFiltering = true;
    syncBusyBar();
    filterTimer = setTimeout(() => {
      filterTimer = null;
      render();
      isFiltering = false;
      syncBusyBar();
    }, FILTER_PAUSE_MS);
  }
  function clearFilter() {
    if (searchEl.value === '') return;
    searchEl.value = '';
    onFilterChanged();
  }
  searchEl.addEventListener('input', onFilterChanged);
  searchEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || searchEl.value === '') return;
    // Clear first; a second Escape reaches the host (e.g. closes the drawer).
    e.preventDefault();
    e.stopPropagation();
    clearFilter();
  });
  filterClearEl.addEventListener('click', () => {
    clearFilter();
    searchEl.focus();
  });

  treeEl.addEventListener(
    'scroll',
    () => {
      stickyAll = false;
      syncCollapseMinHeightOnScroll();
      updateSticky();
    },
    { passive: true }
  );

  function requestFileNote(path: string, anchorEl: Element) {
    const r = anchorEl.getBoundingClientRect();
    host.onAddFileNote?.(path, { top: r.top, left: r.left, bottom: r.bottom, right: r.right });
  }

  function handleCopyMdClick(e: Event): boolean {
    const copyBtn = (e.target as HTMLElement).closest('[data-copy-md-path]') as HTMLElement | null;
    if (!copyBtn?.dataset.copyMdPath) return false;
    e.stopPropagation();
    const text = workspaceMarkdownLink(copyBtn.dataset.copyMdPath);
    if (host.fileOp) {
      void host.fileOp({ op: 'copyText', text });
    } else {
      void doc.defaultView?.navigator?.clipboard?.writeText?.(text);
    }
    copyBtn.classList.add('is-copied');
    copyBtn.innerHTML = iconSvg('check', 12);
    setTimeout(() => {
      copyBtn.classList.remove('is-copied');
      copyBtn.innerHTML = iconSvg('cite', 12);
    }, 1200);
    return true;
  }

  function handleDiscardClick(e: Event): boolean {
    const discardBtn = (e.target as HTMLElement).closest('[data-discard-path]') as HTMLElement | null;
    if (!discardBtn?.dataset.discardPath) return false;
    e.stopPropagation();
    runDiscardChanges(discardBtn.dataset.discardPath);
    return true;
  }

  /** Row buttons and selection clicks, the same in both panes: true when nothing else should happen. */
  function handleRowClick(e: MouseEvent): boolean {
    return handleRowButtons(e) || (manage?.handleClick(e) ?? false);
  }

  function handleRowButtons(e: MouseEvent): boolean {
    if (handleDiscardClick(e)) return true;
    if (handleCopyMdClick(e)) return true;
    const noteBtn = (e.target as HTMLElement).closest('[data-add-file-note]') as HTMLElement | null;
    if (noteBtn?.dataset.addFileNote) {
      e.stopPropagation();
      requestFileNote(noteBtn.dataset.addFileNote, noteBtn.closest('.sb-tree-item') ?? noteBtn);
      return true;
    }
    return false;
  }

  /** "N" on a focused row adds a review note to that file or folder. */
  function handleNoteKey(e: KeyboardEvent): boolean {
    if (!review.active || !host.onAddFileNote) return false;
    if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return false;
    const row = (e.target as HTMLElement).closest('.sb-tree-item[data-open-path], .sb-tree-item[data-toggle-dir]') as HTMLElement | null;
    const targetPath = row?.dataset.specKey !== undefined ? row.dataset.specPath : row?.dataset.openPath || row?.dataset.toggleDir;
    if (!row || !targetPath) return false;
    e.preventDefault();
    requestFileNote(targetPath, row);
    return true;
  }

  treeEl.addEventListener('click', (e) => {
    const rawTarget = e.target as HTMLElement;
    const repoToggleBtn = rawTarget.closest('[data-repo-toggle]') as HTMLElement | null;
    if (repoToggleBtn && repoToggleBtn.dataset.repoToggle !== undefined) {
      e.stopPropagation();
      const repoRoot = repoToggleBtn.dataset.repoToggle;
      if (collapsedRepos.has(repoRoot)) collapsedRepos.delete(repoRoot);
      else collapsedRepos.add(repoRoot);
      render();
      return;
    }
    const repoCommitBtn = rawTarget.closest('[data-repo-commit]') as HTMLElement | null;
    if (repoCommitBtn && repoCommitBtn.dataset.repoCommit !== undefined) {
      e.stopPropagation();
      runCommitAndPush(repoCommitBtn.dataset.repoCommit, repoCommitBtn.dataset.repoName);
      return;
    }
    const repoDiscardBtn = rawTarget.closest('[data-repo-discard]') as HTMLElement | null;
    if (repoDiscardBtn && repoDiscardBtn.dataset.repoDiscard !== undefined) {
      e.stopPropagation();
      runDiscardChanges(undefined, repoDiscardBtn.dataset.repoDiscard, repoDiscardBtn.dataset.repoName);
      return;
    }
    if (handleRowClick(e)) return;
    activateFromEvent(rawTarget);
  });
  treeEl.addEventListener('keydown', (e) => {
    if (handleNoteKey(e)) return;
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (activateFromEvent(e.target as HTMLElement)) e.preventDefault();
  });

  const manage = host.fileOp
    ? attachFileManagement({
        doc,
        hostEl: el,
        treeEl,
        splitTreeEl,
        getSplitDir: () => splitBrowseDir ?? '',
        fileOp: (op) => host.fileOp!(op),
        selection,
        activePath: () => activePath,
        render: () => {
          if (treeEl.querySelector('.sb-fb-name-input')) {
            selection.clear();
            if (activePath) selection.add(activePath);
          }
          render();
        },
        reload,
        isExpanded: (dir) => expandedDirs.has(dir),
        expandDir(dir) {
          if (expandedDirs.has(dir)) return;
          expandedDirs.add(dir);
          persistExpandedDirs();
          updateCollapseAllButton();
          render(dir);
        },
        open: (path) => activateFile(path, null),
        openInNewTab: (path) => {
          fileActivity.markSeen(path);
          updateActivityUi();
          if (host.openInNewTab) void host.openInNewTab(path, null);
          else host.open(path, null);
        },
        onBookmark: host.bookmarks
          ? (relPath, kind) => host.bookmarks!.addBookmarkFromTree(relPath, kind)
          : undefined,
        onSearchFolder: host.searchFolder ? (dirPath) => host.searchFolder!(dirPath) : undefined,
        onSplitFolder: (dirPath) => openSplitFolder(dirPath),
        onRemoveWorkspaceFolder: host.removeWorkspaceFolder
          ? (dirPath) => {
              void host.removeWorkspaceFolder!(dirPath).then(() => reload());
            }
          : undefined,
        isDirGitTracked: host.getGitSetupState ? isDirGitTracked : undefined,
        onInitGit: host.initGitFolders
          ? (dirPath) => {
              void host.initGitFolders!([dirPath]).then((res) => {
                if (res.error) host.showNotice?.(res.error);
                else host.showNotice?.(`Version history turned on for ${dirPath}`);
                void refreshGitSetupState();
              });
            }
          : undefined,
        nativeContextMenu: host.nativeContextMenu,
        canReveal: host.canReveal,
        getWorkspaceRoot: () => host.getWorkspaceRoot?.() || bookmarksRaw?.workspaceRoot || '',
        getCurrentDir: () => (isDrillDownActive() ? currentBrowseDir : ''),
        isDrillDown: () => isDrillDownActive(),
        showNotice: host.showNotice,
        isPathHidden: (p) => userHiddenPaths.has(p),
        onToggleHide: toggleHidePath,
        specTreeEl: specSection?.treeEl,
        specSectionEl: specSection?.el,
        specsMenu: specsMenuState,
        onSpecsMenu: runSpecsMenu,
        canSplit: () => !splitBlocked(),
      })
    : null;

  function revealHiddenAncestors(relPath: string) {
    const clean = normalizePath(relPath).replace(/^\//, '');
    const parts = clean.split('/').filter(Boolean);
    let nodes: FileTreeNode[] | undefined = cachedTree;
    for (let i = 0; i < parts.length && nodes; i++) {
      const node: FileTreeNode | undefined = nodes.find((n) => n.name === parts[i]);
      if (!node) break;
      if (isNodeHidden(node)) {
        shownHiddenDirs.add(parts.slice(0, i).join('/'));
      }
      nodes = node.children;
    }
  }

  function pulseRevealedRow(row: HTMLElement | null | undefined) {
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    revealedEl?.classList.remove('is-revealed');
    revealedEl = row ?? null;
    if (!row) return;
    row.classList.remove('is-revealed');
    void row.offsetWidth;
    row.classList.add('is-revealed');
    revealTimer = setTimeout(() => {
      row.classList.remove('is-revealed');
      if (revealedEl === row) revealedEl = null;
      revealTimer = null;
    }, 1600);
  }

  return {
    el,
    headerActionsEl,
    searchEl,
    reload,
    render: () => render(),
    setHiddenPaths(paths) {
      const next = new Set(
        (paths ?? [])
          .filter((p): p is string => typeof p === 'string' && p.length > 0)
          .map((p) => normalizePath(p).replace(/\/+$/, ''))
      );
      if (next.size === userHiddenPaths.size && Array.from(next).every((p) => userHiddenPaths.has(p))) {
        return;
      }
      userHiddenPaths = next;
      if (cachedTree.length > 0) render();
    },
    setFileSort(next) {
      const nextMode = next === 'updated' ? 'updated' : 'name';
      if (nextMode === sortMode) return;
      sortMode = nextMode;
      sortBtnEl.setAttribute('aria-pressed', String(sortMode === 'updated'));
      sortBtnEl.title = sortMode === 'updated' ? 'Ordered by updated time (click for name order)' : 'Order by updated time';
      if (!changesOnly) return;
      if (sortMode === 'updated') {
        if (cachedTree.length === 0) {
          refreshMtimesAndRender(false);
        } else if (fileMtimes.size > 0) {
          render();
          refreshMtimesAndRender(false);
        } else {
          refreshMtimesAndRender(true);
        }
      } else if (cachedTree.length > 0) {
        render();
      }
    },
    setGitChanges: applyGitChanges,
    setActivePath(path) {
      const changedActive = path !== activePath && Boolean(path);
      // Selection follows the open file, so a folder clicked earlier does not stay marked.
      if (changedActive && !selection.has(path)) {
        selection.clear();
        selection.add(path);
      }
      activePath = path;
      if (path !== BOARD_VIEW_PATH) boardScope = '';
      openSpecParents();
      if (path) {
        fileActivity.markSeen(path);
        revealHiddenAncestors(path);
        const clean = normalizePath(path).replace(/^\//, '');
        const parts = clean.split('/').filter(Boolean);
        let changed = false;
        for (let i = 0; i < parts.length - 1; i++) {
          const dir = parts.slice(0, i + 1).join('/');
          if (!expandedDirs.has(dir)) {
            expandedDirs.add(dir);
            changed = true;
          }
        }
        if (changed) persistExpandedDirs();
      }
      updateActivityUi();
      updateCollapseAllButton();
      if (pinnedBookmarksMode) syncBookmarksPane();
      render();
      revealSpecRow(changedActive ? 'center' : 'nearest');
      if (path) {
        const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(path) : path;
        const row = treeEl.querySelector<HTMLElement>(`[data-open-path="${escaped}"]`);
        row?.scrollIntoView?.({ block: changedActive ? 'center' : 'nearest' });
        if (changedActive) pulseRevealedRow(row);
      }
    },
    setBrowseState(state) {
      if (!state) return;
      let changed = false;
      if (typeof state.browseDir === 'string') {
        const nextBrowseDir = normalizePath(state.browseDir).replace(/^\//, '');
        if (nextBrowseDir !== currentBrowseDir) {
          currentBrowseDir = nextBrowseDir;
          changed = true;
        }
      }
      if (state.splitBrowseDir === null) {
        if (splitBrowseDir !== null) {
          splitBrowseDir = null;
          splitCollapsed = false;
          splitBrowseHistory = [];
          splitBrowseForward = [];
          splitBreadcrumbsExpanded = false;
          splitCrumbsBuild = null;
          splitSegmentCount = 0;
          splitTreeEl.innerHTML = '';
          changed = true;
        }
      } else if (typeof state.splitBrowseDir === 'string') {
        const nextSplitDir = normalizePath(state.splitBrowseDir).replace(/^\//, '');
        if (nextSplitDir !== splitBrowseDir) {
          splitBrowseDir = nextSplitDir;
          splitBreadcrumbsExpanded = false;
          changed = true;
        }
      }
      if (typeof state.splitRatio === 'number' && Number.isFinite(state.splitRatio)) {
        const clamped = Math.max(0.1, Math.min(0.9, state.splitRatio));
        if (Math.abs(clamped - splitRatio) > 0.001) {
          splitRatio = clamped;
          changed = true;
        }
      }
      if (typeof state.splitCollapsed === 'boolean' && state.splitCollapsed !== splitCollapsed) {
        splitCollapsed = state.splitCollapsed;
        changed = true;
      }
      if (!changed) return;
      layoutBottomPanes();
      updateCollapseAllButton();
      if (cachedTree.length > 0) render();
    },
    setBookmarksData(data) {
      bookmarksRaw = data;
      syncBookmarksPane();
    },
    setBookmarksState(state) {
      bookmarksPane?.setState(state);
    },
    setPinnedBookmarksMode(enabled) {
      const next = Boolean(enabled);
      if (next === pinnedBookmarksMode) return;
      pinnedBookmarksMode = next;
      syncBookmarksPane();
    },
    setFolderDrillDownMode(enabled) {
      const next = Boolean(enabled);
      if (next === folderDrillDownMode) return;
      folderDrillDownMode = next;
      collapseAllBtnEl.hidden = false;
      if (next && activePath && !currentBrowseDir) {
        currentBrowseDir = getDirectParentDir(activePath);
      }
      updateCollapseAllButton();
      if (cachedTree.length > 0) render();
    },
    revealFolder(relPath) {
      const clean = normalizePath(relPath).replace(/^\//, '');
      specSection?.setFull(false);
      if (folderDrillDownMode && !activeFilterQuery()) {
        focusFolder(clean);
        return;
      }
      if (!clean) {
        treeEl.scrollTop = 0;
        return;
      }
      revealHiddenAncestors(clean);
      const parts = clean.split('/').filter(Boolean);
      let changed = false;
      for (let i = 0; i < parts.length; i++) {
        const dir = parts.slice(0, i + 1).join('/');
        if (!expandedDirs.has(dir)) {
          expandedDirs.add(dir);
          changed = true;
        }
      }
      if (changed) {
        persistExpandedDirs();
        updateCollapseAllButton();
      }
      render();
      const row = findDirEl(clean);
      row?.scrollIntoView?.({ block: 'center' });
      pulseRevealedRow(row);
    },
    setExpandedDirs(dirs) {
      const next = restoreExpandedDirs(dirs);
      let changed = next.size !== expandedDirs.size;
      if (!changed) {
        for (const dir of next) {
          if (!expandedDirs.has(dir)) {
            changed = true;
            break;
          }
        }
      }
      if (!changed) return false;
      expandedDirs.clear();
      for (const dir of next) expandedDirs.add(dir);
      updateCollapseAllButton();
      return true;
    },
    recordActivity,
    recordActivityBatch,
    noteRewrittenFiles,
    isUpdating: (path) => fileActivity.isUpdating(path),
    changeOf,
    markSeen(path) {
      fileActivity.markSeen(path);
      updateActivityUi();
    },
    setReviewState(state) {
      review = state;
      render();
    },
    setIndexing(active) {
      if (isIndexing === active) return;
      isIndexing = active;
      syncBusyBar();
      syncFilterNote();
      setIndexStatus(active ? 'Indexing workspace files' : '');
    },
    setSpecState(state) {
      const choices = (v: FileBrowserSpecState) => JSON.stringify([v.specFolders, v.specStatuses]);
      const same = choices(state) === choices(specState);
      // The web host sends each saved setting back at once. A redraw here would cut off the motion of the folder.
      if (same && isSavingExpandedDirs) return;
      const statusesChanged = JSON.stringify(state.specStatuses) !== JSON.stringify(specState.specStatuses);
      specState = state;
      if (!specSection) return;
      // Saved values from elsewhere: ignore what is not the right type.
      if (typeof state.specsOpen === 'boolean' && state.specsOpen !== specSection.isOpen()) specSection.setOpen(state.specsOpen);
      if (typeof state.specsHeight === 'number' && Number.isFinite(state.specsHeight)) specSection.setHeight(state.specsHeight);
      if (statusesChanged) specModel = null;
      if (same) {
        syncSpecUi();
        render();
        return;
      }
      showSpecs();
      syncSpecUi();
      render();
      void refreshSpecs();
    },
    openAsSpecs(relPath) {
      void setPickedFolder(normalizePath(relPath).replace(/^\//, ''));
    },
    setBoardScope,
    runMenuAction(action, targetPath) {
      manage?.runMenuAction(action, targetPath);
    },
  };
}
