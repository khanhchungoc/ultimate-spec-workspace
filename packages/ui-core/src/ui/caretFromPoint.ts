export interface CharRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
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
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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
