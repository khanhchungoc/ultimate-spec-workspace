"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
function activate(context) {
    context.subscriptions.push(vscode.window.registerCustomEditorProvider('baSpecBrowser.spikeEditor', new SpecSpikeEditorProvider(context), {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false,
    }));
    context.subscriptions.push(vscode.commands.registerCommand('baSpecBrowser.openSpike', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || !editor.document.fileName.endsWith('.md')) {
            vscode.window.showWarningMessage('Open a .md file first to launch BA Spec Browser (Spike).');
            return;
        }
        await vscode.commands.executeCommand('vscode.openWith', editor.document.uri, 'baSpecBrowser.spikeEditor');
    }));
}
function deactivate() { }
class SpecSpikeEditorProvider {
    context;
    constructor(context) {
        this.context = context;
    }
    async resolveCustomTextEditor(document, webviewPanel, _token) {
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
        const localResourceRoots = [this.context.extensionUri];
        if (workspaceFolder) {
            localResourceRoots.push(workspaceFolder.uri);
        }
        // Required for Cursor & VS Code webview scripts
        webviewPanel.webview.options = {
            enableScripts: true,
            localResourceRoots,
        };
        const docDir = path.dirname(document.uri.fsPath);
        const rootDir = workspaceFolder ? workspaceFolder.uri.fsPath : docDir;
        const sendDocumentToWebview = () => {
            const text = document.getText();
            const htmlDiagrams = {};
            const regex = /!\[[^\]]*\]\(([^)]+\.html)\)/g;
            let match;
            while ((match = regex.exec(text)) !== null) {
                const relPath = match[1];
                const resolved = path.resolve(docDir, relPath);
                if (resolved.startsWith(rootDir + path.sep) && fs.existsSync(resolved)) {
                    htmlDiagrams[relPath] = fs.readFileSync(resolved, 'utf8');
                }
            }
            webviewPanel.webview.postMessage({
                type: 'render',
                text,
                relativePath: vscode.workspace.asRelativePath(document.uri, false),
                htmlDiagrams,
            });
        };
        webviewPanel.webview.html = this.getWebviewHtml(webviewPanel.webview);
        const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
            if (e.document.uri.toString() === document.uri.toString()) {
                sendDocumentToWebview();
            }
        });
        const msgSub = webviewPanel.webview.onDidReceiveMessage(async (msg) => {
            if (msg.type === 'ready') {
                sendDocumentToWebview();
            }
            else if (msg.type === 'copyQuote') {
                const rel = vscode.workspace.asRelativePath(document.uri, false).replace(/\\/g, '/');
                const quotedLines = String(msg.snippet || '')
                    .split('\n')
                    .map((l) => `> ${l}`)
                    .join('\n');
                const payload = `@${rel}:L${msg.startLine}-L${msg.endLine}\n${quotedLines}`;
                await vscode.env.clipboard.writeText(payload);
                vscode.window.showInformationMessage(`Copied quote @${rel}:L${msg.startLine}-L${msg.endLine}`);
            }
            else if (msg.type === 'saveHtmlDiagram') {
                const relPath = String(msg.relativePath || '');
                const resolved = path.resolve(docDir, relPath);
                if (!resolved.startsWith(rootDir + path.sep)) {
                    vscode.window.showErrorMessage(`Blocked save outside workspace: ${relPath}`);
                    return;
                }
                fs.writeFileSync(resolved, String(msg.html || ''), 'utf8');
                vscode.window.showInformationMessage(`Saved HTML diagram: ${relPath}`);
                webviewPanel.webview.postMessage({ type: 'diagramSaved', relativePath: relPath });
            }
        });
        webviewPanel.onDidDispose(() => {
            changeSub.dispose();
            msgSub.dispose();
        });
    }
    getWebviewHtml(_webview) {
        return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'self' data: blob:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BA Spec Browser (Spike)</title>
  <style>
    body { font-family: var(--vscode-font-family, system-ui, sans-serif); color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); margin: 0; padding: 16px 24px; line-height: 1.5; }
    .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 10px; margin-bottom: 16px; }
    .badge { font-size: 11px; padding: 2px 8px; border-radius: 10px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
    .line-block { display: flex; gap: 12px; padding: 4px 8px; border-radius: 4px; align-items: flex-start; }
    .line-block:hover { background: var(--vscode-list-hoverBackground); }
    .ln { color: var(--vscode-editorLineNumber-foreground); font-family: monospace; font-size: 12px; min-width: 36px; user-select: none; }
    .content { flex: 1; white-space: pre-wrap; font-family: var(--vscode-editor-font-family, monospace); font-size: 13px; }
    .ctx-menu { position: fixed; z-index: 1000; display: none; min-width: 190px; background: var(--vscode-menu-background, #252526); color: var(--vscode-menu-foreground, #cccccc); border: 1px solid var(--vscode-menu-border, #454545); border-radius: 4px; box-shadow: 0 4px 12px rgba(0,0,0,0.35); padding: 4px 0; }
    .ctx-item { display: flex; justify-content: space-between; align-items: center; width: 100%; padding: 6px 12px; border: none; background: transparent; color: inherit; font-size: 12px; cursor: pointer; text-align: left; }
    .ctx-item:hover { background: var(--vscode-menu-selectionBackground, #04395e); color: var(--vscode-menu-selectionForeground, #ffffff); }
    .ctx-shortcut { opacity: 0.7; font-size: 11px; margin-left: 12px; }
    .diagram-card { margin: 12px 0 12px 48px; border: 1px solid var(--vscode-panel-border); border-radius: 8px; overflow: hidden; }
    .diagram-bar { display: flex; justify-content: space-between; align-items: center; padding: 6px 12px; background: var(--vscode-sideBar-background); font-size: 12px; }
    iframe { width: 100%; height: 280px; border: none; background: #ffffff; display: block; }
  </style>
</head>
<body>
  <div class="header">
    <strong id="file-title">BA Spec Browser (Spike)</strong>
    <span class="badge">Select text + Ctrl+Shift+Q or Right-Click → Quote to Chat</span>
  </div>
  <div id="root">Loading...</div>
  <div id="ctx-menu" class="ctx-menu">
    <button id="ctx-quote-btn" class="ctx-item" type="button">
      <span>Quote to Chat</span>
      <span class="ctx-shortcut">Ctrl+Shift+Q</span>
    </button>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    const root = document.getElementById('root');
    const titleEl = document.getElementById('file-title');
    const ctxMenu = document.getElementById('ctx-menu');
    const ctxQuoteBtn = document.getElementById('ctx-quote-btn');
    let diagramEntries = [];
    let pendingFallbackLine = null;

    function hideCtxMenu() {
      ctxMenu.style.display = 'none';
      pendingFallbackLine = null;
    }

    function getSelectionQuote(fallbackLineEl) {
      const sel = window.getSelection();
      const selectedText = sel ? sel.toString().trim() : '';
      if (selectedText && sel.rangeCount > 0) {
        const anchorEl = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
        const focusEl = sel.focusNode && (sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement);
        const aLine = anchorEl && anchorEl.closest ? anchorEl.closest('[data-line]') : null;
        const bLine = focusEl && focusEl.closest ? focusEl.closest('[data-line]') : null;
        const n1 = aLine ? Number(aLine.getAttribute('data-line')) : 1;
        const n2 = bLine ? Number(bLine.getAttribute('data-line')) : n1;
        return {
          startLine: Math.min(n1, n2),
          endLine: Math.max(n1, n2),
          snippet: selectedText
        };
      }
      if (fallbackLineEl) {
        const lineNum = Number(fallbackLineEl.getAttribute('data-line'));
        const contentEl = fallbackLineEl.querySelector('.content');
        return {
          startLine: lineNum,
          endLine: lineNum,
          snippet: contentEl ? contentEl.textContent : ''
        };
      }
      return null;
    }

    function sendQuote(fallbackLineEl) {
      const quote = getSelectionQuote(fallbackLineEl);
      if (!quote || !quote.snippet) return;
      vscode.postMessage({
        type: 'copyQuote',
        startLine: quote.startLine,
        endLine: quote.endLine,
        snippet: quote.snippet
      });
    }

    root.addEventListener('contextmenu', (e) => {
      const lineEl = e.target && e.target.closest ? e.target.closest('.line-block') : null;
      const sel = window.getSelection();
      if (!lineEl && (!sel || !sel.toString().trim())) return;
      e.preventDefault();
      pendingFallbackLine = lineEl;
      ctxMenu.style.left = e.clientX + 'px';
      ctxMenu.style.top = e.clientY + 'px';
      ctxMenu.style.display = 'block';
    });

    ctxQuoteBtn.addEventListener('click', () => {
      sendQuote(pendingFallbackLine);
      hideCtxMenu();
    });

    document.addEventListener('click', (e) => {
      if (!ctxMenu.contains(e.target)) hideCtxMenu();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideCtxMenu();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        sendQuote(null);
      }
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg && msg.type === 'render') {
        titleEl.textContent = msg.relativePath || 'Spec';
        renderLines(msg.text || '', msg.htmlDiagrams || {});
      } else if (msg && msg.type === 'save-html-diagram') {
        const entry = diagramEntries.find((d) => d.iframe.contentWindow === event.source);
        if (entry) {
          vscode.postMessage({
            type: 'saveHtmlDiagram',
            relativePath: entry.relativePath,
            html: msg.html
          });
        }
      } else if (msg && msg.type === 'diagramSaved') {
        const entry = diagramEntries.find((d) => d.relativePath === msg.relativePath);
        if (entry && entry.iframe.contentWindow) {
          entry.iframe.contentWindow.postMessage({ type: 'save-confirmed' }, '*');
        }
      }
    });

    function renderLines(text, htmlDiagrams) {
      root.innerHTML = '';
      diagramEntries = [];
      const lines = text.split(/\\r?\\n/);
      lines.forEach((line, idx) => {
        const lineNum = idx + 1;
        const row = document.createElement('div');
        row.className = 'line-block';
        row.setAttribute('data-line', String(lineNum));

        const ln = document.createElement('span');
        ln.className = 'ln';
        ln.textContent = String(lineNum);

        const content = document.createElement('div');
        content.className = 'content';
        content.textContent = line;

        row.appendChild(ln);
        row.appendChild(content);
        root.appendChild(row);

        const m = line.match(/!\\[[^\\]]*\\]\\(([^)]+\\.html)\\)/);
        if (m && htmlDiagrams[m[1]]) {
          const card = document.createElement('div');
          card.className = 'diagram-card';
          const bar = document.createElement('div');
          bar.className = 'diagram-bar';
          bar.textContent = 'Sandboxed HTML Diagram: ' + m[1];
          const iframe = document.createElement('iframe');
          iframe.setAttribute('sandbox', 'allow-scripts');
          iframe.srcdoc = htmlDiagrams[m[1]];
          card.appendChild(bar);
          card.appendChild(iframe);
          root.appendChild(card);
          diagramEntries.push({ iframe, relativePath: m[1] });
        }
      });
    }

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
    }
}
//# sourceMappingURL=extension.js.map