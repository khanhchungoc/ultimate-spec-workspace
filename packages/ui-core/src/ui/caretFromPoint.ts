export interface CharRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type BlockRectCandidate = CharRect;

/**
 * Picks the block closest to a click point: smallest vertical distance first,
 * then smallest horizontal distance, keeping the earlier block on exact ties.
 */
export function nearestBlockIndex(
  rects: BlockRectCandidate[],
  x: number,
  y: number
): number {
  let best = -1;
  let bestDy = Infinity;
  let bestDx = Infinity;
  rects.forEach((r, i) => {
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (dy < bestDy || (dy === bestDy && dx < bestDx)) {
      best = i;
      bestDy = dy;
      bestDx = dx;
    }
  });
  return best;
}

/**
 * Picks the character closest to a point: the nearest line first (vertical
 * distance), then the nearest character on that line. `after` says whether the
 * caret goes after the character (point is right of its middle).
 */
export function nearestCaretIndex(
  rects: CharRect[],
  x: number,
  y: number
): { index: number; after: boolean } | null {
  let best = -1;
  let bestDy = Infinity;
  let bestDx = Infinity;
  rects.forEach((r, i) => {
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    // Characters on different lines of one paragraph differ by more than a pixel vertically.
    if (dy < bestDy - 1 || (Math.abs(dy - bestDy) <= 1 && dx < bestDx)) {
      best = i;
      bestDy = dy;
      bestDx = dx;
    }
  });
  if (best < 0) return null;
  const r = rects[best];
  return { index: best, after: x > (r.left + r.right) / 2 };
}

const MAX_CHARS = 20000;

/**
 * Collapsed range at the text position nearest to (x, y) inside `root`.
 * Clicking right of a line lands at its end, between lines picks the closest
 * line. Returns null when `root` has no measurable text.
 */
export function caretRangeNearPoint(root: HTMLElement, x: number, y: number): Range | null {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4);
  const chars: Array<{ node: Text; offset: number }> = [];
  const rects: CharRect[] = [];
  const probe = doc.createRange();
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null) && chars.length < MAX_CHARS) {
    for (let i = 0; i < node.data.length; i++) {
      probe.setStart(node, i);
      probe.setEnd(node, i + 1);
      const r = probe.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue; // collapsed whitespace
      chars.push({ node, offset: i });
      rects.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
    }
  }
  const hit = nearestCaretIndex(rects, x, y);
  if (!hit) return null;
  const c = chars[hit.index];
  const range = doc.createRange();
  range.setStart(c.node, c.offset + (hit.after ? 1 : 0));
  range.collapse(true);
  return range;
}

/** Puts the caret in `root` at the text position nearest to (x, y). Returns false if none found. */
export function placeCaretNearPoint(root: HTMLElement, x: number, y: number): boolean {
  const range = caretRangeNearPoint(root, x, y);
  const sel = root.ownerDocument.defaultView?.getSelection();
  if (!range || !sel) return false;
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}

function caretDistance(range: Range, x: number, y: number): number {
  let r = range.getClientRects()[0] ?? null;
  if (!r) {
    // Collapsed ranges at a text edge can have no rect: measure the neighbouring character.
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return Infinity;
    const probe = range.cloneRange();
    const off = range.startOffset;
    const len = (node as Text).data.length;
    if (len === 0) return Infinity;
    probe.setStart(node, off < len ? off : off - 1);
    probe.setEnd(node, off < len ? off + 1 : off);
    r = probe.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return Infinity;
    const edge = off < len ? r.left : r.right;
    return Math.hypot(x - edge, y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0);
  }
  const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  return Math.hypot(x - r.left, dy);
}

/**
 * After a plain click in an editable `root`, moves a collapsed caret the browser placed
 * far from the click (e.g. at the start of a list item that holds a nested list, when
 * clicking right of its text) to the text position nearest the click.
 */
export function fixCaretAfterClick(root: HTMLElement, x: number, y: number): void {
  const sel = root.ownerDocument.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
  const native = sel.getRangeAt(0);
  if (!root.contains(native.startContainer)) return;
  const nearest = caretRangeNearPoint(root, x, y);
  if (!nearest) return;
  if (nearest.startContainer === native.startContainer && nearest.startOffset === native.startOffset) return;
  // Only correct clear misses: the browser's spot is noticeably farther from the click.
  if (caretDistance(native, x, y) <= caretDistance(nearest, x, y) + 4) return;
  sel.removeAllRanges();
  sel.addRange(nearest);
}
