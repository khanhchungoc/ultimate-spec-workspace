import * as crypto from 'crypto';
import * as vscode from 'vscode';
import type { ConfirmDialogRequest, FileOp, FileOpResult } from '../../shared/src/adapterTypes.ts';
import type { ConfirmFn } from './fileOps';
import type { MarkdownFileRead } from './readMarkdownFiles';
import type { SavedSpecs } from './savedSpecs';
import { safePostMessage } from './webviewPost';
import type { WatchBatch, WatchEventKind } from './workspaceWatcher';

/**
 * "Spec Files" view in its own activity bar container (left bar, like the
 * Explorer). It is a webview that mounts the exact file browser component the
 * spec browser's Files drawer uses (ui-core `mountFileBrowserView`), so both
 * always look and behave the same.
 */

const VIEW_ID = 'baSpecBrowser.files';
/** Events kept from startup so the view shows changes made before it was first opened. */
const LOG_LIMIT = 1000;
const MODAL_ITEM_CAP = 15;
const MENU_ACTIONS = [
  'openInNewTab',
  'openWith',
  'newFile',
  'newFolder',
  'addFiles',
  'cut',
  'copy',
  'paste',
  'duplicate',
  'copyPath',
  'copyRelativePath',
  'reveal',
  'bookmark',
  'searchFolder',
  'splitFolder',
  'openAsSpecs',
  'openAsSpecsAsk',
  'setUpAsSpecs',
  'showAllSpecs',
  'lookForSpecs',
  'lookForSpecsAgain',
  'lookingForSpecs',
  'removeWorkspaceFolder',
  'initGit',
  'rename',
  'delete',
  'hideFromView',
  'unhideFromView',
] as const;

/** Native VS Code modal confirmation (not clipped to sidebar bounds and trusted by VS Code). */
export async function confirmInVsCodeModal(req: ConfirmDialogRequest): Promise<string | null> {
  const hasSections = Boolean(req.sections?.length);
  const headline = hasSections ? req.message : req.title;
  const detailParts: string[] = [];
  if (!hasSections && req.message) detailParts.push(req.message);
  for (const s of req.sections ?? []) {
    const shown = s.items.slice(0, MODAL_ITEM_CAP).map((item) => `• ${item}`);
    if (s.items.length > MODAL_ITEM_CAP) shown.push(`… and ${s.items.length - MODAL_ITEM_CAP} more`);
    detailParts.push(`${s.heading}:\n${shown.join('\n')}`);
  }
  const detail = detailParts.join('\n\n') || undefined;
  type ModalItem = vscode.MessageItem & { id: string };
  const items: ModalItem[] = req.buttons.map((b) => ({ title: b.label, id: b.id }));
  const picked = await vscode.window.showWarningMessage(headline, { modal: true, detail }, ...items);
  return picked?.id ?? null;
}

type FileActivityKind = WatchEventKind;

export interface SpecFilesViewDeps {
  listTree(): Promise<unknown>;
  /** One level of a lazy (dependency / build) folder. */
  listDir(relPath: string): Promise<unknown>;
  /** Several Markdown files for the spec board; the paths are validated there. */
  readMarkdownFiles(relPaths: unknown): Promise<MarkdownFileRead[]>;
  /** The specs found before, shared with the spec browser pages. */
  savedSpecs(): SavedSpecs | undefined;
  /** Scans the folders and reads the files again, for all tabs. */
  refreshFiles(): Promise<void>;
  /** Show the board of an item in the spec browser. `scope` is an opaque id, not a path to use. */
  openBoard(scope: string): void;
  fileOp(op: FileOp, confirm: ConfirmFn): Promise<FileOpResult>;
  addWorkspaceFolder(): Promise<void>;
  removeWorkspaceFolder(dirPath?: string): Promise<void>;
  openInBrowser(relPath: string, headingSlug: string | null, opts?: { compareHead?: boolean; inBoardTab?: boolean }): Promise<void>;
  openNativeDiff?(relPath: string): Promise<void>;
  getGitStatus?(): Promise<unknown>;
  getGitSetupState?(): Promise<unknown>;
  initGitFolders?(paths: string[], dontAskAgain?: boolean): Promise<unknown>;
  setGitSetupDontAsk?(value: boolean): Promise<void>;
  suggestCommitMessage?(repoRoot?: string): Promise<{ message: string; error?: string }>;
  commitAndPush?(opts?: { generateMessage?: boolean; message?: string; repoRoot?: string }): Promise<unknown>;
  discardChanges?(path?: string, repoRoot?: string): Promise<unknown>;
  getFileMtimes?(): Promise<Record<string, number>>;
  openInNewTab(relPath: string, headingSlug: string | null): Promise<void>;
  getSettings(): Record<string, unknown> | Promise<Record<string, unknown>>;
  saveSettings(settings: Record<string, unknown>): Promise<void>;
  saveExpandedDirs(dirs: string[]): Promise<void>;
  getWorkspaceRoot(): string;
  copyToClipboard(text: string): Promise<void>;
  showNotice(message: string): void;
  onViewVisible?(): void;
  getTheme(): 'light' | 'dark';
  /** Review mode state of the spec browser panel that owns it. */
  getReviewState(): unknown;
  /** Forward a whole-file note request to the spec browser in review mode. */
  addFileNote(relPath: string, anchor?: { top: number; left: number; bottom: number; right: number }): void;
  /** Open the spec browser's address-bar search limited to a folder. */
  searchInFolder(relPath: string): void;
}

export interface SpecFilesView {
  /** The file now shown in a spec browser panel (highlighted, marker cleared). */
  setActiveFile(relPath: string): void;
  /** Whether that file's tab is visible (false once hidden or closed). */
  setActiveShown(relPath: string, shown: boolean): void;
  /** Clear the active file when its tab is closed so clicking it again re-opens it. */
  clearActiveFile(relPath: string): void;
  settingsChanged(): void;
  expandedDirsChanged(dirs: unknown): void;
  /** Files were moved, created or deleted by a file list: reload the tree. */
  treeChanged(): void;
  /** Forward a batched workspace file-activity update from the shared watcher. */
  onWatchBatch(batch: WatchBatch): void;
  /** The app itself saved these files. Without paths, a whole folder changed. */
  filesRewritten(paths?: string[]): void;
  gitStatusChanged(changes: unknown): void;
  reviewStateChanged(state: unknown): void;
  /** Show or hide the non-blocking background-indexing progress bar. */
  setIndexing(active: boolean): void;
  /** Reveal and expand a folder in the sidebar file tree. */
  revealFolder(relPath: string): void;
  /** Whether the sidebar webview is currently visible. */
  isVisible(): boolean;
}

export function registerSpecFilesView(context: vscode.ExtensionContext, deps: SpecFilesViewDeps): SpecFilesView {
  let view: vscode.WebviewView | undefined;
  let activeFile = '';
  let activeShown = false;
  let indexing = false;
  let dirtyWhileHidden = false;
  let gitDirtyWhileHidden = false;
  let latestGitChanges: unknown = null;
  const log: { path: string; kind: FileActivityKind | 'seen'; at: number }[] = [];
  const addToLog = (path: string, kind: FileActivityKind | 'seen') => {
    log.push({ path, kind, at: Date.now() });
    if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
  };
  const post = (msg: Record<string, unknown>) => {
    if (!view || !view.visible) return;
    safePostMessage(view, msg);
  };

  const provider: vscode.WebviewViewProvider = {
    resolveWebviewView(webviewView) {
      view = webviewView;
      dirtyWhileHidden = false;
      gitDirtyWhileHidden = false;
      webviewView.webview.options = {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
      };
      webviewView.webview.html = getViewHtml(webviewView.webview, context.extensionUri);
      let visibleTimer: ReturnType<typeof setTimeout> | undefined;
      const scheduleVisible = () => {
        if (visibleTimer) clearTimeout(visibleTimer);
        visibleTimer = setTimeout(() => {
          visibleTimer = undefined;
          if (webviewView.visible) deps.onViewVisible?.();
        }, 250);
      };
      const visibilitySub = webviewView.onDidChangeVisibility(() => {
        if (webviewView.visible) {
          post({ type: 'indexingState', active: indexing });
          if (dirtyWhileHidden) {
            dirtyWhileHidden = false;
            post({ type: 'reload' });
          }
          if (gitDirtyWhileHidden && latestGitChanges !== null) {
            gitDirtyWhileHidden = false;
            post({ type: 'gitStatusChanged', changes: latestGitChanges });
          }
          scheduleVisible();
        } else if (visibleTimer) {
          clearTimeout(visibleTimer);
          visibleTimer = undefined;
        }
      });
      if (webviewView.visible) scheduleVisible();
      webviewView.onDidDispose(() => {
        if (visibleTimer) {
          clearTimeout(visibleTimer);
          visibleTimer = undefined;
        }
        visibilitySub.dispose();
        if (view === webviewView) {
          view = undefined;
          dirtyWhileHidden = false;
          gitDirtyWhileHidden = false;
        }
      });
      webviewView.webview.onDidReceiveMessage(async (msg) => {
        const reply = (ok: boolean, data?: unknown, error?: string) =>
          safePostMessage(webviewView, { type: 'response', id: msg.id, ok, data, error });
        try {
          switch (msg.type) {
            case 'listTree':
              return reply(true, await deps.listTree());
            case 'listDir':
              return reply(true, await deps.listDir(String(msg.relativePath ?? '')));
            case 'readMarkdownFiles':
              return reply(true, await deps.readMarkdownFiles(msg.relativePaths));
            case 'refreshFiles':
              await deps.refreshFiles();
              return reply(true);
            case 'loadSpecs':
              return reply(true, await deps.savedSpecs()?.load(msg.setup, msg.relativePaths));
            case 'saveSpecs':
              reply(true);
              await deps.savedSpecs()?.save(msg.setup, msg.files, msg.found);
              return;
            case 'openBoard':
              deps.openBoard(String(msg.scope ?? '').slice(0, 2000));
              return reply(true);
            case 'getSettings':
              return reply(true, await deps.getSettings());
            case 'saveSettings':
              await deps.saveSettings(
                msg.settings && typeof msg.settings === 'object'
                  ? (msg.settings as Record<string, unknown>)
                  : {}
              );
              return reply(true);
            case 'getWorkspaceRoot':
              return reply(true, deps.getWorkspaceRoot());
            case 'copyToClipboard':
              await deps.copyToClipboard(String(msg.text ?? ''));
              return reply(true);
            case 'showNotice':
              deps.showNotice(String(msg.message ?? ''));
              return reply(true);
            case 'getTheme':
              return reply(true, deps.getTheme());
            case 'getActiveFile':
              return reply(true, { path: activeFile, shown: activeShown });
            case 'getActivityLog': {
              const now = Date.now();
              return reply(true, log.map((e) => ({ path: e.path, kind: e.kind, ageMs: now - e.at })));
            }
            case 'getReviewState':
              return reply(true, deps.getReviewState());
            case 'getIndexingState':
              return reply(true, indexing);
            case 'addFileNote': {
              const a = msg.anchor as Record<string, unknown> | undefined;
              const anchor =
                a &&
                typeof a.top === 'number' &&
                Number.isFinite(a.top) &&
                typeof a.left === 'number' &&
                Number.isFinite(a.left) &&
                typeof a.bottom === 'number' &&
                Number.isFinite(a.bottom) &&
                typeof a.right === 'number' &&
                Number.isFinite(a.right)
                  ? { top: a.top, left: a.left, bottom: a.bottom, right: a.right }
                  : undefined;
              deps.addFileNote(String(msg.relativePath ?? ''), anchor);
              return reply(true);
            }
            case 'searchInFolder':
              deps.searchInFolder(String(msg.relativePath ?? ''));
              return reply(true);
            case 'saveExpandedDirs':
              await deps.saveExpandedDirs(Array.isArray(msg.dirs) ? msg.dirs.map(String) : []);
              return reply(true);
            case 'fileOp': {
              const result = await deps.fileOp(msg.op as FileOp, confirmInVsCodeModal);
              return reply(true, result);
            }
            case 'addWorkspaceFolder':
              await deps.addWorkspaceFolder();
              return reply(true);
            case 'removeWorkspaceFolder':
              await deps.removeWorkspaceFolder(typeof msg.dirPath === 'string' && msg.dirPath ? msg.dirPath : undefined);
              return reply(true);
            case 'open':
              await deps.openInBrowser(
                String(msg.relativePath ?? ''),
                msg.headingSlug ?? null,
                msg.opts && typeof msg.opts === 'object' ? (msg.opts as { compareHead?: boolean; inBoardTab?: boolean }) : undefined
              );
              return reply(true);
            case 'openNativeDiff':
              await deps.openNativeDiff?.(String(msg.relativePath ?? ''));
              return reply(true);
            case 'gitGetStatus':
              return reply(true, deps.getGitStatus ? await deps.getGitStatus() : []);
            case 'gitGetSetupState':
              return reply(true, deps.getGitSetupState ? await deps.getGitSetupState() : null);
            case 'gitInitFolders':
              return reply(
                true,
                deps.initGitFolders
                  ? await deps.initGitFolders(
                      Array.isArray(msg.paths) ? msg.paths.map(String) : [],
                      typeof msg.dontAskAgain === 'boolean' ? msg.dontAskAgain : undefined
                    )
                  : { initialized: [] }
              );
            case 'gitSetSetupDontAsk':
              await deps.setGitSetupDontAsk?.(Boolean(msg.value));
              return reply(true);
            case 'gitSuggestCommitMessage':
              return reply(
                true,
                deps.suggestCommitMessage
                  ? await deps.suggestCommitMessage(typeof msg.repoRoot === 'string' ? msg.repoRoot : undefined)
                  : { message: 'Update specs' }
              );
            case 'gitCommitAndPush':
              return reply(
                true,
                deps.commitAndPush
                  ? await deps.commitAndPush(msg as { generateMessage?: boolean; message?: string; repoRoot?: string })
                  : { committed: false, pushed: false, error: 'Git commit not supported' }
              );
            case 'gitDiscardChanges':
              return reply(
                true,
                deps.discardChanges
                  ? await deps.discardChanges(
                      typeof msg.path === 'string' ? msg.path : undefined,
                      typeof msg.repoRoot === 'string' ? msg.repoRoot : undefined
                    )
                  : { discarded: false, error: 'Discard changes not supported' }
              );
            case 'getFileMtimes':
              return reply(true, deps.getFileMtimes ? await deps.getFileMtimes() : {});
            case 'openInNewTab':
              await deps.openInNewTab(String(msg.relativePath ?? ''), msg.headingSlug ?? null);
              return reply(true);
            default:
              return reply(false, undefined, `Unknown message type: ${msg.type}`);
          }
        } catch (err) {
          reply(false, undefined, err instanceof Error ? err.message : String(err));
        }
      });
    },
  };

  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme(() => post({ type: 'themeChanged', theme: deps.getTheme() })),
    vscode.workspace.onDidChangeWorkspaceFolders(() => post({ type: 'reload' })),
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    ...MENU_ACTIONS.map((action) =>
      vscode.commands.registerCommand(`baSpecBrowser.ctx.${action}`, (ctx?: { targetPath?: unknown }) => {
        const targetPath = typeof ctx?.targetPath === 'string' ? ctx.targetPath : null;
        post({ type: 'menuAction', action, targetPath });
      })
    )
  );

  return {
    setActiveFile(relPath) {
      activeFile = relPath;
      activeShown = true;
      addToLog(relPath, 'seen');
      post({ type: 'activeFile', path: relPath, shown: true });
    },
    setActiveShown(relPath, shown) {
      if (relPath !== activeFile || shown === activeShown) return;
      activeShown = shown;
      post({ type: 'activeFile', path: relPath, shown });
    },
    clearActiveFile(relPath) {
      if (relPath !== activeFile) return;
      activeFile = '';
      activeShown = false;
      post({ type: 'activeFile', path: '', shown: false });
    },
    settingsChanged() {
      void Promise.resolve(deps.getSettings()).then((settings) => {
        post({ type: 'settingsChanged', settings });
      });
    },
    expandedDirsChanged(dirs) {
      post({ type: 'expandedDirs', dirs });
    },
    treeChanged() {
      if (view && !view.visible) {
        dirtyWhileHidden = true;
        return;
      }
      dirtyWhileHidden = false;
      post({ type: 'reload' });
    },
    onWatchBatch(batch) {
      if (!batch.events.length) return;
      for (const ev of batch.events) addToLog(ev.path, ev.kind);
      post({ type: 'fileActivityBatch', events: batch.events, changedDirs: batch.changedDirs });
    },
    filesRewritten(paths) {
      post({ type: 'filesRewritten', paths });
    },
    gitStatusChanged(changes) {
      latestGitChanges = changes;
      if (view && !view.visible) {
        gitDirtyWhileHidden = true;
        return;
      }
      gitDirtyWhileHidden = false;
      post({ type: 'gitStatusChanged', changes });
    },
    reviewStateChanged(state) {
      post({ type: 'reviewState', state });
    },
    setIndexing(active) {
      indexing = active;
      post({ type: 'indexingState', active });
    },
    revealFolder(relPath) {
      post({ type: 'revealFolder', path: relPath });
    },
    isVisible() {
      return Boolean(view?.visible);
    },
  };
}

function getViewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const v = String(Date.now());
  const jsUri = `${webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'file-browser.js'))}?v=${v}`;
  const cssUri = `${webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'ui-core.css'))}?v=${v}`;
  const nonce = crypto.randomBytes(16).toString('base64');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'nonce-${nonce}'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource} data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${cssUri}" />
  <style>html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }</style>
</head>
<body>
  <div id="app"></div>
  <script type="module" nonce="${nonce}">
    import { mountFileBrowserView } from '${jsUri}';

    const vscode = acquireVsCodeApi();
    let reqId = 0;
    const pending = new Map();
    const listeners = {
      fileActivity: new Set(),
      fileActivityBatch: new Set(),
      filesRewritten: new Set(),
      gitStatusChanged: new Set(),
      activeFile: new Set(),
      themeChanged: new Set(),
      settingsChanged: new Set(),
      expandedDirs: new Set(),
      reviewState: new Set(),
      revealFolder: new Set(),
      indexingState: new Set(),
    };
    const on = (name) => (cb) => {
      listeners[name].add(cb);
      return () => listeners[name].delete(cb);
    };
    const callHost = (type, payload) =>
      new Promise((resolve, reject) => {
        const id = ++reqId;
        pending.set(id, { resolve, reject });
        vscode.postMessage({ type, id, ...(payload || {}) });
      });

    let browser;
    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'response' && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.ok ? resolve(msg.data) : reject(new Error(msg.error || 'Request failed'));
      } else if (msg.type === 'fileActivity') {
        listeners.fileActivity.forEach((cb) => cb(msg.path, msg.kind));
      } else if (msg.type === 'fileActivityBatch') {
        listeners.fileActivityBatch.forEach((cb) => cb(msg.events, msg.changedDirs));
      } else if (msg.type === 'filesRewritten') {
        listeners.filesRewritten.forEach((cb) => cb(msg.paths));
      } else if (msg.type === 'gitStatusChanged') {
        listeners.gitStatusChanged.forEach((cb) => cb(msg.changes));
      } else if (msg.type === 'activeFile') {
        listeners.activeFile.forEach((cb) => cb(msg.path, msg.shown));
      } else if (msg.type === 'themeChanged') {
        listeners.themeChanged.forEach((cb) => cb(msg.theme));
      } else if (msg.type === 'settingsChanged') {
        listeners.settingsChanged.forEach((cb) => cb(msg.settings));
      } else if (msg.type === 'expandedDirs') {
        listeners.expandedDirs.forEach((cb) => cb(msg.dirs));
      } else if (msg.type === 'reviewState') {
        listeners.reviewState.forEach((cb) => cb(msg.state));
      } else if (msg.type === 'revealFolder') {
        listeners.revealFolder.forEach((cb) => cb(msg.path));
      } else if (msg.type === 'indexingState') {
        listeners.indexingState.forEach((cb) => cb(Boolean(msg.active)));
      } else if (msg.type === 'reload') {
        browser?.reload();
      } else if (msg.type === 'menuAction') {
        browser?.runMenuAction(msg.action, msg.targetPath);
      }
    });

    browser = mountFileBrowserView(document.getElementById('app'), {
      listTree: () => callHost('listTree'),
      listDir: (relativePath) => callHost('listDir', { relativePath }),
      readMarkdownFiles: (relativePaths) => callHost('readMarkdownFiles', { relativePaths }),
      savedSpecs: {
        load: (setup, relativePaths) => callHost('loadSpecs', { setup, relativePaths }),
        save: (setup, files, found) => callHost('saveSpecs', { setup, files, found }),
      },
      refreshFiles: () => callHost('refreshFiles'),
      openBoard: (scope) => void callHost('openBoard', { scope }),
      open: (relativePath, headingSlug, opts) => void callHost('open', { relativePath, headingSlug, opts }),
      openNativeDiff: (relativePath) => callHost('openNativeDiff', { relativePath }),
      getGitStatus: () => callHost('gitGetStatus'),
      getGitSetupState: () => callHost('gitGetSetupState'),
      initGitFolders: (paths, dontAskAgain) => callHost('gitInitFolders', { paths, dontAskAgain }),
      setGitSetupDontAsk: (value) => callHost('gitSetSetupDontAsk', { value }),
      onGitStatusChanged: on('gitStatusChanged'),
      suggestCommitMessage: (repoRoot) => callHost('gitSuggestCommitMessage', { repoRoot }),
      commitAndPush: (opts) => callHost('gitCommitAndPush', opts),
      discardChanges: (path, repoRoot) => callHost('gitDiscardChanges', { path, repoRoot }),
      getFileMtimes: () => callHost('getFileMtimes'),
      openInNewTab: (relativePath, headingSlug) => callHost('openInNewTab', { relativePath, headingSlug }),
      getSettings: () => callHost('getSettings'),
      saveSettings: (settings) => callHost('saveSettings', { settings }),
      getWorkspaceRoot: () => callHost('getWorkspaceRoot'),
      copyToClipboard: (text) => callHost('copyToClipboard', { text }),
      showNotice: (message) => void callHost('showNotice', { message }),
      searchInFolder: (relPath) => void callHost('searchInFolder', { relativePath: relPath }),
      onRevealFolder: on('revealFolder'),
      getTheme: () => callHost('getTheme'),
      onThemeChanged: on('themeChanged'),
      onSettingsChanged: on('settingsChanged'),
      onFileActivity: on('fileActivity'),
      onFileActivityBatch: on('fileActivityBatch'),
      onFilesRewritten: on('filesRewritten'),
      onActiveFile: on('activeFile'),
      getActivityLog: () => callHost('getActivityLog'),
      saveExpandedDirs: (dirs) => void callHost('saveExpandedDirs', { dirs }),
      onExpandedDirsChanged: on('expandedDirs'),
      getReviewState: () => callHost('getReviewState'),
      onReviewState: on('reviewState'),
      getIndexingState: () => callHost('getIndexingState'),
      onIndexingState: on('indexingState'),
      addFileNote: (relativePath, anchor) => void callHost('addFileNote', { relativePath, anchor }),
      fileOp: (op) => callHost('fileOp', { op }),
      addWorkspaceFolder: () => callHost('addWorkspaceFolder'),
      removeWorkspaceFolder: (dirPath) => callHost('removeWorkspaceFolder', dirPath ? { dirPath } : {}),
      nativeContextMenu: true,
    });
    callHost('getActiveFile').then((a) => a?.path && listeners.activeFile.forEach((cb) => cb(a.path, a.shown)));
  </script>
</body>
</html>`;
}
