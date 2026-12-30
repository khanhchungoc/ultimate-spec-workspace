import * as fs from 'fs';
import * as path from 'path';
import { isBinaryExtension } from '../../shared/src/linkScan.ts';
import { slugifyHeading, stripSimpleMarkdown } from '../../shared/src/markdownText.ts';
import { isSpecSearchFile, MAX_SEARCH_FILE_BYTES, MAX_SEARCH_FILES, type TextHit } from '../../shared/src/search.ts';

const DEFAULT_LIMIT = 50;
const NUL_CHECK_BYTES = 4096;
const MAX_SNIPPET_CHARS = 160;

export interface SearchWorkspaceTextOptions {
  limit?: number;
  maxFiles?: number;
  maxBytes?: number;
  scope?: 'spec' | 'full';
  withinPath?: string;
  signal?: AbortSignal;
}

const SEARCH_CONCURRENCY = 6;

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

export interface CandidateFile {
  absPath: string;
  relPath: string;
}

interface SingleFileResult {
  scanned: boolean;
  hits: TextHit[];
}

async function searchSingleFile(
  candidate: CandidateFile,
  qLower: string,
  queryLen: number,
  maxBytes: number,
  maxHits: number,
  signal?: AbortSignal
): Promise<SingleFileResult | null> {
  if (signal?.aborted) return null;

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(candidate.absPath);
  } catch {
    return null;
  }
  if (signal?.aborted || !stat.isFile() || stat.size > maxBytes) return null;

  let buf: Buffer;
  try {
    buf = signal
      ? await fs.promises.readFile(candidate.absPath, { signal })
      : await fs.promises.readFile(candidate.absPath);
  } catch {
    return null;
  }
  if (signal?.aborted || buf.length > maxBytes || hasNulByte(buf)) return null;

  const text = buf.toString('utf8');
  if (!text.toLowerCase().includes(qLower)) {
    return { scanned: true, hits: [] };
  }

  const isMarkdown = /\.(md|markdown)$/i.test(candidate.relPath);
  const lines = text.split(/\r?\n/);
  const hits: TextHit[] = [];

  const headingStack: Array<{ level: number; text: string; slug: string }> = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    if (signal?.aborted) return null;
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
            const level = headingMatch[1].length;
            const rawText = headingMatch[2].trim();
            const slug = slugifyHeading(rawText);
            if (slug) {
              const headingText = stripSimpleMarkdown(rawText) || rawText;
              while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
                headingStack.pop();
              }
              headingStack.push({ level, text: headingText, slug });
            }
          }
        }
      }
    }

    const matchIdx = line.toLowerCase().indexOf(qLower);
    if (matchIdx === -1) continue;

    hits.push({
      path: candidate.relPath,
      line: i + 1,
      snippet: makeSnippet(line, matchIdx, queryLen),
      ...(headingStack.length > 0
        ? {
            headingSlug: headingStack[headingStack.length - 1].slug,
            headingTrail: headingStack.map((h) => h.text),
          }
        : {}),
    });
    if (hits.length >= maxHits) break;
  }

  return { scanned: true, hits };
}

/** One abort switch per search request, so cancelling one leaves the others running. */
export function createRequestAborts() {
  const active = new Map<unknown, AbortController>();
  return {
    start(id: unknown): AbortSignal {
      const controller = new AbortController();
      active.set(id, controller);
      return controller.signal;
    },
    cancel(id: unknown): void {
      active.get(id)?.abort();
      active.delete(id);
    },
    done(id: unknown): void {
      active.delete(id);
    },
    abortAll(): void {
      for (const controller of active.values()) controller.abort();
      active.clear();
    },
  };
}

/**
 * Host-side full-text search across non-code workspace files.
 * `files` may contain absolute paths, paths relative to `rootDir`, or both paths of a file. Only the
 * last form is right with several workspace folders: its `relPath` starts with the folder name.
 * Returned `TextHit.path` values are workspace-relative (forward slashes).
 */
export async function searchWorkspaceText(
  rootDir: string,
  files: readonly (string | CandidateFile)[],
  query: string,
  opts: SearchWorkspaceTextOptions = {}
): Promise<TextHit[]> {
  const signal = opts.signal;
  if (signal?.aborted) return [];

  const trimmedQuery = query.trim();
  if (!trimmedQuery) return [];

  const limit = opts.limit ?? DEFAULT_LIMIT;
  const maxFiles = opts.maxFiles ?? MAX_SEARCH_FILES;
  const maxBytes = opts.maxBytes ?? MAX_SEARCH_FILE_BYTES;
  if (limit <= 0 || maxFiles <= 0) return [];

  const qLower = trimmedQuery.toLowerCase();
  const scope = opts.scope ?? 'spec';
  const withinPath = opts.withinPath ? normalizeSlashes(opts.withinPath).replace(/^\.\//, '').replace(/\/$/, '') : '';

  const candidates: CandidateFile[] = [];
  for (const fileEntry of files) {
    if (signal?.aborted) return [];
    const absPath = typeof fileEntry === 'string' ? path.resolve(rootDir, fileEntry) : fileEntry.absPath;
    const relPath = normalizeSlashes(
      typeof fileEntry !== 'string' ? fileEntry.relPath : path.isAbsolute(fileEntry) ? path.relative(rootDir, absPath) : fileEntry
    );

    if (withinPath && relPath !== withinPath && !relPath.startsWith(`${withinPath}/`)) continue;
    if (isBinaryExtension(absPath)) continue;
    if (scope === 'spec' && !isSpecSearchFile(relPath)) continue;

    candidates.push({ absPath, relPath });
  }

  const hits: TextHit[] = [];
  let scannedFiles = 0;

  for (let start = 0; start < candidates.length; start += SEARCH_CONCURRENCY) {
    if (signal?.aborted) return [];
    if (hits.length >= limit || scannedFiles >= maxFiles) break;

    const remainingHits = limit - hits.length;
    const batch = candidates.slice(start, start + SEARCH_CONCURRENCY);
    const results = await Promise.all(
      batch.map((candidate) =>
        searchSingleFile(candidate, qLower, trimmedQuery.length, maxBytes, remainingHits, signal)
      )
    );

    if (signal?.aborted) return [];

    for (const res of results) {
      if (!res || !res.scanned) continue;
      if (scannedFiles >= maxFiles) break;
      scannedFiles++;
      for (const hit of res.hits) {
        hits.push(hit);
        if (hits.length >= limit) break;
      }
      if (hits.length >= limit) break;
    }
  }

  return hits;
}
