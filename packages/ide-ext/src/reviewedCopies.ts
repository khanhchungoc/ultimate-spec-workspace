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
}

export interface ReviewedCopyOptions {
  maxEntries?: number;
  maxBytes?: number;
  now?: () => number;
}

export const DEFAULT_MAX_ENTRIES = 5000;
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export interface ReviewedCopyStore {
  get(key: string): Promise<string | null>;
  set(key: string, text: string): Promise<void>;
  /** A file or folder was moved / renamed: its copies follow (keys are `/`-separated paths). */
  move(fromKey: string, toKey: string): Promise<void>;
  /** Store many copies, saving the index once (same size rules as `set`). */
  setMany(entries: Array<{ key: string; text: string }>): Promise<void>;
  /** Forget one copy (no-op when absent). */
  delete(key: string): Promise<void>;
  /** All keys that have a copy. */
  keys(): Promise<string[]>;
  /** Number of stored copies. */
  size(): Promise<number>;
  readonly maxEntries: number;
  readonly maxBytes: number;
}

export function createReviewedCopyStore(dir: string, opts: ReviewedCopyOptions = {}): ReviewedCopyStore {
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const now = opts.now ?? (() => Date.now());
  const indexPath = path.join(dir, 'index.json');
  let index: Record<string, IndexEntry> | null = null;
  // Every change runs after the previous one, so the index file is never written twice at once.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  async function loadIndex(): Promise<Record<string, IndexEntry>> {
    if (index) return index;
    try {
      const parsed = JSON.parse(await fsp.readFile(indexPath, 'utf8'));
      index = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      index = {}; // Missing or damaged: start empty (files simply get a fresh baseline).
    }
    return index!;
  }

  async function saveIndex(idx: Record<string, IndexEntry>): Promise<void> {
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${indexPath}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(idx));
    await fsp.rename(tmp, indexPath);
  }

  // Random names: a moved entry keeps its file, so names must never depend on the path.
  const newFileName = () => `${randomUUID()}.txt`;

  async function removeEntry(idx: Record<string, IndexEntry>, key: string): Promise<void> {
    const entry = idx[key];
    if (!entry) return;
    delete idx[key];
    await fsp.rm(path.join(dir, entry.file), { force: true });
  }

  const store: ReviewedCopyStore = {
    maxEntries,
    maxBytes,

    delete: (key) =>
      serial(async () => {
        const idx = await loadIndex();
        if (!idx[key]) return;
        await removeEntry(idx, key);
        await saveIndex(idx);
      }),

    keys: () => serial(async () => Object.keys(await loadIndex())),

    size: () => serial(async () => Object.keys(await loadIndex()).length),

    get: (key) =>
      serial(async () => {
        const idx = await loadIndex();
        const entry = idx[key];
        if (!entry) return null;
        try {
          const text = await fsp.readFile(path.join(dir, entry.file), 'utf8');
          entry.used = now();
          return text;
        } catch {
          delete idx[key];
          return null;
        }
      }),

    set: (key, text) => store.setMany([{ key, text }]),

    setMany: (entries) =>
      serial(async () => {
        if (!entries.length) return;
        const idx = await loadIndex();
        await fsp.mkdir(dir, { recursive: true });
        for (const { key, text } of entries) {
          if (Buffer.byteLength(text, 'utf8') > maxBytes) {
            await removeEntry(idx, key);
            continue;
          }
          const file = idx[key]?.file ?? newFileName();
          await fsp.writeFile(path.join(dir, file), text, 'utf8');
          idx[key] = { file, used: now() };
        }
        const keys = Object.keys(idx);
        if (keys.length > maxEntries) {
          keys.sort((a, b) => idx[a].used - idx[b].used);
          for (const old of keys.slice(0, keys.length - maxEntries)) await removeEntry(idx, old);
        }
        await saveIndex(idx);
      }),

    move: (fromKey, toKey) =>
      serial(async () => {
        if (!fromKey || !toKey || fromKey === toKey) return;
        const idx = await loadIndex();
        let changed = false;
        for (const key of Object.keys(idx)) {
          let next: string | null = null;
          if (key === fromKey) next = toKey;
          else if (key.startsWith(`${fromKey}/`)) next = toKey + key.slice(fromKey.length);
          if (next === null) continue;
          await removeEntry(idx, next); // the destination's old copy is stale
          idx[next] = idx[key];
          delete idx[key];
          changed = true;
        }
        if (changed) await saveIndex(idx);
      }),
  };
  return store;
}
