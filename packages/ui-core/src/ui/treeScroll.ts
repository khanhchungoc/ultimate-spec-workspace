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
