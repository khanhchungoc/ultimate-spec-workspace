export interface ExpandedFolderScrollInput {
  treeClientWidth: number;
  parentLabelLeft: number;
  maxChildTextRight: number;
  maxScrollLeft: number;
}

/**
 * Computes horizontal scrollLeft when expanding a folder in the file tree:
 * scrolls right just enough to fit the longest visible child item, while
 * never scrolling past the start of the parent folder's own name.
 */
export function computeExpandedFolderScrollLeft(input: ExpandedFolderScrollInput): number {
  const { treeClientWidth, parentLabelLeft, maxChildTextRight, maxScrollLeft } = input;
  if (treeClientWidth <= 0 || maxScrollLeft <= 0) return 0;
  const desired = Math.max(0, maxChildTextRight + 16 - treeClientWidth);
  if (desired <= 0) return 0;
  const maxForParent = Math.max(0, parentLabelLeft - 4);
  return Math.min(desired, maxForParent, maxScrollLeft);
}
