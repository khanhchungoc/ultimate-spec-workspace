import { test } from 'node:test';
import assert from 'node:assert/strict';
import type * as vscode from 'vscode';
import { cancelConfirms, confirmInWebview, settleConfirm } from '../src/webviewConfirm.ts';

function fakeWebview() {
  const posted: unknown[] = [];
  const webview = {
    postMessage(msg: unknown) {
      posted.push(msg);
      return Promise.resolve(true);
    },
  } as unknown as vscode.Webview;
  return { webview, posted };
}

test('settleConfirm ignores replies from a different webview and accepts replies from the originating webview', async () => {
  const a = fakeWebview();
  const b = fakeWebview();

  const p = confirmInWebview(a.webview, {
    title: 'Delete?',
    message: 'Are you sure?',
    buttons: [{ id: 'delete', label: 'Delete' }],
  });

  const sent = a.posted[0] as { dialogId: number };
  assert.ok(typeof sent.dialogId === 'number');

  // Forged reply from another webview must be ignored
  settleConfirm(sent.dialogId, 'delete', b.webview);

  // Legitimate reply from originating webview resolves the promise
  settleConfirm(sent.dialogId, 'cancel', a.webview);
  assert.equal(await p, 'cancel');
});

test('cancelConfirms cancels only dialogs belonging to the closed webview', async () => {
  const a = fakeWebview();
  const b = fakeWebview();

  const pa = confirmInWebview(a.webview, {
    title: 'A',
    message: 'A',
    buttons: [{ id: 'ok', label: 'OK' }],
  });
  const pb = confirmInWebview(b.webview, {
    title: 'B',
    message: 'B',
    buttons: [{ id: 'ok', label: 'OK' }],
  });

  cancelConfirms(a.webview);
  assert.equal(await pa, null);

  const sentB = b.posted[0] as { dialogId: number };
  settleConfirm(sentB.dialogId, 'ok', b.webview);
  assert.equal(await pb, 'ok');
});
