/**
 * Incremental cache for reviewed-copy folder scans: avoids rescanning the entire workspace
 * on every tab open or single-file edit while keeping changed/deleted sets accurate.
 * Plain Node only (no `vscode` import) so it can be unit-tested.
 */
import type { ReviewedCopyStore } from './reviewedCopies';
import type { ReviewedScanResult } from '../../shared/src/adapterTypes.ts';
import type { ScanFile } from './reviewedScan';

export type ReviewedScanFn = (
  store: ReviewedCopyStore,
  files: ScanFile[],
  opts?: { reportDeleted?: boolean },
) => Promise<ReviewedScanResult>;

export interface ReviewedScanCacheOptions {
  /** Optional custom full-scan function (defaults to built-in scan matching `scanReviewedCopies`). */
  scan?: ReviewedScanFn;
}

export interface ReviewedScanCache {
  getOrScan(store: ReviewedCopyStore, listFiles: () => Promise<ScanFile[]>): Promise<ReviewedScanResult>;
  updatePath(store: ReviewedCopyStore, key: string, file: ScanFile | null, opts?: { baselineIfMissing?: boolean }): Promise<void>;
  invalidate(): void;
  has(): boolean;
}

interface CacheState {
  changed: Set<string>;
  deleted: Set<string>;
  untrackedKeys: Set<string>;
  /** Untracked count from a custom `opts.scan` whose individual keys are opaque. */
  baseUntracked: number;
}

const YIELD_EVERY = 25;
const FLUSH_EVERY = 200;
const lf = (t: string) => t.replace(/\r\n/g, '\n');

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ENOENT';
}

function toResult(state: CacheState): ReviewedScanResult {
  return {
    changed: Array.from(state.changed).sort(),
    deleted: Array.from(state.deleted).sort(),
    untracked: state.baseUntracked + state.untrackedKeys.size,
  };
}

function cloneResult(res: ReviewedScanResult): ReviewedScanResult {
  return {
    changed: [...res.changed],
    deleted: [...res.deleted],
    untracked: res.untracked,
  };
}

/**
 * Full scan matching `scanReviewedCopies` semantics while also retaining the set of
 * untracked keys and using mtimeMs+size disk stamps to skip unchanged files.
 */
async function runFullScan(store: ReviewedCopyStore, files: ScanFile[]): Promise<CacheState> {
  const changed = new Set<string>();
  const untrackedKeys = new Set<string>();
  const stamps = store.getDiskStamps ? await store.getDiskStamps() : null;
  let count = await store.size();
  let n = 0;
  let pending: Array<{ key: string; text: string; mtimeMs?: number; size?: number }> = [];
  let pendingStamps: Array<{ key: string; mtimeMs: number; size: number }> = [];
  const flush = async () => {
    if (pending.length) {
      const batch = pending;
      pending = [];
      await store.setMany(batch);
    }
    if (pendingStamps.length && store.setDiskStamps) {
      const stampBatch = pendingStamps;
      pendingStamps = [];
      await store.setDiskStamps(stampBatch);
    }
  };

  for (const file of files) {
    if (n++ > 0 && n % YIELD_EVERY === 1) await new Promise<void>((r) => setImmediate(r));
    if (file.size > store.maxBytes) {
      untrackedKeys.add(file.key);
      continue;
    }
    if (stamps && typeof file.mtimeMs === 'number' && Number.isFinite(file.mtimeMs)) {
      const stamp = stamps.get(file.key);
      if (stamp && stamp.mtimeMs === file.mtimeMs && stamp.size === file.size) {
        continue;
      }
    }
    let text: string;
    try {
      text = await file.read();
    } catch {
      continue;
    }
    const copy = await store.get(file.key);
    if (copy !== null) {
      if (lf(copy) !== lf(text)) {
        changed.add(file.key);
      } else if (store.setDiskStamps && typeof file.mtimeMs === 'number' && Number.isFinite(file.mtimeMs)) {
        pendingStamps.push({ key: file.key, mtimeMs: file.mtimeMs, size: file.size });
        if (pendingStamps.length >= FLUSH_EVERY) await flush();
      }
    } else if (count < store.maxEntries) {
      pending.push({
        key: file.key,
        text,
        ...(typeof file.mtimeMs === 'number' && Number.isFinite(file.mtimeMs)
          ? { mtimeMs: file.mtimeMs, size: file.size }
          : {}),
      });
      count++;
      if (pending.length >= FLUSH_EVERY) await flush();
    } else {
      untrackedKeys.add(file.key);
    }
  }
  await flush();

  const present = new Set(files.map((f) => f.key));
  const deleted = new Set<string>();
  for (const k of await store.keys()) {
    if (!present.has(k)) deleted.add(k);
  }
  return { changed, deleted, untrackedKeys, baseUntracked: 0 };
}

export function createReviewedScanCache(opts: ReviewedScanCacheOptions = {}): ReviewedScanCache {
  const customScan = opts.scan;
  let cached: CacheState | null = null;
  let generation = 0;
  let inFlight: { gen: number; promise: Promise<ReviewedScanResult> } | null = null;
  const pendingUpdates = new Map<string, { store: ReviewedCopyStore; file: ScanFile | null; baselineIfMissing?: boolean }>();
  const keyQueues = new Map<string, Promise<void>>();

  const serializeKey = (key: string, task: () => Promise<void>): Promise<void> => {
    const prev = keyQueues.get(key) ?? Promise.resolve();
    const next = prev.then(task, task);
    const cleanup = next.finally(() => {
      if (keyQueues.get(key) === cleanup) keyQueues.delete(key);
    });
    keyQueues.set(key, cleanup);
    return next;
  };

  const applyUpdate = async (
    store: ReviewedCopyStore,
    key: string,
    file: ScanFile | null,
    gen: number,
    baselineIfMissing = true,
  ): Promise<void> => {
    if (gen !== generation || cached === null) return;
    const copy = await store.get(key);
    if (gen !== generation || cached === null) return;

    if (file === null) {
      cached.changed.delete(key);
      cached.untrackedKeys.delete(key);
      if (copy !== null) cached.deleted.add(key);
      else cached.deleted.delete(key);
      return;
    }

    cached.deleted.delete(key);
    if (file.size > store.maxBytes) {
      cached.changed.delete(key);
      cached.untrackedKeys.add(key);
      return;
    }

    let text: string;
    try {
      text = await file.read();
    } catch (err) {
      if (gen !== generation || cached === null) return;
      if (isEnoent(err)) {
        cached.changed.delete(key);
        cached.untrackedKeys.delete(key);
        if (copy !== null) cached.deleted.add(key);
        else cached.deleted.delete(key);
      }
      return;
    }
    if (gen !== generation || cached === null) return;

    if (copy !== null) {
      cached.untrackedKeys.delete(key);
      if (lf(copy) !== lf(text)) {
        cached.changed.add(key);
      } else {
        cached.changed.delete(key);
        if (store.setDiskStamps && typeof file.mtimeMs === 'number' && Number.isFinite(file.mtimeMs)) {
          await store.setDiskStamps([{ key, mtimeMs: file.mtimeMs, size: file.size }]);
        }
      }
    } else if (!baselineIfMissing) {
      // Watcher events on newly created or unreviewed files must not seed reviewedCopies,
      // otherwise changesController sees copy === disk and drops the new file from Changes.
      cached.changed.delete(key);
      cached.untrackedKeys.delete(key);
    } else {
      cached.changed.delete(key);
      if ((await store.size()) < store.maxEntries) {
        if (gen !== generation || cached === null) return;
        await store.setMany([
          {
            key,
            text,
            ...(typeof file.mtimeMs === 'number' && Number.isFinite(file.mtimeMs)
              ? { mtimeMs: file.mtimeMs, size: file.size }
              : {}),
          },
        ]);
        if (gen !== generation || cached === null) return;
        cached.untrackedKeys.delete(key);
      } else {
        cached.untrackedKeys.add(key);
      }
    }
  };

  return {
    getOrScan(store, listFiles) {
      if (cached !== null) return Promise.resolve(toResult(cached));
      if (inFlight !== null && inFlight.gen === generation) {
        return inFlight.promise.then(cloneResult);
      }

      const gen = generation;
      pendingUpdates.clear();

      const promise = (async (): Promise<ReviewedScanResult> => {
        const files = await listFiles();
        let nextState: CacheState;
        if (customScan) {
          const res = await customScan(store, files);
          nextState = {
            changed: new Set(res.changed),
            deleted: new Set(res.deleted),
            untrackedKeys: new Set<string>(),
            baseUntracked: res.untracked,
          };
        } else {
          nextState = await runFullScan(store, files);
        }

        if (gen !== generation) {
          return toResult(nextState);
        }

        cached = nextState;

        while (pendingUpdates.size > 0 && gen === generation) {
          const batch = Array.from(pendingUpdates.entries());
          pendingUpdates.clear();
          for (const [k, u] of batch) {
            await serializeKey(k, () => applyUpdate(u.store, k, u.file, gen, u.baselineIfMissing));
          }
        }

        return cached !== null ? toResult(cached) : toResult(nextState);
      })().finally(() => {
        if (inFlight?.gen === gen) inFlight = null;
      });

      inFlight = { gen, promise };
      return promise.then(cloneResult);
    },

    updatePath(store, key, file, opts) {
      const baselineIfMissing = opts?.baselineIfMissing;
      if (cached === null) {
        if (inFlight !== null && inFlight.gen === generation) {
          pendingUpdates.set(key, { store, file, baselineIfMissing });
        }
        return Promise.resolve();
      }
      const gen = generation;
      return serializeKey(key, () => applyUpdate(store, key, file, gen, baselineIfMissing));
    },

    invalidate() {
      generation++;
      cached = null;
      inFlight = null;
      pendingUpdates.clear();
    },

    has() {
      return cached !== null;
    },
  };
}
