import { normalizePath } from './bookmarks.ts';
import { SEARCH_VIEW_PATH } from './search.ts';
import { BOARD_VIEW_PATH } from './specView.ts';

export interface AccessHistoryEntry {
  id: string;
  /** Workspace-relative path, normalized with forward slashes, no leading slash. */
  path: string;
  /** Optional heading slug visited (e.g. 'validation-rules'). */
  headingSlug?: string | null;
  /** Epoch ms of the visit. */
  visitedAt: number;
  /** True when the user saved edits to this file during this visit. */
  edited?: boolean;
}

export type ClearHistoryRange = 'hour' | 'today' | 'all';

export interface HistoryDateGroup {
  label: string;
  entries: AccessHistoryEntry[];
}

export const ACCESS_HISTORY_MAX_ENTRIES = 500;
export const ACCESS_HISTORY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const ACCESS_HISTORY_DEDUPE_WINDOW_MS = 5 * 60 * 1000;
export const HISTORY_VIEW_PATH = '__sb_history__';

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const DEFAULT_RECENT_PATHS_LIMIT = 20;

const MONTH_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});
const MONTH_DAY_YEAR_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

let idSeq = 0;

function normalizeRelPath(p: string): string {
  return normalizePath(p).replace(/^\/+/, '');
}

/** The History, Search and Board pages: they have a path, but there is no file behind it. */
export function isSpecialView(path: string): boolean {
  return path === HISTORY_VIEW_PATH || path === SEARCH_VIEW_PATH || path === BOARD_VIEW_PATH;
}

function isIgnoredPath(path: string): boolean {
  return !path || isSpecialView(path);
}

function createEntryId(entries: readonly AccessHistoryEntry[], now: number): string {
  const existing = new Set(entries.map((e) => e.id));
  let id = `ah-${now.toString(36)}-${idSeq++}`;
  while (existing.has(id)) {
    id = `ah-${now.toString(36)}-${idSeq++}`;
  }
  return id;
}

function moveUpdatedToFront(
  entries: readonly AccessHistoryEntry[],
  index: number,
  updated: AccessHistoryEntry,
): AccessHistoryEntry[] {
  return [updated, ...entries.slice(0, index), ...entries.slice(index + 1)];
}

/**
 * Record a file (and optional heading) visit in access history.
 * Deduplicates matching path + headingSlug visits within `ACCESS_HISTORY_DEDUPE_WINDOW_MS`,
 * prunes entries older than `ACCESS_HISTORY_RETENTION_MS`, and caps at `ACCESS_HISTORY_MAX_ENTRIES`.
 */
export function recordVisit(
  entries: readonly AccessHistoryEntry[],
  input: { path: string; headingSlug?: string | null; now?: number },
): AccessHistoryEntry[] {
  const path = normalizeRelPath(input.path);
  if (isIgnoredPath(path)) return [...entries];

  const now = input.now ?? Date.now();
  const slug = input.headingSlug ?? null;

  let matchIdx = -1;
  let matchTs = -Infinity;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (
      entry.path === path &&
      (entry.headingSlug ?? null) === slug &&
      now - entry.visitedAt <= ACCESS_HISTORY_DEDUPE_WINDOW_MS &&
      entry.visitedAt > matchTs
    ) {
      matchIdx = i;
      matchTs = entry.visitedAt;
    }
  }

  let next: AccessHistoryEntry[];
  if (matchIdx >= 0) {
    const updated: AccessHistoryEntry = { ...entries[matchIdx], visitedAt: now };
    next = moveUpdatedToFront(entries, matchIdx, updated);
  } else {
    const created: AccessHistoryEntry =
      slug !== null
        ? { id: createEntryId(entries, now), path, headingSlug: slug, visitedAt: now }
        : { id: createEntryId(entries, now), path, visitedAt: now };
    next = [created, ...entries];
  }

  const cutoff = now - ACCESS_HISTORY_RETENTION_MS;
  return next.filter((e) => e.visitedAt >= cutoff).slice(0, ACCESS_HISTORY_MAX_ENTRIES);
}

/**
 * Mark the most recent visit for `path` as edited (updating its timestamp and moving it to front),
 * or prepend a new edited entry if none exists.
 */
export function markVisitEdited(
  entries: readonly AccessHistoryEntry[],
  path: string,
  now: number = Date.now(),
): AccessHistoryEntry[] {
  const normalized = normalizeRelPath(path);
  if (isIgnoredPath(normalized)) return [...entries];

  let bestIdx = -1;
  let bestTs = -Infinity;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.path === normalized && entry.visitedAt > bestTs) {
      bestIdx = i;
      bestTs = entry.visitedAt;
    }
  }

  if (bestIdx >= 0) {
    const updated: AccessHistoryEntry = { ...entries[bestIdx], edited: true, visitedAt: now };
    return moveUpdatedToFront(entries, bestIdx, updated).slice(0, ACCESS_HISTORY_MAX_ENTRIES);
  }

  const created: AccessHistoryEntry = {
    id: createEntryId(entries, now),
    path: normalized,
    visitedAt: now,
    edited: true,
  };
  return [created, ...entries].slice(0, ACCESS_HISTORY_MAX_ENTRIES);
}

/** Remove a single entry from access history by id. */
export function removeHistoryEntry(
  entries: readonly AccessHistoryEntry[],
  id: string,
): AccessHistoryEntry[] {
  return entries.filter((e) => e.id !== id);
}

/** Clear access history entries falling within `'hour'`, `'today'`, or `'all'`. */
export function clearHistoryByRange(
  entries: readonly AccessHistoryEntry[],
  range: ClearHistoryRange,
  now: number = Date.now(),
): AccessHistoryEntry[] {
  if (range === 'all') return [];
  if (range === 'hour') {
    const cutoff = now - MS_PER_HOUR;
    return entries.filter((e) => e.visitedAt < cutoff);
  }
  const d = new Date(now);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return entries.filter((e) => e.visitedAt < midnight);
}

/** Filter access history entries by case-insensitive path/heading query and optional edited-only flag. */
export function filterHistoryEntries(
  entries: readonly AccessHistoryEntry[],
  query: string,
  opts?: { editedOnly?: boolean },
): AccessHistoryEntry[] {
  const q = query.trim().toLowerCase();
  const editedOnly = Boolean(opts?.editedOnly);
  if (!q && !editedOnly) return [...entries];

  return entries.filter((entry) => {
    if (editedOnly && !entry.edited) return false;
    if (!q) return true;
    const target = entry.headingSlug ? `${entry.path}#${entry.headingSlug}` : entry.path;
    return target.toLowerCase().includes(q);
  });
}

function labelForVisit(visitedAt: number, todayUtcMs: number, nowYear: number): string {
  const d = new Date(visitedAt);
  const entryYear = d.getFullYear();
  const entryUtcMs = Date.UTC(entryYear, d.getMonth(), d.getDate());
  const diffDays = Math.round((todayUtcMs - entryUtcMs) / MS_PER_DAY);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays >= 2 && diffDays < 7) return 'Earlier this week';
  return entryYear === nowYear ? MONTH_DAY_FORMATTER.format(d) : MONTH_DAY_YEAR_FORMATTER.format(d);
}

/** Group history entries (newest first) into local-date buckets. */
export function groupHistoryByDate(
  entries: readonly AccessHistoryEntry[],
  now: number = Date.now(),
): HistoryDateGroup[] {
  if (entries.length === 0) return [];

  const sorted = [...entries].sort((a, b) => b.visitedAt - a.visitedAt);
  const nowDate = new Date(now);
  const nowYear = nowDate.getFullYear();
  const todayUtcMs = Date.UTC(nowYear, nowDate.getMonth(), nowDate.getDate());

  const groups = new Map<string, AccessHistoryEntry[]>();
  for (const entry of sorted) {
    const label = labelForVisit(entry.visitedAt, todayUtcMs, nowYear);
    let bucket = groups.get(label);
    if (!bucket) {
      bucket = [];
      groups.set(label, bucket);
    }
    bucket.push(entry);
  }

  return Array.from(groups, ([label, groupEntries]) => ({ label, entries: groupEntries }));
}

/** Format a visit epoch timestamp into a short local time string. */
export function formatVisitTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  return TIME_FORMATTER.format(d);
}

/** Rewrite entry paths after file/folder moves. Returns `null` if no entry changed. */
export function followMovesInAccessHistory(
  entries: readonly AccessHistoryEntry[],
  rewriter: (relPath: string) => string | null,
): AccessHistoryEntry[] | null {
  let changed = false;
  const next = entries.map((entry) => {
    const moved = rewriter(entry.path);
    if (moved === null) return entry;
    const normalized = normalizeRelPath(moved);
    if (!normalized || normalized === entry.path) return entry;
    changed = true;
    return { ...entry, path: normalized };
  });
  return changed ? next : null;
}

/** Derive deduplicated recent file paths (newest first), capped at `limit` (default 20). */
export function deriveRecentPaths(
  entries: readonly AccessHistoryEntry[],
  limit: number = DEFAULT_RECENT_PATHS_LIMIT,
): string[] {
  if (limit <= 0 || entries.length === 0) return [];
  const sorted = [...entries].sort((a, b) => b.visitedAt - a.visitedAt);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of sorted) {
    if (isIgnoredPath(entry.path)) continue;
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    result.push(entry.path);
    if (result.length >= limit) break;
  }
  return result;
}
