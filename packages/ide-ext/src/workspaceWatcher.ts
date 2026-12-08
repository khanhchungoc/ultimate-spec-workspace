/**
 * Plain-Node workspace watcher batching and tree-cache helpers (no `vscode` import so
 * they can be unit-tested directly).
 */

export type WatchEventKind = 'created' | 'changed' | 'deleted';

export interface WatchEvent {
  /** Workspace-relative path with forward slashes. */
  path: string;
  kind: WatchEventKind;
}

export interface WatchBatch {
  /** Coalesced per-path events in this window. */
  events: WatchEvent[];
  /** Parent directory relative paths ('' for root) whose membership changed (created/deleted). */
  changedDirs: string[];
  /** True if any created or deleted event occurred (tree structure changed). */
  treeChanged: boolean;
}

export interface WorkspaceWatcherBatcherOptions {
  /** Fixed batch window in milliseconds from the first queued event (default 250). */
  debounceMs?: number;
  /** Return true to drop an event before batching. */
  shouldIgnore?: (relPath: string) => boolean;
  /** Called when a non-empty batch flushes. */
  onBatch: (batch: WatchBatch) => void;
}

export interface WorkspaceWatcherBatcher {
  push(relPath: string, kind: WatchEventKind): void;
  flush(): void;
  dispose(): void;
}

const DEFAULT_DEBOUNCE_MS = 250;

function normalizeRelPath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function parentDirOf(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx === -1 ? '' : relPath.slice(0, idx);
}

/**
 * Coalesces workspace file-watcher events into fixed-window batches so bursts
 * (e.g. `npm install`, `git checkout`) still flush regularly without starving UI updates.
 */
export function createWorkspaceWatcherBatcher(
  opts: WorkspaceWatcherBatcherOptions,
): WorkspaceWatcherBatcher {
  const debounceMs = opts.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const { shouldIgnore, onBatch } = opts;
  const pending = new Map<string, WatchEventKind>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const flush = () => {
    clearTimer();
    if (disposed || pending.size === 0) return;

    const events: WatchEvent[] = [];
    const changedDirSet = new Set<string>();
    let treeChanged = false;

    for (const [path, kind] of pending) {
      events.push({ path, kind });
      if (kind === 'created' || kind === 'deleted') {
        treeChanged = true;
        changedDirSet.add(parentDirOf(path));
      }
    }
    pending.clear();

    onBatch({
      events,
      changedDirs: Array.from(changedDirSet).sort(),
      treeChanged,
    });
  };

  const push = (relPath: string, kind: WatchEventKind) => {
    if (disposed) return;
    const path = normalizeRelPath(relPath);
    if (!path) return;
    if (shouldIgnore?.(path)) return;

    const prev = pending.get(path);
    if (prev === undefined) {
      pending.set(path, kind);
    } else if (prev === 'created' && kind === 'changed') {
      pending.set(path, 'created');
    } else if (prev === 'created' && kind === 'deleted') {
      pending.delete(path);
      if (pending.size === 0) clearTimer();
    } else if (prev === 'deleted' && kind === 'created') {
      pending.set(path, 'changed');
    } else if (prev === 'changed' && kind === 'deleted') {
      pending.set(path, 'deleted');
    } else {
      pending.set(path, kind);
    }

    // Fixed window from first queued event: do not reset an active timer under bursts.
    if (pending.size > 0 && timer === null) {
      timer = setTimeout(() => {
        timer = null;
        flush();
      }, debounceMs);
    }
  };

  const dispose = () => {
    disposed = true;
    clearTimer();
    pending.clear();
  };

  return { push, flush, dispose };
}

/**
 * `changedDirs` holds parent directories ('' for workspace root) of created/deleted paths.
 * A view showing root + `expandedDirs` needs a tree refresh iff any directory in `changedDirs`
 * is the root ('') or currently expanded.
 */
export function doesTreeChangeAffectDirs(
  changedDirs: readonly string[],
  expandedDirs: ReadonlySet<string>,
): boolean {
  for (const dir of changedDirs) {
    if (dir === '' || expandedDirs.has(dir)) return true;
  }
  return false;
}

export interface TreeCache<T> {
  /** Return cached value, share an in-flight load, or invoke `loader`. */
  get(loader: () => Promise<T>): Promise<T>;
  /** Replace cached value directly and bump generation so stale in-flight loads cannot overwrite it. */
  set(value: T): void;
  /** Drop cached value and discard any stale in-flight load. */
  invalidate(): void;
  /** Whether a fresh cached value is currently held. */
  has(): boolean;
}

/**
 * Generation-guarded async cache for tree data: deduplicates concurrent loads and
 * prevents an in-flight load invalidated mid-flight from poisoning the cache.
 */
export function createTreeCache<T>(): TreeCache<T> {
  let hasValue = false;
  let value: T | undefined;
  let generation = 0;
  let inFlight: { gen: number; promise: Promise<T> } | null = null;

  return {
    get(loader) {
      if (hasValue) return Promise.resolve(value as T);
      if (inFlight !== null && inFlight.gen === generation) return inFlight.promise;

      const gen = generation;
      const promise = (async () => loader())().then(
        (result) => {
          if (gen === generation) {
            value = result;
            hasValue = true;
            inFlight = null;
          } else if (inFlight?.gen === gen) {
            inFlight = null;
          }
          return result;
        },
        (err) => {
          if (inFlight?.gen === gen) inFlight = null;
          throw err;
        },
      );
      inFlight = { gen, promise };
      return promise;
    },

    set(nextValue) {
      generation++;
      value = nextValue;
      hasValue = true;
      inFlight = null;
    },

    invalidate() {
      generation++;
      hasValue = false;
      value = undefined;
      inFlight = null;
    },

    has() {
      return hasValue;
    },
  };
}

/**
 * Compares two workspace-relative paths after slash normalization (case-insensitive on Windows).
 */
export function isSameRelPath(a: string, b: string, caseInsensitive = false): boolean {
  if (!a || !b) return false;
  const na = normalizeRelPath(a);
  const nb = normalizeRelPath(b);
  return caseInsensitive ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

/**
 * Returns true when a watcher event represents a content write or atomic recreate
 * targeting the active file (`changed` or `created`).
 */
export function isActiveFileWatchEvent(
  event: WatchEvent,
  activeRelPath: string,
  caseInsensitive = false,
): boolean {
  if (event.kind !== 'changed' && event.kind !== 'created') return false;
  return isSameRelPath(event.path, activeRelPath, caseInsensitive);
}
