/** Where the difference between two texts ends, as an offset in `after`: the caret place after Undo or Redo. */
export function changeEnd(before: string, after: string): number {
  const max = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < max && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < max - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix += 1;
  return after.length - suffix;
}

/**
 * First cell that differs, as a table editor position (row -1 is the header). When only rows at the
 * end went away, the last cell. Null when the tables match.
 */
export function changedCell(
  before: { headers: string[]; rows: string[][] },
  after: { headers: string[]; rows: string[][] }
): { row: number; col: number } | null {
  const afterRows = [after.headers, ...after.rows];
  const beforeRows = [before.headers, ...before.rows];
  for (let r = 0; r < afterRows.length; r++) {
    const col = afterRows[r].findIndex((cell, c) => cell !== beforeRows[r]?.[c]);
    if (col >= 0) return { row: r - 1, col };
  }
  if (beforeRows.length === afterRows.length) return null;
  return { row: after.rows.length - 1, col: after.headers.length - 1 };
}

/** Puts a collapsed caret `offset` characters into the text of `root` (clamped to its end). */
export function setCaretAtTextOffset(root: HTMLElement, offset: number): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const range = doc.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  let left = offset;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (left <= node.data.length) {
      range.setStart(node, Math.max(0, left));
      range.collapse(true);
      break;
    }
    left -= node.data.length;
  }
  const sel = doc.defaultView?.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
