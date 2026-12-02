export interface HeadingLayoutItem {
  id: string;
  depth: number;
  text: string;
  top: number;
}

export interface HeadingBreadcrumbItem {
  id: string;
  depth: number;
  text: string;
}

/**
 * Computes the active heading breadcrumb trail for headings that have scrolled
 * above `stickyBottomY`, preserving hierarchical nesting.
 */
export function computeActiveHeadingTrail(
  headings: HeadingLayoutItem[],
  stickyBottomY: number
): HeadingBreadcrumbItem[] {
  const trail: HeadingBreadcrumbItem[] = [];
  for (const h of headings) {
    if (h.top >= stickyBottomY) break;
    while (trail.length > 0 && trail[trail.length - 1].depth >= h.depth) {
      trail.pop();
    }
    trail.push({ id: h.id, depth: h.depth, text: h.text });
  }
  return trail;
}

/**
 * Computes the vertical translateY offset (in px) to keep a table's `<thead>`
 * frozen at `stickyTopY` while the user scrolls vertically through the table.
 */
export function computeStickyTableHeaderOffset(
  tableTop: number,
  tableBottom: number,
  theadHeight: number,
  stickyTopY: number
): number {
  if (theadHeight <= 0) return 0;
  if (tableTop >= stickyTopY || tableBottom <= stickyTopY) return 0;
  const maxOffset = Math.max(0, tableBottom - tableTop - theadHeight);
  const offset = Math.min(stickyTopY - tableTop, maxOffset);
  return offset > 0.5 ? offset : 0;
}
