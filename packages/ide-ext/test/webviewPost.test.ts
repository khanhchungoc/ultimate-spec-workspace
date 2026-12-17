import test from 'node:test';
import assert from 'node:assert/strict';
import { createMessageRetryQueue, safePostMessage } from '../src/webviewPost.ts';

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
  let notDelivered = 0;
  const onUnhandled = () => {
    unhandled = true;
  };
  process.on('unhandledRejection', onUnhandled);
  safePostMessage(
    fakeWebview(Promise.reject(new Error('Webview is disposed')), []) as never,
    {},
    () => {
      notDelivered += 1;
    }
  );
  await new Promise((r) => setTimeout(r, 10));
  process.off('unhandledRejection', onUnhandled);
  assert.equal(unhandled, false);
  assert.equal(notDelivered, 0);
});

test('calls onNotDelivered only when postMessage resolves to false', async () => {
  let notDelivered = 0;
  safePostMessage(fakeWebview(Promise.resolve(true), []) as never, { ok: 1 }, () => {
    notDelivered += 1;
  });
  safePostMessage(fakeWebview(Promise.resolve(false), []) as never, { dropped: 1 }, () => {
    notDelivered += 1;
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(notDelivered, 1);
});

test('createMessageRetryQueue retries with bounded backoff, dedupes response/switchFile, and flushes on demand', () => {
  const sent: unknown[] = [];
  const timers: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  const queue = createMessageRetryQueue(
    (msg) => sent.push(msg),
    {
      delaysMs: [100, 300],
      schedule: (fn, ms) => {
        const entry = { fn, ms, cancelled: false };
        timers.push(entry);
        return entry as unknown as ReturnType<typeof setTimeout>;
      },
      cancel: (handle) => {
        (handle as unknown as { cancelled: boolean }).cancelled = true;
      },
    }
  );

  queue.enqueue({ type: 'response', id: 1, ok: true, data: 'old' });
  queue.enqueue({ type: 'response', id: 1, ok: true, data: 'new' });
  queue.enqueue({ type: 'switchFile', path: 'a.md' });
  queue.enqueue({ type: 'switchFile', path: 'b.md' });
  assert.equal(queue.size(), 2);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 100);

  timers[0].fn();
  assert.deepEqual(sent, [
    { type: 'response', id: 1, ok: true, data: 'new' },
    { type: 'switchFile', path: 'b.md' },
  ]);
  assert.equal(queue.size(), 0);

  // Re-enqueue uses next backoff delay, then stops scheduling once delays are exhausted.
  queue.enqueue({ type: 'response', id: 2, ok: true });
  assert.equal(timers.length, 2);
  assert.equal(timers[1].ms, 300);
  timers[1].fn();
  queue.enqueue({ type: 'response', id: 3, ok: true });
  assert.equal(timers.length, 2);

  // Manual flush resets backoff and retries immediately.
  queue.flush();
  assert.deepEqual(sent[sent.length - 1], { type: 'response', id: 3, ok: true });
  queue.enqueue({ type: 'response', id: 4, ok: true });
  assert.equal(timers.length, 3);
  assert.equal(timers[2].ms, 100);

  queue.clear();
  assert.equal(queue.size(), 0);
  assert.equal(timers[2].cancelled, true);
});
