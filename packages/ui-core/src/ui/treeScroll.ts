export interface ExpandedFolderScrollInput {
  treeClientWidth: number;
  parentLabelLeft: number;
  maxChildTextRight: number;
  maxScrollLeft: number;
}

/**
 * Computes horizontal scrollLeft when expanding a folder in the file tree:
 * when any child overflows the panel width, aligns the horizontal scrollbar
 * to the beginning of the folder that was just opened.
 */
export function computeExpandedFolderScrollLeft(input: ExpandedFolderScrollInput): number {
  const { treeClientWidth, parentLabelLeft, maxChildTextRight, maxScrollLeft } = input;
  if (treeClientWidth <= 0 || maxScrollLeft <= 0) return 0;
  const desired = Math.max(0, maxChildTextRight + 16 - treeClientWidth);
  if (desired <= 0) return 0;
  const folderStart = Math.max(0, parentLabelLeft - 4);
  return Math.min(folderStart, maxScrollLeft);
}

export interface TreeBreadcrumbSegment {
  name: string;
  path: string;
}

export interface TreeVisibleItemInput {
  path: string;
  bottom: number;
}

/**
 * Computes the frozen folder breadcrumb trail for the topmost visible tree item
 * when the file hierarchy is scrolled down.
 */
export function computeTreeBreadcrumbTrail(
  items: TreeVisibleItemInput[],
  treeTop: number,
  scrollTop: number
): TreeBreadcrumbSegment[] {
  if (scrollTop <= 0 || items.length === 0) return [];
  const topVisible = items.find((item) => item.bottom > treeTop + 2);
  if (!topVisible || !topVisible.path) return [];
  const parts = topVisible.path.split('/').filter(Boolean);
  if (parts.length <= 1) return [];
  const trail: TreeBreadcrumbSegment[] = [];
  let acc = '';
  for (let i = 0; i < parts.length - 1; i++) {
    acc = acc ? `${acc}/${parts[i]}` : parts[i];
    trail.push({ name: parts[i], path: acc });
  }
  return trail;
}

/**
 * Returns the direct parent folder path for a file path, or '' for root-level files.
 */
export function getDirectParentDir(filePath: string): string {
  if (!filePath) return '';
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx > 0 ? normalized.slice(0, idx) : '';
}

