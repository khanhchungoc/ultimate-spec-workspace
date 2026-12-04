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
