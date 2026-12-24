/**
 * Workspace-local uncommitted snapshot store for Version History.
 * Captures spec-file saves (in-app and external) up to a per-file cap (default 20)
 * and clears automatically once the file is committed or reverted.
 * Plain Node only (no `vscode` import) so it can be unit-tested directly.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export type LocalSnapshotSource = 'save' | 'external';

export interface LocalSnapshotInfo {
  id: string;
  savedAt: string;
  source: LocalSnapshotSource;
}

export interface LocalSnapshotEntry extends LocalSnapshotInfo {
  content: string;
}

export interface LocalHistoryStore {
  record(relativePath: string, content: string, source: LocalSnapshotSource): Promise<LocalSnapshotInfo | null>;
  list(relativePath: string): Promise<LocalSnapshotInfo[]>;
  getContent(relativePath: string, id: string): Promise<string | null>;
  clear(relativePath: string): Promise<void>;
  /** The file was deleted: keep its snapshots for the full retention period from now. */
  retain(relativePath: string): Promise<void>;
  /** Snapshots follow a renamed or moved file. */
  move(fromPath: string, toPath: string): Promise<void>;
  /** Removes histories not written to (or retained) within the retention period. */
  pruneExpired(): Promise<void>;
  clearAll(): Promise<void>;
  flush(): Promise<void>;
}

export interface LocalHistoryStoreOptions {
  maxEntries?: number;
  maxBytes?: number;
  maxFileBytes?: number;
  maxCachedFiles?: number;
  maxCachedBytes?: number;
  maxAgeMs?: number;
  now?: () => number;
}

export const DEFAULT_LOCAL_HISTORY_MAX_ENTRIES = 20;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_CACHED_FILES = 50;
const DEFAULT_MAX_CACHED_BYTES = 16 * 1024 * 1024;
/** Same retention as undo history. */
const DEFAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SNAPSHOT_ID_PREFIX = 'local:';

/**
 * Spec and Markdown text extensions eligible for uncommitted local history.
 * Excludes source code files and binary assets.
 */
export const LOCAL_HISTORY_SPEC_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.mmd',
  '.mermaid',
  '.html',
  '.txt',
  '.text',
  '.log',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.jsonl',
  '.ndjson',
  '.jsonc',
  '.toml',
  '.ini',
  '.feature',
  '.sql',
]);

export function isLocalHistorySpecFile(relativePath: string): boolean {
  const ext = path.extname(relativePath).toLowerCase();
  return LOCAL_HISTORY_SPEC_EXTENSIONS.has(ext);
}

export function isLocalSnapshotId(hash: string): boolean {
  return hash.startsWith(SNAPSHOT_ID_PREFIX) && /^local:[0-9]+-[0-9a-f]{6}$/.test(hash);
}

function normalizeKey(relativePath: string): string {
  return relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
}

function keyToFileName(key: string): string {
  return `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`;
}

function toInfo(entry: LocalSnapshotEntry): LocalSnapshotInfo {
  return {
    id: entry.id,
    savedAt: entry.savedAt,
    source: entry.source,
  };
}

function entriesByteLength(entries: LocalSnapshotEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    total += Buffer.byteLength(entry.content, 'utf8');
  }
  return total;
}

function trimEntries(
  entries: LocalSnapshotEntry[],
  maxEntries: number,
  maxBytes: number
): LocalSnapshotEntry[] {
  if (entries.length === 0 || maxEntries <= 0) return [];
  const trimmed = entries.slice(0, maxEntries);
  let totalBytes = 0;
  const kept: LocalSnapshotEntry[] = [];
  for (const entry of trimmed) {
    const entryBytes = Buffer.byteLength(entry.content, 'utf8');
    if (kept.length > 0 && totalBytes + entryBytes > maxBytes) {
      break;
    }
    kept.push(entry);
    totalBytes += entryBytes;
  }
  return kept;
}

export function createLocalHistoryStore(
  dir: string,
  opts?: LocalHistoryStoreOptions
): LocalHistoryStore {
  const maxEntries = opts?.maxEntries ?? DEFAULT_LOCAL_HISTORY_MAX_ENTRIES;
  const maxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxFileBytes = opts?.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxCachedFiles = Math.max(0, Math.floor(opts?.maxCachedFiles ?? DEFAULT_MAX_CACHED_FILES));
  const maxCachedBytes = Math.max(0, Math.floor(opts?.maxCachedBytes ?? DEFAULT_MAX_CACHED_BYTES));
  const now = opts?.now ?? (() => Date.now());
  const maxAgeMs = opts?.maxAgeMs ?? DEFAULT_MAX_AGE_MS;

  const cache = new Map<string, { entries: LocalSnapshotEntry[]; bytes: number }>();
  let cacheBytes = 0;
  const pendingWrites = new Map<string, Promise<void>>();

  const deleteCached = (key: string): void => {
    const existing = cache.get(key);
    if (!existing) return;
    cache.delete(key);
    cacheBytes -= existing.bytes;
  };

  const getCached = (key: string): LocalSnapshotEntry[] | undefined => {
    const existing = cache.get(key);
    if (!existing) return undefined;
    cache.delete(key);
    cache.set(key, existing);
    return existing.entries;
  };

  const setCached = (key: string, entries: LocalSnapshotEntry[]): void => {
    deleteCached(key);
    if (maxCachedFiles === 0 || maxCachedBytes === 0) return;
    const bytes = entriesByteLength(entries);
    if (bytes > maxCachedBytes) return;
    cache.set(key, { entries, bytes });
    cacheBytes += bytes;
    while (cache.size > maxCachedFiles || cacheBytes > maxCachedBytes) {
      const oldest = cache.keys().next();
      if (oldest.done) break;
      deleteCached(oldest.value);
    }
  };

  const filePathFor = (key: string): string => path.join(dir, keyToFileName(key));

  const removeIfExpired = async (file: string): Promise<boolean> => {
    try {
      if (now() - (await fs.promises.stat(file)).mtimeMs <= maxAgeMs) return false;
      await fs.promises.rm(file, { force: true });
      return true;
    } catch {
      return false;
    }
  };

  const readFromDisk = async (key: string): Promise<LocalSnapshotEntry[]> => {
    const cached = getCached(key);
    if (cached) return cached;
    try {
      if (await removeIfExpired(filePathFor(key))) return [];
      const raw = await fs.promises.readFile(filePathFor(key), 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const entries: LocalSnapshotEntry[] = [];
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as LocalSnapshotEntry).id === 'string' &&
          typeof (item as LocalSnapshotEntry).savedAt === 'string' &&
          ((item as LocalSnapshotEntry).source === 'save' ||
            (item as LocalSnapshotEntry).source === 'external') &&
          typeof (item as LocalSnapshotEntry).content === 'string'
        ) {
          entries.push({
            id: (item as LocalSnapshotEntry).id,
            savedAt: (item as LocalSnapshotEntry).savedAt,
            source: (item as LocalSnapshotEntry).source,
            content: (item as LocalSnapshotEntry).content,
          });
        }
      }
      const trimmed = trimEntries(entries, maxEntries, maxBytes);
      setCached(key, trimmed);
      return trimmed;
    } catch {
      return [];
    }
  };

  const writeToDisk = async (key: string, entries: LocalSnapshotEntry[]): Promise<void> => {
    await fs.promises.mkdir(dir, { recursive: true });
    const target = filePathFor(key);
    const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(entries), 'utf8');
    await fs.promises.rename(tmp, target);
  };

  const enqueue = (key: string, task: () => Promise<void>): Promise<void> => {
    const prev = pendingWrites.get(key) ?? Promise.resolve();
    const next = prev.then(task, task).finally(() => {
      if (pendingWrites.get(key) === next) {
        pendingWrites.delete(key);
      }
    });
    pendingWrites.set(key, next);
    return next;
  };

  return {
    async record(
      relativePath: string,
      content: string,
      source: LocalSnapshotSource
    ): Promise<LocalSnapshotInfo | null> {
      const key = normalizeKey(relativePath);
      if (!key || !isLocalHistorySpecFile(key)) return null;
      if (Buffer.byteLength(content, 'utf8') > maxFileBytes) return null;

      let recorded: LocalSnapshotInfo | null = null;
      await enqueue(key, async () => {
        const current = await readFromDisk(key);
        if (current.length > 0 && current[0].content === content) {
          return;
        }
        const ts = now();
        const entry: LocalSnapshotEntry = {
          id: `${SNAPSHOT_ID_PREFIX}${ts}-${crypto.randomBytes(3).toString('hex')}`,
          savedAt: new Date(ts).toISOString(),
          source,
          content,
        };
        const next = trimEntries([entry, ...current], maxEntries, maxBytes);
        setCached(key, next);
        await writeToDisk(key, next);
        recorded = toInfo(entry);
      });
      return recorded;
    },

    async list(relativePath: string): Promise<LocalSnapshotInfo[]> {
      const key = normalizeKey(relativePath);
      if (!key || !isLocalHistorySpecFile(key)) return [];
      const prev = pendingWrites.get(key);
      if (prev) await prev;
      const entries = await readFromDisk(key);
      return entries.map(toInfo);
    },

    async getContent(relativePath: string, id: string): Promise<string | null> {
      const key = normalizeKey(relativePath);
      if (!key || !isLocalSnapshotId(id)) return null;
      const prev = pendingWrites.get(key);
      if (prev) await prev;
      const entries = await readFromDisk(key);
      const match = entries.find((e) => e.id === id);
      return match ? match.content : null;
    },

    async clear(relativePath: string): Promise<void> {
      const key = normalizeKey(relativePath);
      if (!key) return;
      await enqueue(key, async () => {
        deleteCached(key);
        try {
          await fs.promises.unlink(filePathFor(key));
        } catch {
          // Ignore missing file.
        }
      });
    },

    async retain(relativePath: string): Promise<void> {
      const key = normalizeKey(relativePath);
      if (!key) return;
      await enqueue(key, async () => {
        const at = new Date(now());
        await fs.promises.utimes(filePathFor(key), at, at).catch(() => undefined);
      });
    },

    move(fromPath: string, toPath: string): Promise<void> {
      const from = normalizeKey(fromPath);
      const to = normalizeKey(toPath);
      if (!from || !to || from === to) return Promise.resolve();
      const before = pendingWrites.get(from);
      // Queued under the new path, so anything reading it waits for the move.
      return enqueue(to, async () => {
        await before?.catch(() => undefined);
        try {
          await fs.promises.rename(filePathFor(from), filePathFor(to));
        } catch {
          return; // No history for this file.
        }
        deleteCached(from);
        deleteCached(to);
      });
    },

    async pruneExpired(): Promise<void> {
      const names = await fs.promises.readdir(dir).catch(() => []);
      await Promise.all(names.filter((n) => n.endsWith('.json')).map((n) => removeIfExpired(path.join(dir, n))));
    },

    async clearAll(): Promise<void> {
      await Promise.allSettled(Array.from(pendingWrites.values()));
      cache.clear();
      cacheBytes = 0;
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
      } catch {
        // Ignore missing dir.
      }
    },

    async flush(): Promise<void> {
      await Promise.allSettled(Array.from(pendingWrites.values()));
    },
  };
}
