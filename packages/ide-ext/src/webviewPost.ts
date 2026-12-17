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
  message: unknown,
  onNotDelivered?: () => void
): boolean {
  if (!target) return false;
  try {
    // `in` checks for the property without calling the getter that throws.
    const webview = 'webview' in target ? target.webview : target;
    void Promise.resolve(webview.postMessage(message)).then(
      (delivered) => {
        if (delivered === false) onNotDelivered?.();
      },
      () => undefined
    );
    return true;
  } catch {
    return false;
  }
}

export interface MessageRetryQueue {
  /** Queue a message whose delivery returned `false` so it can be retried. */
  enqueue(message: unknown): void;
  /** Reset backoff and retry all queued messages now (for example, when a tab becomes visible). */
  flush(): void;
  /** Drop all queued messages and cancel any pending retry timer. */
  clear(): void;
  /** Number of messages currently queued for retry. */
  size(): number;
}

export interface MessageRetryQueueOptions {
  delaysMs?: readonly number[];
  maxSize?: number;
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancel?: (handle: ReturnType<typeof setTimeout>) => void;
}

const DEFAULT_RETRY_DELAYS_MS = [150, 400, 1000] as const;
const DEFAULT_MAX_RETRY_QUEUE_SIZE = 50;

/**
 * Holds messages that VS Code's `webview.postMessage` reported as undelivered (`false`)
 * and retries them with bounded backoff, or immediately when `flush()` is called.
 */
export function createMessageRetryQueue(
  send: (message: unknown) => void,
  opts?: MessageRetryQueueOptions
): MessageRetryQueue {
  const delays = opts?.delaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const maxSize = opts?.maxSize ?? DEFAULT_MAX_RETRY_QUEUE_SIZE;
  const schedule = opts?.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = opts?.cancel ?? ((handle) => clearTimeout(handle));

  let pending: unknown[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoffIndex = 0;

  const scheduleNext = () => {
    if (timer !== undefined || pending.length === 0 || backoffIndex >= delays.length) return;
    const delay = delays[backoffIndex];
    backoffIndex += 1;
    timer = schedule(() => {
      timer = undefined;
      drain();
    }, delay);
  };

  const drain = () => {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    for (const msg of batch) send(msg);
  };

  return {
    enqueue(message: unknown): void {
      if (maxSize <= 0) return;
      const obj = message && typeof message === 'object' ? (message as { type?: unknown; id?: unknown }) : null;
      if (obj?.type === 'response' && obj.id !== undefined) {
        pending = pending.filter(
          (item) => !(item && typeof item === 'object' && (item as { type?: unknown; id?: unknown }).type === 'response' && (item as { id?: unknown }).id === obj.id)
        );
      } else if (obj?.type === 'switchFile') {
        pending = pending.filter(
          (item) => !(item && typeof item === 'object' && (item as { type?: unknown }).type === 'switchFile')
        );
      }
      if (pending.length >= maxSize) {
        pending.shift();
      }
      pending.push(message);
      scheduleNext();
    },

    flush(): void {
      backoffIndex = 0;
      if (timer !== undefined) {
        cancel(timer);
        timer = undefined;
      }
      drain();
    },

    clear(): void {
      pending = [];
      backoffIndex = 0;
      if (timer !== undefined) {
        cancel(timer);
        timer = undefined;
      }
    },

    size: () => pending.length,
  };
}
