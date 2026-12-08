/**
 * Folder scan: compare each Markdown file with its reviewed copy so files never opened
 * in the spec browser still show what changed. Plain Node only (unit-testable).
 */
import type { ReviewedCopyStore } from './reviewedCopies';

export interface ScanFile {
  /** Store key = workspace-relative path with '/' separators (same key the webview uses). */
  key: string;
  /** File size in bytes (from stat). */
  size: number;
  /** File mtime in milliseconds (from stat); enables skipping unchanged reads on repeat scans. */
  mtimeMs?: number;
  read(): Promise<string>;
}

export interface ReviewedScanResult {
  changed: string[];
  deleted: string[];
  untracked: number;
}

export interface FullReviewedScanState {
  changed: Set<string>;
  deleted: Set<string>;
  untrackedKeys: Set<string>;
}

const YIELD_EVERY = 25;
const FLUSH_EVERY = 200;
const lf = (t: string) => t.replace(/\r\n/g, '\n');

export async function runReviewedScan(
  store: ReviewedCopyStore,
  files: ScanFile[],
  opts: { reportDeleted?: boolean } = {},
): Promise<FullReviewedScanState> {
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
    if (
      stamps &&
      typeof file.mtimeMs === 'number' &&
      Number.isFinite(file.mtimeMs)
    ) {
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
      } else if (
        store.setDiskStamps &&
        typeof file.mtimeMs === 'number' &&
        Number.isFinite(file.mtimeMs)
      ) {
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
  const deleted = new Set<string>();
  if (opts.reportDeleted !== false) {
    const present = new Set(files.map((f) => f.key));
    for (const k of await store.keys()) {
      if (!present.has(k)) deleted.add(k);
    }
  }
  return { changed, deleted, untrackedKeys };
}

export async function scanReviewedCopies(
  store: ReviewedCopyStore,
  files: ScanFile[],
  opts: { reportDeleted?: boolean } = {},
): Promise<ReviewedScanResult> {
  const res = await runReviewedScan(store, files, opts);
  return {
    changed: Array.from(res.changed).sort(),
    deleted: Array.from(res.deleted).sort(),
    untracked: res.untrackedKeys.size,
  };
}
