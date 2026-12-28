/**
 * Fast first pass for link updates: finds the few files that can possibly be
 * affected by a move, so the slower link rewrite only runs on those.
 * Pure (no Node or VS Code API, no disk access) so it runs in both browser and Node.
 */
import type { Move, Mover } from './linkRewrite.ts';

/** Never read: binary formats (checked by extension before any disk read). */
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.avif', '.tif', '.tiff', '.psd',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
  '.zip', '.gz', '.tgz', '.tar', '.7z', '.rar', '.bz2', '.xz', '.jar', '.vsix',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class', '.o', '.a', '.wasm',
  '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.wav', '.ogg', '.webm', '.flac',
  '.sqlite', '.db', '.lock', '.msg',
]);

/** Largest file that is searched. */
export const MAX_SCAN_BYTES = 2 * 1024 * 1024;
const NUL_CHECK_BYTES = 8 * 1024;

/** Files whose links are scanned and rewritten (.md / .html). */
export const LINKING_EXTENSIONS = new Set(['.md', '.html']);

export function isLinkingExtension(filePath: string): boolean {
  const clean = filePath.split(/[?#]/)[0];
  const dot = clean.lastIndexOf('.');
  return dot !== -1 && LINKING_EXTENSIONS.has(clean.slice(dot).toLowerCase());
}

export function isBinaryExtension(file: string): boolean {
  const dot = file.lastIndexOf('.');
  return dot !== -1 && BINARY_EXTENSIONS.has(file.slice(dot).toLowerCase());
}

/** True when a NUL byte appears in the first 8 KB (a binary file). */
export function looksBinary(head: Uint8Array): boolean {
  return head.subarray(0, NUL_CHECK_BYTES).includes(0);
}

export interface ScanMove extends Move {
  isDir?: boolean;
}

const SEG_CHAR = /[\p{L}\p{N}_.-]/u;
const WORD_CHAR = /[\p{L}\p{N}_]/u;

function moveName(from: string): string {
  return from.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? '';
}

function formsFor(name: string, caseInsensitive: boolean): string[] {
  const out = new Set<string>();
  for (const form of [name, encodeURI(name)]) out.add(caseInsensitive ? form.toLowerCase() : form);
  return [...out];
}

function isSlashBefore(text: string, idx: number): boolean {
  if (idx <= 0) return false;
  const ch = text[idx - 1];
  if (ch === '/' || ch === '\\') return true;
  return idx >= 3 && text.slice(idx - 3, idx).toLowerCase() === '%2f';
}

function isSlashAfter(text: string, endIdx: number): boolean {
  if (endIdx >= text.length) return false;
  const ch = text[endIdx];
  if (ch === '/' || ch === '\\') return true;
  return text.slice(endIdx, endIdx + 3).toLowerCase() === '%2f';
}

function leftBoundaryOk(text: string, idx: number): boolean {
  return idx === 0 || isSlashBefore(text, idx) || !SEG_CHAR.test(text[idx - 1]);
}

function rightBoundaryOk(text: string, endIdx: number): boolean {
  if (endIdx >= text.length || isSlashAfter(text, endIdx)) return true;
  const ch = text[endIdx];
  if (ch === '.') {
    // Allow sentence-ending period ("See x.md."), reject extensions ("notes.md", "x.md.bak").
    return endIdx + 1 >= text.length || !WORD_CHAR.test(text[endIdx + 1]);
  }
  return !SEG_CHAR.test(ch);
}

function mentionsForm(haystack: string, form: string, isDir: boolean): boolean {
  let pos = 0;
  while (pos <= haystack.length - form.length) {
    const idx = haystack.indexOf(form, pos);
    if (idx === -1) return false;
    const endIdx = idx + form.length;
    if (isDir) {
      // Folder moves: match only path-like references (never bare prose words or identifiers).
      const slashAfter = isSlashAfter(haystack, endIdx) && leftBoundaryOk(haystack, idx);
      const slashBefore = isSlashBefore(haystack, idx) && rightBoundaryOk(haystack, endIdx);
      if (slashAfter || slashBefore) return true;
    } else if (leftBoundaryOk(haystack, idx) && rightBoundaryOk(haystack, endIdx)) {
      return true;
    }
    pos = idx + 1;
  }
  return false;
}

/** Forms of each moved item's name to search for: plain and URI-encoded ("a%20b.md"). */
export function searchNeedles(moves: ScanMove[], caseInsensitive: boolean): string[] {
  const out = new Set<string>();
  for (const m of moves) {
    const name = moveName(m.from);
    if (!name) continue;
    for (const form of formsFor(name, caseInsensitive)) out.add(form);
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

export type LinkScanResult = ScanResult;

export interface LinkScanner {
  scanFile(file: ScanFile): void;
  finish(): LinkScanResult;
}

/**
 * Streaming scanner: feed files one by one via `scanFile` so callers never have to
 * hold the entire workspace's text in memory at once, then call `finish()`.
 */
export function createLinkScanner(moves: ScanMove[], opts: ScanOptions): LinkScanner {
  const prepared = moves.flatMap((m) => {
    const name = moveName(m.from);
    if (!name) return [];
    const isDir = m.isDir !== undefined ? m.isDir : /[\\/]$/.test(m.from);
    return [{ isDir, forms: formsFor(name, opts.caseInsensitive) }];
  });
  const affected: LinkScanResult['affected'] = [];
  const mentioned: string[] = [];

  return {
    scanFile(f: ScanFile): void {
      const moved = opts.mover(f.file) !== null;
      const haystack = opts.caseInsensitive ? f.text.toLowerCase() : f.text;
      const mentions = prepared.some((p) => p.forms.some((form) => mentionsForm(haystack, form, p.isDir)));
      if (!moved && !mentions) return;
      if (opts.isLinking(f.file)) {
        const next = opts.rewrite(f);
        if (next !== null) affected.push({ file: f.file, text: next });
      } else if (mentions && !moved) {
        mentioned.push(f.file);
      }
    },
    finish(): LinkScanResult {
      return { affected, mentioned };
    },
  };
}

/**
 * Candidates are files that contain a moved item's name (with path/token
 * boundaries), or are themselves moved (their own relative links may need
 * fixing). Only candidates go through `rewrite`; everything else is skipped.
 */
export function scanForLinks(files: Iterable<ScanFile>, moves: ScanMove[], opts: ScanOptions): ScanResult {
  const fileList = Array.isArray(files) ? files : [...files];
  const resolvedMoves = moves.map((m) => {
    if (m.isDir !== undefined) return m;
    const normFrom = m.from.replace(/\\/g, '/').replace(/\/+$/, '');
    const fromKey = opts.caseInsensitive ? normFrom.toLowerCase() : normFrom;
    const isDir =
      /[\\/]$/.test(m.from) ||
      fileList.some((f) => {
        const fk = opts.caseInsensitive ? f.file.toLowerCase() : f.file;
        return fk.startsWith(`${fromKey}/`);
      });
    return { ...m, isDir };
  });
  const scanner = createLinkScanner(resolvedMoves, opts);
  for (const f of fileList) scanner.scanFile(f);
  return scanner.finish();
}
