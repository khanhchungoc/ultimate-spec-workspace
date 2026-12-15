import type { FileTreeNode } from '../adapter.ts';

/**
 * Returns the direct parent folder path for a file path, or '' for root-level files.
 */
export function getDirectParentDir(filePath: string): string {
  if (!filePath) return '';
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx > 0 ? normalized.slice(0, idx) : '';
}

export function restoreExpandedDirs(saved?: readonly string[]): Set<string> {
  const next = new Set<string>();
  if (!Array.isArray(saved)) return next;
  for (const dir of saved) {
    if (typeof dir === 'string' && dir) next.add(dir);
  }
  return next;
}

export function isTreeDirCollapsed(
  dirPath: string,
  expandedDirs: ReadonlySet<string>,
  filterQuery: string
): boolean {
  return !filterQuery.trim() && !expandedDirs.has(dirPath);
}

/** Deepest level of any row (0 = top), also below closed folders. */
export function maxTreeDepth(nodes: FileTreeNode[], depth = 0): number {
  let max = nodes.length ? depth : 0;
  for (const n of nodes) {
    if (n.kind === 'dir' && n.children?.length) max = Math.max(max, maxTreeDepth(n.children, depth + 1));
  }
  return max;
}

/** The folder node at `dirPath`, or undefined. */
export function findDirNode(nodes: FileTreeNode[], dirPath: string): FileTreeNode | undefined {
  for (const n of nodes) {
    if (n.kind !== 'dir') continue;
    if (n.path === dirPath) return n;
    if (dirPath.startsWith(`${n.path}/`)) return findDirNode(n.children ?? [], dirPath);
  }
  return undefined;
}

/**
 * Computes the temporary `.sb-tree-inner` min-height needed so collapsing a folder
 * does not let the browser clamp `scrollTop` and shift the collapsed folder downward.
 * Returns `currentMinHeight` unchanged when the remaining tree still fills the viewport.
 */
export function computeCollapseMinHeight(params: {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  collapsedHeight: number;
  treePaddingY: number;
  currentMinHeight: number;
}): number {
  const { scrollTop, clientHeight, scrollHeight, collapsedHeight, treePaddingY, currentMinHeight } = params;
  if (scrollTop <= 0 || clientHeight <= 0 || collapsedHeight <= 0) return currentMinHeight;
  const remainingHeight = scrollHeight - collapsedHeight;
  if (remainingHeight >= scrollTop + clientHeight) return currentMinHeight;
  const required = Math.ceil(scrollTop + clientHeight - Math.max(0, treePaddingY));
  return required > currentMinHeight ? required : currentMinHeight;
}

/**
 * Shrinks the temporary collapse bottom space as the user scrolls back up,
 * clearing it completely once scrolled to the top or once natural content fills the view.
 */
export function shrinkCollapseMinHeight(params: {
  scrollTop: number;
  clientHeight: number;
  treePaddingY: number;
  currentMinHeight: number;
}): number {
  const { scrollTop, clientHeight, treePaddingY, currentMinHeight } = params;
  if (currentMinHeight <= 0 || scrollTop <= 0 || clientHeight <= 0) return 0;
  const needed = Math.ceil(scrollTop + clientHeight - Math.max(0, treePaddingY));
  if (needed <= 0) return 0;
  return needed < currentMinHeight ? needed : currentMinHeight;
}
