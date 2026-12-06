/**
 * Holds the messages a spec browser tab must not miss while its page is not running.
 *
 * VS Code destroys a hidden tab's page and loads it again on return; `postMessage` to a page that is
 * not loaded yet is dropped. The page says `viewReady` once it has finished loading, and until then
 * (and while the tab is hidden) messages that carry state wait here and go out, in order, at that point.
 * Messages the page re-reads on its own when it loads are not worth keeping and are dropped.
 */

type Message = { type?: unknown; path?: unknown; [key: string]: unknown };

/** Newest message of the type wins: an older one is replaced by it. */
const LAST_WINS = new Set(['switchFile', 'searchInFolder', 'syntaxColors']);
/** One waiting message per file: the same kind of note about the same file collapses into one. */
const ONE_PER_PATH = new Set(['addFileNote', 'reviewNotice', 'reviewedCopyChanged']);

export interface WebviewOutbox {
  /** Sends the message now, holds it for later, or drops it, depending on whether the page is running. */
  post(message: unknown): void;
  /** The page finished loading: send what was held, in order. */
  setReady(): void;
  /** The page is gone or about to be reloaded: hold messages from now on. */
  setNotReady(): void;
  isReady(): boolean;
}

export function createWebviewOutbox(send: (message: unknown) => void, startReady = false): WebviewOutbox {
  let ready = startReady;
  let held: Message[] = [];

  return {
    post(message) {
      if (ready) {
        send(message);
        return;
      }
      const m = message as Message | null;
      const type = m && typeof m === 'object' ? m.type : undefined;
      if (typeof type !== 'string') return;
      if (LAST_WINS.has(type)) {
        held = held.filter((h) => h.type !== type);
      } else if (ONE_PER_PATH.has(type)) {
        held = held.filter((h) => !(h.type === type && h.path === m!.path));
      } else {
        return; // The page reads this again when it loads (reload, file activity, theme, settings...).
      }
      held.push(m!);
    },
    setReady() {
      ready = true;
      const out = held;
      held = [];
      for (const m of out) send(m);
    },
    setNotReady() {
      ready = false;
    },
    isReady: () => ready,
  };
}
