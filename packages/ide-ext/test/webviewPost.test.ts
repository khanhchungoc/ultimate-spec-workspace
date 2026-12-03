import test from 'node:test';
import assert from 'node:assert/strict';
import { safePostMessage } from '../src/webviewPost.ts';

const fakeWebview = (result: Promise<boolean>, sent: unknown[]) => ({
  postMessage: (msg: unknown) => {
    sent.push(msg);
    return result;
  },
});

test('posts to a webview, or to the webview of a panel or view', () => {
  const sent: unknown[] = [];
  const webview = fakeWebview(Promise.resolve(true), sent);
  assert.equal(safePostMessage(webview as never, { a: 1 }), true);
  assert.equal(safePostMessage({ webview } as never, { b: 2 }), true);
  assert.deepEqual(sent, [{ a: 1 }, { b: 2 }]);
});

test('a closed panel (webview getter throws "Webview is disposed") gets nothing and nothing throws', () => {
  const closed = {
    get webview(): never {
      throw new Error('Webview is disposed');
    },
  };
  assert.equal(safePostMessage(closed as never, { a: 1 }), false);
  assert.equal(safePostMessage(undefined, { a: 1 }), false);
});

test('a rejected send is swallowed instead of becoming an unhandled rejection', async () => {
  let unhandled = false;
  const onUnhandled = () => {
    unhandled = true;
  };
  process.on('unhandledRejection', onUnhandled);
  safePostMessage(fakeWebview(Promise.reject(new Error('Webview is disposed')), []) as never, {});
  await new Promise((r) => setTimeout(r, 10));
  process.off('unhandledRejection', onUnhandled);
  assert.equal(unhandled, false);
});
