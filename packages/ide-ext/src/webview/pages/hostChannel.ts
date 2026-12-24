/** What both pages need to talk to the extension. */
import type { ArgsOf, ResponseEvent, ResultOf } from '../messages.ts';

/** The object that VS Code gives a page, once per page load (`acquireVsCodeApi`). */
export interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

interface Waiting {
  resolve(data: unknown): void;
  reject(error: Error): void;
}

/** Arguments are optional only for a request without any. */
type ArgsParam<Args> = Record<never, never> extends Args ? [args?: Args] : [args: Args];

/** Sends requests and gives each answer to the one who asked. `Calls` is a table of `messages.ts`. */
export function createHostChannel<Calls extends { [K in keyof Calls]: { args: object; result: unknown } }>(
  vscode: VsCodeApi
) {
  let lastId = 0;
  const waiting = new Map<number, Waiting>();

  function send<K extends keyof Calls & string>(type: K, args: ArgsOf<Calls, K> | undefined, answer: Waiting): number {
    const id = ++lastId;
    waiting.set(id, answer);
    vscode.postMessage({ type, id, ...args });
    return id;
  }

  /** A request with its id, for a caller that may cancel it. */
  function request<K extends keyof Calls & string>(type: K, ...[args]: ArgsParam<ArgsOf<Calls, K>>) {
    let id = 0;
    const result = new Promise<ResultOf<Calls, K>>((resolve, reject) => {
      id = send(type, args, { resolve: (data) => resolve(data as ResultOf<Calls, K>), reject });
    });
    return { id, result };
  }

  return {
    send,
    request,
    call: <K extends keyof Calls & string>(type: K, ...args: ArgsParam<ArgsOf<Calls, K>>): Promise<ResultOf<Calls, K>> =>
      request(type, ...args).result,
    settle(msg: ResponseEvent): void {
      const answer = waiting.get(msg.id as number);
      if (!answer) return;
      waiting.delete(msg.id as number);
      if (msg.ok) answer.resolve(msg.data);
      else answer.reject(new Error(msg.error || 'Request failed'));
    },
    /** Rejects a request now; a later answer is ignored. */
    fail(id: number, error: Error): void {
      waiting.get(id)?.reject(error);
      waiting.delete(id);
    },
    /** Ignores the answer to a request. */
    forget(id: number): void {
      waiting.delete(id);
    },
  };
}

/** The listeners of one kind of event. */
export function createListeners<Args extends unknown[], Result = void>() {
  const callbacks = new Set<(...args: Args) => Result>();
  return {
    on(callback: (...args: Args) => Result): () => void {
      callbacks.add(callback);
      return () => void callbacks.delete(callback);
    },
    emit(...args: Args): void {
      callbacks.forEach((callback) => callback(...args));
    },
    all: callbacks as ReadonlySet<(...args: Args) => Result>,
  };
}
