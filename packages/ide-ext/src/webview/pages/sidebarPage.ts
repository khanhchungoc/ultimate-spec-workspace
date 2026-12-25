/** The sidebar page's side of the VS Code host. `getViewHtml` in `specFilesView.ts` loads it. */
import type { FoundSpecs } from '../../../../ui-core/src/specSource.ts';
import type { FileBrowserController } from '../../../../ui-core/src/ui/fileBrowser.ts';
import type { FileBrowserViewHost } from '../../../../ui-core/src/ui/fileBrowserView.ts';
import type { SidebarCalls, SidebarEvent } from '../messages.ts';
import { createHostChannel, createListeners, type VsCodeApi } from './hostChannel.ts';

/** `openBookmark` has a default in the page itself. The compiler reports any other method that is missing here. */
type FullHost = Required<Omit<FileBrowserViewHost, 'openBookmark'>>;

/** What the callback of an `on...` method gets. */
type EventArgs<Method> = Method extends (callback: (...args: infer Args) => infer _) => unknown ? Args : never;

export interface SidebarPageDeps {
  vscode: VsCodeApi;
  mountFileBrowserView(container: HTMLElement, host: FileBrowserViewHost): FileBrowserController;
}

export function startSidebarPage(container: HTMLElement, { vscode, mountFileBrowserView }: SidebarPageDeps): void {
  const channel = createHostChannel<SidebarCalls>(vscode);
  const { call } = channel;

  const fileActivity = createListeners<EventArgs<FullHost['onFileActivity']>>();
  const fileActivityBatch = createListeners<EventArgs<FullHost['onFileActivityBatch']>>();
  const filesRewritten = createListeners<EventArgs<FullHost['onFilesRewritten']>>();
  const gitStatusChanged = createListeners<EventArgs<FullHost['onGitStatusChanged']>>();
  const activeFile = createListeners<EventArgs<FullHost['onActiveFile']>>();
  const themeChanged = createListeners<EventArgs<FullHost['onThemeChanged']>>();
  const settingsChanged = createListeners<EventArgs<FullHost['onSettingsChanged']>>();
  const expandedDirs = createListeners<EventArgs<FullHost['onExpandedDirsChanged']>>();
  const reviewState = createListeners<EventArgs<FullHost['onReviewState']>>();
  const revealFolder = createListeners<EventArgs<FullHost['onRevealFolder']>>();
  const indexingState = createListeners<EventArgs<FullHost['onIndexingState']>>();

  let browser: FileBrowserController | undefined;
  window.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data as SidebarEvent | null | undefined;
    if (!msg) return;
    switch (msg.type) {
      case 'response':
        return channel.settle(msg);
      case 'fileActivity':
        return fileActivity.emit(msg.path, msg.kind);
      case 'fileActivityBatch':
        return fileActivityBatch.emit(msg.events, msg.changedDirs);
      case 'filesRewritten':
        return filesRewritten.emit(msg.paths);
      case 'gitStatusChanged':
        return gitStatusChanged.emit(msg.changes);
      case 'activeFile':
        return activeFile.emit(msg.path, msg.shown);
      case 'themeChanged':
        return themeChanged.emit(msg.theme);
      case 'settingsChanged':
        return settingsChanged.emit(msg.settings);
      case 'expandedDirs':
        return expandedDirs.emit(msg.dirs);
      case 'reviewState':
        return reviewState.emit(msg.state);
      case 'revealFolder':
        return revealFolder.emit(msg.path);
      case 'indexingState':
        return indexingState.emit(Boolean(msg.active));
      case 'reload':
        void browser?.reload();
        return;
      case 'menuAction':
        // This entry only tells that a search is running. It cannot be picked.
        if (msg.action !== 'lookingForSpecs') browser?.runMenuAction(msg.action, msg.targetPath);
        return;
      default:
        // The compiler reports an event of `messages.ts` without a `case`. Others are ignored.
        msg satisfies never;
    }
  });

  const host: FullHost = {
    listTree: () => call('listTree'),
    listDir: (relativePath) => call('listDir', { relativePath }),
    readMarkdownFiles: (relativePaths) => call('readMarkdownFiles', { relativePaths }),
    savedSpecs: {
      load: (setup, relativePaths) =>
        call('loadSpecs', { setup, relativePaths }) as Promise<FoundSpecs | null | undefined>,
      save: (setup, files, found) => call('saveSpecs', { setup, files, found }),
    },
    refreshFiles: () => call('refreshFiles'),
    openBoard: (scope) => void call('openBoard', { scope }),
    openSpecFolders: (dir, mode) => void call('openSpecFolders', { dir, mode }),
    offerSpecExample: (path) => void call('offerSpecExample', { path }),
    open: (relativePath, headingSlug, opts) => void call('open', { relativePath, headingSlug, opts }),
    openNativeDiff: (relativePath) => call('openNativeDiff', { relativePath }),
    getGitStatus: () => call('gitGetStatus'),
    getGitSetupState: () => call('gitGetSetupState'),
    initGitFolders: (paths, dontAskAgain) => call('gitInitFolders', { paths, dontAskAgain }),
    setGitSetupDontAsk: (value) => call('gitSetSetupDontAsk', { value }),
    onGitStatusChanged: gitStatusChanged.on,
    suggestCommitMessage: (repoRoot) => call('gitSuggestCommitMessage', { repoRoot }),
    commitAndPush: (opts) => call('gitCommitAndPush', opts),
    discardChanges: (path, repoRoot) => call('gitDiscardChanges', { path, repoRoot }),
    getFileMtimes: () => call('getFileMtimes'),
    openInNewTab: (relativePath, headingSlug) => call('openInNewTab', { relativePath, headingSlug }),
    getSettings: () => call('getSettings'),
    saveSettings: (settings) => call('saveSettings', { settings }),
    getWorkspaceRoot: () => call('getWorkspaceRoot'),
    copyToClipboard: (text) => call('copyToClipboard', { text }),
    showNotice: (message) => void call('showNotice', { message }),
    searchInFolder: (relativePath) => void call('searchInFolder', { relativePath }),
    onRevealFolder: revealFolder.on,
    getTheme: () => call('getTheme'),
    onThemeChanged: themeChanged.on,
    onSettingsChanged: settingsChanged.on,
    onFileActivity: fileActivity.on,
    onFileActivityBatch: fileActivityBatch.on,
    onFilesRewritten: filesRewritten.on,
    onActiveFile: activeFile.on,
    getActivityLog: () => call('getActivityLog'),
    saveExpandedDirs: (dirs) => void call('saveExpandedDirs', { dirs }),
    onExpandedDirsChanged: expandedDirs.on,
    getReviewState: () => call('getReviewState'),
    onReviewState: reviewState.on,
    getIndexingState: () => call('getIndexingState'),
    onIndexingState: indexingState.on,
    addFileNote: (relativePath, anchor) => void call('addFileNote', { relativePath, anchor }),
    fileOp: (op) => call('fileOp', { op }),
    addWorkspaceFolder: () => call('addWorkspaceFolder'),
    removeWorkspaceFolder: (dirPath) => call('removeWorkspaceFolder', dirPath ? { dirPath } : {}),
    nativeContextMenu: true,
  };
  browser = mountFileBrowserView(container, host);
  void call('getActiveFile').then((a) => {
    if (a?.path) activeFile.emit(a.path, a.shown);
  });
}
