import type { Bookmark } from './bookmarks.ts';
import { slugifyHeading, stripSimpleMarkdown } from '../../shared/src/markdownText.ts';
import type { TextHit } from '../../shared/src/search.ts';

export { isSpecSearchFile, MAX_SEARCH_FILE_BYTES, MAX_SEARCH_FILES, SPEC_SEARCH_EXTENSIONS } from '../../shared/src/search.ts';
export { stripSimpleMarkdown };
export type { TextHit };

/**
 * Single source of truth for code file extensions excluded from address-bar suggestions
 * and full-text search scans. Lowercase with leading dot.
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

/** True when `filePath` has an extension in `EXCLUDED_CODE_EXTENSIONS`. */
export function isExcludedCodeFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  return EXCLUDED_CODE_EXTENSIONS.has(base.slice(dot).toLowerCase());
}

export interface SearchHeading {
  path: string;
  text: string;
  slug: string;
  depth: number;
}

export type SearchScope = 'spec' | 'full';

/** Half-open character range used by renderers to highlight a match. */
export interface SearchMatchRange {
  start: number;
  end: number;
}

export function isWorkbookFile(path: string): boolean {
  return /\.xlsx$/i.test(path);
}

/** Two sheets of a workbook can match on the same row, so their hits also need the cell address. */
function textHitId(hit: TextHit): string {
  const id = `text:${hit.path}:${hit.line}`;
  return isWorkbookFile(hit.path) ? `${id}:${hit.headingSlug ?? ''}` : id;
}

/** Return every case-insensitive literal occurrence in `text`. */
export function matchRanges(text: string, query: string): SearchMatchRange[] {
  const needle = query.trim();
  if (!needle) return [];
  const lowerText = text.toLocaleLowerCase();
  const lowerNeedle = needle.toLocaleLowerCase();
  const ranges: SearchMatchRange[] = [];
  let offset = 0;
  while (offset <= lowerText.length - lowerNeedle.length) {
    const start = lowerText.indexOf(lowerNeedle, offset);
    if (start < 0) break;
    ranges.push({ start, end: start + needle.length });
    offset = start + Math.max(1, lowerNeedle.length);
  }
  return ranges;
}

/** Return literal substring ranges when found, otherwise merged fuzzy subsequence ranges. */
export function matchFuzzyRanges(text: string, query: string): SearchMatchRange[] {
  const needle = query.trim();
  if (!needle) return [];
  const literal = matchRanges(text, needle);
  if (literal.length > 0) return literal;
  const fuzzy = fuzzyScore(needle, text);
  if (!fuzzy || fuzzy.indices.length === 0) return [];
  const sorted = [...new Set(fuzzy.indices)].sort((a, b) => a - b);
  const ranges: SearchMatchRange[] = [];
  let start = sorted[0];
  let end = start + 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end) {
      end++;
    } else {
      ranges.push({ start, end });
      start = sorted[i];
      end = start + 1;
    }
  }
  ranges.push({ start, end });
  return ranges;
}

/**
 * Match multi-word queries as ordered contiguous substrings left-to-right.
 * Returns null for single-token queries or when any token fails to match in order.
 */
export function matchOrderedTokens(
  query: string,
  target: string
): { score: number; ranges: SearchMatchRange[] } | null {
  const q = query.trim();
  if (!q || !target) return null;
  const tokens = q.split(/\s+/);
  if (tokens.length < 2) return null;

  const tLower = target.toLowerCase();
  const normalized = target.replace(/\\/g, '/');
  const basenameStart = normalized.lastIndexOf('/') + 1;

  const ranges: SearchMatchRange[] = [];
  let cursor = 0;
  let score = 50;
  let firstIdx = -1;
  let gapTotal = 0;

  for (const tok of tokens) {
    const tokLower = tok.toLowerCase();
    const idx = tLower.indexOf(tokLower, cursor);
    if (idx < 0) return null;
    if (firstIdx < 0) firstIdx = idx;
    else gapTotal += idx - cursor;

    const end = idx + tokLower.length;
    ranges.push({ start: idx, end });

    score += 10 * tok.length;
    if (isWordBoundary(target, idx)) score += 18;
    if (end === target.length || SEPARATOR_CHARS.has(target[end])) score += 18;
    if (idx >= basenameStart) score += 12;

    cursor = end;
  }

  const startPenalty = firstIdx === 0 || firstIdx === basenameStart ? 0 : Math.min(firstIdx, 20) * 0.5;
  const gapPenalty = Math.min(gapTotal, 40) * 0.5;
  const lenPenalty = Math.min(target.length, 120) * 0.1;
  const total = score - startPenalty - gapPenalty - lenPenalty;

  return { score: Math.round(total * 100) / 100, ranges };
}

/**
 * Return literal substring ranges when found; otherwise for multi-word queries,
 * return merged non-overlapping ranges when all tokens match in typed order.
 */
export function matchOrderedTokenRanges(text: string, query: string): SearchMatchRange[] {
  const literal = matchRanges(text, query);
  if (literal.length > 0) return literal;
  const q = query.trim();
  if (!q || !/\s/.test(q)) return [];
  const ordered = matchOrderedTokens(q, text);
  if (!ordered || ordered.ranges.length === 0) return [];

  const merged: SearchMatchRange[] = [{ ...ordered.ranges[0] }];
  for (let i = 1; i < ordered.ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = ordered.ranges[i];
    if (cur.start <= prev.end) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function normalizeSearchPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return normalized === '.' ? '' : normalized;
}

/** True when `path` is `withinPath` or one of its descendants. */
export function isWithinSearchPath(path: string, withinPath?: string): boolean {
  if (!withinPath?.trim()) return true;
  const candidate = normalizeSearchPath(path);
  const parent = normalizeSearchPath(withinPath);
  return candidate === parent || candidate.startsWith(`${parent}/`);
}

/** Virtual route path for the full-screen Search page inside the main reading area. */
export const SEARCH_VIEW_PATH = '__sb_search__';
/** Maximum text hits requested by the full-screen Search page. */
export const FULL_SEARCH_TEXT_LIMIT = 200;
/** Default text hits shown per file before expanding. */
export const TEXT_GROUP_COLLAPSED_LIMIT = 3;

/** Spec scope hides source-code files from file-name suggestions; Full scope shows everything. */
export function isSearchableInScope(path: string, scope: SearchScope = 'spec'): boolean {
  return scope === 'full' || !isExcludedCodeFile(path);
}

export function filterSearchPaths(
  paths: readonly string[],
  scope: SearchScope = 'spec',
  withinPath?: string
): string[] {
  return paths.filter((path) => isWithinSearchPath(path, withinPath) && isSearchableInScope(path, scope));
}

export interface FuzzyMatch {
  score: number;
  indices: number[];
}

const SEPARATOR_CHARS = new Set(['/', '\\', '-', '_', '.', ' ']);

function isWordBoundary(target: string, index: number): boolean {
  if (index === 0) return true;
  const prev = target[index - 1];
  const cur = target[index];
  if (SEPARATOR_CHARS.has(prev)) return true;
  return prev >= 'a' && prev <= 'z' && cur >= 'A' && cur <= 'Z';
}

/**
 * Case-insensitive subsequence match with bonuses for consecutive matches, word boundaries,
 * basename matches, and exact/prefix matches. Returns null when `query` is not a subsequence.
 */
export function fuzzyScore(query: string, target: string): FuzzyMatch | null {
  const q = query.trim();
  if (!q) return { score: 0, indices: [] };
  if (!target) return null;

  const qLower = q.toLowerCase();
  const tLower = target.toLowerCase();

  // Check subsequence existence quickly before running DP.
  let qi = 0;
  for (let ti = 0; ti < tLower.length && qi < qLower.length; ti++) {
    if (tLower[ti] === qLower[qi]) qi++;
  }
  if (qi < qLower.length) return null;

  const normalized = target.replace(/\\/g, '/');
  const basenameStart = normalized.lastIndexOf('/') + 1;
  const basenameLower = tLower.slice(basenameStart);

  // DP to find the highest-scoring subsequence alignment.
  const qLen = qLower.length;
  const tLen = tLower.length;
  const NEG_INF = -1e9;

  // bestScore[i][j] = best score matching q[0..i] ending at target[j].
  const bestScore: number[][] = Array.from({ length: qLen }, () => new Array(tLen).fill(NEG_INF));
  const prevIdx: number[][] = Array.from({ length: qLen }, () => new Array(tLen).fill(-1));

  for (let i = 0; i < qLen; i++) {
    const qc = qLower[i];
    // Track best prefix ending before j for non-consecutive transitions.
    let bestPrevScore = NEG_INF;
    let bestPrevJ = -1;

    for (let j = i; j < tLen; j++) {
      if (i > 0 && bestScore[i - 1][j - 1] > bestPrevScore) {
        bestPrevScore = bestScore[i - 1][j - 1];
        bestPrevJ = j - 1;
      }
      if (tLower[j] !== qc) continue;

      let charScore = 10;
      if (isWordBoundary(target, j)) charScore += 18;
      if (j >= basenameStart) charScore += 12;
      if (target[j] === q[i]) charScore += 1;

      if (i === 0) {
        // Prefer matches starting earlier (especially at start of string or basename).
        const startPenalty = j === 0 || j === basenameStart ? 0 : Math.min(j, 20) * 0.5;
        bestScore[0][j] = charScore - startPenalty;
      } else {
        // Option 1: consecutive from j - 1
        let score = NEG_INF;
        let from = -1;
        if (bestScore[i - 1][j - 1] > NEG_INF) {
          score = bestScore[i - 1][j - 1] + charScore + 16;
          from = j - 1;
        }
        // Option 2: non-consecutive from bestPrevJ (with small gap penalty)
        if (bestPrevJ >= 0 && bestPrevJ < j - 1) {
          const gapPenalty = Math.min(j - bestPrevJ - 1, 15);
          const candidate = bestPrevScore + charScore - gapPenalty;
          if (candidate > score) {
            score = candidate;
            from = bestPrevJ;
          }
        }
        bestScore[i][j] = score;
        prevIdx[i][j] = from;
      }
    }
  }

  let endJ = -1;
  let total = NEG_INF;
  for (let j = qLen - 1; j < tLen; j++) {
    if (bestScore[qLen - 1][j] > total) {
      total = bestScore[qLen - 1][j];
      endJ = j;
    }
  }
  if (endJ === -1) return null;

  const indices = new Array<number>(qLen);
  let curJ = endJ;
  for (let i = qLen - 1; i >= 0; i--) {
    indices[i] = curJ;
    curJ = prevIdx[i][curJ];
  }

  // Tier bonuses: exact > prefix > basename substring > path substring > scattered fuzzy.
  if (tLower === qLower || basenameLower === qLower) {
    total += 400;
  } else if (tLower.startsWith(qLower) || basenameLower.startsWith(qLower)) {
    total += 300;
  } else if (basenameLower.includes(qLower)) {
    total += 200;
  } else if (tLower.includes(qLower)) {
    total += 100;
  }

  // Mild preference for shorter targets on ties.
  total -= Math.min(tLen, 120) * 0.1;

  return { score: Math.round(total * 100) / 100, indices };
}

export type SuggestGroupKind = 'bookmarks' | 'files' | 'folders' | 'text';

export interface SuggestItem {
  group: SuggestGroupKind;
  id: string;
  label: string;
  detail?: string;
  path: string;
  kind?: 'file' | 'dir';
  headingSlug?: string;
  headingTrail?: string[];
  blockIndex?: number;
  textHint?: string;
  line?: number;
  bookmarkId?: string;
  missing?: boolean;
  score: number;
}

/** Results shown per group before "Show more". */
export const SUGGEST_COLLAPSED_LIMIT = 5;
/** Most results kept per group; shown once the group is expanded. */
export const SUGGEST_EXPANDED_LIMIT = 30;

export interface SuggestGroup {
  kind: SuggestGroupKind;
  title: string;
  /** Best matches, at most `SUGGEST_EXPANDED_LIMIT` (the UI shows the first few until expanded). */
  items: SuggestItem[];
  /** Number of matches before the cap; more than `items.length` when results were cut off. */
  total?: number;
}

export interface SuggestInput {
  files: readonly string[];
  /** Optional folders are returned in their own group when they match. */
  folders?: readonly string[];
  headings?: readonly SearchHeading[];
  recents?: readonly string[];
  bookmarks?: readonly { bookmark: Bookmark; relPath?: string; missing?: boolean }[];
  textHits?: readonly TextHit[];
  scope?: SearchScope;
  withinPath?: string;
  maxPerGroup?: number;
}

const GROUP_TITLES: Record<SuggestGroupKind, string> = {
  bookmarks: 'Bookmarks',
  files: 'Files',
  folders: 'Folders',
  text: 'Text matches',
};

/** Display order of result groups: folders, files, text matches, then bookmarks (empty query only). */
export const SUGGEST_GROUP_ORDER: readonly SuggestGroupKind[] = ['folders', 'files', 'text', 'bookmarks'];

/** Put result groups into display order (used when text results arrive after the first render). */
export function sortSuggestGroups(groups: readonly SuggestGroup[]): SuggestGroup[] {
  return [...groups].sort((a, b) => SUGGEST_GROUP_ORDER.indexOf(a.kind) - SUGGEST_GROUP_ORDER.indexOf(b.kind));
}

export function basenameOf(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

/** A typed path ("specs/ref") matches the whole path; a plain word matches the name only. */
export function matchTarget(query: string, filePath: string): string {
  return /[\\/]/.test(query) ? filePath : basenameOf(filePath);
}

function dirnameOf(filePath: string): string | undefined {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx <= 0 ? undefined : normalized.slice(0, idx);
}

function bookmarkToSuggestItem(
  entry: { bookmark: Bookmark; relPath?: string; missing?: boolean },
  score: number
): SuggestItem {
  const { bookmark, relPath, missing } = entry;
  const path = relPath ?? bookmark.absPath;
  return {
    group: 'bookmarks',
    id: `bm:${bookmark.id}`,
    label: bookmark.label,
    detail: relPath ?? bookmark.absPath,
    path,
    kind: bookmark.kind,
    headingSlug: bookmark.anchor?.headingSlug,
    blockIndex: bookmark.anchor?.blockIndex,
    textHint: bookmark.anchor?.textHint,
    bookmarkId: bookmark.id,
    missing: Boolean(missing),
    score,
  };
}

function scoreSuggestTarget(query: string, target: string): number | null {
  if (!/\s/.test(query)) return fuzzyScore(query, target)?.score ?? null;
  if (target.toLowerCase().includes(query.toLowerCase())) {
    return fuzzyScore(query, target)?.score ?? null;
  }
  return matchOrderedTokens(query, target)?.score ?? null;
}

/**
 * Produce grouped, ranked address-bar suggestions for `query`.
 * Code files are excluded from files, headings, recents, and textHits (bookmarks stay visible).
 */
export function suggest(query: string, input: SuggestInput): SuggestGroup[] {
  const limit = input.maxPerGroup ?? SUGGEST_EXPANDED_LIMIT;
  if (limit <= 0) return [];

  const q = query.trim();
  const byGroup: Record<SuggestGroupKind, SuggestItem[]> = {
    bookmarks: [],
    files: [],
    folders: [],
    text: [],
  };
  const scope = input.scope ?? 'spec';
  const withinPath = input.withinPath;
  const files = filterSearchPaths(input.files, scope, withinPath);
  const folders = (input.folders ?? []).filter((path) => isWithinSearchPath(path, withinPath));
  // A folder limit hides bookmarks that are missing or outside that folder.
  const bookmarkEntries = (input.bookmarks ?? []).filter(
    (entry) => !withinPath || (entry.relPath !== undefined && isWithinSearchPath(entry.relPath, withinPath))
  );

  if (!q) {
    const bookmarks = bookmarkEntries;
    for (let i = 0; i < Math.min(bookmarks.length, limit); i++) {
      byGroup.bookmarks.push(bookmarkToSuggestItem(bookmarks[i], bookmarks.length - i));
    }

    const recentFiles = filterSearchPaths(input.recents ?? [], scope, withinPath);
    const sourceFiles = recentFiles.length > 0 ? recentFiles : files;
    const seen = new Set<string>();
    for (const filePath of sourceFiles) {
      if (seen.has(filePath)) continue;
      seen.add(filePath);
      byGroup.files.push({
        group: 'files',
        id: `file:${filePath}`,
        label: basenameOf(filePath),
        detail: dirnameOf(filePath),
        path: filePath,
        kind: 'file',
        score: limit - byGroup.files.length,
      });
      if (byGroup.files.length >= limit) break;
    }
  } else {
    const recentRank = new Map<string, number>();
    const recents = input.recents ?? [];
    for (let i = 0; i < recents.length; i++) {
      if (!recentRank.has(recents[i])) recentRank.set(recents[i], recents.length - i);
    }

    for (const folderPath of folders) {
      const score = scoreSuggestTarget(q, matchTarget(q, folderPath));
      if (score === null) continue;
      byGroup.folders.push({
        group: 'folders',
        id: `folder:${folderPath}`,
        label: basenameOf(folderPath),
        detail: dirnameOf(folderPath),
        path: folderPath,
        kind: 'dir',
        score,
      });
    }

    for (const filePath of files) {
      if (isExcludedCodeFile(filePath) && scope !== 'full') continue;
      const score = scoreSuggestTarget(q, matchTarget(q, filePath));
      if (score === null) continue;
      const boost = recentRank.has(filePath) ? 25 + (recentRank.get(filePath) ?? 0) : 0;
      byGroup.files.push({
        group: 'files',
        id: `file:${filePath}`,
        label: basenameOf(filePath),
        detail: dirnameOf(filePath),
        path: filePath,
        kind: 'file',
        score: score + boost,
      });
    }

    const textHits = input.textHits ?? [];
    for (let i = 0; i < textHits.length; i++) {
      const hit = textHits[i];
      if (!isSearchableInScope(hit.path, scope) || !isWithinSearchPath(hit.path, withinPath)) continue;
      const snippetMatch = fuzzyScore(q, hit.snippet);
      const score = snippetMatch ? snippetMatch.score : Math.max(1, textHits.length - i);
      byGroup.text.push({
        group: 'text',
        id: textHitId(hit),
        label: hit.snippet.trim(),
        detail: hit.path,
        path: hit.path,
        kind: 'file',
        headingSlug: hit.headingSlug,
        ...(hit.headingTrail && hit.headingTrail.length > 0 ? { headingTrail: hit.headingTrail } : {}),
        line: hit.line,
        score,
      });
    }
  }

  const groups: SuggestGroup[] = [];
  for (const kind of SUGGEST_GROUP_ORDER) {
    const items = byGroup[kind];
    if (!items.length) continue;
    items.sort((a, b) => b.score - a.score);
    groups.push({
      kind,
      title: GROUP_TITLES[kind],
      items: items.slice(0, limit),
      total: items.length,
    });
  }
  return groups;
}

/**
 * Lightweight line-based Markdown heading extractor (ignores fenced code blocks).
 * Uses `slugifyHeading` from `linkSlicer.ts` so slugs match anchor navigation.
 */
export function extractHeadingsFromMarkdown(path: string, markdown: string): SearchHeading[] {
  const lines = markdown.split(/\r?\n/);
  const headings: SearchHeading[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  for (const line of lines) {
    if (fenceChar) {
      const closeMatch = line.match(/^\s*(`+|~+)\s*$/);
      if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const openMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (openMatch) {
      fenceChar = openMatch[1][0] as '`' | '~';
      fenceLen = openMatch[1].length;
      continue;
    }

    const headingMatch = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!headingMatch) continue;
    const depth = headingMatch[1].length;
    const text = headingMatch[2].trim();
    const slug = slugifyHeading(text);
    if (!slug) continue;
    headings.push({ path, text, slug, depth });
  }

  return headings;
}

export interface TextFileGroup {
  path: string;
  label: string;
  detail?: string;
  score: number;
  hits: SuggestItem[];
}

/**
 * Group raw full-text hits by workspace-relative file path.
 * File groups sort by their highest-scoring hit descending (path ascending on ties);
 * hits inside each file sort by line number ascending for natural reading order.
 */
export function groupTextHitsByFile(
  hits: readonly TextHit[],
  query: string,
  opts: { scope?: SearchScope; withinPath?: string } = {}
): TextFileGroup[] {
  const q = query.trim();
  if (!q || hits.length === 0) return [];
  const scope = opts.scope ?? 'spec';
  const withinPath = opts.withinPath;
  const byPath = new Map<string, TextFileGroup>();

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    if (!isSearchableInScope(hit.path, scope) || !isWithinSearchPath(hit.path, withinPath)) continue;
    const snippetMatch = fuzzyScore(q, hit.snippet);
    const score = snippetMatch ? snippetMatch.score : Math.max(1, hits.length - i);
    const item: SuggestItem = {
      group: 'text',
      id: textHitId(hit),
      label: hit.snippet.trim(),
      detail: hit.path,
      path: hit.path,
      kind: 'file',
      headingSlug: hit.headingSlug,
      ...(hit.headingTrail && hit.headingTrail.length > 0 ? { headingTrail: hit.headingTrail } : {}),
      line: hit.line,
      score,
    };

    let group = byPath.get(hit.path);
    if (!group) {
      group = {
        path: hit.path,
        label: basenameOf(hit.path),
        detail: dirnameOf(hit.path),
        score,
        hits: [item],
      };
      byPath.set(hit.path, group);
    } else {
      group.hits.push(item);
      if (score > group.score) group.score = score;
    }
  }

  const groups = Array.from(byPath.values());
  for (const group of groups) {
    // Workbook hits come sheet by sheet; line numbers start again on each sheet.
    if (isWorkbookFile(group.path)) continue;
    group.hits.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  }
  groups.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return groups;
}

