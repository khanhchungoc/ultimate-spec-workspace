/** Pure helpers for table cell ranges and multi-row/column selection (no DOM). */

export interface CellPos {
  row: number;
  col: number;
}

/** Inclusive rectangle. Row 0 is the header row when used with a header-first grid. */
export interface CellRect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export function normalizeRect(a: CellPos, b: CellPos): CellRect {
  return {
    r1: Math.min(a.row, b.row),
    c1: Math.min(a.col, b.col),
    r2: Math.max(a.row, b.row),
    c2: Math.max(a.col, b.col),
  };
}

export function rectCellCount(rect: CellRect): number {
  return (rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1);
}

export function cellsInRect(rect: CellRect): CellPos[] {
  const out: CellPos[] = [];
  for (let row = rect.r1; row <= rect.r2; row++) {
    for (let col = rect.c1; col <= rect.c2; col++) out.push({ row, col });
  }
  return out;
}

export function clampPos(pos: CellPos, rowCount: number, colCount: number): CellPos {
  return {
    row: Math.max(0, Math.min(rowCount - 1, pos.row)),
    col: Math.max(0, Math.min(colCount - 1, pos.col)),
  };
}

export function gridToTsv(data: string[][]): string {
  return data
    .map((row) => row.map((c) => c.replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t'))
    .join('\n');
}

/** TSV (Excel compatible) of the rectangle, clipped to the grid. */
export function rectToTsv(grid: string[][], rect: CellRect): string {
  const out: string[][] = [];
  for (let r = rect.r1; r <= rect.r2 && r < grid.length; r++) {
    const row: string[] = [];
    for (let c = rect.c1; c <= rect.c2; c++) row.push(grid[r]?.[c] ?? '');
    out.push(row);
  }
  return gridToTsv(out);
}

/** Blanks every cell of the rectangle in place. */
export function clearRect(grid: string[][], rect: CellRect): void {
  for (let r = rect.r1; r <= rect.r2 && r < grid.length; r++) {
    for (let c = rect.c1; c <= rect.c2 && c < grid[r].length; c++) grid[r][c] = '';
  }
}

/**
 * Pastes a TSV matrix into header/body arrays in place. `startRow` -1 is the header row;
 * body rows are appended when the paste runs past the end; extra columns are dropped.
 */
export function applyTsvMatrix(
  headers: string[],
  rows: string[][],
  matrix: string[][],
  startRow: number,
  startCol: number
): void {
  matrix.forEach((tsvRow, rOffset) => {
    const targetRow = startRow + rOffset;
    if (targetRow < 0) {
      tsvRow.forEach((val, cOffset) => {
        const targetCol = startCol + cOffset;
        if (targetCol < headers.length) headers[targetCol] = val;
      });
      return;
    }
    while (rows.length <= targetRow) rows.push(headers.map(() => ''));
    tsvRow.forEach((val, cOffset) => {
      const targetCol = startCol + cOffset;
      if (targetCol < headers.length) rows[targetRow][targetCol] = val;
    });
  });
}

/** Ascending indices from a to b inclusive (either order). */
export function rangeIndices(a: number, b: number): number[] {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

/** Adds idx to the list or removes it when present; result is sorted ascending. */
export function toggleIndex(list: number[], idx: number): number[] {
  const next = list.includes(idx) ? list.filter((i) => i !== idx) : [...list, idx];
  return next.sort((x, y) => x - y);
}

export function isContiguous(sortedIdxs: number[]): boolean {
  return sortedIdxs.every((v, i) => i === 0 || v === sortedIdxs[i - 1] + 1);
}

/** Moves the block [start..end] by delta (+1/-1) positions. Returns a new array. */
export function moveBlock<T>(items: T[], start: number, end: number, delta: number): T[] {
  const next = items.slice();
  const block = next.splice(start, end - start + 1);
  const dest = Math.max(0, Math.min(next.length, start + delta));
  next.splice(dest, 0, ...block);
  return next;
}

export function removeIndices<T>(items: T[], idxs: number[]): T[] {
  const drop = new Set(idxs);
  return items.filter((_, i) => !drop.has(i));
}

/** Which horizontal edge fades to show for a scroll container. */
export function overflowFadeState(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number
): { left: boolean; right: boolean } {
  const max = scrollWidth - clientWidth;
  if (max <= 1) return { left: false, right: false };
  return { left: scrollLeft > 1, right: scrollLeft < max - 1 };
}
