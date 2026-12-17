import { escapeHtml } from '../markdown/escapeHtml.ts';
import { matchFuzzyRanges } from '../search.ts';

/**
 * Pure helpers for file trees: row labels (with optional middle truncation when
 * a wrapped 2-line name still overflows) and frozen parent folder rows.
 */

function highlightSegment(text: string, query?: string): string {
  const needle = query?.trim();
  let ranges = needle ? matchFuzzyRanges(text, needle) : [];
  if (ranges.length === 0 && needle && /[\\/]/.test(needle)) {
    const tail = needle.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? '';
    if (tail) ranges = matchFuzzyRanges(text, tail);
  }
  if (ranges.length === 0) return escapeHtml(text);
  let cursor = 0;
  let html = '';
  for (const { start, end } of ranges) {
    html += `${escapeHtml(text.slice(cursor, start))}<mark class="sb-search-highlight">${escapeHtml(text.slice(start, end))}</mark>`;
    cursor = end;
  }
  html += escapeHtml(text.slice(cursor));
  return html;
}

/**
 * Label content: wraps up to 2 lines in CSS; full name stays in the DOM for
 * assistive tech, copy, find-in-page, and the hover tooltip.
 */
export function treeLabelHtml(name: string, query?: string): string {
  return `<span class="sb-label-head">${highlightSegment(name, query)}</span>`;
}

/**
 * Truncate a name in the middle with an ellipsis (`…`) to at most `maxChars`
 * code points, preserving both the beginning and the end (including extension).
 */
export function middleTruncate(name: string, maxChars: number): string {
  const chars = Array.from(name);
  if (chars.length <= maxChars) return name;
  const limit = Math.max(3, Math.floor(maxChars));
  const keep = limit - 1;
  const headLen = Math.ceil(keep / 2);
  const tailLen = Math.floor(keep / 2);
  return `${chars.slice(0, headLen).join('')}…${chars.slice(chars.length - tailLen).join('')}`;
}

/**
 * HTML for a middle-truncated label, preserving search filter highlights on the
 * visible start and end segments.
 */
export function treeMiddleLabelHtml(name: string, maxChars: number, query?: string): string {
  const chars = Array.from(name);
  if (chars.length <= maxChars) return highlightSegment(name, query);
  const limit = Math.max(3, Math.floor(maxChars));
  const keep = limit - 1;
  const headLen = Math.ceil(keep / 2);
  const tailLen = Math.floor(keep / 2);
  const head = chars.slice(0, headLen).join('');
  const tail = chars.slice(chars.length - tailLen).join('');
  return `${highlightSegment(head, query)}…${highlightSegment(tail, query)}`;
}

export interface StickyCandidate {
  path: string;
  /** Top of the folder's own row, in the same coordinates as `viewTop`. */
  top: number;
  /** The folder's icon is scrolled off to the left: it gets no frozen row. */
  offLeft?: boolean;
}

/**
 * Folders that stay frozen at the top: the parent folders (outermost first) of the first row
 * under the frozen rows, whose own row has scrolled up behind them.
 */
export function stickyChain(parents: readonly StickyCandidate[], viewTop: number, rowHeight: number): string[] {
  const out: string[] = [];
  for (const p of parents) {
    if (p.offLeft) continue;
    if (p.top < viewTop + out.length * rowHeight) out.push(p.path);
    else break;
  }
  return out;
}

export type StickyRow = { path: string } | { more: string[] };

/**
 * At most `cap` frozen rows: past that, the top folder stays, the folders just below it fold
 * into one "more folders" row, and the folders nearest the list stay.
 */
export function foldSticky(chain: readonly string[], cap: number): StickyRow[] {
  if (chain.length <= cap || cap < 3) return chain.map((path) => ({ path }));
  const keepEnd = chain.slice(chain.length - (cap - 2));
  return [{ path: chain[0] }, { more: chain.slice(1, chain.length - keepEnd.length) }, ...keepEnd.map((path) => ({ path }))];
}
