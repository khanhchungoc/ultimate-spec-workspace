/** The live status of the tickets that specs link to, by ticket URL, so a changed link never shows the old status. */
import type { RemoteTicketRef } from '../../../shared/src/remoteComments.ts';
import type { RemoteTicketStatusResult } from '../../../shared/src/remoteStatus.ts';
import type { RemoteCommentsAccess, StorageAdapter } from '../adapter.ts';

export type TicketStatus =
  | { state: 'loading' }
  | { state: 'ok'; status: string }
  | { state: 'unavailable'; reason: string };
/** A new function each time a status changes, so a page can see that it must draw again. */
export type TicketStatusLookup = (ticket: RemoteTicketRef) => TicketStatus;

const TTL_MS = 5 * 60_000;
/** CLI calls at the same time. */
const LIMIT = 3;
/** Answers that arrive together cause one redraw. */
const REDRAW_MS = 50;

export function createTicketStatusStore(fetch: (ticket: RemoteTicketRef) => Promise<RemoteTicketStatusResult>, now: () => number = Date.now) {
  const cache = new Map<string, { at: number; value: TicketStatus }>();
  /** URLs that are asked for, or wait for their turn. */
  const pending = new Set<string>();
  const queue: RemoteTicketRef[] = [];
  const listeners = new Set<() => void>();
  let running = 0;
  /** An answer from before a `clear` is ignored. */
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** After its time, an answer is still shown while the ticket is asked again, so the label does not blink. */
  const get = (ticket: RemoteTicketRef): TicketStatus => {
    const hit = cache.get(ticket.url);
    if (hit && now() - hit.at < TTL_MS) return hit.value;
    if (!pending.has(ticket.url)) {
      pending.add(ticket.url);
      queue.push(ticket);
      // After the current draw.
      queueMicrotask(next);
    }
    return hit?.value ?? { state: 'loading' };
  };
  let lookup: TicketStatusLookup = (ticket) => get(ticket);

  const changed = (): void => {
    timer ??= setTimeout(() => {
      timer = null;
      lookup = (ticket) => get(ticket);
      listeners.forEach((listener) => listener());
    }, REDRAW_MS);
  };

  function next(): void {
    while (running < LIMIT && queue.length > 0) {
      const ticket = queue.shift()!;
      const asked = generation;
      running++;
      void fetch(ticket)
        .then(
          (result): TicketStatus => (result.ok ? { state: 'ok', status: result.status } : { state: 'unavailable', reason: result.errorMessage }),
          (): TicketStatus => ({ state: 'unavailable', reason: 'Could not read the ticket.' })
        )
        .then((value) => {
          running--;
          if (asked === generation) {
            pending.delete(ticket.url);
            cache.set(ticket.url, { at: now(), value });
            changed();
          }
          next();
        });
    }
  }

  return {
    lookup: (): TicketStatusLookup => lookup,
    subscribe(listener: () => void): void {
      listeners.add(listener);
    },
    /** After sign in or sign out. */
    clear(): void {
      generation++;
      cache.clear();
      pending.clear();
      queue.length = 0;
      changed();
    },
    /** The user can have signed in or installed the CLI in a terminal. */
    retryFailed(): void {
      let dropped = false;
      for (const [url, { value }] of cache) if (value.state === 'unavailable') dropped = cache.delete(url);
      if (dropped) changed();
    },
  };
}

export type TicketStatusStore = ReturnType<typeof createTicketStatusStore>;

const stores = new WeakMap<RemoteCommentsAccess, TicketStatusStore>();

/** One store for each host. Null if the host cannot read a status. */
export function ticketStatusStore(remote: RemoteCommentsAccess | undefined): TicketStatusStore | null {
  if (!remote?.fetchStatus) return null;
  let store = stores.get(remote);
  if (!store) {
    const made = createTicketStatusStore((ticket) => remote.fetchStatus!(ticket));
    stores.set(remote, (store = made));
    if (typeof window !== 'undefined') window.addEventListener('focus', () => made.retryFailed());
  }
  return store;
}

/** The store of a host with tickets, told to `changed` after each change. Null on other hosts. */
export function watchTicketStatuses(adapter: StorageAdapter, changed: () => void): TicketStatusStore | null {
  const store = adapter.capabilities.remoteComments ? ticketStatusStore(adapter.remoteComments) : null;
  store?.subscribe(changed);
  return store;
}
