import { escapeHtml } from '../markdown/renderer.ts';
import { matchRanges } from '../search.ts';

/**
 * Pure helpers for deep file trees: the row label, how far the tree scrolls
 * sideways for a hovered row, and which folder rows stay frozen at the top.
 */

/**
 * Label content: the name is cut at the end with an ellipsis (CSS) when it does not fit.
 * On hover this box scrolls left to show the rest of a long name.
 */
export function treeLabelHtml(name: string, query?: string): string {
  const ranges = query ? matchRanges(name, query) : [];
  if (ranges.length === 0) {
    return `<span class="sb-label-head">${escapeHtml(name)}</span>`;
  }
  let cursor = 0;
  let html = '';
  for (const { start, end } of ranges) {
    html += `${escapeHtml(name.slice(cursor, start))}<mark class="sb-search-highlight">${escapeHtml(name.slice(start, end))}</mark>`;
    cursor = end;
  }
  html += escapeHtml(name.slice(cursor));
  return `<span class="sb-label-head">${html}</span>`;
}

/** What `hoverSlidePx` needs to know about the hovered row, measured as if the tree were not scrolled. */
export interface HoverRowMetrics {
  /** Left edge of the row's icon, from the tree's left edge, with no sideways scroll. */
  iconLeft: number;
  /** Width of the whole name. */
  textWidth: number;
  /** Room the name has with no sideways scroll. */
  room: number;
  /** Folder depth of the row (0 at the top level). */
  depth: number;
}

/**
 * Sideways scroll (px) for a hovered row, moving only when needed: the row is in view when
 * its icon is not past the left edge and its whole name fits. If it is in view at `current`,
 * nothing moves. Otherwise the tree scrolls by whole folder levels, as little as possible,
 * and never further than putting the row's own level at the left edge, so the folders one
 * level up stay in view. A name still too long then scrolls by itself.
 */
export function hoverSlidePx(row: HoverRowMetrics, current: number, step: number): number {
  const inView = (x: number) => row.iconLeft - x >= 0 && row.textWidth <= row.room + x + 0.5;
  if (inView(current)) return current;
  for (let level = 0; level <= row.depth; level++) {
    if (inView(level * step)) return level * step;
  }
  return row.depth * step;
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
