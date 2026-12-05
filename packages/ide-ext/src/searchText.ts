import * as fs from 'fs';
import * as path from 'path';

export interface TextHit {
  path: string;
  line: number;
  snippet: string;
  headingSlug?: string;
}

/** Known binary extensions skipped before any disk read (mirrors `linkScan.ts`). */
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.avif', '.tif', '.tiff', '.psd',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
  '.zip', '.gz', '.tgz', '.tar', '.7z', '.rar', '.bz2', '.xz', '.jar', '.vsix',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class', '.o', '.a', '.wasm',
  '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.wav', '.ogg', '.webm', '.flac',
  '.sqlite', '.db', '.lock',
]);

function isBinaryExtension(file: string): boolean {
  const dot = file.lastIndexOf('.');
  return dot !== -1 && BINARY_EXTENSIONS.has(file.slice(dot).toLowerCase());
}

/**
 * Mirrors `EXCLUDED_CODE_EXTENSIONS` in `packages/ui-core/src/search.ts`.
 * `ide-ext` compiles with CommonJS + `rootDir: "src"` and packages standalone without
 * importing from `ui-core/src` (ESM with `.ts` extensions), so we keep this set in sync
 * and verify parity in `packages/ide-ext/test/searchText.test.ts`.
 */
export const EXCLUDED_CODE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.cs',
  '.py',
  '.java',
  '.kt',
  '.kts',
  '.go',
  '.rs',
  '.cpp',
  '.cc',
  '.cxx',
  '.c',
  '.h',
  '.hpp',
  '.hh',
  '.swift',
  '.rb',
  '.php',
  '.scala',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.psm1',
  '.bat',
  '.cmd',
  '.sql',
  '.graphql',
  '.gql',
  '.proto',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.vue',
  '.svelte',
  '.dart',
  '.lua',
  '.r',
  '.m',
  '.mm',
  '.pl',
  '.ex',
  '.exs',
  '.erl',
  '.hs',
  '.clj',
  '.fs',
  '.fsx',
  '.vb',
  '.groovy',
  '.zig',
  '.nim',
]);

export function isExcludedCodeFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  return EXCLUDED_CODE_EXTENSIONS.has(base.slice(dot).toLowerCase());
}

/** Mirrors `slugifyHeading` in `packages/ui-core/src/markdown/linkSlicer.ts`. */
function slugifyHeading(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?u>/gi, '')
    .replace(/\*\*|\*|`/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^-+|-+$/g, '');
}

const DEFAULT_LIMIT = 50;
/** Capacity used by indexed spec content. Fallback scans must cover files beyond it. */
export const MAX_INDEXED_SPEC_FILES = 10_000;
const DEFAULT_MAX_FILES = Number.POSITIVE_INFINITY;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const NUL_CHECK_BYTES = 4096;
const MAX_SNIPPET_CHARS = 160;
const SPEC_TEXT_EXTENSIONS = new Set(['.md', '.markdown', '.mmd', '.mermaid', '.html', '.txt', '.text', '.log', '.json', '.yaml', '.yml', '.xml']);

function isSpecSearchFile(filePath: string): boolean {
  const normalized = normalizeSlashes(filePath);
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 && SPEC_TEXT_EXTENSIONS.has(base.slice(dot).toLowerCase());
}

export interface SearchWorkspaceTextOptions {
  limit?: number;
  maxFiles?: number;
  maxBytes?: number;
  scope?: 'spec' | 'full';
  withinPath?: string;
}

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

function hasNulByte(buf: Buffer, bytesToCheck = NUL_CHECK_BYTES): boolean {
  const end = Math.min(buf.length, bytesToCheck);
  for (let i = 0; i < end; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function makeSnippet(line: string, matchIndex: number, queryLen: number): string {
  const trimmed = line.trim();
  if (trimmed.length <= MAX_SNIPPET_CHARS) return trimmed;
  const leadingTrim = line.length - line.trimStart().length;
  const adjustedIdx = Math.max(0, matchIndex - leadingTrim);
  const half = Math.floor((MAX_SNIPPET_CHARS - queryLen) / 2);
  let start = Math.max(0, adjustedIdx - Math.max(20, half));
  let end = start + MAX_SNIPPET_CHARS;
  if (end > trimmed.length) {
    end = trimmed.length;
    start = Math.max(0, end - MAX_SNIPPET_CHARS);
  }
  const prefix = start > 0 ? '…' : '';
  const suffix = end < trimmed.length ? '…' : '';
  return `${prefix}${trimmed.slice(start, end)}${suffix}`;
}

/**
 * Host-side full-text search across non-code workspace files.
 * `files` may contain absolute paths or paths relative to `rootDir`.
 * Returned `TextHit.path` values are workspace-relative (forward slashes).
 */
export function searchWorkspaceText(
  rootDir: string,
  files: readonly string[],
  query: string,
  opts: SearchWorkspaceTextOptions = {}
): TextHit[] {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return [];

  const limit = opts.limit ?? DEFAULT_LIMIT;
  const maxFiles = opts.maxFiles ?? DEFAULT_MAX_FILES;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  if (limit <= 0 || maxFiles <= 0) return [];

  const qLower = trimmedQuery.toLowerCase();
  const scope = opts.scope ?? 'spec';
  const withinPath = opts.withinPath ? normalizeSlashes(opts.withinPath).replace(/^\.\//, '').replace(/\/$/, '') : '';
  const hits: TextHit[] = [];
  let scannedFiles = 0;

  for (const fileEntry of files) {
    if (hits.length >= limit || scannedFiles >= maxFiles) break;

    const absPath = path.isAbsolute(fileEntry) ? fileEntry : path.resolve(rootDir, fileEntry);
    const relPath = normalizeSlashes(
      path.isAbsolute(fileEntry) ? path.relative(rootDir, absPath) : fileEntry
    );

    if (withinPath && relPath !== withinPath && !relPath.startsWith(`${withinPath}/`)) continue;
    if (isBinaryExtension(absPath)) continue;
    if (scope === 'spec' && (isExcludedCodeFile(relPath) || !isSpecSearchFile(relPath))) continue;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > maxBytes) continue;

    let buf: Buffer;
    try {
      buf = fs.readFileSync(absPath);
    } catch {
      continue;
    }
    if (buf.length > maxBytes || hasNulByte(buf)) continue;

    scannedFiles++;
    const text = buf.toString('utf8');
    const isMarkdown = /\.(md|markdown)$/i.test(relPath);
    const lines = text.split(/\r?\n/);

    let currentHeadingSlug: string | undefined;
    let fenceChar: '`' | '~' | null = null;
    let fenceLen = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (isMarkdown) {
        if (fenceChar) {
          const closeMatch = line.match(/^\s*(`+|~+)\s*$/);
          if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
            fenceChar = null;
            fenceLen = 0;
          }
        } else {
          const openMatch = line.match(/^\s*(`{3,}|~{3,})/);
          if (openMatch) {
            fenceChar = openMatch[1][0] as '`' | '~';
            fenceLen = openMatch[1].length;
          } else {
            const headingMatch = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
            if (headingMatch) {
              const slug = slugifyHeading(headingMatch[2].trim());
              if (slug) currentHeadingSlug = slug;
            }
          }
        }
      }

      const matchIdx = line.toLowerCase().indexOf(qLower);
      if (matchIdx === -1) continue;

      hits.push({
        path: relPath,
        line: i + 1,
        snippet: makeSnippet(line, matchIdx, trimmedQuery.length),
        ...(currentHeadingSlug ? { headingSlug: currentHeadingSlug } : {}),
      });
      if (hits.length >= limit) break;
    }
  }

  return hits;
}
