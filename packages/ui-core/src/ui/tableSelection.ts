/** Pure helpers for table cell ranges and multi-row/column selection (no DOM). */

import { serializeTableMarkdown } from '../markdown/parser.ts';

export type TableAlignment = 'left' | 'center' | 'right' | null;

export interface TableData {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
  colWidths?: number[];
}

export interface ApplyPasteResult {
  rect: CellRect;
  addedCols: number;
  addedRows: number;
}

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
  alignments: TableAlignment[],
  rows: string[][]
): string {
  if (kind === 'row') {
    const bodyRows = sel.includes(-1)
      ? sel.filter((i) => i >= 0).map((i) => rows[i] ?? [])
      : sel.map((i) => rows[i] ?? []);
    return serializeTableMarkdown(headers, alignments, bodyRows);
  }
  return serializeTableMarkdown(
    sel.map((i) => headers[i] ?? ''),
    sel.map((i) => alignments[i] ?? null),
    rows.map((r) => sel.map((i) => r[i] ?? ''))
  );
}

/** The chosen rows (cells only, with -1 selecting the header) or columns (header first) as CSV. */
export function selectionToCsv(kind: 'row' | 'col', sel: number[], headers: string[], rows: string[][]): string {
  if (kind === 'row') return gridToCsv(sel.map((i) => (i === -1 ? headers : (rows[i] ?? []))));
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

/**
 * Pastes a matrix into `data` in place using header-first `targetRect` (`row = 0` is header).
 * Tiles 1x1, 1xN, Nx1, or divisible sub-matrices across `targetRect` and expands rows/columns on overflow.
 */
export function applyPasteMatrix(data: TableData, matrix: string[][], targetRect: CellRect): ApplyPasteResult {
  if (matrix.length === 0 || (matrix[0]?.length ?? 0) === 0) {
    return { rect: targetRect, addedCols: 0, addedRows: 0 };
  }
  const matRows = matrix.length;
  const matCols = Math.max(...matrix.map((r) => r.length));
  if (matCols === 0) {
    return { rect: targetRect, addedCols: 0, addedRows: 0 };
  }
  const normalizedMatrix = matrix.map((r) => Array.from({ length: matCols }, (_, i) => r[i] ?? ''));
  const selRows = targetRect.r2 - targetRect.r1 + 1;
  const selCols = targetRect.c2 - targetRect.c1 + 1;

  let writeRows = matRows;
  let writeCols = matCols;
  if (matRows === 1 && matCols === 1 && (selRows > 1 || selCols > 1)) {
    writeRows = selRows;
    writeCols = selCols;
  } else if (selRows > 1 && matRows === 1 && (selCols === matCols || (selCols > matCols && selCols % matCols === 0))) {
    writeRows = selRows;
    writeCols = selCols;
  } else if (selCols > 1 && matCols === 1 && (selRows === matRows || (selRows > matRows && selRows % matRows === 0))) {
    writeRows = selRows;
    writeCols = selCols;
  } else if ((selRows > 1 || selCols > 1) && selRows % matRows === 0 && selCols % matCols === 0) {
    writeRows = selRows;
    writeCols = selCols;
  }

  let addedCols = 0;
  while (targetRect.c1 + writeCols > data.headers.length) {
    data.headers.push('');
    while (data.alignments.length < data.headers.length) data.alignments.push(null);
    for (const row of data.rows) {
      while (row.length < data.headers.length) row.push('');
    }
    if (data.colWidths && data.colWidths.length > 0) {
      data.colWidths.push(120);
    }
    addedCols++;
  }

  let addedRows = 0;
  while (targetRect.r1 + writeRows - 1 > data.rows.length) {
    data.rows.push(data.headers.map(() => ''));
    addedRows++;
  }

  for (let rOffset = 0; rOffset < writeRows; rOffset++) {
    const targetRow = targetRect.r1 + rOffset;
    if (targetRow < 0) continue;
    const srcRow = normalizedMatrix[rOffset % matRows];
    if (targetRow === 0) {
      for (let cOffset = 0; cOffset < writeCols; cOffset++) {
        const targetCol = targetRect.c1 + cOffset;
        if (targetCol >= 0) data.headers[targetCol] = srcRow?.[cOffset % matCols] ?? '';
      }
    } else {
      const bodyRow = data.rows[targetRow - 1];
      for (let cOffset = 0; cOffset < writeCols; cOffset++) {
        const targetCol = targetRect.c1 + cOffset;
        if (targetCol < 0) continue;
        while (bodyRow.length <= targetCol) bodyRow.push('');
        bodyRow[targetCol] = srcRow?.[cOffset % matCols] ?? '';
      }
    }
  }

  return {
    rect: {
      r1: targetRect.r1,
      c1: targetRect.c1,
      r2: targetRect.r1 + writeRows - 1,
      c2: targetRect.c1 + writeCols - 1,
    },
    addedCols,
    addedRows,
  };
}

function cloneTableData(data: TableData): TableData {
  return {
    headers: [...data.headers],
    alignments: [...data.alignments],
    rows: data.rows.map((r) => [...r]),
    ...(data.colWidths ? { colWidths: [...data.colWidths] } : {}),
  };
}

/** Deletes rows (`-1` for header, `0..rows.length - 1` for body). Returns `null` if 0 rows remain. */
export function deleteTableRows(data: TableData, rowIndices: number[]): TableData | null {
  const full = [data.headers, ...data.rows];
  const remaining = removeIndices(
    full,
    rowIndices.map((i) => i + 1)
  );
  if (remaining.length === 0) return null;
  return {
    headers: [...remaining[0]],
    alignments: [...data.alignments],
    rows: remaining.slice(1).map((r) => [...r]),
    ...(data.colWidths ? { colWidths: [...data.colWidths] } : {}),
  };
}

/** Deletes valid columns from the table. Returns `null` if 0 columns remain. */
export function deleteTableCols(data: TableData, colIndices: number[]): TableData | null {
  const valid = colIndices.filter((c) => c >= 0 && c < data.headers.length);
  const headers = removeIndices(data.headers, valid);
  if (headers.length === 0) return null;
  const alignments = removeIndices(data.alignments, valid);
  const rows = data.rows.map((r) => removeIndices(r, valid));
  const colWidths = data.colWidths
    ? data.colWidths.length >= data.headers.length
      ? removeIndices(data.colWidths, valid)
      : removeIndices(data.colWidths, valid)
    : undefined;
  return {
    headers,
    alignments,
    rows,
    ...(colWidths ? { colWidths } : {}),
  };
}

/** Moves selected rows (`-1` for header) as a contiguous block before `targetBeforeIndex`. */
export function moveTableRows(
  data: TableData,
  rowIndices: number[],
  targetBeforeIndex: number
): { data: TableData; selected: number[] } {
  const full = [data.headers, ...data.rows].map((r) => [...r]);
  const selectedFull = Array.from(
    new Set(rowIndices.map((i) => i + 1).filter((i) => i >= 0 && i < full.length))
  ).sort((a, b) => a - b);
  if (selectedFull.length === 0) {
    return { data: cloneTableData(data), selected: [] };
  }
  const fullTarget = Math.max(0, Math.min(full.length, targetBeforeIndex + 1));
  const selectedSet = new Set(selectedFull);
  const moved = selectedFull.map((i) => full[i]);
  const remaining = full.filter((_, i) => !selectedSet.has(i));
  const countBefore = selectedFull.filter((i) => i < fullTarget).length;
  const insertAt = fullTarget - countBefore;
  const nextFull = [...remaining.slice(0, insertAt), ...moved, ...remaining.slice(insertAt)];
  return {
    data: {
      headers: [...nextFull[0]],
      alignments: [...data.alignments],
      rows: nextFull.slice(1).map((r) => [...r]),
      ...(data.colWidths ? { colWidths: [...data.colWidths] } : {}),
    },
    selected: moved.map((_, idx) => insertAt + idx - 1),
  };
}

/** Shifts selected rows one step up (`-1`) or down (`1`), or returns `null` at the boundary. */
export function shiftTableRows(
  data: TableData,
  rowIndices: number[],
  delta: -1 | 1
): { data: TableData; selected: number[] } | null {
  const sorted = Array.from(
    new Set(rowIndices.filter((i) => i >= -1 && i < data.rows.length))
  ).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  if (delta === -1) {
    if (sorted[0] <= -1) return null;
    return moveTableRows(data, sorted, sorted[0] - 1);
  }
  if (sorted[sorted.length - 1] >= data.rows.length - 1) return null;
  return moveTableRows(data, sorted, sorted[sorted.length - 1] + 2);
}

function reorderByBlock<T>(
  items: T[],
  colCount: number,
  selectedCols: number[],
  insertAt: number,
  fallback: T
): T[] {
  const padded = Array.from({ length: colCount }, (_, i) => items[i] ?? fallback);
  const selectedSet = new Set(selectedCols);
  const moved = selectedCols.map((c) => padded[c]);
  const remaining = padded.filter((_, i) => !selectedSet.has(i));
  return [...remaining.slice(0, insertAt), ...moved, ...remaining.slice(insertAt)];
}

/** Moves selected columns as a contiguous block before `targetBeforeCol`. */
export function moveTableCols(
  data: TableData,
  colIndices: number[],
  targetBeforeCol: number
): { data: TableData; selected: number[] } {
  const colCount = data.headers.length;
  const selectedCols = Array.from(
    new Set(colIndices.filter((c) => c >= 0 && c < colCount))
  ).sort((a, b) => a - b);
  if (selectedCols.length === 0) {
    return { data: cloneTableData(data), selected: [] };
  }
  const clampedTarget = Math.max(0, Math.min(colCount, targetBeforeCol));
  const countBefore = selectedCols.filter((c) => c < clampedTarget).length;
  const insertAt = clampedTarget - countBefore;
  const headers = reorderByBlock(data.headers, colCount, selectedCols, insertAt, '');
  const alignments = reorderByBlock(data.alignments, colCount, selectedCols, insertAt, null);
  const rows = data.rows.map((r) => reorderByBlock(r, colCount, selectedCols, insertAt, ''));
  const colWidths =
    data.colWidths && data.colWidths.length > 0
      ? reorderByBlock(data.colWidths, colCount, selectedCols, insertAt, 120)
      : data.colWidths
        ? []
        : undefined;
  return {
    data: {
      headers,
      alignments,
      rows,
      ...(colWidths !== undefined ? { colWidths } : {}),
    },
    selected: selectedCols.map((_, idx) => insertAt + idx),
  };
}

/** Shifts selected columns one step left (`-1`) or right (`1`), or returns `null` at the boundary. */
export function shiftTableCols(
  data: TableData,
  colIndices: number[],
  delta: -1 | 1
): { data: TableData; selected: number[] } | null {
  const sorted = Array.from(
    new Set(colIndices.filter((c) => c >= 0 && c < data.headers.length))
  ).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  if (delta === -1) {
    if (sorted[0] <= 0) return null;
    return moveTableCols(data, sorted, sorted[0] - 1);
  }
  if (sorted[sorted.length - 1] >= data.headers.length - 1) return null;
  return moveTableCols(data, sorted, sorted[sorted.length - 1] + 2);
}

/** Duplicates selected rows immediately after the last selected row. */
export function duplicateTableRows(
  data: TableData,
  rowIndices: number[]
): { data: TableData; selected: number[] } {
  const full = [data.headers, ...data.rows].map((r) => [...r]);
  const sortedFull = Array.from(
    new Set(rowIndices.map((i) => i + 1).filter((i) => i >= 0 && i < full.length))
  ).sort((a, b) => a - b);
  if (sortedFull.length === 0) {
    return { data: cloneTableData(data), selected: [] };
  }
  const insertAt = sortedFull[sortedFull.length - 1] + 1;
  const copies = sortedFull.map((i) => [...full[i]]);
  const nextFull = [...full.slice(0, insertAt), ...copies, ...full.slice(insertAt)];
  return {
    data: {
      headers: [...nextFull[0]],
      alignments: [...data.alignments],
      rows: nextFull.slice(1).map((r) => [...r]),
      ...(data.colWidths ? { colWidths: [...data.colWidths] } : {}),
    },
    selected: copies.map((_, idx) => insertAt + idx - 1),
  };
}

function duplicateByCols<T>(
  items: T[],
  colCount: number,
  sortedCols: number[],
  insertAt: number,
  fallback: T
): T[] {
  const padded = Array.from({ length: colCount }, (_, i) => items[i] ?? fallback);
  const copies = sortedCols.map((c) => padded[c]);
  return [...padded.slice(0, insertAt), ...copies, ...padded.slice(insertAt)];
}

/** Duplicates selected columns immediately after the last selected column. */
export function duplicateTableCols(
  data: TableData,
  colIndices: number[]
): { data: TableData; selected: number[] } {
  const colCount = data.headers.length;
  const sorted = Array.from(
    new Set(colIndices.filter((c) => c >= 0 && c < colCount))
  ).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { data: cloneTableData(data), selected: [] };
  }
  const insertAt = sorted[sorted.length - 1] + 1;
  const headers = duplicateByCols(data.headers, colCount, sorted, insertAt, '');
  const alignments = duplicateByCols(data.alignments, colCount, sorted, insertAt, null);
  const rows = data.rows.map((r) => duplicateByCols(r, colCount, sorted, insertAt, ''));
  const colWidths =
    data.colWidths && data.colWidths.length > 0
      ? duplicateByCols(data.colWidths, colCount, sorted, insertAt, 120)
      : data.colWidths
        ? []
        : undefined;
  return {
    data: {
      headers,
      alignments,
      rows,
      ...(colWidths !== undefined ? { colWidths } : {}),
    },
    selected: sorted.map((_, idx) => insertAt + idx),
  };
}

/** Returns a cloned TableData with alignments padded to `headers.length` and updated for `colIndices`. */
export function setTableColumnAlignment(
  data: TableData,
  colIndices: number[],
  alignment: TableAlignment
): TableData {
  const alignments: TableAlignment[] = Array.from(
    { length: data.headers.length },
    (_, i) => data.alignments[i] ?? null
  );
  for (const c of colIndices) {
    if (c >= 0 && c < data.headers.length) alignments[c] = alignment;
  }
  return {
    headers: [...data.headers],
    alignments,
    rows: data.rows.map((r) => [...r]),
    ...(data.colWidths ? { colWidths: [...data.colWidths] } : {}),
  };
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

export const ROW_HANDLE_SIZE = { width: 22, height: 22 } as const;
export const COL_HANDLE_SIZE = { width: 24, height: 22 } as const;
/** The row ⋯ button sits in its own strip this far left of the table (never over the cell text). */
const ROW_HANDLE_GAP = 6;
/** The column ⋯ button sits inside the header cell, this far from its right edge. */
const COL_HANDLE_INSET = 4;
const NARROW_COLUMN = 96;
/** Insert + sits outside the table: this far above it (columns) or beside it (rows), centred on the line. */
export const INSERT_LANE = 17;
/** How far inside the left or right table edge row-insert hover triggers (keeps the middle calm). */
export const ROW_INSERT_EDGE_INSET = 32;

/**
 * Returns which horizontal edge ('left' | 'right') of the table the pointer is near for row insertion,
 * or null when the pointer is over the middle of the table (or outside the hover lanes).
 */
export function getRowInsertEdgeSide(pointerX: number, left: number, right: number): 'left' | 'right' | null {
  if (pointerX >= left - 32 && pointerX <= left + ROW_INSERT_EDGE_INSET) return 'left';
  if (pointerX >= right - ROW_INSERT_EDGE_INSET && pointerX <= right + 28) return 'right';
  return null;
}

/**
 * Invisible strips beside a table: on its left and right, and above it when columns can be inserted.
 * The pointer reaches the + lane through them, so the + shows before the pointer is over the table itself.
 */
export function createInsertHoverStrips(withTop: boolean): HTMLElement[] {
  return (withTop ? ['left', 'right', 'top'] : ['left', 'right']).map((side) => {
    const strip = document.createElement('div');
    strip.className = 'sb-table-hover-strip';
    strip.dataset.side = side;
    strip.setAttribute('aria-hidden', 'true');
    return strip;
  });
}

/** Clicking the insert line anywhere does what clicking the + does. */
export function makeInsertLineClickable(line: HTMLElement, marker: HTMLElement): void {
  line.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  line.addEventListener('click', (e) => {
    e.stopPropagation();
    marker.click();
  });
}

/** Puts the column 3-dots handle inside its header cell at the right end, vertically centred. */
export function computeColHandlePosition(a: {
  thLeft: number;
  thRight: number;
  thTop: number;
  thBottom: number;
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
  // A narrow cell has no room beside its label: the button moves above the header, centred on the column.
  if (visRight - visLeft < NARROW_COLUMN) {
    return {
      left: Math.round((visLeft + visRight - COL_HANDLE_SIZE.width) / 2 - a.wrapLeft),
      top: Math.round(a.thTop - a.wrapTop - COL_HANDLE_SIZE.height - 4),
    };
  }
  const right = visRight - COL_HANDLE_INSET;
  return {
    left: Math.round(right - COL_HANDLE_SIZE.width - a.wrapLeft),
    top: Math.round(a.thTop - a.wrapTop + (a.thBottom - a.thTop - COL_HANDLE_SIZE.height) / 2),
  };
}

/** Puts the row 3-dots handle in the strip just left of the table, vertically centred on the row. */
export function computeRowHandlePosition(a: {
  trTop: number;
  trHeight: number;
  gridLeft: number;
  wrapLeft: number;
  wrapTop: number;
}): { left: number; top: number } {
  return {
    left: Math.round(a.gridLeft - a.wrapLeft - ROW_HANDLE_SIZE.width - ROW_HANDLE_GAP),
    top: Math.round(a.trTop - a.wrapTop + (a.trHeight - ROW_HANDLE_SIZE.height) / 2),
  };
}

/**
 * Where the Insert + and its guide line go. The + is centred exactly on the line (both are placed from
 * the same centre) and lives outside the table, so it never covers the ⋯ buttons or the resize line.
 */
export function computeInsertLayout(a: {
  axis: 'row' | 'col';
  /** Screen position of the border: y for rows, x for columns. */
  pos: number;
  tableTop: number;
  tableBottom: number;
  gridLeft: number;
  gridRight: number;
  wrapLeft: number;
  wrapTop: number;
  /** Which side to place the row insert + button on (defaults to 'left'). */
  side?: 'left' | 'right';
}): {
  marker: { left: number; top: number };
  line: { left: number; top: number; width: number; height: number };
} {
  if (a.axis === 'col') {
    const centerY = a.tableTop - INSERT_LANE;
    return {
      marker: { left: Math.round(a.pos - a.wrapLeft), top: Math.round(centerY - a.wrapTop) },
      line: {
        left: Math.round(a.pos - a.wrapLeft) - 1,
        top: Math.round(centerY - a.wrapTop),
        width: 2,
        height: Math.round(a.tableBottom - centerY),
      },
    };
  }
  if (a.side === 'right') {
    const centerX = a.gridRight + INSERT_LANE + 2;
    return {
      marker: { left: Math.round(centerX - a.wrapLeft), top: Math.round(a.pos - a.wrapTop) },
      line: {
        left: Math.round(a.gridLeft - a.wrapLeft),
        top: Math.round(a.pos - a.wrapTop) - 1,
        width: Math.round(centerX - a.gridLeft),
        height: 2,
      },
    };
  }
  const centerX = a.gridLeft - INSERT_LANE - 2;
  return {
    marker: { left: Math.round(centerX - a.wrapLeft), top: Math.round(a.pos - a.wrapTop) },
    line: {
      left: Math.round(centerX - a.wrapLeft),
      top: Math.round(a.pos - a.wrapTop) - 1,
      width: Math.round(a.gridRight - centerX),
      height: 2,
    },
  };
}

export interface RowVerticalRect {
  top: number;
  bottom: number;
}

/**
 * Binary-searches a sorted list of table rows to find the row containing `y`
 * (or the closest row if `y` lies in a gap or outside the list). O(log N).
 */
export function findNearestRowIndexByY(
  rowCount: number,
  getRect: (idx: number) => RowVerticalRect | null,
  y: number
): number {
  if (rowCount <= 0) return -1;
  let lo = 0;
  let hi = rowCount - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const r = getRect(mid);
    if (!r) return lo;
    if (y < r.top) {
      hi = mid;
    } else if (y > r.bottom) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return lo;
}

/**
 * Finds the single row whose vertical span crosses `y` (`top < y && bottom > y`)
 * in O(log N) layout reads instead of scanning every row in the table.
 */
export function findRowCrossingY(
  rowCount: number,
  getRect: (idx: number) => RowVerticalRect | null,
  y: number
): { index: number; rect: RowVerticalRect } | null {
  if (rowCount <= 0) return null;
  let lo = 0;
  let hi = rowCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = getRect(mid);
    if (!r) return null;
    if (y <= r.top) {
      hi = mid - 1;
    } else if (y >= r.bottom) {
      lo = mid + 1;
    } else {
      return { index: mid, rect: r };
    }
  }
  return null;
}

/**
 * Finds the nearest row border to `pointerY` within `thresholdPx` in O(1) when
 * `hoveredRowIdx` is known or O(log N) via binary search otherwise.
 * Matches `findNearestTableBorder`'s row border indices (`0..rowCount`) and positions.
 */
export function findNearestRowBorderFast(
  rowCount: number,
  getRect: (idx: number) => RowVerticalRect | null,
  pointerY: number,
  hoveredRowIdx: number | null,
  thresholdPx = 10
): { axis: 'row'; index: number; pos: number; dist: number } | null {
  if (rowCount <= 0) return null;
  const centerIdx =
    hoveredRowIdx !== null && hoveredRowIdx >= 0 && hoveredRowIdx < rowCount
      ? hoveredRowIdx
      : findNearestRowIndexByY(rowCount, getRect, pointerY);
  if (centerIdx < 0) return null;

  const rectCache = new Map<number, RowVerticalRect | null>();
  const readRect = (idx: number): RowVerticalRect | null => {
    if (idx < 0 || idx >= rowCount) return null;
    if (!rectCache.has(idx)) rectCache.set(idx, getRect(idx));
    return rectCache.get(idx) ?? null;
  };

  let best: { axis: 'row'; index: number; pos: number; dist: number } | null = null;
  const check = (index: number, pos: number) => {
    const dist = Math.abs(pointerY - pos);
    if (dist <= thresholdPx && (!best || dist < best.dist)) {
      best = { axis: 'row', index, pos, dist };
    }
  };

  const lo = Math.max(0, centerIdx - 1);
  const hi = Math.min(rowCount - 1, centerIdx + 1);
  for (let i = lo; i <= hi; i++) {
    const cur = readRect(i);
    if (!cur) continue;
    if (i === 0) {
      check(0, cur.top);
    } else {
      const prev = readRect(i - 1);
      if (prev) check(i, (prev.bottom + cur.top) / 2);
    }
    if (i === rowCount - 1) {
      check(rowCount, cur.bottom);
    } else {
      const next = readRect(i + 1);
      if (next) check(i + 1, (cur.bottom + next.top) / 2);
    }
  }
  return best;
}

/**
 * O(1)/O(log N) equivalent of `resolveInsertTarget` that avoids reading
 * `getBoundingClientRect()` on every row of a large table.
 */
export function resolveInsertTargetFast(
  pointer: { x: number; y: number },
  table: { left: number; right: number; top: number; bottom: number; headerBottom: number },
  rowCount: number,
  getRowRect: (idx: number) => RowVerticalRect | null,
  hoveredRowIdx: number | null,
  getColRects: () => Array<{ left: number; right: number }>,
  thresholdPx = 10
): { axis: 'row' | 'col'; index: number; pos: number } | null {
  if (
    pointer.x < table.left - 32 ||
    pointer.x > table.right + 28 ||
    pointer.y < table.top - 28 ||
    pointer.y > table.bottom + 12
  ) {
    return null;
  }

  const rowEdgeSide = getRowInsertEdgeSide(pointer.x, table.left, table.right);
  let best: { axis: 'row' | 'col'; index: number; pos: number; dist: number } | null = rowEdgeSide
    ? findNearestRowBorderFast(rowCount, getRowRect, pointer.y, hoveredRowIdx, thresholdPx)
    : null;

  // Columns can only be inserted when the pointer is in/above the header row.
  if (pointer.y <= table.headerBottom) {
    const colRects = getColRects();
    const checkCol = (index: number, pos: number) => {
      const dist = Math.abs(pointer.x - pos);
      if (dist <= thresholdPx && (!best || dist < best.dist)) {
        best = { axis: 'col', index, pos, dist };
      }
    };
    if (colRects.length > 0) {
      checkCol(0, colRects[0].left);
      for (let i = 1; i < colRects.length; i++) {
        checkCol(i, (colRects[i - 1].right + colRects[i].left) / 2);
      }
      checkCol(colRects.length, colRects[colRects.length - 1].right);
    }
  }

  return best ? { axis: best.axis, index: best.index, pos: best.pos } : null;
}

/** Lights up one column's right edge while its resize line is hovered or dragged (O(1) on large tables). */
export function setColumnEdgeHot(table: HTMLElement, colIdx: number, hot: boolean): void {
  const th = table.querySelector(`thead tr`)?.children[colIdx] as HTMLElement | undefined;
  if (th) th.classList.toggle('sb-col-edge-hot', hot);
  const wrap = table.parentElement;
  if (!wrap) return;
  let guide = wrap.querySelector(':scope > .sb-col-edge-guide') as HTMLElement | null;
  if (!hot || !th) {
    if (guide) guide.style.display = 'none';
    return;
  }
  if (!guide) {
    guide = document.createElement('div');
    guide.className = 'sb-col-edge-guide';
    guide.setAttribute('aria-hidden', 'true');
    wrap.appendChild(guide);
  }
  const wrapRect = wrap.getBoundingClientRect();
  const thRect = th.getBoundingClientRect();
  const left = Math.round(thRect.right - wrapRect.left + wrap.scrollLeft - 2);
  guide.style.display = 'block';
  guide.style.left = `${left}px`;
  guide.style.height = `${table.offsetHeight}px`;
}

export interface TableMenuPosition {
  top: number;
  left: number;
  flipped: boolean;
}

/**
 * Computes coordinates for a table row/column context menu relative to its
 * container, flipping upward when opening downward would overflow the viewport.
 */
export function computeTableMenuPosition(
  anchorRect: { top: number; bottom: number; left: number },
  containerRect: { top: number; left: number; width: number },
  menuSize: { width: number; height: number },
  viewportHeight: number,
  margin = 8
): TableMenuPosition {
  const gap = 4;
  const belowViewportTop = anchorRect.bottom + gap;
  const fitsBelow = belowViewportTop + menuSize.height <= viewportHeight - margin;
  const aboveViewportTop = anchorRect.top - menuSize.height - gap;
  const fitsAbove = aboveViewportTop >= margin;
  const flipped = !fitsBelow && (fitsAbove || anchorRect.top > viewportHeight - anchorRect.bottom);
  const viewportTop = flipped ? Math.max(margin, aboveViewportTop) : belowViewportTop;
  const top = Math.round(viewportTop - containerRect.top);
  const rawLeft = anchorRect.left - containerRect.left;
  const left = Math.round(Math.max(0, Math.min(Math.max(0, containerRect.width - menuSize.width), rawLeft)));
  return { top, left, flipped };
}

/** Reorders existing child nodes using atomic `moveBefore` when available, falling back to `append`. */
export function reorderDomNodes(container: Element, orderedNodes: Element[]): void {
  const hasMoveBefore = typeof Element !== 'undefined' && Object.hasOwn(Element.prototype, 'moveBefore');
  const moveBefore = hasMoveBefore
    ? (container as Element & { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore
    : undefined;
  for (const node of orderedNodes) {
    if (typeof moveBefore === 'function') {
      moveBefore.call(container, node, null);
    } else {
      container.append(node);
    }
  }
}
