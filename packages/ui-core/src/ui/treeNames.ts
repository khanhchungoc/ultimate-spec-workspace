import { escapeHtml } from '../markdown/renderer.ts';

/**
 * Pure helpers for the file tree's long names: cut in the middle (no measuring),
 * what the hover tooltip shows, and which folders every visible row shares.
 */

/** The end of a long name that is never cut, so the file type stays visible. */
export const TREE_LABEL_TAIL = 12;
/** Names this short (tail + a few letters) are not split at all. */
const TREE_LABEL_SPLIT_MIN = TREE_LABEL_TAIL + 4;

export function splitTreeLabel(name: string): { head: string; tail: string } {
  if (name.length <= TREE_LABEL_SPLIT_MIN) return { head: name, tail: '' };
  return { head: name.slice(0, -TREE_LABEL_TAIL), tail: name.slice(-TREE_LABEL_TAIL) };
}

/**
 * Label content: a head that shrinks with an ellipsis (CSS) and a fixed tail.
 * The text nodes concatenate to the full name, so the accessible name stays complete.
 */
export function treeLabelHtml(name: string): string {
  const { head, tail } = splitTreeLabel(name);
  const headHtml = `<span class="sb-label-head">${escapeHtml(head)}</span>`;
  return tail ? `${headHtml}<span class="sb-label-tail">${escapeHtml(tail)}</span>` : headHtml;
}

/** Tooltip lines: the full name, and the folder path above it ('' at the top level, else with a trailing slash). */
export function treeTooltipParts(path: string): { name: string; dir: string } {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop() ?? '';
  return { name, dir: parts.length ? `${parts.join('/')}/` : '' };
}

export interface NameExtent {
  /** The shrinking part has hidden text (scrollWidth wider than clientWidth). */
  cut: boolean;
  labelLeft: number;
  labelRight: number;
  viewLeft: number;
  viewRight: number;
}

/** A name is not fully shown when it is cut, or partly outside the visible list. */
export function nameIsClipped(m: NameExtent): boolean {
  return m.cut || m.labelLeft < m.viewLeft - 0.5 || m.labelRight > m.viewRight + 0.5;
}

/**
 * Levels of folders that every visible row sits in, and the depth of the
 * shallowest visible row. A row's depth is its number of parent folders.
 */
export function treeSharedLevels(paths: readonly string[]): { shared: number; shallowest: number } {
  if (paths.length === 0) return { shared: 0, shallowest: 0 };
  const parents = paths.map((p) => p.split('/').filter(Boolean).slice(0, -1));
  const shallowest = Math.min(...parents.map((d) => d.length));
  let shared = 0;
  while (shared < shallowest && parents.every((d) => d[shared] === parents[0][shared])) shared++;
  return { shared, shallowest };
}
