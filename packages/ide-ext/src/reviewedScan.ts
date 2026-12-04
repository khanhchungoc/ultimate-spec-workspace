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
  read(): Promise<string>;
}

export interface ReviewedScanResult {
  changed: string[];
  deleted: string[];
  untracked: number;
}

const YIELD_EVERY = 25;
const FLUSH_EVERY = 200;
const lf = (t: string) => t.replace(/\r\n/g, '\n');

export async function scanReviewedCopies(
  store: ReviewedCopyStore,
  files: ScanFile[],
  opts: { reportDeleted?: boolean } = {},
): Promise<ReviewedScanResult> {
  const changed: string[] = [];
  let untracked = 0;
  let count = await store.size();
  let n = 0;
  let pending: Array<{ key: string; text: string }> = [];
  const flush = async () => {
    if (!pending.length) return;
    const batch = pending;
    pending = [];
    await store.setMany(batch);
  };
  for (const file of files) {
    if (n++ > 0 && n % YIELD_EVERY === 1) await new Promise<void>((r) => setImmediate(r));
    if (file.size > store.maxBytes) {
      untracked++;
      continue;
    }
    let text: string;
    try {
      text = await file.read();
    } catch {
      continue;
    }
    const copy = await store.get(file.key);
    if (copy !== null) {
      if (lf(copy) !== lf(text)) changed.push(file.key);
    } else if (count < store.maxEntries) {
      pending.push({ key: file.key, text });
      count++;
      if (pending.length >= FLUSH_EVERY) await flush();
    } else {
      untracked++;
    }
  }
  await flush();
  let deleted: string[] = [];
  if (opts.reportDeleted !== false) {
    const present = new Set(files.map((f) => f.key));
    deleted = (await store.keys()).filter((k) => !present.has(k)).sort();
  }
  return { changed: changed.sort(), deleted, untracked };
}
