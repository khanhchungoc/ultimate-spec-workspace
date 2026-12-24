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
 * excluded from the cached workspace tree. Symbolic links are left out, also as a root: their
 * files are kept somewhere else, maybe outside the workspace.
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
      st = await fs.promises.lstat(target);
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
 * The text of a UTF-8 file (a BOM is kept), or null when writing that text back would not give the
 * same bytes: another encoding, which a rewrite would corrupt.
 */
export function decodeUtf8Exact(buf: Buffer): string | null {
  const text = buf.toString('utf8');
  return Buffer.from(text, 'utf8').equals(buf) ? text : null;
}

/**
 * Reads a file as UTF-8 only after checking its extension and file size via `stat`,
 * avoiding loading huge or binary files into memory.
 */
export async function readTextIfSmall(
  file: string,
  maxBytes: number,
  isBinaryExt: (filePath: string) => boolean,
  isBinaryBuf: (buf: Uint8Array) => boolean,
  onNotUtf8?: (filePath: string) => void
): Promise<string | null> {
  if (isBinaryExt(file)) return null;
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    const buf = await fs.promises.readFile(file);
    if (buf.length > maxBytes || isBinaryBuf(buf)) return null;
    const text = decodeUtf8Exact(buf);
    if (text === null) onNotUtf8?.(file);
    return text;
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

/** A file whose links must change. `text` is the new content, or null to leave the file alone. */
export interface LinkRewrite {
  text: string | null;
  /** The file content `text` was made from. */
  source?: string;
  fix(text: string): string | null;
}

/**
 * Redoes each rewrite whose file changed since the last look, so an edit made while the user was
 * reading the confirmation is kept. Files that can no longer be read are left alone.
 */
export async function refreshLinkRewrites<T extends LinkRewrite>(
  files: readonly T[],
  read: (file: T) => Promise<string | null>
): Promise<void> {
  for (const f of files) {
    const current = await read(f);
    if (current !== null && current === f.source) continue;
    f.source = current ?? undefined;
    f.text = current === null ? null : f.fix(current);
  }
}

export interface WriteFileEntry {
  path: string;
  text: string;
}

export interface WriteFilesAsyncOptions {
  onProgress?: (done: number, total: number) => void;
  concurrency?: number;
  write?: (filePath: string, text: string) => Promise<void>;
}

/** Writes updated files asynchronously with bounded concurrency and progress reporting. */
export async function writeFilesAsync(
  entries: readonly WriteFileEntry[],
  opts: WriteFilesAsyncOptions = {}
): Promise<void> {
  const total = entries.length;
  if (total === 0) return;
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 16, total));
  const write = opts.write ?? ((file: string, text: string) => fs.promises.writeFile(file, text, 'utf8'));
  let next = 0;
  let done = 0;

  const worker = async () => {
    while (true) {
      const idx = next++;
      if (idx >= total) return;
      const entry = entries[idx];
      await write(entry.path, entry.text);
      done++;
      opts.onProgress?.(done, total);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
}
