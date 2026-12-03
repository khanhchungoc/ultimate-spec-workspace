/**
 * Remembers the last opened folder between visits. The browser keeps the
 * folder link in its own database (IndexedDB); it asks the user again for
 * permission before the site may use it.
 */
const DB = 'ultimate-spec-browser';
const STORE = 'folders';
const KEY = 'last';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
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
