/** The spec browser page's side of the VS Code host. `getWebviewHtml` in `extension.ts` loads it. */
import type { BootstrapData } from '../../../../shared/src/adapterTypes.ts';
import type { GitHistoryAccess, StorageAdapter } from '../../../../ui-core/src/adapter.ts';
import type { FoundSpecs } from '../../../../ui-core/src/specSource.ts';
import type { ConfirmDialogRequest } from '../../../../ui-core/src/ui/confirmDialog.ts';
import type { ArgsOf, SpecCalls, SpecEvent, SpecNotes } from '../messages.ts';
import { createHostChannel, createListeners, type VsCodeApi } from './hostChannel.ts';

/** VS Code supports the whole adapter, so the compiler reports a new optional method that is missing here. */
/** `initialView` comes with the first message, see `getBootstrap`. */
type FullAdapter = Required<Omit<StorageAdapter, 'initialView'>> & { git: Required<GitHistoryAccess> };

/** What the callback of an `on...` method gets. */
type EventArgs<Method> = Method extends (callback: (...args: infer Args) => infer _) => unknown ? Args : never;

export interface VsCodeAdapterDeps {
  vscode: VsCodeApi;
  /** From the ui-core bundle, so that the page has one copy of it. */
  showConfirmDialog(container: HTMLElement, request: ConfirmDialogRequest): Promise<string | null>;
}

/** Waits before the first request is sent again: a page that still loads can miss the answer. */
const BOOTSTRAP_RETRY_MS = [1000, 2000, 4000, 8000];

export function createVsCodeAdapter({ vscode, showConfirmDialog }: VsCodeAdapterDeps): StorageAdapter {
  const channel = createHostChannel<SpecCalls>(vscode);
  const { call } = channel;
  const note = <K extends keyof SpecNotes>(type: K, args: ArgsOf<SpecNotes, K>) => vscode.postMessage({ type, ...args });

  const externalChange = createListeners<EventArgs<FullAdapter['onExternalChange']>>();
  const switchFile = createListeners<EventArgs<FullAdapter['onSwitchFile']>>();
  const diagramSaved = createListeners<EventArgs<FullAdapter['onDiagramSaved']>>();
  const themeChanged = createListeners<EventArgs<FullAdapter['onThemeChanged']>>();
  const fileActivity = createListeners<EventArgs<FullAdapter['onFileActivity']>>();
  const fileActivityBatch = createListeners<EventArgs<FullAdapter['onFileActivityBatch']>>();
  const filesRewritten = createListeners<EventArgs<FullAdapter['onFilesRewritten']>>();
  const expandedDirs = createListeners<EventArgs<FullAdapter['onExpandedDirsChanged']>>();
  const addFileNote = createListeners<EventArgs<FullAdapter['onAddFileNoteRequest']>>();
  const reviewNotice = createListeners<EventArgs<FullAdapter['onReviewNotice']>>();
  const treeChanged = createListeners<EventArgs<FullAdapter['onTreeChanged']>>();
  const openTabsChanged = createListeners<EventArgs<FullAdapter['onOpenTabsChanged']>>();
  const reviewedCopyChanged = createListeners<EventArgs<FullAdapter['onReviewedCopyChanged']>>();
  const settingsChanged = createListeners<EventArgs<FullAdapter['onSettingsChanged']>>();
  const accessHistoryChanged = createListeners<EventArgs<FullAdapter['onAccessHistoryChanged']>>();
  const searchInFolder = createListeners<EventArgs<FullAdapter['onSearchInFolder']>>();
  const openBoard = createListeners<EventArgs<FullAdapter['onOpenBoard']>>();
  const openSpecFolders = createListeners<EventArgs<FullAdapter['onOpenSpecFolders']>>();
  const offerSpecExample = createListeners<EventArgs<FullAdapter['onOfferSpecExample']>>();
  const trimMemory = createListeners<EventArgs<FullAdapter['onTrimMemory']>>();
  const unloadRequest = createListeners<[], boolean>();
  const tabVisibility = createListeners<EventArgs<FullAdapter['onTabVisibility']>>();
  const gitStatusChanged = createListeners<EventArgs<FullAdapter['git']['onStatusChanged']>>();

  window.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data as SpecEvent | null | undefined;
    if (!msg) return;
    switch (msg.type) {
      case 'response':
        return channel.settle(msg);
      case 'externalChange':
        return externalChange.emit(msg);
      case 'fileActivity':
        return fileActivity.emit(msg.path, msg.kind);
      case 'fileActivityBatch':
        return fileActivityBatch.emit(msg.events, msg.changedDirs);
      case 'filesRewritten':
        return filesRewritten.emit(msg.paths);
      case 'gitStatusChanged':
        return gitStatusChanged.emit(msg.changes);
      case 'reviewedCopyChanged':
        return reviewedCopyChanged.emit(msg.path);
      case 'switchFile':
        return switchFile.emit(msg.path, msg.headingSlug, msg.opts);
      case 'diagramSaved':
        return diagramSaved.emit(msg.relativePath);
      case 'syntaxColors':
        document.getElementById('sb-syntax-theme')!.textContent = msg.css || '';
        return;
      case 'themeChanged':
        return themeChanged.emit(msg.theme);
      case 'settingsChanged':
        return settingsChanged.emit(msg.settings);
      case 'accessHistoryChanged':
        return accessHistoryChanged.emit(msg.entries);
      case 'searchInFolder':
        return searchInFolder.emit(msg.path);
      case 'openBoard':
        return openBoard.emit(msg.scope);
      case 'openSpecFolders':
        return openSpecFolders.emit(msg.dir, msg.mode);
      case 'offerSpecExample':
        return offerSpecExample.emit(msg.path);
      case 'expandedDirs':
        return expandedDirs.emit(msg.dirs);
      case 'addFileNote':
        return addFileNote.emit(msg.path, msg.anchor);
      case 'reviewNotice':
        return reviewNotice.emit(msg.path);
      case 'reload':
        return treeChanged.emit();
      case 'openTabsChanged':
        return openTabsChanged.emit();
      case 'trimMemory':
        return trimMemory.emit();
      case 'tabVisibility':
        return tabVisibility.emit(msg.visible);
      case 'unloadRequest':
        if (unloadRequest.all.size && [...unloadRequest.all].every((cb) => cb())) note('unloadReady', {});
        return;
      case 'confirmDialog': {
        const { dialogId, request } = msg;
        const host = document.querySelector<HTMLElement>('.sb-root') || document.body;
        void showConfirmDialog(host, request).then((choice) => note('confirmDialogResult', { dialogId, choice }));
        return;
      }
      default:
        // The compiler reports an event of `messages.ts` without a `case`. Others are ignored.
        msg satisfies never;
    }
  });

  /** The page needs this answer to start, so it asks again after a while and when the user comes back to it. */
  function callBootstrap(): Promise<BootstrapData> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let attempt = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const activeIds = new Set<number>();
      const cleanup = () => {
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', onRecover);
        window.removeEventListener('focus', onRecover);
        for (const id of activeIds) channel.forget(id);
        activeIds.clear();
      };
      const finish = (done: () => void) => {
        if (settled) return;
        settled = true;
        cleanup();
        done();
      };
      const send = () => {
        if (settled) return;
        const id = channel.send('getBootstrap', undefined, {
          resolve: (data) => finish(() => resolve(data as BootstrapData)),
          reject: (err) => finish(() => reject(err)),
        });
        activeIds.add(id);
        clearTimeout(timer);
        if (attempt < BOOTSTRAP_RETRY_MS.length) {
          timer = setTimeout(send, BOOTSTRAP_RETRY_MS[attempt]);
          attempt += 1;
        }
      };
      const onRecover = () => {
        if (!settled && document.visibilityState === 'visible') send();
      };
      document.addEventListener('visibilitychange', onRecover);
      window.addEventListener('focus', onRecover);
      send();
    });
  }

  const savedState = () => (vscode.getState() || {}) as { view?: unknown };

  const adapter: FullAdapter = {
    capabilities: {
      gitHistory: true,
      gitFetch: false,
      gitPush: false,
      sidebarFileBrowser: true,
      hostShowsFilePath: true,
      openInTextEditor: true,
      remoteComments: true,
    },
    git: {
      getLog: (relativePath, opts) => call('gitGetLog', { relativePath, skip: opts?.skip, limit: opts?.limit }),
      getSelectionLog: (relativePath, opts) =>
        call('gitGetSelectionLog', {
          relativePath,
          startLine: opts.startLine,
          endLine: opts.endLine,
          skip: opts.skip,
          limit: opts.limit,
        }),
      getFileAtCommit: (relativePath, hash) => call('gitGetFileAtCommit', { relativePath, hash }),
      getStatus: () => call('gitGetStatus'),
      getSetupState: () => call('gitGetSetupState'),
      initFolders: (paths, dontAskAgain) => call('gitInitFolders', { paths, dontAskAgain }),
      setSetupDontAsk: (value) => call('gitSetSetupDontAsk', { value }),
      onStatusChanged: gitStatusChanged.on,
      suggestCommitMessage: (repoRoot) => call('gitSuggestCommitMessage', { repoRoot }),
      commitAndPush: (opts) => call('gitCommitAndPush', opts),
      discardChanges: (path, repoRoot) => call('gitDiscardChanges', { path, repoRoot }),
    },
    gitComments: {
      getOrigin: (relativePath, commentId) => call('gitGetCommentOrigin', { relativePath, commentId }),
    },
    getReviewedCopy: (relativePath) => call('getReviewedCopy', { relativePath }),
    saveReviewedCopy: (relativePath, text) => call('saveReviewedCopy', { relativePath, text }),
    deleteReviewedCopy: (relativePath) => call('deleteReviewedCopy', { relativePath }),
    scanReviewedCopies: () => call('scanReviewedCopies'),
    onReviewedCopyChanged: reviewedCopyChanged.on,
    getBootstrap: callBootstrap,
    getActivePath: () => call('getActivePath'),
    listTree: (rootPath) => call('listTree', { rootPath }),
    listDir: (relativePath) => call('listDir', { relativePath }),
    readFile: (relativePath) => call('readFile', { relativePath }),
    readMarkdownFiles: (relativePaths) => call('readMarkdownFiles', { relativePaths }),
    savedSpecs: {
      load: (setup, relativePaths) =>
        call('loadSpecs', { setup, relativePaths }) as Promise<FoundSpecs | null | undefined>,
      save: (setup, files, found) => call('saveSpecs', { setup, files, found }),
    },
    allowSpecLinks: (links) => call('allowSpecLinks', { links }),
    disallowSpecLinks: (links) => call('disallowSpecLinks', { links }),
    refreshFiles: () => call('refreshFiles'),
    readTextFile: (relativePath, docRelativePath) => call('readTextFile', { relativePath, docRelativePath }),
    readBinary: (relativePath, docRelativePath) => call('readBinary', { relativePath, docRelativePath }),
    getAssetUrl: (relativePath, docRelativePath) => call('getAssetUrl', { relativePath, docRelativePath }),
    getFileInfo: (relativePath, docRelativePath) => call('getFileInfo', { relativePath, docRelativePath }),
    openExternal: (relativePath, docRelativePath) => call('openExternal', { relativePath, docRelativePath }),
    saveFile: (relativePath, content) => call('saveFile', { relativePath, content }),
    // `opts.line` is not sent: when the file opens in another tab, that page can start at a heading only.
    openFile: (relativePath, opts) =>
      call('openFile', {
        relativePath,
        headingSlug: opts?.headingSlug,
        boardScope: opts?.boardScope,
        view: opts?.view,
        from: opts?.from,
        ...(opts?.deferTabSwap ? { deferTabSwap: true } : {}),
      }),
    openInNewTab: (relativePath, headingSlug, docRelativePath, view) =>
      call('openInNewTab', { relativePath, headingSlug, docRelativePath, view }),
    consumeInitialHeading: (relativePath) => call('consumeInitialHeading', { relativePath }),
    openSourceFile: (relativePath, docRelativePath) => call('openSourceFile', { relativePath, docRelativePath }),
    readHtmlDiagrams: (docRelativePath, paths) => call('readHtmlDiagrams', { docRelativePath, paths }),
    saveHtmlDiagram: (docRelativePath, relativePath, html) =>
      call('saveHtmlDiagram', { docRelativePath, relativePath, html }),
    exportHtmlFile: (suggestedFileName, html) => call('exportHtmlFile', { suggestedFileName, html }),
    pickHtmlFile: () => call('pickHtmlFile'),
    copyToClipboard: (text, label) => call('copyToClipboard', { text, label }),
    saveExportedFile: (filename, dataUrl) => call('saveExportedFile', { filename, dataUrl }),
    sendToChat: (payload) => call('sendToChat', payload),
    openMergeEditor: (relativePath) => call('openMergeEditor', { relativePath }),
    openNativeDiff: (relativePath) => call('openNativeDiff', { relativePath }),
    getFileMtimes: () => call('getFileMtimes'),
    getSettings: () => call('getSettings'),
    saveSettings: (settings) => call('saveSettings', { settings }),
    getAccessHistory: () => call('getAccessHistory'),
    saveAccessHistory: (entries) => call('saveAccessHistory', { entries }),
    getWorkspaceRoot: () => call('getWorkspaceRoot'),
    // An AbortSignal cannot be posted: it stays here and a cancel message carries the request's id.
    searchText: (query, opts) => {
      const signal = opts?.signal;
      const cancelled = () => new DOMException('Search cancelled', 'AbortError');
      if (signal?.aborted) return Promise.reject(cancelled());
      const { id, result } = channel.request('searchText', {
        query,
        limit: opts?.limit,
        scope: opts?.scope,
        withinPath: opts?.withinPath,
      });
      if (!signal) return result;
      const onAbort = () => {
        note('cancelSearch', { requestId: id });
        channel.fail(id, cancelled());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      return result.finally(() => signal.removeEventListener('abort', onAbort));
    },
    findReferences: (relativePath, opts) => {
      const signal = opts?.signal;
      const cancelled = () => new DOMException('References scan cancelled', 'AbortError');
      if (signal?.aborted) return Promise.reject(cancelled());
      const { id, result } = channel.request('findReferences', { relativePath });
      if (!signal) return result;
      const onAbort = () => {
        note('cancelFindReferences', { requestId: id });
        channel.fail(id, cancelled());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      return result.finally(() => signal.removeEventListener('abort', onAbort));
    },
    revealFolder: (relativePath, options) => call('revealFolder', { relativePath, onlyIfVisible: options?.onlyIfVisible }),
    onSettingsChanged: settingsChanged.on,
    onAccessHistoryChanged: accessHistoryChanged.on,
    onSearchInFolder: (cb) => {
      const off = searchInFolder.on(cb);
      call('takePendingSearchFolder').then(
        (folder) => {
          if (folder) cb(folder);
        },
        () => {}
      );
      return off;
    },
    onOpenBoard: (cb) => {
      const off = openBoard.on(cb);
      call('takePendingOpenBoard').then(
        (scope) => {
          if (typeof scope === 'string') cb(scope);
        },
        () => {}
      );
      return off;
    },
    onOfferSpecExample: offerSpecExample.on,
    onOpenSpecFolders: (cb) => {
      const off = openSpecFolders.on(cb);
      call('takePendingSpecFolders').then(
        (req) => {
          if (req && typeof req.dir === 'string') cb(req.dir, req.mode);
        },
        () => {}
      );
      return off;
    },
    onTrimMemory: trimMemory.on,
    onTabVisibility: tabVisibility.on,
    onUnloadRequest: unloadRequest.on,
    getTheme: () => call('getTheme'),
    onExternalChange: externalChange.on,
    onFileActivity: fileActivity.on,
    onFileActivityBatch: fileActivityBatch.on,
    onSwitchFile: switchFile.on,
    onDiagramSaved: diagramSaved.on,
    onThemeChanged: themeChanged.on,
    onExpandedDirsChanged: expandedDirs.on,
    reviewStateChanged: (state) => void call('reviewStateChanged', { state }),
    // VS Code unloads hidden tabs: the tab's state is kept here and the host is told when the page is ready again.
    getViewState: () => savedState().view,
    saveViewState: (view) => vscode.setState({ ...savedState(), view }),
    loadUndoHistory: (relativePath) => call('loadUndoHistory', { relativePath }),
    saveUndoHistory: (relativePath, snapshot) => call('saveUndoHistory', { relativePath, snapshot }),
    loadUndoWindow: (relativePath, opts) => call('loadUndoWindow', { relativePath, opts }),
    saveUndoWindow: (relativePath, window) => call('saveUndoWindow', { relativePath, window }),
    openExternalUrl: (url) => call('openExternalUrl', { url }),
    getRemoteFileLink: (relativePath) => call('getRemoteFileLink', { relativePath }),
    clearAllLocalData: () => call('clearAllLocalData'),
    dirtyStateChanged: (state) => note('dirtyStateChanged', state),
    viewReady: () => note('viewReady', {}),
    saveReviewSnip: (fileName, pngBase64) => call('saveReviewSnip', { fileName, pngBase64 }),
    savePastedAsset: (docRelativePath, fileName, base64) =>
      call('savePastedAsset', { docRelativePath, fileName, base64 }),
    clearReviewSnips: () => call('clearReviewSnips'),
    onAddFileNoteRequest: addFileNote.on,
    onReviewNotice: reviewNotice.on,
    fileOp: (op) => call('fileOp', { op }),
    getOpenTabs: () => call('getOpenTabs'),
    switchToTab: (tabId) => call('switchToTab', { tabId }),
    closeTab: (tabId) => call('closeTab', { tabId }),
    addWorkspaceFolder: () => call('addWorkspaceFolder'),
    removeWorkspaceFolder: (dirPath) => call('removeWorkspaceFolder', dirPath ? { dirPath } : {}),
    onFilesRewritten: filesRewritten.on,
    onTreeChanged: treeChanged.on,
    onOpenTabsChanged: openTabsChanged.on,
    remoteComments: {
      checkStatus: (platform) =>
        call('remoteComments', { request: { op: 'checkStatus', platform } }) as Promise<
          import('../../../../shared/src/remoteComments.ts').RemoteCliStatus
        >,
      fetchComments: (ticket, opts) =>
        call('remoteComments', {
          request: { op: 'fetchComments', ticket, forceRefresh: opts?.forceRefresh },
        }) as Promise<import('../../../../shared/src/remoteComments.ts').RemoteCommentsFetchResult>,
      fetchStatus: (ticket) =>
        call('remoteComments', { request: { op: 'fetchStatus', ticket } }) as Promise<
          import('../../../../shared/src/remoteStatus.ts').RemoteTicketStatusResult
        >,
      runAction: (platform, action) =>
        call('remoteComments', { request: { op: 'runAction', platform, action } }) as Promise<
          import('../../../../shared/src/remoteComments.ts').RemoteCliActionResult
        >,
      fetchImage: (req) =>
        call('remoteComments', { request: { op: 'fetchImage', req } }) as Promise<
          import('../../../../shared/src/remoteCommentsReply.ts').RemoteImageFetchResult
        >,
      postComment: (payload) =>
        call('remoteComments', { request: { op: 'postComment', payload } }) as Promise<
          import('../../../../shared/src/remoteCommentsReply.ts').RemoteCommentPostResult
        >,
    },
  };
  return adapter;
}
