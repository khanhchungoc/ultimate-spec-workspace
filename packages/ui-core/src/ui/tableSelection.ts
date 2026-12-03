/** Pure helpers for table cell ranges and multi-row/column selection (no DOM). */

import { serializeTableMarkdown } from '../markdown/parser.ts';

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

/** Comma-separated text; cells holding a comma, quote or line break are quoted (RFC 4180). */
export function gridToCsv(data: string[][]): string {
  const cell = (c: string) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  return data.map((row) => row.map((c) => cell(c ?? '')).join(',')).join('\n');
}

/** The chosen rows or columns as their own Markdown table, header row included. */
export function selectionToMarkdown(
  kind: 'row' | 'col',
  sel: number[],
  headers: string[],
  alignments: Array<'left' | 'center' | 'right' | null>,
  rows: string[][]
): string {
  if (kind === 'row') {
    return serializeTableMarkdown(headers, alignments, sel.map((i) => rows[i] ?? []));
  }
  return serializeTableMarkdown(
    sel.map((i) => headers[i] ?? ''),
    sel.map((i) => alignments[i] ?? null),
    rows.map((r) => sel.map((i) => r[i] ?? ''))
  );
}

/** The chosen rows (cells only) or columns (header first) as CSV. */
export function selectionToCsv(kind: 'row' | 'col', sel: number[], headers: string[], rows: string[][]): string {
  if (kind === 'row') return gridToCsv(sel.map((i) => rows[i] ?? []));
  return gridToCsv([headers, ...rows].map((r) => sel.map((i) => r[i] ?? '')));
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


export function removeIndices<T>(items: T[], idxs: number[]): T[] {
  const drop = new Set(idxs);
  return items.filter((_, i) => !drop.has(i));
}

export const ROW_HANDLE_SIZE = { width: 18, height: 22 } as const;
export const COL_HANDLE_SIZE = { width: 22, height: 16 } as const;

/** Centers the column 3-dots handle along the top edge of the visible header cell. */
export function computeColHandlePosition(a: {
  thLeft: number;
  thRight: number;
  thTop: number;
  containerLeft: number;
  containerRight: number;
  wrapLeft: number;
  wrapTop: number;
}): { left: number; top: number } | null {
  const thWidth = a.thRight - a.thLeft;
  const hasContainer = a.containerRight - a.containerLeft > 0;
  if (thWidth > 0 && hasContainer && (a.thRight < a.containerLeft + 12 || a.thLeft > a.containerRight - 12)) {
    return null;
  }
  const visLeft = hasContainer ? Math.max(a.containerLeft, a.thLeft) : a.thLeft;
  const visRight = hasContainer ? Math.min(a.containerRight, a.thRight) : a.thRight;
  const centerX = (visLeft + visRight) / 2;
  return {
    left: Math.round(centerX - a.wrapLeft - COL_HANDLE_SIZE.width / 2),
    top: Math.round(a.thTop - a.wrapTop - COL_HANDLE_SIZE.height / 2),
  };
}

/** Centers the row 3-dots handle vertically on the left border (straddling it so there is no hover gap). */
export function computeRowHandlePosition(a: {
  trTop: number;
  trHeight: number;
  gridLeft: number;
  wrapLeft: number;
  wrapTop: number;
}): { left: number; top: number } {
  return {
    left: Math.round(a.gridLeft - a.wrapLeft - ROW_HANDLE_SIZE.width / 2),
    top: Math.round(a.trTop - a.wrapTop + (a.trHeight - ROW_HANDLE_SIZE.height) / 2),
  };
}
