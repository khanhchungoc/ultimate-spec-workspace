import type * as vscode from 'vscode';

/**
 * Sends a message to a webview, panel or sidebar view that may already be closed.
 *
 * Once a panel or view is closed, VS Code makes its `.webview` property throw
 * "Webview is disposed". File watchers, theme changes and slow replies can still
 * fire after that; when the throw happens inside an event handler, VS Code logs
 * "FAILED to handle event" under the extension's Uncaught Errors. A closed target
 * simply gets nothing. Returns true when the message was handed to VS Code.
 */
export function safePostMessage(
  target: vscode.Webview | vscode.WebviewPanel | vscode.WebviewView | undefined,
  message: unknown
): boolean {
  if (!target) return false;
  try {
    // `in` checks for the property without calling the getter that throws.
    const webview = 'webview' in target ? target.webview : target;
    void webview.postMessage(message).then(undefined, () => undefined);
    return true;
  } catch {
    return false;
  }
}
