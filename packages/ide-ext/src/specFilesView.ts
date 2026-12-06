import * as vscode from 'vscode';
import type { ConfirmDialogRequest, ConfirmFn, FileOp, FileOpResult } from './fileOps';
import { safePostMessage } from './webviewPost';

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
  'rename',
  'delete',
] as const;

/** Native VS Code modal confirmation for the sidebar (not clipped to sidebar bounds). */
async function confirmInVsCodeModal(req: ConfirmDialogRequest): Promise<string | null> {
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

type FileActivityKind = 'created' | 'changed' | 'deleted';

export interface SpecFilesViewDeps {
  listTree(): unknown;
  /** One level of a lazy (dependency / build) folder. */
  listDir(relPath: string): unknown;
  readFile(relPath: string): string | null;
  /** Workspace-relative path for a file URI, or '' when it is outside / skipped. */
  toRelPath(uri: vscode.Uri): string;
  /** True for files the browser itself just saved (not an outside change). */
  wasRecentlySaved(fsPath: string): boolean;
  /** True for files the file list itself moved, created or deleted. */
  wasOwnChange(fsPath: string): boolean;
  /** Event for a folder, not a file (the list reloads instead of marking it). */
  isFolderEvent(fsPath: string, kind: FileActivityKind): boolean;
  fileOp(op: FileOp, confirm: ConfirmFn): Promise<FileOpResult>;
  addWorkspaceFolder(): Promise<void>;
  removeWorkspaceFolder(): Promise<void>;
  openInBrowser(relPath: string, headingSlug: string | null): Promise<void>;
  getSettings(): Record<string, unknown>;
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
  addFileNote(relPath: string): void;
  /** Open the spec browser's address-bar search limited to a folder. */
  searchInFolder(relPath: string): void;
  watchGlob: string;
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
  reviewStateChanged(state: unknown): void;
  /** Reveal and expand a folder in the sidebar file tree. */
  revealFolder(relPath: string): void;
}

export function registerSpecFilesView(context: vscode.ExtensionContext, deps: SpecFilesViewDeps): SpecFilesView {
  let view: vscode.WebviewView | undefined;
  let activeFile = '';
  let activeShown = false;
  const log: { path: string; kind: FileActivityKind | 'seen'; at: number }[] = [];
  const addToLog = (path: string, kind: FileActivityKind | 'seen') => {
    log.push({ path, kind, at: Date.now() });
    if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
  };
  const post = (msg: Record<string, unknown>) => safePostMessage(view, msg);

  const provider: vscode.WebviewViewProvider = {
    resolveWebviewView(webviewView) {
      view = webviewView;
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
        if (webviewView.visible) scheduleVisible();
        else if (visibleTimer) {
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
        if (view === webviewView) view = undefined;
      });
      webviewView.webview.onDidReceiveMessage((msg) => {
        const reply = (ok: boolean, data?: unknown, error?: string) =>
          safePostMessage(webviewView, { type: 'response', id: msg.id, ok, data, error });
        try {
          switch (msg.type) {
            case 'listTree':
              return reply(true, deps.listTree());
            case 'listDir':
              return reply(true, deps.listDir(String(msg.relativePath ?? '')));
            case 'readFile': {
              const text = deps.readFile(String(msg.relativePath ?? ''));
              return text === null ? reply(false, undefined, 'File not found') : reply(true, text);
            }
            case 'getSettings':
              return reply(true, deps.getSettings());
            case 'saveSettings':
              return void deps
                .saveSettings(
                  msg.settings && typeof msg.settings === 'object'
                    ? (msg.settings as Record<string, unknown>)
                    : {}
                )
                .then(() => reply(true));
            case 'getWorkspaceRoot':
              return reply(true, deps.getWorkspaceRoot());
            case 'copyToClipboard':
              return void deps.copyToClipboard(String(msg.text ?? '')).then(() => reply(true));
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
            case 'addFileNote':
              deps.addFileNote(String(msg.relativePath ?? ''));
              return reply(true);
            case 'searchInFolder':
              deps.searchInFolder(String(msg.relativePath ?? ''));
              return reply(true);
            case 'saveExpandedDirs':
              return void deps.saveExpandedDirs(Array.isArray(msg.dirs) ? msg.dirs.map(String) : []).then(() => reply(true));
            case 'fileOp':
              return void deps
                .fileOp(msg.op as FileOp, confirmInVsCodeModal)
                .then((result) => reply(true, result));
            case 'addWorkspaceFolder':
              return void deps.addWorkspaceFolder().then(() => reply(true));
            case 'removeWorkspaceFolder':
              return void deps.removeWorkspaceFolder().then(() => reply(true));
            case 'open':
              return void deps
                .openInBrowser(String(msg.relativePath ?? ''), msg.headingSlug ?? null)
                .then(() => reply(true));
            default:
              return reply(false, undefined, `Unknown message type: ${msg.type}`);
          }
        } catch (err) {
          reply(false, undefined, err instanceof Error ? err.message : String(err));
        }
      });
    },
  };

  const onFileEvent = (uri: vscode.Uri, kind: FileActivityKind) => {
    if (deps.wasOwnChange(uri.fsPath)) return;
    if (kind !== 'deleted' && deps.wasRecentlySaved(uri.fsPath)) return;
    const rel = deps.toRelPath(uri);
    if (!rel) return;
    if (deps.isFolderEvent(uri.fsPath, kind)) {
      if (kind !== 'changed') post({ type: 'reload' });
      return;
    }
    addToLog(rel, kind);
    post({ type: 'fileActivity', path: rel, kind });
  };

  const watcher = vscode.workspace.createFileSystemWatcher(deps.watchGlob);
  context.subscriptions.push(
    watcher,
    watcher.onDidChange((uri) => onFileEvent(uri, 'changed')),
    watcher.onDidCreate((uri) => onFileEvent(uri, 'created')),
    watcher.onDidDelete((uri) => onFileEvent(uri, 'deleted')),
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
      post({ type: 'settingsChanged', settings: deps.getSettings() });
    },
    expandedDirsChanged(dirs) {
      post({ type: 'expandedDirs', dirs });
    },
    treeChanged() {
      post({ type: 'reload' });
    },
    reviewStateChanged(state) {
      post({ type: 'reviewState', state });
    },
    revealFolder(relPath) {
      post({ type: 'revealFolder', path: relPath });
    },
  };
}

function getViewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'ui-core.js'));
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'ui-core.css'));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource} data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${cssUri}" />
  <style>html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }</style>
</head>
<body>
  <div id="app"></div>
  <script type="module">
    import { mountFileBrowserView } from '${jsUri}';

    const vscode = acquireVsCodeApi();
    let reqId = 0;
    const pending = new Map();
    const listeners = {
      fileActivity: new Set(),
      activeFile: new Set(),
      themeChanged: new Set(),
      settingsChanged: new Set(),
      expandedDirs: new Set(),
      reviewState: new Set(),
      revealFolder: new Set(),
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
      } else if (msg.type === 'reload') {
        browser?.reload();
      } else if (msg.type === 'menuAction') {
        browser?.runMenuAction(msg.action, msg.targetPath);
      }
    });

    browser = mountFileBrowserView(document.getElementById('app'), {
      listTree: () => callHost('listTree'),
      listDir: (relativePath) => callHost('listDir', { relativePath }),
      readFile: (relativePath) => callHost('readFile', { relativePath }),
      open: (relativePath, headingSlug) => void callHost('open', { relativePath, headingSlug }),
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
      onActiveFile: on('activeFile'),
      getActivityLog: () => callHost('getActivityLog'),
      saveExpandedDirs: (dirs) => void callHost('saveExpandedDirs', { dirs }),
      onExpandedDirsChanged: on('expandedDirs'),
      getReviewState: () => callHost('getReviewState'),
      onReviewState: on('reviewState'),
      addFileNote: (relativePath) => void callHost('addFileNote', { relativePath }),
      fileOp: (op) => callHost('fileOp', { op }),
      addWorkspaceFolder: () => callHost('addWorkspaceFolder'),
      removeWorkspaceFolder: () => callHost('removeWorkspaceFolder'),
      nativeContextMenu: true,
    });
    callHost('getActiveFile').then((a) => a?.path && listeners.activeFile.forEach((cb) => cb(a.path, a.shown)));
  </script>
</body>
</html>`;
}
