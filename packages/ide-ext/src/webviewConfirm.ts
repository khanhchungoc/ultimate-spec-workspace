import type * as vscode from 'vscode';
import type { ConfirmDialogRequest } from './fileOps';

/**
 * Shows a confirm dialog inside a webview (the spec browser or the sidebar)
 * instead of VS Code's native modal, and waits for the answer.
 * The webview replies with { type: 'confirmDialogResult', dialogId, choice }.
 */
const pending = new Map<number, { webview: vscode.Webview; resolve: (choice: string | null) => void }>();
let nextId = 0;

export function confirmInWebview(webview: vscode.Webview, request: ConfirmDialogRequest): Promise<string | null> {
  const dialogId = ++nextId;
  return new Promise((resolve) => {
    pending.set(dialogId, { webview, resolve });
    webview.postMessage({ type: 'confirmDialog', dialogId, request }).then(
      (delivered) => {
        if (!delivered) settleConfirm(dialogId, null);
      },
      () => settleConfirm(dialogId, null)
    );
  });
}

/** The webview answered (null = cancelled). */
export function settleConfirm(dialogId: unknown, choice: unknown): void {
  const entry = pending.get(Number(dialogId));
  if (!entry) return;
  pending.delete(Number(dialogId));
  entry.resolve(typeof choice === 'string' ? choice : null);
}

/** The webview closed: cancel its open dialogs. */
export function cancelConfirms(webview: vscode.Webview): void {
  for (const [id, entry] of pending) if (entry.webview === webview) settleConfirm(id, null);
}
