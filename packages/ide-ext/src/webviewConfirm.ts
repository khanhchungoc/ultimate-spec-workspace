import type * as vscode from 'vscode';
import type { ConfirmDialogRequest } from '../../shared/src/adapterTypes.ts';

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
        if (!delivered) settleConfirm(dialogId, null, webview);
      },
      () => settleConfirm(dialogId, null, webview)
    );
  });
}

/** The webview answered (null = cancelled). Verifies the reply came from the originating webview. */
export function settleConfirm(dialogId: unknown, choice: unknown, senderWebview: vscode.Webview): void {
  const id = Number(dialogId);
  const entry = pending.get(id);
  if (!entry || entry.webview !== senderWebview) return;
  pending.delete(id);
  entry.resolve(typeof choice === 'string' ? choice : null);
}

/** The webview closed: cancel its open dialogs. */
export function cancelConfirms(webview: vscode.Webview): void {
  for (const [id, entry] of pending) if (entry.webview === webview) settleConfirm(id, null, webview);
}
