import * as fs from 'node:fs';
import * as path from 'node:path';

function isInsideRoot(targetPath: string, rootDir: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Keep temporary citation snip images in app data for 1 day before automatic cleanup. */
export const DEFAULT_SNIP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PRUNE_INTERVAL_MS = 60 * 60 * 1000;
export const MAX_SNIP_BYTES = 10 * 1024 * 1024;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SAFE_SESSION_ID = /^[a-zA-Z0-9_-]+$/;
const SAFE_SNIP_NAME = /^[a-zA-Z0-9][\w.-]*\.png$/;

export interface ReviewSnipStoreOptions {
  maxAgeMs?: number;
  pruneIntervalMs?: number;
  now?: () => number;
}

export interface ReviewSnipStore {
  readonly rootDir: string;
  save(sessionId: string, fileName: string, bytes: Buffer): Promise<string>;
  removeSession(sessionId: string): Promise<void>;
  resolveSnipPath(candidatePath: string): string | null;
  pruneExpired(): Promise<number>;
}

async function newestEntryMtimeMs(dirPath: string): Promise<number> {
  const dirStat = await fs.promises.lstat(dirPath);
  if (dirStat.isSymbolicLink()) return 0;
  let newest = dirStat.mtimeMs;
  const children = await fs.promises.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const child of children) {
    if (child.isSymbolicLink()) continue;
    const childPath = path.join(dirPath, child.name);
    const mtime = child.isDirectory()
      ? await newestEntryMtimeMs(childPath).catch(() => 0)
      : await fs.promises.lstat(childPath).then((s) => (s.isSymbolicLink() ? 0 : s.mtimeMs), () => 0);
    if (mtime > newest) newest = mtime;
  }
  return newest;
}

/** Manages temporary citation snip PNGs in user app data with automatic age-based pruning. */
export function createReviewSnipStore(rootDir: string, opts: ReviewSnipStoreOptions = {}): ReviewSnipStore {
  const resolvedRoot = path.resolve(rootDir);
  const maxAgeMs = opts.maxAgeMs ?? DEFAULT_SNIP_MAX_AGE_MS;
  const pruneIntervalMs = opts.pruneIntervalMs ?? DEFAULT_PRUNE_INTERVAL_MS;
  const now = opts.now ?? Date.now;
  let lastPruneAt = 0;
  let pruneInFlight: Promise<number> | null = null;

  const pruneExpired = (): Promise<number> => {
    if (pruneInFlight) return pruneInFlight;
    pruneInFlight = (async () => {
      const cutoff = now() - maxAgeMs;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(resolvedRoot, { withFileTypes: true });
      } catch {
        return 0;
      }
      let removed = 0;
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const entryPath = path.join(resolvedRoot, entry.name);
        try {
          if (entry.isDirectory()) {
            const newest = await newestEntryMtimeMs(entryPath);
            if (newest < cutoff) {
              await fs.promises.rm(entryPath, { recursive: true, force: true });
              removed++;
            }
          } else {
            const st = await fs.promises.lstat(entryPath);
            if (!st.isSymbolicLink() && st.mtimeMs < cutoff) {
              await fs.promises.rm(entryPath, { force: true });
              removed++;
            }
          }
        } catch {
          // Ignore entries removed concurrently.
        }
      }
      lastPruneAt = now();
      return removed;
    })().finally(() => {
      pruneInFlight = null;
    });
    return pruneInFlight;
  };

  return {
    rootDir: resolvedRoot,

    async save(sessionId: string, fileName: string, bytes: Buffer): Promise<string> {
      if (!SAFE_SESSION_ID.test(sessionId)) {
        throw new Error('Invalid snip session');
      }
      if (!SAFE_SNIP_NAME.test(fileName)) {
        throw new Error('Invalid snip name');
      }
      if (bytes.byteLength > MAX_SNIP_BYTES) {
        throw new Error('Snip image exceeds the 10 MB size limit');
      }
      if (bytes.byteLength < PNG_MAGIC.length || !bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
        throw new Error('Invalid PNG image data');
      }
      if (now() - lastPruneAt >= pruneIntervalMs) {
        void pruneExpired().catch(() => undefined);
      }
      const sessionDir = path.resolve(resolvedRoot, sessionId);
      if (!isInsideRoot(sessionDir, resolvedRoot) || sessionDir === resolvedRoot) {
        throw new Error('Invalid snip session path');
      }
      await fs.promises.mkdir(resolvedRoot, { recursive: true, mode: 0o700 });
      await fs.promises.mkdir(sessionDir, { recursive: true, mode: 0o700 });
      const filePath = path.resolve(sessionDir, fileName);
      if (!isInsideRoot(filePath, sessionDir)) {
        throw new Error('Invalid snip file path');
      }
      await fs.promises.writeFile(filePath, bytes, { mode: 0o600 });
      return filePath;
    },

    async removeSession(sessionId: string): Promise<void> {
      if (!SAFE_SESSION_ID.test(sessionId)) return;
      const sessionDir = path.resolve(resolvedRoot, sessionId);
      if (!isInsideRoot(sessionDir, resolvedRoot) || sessionDir === resolvedRoot) return;
      await fs.promises.rm(sessionDir, { recursive: true, force: true }).catch(() => undefined);
    },

    resolveSnipPath(candidatePath: string): string | null {
      if (!candidatePath) return null;
      const resolved = path.resolve(candidatePath);
      if (resolved === resolvedRoot || !isInsideRoot(resolved, resolvedRoot)) return null;
      if (!/\.png$/i.test(resolved)) return null;
      try {
        if (fs.lstatSync(resolved).isSymbolicLink()) return null;
      } catch {
        return null;
      }
      return resolved;
    },

    pruneExpired,
  };
}
