/**
 * Remembers the last opened folder between visits. The browser keeps the
 * folder link in its own database (IndexedDB); it asks the user again for
 * permission before the site may use it.
 */
const DB = 'ultimate-spec-browser';
const STORE = 'folders';
const KEY = 'last';
/** Each file's "last reviewed" copy: `{ text, used }`, indexed by `used` to drop the oldest. */
const REVIEWED = 'reviewed';
export const MAX_REVIEWED = 5000;
export const MAX_REVIEWED_CHARS = 2 * 1024 * 1024;
/** Reviewed copies older than 30 days are automatically expired and pruned (GDPR data minimization). */
export const MAX_REVIEWED_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function isReviewedCopyExpired(used: number, now = Date.now()): boolean {
  return !Number.isFinite(used) || now - used > MAX_REVIEWED_AGE_MS;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(REVIEWED)) db.createObjectStore(REVIEWED).createIndex('used', 'used');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = act(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function loadFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return (await run('readonly', (s) => s.get(KEY))) ?? null;
  } catch {
    return null; // Private window or blocked storage: nothing remembered.
  }
}

export async function saveFolder(folder: FileSystemDirectoryHandle): Promise<void> {
  try {
    await run('readwrite', (s) => s.put(folder, KEY));
  } catch {
    // Not remembered; the user picks the folder again next time.
  }
}

export async function forgetFolder(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY));
  } catch {
    // Nothing to forget.
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function pruneExpiredInStore(store: IDBObjectStore, now: number): Promise<void> {
  if (typeof IDBKeyRange === 'undefined') return;
  const cutoff = now - MAX_REVIEWED_AGE_MS;
  const expiredKeys = (await request(
    store.index('used').getAllKeys(IDBKeyRange.upperBound(cutoff, true))
  )) as IDBValidKey[];
  for (const old of expiredKeys) await request(store.delete(old));
}

export async function clearAllReviewedCopies(): Promise<void> {
  try {
    const db = await open();
    try {
      await request(db.transaction(REVIEWED, 'readwrite').objectStore(REVIEWED).clear());
    } finally {
      db.close();
    }
  } catch {
    // Nothing to clear.
  }
}

/** "Last reviewed" copies in browser storage. Failures read as "no copy" and are otherwise ignored. */
export const reviewedCopies = {
  async get(key: string, now = Date.now()): Promise<string | null> {
    try {
      const db = await open();
      try {
        const store = db.transaction(REVIEWED, 'readwrite').objectStore(REVIEWED);
        const row = (await request(store.get(key))) as { text: string; used: number } | undefined;
        if (!row) return null;
        if (isReviewedCopyExpired(row.used, now)) {
          await request(store.delete(key));
          return null;
        }
        await request(store.put({ text: row.text, used: now }, key));
        return row.text;
      } finally {
        db.close();
      }
    } catch {
      return null;
    }
  },

  async set(key: string, text: string, now = Date.now()): Promise<void> {
    try {
      const db = await open();
      try {
        const store = db.transaction(REVIEWED, 'readwrite').objectStore(REVIEWED);
        await pruneExpiredInStore(store, now);
        if (text.length > MAX_REVIEWED_CHARS) {
          await request(store.delete(key));
          return;
        }
        await request(store.put({ text, used: now }, key));
        const extra = (await request(store.count())) - MAX_REVIEWED;
        if (extra > 0) {
          // Oldest first: walk the `used` index by key only and drop the surplus.
          const keys = (await request(store.index('used').getAllKeys(null, extra))) as IDBValidKey[];
          for (const old of keys) await request(store.delete(old));
        }
      } finally {
        db.close();
      }
    } catch {
      // Not remembered: the file gets a fresh baseline next time.
    }
  },

  async delete(key: string): Promise<void> {
    try {
      const db = await open();
      try {
        await request(db.transaction(REVIEWED, 'readwrite').objectStore(REVIEWED).delete(key));
      } finally {
        db.close();
      }
    } catch {
      // Nothing to forget.
    }
  },

  clear: clearAllReviewedCopies,

  /** Stored keys that start with `prefix` (keys only: no text is read). */
  async keys(prefix: string, now = Date.now()): Promise<string[]> {
    try {
      const db = await open();
      try {
        const store = db.transaction(REVIEWED, 'readwrite').objectStore(REVIEWED);
        await pruneExpiredInStore(store, now);
        const all = (await request(store.getAllKeys())) as IDBValidKey[];
        return all.filter((k): k is string => typeof k === 'string' && k.startsWith(prefix));
      } finally {
        db.close();
      }
    } catch {
      return [];
    }
  },

  /** How many copies are stored. Unreadable storage reads as full, so no baselines are attempted. */
  async size(now = Date.now()): Promise<number> {
    try {
      const db = await open();
      try {
        const store = db.transaction(REVIEWED, 'readwrite').objectStore(REVIEWED);
        await pruneExpiredInStore(store, now);
        return await request(store.count());
      } finally {
        db.close();
      }
    } catch {
      return MAX_REVIEWED;
    }
  },
};
