import type { AccessHistoryEntry } from './accessHistory.ts';
import type { Bookmark, BookmarkFolder } from './bookmarks.ts';
import type { TextHit } from './search.ts';
import type { SpecFolderSetup, StatusSetup } from './specBoard.ts';
import type { ReadSpecFile, SavedSpecStore } from './specSource.ts';
import type { SpecSort, SpecView } from './specView.ts';

export interface FileTreeNode {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  children?: FileTreeNode[];
  /** Folder not read yet (dependency / build folder): its children come from `listDir` when opened. */
  lazy?: boolean;
  /** True when marked hidden by the OS (e.g. Windows Hidden attribute / macOS hidden flag). */
  hidden?: boolean;
  /** Last modified timestamp (ms), when available. */
  mtimeMs?: number;
  /** True when the entry is a symbolic link. */
  symlink?: boolean;
  /** True for a top-level folder of a multi-root workspace (never for an ordinary folder). */
  workspaceRoot?: boolean;
}

export interface FileMetadata {
  name: string;
  size: number;
  modifiedAt: string;
}

export interface UserSettings {
  fontSize: 'small' | 'medium' | 'large';
  /** Reading font: bundled Inter (default), bundled Geist, or the VS Code UI font. */
  fontFamily?: 'inter' | 'geist' | 'vscode';
  /** Code block & monospace font: bundled OpenMono (default), bundled JetBrains Mono, or the VS Code editor font. */
  codeFontFamily?: 'open-mono' | 'jetbrains' | 'vscode';
  theme?: 'auto' | 'light' | 'dark';
  diffMode?: 'sticky' | 'flash';
  /** Experimental: track and highlight outside changes since last review (default off). */
  outsideChangeHighlights?: boolean;
  /** Experimental: make bookmarked folders browseable in place and act as drag-to-move targets (default off). */
  pinnedBookmarks?: boolean;
  /** File tree sort order: alphabetical by name (default) or most recently updated first. */
  fileSort?: 'name' | 'updated';
  /** Workspace-relative file or folder paths hidden from the sidebar view by the user. */
  hiddenPaths?: string[];
  /** VS Code host: hide its file-path breadcrumb bar while a viewer tab is active (default on). */
  autoHideBreadcrumbs?: boolean;
  ideTheme?: 'light' | 'dark';
  /** Active host contrast level (VS Code High Contrast Light/Dark -> 'high'). */
  ideContrast?: 'standard' | 'high';
  tableColWidths?: Record<string, number[]>;
  drawerPinned?: boolean;
  drawerWidth?: number;
  contentWidth?: 'centered' | 'full';
  rightPanelCollapsed?: boolean;
  rightPanelWidth?: number;
  rightPanelTab?: 'outline' | 'comments' | 'history';
  fileMetadataCollapsed?: boolean;
  detailsCollapsed?: boolean;
  rawFrontmatter?: boolean;
  expandedDirs?: string[];
  /** Bookmarks & navigation state. */
  bookmarks?: Bookmark[];
  bookmarkFolders?: BookmarkFolder[];
  /** Most recently opened bookmark ids (newest first, capped at ~10). */
  recentBookmarks?: string[];
  /** Most recently opened workspace-relative file paths (newest first, capped at ~20). */
  recentFiles?: string[];
  /** Search scope used by navbar and home-page search. */
  searchScope?: 'spec' | 'full';
  bookmarksOpen?: boolean;
  bookmarksHeight?: number;
  collapsedBookmarkFolders?: string[];
  /** Main file browser current drill-down folder ('' = root). */
  browseDir?: string;
  /** Split file browser folder path (null/undefined = closed, '' = root). */
  splitBrowseDir?: string | null;
  /** Split file browser height ratio (0..1). */
  splitRatio?: number;
  /** Whether the split file browser pane is collapsed. */
  splitCollapsed?: boolean;
  /** Specs section, saved per workspace: open (unset: open) and height. */
  specsOpen?: boolean;
  specsHeight?: number;
  /** Spec board, saved per workspace: folder and status corrections, sort, board or list, item on the board ('' while a file is open). */
  specFolders?: SpecFolderSetup;
  specStatuses?: StatusSetup;
  specSort?: SpecSort;
  specView?: SpecView;
  specScope?: string;
}

export type AuthorUncertaintyReason =
  | 'squashed-multi-author'
  | 'different-committer'
  | 'merge-commit'
  | 'unknown-or-bot';

export interface AuthorUncertainty {
  reason: AuthorUncertaintyReason;
  /** Plain-English explanation shown in the tooltip. */
  details: string;
}

export interface GitCommitInfo {
  hash: string;
  shortHash: string;
  /** First line of the commit message. */
  subject: string;
  authorName: string;
  /** ISO 8601. */
  authorDate: string;
  authorUncertainty?: AuthorUncertainty;
  /** True when reachable from the upstream remote branch, false when local-only/unpushed. */
  remoteSynced?: boolean;
}

export interface GitSelectionCommitInfo extends GitCommitInfo {
  /** Historical Markdown text of the tracked lines at this commit. */
  sliceText: string;
}

export type GitSelectionLogResult =
  | {
      status: 'ok';
      commits: GitSelectionCommitInfo[];
      changedSinceHead: boolean;
      hasMore: boolean;
    }
  | { status: 'not-repo' }
  | { status: 'no-git' };

export type LocalSnapshotSource = 'save' | 'external';

export interface LocalSnapshotInfo {
  id: string;
  /** ISO 8601 timestamp when the snapshot was captured. */
  savedAt: string;
  source: LocalSnapshotSource;
}

/** History of one file. `not-repo`: not in a Git repository; `no-git`: Git is not available. */
export type GitLogResult =
  | {
      status: 'ok';
      /** Newest first; follows renames. */
      commits: GitCommitInfo[];
      /** The file on disk differs from the last commit. */
      changedSinceHead: boolean;
      hasMore: boolean;
      /** Uncommitted local snapshots (newest first), cleared once committed. */
      localSnapshots?: LocalSnapshotInfo[];
    }
  | { status: 'not-repo' }
  | { status: 'no-git' };

export type GitChangeStatus = 'modified' | 'added' | 'deleted' | 'untracked' | 'conflicted';

export interface GitWorkingChange {
  path: string;
  status: GitChangeStatus;
  staged: boolean;
  repoRoot?: string;
  repoName?: string;
}

export interface GitCommitAndPushResult {
  committed: boolean;
  pushed: boolean;
  noRemote?: boolean;
  message?: string;
  error?: string;
}

export interface GitDiscardResult {
  discarded: boolean;
  canceled?: boolean;
  error?: string;
}

export interface GitSetupFolder {
  path: string;
  name: string;
}

export interface GitSetupState {
  gitInstalled: boolean;
  dontAskAgain: boolean;
  trackedRoots: string[];
  untrackedFolders: GitSetupFolder[];
}

/** Read-only Git access (present when `capabilities.gitHistory` is true). */
export interface GitHistoryAccess {
  getLog(relativePath: string, opts?: { skip?: number; limit?: number }): Promise<GitLogResult>;
  getFileAtCommit(relativePath: string, hash: string): Promise<string>;
  getSelectionLog?(
    relativePath: string,
    opts: { startLine: number; endLine: number; skip?: number; limit?: number }
  ): Promise<GitSelectionLogResult>;
  getStatus?(): Promise<GitWorkingChange[]>;
  onStatusChanged?(callback: (changes: GitWorkingChange[]) => void): () => void;
  suggestCommitMessage?(repoRoot?: string): Promise<{ message: string; error?: string }>;
  commitAndPush?(opts?: { generateMessage?: boolean; message?: string; repoRoot?: string }): Promise<GitCommitAndPushResult>;
  discardChanges?(path?: string, repoRoot?: string): Promise<GitDiscardResult>;
  getSetupState?(): Promise<GitSetupState>;
  initFolders?(paths: string[], dontAskAgain?: boolean): Promise<{ initialized: string[]; error?: string }>;
  setSetupDontAsk?(value: boolean): Promise<void>;
}

export type CommentOrigin =
  | {
      status: 'committed';
      authorName: string;
      authorDate: string;
      verified: boolean;
      authorUncertainty?: AuthorUncertainty;
    }
  | { status: 'draft'; authorName?: string }
  | { status: 'unavailable' };

export interface GitCommentAccess {
  getOrigin(relativePath: string, commentId: string): Promise<CommentOrigin>;
}

export interface StorageCapabilities {
  gitHistory: boolean;
  gitFetch: boolean;
  gitPush: boolean;
  /**
   * The host has its own file list beside the editor (VS Code sidebar view).
   * The viewer then has no file drawer or Files button, and leaves Ctrl+B to the host.
   */
  sidebarFileBrowser?: boolean;
  /**
   * The file list is a full-height left panel beside the toolbar and document, shown/hidden by the
   * toolbar button; no hover, pin or close.
   */
  dockedFilePanel?: boolean;
  /** The host shows the open file's path itself (VS Code's tab and breadcrumbs): the toolbar leaves it out. */
  hostShowsFilePath?: boolean;
  /**
   * The host can open a file in a text editor (VS Code). Without it, HTML pages offer an in-page
   * "View source" instead, since a web page cannot start programs on the computer.
   */
  openInTextEditor?: boolean;
  /** True when the host opened the workspace in read-only mode (e.g., corporate browser policy blocked writes). */
  readOnly?: boolean;
}

export interface ExternalChangeEvent {
  path: string;
  content: string;
  htmlDiagrams?: Record<string, string>;
}

/** Review mode state shared with other file lists (the VS Code sidebar). */
export interface ReviewSyncState {
  active: boolean;
  /** Notes per relative file path. */
  counts: Record<string, number>;
}

/**
 * File management request from a file list. Paths are workspace-relative;
 * '' is the workspace root. The host asks the user before anything risky
 * (delete, link updates on move) and reports problems itself.
 */
export type FileOp =
  | { op: 'rename'; path: string; newName: string }
  | { op: 'move'; paths: string[]; targetDir: string }
  | { op: 'copy'; paths: string[]; targetDir: string }
  | { op: 'duplicate'; paths: string[] }
  | { op: 'clipboard'; paths: string[]; cut: boolean }
  | { op: 'paste'; targetDir: string }
  | { op: 'delete'; paths: string[] }
  | { op: 'newFile'; dir: string; name: string }
  | { op: 'newFolder'; dir: string; name: string }
  | { op: 'import'; targetDir: string; files: { name: string; base64: string }[]; dirs?: string[] }
  | { op: 'importUris'; targetDir: string; uris: string[] }
  | { op: 'pickImport'; targetDir: string }
  | { op: 'copyPath'; paths: string[] }
  | { op: 'copyText'; text: string }
  | { op: 'reveal'; path: string }
  | { op: 'openWith'; path: string };

/** What a file operation created or moved to (workspace-relative paths). */
export interface FileOpResult {
  paths: string[];
}

export interface FileActivityEvent {
  path: string;
  kind: 'created' | 'changed' | 'deleted';
}

export interface BootstrapData {
  settings: UserSettings;
  workspaceRoot: string;
  /** Name of the project, for the title of Home. Default: the last part of `workspaceRoot`. */
  workspaceName?: string;
  accessHistory: AccessHistoryEntry[];
  theme: 'light' | 'dark';
  activePath: string;
  initialHeading: string | null;
  initialFileText?: string;
  initialReviewedCopy?: string | null;
  /** Board that Back opens, if this tab took the place of the tab with the board. */
  backBoard?: string;
  canSendToChat?: boolean;
}

export type SendToChatOutcome = 'prefilled' | 'clipboard';

export interface SendToChatPayload {
  text: string;
  filePaths?: string[];
  preserveFocus?: boolean;
}

export interface OpenTabItem {
  id: string;
  /** Workspace-relative path (empty string for Home tab). */
  path: string;
  /** Optional display title (defaults to filename or 'Home'). */
  title?: string;
  /** True for the currently active tab. */
  active?: boolean;
  /** True when the tab has unsaved edits. */
  dirty?: boolean;
  /** False when the host cannot close this tab, so no Close button is shown. */
  canClose?: boolean;
}

export interface StorageAdapter {
  readonly capabilities: StorageCapabilities;
  getBootstrap?(): Promise<BootstrapData>;
  getActivePath(): Promise<string>;
  listTree(rootPath?: string): Promise<FileTreeNode[]>;
  /** One level of a `lazy` folder from `listTree` (its sub-folders are lazy too). */
  listDir?(relativePath: string): Promise<FileTreeNode[]>;
  readFile(relativePath: string): Promise<string>;
  /**
   * Text of several Markdown files in one call, for the spec board. Files that are missing,
   * unreadable, too large, not Markdown or outside the workspace are left out or have no text.
   */
  readMarkdownFiles?(relativePaths: string[]): Promise<ReadSpecFile[]>;
  /** Hosts that keep the found specs, so that a new page need not read all Markdown files. */
  savedSpecs?: SavedSpecStore;
  /** Scans the folders and reads the files again, also what the host keeps. All pages then hear that everything changed. */
  refreshFiles?(): Promise<void>;
  readTextFile?(relativePath: string, docRelativePath?: string): Promise<string>;
  readBinary?(relativePath: string, docRelativePath?: string): Promise<Uint8Array>;
  getAssetUrl?(relativePath: string, docRelativePath?: string): Promise<string>;
  getFileInfo?(relativePath: string, docRelativePath?: string): Promise<FileMetadata>;
  openExternal?(relativePath: string, docRelativePath?: string): Promise<void>;
  saveFile(relativePath: string, content: string): Promise<void>;
  /**
   * '' means that no file is open. `headingSlug` and `line` say where to land when the host shows the
   * file in another tab instead of this one. `boardScope` is the board that the tab shows now ('' as
   * the path), or showed before this file.
   */
  openFile(relativePath: string, opts?: { headingSlug?: string | null; line?: number; boardScope?: string }): Promise<void>;
  /** With `BOARD_VIEW_PATH`, opens a spec board, and `headingSlug` is its scope. */
  openInNewTab?(
    relativePath: string,
    headingSlug?: string | null,
    docRelativePath?: string
  ): Promise<void>;
  consumeInitialHeading?(relativePath: string): Promise<string | null>;
  openSourceFile?(relativePath: string, docRelativePath?: string): Promise<void>;
  readHtmlDiagrams(docRelativePath: string, paths: string[]): Promise<Record<string, string>>;
  saveHtmlDiagram(docRelativePath: string, relativePath: string, html: string): Promise<void>;
  copyToClipboard(text: string, label?: string): Promise<void>;
  /** Save an exported file (for example, diagram SVG/PNG/HTML) via the host save dialog when supported. */
  saveExportedFile?(filename: string, dataUrl: string): Promise<boolean>;
  /** Copy citations and pre-fill the host IDE's AI chat box when supported. */
  sendToChat?(payload: SendToChatPayload): Promise<SendToChatOutcome>;
  openMergeEditor(relativePath: string): Promise<void>;
  /** Open the host IDE's native diff or merge editor for a file (VS Code only). */
  openNativeDiff?(relativePath: string): Promise<void>;
  /** Last modified timestamps (ms) keyed by workspace-relative path for "updated time" sorting. */
  getFileMtimes?(): Promise<Record<string, number>>;
  getSettings(): Promise<UserSettings>;
  saveSettings(settings: UserSettings): Promise<void>;
  getTheme?(): Promise<'light' | 'dark'>;
  onExternalChange(callback: (event: ExternalChangeEvent) => void): () => void;
  /** Fires whenever a watched file is written, created or deleted outside the browser. */
  onFileActivity?(
    callback: (relativePath: string, kind?: 'created' | 'changed' | 'deleted') => void
  ): () => void;
  /** Batched file activity events with parent directories affected by creations/deletions. */
  onFileActivityBatch?(callback: (events: FileActivityEvent[], changedDirs: string[]) => void): () => void;
  /**
   * The app itself saved these files, in this view or another one, so they are no outside changes.
   * Without paths, a whole folder changed and any file can have new text.
   */
  onFilesRewritten?(callback: (paths?: string[]) => void): () => void;
  onDiagramSaved?(callback: (relativePath: string) => void): () => void;
  onSwitchFile?(
    callback: (
      path: string,
      headingSlug?: string | null,
      opts?: {
        compareHead?: boolean;
        compareBaseText?: string;
        compareLabel?: string;
        /** Set when the open file itself was renamed or moved: its earlier path. Unsaved edits follow it. */
        movedFrom?: string;
      }
    ) => void
  ): () => void;
  onThemeChanged?(callback: (theme: 'light' | 'dark') => void): () => void;
  /** Folders opened or closed in another file list (VS Code sidebar or another tab). */
  onExpandedDirsChanged?(callback: (dirs: string[]) => void): () => void;
  /** Review mode turned on/off or its notes changed (so the sidebar can show counts). */
  reviewStateChanged?(state: ReviewSyncState): void;
  /**
   * Save a review-mode snip (PNG crop) as a temporary file the agent can read.
   * `fileName` is a plain `name.png`; returns its relative path.
   */
  saveReviewSnip?(fileName: string, pngBase64: string): Promise<string>;
  /**
   * Save a pasted image asset into `<docDir>/assets/` relative to the active Markdown file.
   * Returns the relative Markdown link path (e.g. `assets/pasted-20261209-221500.png`).
   */
  savePastedAsset?(docRelativePath: string, fileName: string, base64: string): Promise<string>;
  /** Delete all temporary review snips (called when review mode starts). */
  clearReviewSnips?(): Promise<void>;
  /** The host opened a file the spec browser cannot show while review mode is on. */
  onReviewNotice?(callback: (relPath: string) => void): void;
  /** Another file list (the VS Code sidebar) asked for a whole-file review note. */
  onAddFileNoteRequest?(
    callback: (relativePath: string, anchor?: { top: number; left: number; bottom: number; right: number }) => void
  ): () => void;
  /** Rename, move, copy, delete, add files... (the file list's file management). */
  fileOp?(op: FileOp): Promise<FileOpResult>;
  /** Files were moved, created or deleted by a file list: reload the tree. */
  onTreeChanged?(callback: () => void): () => void;
  /** Host requests releasing heavy off-screen/cached resources (e.g. for older background tabs). */
  onTrimMemory?(callback: () => void): () => void;
  /**
   * Host hid or showed this page's tab. VS Code hides a webview's frame, not its document, so
   * `document.visibilityState` stays `visible` there and the page cannot tell by itself.
   */
  onTabVisibility?(callback: (visible: boolean) => void): () => void;
  /**
   * Host wants to unload this hidden page and load it again on return. The page saves its state and
   * returns true, or returns false when something in it would not come back.
   */
  onUnloadRequest?(callback: () => boolean): () => void;
  addWorkspaceFolder?(): Promise<void>;
  removeWorkspaceFolder?(dirPath?: string): Promise<void>;
  /** Version history (VS Code only). */
  git?: GitHistoryAccess;
  gitComments?: GitCommentAccess;
  /**
   * The file as the user last reviewed it (kept by the host, outside the workspace), or null
   * when none is kept. Opening a file highlights everything changed since this copy.
   */
  getReviewedCopy?(relativePath: string): Promise<string | null>;
  /** Remember the file as reviewed (after Accept, Save, or a first open). */
  saveReviewedCopy?(relativePath: string, text: string): Promise<void>;
  /** Forget a file's reviewed copy (a deleted file whose deletion was accepted). */
  deleteReviewedCopy?(relativePath: string): Promise<void>;
  /**
   * Compare every Markdown file with its reviewed copy (Changes list, run once per folder open).
   * Files without a copy get their current text as the copy (baseline) while there is room.
   */
  scanReviewedCopies?(): Promise<ReviewedScanResult>;
  /** Another spec browser tab saved or forgot a reviewed copy: refresh that file's changes. */
  onReviewedCopyChanged?(callback: (relativePath: string) => void): () => void;
  /** Workspace root identifier for absolute bookmark paths (disk path in VS Code, picked folder name in web). */
  getWorkspaceRoot?(): Promise<string>;
  /** Full-text search across indexed and live workspace files. */
  searchText?(
    query: string,
    opts?: { limit?: number; scope?: 'spec' | 'full'; withinPath?: string; signal?: AbortSignal }
  ): Promise<TextHit[]>;
  /** Another view (the VS Code sidebar) asked for the board of an item. */
  onOpenBoard?(callback: (scope: string) => void): () => void;
  /** The host's file tree asked to search inside a folder (e.g. VS Code sidebar menu). */
  onSearchInFolder?(callback: (relativePath: string) => void): () => void;
  /** Settings changed in another tab or the VS Code sidebar (keeps bookmarks/recents in sync live). */
  onSettingsChanged?(callback: (settings: UserSettings) => void): () => void;
  /** Reveal and expand a folder in the host's sidebar file browser (when sidebarFileBrowser is true). */
  revealFolder?(relativePath: string): Promise<void>;
  /** Workspace-scoped file access history (newest first). */
  getAccessHistory?(): Promise<AccessHistoryEntry[]>;
  saveAccessHistory?(entries: AccessHistoryEntry[]): Promise<void>;
  onAccessHistoryChanged?(callback: (entries: AccessHistoryEntry[]) => void): () => void;
  /**
   * State this tab saved earlier (see `ui/viewState.ts`), read once at startup. A host that unloads
   * hidden tabs and reloads them later (VS Code) keeps it across the reload; untrusted, so the page validates it.
   */
  getViewState?(): unknown;
  /** Keep the tab's state for the next load of this tab. Called often (debounced), so it must be cheap. */
  saveViewState?(state: unknown): void;
  /** The first load is done: the host may now send messages it held back while the page was unloaded. */
  viewReady?(): void;
  /** Load persisted undo/redo history snapshot for a file (returns null when none is stored). */
  loadUndoHistory?(relativePath: string): Promise<UndoHistorySnapshot | null>;
  /** Persist undo/redo history snapshot for a file. */
  saveUndoHistory?(relativePath: string, snapshot: UndoHistorySnapshot): Promise<void>;
  /** Load a bounded window of undo/redo steps around `targetIndex` from disk. */
  loadUndoWindow?(
    relativePath: string,
    opts?: { targetIndex?: number; expectedCurrentText?: string; windowSize?: number }
  ): Promise<UndoHistoryWindow | null>;
  /** Persist the active RAM window to disk, merging with older steps stored on disk. */
  saveUndoWindow?(
    relativePath: string,
    window: UndoHistoryWindow
  ): Promise<{ total: number; index: number } | void>;
  /** Open an external http(s)/mailto URL via the host's native handler (e.g., VS Code Trusted Domains). */
  openExternalUrl?(url: string): Promise<void>;
  /** Clear all locally persisted app data (reviewed copies, undo history, access history, settings, saved folder). */
  clearAllLocalData?(): Promise<void>;
  /** Notify the host when the active file or diagram has unsaved edits (used by IDE hosts on tab close). */
  dirtyStateChanged?(state: {
    dirty: boolean;
    path: string;
    content: string | null;
    /** The disk version `content` was edited from, so a late save can detect outside changes. */
    baseText: string | null;
  }): void;
  /** Save a standalone exported HTML review document (native Save dialog in IDE, download in browser). */
  exportHtmlFile?(suggestedFileName: string, html: string): Promise<boolean>;
  /** Pick a previously exported HTML file to import review comments from. */
  pickHtmlFile?(): Promise<{ name: string; content: string } | null>;
  /** List all open tabs tracked by the host (IDE panels or browser tabs). */
  getOpenTabs?(): Promise<OpenTabItem[]>;
  /** Subscribe to open-tab count or dirty-state changes from the host. */
  onOpenTabsChanged?(cb: () => void): () => void;
  /** Switch focus to an open tab by its id. */
  switchToTab?(tabId: string): Promise<void>;
  /** Close an open tab by its id. */
  closeTab?(tabId: string): Promise<void>;
}

export interface UndoHistorySnapshot {
  entries: string[];
  index: number;
}

export interface UndoHistoryWindow {
  entries: string[];
  startIndex: number;
  index: number;
  total: number;
}

export interface ReviewedScanResult {
  /** Markdown files whose text differs from their reviewed copy. */
  changed: string[];
  /** Files that have a reviewed copy but no longer exist. */
  deleted: string[];
  /** Markdown files left without a copy (over the size limit, or the copy limit is reached). */
  untracked: number;
}
