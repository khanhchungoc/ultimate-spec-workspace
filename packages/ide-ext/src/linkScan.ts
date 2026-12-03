/**
 * Fast first pass for link updates: finds the few files that can possibly be
 * affected by a move, so the slower link rewrite only runs on those.
 * Pure (no VS Code API, no disk access) so it is unit tested on its own.
 */
import type { Move, Mover } from './linkRewrite';

/** Never read: binary formats (checked by extension before any disk read). */
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.avif', '.tif', '.tiff', '.psd',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
  '.zip', '.gz', '.tgz', '.tar', '.7z', '.rar', '.bz2', '.xz', '.jar', '.vsix',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class', '.o', '.a', '.wasm',
  '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.wav', '.ogg', '.webm', '.flac',
  '.sqlite', '.db', '.lock',
]);

/** Largest file that is searched. */
export const MAX_SCAN_BYTES = 2 * 1024 * 1024;
const NUL_CHECK_BYTES = 8 * 1024;

export function isBinaryExtension(file: string): boolean {
  const dot = file.lastIndexOf('.');
  return dot !== -1 && BINARY_EXTENSIONS.has(file.slice(dot).toLowerCase());
}

/** True when a NUL byte appears in the first 8 KB (a binary file). */
export function looksBinary(head: Uint8Array): boolean {
  return head.subarray(0, NUL_CHECK_BYTES).includes(0);
}

/** Forms of each moved item's name to search for: plain and URI-encoded ("a%20b.md"). */
export function searchNeedles(moves: Move[], caseInsensitive: boolean): string[] {
  const out = new Set<string>();
  for (const m of moves) {
    const name = m.from.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? '';
    if (!name) continue;
    for (const form of [name, encodeURI(name)]) out.add(caseInsensitive ? form.toLowerCase() : form);
  }
  return [...out];
}

export interface ScanFile {
  /** Absolute path, forward slashes. */
  file: string;
  text: string;
}

export interface ScanOptions {
  caseInsensitive: boolean;
  /** Maps an old path to its new one (see makeMover). */
  mover: Mover;
  /** True for files whose links are rewritten (.md / .html). */
  isLinking(file: string): boolean;
  /** New text for a linking file, or null when nothing changes. */
  rewrite(file: ScanFile): string | null;
}

export interface ScanResult {
  /** Linking files whose text changes. */
  affected: { file: string; text: string }[];
  /** Other text files that name a moved item (left alone). */
  mentioned: string[];
}

/**
 * Candidates are files that contain a moved item's name, or are themselves
 * moved (their own relative links may need fixing). Only candidates go
 * through `rewrite`; everything else is skipped without further work.
 */
export function scanForLinks(files: Iterable<ScanFile>, moves: Move[], opts: ScanOptions): ScanResult {
  const needles = searchNeedles(moves, opts.caseInsensitive);
  const affected: ScanResult['affected'] = [];
  const mentioned: string[] = [];
  for (const f of files) {
    const moved = opts.mover(f.file) !== null;
    const haystack = opts.caseInsensitive ? f.text.toLowerCase() : f.text;
    const mentions = needles.some((n) => haystack.includes(n));
    if (!moved && !mentions) continue;
    if (opts.isLinking(f.file)) {
      const next = opts.rewrite(f);
      if (next !== null) affected.push({ file: f.file, text: next });
    } else if (mentions && !moved) {
      mentioned.push(f.file);
    }
  }
  return { affected, mentioned };
}
