/** Right click on a link in the section being edited: a cursor at that spot, with the edit menu open. */

export function caretPointFromCoords(x: number, y: number): { node: Node; offset: number } | null {
  const docAny = document as unknown as {
    caretPositionFromPoint?: (cx: number, cy: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (cx: number, cy: number) => Range | null;
  };
  if (typeof docAny.caretPositionFromPoint === 'function') {
    const pos = docAny.caretPositionFromPoint(x, y);
    if (pos) return { node: pos.offsetNode, offset: pos.offset };
  }
  if (typeof docAny.caretRangeFromPoint === 'function') {
    const r = docAny.caretRangeFromPoint(x, y);
    if (r) return { node: r.startContainer, offset: r.startOffset };
  }
  return null;
}

export function createLinkCaret() {
  let placed: { node: Node; offset: number } | null = null;
  return {
    place(anchor: HTMLAnchorElement, x: number, y: number): void {
      const point = caretPointFromCoords(x, y);
      // A point outside the link (its edge) still has to edit this link.
      placed = point && anchor.contains(point.node) ? point : { node: anchor.firstChild ?? anchor, offset: 0 };
      window.getSelection()?.collapse(placed.node, placed.offset);
    },
    /** True while the cursor has not moved since `place`: the menu then stays open without a selection. */
    holds(): boolean {
      const sel = window.getSelection();
      return Boolean(placed && sel?.isCollapsed && sel.anchorNode === placed.node && sel.anchorOffset === placed.offset);
    },
  };
}
