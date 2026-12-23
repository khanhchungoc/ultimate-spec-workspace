import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface UndoHistorySnapshot {
  entries: string[];
  index: number;
}

export interface UndoHistoryWindow {
  entries: string[];
  startIndex: number;
  index: number;
  total: number;
}

export interface UndoHistoryStore {
  load(key: string): Promise<UndoHistorySnapshot | null>;
  save(key: string, snapshot: UndoHistorySnapshot): Promise<void>;
  loadWindow(
    key: string,
    opts?: { targetIndex?: number; expectedCurrentText?: string; windowSize?: number }
  ): Promise<UndoHistoryWindow | null>;
  saveWindow(key: string, window: UndoHistoryWindow): Promise<{ total: number; index: number }>;
  delete(key: string): Promise<void>;
  /** History follows a renamed or moved file. */
  move(from: string, to: string): Promise<void>;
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
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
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

  const moving = new Map<string, Promise<void>>();

  async function loadSnapshot(key: string): Promise<UndoHistorySnapshot | null> {
    await moving.get(key)?.catch(() => {});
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
  }

  async function saveSnapshot(key: string, snapshot: UndoHistorySnapshot): Promise<UndoHistorySnapshot> {
    const trimmed = trimSnapshot(snapshot, maxEntries, maxBytes);
    generations.set(key, (generations.get(key) ?? 0) + 1);
    pending.set(key, trimmed);
    clearTimer(key);

    if (debounceMs <= 0) {
      await scheduleWrite(key);
      return trimmed;
    }

    const timer = setTimeout(() => {
      timers.delete(key);
      void scheduleWrite(key).catch(() => {});
    }, debounceMs);
    timer.unref?.();
    timers.set(key, timer);
    return trimmed;
  }

  const windowSaveChain = new Map<string, Promise<unknown>>();

  const store: UndoHistoryStore = {
    load(key: string): Promise<UndoHistorySnapshot | null> {
      return loadSnapshot(key);
    },

    async save(key: string, snapshot: UndoHistorySnapshot): Promise<void> {
      await saveSnapshot(key, snapshot);
    },

    async loadWindow(
      key: string,
      opts?: { targetIndex?: number; expectedCurrentText?: string; windowSize?: number }
    ): Promise<UndoHistoryWindow | null> {
      const snap = await loadSnapshot(key);
      if (!snap || snap.entries.length === 0) return null;
      const snapIndex = Math.max(0, Math.min(snap.entries.length - 1, Math.trunc(snap.index)));
      if (opts?.expectedCurrentText !== undefined && snap.entries[snapIndex] !== opts.expectedCurrentText) {
        return null;
      }
      const target =
        typeof opts?.targetIndex === 'number' && Number.isInteger(opts.targetIndex)
          ? Math.max(0, Math.min(snap.entries.length - 1, opts.targetIndex))
          : snapIndex;
      const winSize =
        typeof opts?.windowSize === 'number' && Number.isFinite(opts.windowSize)
          ? Math.max(1, Math.min(maxEntries, Math.floor(opts.windowSize)))
          : 3;
      const end = Math.min(snap.entries.length, Math.max(target + 1, winSize));
      const start = Math.max(0, end - winSize);
      return {
        entries: snap.entries.slice(start, end),
        startIndex: start,
        index: target,
        total: snap.entries.length,
      };
    },

    saveWindow(key: string, window: UndoHistoryWindow): Promise<{ total: number; index: number }> {
      const prev = windowSaveChain.get(key) ?? Promise.resolve();
      const run = prev
        .catch(() => {})
        .then(async () => {
          const startGen = generations.get(key) ?? 0;
          const existing = await loadSnapshot(key);
          if ((generations.get(key) ?? 0) !== startGen) {
            return { total: 0, index: -1 };
          }
          const winEntries = Array.isArray(window.entries) ? window.entries : [];
          if (winEntries.length === 0) {
            return { total: existing?.entries.length ?? 0, index: existing?.index ?? -1 };
          }
          const startIdx = Math.max(0, Math.trunc(window.startIndex));
          const totalHint = Math.max(startIdx + winEntries.length, Math.trunc(window.total));
          let entries: string[];
          let globalIndex = Math.trunc(window.index);
          if (existing && startIdx > 0 && startIdx <= existing.entries.length) {
            const prefix = existing.entries.slice(0, startIdx);
            const suffixStart = startIdx + winEntries.length;
            const suffix =
              totalHint > suffixStart && existing.entries.length > suffixStart
                ? existing.entries.slice(suffixStart, totalHint)
                : [];
            entries = [...prefix, ...winEntries, ...suffix];
          } else {
            const suffixStart = startIdx + winEntries.length;
            const suffix =
              existing && totalHint > suffixStart && existing.entries.length > suffixStart
                ? existing.entries.slice(suffixStart, totalHint)
                : [];
            entries = [...winEntries, ...suffix];
            globalIndex = globalIndex - startIdx;
          }
          const saved = await saveSnapshot(key, { entries, index: globalIndex });
          return { total: saved.entries.length, index: saved.index };
        });
      const tracked = run.finally(() => {
        if (windowSaveChain.get(key) === tracked) {
          windowSaveChain.delete(key);
        }
      });
      windowSaveChain.set(key, tracked);
      return tracked;
    },

    async delete(key: string): Promise<void> {
      generations.set(key, (generations.get(key) ?? 0) + 1);
      clearTimer(key);
      pending.delete(key);

      const pendingChain = windowSaveChain.get(key);
      if (pendingChain) {
        await pendingChain.catch(() => {});
      }

      const active = inFlightByKey.get(key);
      if (active) {
        await active.catch(() => {});
      }

      const targetPath = path.join(dir, keyToFileName(key));
      await fs.promises.rm(targetPath, { force: true });
    },

    move(from: string, to: string): Promise<void> {
      if (from === to) return Promise.resolve();
      const run = (async () => {
        await windowSaveChain.get(from)?.catch(() => {});
        const snap = await loadSnapshot(from);
        if (!snap) return;
        await saveSnapshot(to, snap);
        await store.delete(from);
      })();
      // Registered at once, so a load of the new path waits for the move.
      const tracked = run.finally(() => {
        if (moving.get(to) === tracked) moving.delete(to);
      });
      moving.set(to, tracked);
      return tracked;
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
  return store;
}
