import type { SpecPageSpot, SpecPageView } from '../../shared/src/specs.ts';
import type {
  BootstrapData, CommentOrigin, ExternalChangeEvent, FileActivityEvent, FileMetadata, FileOp, FileOpResult,
  FileTreeNode, FindReferencesResult, GitCommitAndPushResult, GitDiscardResult, GitLogResult, GitSelectionLogResult,
  GitSetupState, GitWorkingChange, OpenTabItem, RemoteFileLink, ReviewSyncState, ReviewedScanResult, SendToChatOutcome,
  SendToChatPayload, UndoHistorySnapshot, UndoHistoryWindow, UserSettings,
} from '../../shared/src/adapterTypes.ts';
import type {
  RemoteCliAction,
  RemoteCliActionResult,
  RemoteCliStatus,
  RemoteCommentsFetchResult,
  RemoteTicketRef,
  RemoteTrackerPlatform,
} from '../../shared/src/remoteComments.ts';
import type {
  RemoteCommentPostPayload,
  RemoteCommentPostResult,
  RemoteImageFetchRequest,
  RemoteImageFetchResult,
} from '../../shared/src/remoteCommentsReply.ts';
import type { RemoteTicketStatusResult } from '../../shared/src/remoteStatus.ts';
import type { AccessHistoryEntry } from './accessHistory.ts';
import type { TextHit } from './search.ts';
import type { ReadSpecFile, SavedSpecStore } from './specSource.ts';

export type * from '../../shared/src/adapterTypes.ts';

export interface RemoteCommentsAccess {
  checkStatus(platform: RemoteTrackerPlatform): Promise<RemoteCliStatus>;
  fetchComments(ticket: RemoteTicketRef, options?: { forceRefresh?: boolean }): Promise<RemoteCommentsFetchResult>;
  runAction(platform: RemoteTrackerPlatform, action: RemoteCliAction): Promise<RemoteCliActionResult>;
  /** The current status of a ticket, for the Board, the List and the header of a spec. */
  fetchStatus?(ticket: RemoteTicketRef): Promise<RemoteTicketStatusResult>;
  fetchImage?(req: RemoteImageFetchRequest): Promise<RemoteImageFetchResult>;
  postComment?(payload: RemoteCommentPostPayload): Promise<RemoteCommentPostResult>;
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
  /** True when the host can run local CLIs (az / twg) to fetch remote ADO/Jira comments. */
  remoteComments?: boolean;
  /** True when the host opened the workspace in read-only mode (e.g., corporate browser policy blocked writes). */
  readOnly?: boolean;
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
  /** Lets the specs read what these links (workspace paths) lead to outside the workspace. */
  allowSpecLinks?(links: string[]): Promise<void>;
  /** Takes that back. */
  disallowSpecLinks?(links: string[]): Promise<void>;
  /** Scans the folders and reads the files again, also what the host keeps. All pages then hear that everything changed. */
  refreshFiles?(): Promise<void>;
  readTextFile?(relativePath: string, docRelativePath?: string): Promise<string>;
  readBinary?(relativePath: string, docRelativePath?: string): Promise<Uint8Array>;
  getAssetUrl?(relativePath: string, docRelativePath?: string): Promise<string>;
  getFileInfo?(relativePath: string, docRelativePath?: string): Promise<FileMetadata>;
  openExternal?(relativePath: string, docRelativePath?: string): Promise<void>;
  /** null: no Git, no remote, a detached HEAD, or a host that is not known. */
  getRemoteFileLink?(relativePath: string): Promise<RemoteFileLink | null>;
  saveFile(relativePath: string, content: string): Promise<void>;
  /**
   * '' means that no file is open. `headingSlug` and `line` say where to land when the host shows the
   * file in another tab instead of this one. `boardScope` is the board that the tab shows now ('' as
   * the path), or showed before this file.
   */
  openFile(
    relativePath: string,
    opts?: {
      headingSlug?: string | null;
      line?: number;
      boardScope?: string;
      view?: SpecPageView;
      from?: SpecPageSpot;
      deferTabSwap?: boolean;
    }
  ): Promise<void>;
  /** With `BOARD_VIEW_PATH`, opens a spec board, and `headingSlug` is its scope. */
  openInNewTab?(
    relativePath: string,
    headingSlug?: string | null,
    docRelativePath?: string,
    /** Opens the page of a spec on this tab, always in a new tab. */
    view?: SpecPageView
  ): Promise<void>;
  /** The tab of the spec page that this page was opened for. */
  initialView?: SpecPageView;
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
        /** 1-based line of the file to scroll to and highlight. */
        line?: number;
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
  /** Find Markdown and HTML files in the workspace that link to `relativePath`. */
  findReferences?(relativePath: string, opts?: { signal?: AbortSignal }): Promise<FindReferencesResult>;
  /** Another view (the VS Code sidebar) asked for the board of an item. */
  onOpenBoard?(callback: (scope: string) => void): () => void;
  /** Another view (the VS Code sidebar) asked to open the Spec Folders page in the main tab. */
  onOpenSpecFolders?(callback: (dir: string, mode: 'ask' | 'setup' | 'change') => void): () => void;
  /** A file or folder was dragged out of the VS Code sidebar. Only an open Spec Folders page uses it. */
  onOfferSpecExample?(callback: (path: string) => void): () => void;
  /** The host's file tree asked to search inside a folder (e.g. VS Code sidebar menu). */
  onSearchInFolder?(callback: (relativePath: string) => void): () => void;
  /** Settings changed in another tab or the VS Code sidebar (keeps bookmarks/recents in sync live). */
  onSettingsChanged?(callback: (settings: UserSettings) => void): () => void;
  /** Reveal and expand a folder in the host's sidebar file browser (when sidebarFileBrowser is true). */
  revealFolder?(relativePath: string, options?: { onlyIfVisible?: boolean }): Promise<void>;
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
  /** Local CLI bridge for remote ADO/Jira comments (VS Code desktop host only). */
  remoteComments?: RemoteCommentsAccess;
}
