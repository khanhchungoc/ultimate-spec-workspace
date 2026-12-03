import * as vscode from 'vscode';

/**
 * "Spec Files" view in its own activity bar container (left bar, like the
 * Explorer). It is a webview that mounts the exact file browser component the
 * spec browser's Files drawer uses (ui-core `mountFileBrowserView`), so both
 * always look and behave the same.
 */

const VIEW_ID = 'baSpecBrowser.files';

type FileActivityKind = 'created' | 'changed' | 'deleted';

export interface SpecFilesViewDeps {
  listTree(): unknown;
  readFile(relPath: string): string | null;
  /** Workspace-relative path for a file URI, or '' when it is outside / skipped. */
  toRelPath(uri: vscode.Uri): string;
  /** True for files the browser itself just saved (not an outside change). */
  wasRecentlySaved(fsPath: string): boolean;
  openInBrowser(relPath: string, headingSlug: string | null): void;
  getSettings(): Record<string, unknown>;
  getTheme(): 'light' | 'dark';
  watchGlob: string;
}

export interface SpecFilesView {
  /** The file now shown in a spec browser panel (highlighted, marker cleared). */
  setActiveFile(relPath: string): void;
  settingsChanged(): void;
}

export function registerSpecFilesView(context: vscode.ExtensionContext, deps: SpecFilesViewDeps): SpecFilesView {
  let view: vscode.WebviewView | undefined;
  let activeFile = '';
  const post = (msg: Record<string, unknown>) => void view?.webview.postMessage(msg);

  const provider: vscode.WebviewViewProvider = {
    resolveWebviewView(webviewView) {
      view = webviewView;
      webviewView.webview.options = {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
      };
      webviewView.webview.html = getViewHtml(webviewView.webview, context.extensionUri);
      webviewView.onDidDispose(() => {
        if (view === webviewView) view = undefined;
      });
      webviewView.webview.onDidReceiveMessage((msg) => {
        const reply = (ok: boolean, data?: unknown, error?: string) =>
          webviewView.webview.postMessage({ type: 'response', id: msg.id, ok, data, error });
        try {
          switch (msg.type) {
            case 'listTree':
              return reply(true, deps.listTree());
            case 'readFile': {
              const text = deps.readFile(String(msg.relativePath ?? ''));
              return text === null ? reply(false, undefined, 'File not found') : reply(true, text);
            }
            case 'getSettings':
              return reply(true, deps.getSettings());
            case 'getTheme':
              return reply(true, deps.getTheme());
            case 'getActiveFile':
              return reply(true, activeFile);
            case 'open':
              deps.openInBrowser(String(msg.relativePath ?? ''), msg.headingSlug ?? null);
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

  const onFileEvent = (uri: vscode.Uri, kind: FileActivityKind) => {
    if (kind !== 'deleted' && deps.wasRecentlySaved(uri.fsPath)) return;
    const rel = deps.toRelPath(uri);
    if (rel) post({ type: 'fileActivity', path: rel, kind });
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
    })
  );

  return {
    setActiveFile(relPath) {
      activeFile = relPath;
      post({ type: 'activeFile', path: relPath });
    },
    settingsChanged() {
      post({ type: 'settingsChanged', settings: deps.getSettings() });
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
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource};" />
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
    const listeners = { fileActivity: new Set(), activeFile: new Set(), themeChanged: new Set(), settingsChanged: new Set() };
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
        listeners.activeFile.forEach((cb) => cb(msg.path));
      } else if (msg.type === 'themeChanged') {
        listeners.themeChanged.forEach((cb) => cb(msg.theme));
      } else if (msg.type === 'settingsChanged') {
        listeners.settingsChanged.forEach((cb) => cb(msg.settings));
      } else if (msg.type === 'reload') {
        browser?.reload();
      }
    });

    browser = mountFileBrowserView(document.getElementById('app'), {
      listTree: () => callHost('listTree'),
      readFile: (relativePath) => callHost('readFile', { relativePath }),
      open: (relativePath, headingSlug) => void callHost('open', { relativePath, headingSlug }),
      getSettings: () => callHost('getSettings'),
      getTheme: () => callHost('getTheme'),
      onThemeChanged: on('themeChanged'),
      onSettingsChanged: on('settingsChanged'),
      onFileActivity: on('fileActivity'),
      onActiveFile: on('activeFile'),
      getExpandedDirs: () => (vscode.getState() || {}).expandedDirs || [],
      saveExpandedDirs: (expandedDirs) => vscode.setState({ ...(vscode.getState() || {}), expandedDirs }),
    });
    callHost('getActiveFile').then((path) => path && listeners.activeFile.forEach((cb) => cb(path)));
  </script>
</body>
</html>`;
}
