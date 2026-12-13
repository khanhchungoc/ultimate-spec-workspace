/**
 * "Last reviewed" copy of each spec, kept in the extension's own storage (never in the
 * workspace, so Git never sees it). The spec browser highlights everything that changed
 * since this copy when a file is opened, even edits made while it was closed.
 * Plain Node only (no `vscode` import) so it can be unit-tested.
 */
import { randomUUID } from 'crypto';
import { promises as fsp } from 'fs';
import * as path from 'path';

interface IndexEntry {
  /** File name inside the store folder. */
  file: string;
  /** Last read or write, ms since 1970 (for dropping the least recently used). */
  used: number;
  /** Workspace file mtimeMs when this copy was last verified equal to disk. */
  diskMtimeMs?: number;
  /** Workspace file size in bytes when this copy was last verified equal to disk. */
  diskSize?: number;
}

export interface DiskStamp {
  mtimeMs: number;
  size: number;
}

export interface ReviewedCopyOptions {
  maxEntries?: number;
  maxBytes?: number;
  maxAgeMs?: number;
  now?: () => number;
  /** Debounce delay in ms for persisting `index.json` on single mutations (0 = immediate). */
  indexFlushMs?: number;
}

export const DEFAULT_MAX_ENTRIES = 5000;
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
export const DEFAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_AGE_MS = DEFAULT_MAX_AGE_MS;
export const DEFAULT_INDEX_FLUSH_MS = 250;

export interface ReviewedCopyStore {
  get(key: string): Promise<string | null>;
  set(key: string, text: string): Promise<void>;
  /** A file or folder was moved / renamed: its copies follow (keys are `/`-separated paths). */
  move(fromKey: string, toKey: string): Promise<void>;
  /** Store many copies, saving the index once (same size rules as `set`). */
  setMany(entries: Array<{ key: string; text: string; mtimeMs?: number; size?: number }>): Promise<void>;
  /** Forget one copy (no-op when absent). */
  delete(key: string): Promise<void>;
  /** Forget many copies, saving the index once (no-op for absent keys). */
  deleteMany(keys: string[]): Promise<void>;
  /** Remove all stored copies and the index file. */
  clearAll(): Promise<void>;
  /** Write any pending index updates to disk immediately. */
  flush(): Promise<void>;
  /** All keys that have a copy. */
  keys(): Promise<string[]>;
  /** Number of stored copies. */
  size(): Promise<number>;
  /** Last-verified disk stamps (mtimeMs + size) keyed by path, for skipping unchanged reads. */
  getDiskStamps?(): Promise<Map<string, DiskStamp>>;
  /** Record verified disk stamps for keys already in the store (debounced). */
  setDiskStamps?(entries: Array<{ key: string; mtimeMs: number; size: number }>): Promise<void>;
  readonly maxEntries: number;
  readonly maxBytes: number;
}

export function createReviewedCopyStore(dir: string, opts: ReviewedCopyOptions = {}): ReviewedCopyStore {
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxAgeMs = opts.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const now = opts.now ?? (() => Date.now());
  const indexFlushMs = Math.max(0, opts.indexFlushMs ?? DEFAULT_INDEX_FLUSH_MS);
  const indexPath = path.join(dir, 'index.json');
  let index: Record<string, IndexEntry> | null = null;
  let indexPromise: Promise<Record<string, IndexEntry>> | null = null;
  let dirty = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  // Every mutation runs after the previous one, so the index file is never written twice at once.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const isExpired = (entry: IndexEntry, ts: number): boolean =>
    maxAgeMs > 0 && (typeof entry.used !== 'number' || ts - entry.used > maxAgeMs);

  async function pruneExpired(idx: Record<string, IndexEntry>): Promise<boolean> {
    if (maxAgeMs <= 0) return false;
    const ts = now();
    let pruned = false;
    for (const key of Object.keys(idx)) {
      if (isExpired(idx[key], ts)) {
        await removeEntry(idx, key);
        pruned = true;
      }
    }
    return pruned;
  }

  function loadIndex(): Promise<Record<string, IndexEntry>> {
    if (index) return Promise.resolve(index);
    if (!indexPromise) {
      indexPromise = (async () => {
        try {
          const parsed = JSON.parse(await fsp.readFile(indexPath, 'utf8'));
          const safeIdx: Record<string, IndexEntry> = Object.create(null);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const key of Object.keys(parsed)) {
              Object.defineProperty(safeIdx, key, {
                value: (parsed as Record<string, IndexEntry>)[key],
                enumerable: true,
                writable: true,
                configurable: true,
              });
            }
          }
          index = safeIdx;
        } catch {
          index = Object.create(null); // Missing or damaged: start empty (files simply get a fresh baseline).
        }
        if (await pruneExpired(index!)) {
          await markDirty(false);
        }
        return index!;
      })();
    }
    return indexPromise;
  }

  async function saveIndex(idx: Record<string, IndexEntry>): Promise<void> {
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${indexPath}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(idx));
    await fsp.rename(tmp, indexPath);
  }

  function clearFlushTimer(): void {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }

  async function flushIfDirty(): Promise<void> {
    clearFlushTimer();
    if (!dirty || !index) return;
    await saveIndex(index);
    dirty = false;
  }

  async function markDirty(immediate: boolean): Promise<void> {
    dirty = true;
    if (immediate || indexFlushMs === 0) {
      await flushIfDirty();
      return;
    }
    clearFlushTimer();
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void serial(flushIfDirty);
    }, indexFlushMs);
    flushTimer.unref?.();
  }

  // Random names: a moved entry keeps its file, so names must never depend on the path.
  const newFileName = () => `${randomUUID()}.txt`;

  async function removeEntry(idx: Record<string, IndexEntry>, key: string): Promise<boolean> {
    const entry = idx[key];
    if (!entry) return false;
    delete idx[key];
    await fsp.rm(path.join(dir, entry.file), { force: true });
    return true;
  }

  const applySetMany = (entries: Array<{ key: string; text: string; mtimeMs?: number; size?: number }>, immediate: boolean) =>
    serial(async () => {
      if (!entries.length) return;
      const idx = await loadIndex();
      await pruneExpired(idx);
      await fsp.mkdir(dir, { recursive: true });
      for (const { key, text, mtimeMs, size } of entries) {
        if (Buffer.byteLength(text, 'utf8') > maxBytes) {
          await removeEntry(idx, key);
          continue;
        }
        const file = idx[key]?.file ?? newFileName();
        await fsp.writeFile(path.join(dir, file), text, 'utf8');
        const hasStamp =
          typeof mtimeMs === 'number' && Number.isFinite(mtimeMs) && typeof size === 'number' && Number.isFinite(size);
        idx[key] = hasStamp ? { file, used: now(), diskMtimeMs: mtimeMs, diskSize: size } : { file, used: now() };
      }
      const keys = Object.keys(idx);
      if (keys.length > maxEntries) {
        keys.sort((a, b) => idx[a].used - idx[b].used);
        for (const old of keys.slice(0, keys.length - maxEntries)) await removeEntry(idx, old);
      }
      await markDirty(immediate);
    });

  const applyDeleteMany = (keys: string[], immediate: boolean) =>
    serial(async () => {
      if (!keys.length) return;
      const idx = await loadIndex();
      let changed = false;
      for (const key of keys) {
        if (await removeEntry(idx, key)) changed = true;
      }
      if (changed) await markDirty(immediate);
    });

  const store: ReviewedCopyStore = {
    maxEntries,
    maxBytes,

    delete: (key) => applyDeleteMany([key], false),

    deleteMany: (keys) => applyDeleteMany(keys, true),

    clearAll: () =>
      serial(async () => {
        clearFlushTimer();
        const idx = await loadIndex();
        for (const key of Object.keys(idx)) {
          await removeEntry(idx, key);
        }
        dirty = false;
        await fsp.rm(indexPath, { force: true });
      }),

    flush: () => serial(flushIfDirty),

    keys: () =>
      serial(async () => {
        const idx = await loadIndex();
        if (await pruneExpired(idx)) await markDirty(false);
        return Object.keys(idx);
      }),

    size: () =>
      serial(async () => {
        const idx = await loadIndex();
        if (await pruneExpired(idx)) await markDirty(false);
        return Object.keys(idx).length;
      }),

    getDiskStamps: () =>
      serial(async () => {
        const idx = await loadIndex();
        if (await pruneExpired(idx)) await markDirty(false);
        const stamps = new Map<string, DiskStamp>();
        for (const [key, entry] of Object.entries(idx)) {
          if (
            typeof entry.diskMtimeMs === 'number' &&
            Number.isFinite(entry.diskMtimeMs) &&
            typeof entry.diskSize === 'number' &&
            Number.isFinite(entry.diskSize)
          ) {
            stamps.set(key, { mtimeMs: entry.diskMtimeMs, size: entry.diskSize });
          }
        }
        return stamps;
      }),

    setDiskStamps: (entries) =>
      serial(async () => {
        if (!entries.length) return;
        const idx = await loadIndex();
        let changed = false;
        for (const { key, mtimeMs, size } of entries) {
          const entry = idx[key];
          if (!entry || !Number.isFinite(mtimeMs) || !Number.isFinite(size)) continue;
          if (entry.diskMtimeMs !== mtimeMs || entry.diskSize !== size) {
            entry.diskMtimeMs = mtimeMs;
            entry.diskSize = size;
            changed = true;
          }
        }
        if (changed) await markDirty(false);
      }),

    get: async (key) => {
      const idx = await loadIndex();
      const entry = idx[key];
      if (!entry) return null;
      if (isExpired(entry, now())) {
        await serial(async () => {
          if (idx[key] === entry) {
            await removeEntry(idx, key);
            await markDirty(false);
          }
        });
        return null;
      }
      try {
        const text = await fsp.readFile(path.join(dir, entry.file), 'utf8');
        entry.used = now();
        return text;
      } catch {
        if (idx[key] === entry) delete idx[key];
        return null;
      }
    },

    set: (key, text) => applySetMany([{ key, text }], false),

    setMany: (entries) => applySetMany(entries, true),

    move: (fromKey, toKey) =>
      serial(async () => {
        if (!fromKey || !toKey || fromKey === toKey) return;
        const idx = await loadIndex();
        const moves: Array<{ oldKey: string; nextKey: string; entry: IndexEntry }> = [];
        const movingOldKeys = new Set<string>();
        for (const key of Object.keys(idx)) {
          let next: string | null = null;
          if (key === fromKey) next = toKey;
          else if (key.startsWith(`${fromKey}/`)) next = toKey + key.slice(fromKey.length);
          if (next === null) continue;
          moves.push({ oldKey: key, nextKey: next, entry: idx[key] });
          movingOldKeys.add(key);
        }
        if (!moves.length) return;
        const nextKeys = new Set(moves.map((m) => m.nextKey));
        for (const oldKey of movingOldKeys) {
          delete idx[oldKey];
        }
        for (const nextKey of nextKeys) {
          if (!movingOldKeys.has(nextKey)) {
            await removeEntry(idx, nextKey); // Remove pre-existing stale copy not replaced by a moved source file.
          }
        }
        for (const { nextKey, entry } of moves) {
          idx[nextKey] = entry;
        }
        await markDirty(false);
      }),
  };
  return store;
}
