import type { Bookmark } from './bookmarks.ts';
import { slugifyHeading } from './markdown/linkSlicer.ts';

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

export type SearchResultKind = 'file' | 'folder' | 'content';

/** Half-open character range used by renderers to highlight a match. */
export interface SearchMatchRange {
  start: number;
  end: number;
}

export interface TextHit {
  path: string;
  line: number;
  snippet: string;
  headingSlug?: string;
  headingContext?: string;
  ranges?: readonly SearchMatchRange[];
}

export interface SearchFileEntry {
  path: string;
  kind?: 'file' | 'folder';
  name?: string;
  parentPath?: string;
  extension?: string;
  searchable?: boolean;
}

export interface SearchFileResult {
  kind: 'file';
  path: string;
  name: string;
  parentPath?: string;
  ranges: SearchMatchRange[];
}

export interface SearchFolderResult {
  kind: 'folder';
  path: string;
  name: string;
  parentPath?: string;
  ranges: SearchMatchRange[];
}

export interface SearchContentResult {
  kind: 'content';
  path: string;
  line: number;
  snippet: string;
  headingContext?: string;
  headingSlug?: string;
  ranges: SearchMatchRange[];
}

export type SearchResult = SearchFileResult | SearchFolderResult | SearchContentResult;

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

export const calculateMatchRanges = matchRanges;

function normalizeSearchPath(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^\\+|\\+$/g, '');
  return normalized === '.' ? '' : normalized;
}

/** True when `path` is `withinPath` or one of its descendants. */
export function isWithinSearchPath(path: string, withinPath?: string): boolean {
  if (!withinPath?.trim()) return true;
  const candidate = normalizeSearchPath(path);
  const parent = normalizeSearchPath(withinPath);
  return candidate === parent || candidate.startsWith(`${parent}/`);
}

/** Spec scope indexes readable specification/data files, not source-code files. */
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

export function filterSearchEntries(
  entries: readonly SearchFileEntry[],
  scope: SearchScope = 'spec',
  withinPath?: string
): SearchFileEntry[] {
  return entries.filter((entry) => {
    if (!isWithinSearchPath(entry.path, withinPath)) return false;
    if (entry.kind === 'folder') return true;
    if (entry.searchable === false) return false;
    return isSearchableInScope(entry.path, scope);
  });
}

/** Keep newest-first recent paths, removing duplicates and paths absent from `existingPaths`. */
export function capRecentFiles(
  recentPaths: readonly string[],
  existingPaths?: readonly string[],
  limit = 5
): string[] {
  if (limit <= 0) return [];
  const existing = existingPaths ? new Set(existingPaths) : undefined;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const path of recentPaths) {
    if (seen.has(path) || (existing && !existing.has(path))) continue;
    seen.add(path);
    result.push(path);
    if (result.length >= limit) break;
  }
  return result;
}

export const limitRecentFiles = capRecentFiles;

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

  // Exact and prefix bonuses (whole target or basename).
  if (tLower === qLower || basenameLower === qLower) {
    total += 80;
  } else if (tLower.startsWith(qLower) || basenameLower.startsWith(qLower)) {
    total += 40;
  }

  // Mild preference for shorter targets on ties.
  total -= Math.min(tLen, 120) * 0.1;

  return { score: Math.round(total * 100) / 100, indices };
}

export type SuggestGroupKind = 'bookmarks' | 'files' | 'folders' | 'headings' | 'text';

export interface SuggestItem {
  group: SuggestGroupKind;
  id: string;
  label: string;
  detail?: string;
  path: string;
  kind?: 'file' | 'dir';
  headingSlug?: string;
  blockIndex?: number;
  textHint?: string;
  line?: number;
  bookmarkId?: string;
  missing?: boolean;
  score: number;
}

export interface SuggestGroup {
  kind: SuggestGroupKind;
  title: string;
  items: SuggestItem[];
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
  headings: 'Headings',
  text: 'Text matches',
};

const GROUP_ORDER: readonly SuggestGroupKind[] = ['bookmarks', 'files', 'folders', 'headings', 'text'];

function basenameOf(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? normalized : normalized.slice(idx + 1);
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

/**
 * Produce grouped, ranked address-bar suggestions for `query`.
 * Code files are excluded from files, headings, recents, and textHits (bookmarks stay visible).
 */
export function suggest(query: string, input: SuggestInput): SuggestGroup[] {
  const limit = input.maxPerGroup ?? 8;
  if (limit <= 0) return [];

  const q = query.trim();
  const byGroup: Record<SuggestGroupKind, SuggestItem[]> = {
    bookmarks: [],
    files: [],
    folders: [],
    headings: [],
    text: [],
  };
  const scope = input.scope ?? 'spec';
  const withinPath = input.withinPath;
  const files = filterSearchPaths(input.files, scope, withinPath);
  const folders = (input.folders ?? []).filter((path) => isWithinSearchPath(path, withinPath));

  if (!q) {
    const bookmarks = input.bookmarks ?? [];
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

    for (const entry of input.bookmarks ?? []) {
      const labelMatch = fuzzyScore(q, entry.bookmark.label);
      const pathTarget = entry.relPath ?? entry.bookmark.absPath;
      const pathMatch = fuzzyScore(q, pathTarget);
      const best =
        labelMatch && pathMatch
          ? Math.max(labelMatch.score + 15, pathMatch.score)
          : labelMatch
            ? labelMatch.score + 15
            : pathMatch
              ? pathMatch.score
              : null;
      if (best === null) continue;
      byGroup.bookmarks.push(bookmarkToSuggestItem(entry, best));
    }

    for (const folderPath of folders) {
      const match = fuzzyScore(q, folderPath);
      if (!match) continue;
      byGroup.folders.push({
        group: 'folders',
        id: `folder:${folderPath}`,
        label: basenameOf(folderPath),
        detail: dirnameOf(folderPath),
        path: folderPath,
        kind: 'dir',
        score: match.score,
      });
    }

    for (const filePath of files) {
      if (isExcludedCodeFile(filePath) && scope !== 'full') continue;
      const match = fuzzyScore(q, filePath);
      if (!match) continue;
      const boost = recentRank.has(filePath) ? 25 + (recentRank.get(filePath) ?? 0) : 0;
      byGroup.files.push({
        group: 'files',
        id: `file:${filePath}`,
        label: basenameOf(filePath),
        detail: dirnameOf(filePath),
        path: filePath,
        kind: 'file',
        score: match.score + boost,
      });
    }

    for (const h of input.headings ?? []) {
      if (isExcludedCodeFile(h.path)) continue;
      const textMatch = fuzzyScore(q, h.text);
      const combinedMatch = fuzzyScore(q, `${h.path} ${h.text}`);
      const best =
        textMatch && combinedMatch
          ? Math.max(textMatch.score + 10, combinedMatch.score)
          : textMatch
            ? textMatch.score + 10
            : combinedMatch
              ? combinedMatch.score
              : null;
      if (best === null) continue;
      byGroup.headings.push({
        group: 'headings',
        id: `heading:${h.path}#${h.slug}`,
        label: h.text,
        detail: h.path,
        path: h.path,
        kind: 'file',
        headingSlug: h.slug,
        score: best,
      });
    }

    const textHits = input.textHits ?? [];
    for (let i = 0; i < textHits.length; i++) {
      const hit = textHits[i];
      if (isExcludedCodeFile(hit.path)) continue;
      const snippetMatch = fuzzyScore(q, hit.snippet);
      const score = snippetMatch ? snippetMatch.score : Math.max(1, textHits.length - i);
      byGroup.text.push({
        group: 'text',
        id: `text:${hit.path}:${hit.line}`,
        label: hit.snippet.trim(),
        detail: `${hit.path}:${hit.line}`,
        path: hit.path,
        kind: 'file',
        headingSlug: hit.headingSlug,
        line: hit.line,
        score,
      });
    }
  }

  const groups: SuggestGroup[] = [];
  for (const kind of GROUP_ORDER) {
    const items = byGroup[kind];
    if (!items.length) continue;
    items.sort((a, b) => b.score - a.score);
    groups.push({
      kind,
      title: GROUP_TITLES[kind],
      items: items.slice(0, limit),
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
