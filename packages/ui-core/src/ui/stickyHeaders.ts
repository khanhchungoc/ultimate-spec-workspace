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

/**
 * Computes the vertical translateY offset (in px) to keep a shorter cell's content
 * visible below `stickyTopY` while scrolling through a tall table row.
 */
export function computeStickyTableCellOffset(
  cellTop: number,
  cellBottom: number,
  contentHeight: number,
  paddingTop: number,
  paddingBottom: number,
  stickyTopY: number
): number {
  const cellHeight = cellBottom - cellTop;
  if (contentHeight <= 0 || cellHeight <= 0) return 0;
  // Only float cells that actually have room to travel inside a taller row.
  if (contentHeight + paddingTop + paddingBottom >= cellHeight - 8) return 0;
  const contentTop = cellTop + paddingTop;
  if (contentTop >= stickyTopY || cellBottom - paddingBottom <= stickyTopY) return 0;
  const maxOffset = Math.max(0, cellHeight - paddingTop - paddingBottom - contentHeight);
  const offset = Math.min(stickyTopY - contentTop, maxOffset);
  return offset > 0.5 ? Math.round(offset) : 0;
}

/** Height of the sticky top toolbar (matches `.sb-toolbar`). */
export const STICKY_TOOLBAR_HEIGHT = 44;
/** Height of the sticky heading breadcrumb bar (matches `--sb-breadcrumb-height`). */
export const STICKY_BREADCRUMB_HEIGHT = 30;
/**
 * Distance from the viewport top where a jumped-to heading lands: just below
 * toolbar + breadcrumb bar so it is fully visible. Applied as `scroll-padding-top`
 * on the page root (see `HEADING_JUMP_OFFSET` use in app.ts).
 */
/** Jump offset when the heading breadcrumb bar is shown, or hidden by the host. */
export function headingJumpOffset(showBreadcrumbBar: boolean): number {
  return STICKY_TOOLBAR_HEIGHT + (showBreadcrumbBar ? STICKY_BREADCRUMB_HEIGHT : 0) + 4;
}
/**
 * A heading becomes "current" once its top is above this line. It sits slightly
 * below the jump offset so a heading that was just jumped to counts as
 * current instead of leaving the previous section in the breadcrumbs. Single
 * source for both the breadcrumb bar and the outline scroll-spy.
 */
export function headingActiveThreshold(showBreadcrumbBar: boolean): number {
  return headingJumpOffset(showBreadcrumbBar) + 4;
}
/**
 * Resolves the jump scroll-margin and active-heading threshold from measured
 * sticky bar heights, keeping the active threshold strictly below the jump
 * landing line so a jumped-to heading is always marked current.
 */
export function computeHeadingJumpOffsets(
  toolbarHeight: number,
  breadcrumbHeight: number,
  showBreadcrumbBar: boolean
): { jumpOffset: number; activeThreshold: number } {
  const baseJump = headingJumpOffset(showBreadcrumbBar);
  const measuredJump = Math.ceil(toolbarHeight + (showBreadcrumbBar ? breadcrumbHeight : 0) + 4);
  const jumpOffset = Math.max(baseJump, measuredJump);
  const activeThreshold = Math.max(headingActiveThreshold(showBreadcrumbBar), jumpOffset + 4);
  return { jumpOffset, activeThreshold };
}
export const HEADING_JUMP_OFFSET = headingJumpOffset(true);
export const HEADING_ACTIVE_THRESHOLD = headingActiveThreshold(true);

/**
 * Returns the scrollTop that makes an item fully visible with the least
 * movement inside a scroll container ("nearest"), or null when already visible.
 * Used to keep the active outline item in view without scrolling the page.
 */
export function computeNearestScrollTop(
  itemTop: number,
  itemBottom: number,
  scrollTop: number,
  viewHeight: number
): number | null {
  if (itemTop < scrollTop) return itemTop;
  if (itemBottom > scrollTop + viewHeight) return Math.max(0, itemBottom - viewHeight);
  return null;
}

/**
 * Returns true when a table overflows horizontally and its bottom scrollbar is
 * below the viewport while part of the table is visible, so a sticky bottom
 * scrollbar should be shown.
 */
export function shouldShowStickyTableScrollbar(
  wrapTop: number,
  wrapBottom: number,
  scrollWidth: number,
  clientWidth: number,
  viewportHeight: number,
  minVisibleTopMargin = 40
): boolean {
  if (scrollWidth <= clientWidth + 1) return false;
  return wrapBottom > viewportHeight && wrapTop < viewportHeight - minVisibleTopMargin;
}

/**
 * Splits a file path into the directory prefix and file name so the toolbar can
 * truncate the directory first while keeping the file name readable.
 */
export function splitFilePath(path: string): { dir: string; name: string } {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? { dir: '', name: path } : { dir: path.slice(0, idx + 1), name: path.slice(idx + 1) };
}

export interface SettingsPopoverPosition {
  top: number;
  left: number;
}

/**
 * Computes fixed viewport coordinates for the Settings popover anchored under
 * the settings button, clamped inside the viewport.
 */
export function computeSettingsPopoverPosition(
  buttonRect: { top: number; bottom: number; left: number; right: number },
  popoverSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8
): SettingsPopoverPosition {
  const gap = 6;
  const maxTop = Math.max(margin, viewport.height - popoverSize.height - margin);
  const fitsBelow = buttonRect.bottom + gap + popoverSize.height <= viewport.height - margin;
  const fitsAbove = buttonRect.top - gap - popoverSize.height >= margin;
  const rawTop =
    !fitsBelow && fitsAbove ? buttonRect.top - gap - popoverSize.height : buttonRect.bottom + gap;
  const top = Math.round(Math.max(margin, Math.min(maxTop, rawTop)));
  const maxLeft = Math.max(margin, viewport.width - popoverSize.width - margin);
  const left = Math.round(Math.max(margin, Math.min(maxLeft, buttonRect.right - popoverSize.width)));
  return { top, left };
}
