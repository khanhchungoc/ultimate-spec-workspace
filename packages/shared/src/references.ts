/**
 * Pure incoming-reference (backlink) finder for Markdown and HTML files.
 * No DOM, Node, or VS Code API so it runs in shared tests, web, demo, and extension host.
 */
import type { FileReferenceGroup, FileReferenceMatch, FindReferencesResult } from './adapterTypes.ts';

export type { FileReferenceGroup, FileReferenceMatch, FindReferencesResult };

export const MAX_REFERENCE_MATCHES = 500;
const MAX_SNIPPET_CHARS = 160;

// [text](target "title") or ![alt](target)
const INLINE_LINK_RE = /\]\(\s*(<[^>\n]*>|[^)\s]+)/g;
// [id]: target
const REFERENCE_DEF_RE = /^\s{0,3}\[[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/;
// src="target" / href='target'
const HTML_ATTR_RE = /\b(?:src|href)\s*=\s*(["'])([^"'\n]*)\1/gi;
// Frontmatter scalar: key: value
const FRONTMATTER_SCALAR_RE =
  /^[ \t]*[A-Za-z_][\w.-]*[ \t]*:[ \t]*(["']?)([^"'\n\r]*?[^"'\s])\1(?:[ \t]+#.*|[ \t]*)$/;
// Frontmatter list item: - value
const FRONTMATTER_LIST_ITEM_RE = /^[ \t]*-[ \t]+(["']?)([^"'\n\r]*?[^"'\s])\1(?:[ \t]+#.*|[ \t]*)$/;

function normalizeRefPosix(p: string): string {
  const isAbs = p.startsWith('/');
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else if (!isAbs) parts.push('..');
    } else {
      parts.push(seg);
    }
  }
  const joined = parts.join('/');
  return isAbs ? `/${joined}` : joined || '.';
}

function joinRefPosix(...paths: string[]): string {
  const nonEmpty = paths.filter((p) => p.length > 0);
  if (nonEmpty.length === 0) return '.';
  return normalizeRefPosix(nonEmpty.join('/'));
}

function dirOfRefPosix(p: string): string {
  if (!p) return '.';
  const stripped = p.length > 1 ? p.replace(/\/+$/, '') : p;
  const idx = stripped.lastIndexOf('/');
  if (idx < 0) return '.';
  if (idx === 0) return '/';
  return stripped.slice(0, idx);
}

function baseOfRefPosix(p: string): string {
  if (!p) return '';
  const stripped = p.length > 1 ? p.replace(/\/+$/, '') : p;
  const idx = stripped.lastIndexOf('/');
  return idx < 0 ? stripped : stripped.slice(idx + 1);
}

function normalizeRelRefPath(p: string): string {
  const normalized = normalizeRefPosix(p.replace(/^\.?\//, ''));
  return normalized === '.' ? '' : normalized.replace(/^\/+/, '');
}

function safeDecodeUri(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

function decodeRefUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function buildPreFilterNeedles(targetName: string, caseInsensitive: boolean): string[] {
  if (!targetName) return [];
  const raw = [targetName, encodeURI(targetName), encodeURIComponent(targetName)];
  const out = new Set<string>();
  for (const form of raw) {
    if (!form) continue;
    out.add(caseInsensitive ? form.toLowerCase() : form);
  }
  return [...out];
}

function makeReferenceSnippet(line: string, matchIndex: number, matchLen: number): string {
  const trimmed = line.trim();
  if (trimmed.length <= MAX_SNIPPET_CHARS) return trimmed;
  const leadingTrim = line.length - line.trimStart().length;
  const adjustedIdx = Math.max(0, matchIndex - leadingTrim);
  const half = Math.floor((MAX_SNIPPET_CHARS - Math.min(matchLen, 40)) / 2);
  let start = Math.max(0, adjustedIdx - Math.max(20, half));
  let end = start + MAX_SNIPPET_CHARS;
  if (end > trimmed.length) {
    end = trimmed.length;
    start = Math.max(0, end - MAX_SNIPPET_CHARS);
  }
  const prefix = start > 0 ? '…' : '';
  const suffix = end < trimmed.length ? '…' : '';
  const bodySlice = trimmed.slice(start, end);
  return `${prefix}${bodySlice}${suffix}`;
}

function matchTargetFragment(
  rawTarget: string,
  sourceDir: string,
  sourceRoot: string,
  targetKey: string,
  keyOf: (value: string) => string
): { matched: true; targetFragment?: string } | null {
  const trimmed = rawTarget.trim();
  const bracketed = trimmed.startsWith('<') && trimmed.endsWith('>');
  const target = (bracketed ? trimmed.slice(1, -1) : trimmed).trim();
  if (!target || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
    return null;
  }
  const cut = target.search(/[?#]/);
  const pathPart = cut === -1 ? target : target.slice(0, cut);
  if (!pathPart) return null;

  let decoded = safeDecodeUri(pathPart).replace(/\\/g, '/').trim();
  if (!decoded || decoded.endsWith('/')) return null;

  const isMatchedPath = (candidate: string): boolean => keyOf(normalizeRelRefPath(candidate)) === targetKey;

  let matched = false;
  if (decoded.startsWith('/')) {
    matched = isMatchedPath(joinRefPosix(sourceRoot, decoded.slice(1)));
  } else if (decoded.startsWith('./') || decoded.startsWith('../')) {
    matched = isMatchedPath(joinRefPosix(sourceDir, decoded));
  } else {
    matched =
      isMatchedPath(joinRefPosix(sourceDir, decoded)) ||
      isMatchedPath(joinRefPosix(sourceRoot, decoded));
  }
  if (!matched) return null;

  const hashIdx = target.indexOf('#');
  const rawFrag = hashIdx === -1 ? '' : target.slice(hashIdx + 1).trim();
  const decodedFrag = rawFrag ? decodeRefUriComponent(rawFrag).trim() : '';
  return decodedFrag ? { matched: true, targetFragment: decodedFrag } : { matched: true };
}

export interface FindReferencesInTextOptions {
  caseInsensitive?: boolean;
  sourceRoot?: string;
}

/** Finds all incoming reference matches in one file's text pointing at `targetPath`. */
export function findReferencesInText(
  sourcePath: string,
  text: string,
  targetPath: string,
  opts: FindReferencesInTextOptions = {}
): FileReferenceMatch[] {
  const normSource = normalizeRelRefPath(sourcePath);
  const normTarget = normalizeRelRefPath(targetPath);
  if (!normSource || !normTarget) return [];

  const caseInsensitive = Boolean(opts.caseInsensitive);
  const keyOf = (value: string) => (caseInsensitive ? value.toLowerCase() : value);
  const sourceKey = keyOf(normSource);
  const targetKey = keyOf(normTarget);
  if (sourceKey === targetKey) return [];

  const targetName = baseOfRefPosix(normTarget);
  const needles = buildPreFilterNeedles(targetName, caseInsensitive);
  if (needles.length === 0) return [];

  const haystack = caseInsensitive ? text.toLowerCase() : text;
  if (!needles.some((needle) => haystack.includes(needle))) {
    return [];
  }

  const sourceDir = dirOfRefPosix(normSource);
  const sourceRoot = opts.sourceRoot ? normalizeRelRefPath(opts.sourceRoot) : '';
  const lines = text.split(/\r?\n/);
  const matches: FileReferenceMatch[] = [];
  const seenKeys = new Set<string>();

  const firstLine = (lines[0] ?? '').replace(/^\uFEFF/, '');
  let inFrontmatter = firstLine.trimEnd() === '---';

  const recordMatch = (lineNo: number, line: string, matchIdx: number, matchLen: number, fragment?: string) => {
    const dedupeKey = `${lineNo}:${fragment ?? ''}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    const match: FileReferenceMatch = {
      line: lineNo,
      snippet: makeReferenceSnippet(line, matchIdx, matchLen),
    };
    if (fragment) match.targetFragment = fragment;
    matches.push(match);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    if (inFrontmatter && i > 0) {
      if (/^(---|\.\.\.)\s*$/.test(line)) {
        inFrontmatter = false;
        continue;
      }
      const fmMatch = FRONTMATTER_SCALAR_RE.exec(line) ?? FRONTMATTER_LIST_ITEM_RE.exec(line);
      if (fmMatch && (fmMatch[2].includes('/') || needles.some((n) => (caseInsensitive ? fmMatch[2].toLowerCase() : fmMatch[2]).includes(n)))) {
        const res = matchTargetFragment(fmMatch[2], sourceDir, sourceRoot, targetKey, keyOf);
        if (res) {
          recordMatch(lineNo, line, line.indexOf(fmMatch[2]), fmMatch[2].length, res.targetFragment);
        }
      }
      continue;
    }

    const lineHaystack = caseInsensitive ? line.toLowerCase() : line;
    if (!needles.some((needle) => lineHaystack.includes(needle))) continue;

    INLINE_LINK_RE.lastIndex = 0;
    let inlineMatch: RegExpExecArray | null;
    while ((inlineMatch = INLINE_LINK_RE.exec(line)) !== null) {
      const res = matchTargetFragment(inlineMatch[1], sourceDir, sourceRoot, targetKey, keyOf);
      if (res) {
        recordMatch(lineNo, line, inlineMatch.index, inlineMatch[0].length, res.targetFragment);
      }
    }

    const refDefMatch = REFERENCE_DEF_RE.exec(line);
    if (refDefMatch) {
      const res = matchTargetFragment(refDefMatch[1], sourceDir, sourceRoot, targetKey, keyOf);
      if (res) {
        recordMatch(lineNo, line, refDefMatch.index, refDefMatch[0].length, res.targetFragment);
      }
    }

    HTML_ATTR_RE.lastIndex = 0;
    let htmlMatch: RegExpExecArray | null;
    while ((htmlMatch = HTML_ATTR_RE.exec(line)) !== null) {
      const res = matchTargetFragment(htmlMatch[2], sourceDir, sourceRoot, targetKey, keyOf);
      if (res) {
        recordMatch(lineNo, line, htmlMatch.index, htmlMatch[0].length, res.targetFragment);
      }
    }
  }

  return matches;
}

export interface ReferenceScanFile {
  path: string;
  text: string;
  rootPrefix?: string;
}

export interface ReferenceScannerOptions {
  targetPath: string;
  caseInsensitive?: boolean;
  maxMatches?: number;
}

export interface ReferenceScanner {
  scanFile(file: ReferenceScanFile): boolean;
  finish(): FindReferencesResult;
}

/**
 * Streaming incoming-reference scanner: feed files one by one so callers never
 * need to keep every workspace file in memory simultaneously.
 */
export function createReferenceScanner(opts: ReferenceScannerOptions): ReferenceScanner {
  const maxMatches = Math.max(1, opts.maxMatches ?? MAX_REFERENCE_MATCHES);
  const groups: FileReferenceGroup[] = [];
  let totalMatches = 0;
  let truncated = false;

  return {
    scanFile(file: ReferenceScanFile): boolean {
      const matches = findReferencesInText(file.path, file.text, opts.targetPath, {
        caseInsensitive: opts.caseInsensitive,
        sourceRoot: file.rootPrefix,
      });
      if (matches.length === 0) return true;
      if (totalMatches >= maxMatches) {
        truncated = true;
        return false;
      }

      const remaining = maxMatches - totalMatches;
      if (matches.length > remaining) {
        groups.push({ path: normalizeRelRefPath(file.path), matches: matches.slice(0, remaining) });
        totalMatches += remaining;
        truncated = true;
        return false;
      }
      groups.push({ path: normalizeRelRefPath(file.path), matches });
      totalMatches += matches.length;
      return true;
    },
    finish(): FindReferencesResult {
      groups.sort((a, b) => a.path.localeCompare(b.path));
      return truncated
        ? { groups, totalMatches, truncated: true }
        : { groups, totalMatches };
    },
  };
}

export function findReferencesInFiles(
  files: Iterable<ReferenceScanFile>,
  opts: ReferenceScannerOptions
): FindReferencesResult {
  const scanner = createReferenceScanner(opts);
  for (const file of files) {
    if (!scanner.scanFile(file)) break;
  }
  return scanner.finish();
}
