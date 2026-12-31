/** The data that a host and the page exchange. `StorageAdapter` in ui-core says how. */
import type { SpecPageSpot, SpecPageView } from './specs.ts';
import type { AccessHistoryEntry } from './accessHistory.ts';
import type { Bookmark, BookmarkFolder } from './bookmarks.ts';
import type { RemoteCommentsConfig } from './remoteComments.ts';
import type { SpecFolderSetup, SpecSort, SpecView, StatusSetup } from './specs.ts';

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
  /** Where a symbolic link leads, when the host knows it. */
  link?: {
    /** Absolute real path, for display. */
    real: string;
    /** Workspace path of the target, in the form of `path` ('' for the root folder). Absent outside the workspace. */
    inside?: string;
    /** Outside the workspace: the highest folder of the same Git repository that several links may share. */
    top?: string;
    /** Outside the workspace: the target holds a workspace folder, so it is no folder to add. */
    around?: boolean;
    /** Outside the workspace: the user lets the specs read the target. */
    allowed?: boolean;
  };
  /** True for a top-level folder of a multi-root workspace (never for an ordinary folder). */
  workspaceRoot?: boolean;
}

export interface FileMetadata {
  name: string;
  size: number;
  modifiedAt: string;
}

/** The page of a file on its Git host, on the current branch. No `url`: the file or branch is not pushed yet. */
export interface RemoteFileLink {
  service: 'GitHub' | 'GitLab' | 'Bitbucket' | 'Azure DevOps';
  url?: string;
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
  /** The folder columns stay open as a pane under the toolbar, and the height of that pane. */
  folderPanePinned?: boolean;
  folderPaneHeight?: number;
  /** The height chosen for the folder dropdown. Absent or 0: it fits its content. */
  folderDropHeight?: number;
  contentWidth?: 'centered' | 'full';
  rightPanelCollapsed?: boolean;
  rightPanelWidth?: number;
  rightPanelTab?: 'outline' | 'comments' | 'references' | 'history';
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
  /** Remote ADO/Jira backlog comments setup and learned workspace rule. */
  remoteComments?: RemoteCommentsConfig;
  specStatuses?: StatusSetup;
  specSort?: SpecSort;
  specView?: SpecView;
  specScope?: string;
  /** Spec board, saved per workspace (personal, not in the repo): item keys pinned to the top. */
  pinnedSpecs?: string[];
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

/** A question that the page asks for the host, for example before a move updates links. */
export interface ConfirmDialogRequest {
  title: string;
  message: string;
  sections?: { heading: string; items: string[] }[];
  buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[];
}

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
  /** Multi-root folders and their tree prefixes, when the workspace has more than one root. */
  workspaceRoots?: Array<{ prefix: string; rootPath: string }>;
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
  /** The spec page that Back opens, if this tab took the place of its tab. */
  backPage?: SpecPageSpot;
  /** The tab of the spec page that this tab was opened for. */
  initialView?: SpecPageView;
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

export interface FileReferenceMatch {
  /** 1-based line number in the referencing file. */
  line: number;
  /** Trimmed line snippet, capped for compact display. */
  snippet: string;
  /** Decoded heading/anchor fragment without leading '#', when present. */
  targetFragment?: string;
}

export interface FileReferenceGroup {
  /** Workspace-relative path of the file containing the references. */
  path: string;
  matches: FileReferenceMatch[];
}

export interface FindReferencesResult {
  groups: FileReferenceGroup[];
  totalMatches: number;
  truncated?: boolean;
}

