/**
 * Pure Node I/O helpers for fast, cancellable link scanning and async link writes
 * (no `vscode` import so unit tests run directly in Node).
 */
import * as fs from 'fs';
import * as path from 'path';

function normKey(p: string, caseInsensitive: boolean): string {
  const s = p.replace(/\\/g, '/');
  return caseInsensitive ? s.toLowerCase() : s;
}

/**
 * Filters workspace and extra file lists to linking files only (.md / .html),
 * deduplicating by normalized path.
 */
export function collectLinkingFiles(
  workspaceFiles: readonly string[],
  extraFiles: readonly string[],
  isLinking: (filePath: string) => boolean,
  caseInsensitive = false
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (file: string) => {
    if (!isLinking(file)) return;
    const key = normKey(file, caseInsensitive);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(file);
  };
  for (const f of workspaceFiles) add(f);
  for (const f of extraFiles) add(f);
  return out;
}

/**
 * Recursively collects linking files under the given files or directories.
 * Ensures files inside moved folders are scanned even if the folder was lazy or
 * excluded from the cached workspace tree.
 */
export async function listLinkingFilesUnder(
  roots: readonly string[],
  isLinking: (filePath: string) => boolean,
  isCancelled?: () => boolean
): Promise<string[]> {
  const out: string[] = [];
  const walk = async (target: string): Promise<void> => {
    if (isCancelled?.()) return;
    let st: fs.Stats;
    try {
      st = await fs.promises.stat(target);
    } catch {
      return;
    }
    if (st.isFile()) {
      if (isLinking(target)) out.push(target);
      return;
    }
    if (!st.isDirectory()) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(target, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (isCancelled?.()) return;
      const full = path.join(target, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && isLinking(full)) {
        out.push(full);
      }
    }
  };
  for (const root of roots) {
    if (isCancelled?.()) break;
    await walk(root);
  }
  return out;
}

/**
 * Reads a file as UTF-8 only after checking its extension and file size via `stat`,
 * avoiding loading huge or binary files into memory.
 */
export async function readTextIfSmall(
  file: string,
  maxBytes: number,
  isBinaryExt: (filePath: string) => boolean,
  isBinaryBuf: (buf: Uint8Array) => boolean
): Promise<string | null> {
  if (isBinaryExt(file)) return null;
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    const buf = await fs.promises.readFile(file);
    if (buf.length > maxBytes || isBinaryBuf(buf)) return null;
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

export interface StreamLinkingFilesOptions {
  readFile: (file: string) => Promise<string | null>;
  onFile: (file: string, text: string) => void;
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
  concurrency?: number;
}

export interface StreamLinkingFilesResult {
  cancelled: boolean;
  scanned: number;
}

/**
 * Streams candidate files with bounded concurrency, progress reporting, and
 * immediate cancellation checks.
 */
export async function streamLinkingFiles(
  files: readonly string[],
  opts: StreamLinkingFilesOptions
): Promise<StreamLinkingFilesResult> {
  const total = files.length;
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 32, total || 1));
  let next = 0;
  let done = 0;
  let cancelled = Boolean(opts.isCancelled?.());

  if (cancelled || total === 0) {
    return { cancelled, scanned: 0 };
  }

  const worker = async () => {
    while (true) {
      if (opts.isCancelled?.()) {
        cancelled = true;
        return;
      }
      const idx = next++;
      if (idx >= total) return;
      const file = files[idx];
      const text = await opts.readFile(file);
      if (opts.isCancelled?.()) {
        cancelled = true;
        return;
      }
      if (text !== null) {
        opts.onFile(file, text);
      }
      done++;
      opts.onProgress?.(done, total);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
  if (opts.isCancelled?.()) cancelled = true;
  return { cancelled, scanned: done };
}

export interface WriteFileEntry {
  path: string;
  text: string;
}

export interface WriteFilesAsyncOptions {
  onProgress?: (done: number, total: number) => void;
  concurrency?: number;
}

/** Writes updated files asynchronously with bounded concurrency and progress reporting. */
export async function writeFilesAsync(
  entries: readonly WriteFileEntry[],
  opts: WriteFilesAsyncOptions = {}
): Promise<void> {
  const total = entries.length;
  if (total === 0) return;
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 16, total));
  let next = 0;
  let done = 0;

  const worker = async () => {
    while (true) {
      const idx = next++;
      if (idx >= total) return;
      const entry = entries[idx];
      await fs.promises.writeFile(entry.path, entry.text, 'utf8');
      done++;
      opts.onProgress?.(done, total);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
}
