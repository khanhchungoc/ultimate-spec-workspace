/**
 * The messages between the extension and its two pages: the spec browser and the sidebar.
 * Both sides use these types, so the compiler reports a message that one side does not handle.
 * Only types: this file is part of the extension and of the pages.
 */
import type { AccessHistoryEntry } from '../../../shared/src/accessHistory.ts';
import type {
  BootstrapData, CommentOrigin, ConfirmDialogRequest, ExternalChangeEvent, FileActivityEvent, FileMetadata, RemoteFileLink, FileOp,
  FileOpResult, FileTreeNode, FindReferencesResult, GitCommitAndPushResult, GitDiscardResult, GitLogResult,
  GitSelectionLogResult, GitSetupState, GitWorkingChange, OpenTabItem, ReviewedScanResult, ReviewSyncState,
  SendToChatOutcome, SendToChatPayload, UndoHistorySnapshot, UndoHistoryWindow, UserSettings,
} from '../../../shared/src/adapterTypes.ts';
import type { TextHit } from '../../../shared/src/search.ts';
import type { SpecLevelsMode, SpecPageSpot, SpecPageView } from '../../../shared/src/specs.ts';
import type {
  RemoteCliAction,
  RemoteCliActionResult,
  RemoteCliStatus,
  RemoteCommentsFetchResult,
  RemoteTicketRef,
  RemoteTrackerPlatform,
} from '../../../shared/src/remoteComments.ts';
import type {
  RemoteCommentPostPayload,
  RemoteCommentPostResult,
  RemoteImageFetchRequest,
  RemoteImageFetchResult,
} from '../../../shared/src/remoteCommentsReply.ts';
import type { RemoteTicketStatusResult } from '../../../shared/src/remoteStatus.ts';
import type { MenuAction } from './menuActions.ts';

export type RemoteCommentsHostRequest =
  | { op: 'checkStatus'; platform: RemoteTrackerPlatform }
  | { op: 'fetchComments'; ticket: RemoteTicketRef; forceRefresh?: boolean }
  | { op: 'fetchStatus'; ticket: RemoteTicketRef }
  | { op: 'runAction'; platform: RemoteTrackerPlatform; action: RemoteCliAction }
  | { op: 'fetchImage'; req: RemoteImageFetchRequest }
  | { op: 'postComment'; payload: RemoteCommentPostPayload };

export type RemoteCommentsHostResponse =
  | RemoteCliStatus
  | RemoteCommentsFetchResult
  | RemoteCliActionResult
  | RemoteImageFetchResult
  | RemoteCommentPostResult
  | RemoteTicketStatusResult;

/** A request of the page, and what the extension answers. */
interface Call<Args = NoArgs, Result = void> {
  args: Args;
  result: Result;
}
type NoArgs = Record<never, never>;
type Calls<Table> = { [K in keyof Table]: Call<object, unknown> };

export type ArgsOf<Table extends Calls<Table>, K extends keyof Table> = Table[K]['args'];
export type ResultOf<Table extends Calls<Table>, K extends keyof Table> = Table[K]['result'];

/** The fields of each member of a union. */
type FieldsOf<T> = T extends unknown ? keyof T : never;

/**
 * A message as the extension gets it. The type of the message picks the `case`, but its fields are
 * `unknown`: they come from a page, so the extension checks each one before use.
 */
export type Untrusted<Table extends Calls<Table>> = {
  [K in keyof Table]: { type: K; id?: unknown } & { [F in FieldsOf<Table[K]['args']>]?: unknown };
}[keyof Table];

/** The answer to a request. */
export interface ResponseEvent {
  type: 'response';
  id: unknown;
  ok: boolean;
  data?: unknown;
  error?: string;
}

interface FileArgs {
  relativePath: string;
  /** The document with the link to the file, if the path is relative to it. */
  docRelativePath?: string;
}
interface CommitArgs {
  generateMessage?: boolean;
  message?: string;
  repoRoot?: string;
}
/** `text` is null for a file that is too large. */
interface MarkdownFile {
  path: string;
  text: string | null;
  stamp: string;
}
interface NoteAnchor {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** Requests that both pages send. */
interface CommonCalls {
  listTree: Call<{ rootPath?: string }, FileTreeNode[]>;
  listDir: Call<{ relativePath: string }, FileTreeNode[]>;
  readMarkdownFiles: Call<{ relativePaths: string[] }, MarkdownFile[]>;
  refreshFiles: Call;
  /** The found specs are only kept for the pages: the extension does not look inside. */
  loadSpecs: Call<{ setup: string; relativePaths: string[] }, unknown>;
  saveSpecs: Call<{ setup: string; files: [path: string, stamp: string | null][]; found: unknown }>;
  getSettings: Call<NoArgs, UserSettings>;
  saveSettings: Call<{ settings: UserSettings }>;
  getWorkspaceRoot: Call<NoArgs, string>;
  getTheme: Call<NoArgs, 'light' | 'dark'>;
  fileOp: Call<{ op: FileOp }, FileOpResult>;
  addWorkspaceFolder: Call;
  removeWorkspaceFolder: Call<{ dirPath?: string }>;
  getFileMtimes: Call<NoArgs, Record<string, number>>;
  openNativeDiff: Call<{ relativePath: string }>;
  gitGetStatus: Call<NoArgs, GitWorkingChange[]>;
  gitGetSetupState: Call<NoArgs, GitSetupState>;
  gitInitFolders: Call<{ paths: string[]; dontAskAgain?: boolean }, { initialized: string[]; error?: string }>;
  gitSetSetupDontAsk: Call<{ value: boolean }>;
  gitSuggestCommitMessage: Call<{ repoRoot?: string }, { message: string; error?: string }>;
  gitCommitAndPush: Call<CommitArgs, GitCommitAndPushResult>;
  gitDiscardChanges: Call<{ path?: string; repoRoot?: string }, GitDiscardResult>;
}

/** Requests of the spec browser page. */
export interface SpecCalls extends CommonCalls {
  getBootstrap: Call<NoArgs, BootstrapData>;
  getActivePath: Call<NoArgs, string>;
  readFile: Call<{ relativePath: string }, string>;
  readTextFile: Call<FileArgs, string>;
  readBinary: Call<FileArgs, Uint8Array>;
  getAssetUrl: Call<FileArgs, string>;
  getFileInfo: Call<FileArgs, FileMetadata>;
  openExternal: Call<FileArgs>;
  getRemoteFileLink: Call<{ relativePath: string }, RemoteFileLink | null>;
  openExternalUrl: Call<{ url: string }>;
  saveFile: Call<{ relativePath: string; content: string }>;
  openFile: Call<{ relativePath: string; headingSlug?: string | null; boardScope?: string; view?: SpecPageView; from?: SpecPageSpot; deferTabSwap?: boolean }>;
  openInNewTab: Call<FileArgs & { headingSlug?: string | null; view?: SpecPageView }>;
  consumeInitialHeading: Call<{ relativePath: string }, string | null>;
  openSourceFile: Call<FileArgs>;
  readHtmlDiagrams: Call<{ docRelativePath: string; paths: string[] }, Record<string, string>>;
  saveHtmlDiagram: Call<{ docRelativePath: string; relativePath: string; html: string }>;
  exportHtmlFile: Call<{ suggestedFileName: string; html: string }, boolean>;
  pickHtmlFile: Call<NoArgs, { name: string; content: string } | null>;
  copyToClipboard: Call<{ text: string; label?: string }>;
  saveExportedFile: Call<{ filename: string; dataUrl: string }, boolean>;
  sendToChat: Call<SendToChatPayload, SendToChatOutcome>;
  saveReviewSnip: Call<{ fileName: string; pngBase64: string }, string>;
  savePastedAsset: Call<{ docRelativePath: string; fileName: string; base64: string }, string>;
  clearReviewSnips: Call;
  reviewStateChanged: Call<{ state: ReviewSyncState }>;
  getOpenTabs: Call<NoArgs, OpenTabItem[]>;
  switchToTab: Call<{ tabId: string }>;
  closeTab: Call<{ tabId: string }>;
  openMergeEditor: Call<{ relativePath: string }>;
  getAccessHistory: Call<NoArgs, AccessHistoryEntry[]>;
  saveAccessHistory: Call<{ entries: AccessHistoryEntry[] }>;
  searchText: Call<{ query: string; limit?: number; scope?: 'spec' | 'full'; withinPath?: string }, TextHit[]>;
  findReferences: Call<{ relativePath: string }, FindReferencesResult>;
  takePendingSearchFolder: Call<NoArgs, string | null>;
  takePendingOpenBoard: Call<NoArgs, string | null>;
  takePendingSpecFolders: Call<NoArgs, { dir: string; mode: SpecLevelsMode } | null>;
  revealFolder: Call<{ relativePath: string; onlyIfVisible?: boolean }>;
  getReviewedCopy: Call<{ relativePath: string }, string | null>;
  saveReviewedCopy: Call<{ relativePath: string; text: string }>;
  deleteReviewedCopy: Call<{ relativePath: string }>;
  scanReviewedCopies: Call<NoArgs, ReviewedScanResult>;
  gitGetLog: Call<{ relativePath: string; skip?: number; limit?: number }, GitLogResult>;
  gitGetSelectionLog: Call<
    { relativePath: string; startLine: number; endLine: number; skip?: number; limit?: number },
    GitSelectionLogResult
  >;
  gitGetFileAtCommit: Call<{ relativePath: string; hash: string }, string>;
  gitGetCommentOrigin: Call<{ relativePath: string; commentId: string }, CommentOrigin>;
  loadUndoHistory: Call<{ relativePath: string }, UndoHistorySnapshot | null>;
  saveUndoHistory: Call<{ relativePath: string; snapshot: UndoHistorySnapshot }>;
  loadUndoWindow: Call<
    { relativePath: string; opts?: { targetIndex?: number; expectedCurrentText?: string; windowSize?: number } },
    UndoHistoryWindow | null
  >;
  saveUndoWindow: Call<{ relativePath: string; window: UndoHistoryWindow }, { total: number; index: number } | void>;
  /** Workspace paths of links that lead outside. The host works out where they lead. */
  allowSpecLinks: Call<{ links: string[] }>;
  disallowSpecLinks: Call<{ links: string[] }>;
  clearAllLocalData: Call;
  remoteComments: Call<{ request: RemoteCommentsHostRequest }, RemoteCommentsHostResponse>;
}

/** Messages of the spec browser page without an answer. */
export interface SpecNotes {
  viewReady: Call;
  /** The page saved its state and can be unloaded. */
  unloadReady: Call;
  /** `requestId` is the id of the `searchText` request. */
  cancelSearch: Call<{ requestId: number }>;
  /** `requestId` is the id of the `findReferences` request. */
  cancelFindReferences: Call<{ requestId: number }>;
  confirmDialogResult: Call<{ dialogId: number; choice: string | null }>;
  dirtyStateChanged: Call<{ dirty: boolean; path: string; content: string | null; baseText: string | null }>;
}

export type SpecPageMessage = Untrusted<SpecCalls & SpecNotes>;

/** What a page can do with a file that it shows after `switchFile`. */
export interface SwitchFileOptions {
  compareHead?: boolean;
  compareBaseText?: string;
  compareLabel?: string;
  /** Set when the open file itself was moved: its earlier path. */
  movedFrom?: string;
  /** 1-based line of the file to scroll to and highlight. */
  line?: number;
}

/** Events for both pages. */
type CommonEvent =
  | ResponseEvent
  | { type: 'fileActivity'; path: string; kind?: FileActivityEvent['kind'] }
  | { type: 'fileActivityBatch'; events: FileActivityEvent[]; changedDirs: string[] }
  /** Without paths, a whole folder changed. */
  | { type: 'filesRewritten'; paths?: string[] }
  | { type: 'gitStatusChanged'; changes: GitWorkingChange[] }
  | { type: 'themeChanged'; theme: 'light' | 'dark' }
  | { type: 'settingsChanged'; settings: UserSettings }
  | { type: 'expandedDirs'; dirs: string[] }
  /** Read the file list again. */
  | { type: 'reload' };

/** What the extension sends to the spec browser page. */
export type SpecEvent =
  | CommonEvent
  | ({ type: 'externalChange' } & ExternalChangeEvent)
  | { type: 'reviewedCopyChanged'; path: string }
  | { type: 'switchFile'; path: string; headingSlug?: string | null; opts?: SwitchFileOptions }
  | { type: 'diagramSaved'; relativePath: string }
  | { type: 'syntaxColors'; css: string }
  | { type: 'accessHistoryChanged'; entries: AccessHistoryEntry[] }
  | { type: 'searchInFolder'; path: string }
  | { type: 'openBoard'; scope: string }
  | { type: 'openSpecFolders'; dir: string; mode: SpecLevelsMode }
  | { type: 'offerSpecExample'; path: string }
  | { type: 'addFileNote'; path: string; anchor?: NoteAnchor }
  | { type: 'reviewNotice'; path: string }
  | { type: 'openTabsChanged' }
  | { type: 'trimMemory' }
  | { type: 'tabVisibility'; visible: boolean }
  | { type: 'unloadRequest' }
  | { type: 'confirmDialog'; dialogId: number; request: ConfirmDialogRequest };

/** Requests of the sidebar page. */
export interface SidebarCalls extends CommonCalls {
  openBoard: Call<{ scope: string }>;
  openSpecFolders: Call<{ dir: string; mode: SpecLevelsMode }>;
  offerSpecExample: Call<{ path: string }>;
  copyToClipboard: Call<{ text: string }>;
  showNotice: Call<{ message: string }>;
  getActiveFile: Call<NoArgs, { path: string; shown: boolean }>;
  getActivityLog: Call<NoArgs, { path: string; kind: FileActivityEvent['kind'] | 'seen'; ageMs: number }[]>;
  getReviewState: Call<NoArgs, ReviewSyncState>;
  getIndexingState: Call<NoArgs, boolean>;
  addFileNote: Call<{ relativePath: string; anchor?: NoteAnchor }>;
  searchInFolder: Call<{ relativePath: string }>;
  saveExpandedDirs: Call<{ dirs: string[] }>;
  open: Call<{
    relativePath: string;
    headingSlug: string | null;
    opts?: { compareHead?: boolean; inBoardTab?: boolean };
  }>;
  openInNewTab: Call<{ relativePath: string; headingSlug: string | null }>;
}

export type SidebarPageMessage = Untrusted<SidebarCalls>;

/** What the extension sends to the sidebar page. */
export type SidebarEvent =
  | CommonEvent
  | { type: 'activeFile'; path: string; shown: boolean }
  | { type: 'reviewState'; state: ReviewSyncState }
  | { type: 'revealFolder'; path: string }
  | { type: 'indexingState'; active: boolean }
  | { type: 'menuAction'; action: MenuAction; targetPath: string | null };
