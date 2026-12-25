import type {
  FileActivityEvent,
  FileOp,
  FileOpResult,
  FileTreeNode,
  GitCommitAndPushResult,
  GitDiscardResult,
  GitSetupState,
  GitWorkingChange,
  ReviewSyncState,
  UserSettings,
} from '../adapter.ts';
import {
  addBookmark,
  addFolder,
  clipboardText,
  deleteFolder,
  moveBookmark,
  moveFolder,
  opensAsSpecs,
  pruneRecentBookmarks,
  removeBookmark,
  renameBookmark,
  renameFolder,
  toAbsPath,
  touchRecent,
  type Bookmark,
  type BookmarkResolution,
} from '../bookmarks.ts';
import { createFileBrowser, type FileBrowserController, type FileOpenOptions, type FileMenuAction } from './fileBrowser.ts';
export type { FileMenuAction };
import type { FileActivityKind } from './fileActivity.ts';
import { createSpecSource, type ReadSpecFile, type SavedSpecStore } from '../specSource.ts';
import { applyRootTheme } from './rootTheme.ts';

/** What a host (the VS Code sidebar view) provides to the standalone file browser. */
export interface FileBrowserViewHost {
  listTree(): Promise<FileTreeNode[]>;
  /** One level of a lazy (dependency / build) folder. */
  listDir?(relativePath: string): Promise<FileTreeNode[]>;
  /** With `openBoard`, turns on the Specs section of the list. */
  readMarkdownFiles?(relativePaths: string[]): Promise<ReadSpecFile[]>;
  savedSpecs?: SavedSpecStore;
  /** Scans the folders and reads the files again, also what the host keeps. All pages then hear that everything changed. */
  refreshFiles?(): Promise<void>;
  /** Show the board of an item in the spec browser. */
  openBoard?(scope: string): void;
  /** Open the Spec Folders configuration page in the main spec browser tab. */
  openSpecFolders?(dir: string, mode: 'ask' | 'setup' | 'change'): void;
  /** A file or folder was dragged out of the list. An open Spec Folders page can use it as an example. */
  offerSpecExample?(path: string): void;
  /** Open the file in the spec browser (optionally at a heading). */
  open(relativePath: string, headingSlug: string | null, opts?: FileOpenOptions): void;
  openNativeDiff?(relativePath: string): Promise<void>;
  getGitStatus?(): Promise<GitWorkingChange[]>;
  getGitSetupState?(): Promise<GitSetupState>;
  initGitFolders?(paths: string[], dontAskAgain?: boolean): Promise<{ initialized: string[]; error?: string }>;
  setGitSetupDontAsk?(value: boolean): Promise<void>;
  onGitStatusChanged?(callback: (changes: GitWorkingChange[]) => void): () => void;
  suggestCommitMessage?(repoRoot?: string): Promise<{ message: string; error?: string }>;
  commitAndPush?(opts?: { generateMessage?: boolean; message?: string; repoRoot?: string }): Promise<GitCommitAndPushResult>;
  discardChanges?(path?: string, repoRoot?: string): Promise<GitDiscardResult>;
  getFileMtimes?(): Promise<Record<string, number>>;
  /** Open the file in a new spec browser tab (optionally at a heading). */
  openInNewTab?(relativePath: string, headingSlug: string | null): Promise<void>;
  getSettings(): Promise<UserSettings>;
  /** Persist updated settings (bookmarks, folders, pane state). */
  saveSettings?(settings: UserSettings): Promise<void>;
  /** Workspace root path used to resolve and create absolute bookmark paths. */
  getWorkspaceRoot?(): Promise<string>;
  /** Custom handler for opening a bookmark (defaults to open/revealFolder/showNotice). */
  openBookmark?(bookmark: Bookmark, resolution: BookmarkResolution): void;
  /** Copy text to clipboard (falls back to fileOp copyText or navigator.clipboard). */
  copyToClipboard?(text: string): Promise<void>;
  /** Surface a short status/notice message to the user. */
  showNotice?(message: string): void;
  /** "Search in This Folder" from the tree menu (opens the address-bar search elsewhere). */
  searchInFolder?(relPath: string): void;
  /** Another view asked the sidebar to expand and scroll to a folder. */
  onRevealFolder?(callback: (relPath: string) => void): () => void;
  getTheme?(): Promise<'light' | 'dark'>;
  onThemeChanged?(callback: (theme: 'light' | 'dark') => void): () => void;
  onSettingsChanged?(callback: (settings: UserSettings) => void): () => void;
  onFileActivity(callback: (relativePath: string, kind?: FileActivityKind) => void): () => void;
  onFileActivityBatch?(callback: (events: FileActivityEvent[], changedDirs: string[]) => void): () => void;
  /**
   * The app itself saved these files, in this view or another one, so they are no outside changes.
   * Without paths, a whole folder changed and any file can have new text.
   */
  onFilesRewritten?(callback: (paths?: string[]) => void): () => void;
  /**
   * Activity from before this view existed, oldest first: outside changes, and
   * files opened in the spec browser (`seen`). `ageMs` is how long ago.
   */
  getActivityLog?(): Promise<ActivityLogEntry[]>;
  /** The file currently open in the spec browser. */
  onActiveFile(callback: (relativePath: string, shown?: boolean) => void): () => void;
  /** Expanded folders are shared with the Files drawer (settings.expandedDirs). */
  saveExpandedDirs(dirs: string[]): void;
  onExpandedDirsChanged?(callback: (dirs: string[]) => void): () => void;
  /** Review mode state of the spec browser (note counts + whole-file note button). */
  getReviewState?(): Promise<ReviewSyncState>;
  onReviewState?(callback: (state: ReviewSyncState) => void): () => void;
  /** Ask the spec browser in review mode to add a whole-file note. */
  addFileNote?(relativePath: string, anchor?: { top: number; left: number; bottom: number; right: number }): void;
  /** File management (same as the Files drawer). */
  fileOp?(op: FileOp): Promise<FileOpResult>;
  /** Delegate right-click menu to VS Code's native `webview/context` menu. */
  nativeContextMenu?: boolean;
  addWorkspaceFolder?(): Promise<void>;
  removeWorkspaceFolder?(dirPath?: string): Promise<void>;
  getIndexingState?(): Promise<boolean>;
  onIndexingState?(callback: (active: boolean) => void): () => void;
}

export interface ActivityLogEntry {
  path: string;
  kind: FileActivityKind | 'seen';
  ageMs: number;
}

/**
 * Mounts the shared file browser on its own (VS Code sidebar view). It is the
 * exact component the Files drawer uses; only the drawer chrome is absent.
 */
export function mountFileBrowserView(container: HTMLElement, host: FileBrowserViewHost): FileBrowserController {
  container.innerHTML = '<div class="sb-root sb-file-browser-view" data-font-size="medium"></div>';
  const rootEl = container.firstElementChild as HTMLElement;

  let settings: UserSettings = { fontSize: 'medium' };
  let ideTheme: 'light' | 'dark' = 'light';
  let workspaceRoot = '';

  function copyText(text: string) {
    if (host.copyToClipboard) {
      void host.copyToClipboard(text);
    } else if (host.fileOp) {
      void host.fileOp({ op: 'copyText', text });
    } else {
      void document.defaultView?.navigator?.clipboard?.writeText?.(text);
    }
  }

  function syncBookmarks() {
    browser.setBookmarksData({
      bookmarks: settings.bookmarks ?? [],
      folders: settings.bookmarkFolders ?? [],
      workspaceRoot,
    });
  }

  function syncBookmarksState() {
    browser.setBookmarksState({
      open: settings.bookmarksOpen,
      height: settings.bookmarksHeight,
      collapsedFolderIds: settings.collapsedBookmarkFolders,
    });
  }

  function updateSettings(patch: Partial<UserSettings>) {
    settings = { ...settings, ...patch };
    syncBookmarks();
    void host.saveSettings?.(settings);
  }

  const browser = createFileBrowser(document, {
    getWorkspaceRoot: () => workspaceRoot,
    listTree: () => host.listTree(),
    refreshFiles: host.refreshFiles ? () => host.refreshFiles!() : undefined,
    listDir: host.listDir ? (path) => host.listDir!(path) : undefined,
    specs:
      host.readMarkdownFiles && host.openBoard
        ? {
            source: createSpecSource((paths) => host.readMarkdownFiles!(paths), { saved: host.savedSpecs }),
            openBoard: (scope) => host.openBoard!(scope),
            openLevels: host.openSpecFolders ? (dir, mode) => host.openSpecFolders!(dir, mode) : undefined,
            save: (patch) => updateSettings(patch),
          }
        : undefined,
    open: (path, headingSlug, opts) => host.open(path, headingSlug, opts),
    openNativeDiff: host.openNativeDiff ? (path) => host.openNativeDiff!(path) : undefined,
    getGitStatus: host.getGitStatus ? () => host.getGitStatus!() : undefined,
    getGitSetupState: host.getGitSetupState ? () => host.getGitSetupState!() : undefined,
    initGitFolders: host.initGitFolders ? (paths, dontAsk) => host.initGitFolders!(paths, dontAsk) : undefined,
    setGitSetupDontAsk: host.setGitSetupDontAsk ? (v) => host.setGitSetupDontAsk!(v) : undefined,
    onGitStatusChanged: host.onGitStatusChanged ? (cb) => host.onGitStatusChanged!(cb) : undefined,
    suggestCommitMessage: host.suggestCommitMessage ? (repoRoot) => host.suggestCommitMessage!(repoRoot) : undefined,
    commitAndPush: host.commitAndPush ? (opts) => host.commitAndPush!(opts) : undefined,
    discardChanges: host.discardChanges ? (path, repoRoot) => host.discardChanges!(path, repoRoot) : undefined,
    getFileMtimes: host.getFileMtimes ? () => host.getFileMtimes!() : undefined,
    saveFileSort: (fileSort) => updateSettings({ fileSort }),
    saveHiddenPaths: (hiddenPaths) => updateSettings({ hiddenPaths }),
    showNotice: host.showNotice ? (msg) => host.showNotice!(msg) : undefined,
    openInNewTab: host.openInNewTab ? (path, headingSlug) => void host.openInNewTab!(path, headingSlug) : undefined,
    saveExpandedDirs: (dirs) => {
      settings = { ...settings, expandedDirs: dirs };
      host.saveExpandedDirs(dirs);
    },
    saveBrowseState: (state) => updateSettings(state),
    onAddFileNote: host.addFileNote ? (path, anchor) => host.addFileNote?.(path, anchor) : undefined,
    fileOp: host.fileOp ? (op) => host.fileOp!(op) : undefined,
    onDragOut: host.offerSpecExample ? (path) => host.offerSpecExample!(path) : undefined,
    nativeContextMenu: host.nativeContextMenu,
    searchFolder: host.searchInFolder ? (relPath) => host.searchInFolder!(relPath) : undefined,
    addWorkspaceFolder: host.addWorkspaceFolder,
    removeWorkspaceFolder: host.removeWorkspaceFolder,
    bookmarks: {
      openBookmark(bookmark, resolution) {
        if (host.openBookmark) {
          host.openBookmark(bookmark, resolution);
          return;
        }
        if (resolution.status === 'missing') {
          host.showNotice?.(`Not in this workspace: ${bookmark.absPath}`);
          return;
        }
        updateSettings({
          recentBookmarks: touchRecent(settings.recentBookmarks, bookmark.id),
        });
        if (opensAsSpecs(bookmark)) {
          browser.openAsSpecs?.(resolution.relPath);
        } else if (bookmark.kind === 'dir') {
          browser.revealFolder(resolution.relPath);
        } else {
          host.open(resolution.relPath, bookmark.anchor?.headingSlug ?? null);
        }
      },
      addBookmarkFromTree(relPath, kind, specs) {
        const absPath = toAbsPath(workspaceRoot, relPath);
        const label = relPath.split('/').pop() || relPath || workspaceRoot;
        const res = addBookmark(settings.bookmarks ?? [], { absPath, kind, label, ...(specs ? { specs } : {}) });
        copyText(clipboardText(res.bookmark));
        if (res.added) {
          updateSettings({ bookmarks: res.list });
          host.showNotice?.(`Bookmarked ${label} (path copied)`);
        } else {
          host.showNotice?.(`Already bookmarked (path copied)`);
        }
      },
      createFolder(name, parentId) {
        const res = addFolder(settings.bookmarkFolders ?? [], name, parentId);
        if (res.folder) updateSettings({ bookmarkFolders: res.folders });
      },
      renameBookmark(id, name) {
        updateSettings({ bookmarks: renameBookmark(settings.bookmarks ?? [], id, name) });
      },
      removeBookmark(id) {
        const nextBookmarks = removeBookmark(settings.bookmarks ?? [], id);
        updateSettings({
          bookmarks: nextBookmarks,
          recentBookmarks: pruneRecentBookmarks(settings.recentBookmarks, nextBookmarks),
        });
      },
      renameFolder(id, name) {
        updateSettings({ bookmarkFolders: renameFolder(settings.bookmarkFolders ?? [], id, name) });
      },
      deleteFolder(id, mode) {
        const res = deleteFolder(settings.bookmarkFolders ?? [], settings.bookmarks ?? [], id, mode);
        updateSettings({
          bookmarkFolders: res.folders,
          bookmarks: res.bookmarks,
          recentBookmarks: pruneRecentBookmarks(settings.recentBookmarks, res.bookmarks),
        });
      },
      moveBookmark(id, targetFolderId) {
        updateSettings({
          bookmarks: moveBookmark(settings.bookmarks ?? [], id, targetFolderId, settings.bookmarkFolders),
        });
      },
      moveFolder(id, targetFolderId) {
        updateSettings({
          bookmarkFolders: moveFolder(settings.bookmarkFolders ?? [], id, targetFolderId),
        });
      },
      saveState(state) {
        updateSettings({
          bookmarksOpen: state.open,
          bookmarksHeight: state.height,
          collapsedBookmarkFolders: state.collapsedFolderIds,
        });
      },
    },
  });
  const applyReviewState = (state: ReviewSyncState | undefined) => {
    const active = Boolean(state?.active);
    rootEl.classList.toggle('sb-review-mode', active);
    browser.setReviewState({
      active,
      counts: new Map(Object.entries(state?.counts ?? {})),
    });
  };
  rootEl.appendChild(browser.el);

  // Keep the VS Code sidebar in the IDE's native UI font so it matches the default Explorer crispness.
  const applyTheme = () => applyRootTheme(rootEl, settings, ideTheme);

  if (host.onFileActivityBatch) {
    host.onFileActivityBatch((events, changedDirs) => browser.recordActivityBatch(events, changedDirs));
  } else {
    host.onFileActivity((path, kind) => browser.recordActivity(path, kind));
  }
  host.onFilesRewritten?.((paths) => browser.noteRewrittenFiles?.(paths));
  host.onActiveFile((path) => browser.setActivePath(path));
  host.onReviewState?.(applyReviewState);
  host.onIndexingState?.((active) => browser.setIndexing?.(active));
  host.onRevealFolder?.((relPath) => browser.revealFolder(relPath));
  host.onExpandedDirsChanged?.((dirs) => {
    settings = { ...settings, expandedDirs: dirs };
    if (browser.setExpandedDirs(dirs)) {
      browser.render();
    }
  });
  host.onThemeChanged?.((theme) => {
    ideTheme = theme;
    settings = { ...settings, ideTheme: theme };
    applyTheme();
  });
  host.onSettingsChanged?.((next) => {
    // The page moved to another item (a link or Back) or left the board ('').
    if (next.specScope !== undefined && next.specScope !== settings.specScope) browser.setBoardScope?.(next.specScope);
    settings = { ...next, ideTheme };
    applyTheme();
    browser.setBrowseState?.({
      browseDir: next.browseDir,
      splitBrowseDir: next.splitBrowseDir,
      splitRatio: next.splitRatio,
      splitCollapsed: next.splitCollapsed,
    });
    if (next.fileSort) browser.setFileSort?.(next.fileSort);
    browser.setHiddenPaths?.(next.hiddenPaths);
    browser.setPinnedBookmarksMode?.(Boolean(next.pinnedBookmarks));
    browser.setSpecState?.(next);
    syncBookmarks();
    syncBookmarksState();
  });

  void (async () => {
    if (host.getTheme) ideTheme = await host.getTheme();
    if (host.getWorkspaceRoot) workspaceRoot = await host.getWorkspaceRoot();
    settings = { ...(await host.getSettings()), ideTheme };
    applyTheme();
    browser.setExpandedDirs(settings.expandedDirs);
    browser.setBrowseState?.({
      browseDir: settings.browseDir,
      splitBrowseDir: settings.splitBrowseDir,
      splitRatio: settings.splitRatio,
      splitCollapsed: settings.splitCollapsed,
    });
    if (settings.fileSort) browser.setFileSort?.(settings.fileSort);
    browser.setHiddenPaths?.(settings.hiddenPaths);
    browser.setPinnedBookmarksMode?.(Boolean(settings.pinnedBookmarks));
    browser.setSpecState?.(settings);
    syncBookmarks();
    syncBookmarksState();
    if (host.getIndexingState) browser.setIndexing?.(await host.getIndexingState());
    await browser.reload();
    for (const entry of (await host.getActivityLog?.()) ?? []) {
      if (entry.kind === 'seen') browser.setActivePath(entry.path);
      else browser.recordActivity(entry.path, entry.kind, entry.ageMs);
    }
    if (host.getReviewState) applyReviewState(await host.getReviewState());
    if (host.getIndexingState) browser.setIndexing?.(await host.getIndexingState());
    browser.render();
  })();

  return browser;
}
