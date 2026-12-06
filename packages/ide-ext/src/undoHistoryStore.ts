import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface UndoHistorySnapshot {
  entries: string[];
  index: number;
}

export interface UndoHistoryStore {
  load(key: string): Promise<UndoHistorySnapshot | null>;
  save(key: string, snapshot: UndoHistorySnapshot): Promise<void>;
  delete(key: string): Promise<void>;
  clearAll(): Promise<void>;
  flush(): Promise<void>;
}

export interface UndoHistoryStoreOptions {
  maxEntries?: number;
  maxBytes?: number;
  maxFiles?: number;
  maxAgeMs?: number;
  now?: () => number;
  debounceMs?: number;
}

const DEFAULT_MAX_ENTRIES = 50;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_FILES = 100;
export const DEFAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_AGE_MS = DEFAULT_MAX_AGE_MS;
const DEFAULT_DEBOUNCE_MS = 300;

function keyToFileName(key: string): string {
  return `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`;
}

function cloneSnapshot(snapshot: UndoHistorySnapshot): UndoHistorySnapshot {
  return {
    entries: [...snapshot.entries],
    index: snapshot.index,
  };
}

function trimSnapshot(
  snapshot: UndoHistorySnapshot,
  maxEntries: number,
  maxBytes: number
): UndoHistorySnapshot {
  if (!Array.isArray(snapshot.entries) || snapshot.entries.length === 0 || maxEntries <= 0) {
    return { entries: [], index: -1 };
  }

  let entries = [...snapshot.entries];
  let index = Math.max(0, Math.min(entries.length - 1, Math.trunc(snapshot.index)));

  if (entries.length > maxEntries) {
    const start = Math.max(
      0,
      Math.min(entries.length - maxEntries, index - Math.floor((maxEntries - 1) / 2))
    );
    entries = entries.slice(start, start + maxEntries);
    index -= start;
  }

  let totalChars = 0;
  for (const entry of entries) totalChars += entry.length;

  while (entries.length > 1 && totalChars > maxBytes) {
    if (index > 0) {
      const removed = entries.shift()!;
      totalChars -= removed.length;
      index--;
    } else {
      const removed = entries.pop()!;
      totalChars -= removed.length;
    }
  }

  return { entries, index };
}

export function createUndoHistoryStore(
  dir: string,
  opts?: UndoHistoryStoreOptions
): UndoHistoryStore {
  const maxEntries = opts?.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxFiles = opts?.maxFiles ?? DEFAULT_MAX_FILES;
  const maxAgeMs = opts?.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const now = opts?.now ?? (() => Date.now());
  const debounceMs = opts?.debounceMs ?? DEFAULT_DEBOUNCE_MS;

  const pending = new Map<string, UndoHistorySnapshot>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const generations = new Map<string, number>();
  const inFlightByKey = new Map<string, Promise<void>>();
  let tmpSeq = 0;

  function clearTimer(key: string): void {
    const timer = timers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(key);
    }
  }

  async function evictIfNeeded(keepFileName: string): Promise<void> {
    if (maxFiles <= 0 && maxAgeMs <= 0) return;
    let names: string[];
    try {
      names = await fs.promises.readdir(dir);
    } catch {
      return;
    }
    const jsonNames = names.filter((n) => n.endsWith('.json'));
    if (jsonNames.length === 0) return;

    const stats = await Promise.all(
      jsonNames.map(async (name) => {
        const fullPath = path.join(dir, name);
        try {
          const st = await fs.promises.stat(fullPath);
          return { name, fullPath, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
    );

    const ts = now();
    const existing: { name: string; fullPath: string; mtimeMs: number }[] = [];
    for (const item of stats) {
      if (!item) continue;
      if (maxAgeMs > 0 && item.name !== keepFileName && ts - item.mtimeMs > maxAgeMs) {
        await fs.promises.rm(item.fullPath, { force: true }).catch(() => {});
        continue;
      }
      existing.push(item);
    }

    if (maxFiles <= 0 || existing.length <= maxFiles) return;

    existing.sort((a, b) => {
      if (a.name === keepFileName && b.name !== keepFileName) return 1;
      if (b.name === keepFileName && a.name !== keepFileName) return -1;
      if (a.mtimeMs !== b.mtimeMs) return a.mtimeMs - b.mtimeMs;
      return a.name.localeCompare(b.name);
    });

    const excess = existing.length - maxFiles;
    for (let i = 0; i < excess; i++) {
      await fs.promises.rm(existing[i].fullPath, { force: true }).catch(() => {});
    }
  }

  function scheduleWrite(key: string): Promise<void> {
    const prev = inFlightByKey.get(key) ?? Promise.resolve();
    const run = prev
      .catch(() => {})
      .then(async () => {
        const snap = pending.get(key);
        if (!snap) return;
        const gen = generations.get(key) ?? 0;

        const fileName = keyToFileName(key);
        const targetPath = path.join(dir, fileName);
        const tmpPath = path.join(dir, `${fileName}.${process.pid}.${Date.now()}.${++tmpSeq}.tmp`);

        let existedBefore = false;
        try {
          await fs.promises.access(targetPath);
          existedBefore = true;
        } catch {
          existedBefore = false;
        }

        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.writeFile(tmpPath, JSON.stringify(snap), 'utf8');

        if ((generations.get(key) ?? 0) !== gen) {
          await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
          return;
        }

        await fs.promises.rename(tmpPath, targetPath);

        if ((generations.get(key) ?? 0) === gen) {
          pending.delete(key);
        }

        if (!existedBefore) {
          await evictIfNeeded(fileName);
        }
      });

    const tracked = run.finally(() => {
      if (inFlightByKey.get(key) === tracked) {
        inFlightByKey.delete(key);
      }
    });
    inFlightByKey.set(key, tracked);
    return tracked;
  }

  return {
    async load(key: string): Promise<UndoHistorySnapshot | null> {
      const pendingSnap = pending.get(key);
      if (pendingSnap) {
        return cloneSnapshot(pendingSnap);
      }

      const targetPath = path.join(dir, keyToFileName(key));
      if (maxAgeMs > 0) {
        try {
          const st = await fs.promises.stat(targetPath);
          if (now() - st.mtimeMs > maxAgeMs) {
            await fs.promises.rm(targetPath, { force: true }).catch(() => {});
            return null;
          }
        } catch {
          return null;
        }
      }

      let raw: string;
      try {
        raw = await fs.promises.readFile(targetPath, 'utf8');
      } catch {
        return null;
      }

      try {
        const parsed = JSON.parse(raw) as Partial<UndoHistorySnapshot>;
        if (
          !parsed ||
          !Array.isArray(parsed.entries) ||
          !parsed.entries.every((e) => typeof e === 'string') ||
          typeof parsed.index !== 'number' ||
          !Number.isFinite(parsed.index)
        ) {
          return null;
        }
        return {
          entries: parsed.entries,
          index: parsed.index,
        };
      } catch {
        return null;
      }
    },

    async save(key: string, snapshot: UndoHistorySnapshot): Promise<void> {
      const trimmed = trimSnapshot(snapshot, maxEntries, maxBytes);
      generations.set(key, (generations.get(key) ?? 0) + 1);
      pending.set(key, trimmed);
      clearTimer(key);

      if (debounceMs <= 0) {
        await scheduleWrite(key);
        return;
      }

      const timer = setTimeout(() => {
        timers.delete(key);
        void scheduleWrite(key).catch(() => {});
      }, debounceMs);
      timer.unref?.();
      timers.set(key, timer);
    },

    async delete(key: string): Promise<void> {
      generations.set(key, (generations.get(key) ?? 0) + 1);
      clearTimer(key);
      pending.delete(key);

      const active = inFlightByKey.get(key);
      if (active) {
        await active.catch(() => {});
      }

      const targetPath = path.join(dir, keyToFileName(key));
      await fs.promises.rm(targetPath, { force: true });
    },

    async clearAll(): Promise<void> {
      for (const key of [...timers.keys()]) clearTimer(key);
      for (const key of [...pending.keys()]) {
        generations.set(key, (generations.get(key) ?? 0) + 1);
      }
      pending.clear();
      await Promise.all([...inFlightByKey.values()].map((p) => p.catch(() => {})));

      let names: string[];
      try {
        names = await fs.promises.readdir(dir);
      } catch {
        return;
      }
      await Promise.all(
        names
          .filter((n) => n.endsWith('.json') || n.endsWith('.tmp'))
          .map((n) => fs.promises.rm(path.join(dir, n), { force: true }).catch(() => {}))
      );
    },

    async flush(): Promise<void> {
      const keys = [...pending.keys()];
      for (const key of keys) {
        clearTimer(key);
        void scheduleWrite(key);
      }
      await Promise.all([...inFlightByKey.values()]);
    },
  };
}
