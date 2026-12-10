import { parseSpecBlocks, serializeTableMarkdown, type SpecBlock } from '../markdown/parser.ts';
import { caretRangeNearPoint } from './caretFromPoint.ts';
import { renderInlineMarkdown } from '../markdown/renderer.ts';
import { inlineNodeToMarkdown, parseTsvClipboard } from '../markdown/richSerializer.ts';
import {
  convertClipboardToMarkdown,
  extractClipboardImages,
  type ClipboardImagePayload,
} from '../markdown/clipboardToMarkdown.ts';
import {
  renderTableCellHtml,
  serializeTableCellHtml,
} from '../markdown/tableCells.ts';
import {
  applyInlineFormat,
  createEditorToolbar,
  openLinkPopover,
  positionFloatingToolbar,
  untrackFloatingToolbar,
  type EditorHandle,
} from './blockEditor.ts';
import { iconSvg } from './icons.ts';
import { closeActiveMoveMenu } from './leftMoveTab.ts';
import { convertTypedListMarker, handleEditorFormattingShortcut, handleListIndentKeyDown } from './richEditHelpers.ts';
import {
  applyTsvMatrix,
  cellsInRect,
  clampPos,
  clearRect,
  computeColHandlePosition,
  computeInsertLayout,
  computeTableMenuPosition,
  createInsertHoverStrips,
  makeInsertLineClickable,
  computeRowHandlePosition,
  setColumnEdgeHot,
  normalizeRect,
  rangeIndices,
  rectCellCount,
  rectToTsv,
  removeIndices,
  resolveInsertTargetFast,
  selectionToCsv,
  selectionToMarkdown,
  toggleIndex,
  type CellPos,
  type CellRect,
} from './tableSelection.ts';

export interface TableEditorCallbacks {
  onSave: (
    md: string,
    colWidths?: number[],
    freezeConfig?: { freezeCols: number; freezeRows: number }
  ) => void;
  onCancel: () => void;
  onCopyTsv: (tsv: string, label: string) => void;
  onDelete?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  toolbarHost?: HTMLElement;
  onWidthsChange?: (colWidths: number[]) => void;
  onPasteImage?: (image: ClipboardImagePayload, alt: string) => Promise<string | null>;
  onPasteWarning?: (message: string) => void;
}

const SVG_ATTRS =
  'width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICON_MORE_VERT = `<svg ${SVG_ATTRS}><circle cx="8" cy="3.5" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="12.5" r="1" fill="currentColor" stroke="none"/></svg>`;
const ICON_PLUS = `<svg ${SVG_ATTRS}><path d="M8 3.5v9"/><path d="M3.5 8h9"/></svg>`;
const ICON_COPY = `<svg ${SVG_ATTRS}><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1"/><path d="M10.5 3H4a1 1 0 0 0-1 1v6.5"/></svg>`;
const ICON_TRASH = `<svg ${SVG_ATTRS}><path d="M3 4.5h10"/><path d="M6 4.5V3h4v1.5"/><path d="M4.5 4.5l.7 8.2a1 1 0 0 0 1 .8h3.6a1 1 0 0 0 1-.8l.7-8.2"/></svg>`;
const ICON_PIN = iconSvg('pin', 14);

/**
 * Finds the nearest row or column border to `pointer` within `thresholdPx`.
 * Returns `index` in `0..rowRects.length` for rows or `0..colRects.length` for columns.
 */
export function findNearestTableBorder(
  pointer: { x: number; y: number },
  rowRects: Array<{ top: number; bottom: number }>,
  colRects: Array<{ left: number; right: number }>,
  thresholdPx = 10
): { axis: 'row' | 'col'; index: number; pos: number } | null {
  let best: { axis: 'row' | 'col'; index: number; pos: number } | null = null;
  let bestDist = Infinity;

  const check = (axis: 'row' | 'col', index: number, pos: number, coord: number) => {
    const dist = Math.abs(coord - pos);
    if (dist <= thresholdPx && dist < bestDist) {
      bestDist = dist;
      best = { axis, index, pos };
    }
  };

  if (rowRects.length > 0) {
    check('row', 0, rowRects[0].top, pointer.y);
    for (let i = 1; i < rowRects.length; i++) {
      check('row', i, (rowRects[i - 1].bottom + rowRects[i].top) / 2, pointer.y);
    }
    check('row', rowRects.length, rowRects[rowRects.length - 1].bottom, pointer.y);
  }

  if (colRects.length > 0) {
    check('col', 0, colRects[0].left, pointer.x);
    for (let i = 1; i < colRects.length; i++) {
      check('col', i, (colRects[i - 1].right + colRects[i].left) / 2, pointer.x);
    }
    check('col', colRects.length, colRects[colRects.length - 1].right, pointer.x);
  }

  return best;
}

/**
 * Which border (if any) the pointer is offering to insert at. Rows: near a row border anywhere along
 * the table. Columns: only in the header row or the strip above it, so body cells keep the border for
 * resizing. Same rule in the page view and the editor.
 */
export function resolveInsertTarget(
  pointer: { x: number; y: number },
  table: { left: number; right: number; top: number; bottom: number; headerBottom: number },
  rowRects: Array<{ top: number; bottom: number }>,
  colRects: Array<{ left: number; right: number }>
): { axis: 'row' | 'col'; index: number; pos: number } | null {
  if (
    pointer.x < table.left - 32 ||
    pointer.x > table.right + 12 ||
    pointer.y < table.top - 28 ||
    pointer.y > table.bottom + 12
  ) {
    return null;
  }
  const hit = findNearestTableBorder(pointer, rowRects, colRects, 10);
  if (!hit) return null;
  if (hit.axis === 'col' && pointer.y > table.headerBottom) return null;
  return hit;
}

/**
 * Removes completely blank rows (all cells empty or whitespace-only) when committing a table,
 * keeping at least one row when every row is blank so the Markdown table stays valid.
 */
export function pruneBlankTableRows(rows: readonly string[][]): string[][] {
  if (rows.length <= 1) return rows.map((r) => [...r]);
  const nonBlank = rows.filter((row) =>
    row.some((cell) => cell.replace(/\u00a0/g, ' ').trim() !== '')
  );
  if (nonBlank.length > 0) return nonBlank.map((r) => [...r]);
  return [[...rows[0]]];
}

export function mountTableEditor(
  blockEl: HTMLElement,
  block: SpecBlock,
  callbacks: TableEditorCallbacks,
  initialCell?: { row: number; col: number; x?: number; y?: number },
  initialColWidths?: number[]
): EditorHandle {
  blockEl.innerHTML = '';
  blockEl.classList.add('sb-editing');

  const initialHeaders = [...(block.table?.headers ?? ['Col 1', 'Col 2'])];
  const initialAlignments = [...(block.table?.alignments ?? initialHeaders.map(() => 'left' as const))];
  const initialRows = (block.table?.rows ?? [['', '']]).map((r) => [...r]);
  // Out-of-range freeze values in the file are clamped here, never rewritten by this alone.
  const initialFreezeCols = Math.max(1, Math.min(block.table?.freezeCols ?? 1, initialHeaders.length));
  const initialFreezeRows = Math.max(1, Math.min(block.table?.freezeRows ?? 1, initialRows.length + 1));
  let freezeCols = initialFreezeCols;
  let freezeRows = initialFreezeRows;
  const initialSerializedMd = serializeTableMarkdown(initialHeaders, initialAlignments, initialRows);

  let headers = initialHeaders;
  let alignments = initialAlignments;
  let rows = initialRows;
  const normalizedInitialWidths = initialColWidths?.length
    ? headers.map((_, i) => {
        const w = initialColWidths[i];
        return Number.isFinite(w) && w > 0 ? Math.round(w) : 140;
      })
    : [];
  let hasColWidths = normalizedInitialWidths.length > 0;
  let colWidths: number[] = [...normalizedInitialWidths];
  let activeResizeCleanup: (() => void) | null = null;
  let activeRowIdx: number | null = null;
  let activeColIdx: number | null = null;
  // `sel` holds the selected row (or column) indices, ascending; `idx` is the last one clicked.
  let menuState: { kind: 'row' | 'col'; idx: number; sel: number[] } | null = null;
  // Anchor for Shift+click ranges on row/column handles.
  let handleAnchor: { kind: 'row' | 'col'; idx: number } | null = null;
  // Cell selection in grid coordinates (row 0 is the header row).
  let activeCell: CellPos | null = null;
  let rangeEnd: CellPos | null = null;
  let editingCell: HTMLElement | null = null;
  let dragSelecting = false;
  let pendingClickEdit: { cell: HTMLElement; pos: CellPos; x: number; y: number } | null = null;
  let hideHandlesTimer: ReturnType<typeof setTimeout> | null = null;
  let activeInsertMarker: { axis: 'row' | 'col'; index: number; pos: number } | null = null;
  let isCurrentlyDirty = false;
  let cleanedUp = false;

  const wrap = document.createElement('div');
  wrap.className = 'sb-table-editor';
  wrap.style.position = 'relative';

  const toolbar = createEditorToolbar('', blockEl, callbacks.toolbarHost);

  const gridWrap = document.createElement('div');
  gridWrap.className = 'spec-table-wrap sb-table-grid-wrap';
  gridWrap.tabIndex = 0;
  gridWrap.setAttribute('role', 'region');
  gridWrap.setAttribute('aria-label', 'Edit specification table');
  gridWrap.setAttribute('data-freeze-cols', String(freezeCols));
  gridWrap.setAttribute('data-freeze-rows', String(freezeRows));

  const rowHandleBtn = document.createElement('button');
  rowHandleBtn.type = 'button';
  rowHandleBtn.className = 'sb-row-handle-btn';
  rowHandleBtn.setAttribute('aria-label', 'Row actions');
  rowHandleBtn.title = 'Row actions';
  rowHandleBtn.innerHTML = ICON_MORE_VERT;
  rowHandleBtn.style.position = 'absolute';
  rowHandleBtn.style.display = 'none';

  const colHandleBtn = document.createElement('button');
  colHandleBtn.type = 'button';
  colHandleBtn.className = 'sb-col-handle-btn';
  colHandleBtn.setAttribute('aria-label', 'Column actions');
  colHandleBtn.title = 'Column actions';
  colHandleBtn.innerHTML = iconSvg('more', 14);
  colHandleBtn.style.position = 'absolute';
  colHandleBtn.style.display = 'none';

  const insertMarkerBtn = document.createElement('button');
  insertMarkerBtn.type = 'button';
  insertMarkerBtn.className = 'sb-table-insert-marker';
  insertMarkerBtn.setAttribute('aria-label', 'Insert row or column');
  insertMarkerBtn.title = 'Insert';
  insertMarkerBtn.innerHTML = ICON_PLUS;
  insertMarkerBtn.style.position = 'absolute';
  insertMarkerBtn.style.display = 'none';
  insertMarkerBtn.style.transform = 'translate(-50%, -50%)';

  const insertLineEl = document.createElement('div');
  insertLineEl.className = 'sb-table-insert-line';
  insertLineEl.setAttribute('aria-hidden', 'true');
  insertLineEl.style.display = 'none';

  const ctxMenu = document.createElement('div');
  ctxMenu.className = 'sb-table-ctx-menu';
  ctxMenu.setAttribute('role', 'menu');
  ctxMenu.style.position = 'absolute';
  ctxMenu.style.display = 'none';

  wrap.append(gridWrap, ...createInsertHoverStrips(true), rowHandleBtn, colHandleBtn, insertLineEl, insertMarkerBtn, ctxMenu);
  makeInsertLineClickable(insertLineEl, insertMarkerBtn);
  blockEl.appendChild(wrap);
  requestAnimationFrame(() => positionFloatingToolbar(toolbar, gridWrap));

  const haveWidthsChanged = () => {
    if (!hasColWidths) return false;
    if (colWidths.length !== normalizedInitialWidths.length) return true;
    return colWidths.some((w, i) => w !== normalizedInitialWidths[i]);
  };

  const haveFreezeChanged = () =>
    freezeCols !== initialFreezeCols || freezeRows !== initialFreezeRows;

  const notifyDirty = (dirty: boolean) => {
    if (dirty !== isCurrentlyDirty) {
      isCurrentlyDirty = dirty;
      callbacks.onDirtyChange?.(dirty);
    }
  };

  const syncCellToState = (cell: HTMLElement | null) => {
    if (!cell) return;
    const rowIdx = Number(cell.dataset.row);
    const colIdx = Number(cell.dataset.col);
    if (!Number.isInteger(rowIdx) || !Number.isInteger(colIdx) || colIdx < 0) return;
    const serialized = serializeTableCellHtml(cell, inlineNodeToMarkdown);
    if (rowIdx === -1) {
      if (colIdx < headers.length) headers[colIdx] = serialized;
    } else if (rowIdx >= 0 && rowIdx < rows.length && colIdx < rows[rowIdx].length) {
      rows[rowIdx][colIdx] = serialized;
    }
  };

  const syncEditingCell = () => {
    syncCellToState(editingCell);
  };

  const syncStateFromDom = () => {
    const table = gridWrap.querySelector('table');
    if (!table) return;
    const thCells = Array.from(table.querySelectorAll('thead th .sb-cell-editable'));
    if (thCells.length > 0) {
      headers = thCells.map((el) => serializeTableCellHtml(el as HTMLElement, inlineNodeToMarkdown));
    }
    const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
    rows = bodyRows.map((tr) =>
      Array.from(tr.querySelectorAll('td .sb-cell-editable')).map((el) =>
        serializeTableCellHtml(el as HTMLElement, inlineNodeToMarkdown)
      )
    );
  };

  const checkDirty = (fullDomSync = false) => {
    if (fullDomSync) syncStateFromDom();
    else syncEditingCell();
    const md = serializeTableMarkdown(headers, alignments, rows);
    notifyDirty(md !== initialSerializedMd || haveFreezeChanged());
  };

  let freezeColOffsets: number[] = [];

  const applyEditStickyOffsets = () => {
    gridWrap.setAttribute('data-freeze-cols', String(freezeCols));
    gridWrap.setAttribute('data-freeze-rows', String(freezeRows));
    const table = gridWrap.querySelector('table');
    if (!table) return;
    const headerCells = Array.from(table.querySelectorAll('thead th')) as HTMLElement[];
    const offsets: number[] = [];
    let acc = 0;
    for (let i = 0; i < freezeCols && i < headerCells.length; i++) {
      offsets.push(acc);
      const w = headerCells[i].getBoundingClientRect().width || colWidths[i] || headerCells[i].offsetWidth || 0;
      acc += w;
    }
    freezeColOffsets = offsets;
    table.querySelectorAll('tr').forEach((tr) => {
      for (let i = 0; i < tr.children.length; i++) {
        const cell = tr.children[i] as HTMLElement;
        if (i < freezeCols) {
          cell.classList.add('freeze-col');
          cell.dataset.freezeIdx = String(i);
          cell.style.left = `${offsets[i] ?? 0}px`;
        } else if (cell.classList.contains('freeze-col')) {
          cell.classList.remove('freeze-col');
          delete cell.dataset.freezeIdx;
          cell.style.left = '';
        }
      }
    });
  };

  const clearTableSelectionHighlight = () => {
    gridWrap
      .querySelectorAll('.sb-table-col-selected, .sb-table-row-selected')
      .forEach((el) => el.classList.remove('sb-table-col-selected', 'sb-table-row-selected'));
  };

  const cellAt = (pos: CellPos) =>
    gridWrap.querySelector(
      `.sb-cell-editable[data-row="${pos.row - 1}"][data-col="${pos.col}"]`
    ) as HTMLElement | null;

  const gridRowCount = () => rows.length + 1;

  const currentRect = (): CellRect | null =>
    activeCell ? normalizeRect(activeCell, rangeEnd ?? activeCell) : null;

  const renderSelection = () => {
    gridWrap
      .querySelectorAll('.sb-cell-active, .sb-table-cell-selected')
      .forEach((el) => el.classList.remove('sb-cell-active', 'sb-table-cell-selected'));
    const rect = currentRect();
    if (!rect) return;
    if (rectCellCount(rect) > 1) {
      cellsInRect(rect).forEach((p) => cellAt(p)?.parentElement?.classList.add('sb-table-cell-selected'));
    }
    if (activeCell) cellAt(activeCell)?.parentElement?.classList.add('sb-cell-active');
  };

  const stopEdit = () => {
    if (!editingCell) return;
    const cell = editingCell;
    syncCellToState(cell);
    editingCell = null;
    cell.contentEditable = 'false';
    cell.parentElement?.classList.remove('sb-cell-editing');
    gridWrap.focus({ preventScroll: true });
    checkDirty();
  };

  const startEdit = (cell: HTMLElement, replace = false, point?: { x: number; y: number }) => {
    if (editingCell === cell) return;
    stopEdit();
    editingCell = cell;
    cell.contentEditable = 'true';
    cell.parentElement?.classList.add('sb-cell-editing');
    if (replace) cell.innerHTML = '';
    cell.focus({ preventScroll: true });
    const sel = window.getSelection();
    if (sel) {
      let range: Range | null = null;
      if (point && !replace) {
        range = caretRangeNearPoint(cell, point.x, point.y);
      }
      if (!range) {
        range = document.createRange();
        range.selectNodeContents(cell);
        range.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const clearCellSelection = () => {
    activeCell = null;
    rangeEnd = null;
    renderSelection();
  };

  const hideInsertMarker = () => {
    activeInsertMarker = null;
    insertMarkerBtn.style.display = 'none';
    insertLineEl.style.display = 'none';
    delete insertMarkerBtn.dataset.axis;
  };

  const cancelHideHandles = () => {
    if (hideHandlesTimer !== null) {
      clearTimeout(hideHandlesTimer);
      hideHandlesTimer = null;
    }
  };

  const hideHandles = () => {
    cancelHideHandles();
    rowHandleBtn.classList.remove('visible');
    colHandleBtn.classList.remove('visible');
    rowHandleBtn.style.display = 'none';
    colHandleBtn.style.display = 'none';
    hideInsertMarker();
  };

  const scheduleHideHandles = () => {
    if (menuState) {
      hideInsertMarker();
      return;
    }
    cancelHideHandles();
    hideHandlesTimer = setTimeout(() => {
      hideHandlesTimer = null;
      if (!menuState) hideHandles();
    }, 180);
  };

  const closeCtxMenu = () => {
    menuState = null;
    ctxMenu.style.display = 'none';
    ctxMenu.innerHTML = '';
    rowHandleBtn.setAttribute('aria-expanded', 'false');
    colHandleBtn.setAttribute('aria-expanded', 'false');
    handleAnchor = null;
    clearTableSelectionHighlight();
  };

  const positionRowHandle = (rowIdx: number) => {
    const tbody = gridWrap.querySelector('tbody');
    const tr = (tbody?.children[rowIdx] as HTMLElement | undefined) ?? null;
    if (!tr) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const trRect = tr.getBoundingClientRect();
    const gridRect = gridWrap.getBoundingClientRect();
    const pos = computeRowHandlePosition({
      trTop: trRect.top,
      trHeight: trRect.height,
      gridLeft: gridRect.left,
      wrapLeft: wrapRect.left,
      wrapTop: wrapRect.top,
    });
    rowHandleBtn.style.display = 'inline-flex';
    rowHandleBtn.classList.add('visible');
    rowHandleBtn.style.top = `${pos.top}px`;
    rowHandleBtn.style.left = `${pos.left}px`;
  };

  const positionColHandle = (colIdx: number) => {
    const th = gridWrap.querySelector(`thead th[data-col-idx="${colIdx}"]`) as HTMLElement | null;
    if (!th) {
      colHandleBtn.classList.remove('visible');
      colHandleBtn.style.display = 'none';
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const thRect = th.getBoundingClientRect();
    const gridRect = gridWrap.getBoundingClientRect();
    const pos = computeColHandlePosition({
      thLeft: thRect.left,
      thRight: thRect.right,
      thTop: thRect.top,
      thBottom: thRect.bottom,
      containerLeft: gridRect.left,
      containerRight: gridRect.right,
      wrapLeft: wrapRect.left,
      wrapTop: wrapRect.top,
    });
    if (!pos) {
      colHandleBtn.classList.remove('visible');
      colHandleBtn.style.display = 'none';
      return;
    }
    colHandleBtn.style.display = 'inline-flex';
    colHandleBtn.classList.add('visible');
    colHandleBtn.style.top = `${pos.top}px`;
    colHandleBtn.style.left = `${pos.left}px`;
  };

  const selectCell = (pos: CellPos, extend = false) => {
    const next = clampPos(pos, gridRowCount(), headers.length);
    if (extend && activeCell) {
      rangeEnd = next;
    } else {
      activeCell = next;
      rangeEnd = null;
    }
    renderSelection();
    const target = rangeEnd ?? next;
    cellAt(target)?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    activeColIdx = target.col;
    if (target.row === 0) {
      positionColHandle(target.col);
    } else if (menuState?.kind !== 'col') {
      colHandleBtn.classList.remove('visible');
      colHandleBtn.style.display = 'none';
    }
    if (target.row >= 1) {
      activeRowIdx = target.row - 1;
      positionRowHandle(target.row - 1);
    } else if (!menuState) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
    }
  };

  const buildBodyRow = (row: string[], rowIdx: number): HTMLTableRowElement => {
    const tr = document.createElement('tr');
    tr.dataset.rowIdx = String(rowIdx);

    headers.forEach((_, colIdx) => {
      const td = document.createElement('td');
      td.dataset.colIdx = String(colIdx);
      if (colIdx < freezeCols) {
        td.classList.add('freeze-col');
        td.dataset.freezeIdx = String(colIdx);
        td.style.left = `${freezeColOffsets[colIdx] ?? 0}px`;
      }
      const cell = document.createElement('div');
      cell.className = 'sb-cell-editable';
      cell.contentEditable = 'false';
      cell.dataset.row = String(rowIdx);
      cell.dataset.col = String(colIdx);
      cell.innerHTML = renderTableCellHtml(row[colIdx] ?? '', renderInlineMarkdown);
      td.appendChild(cell);
      tr.appendChild(td);
    });

    return tr;
  };

  const reindexBodyRows = (tbody: Element, fromIdx: number) => {
    const rowEls = tbody.children;
    for (let r = Math.max(0, fromIdx); r < rowEls.length; r++) {
      const tr = rowEls[r] as HTMLElement;
      tr.dataset.rowIdx = String(r);
      const cells = tr.children;
      for (let c = 0; c < cells.length; c++) {
        const editable = cells[c].firstElementChild as HTMLElement | null;
        if (editable) editable.dataset.row = String(r);
      }
    }
  };

  const renderGrid = (focusTarget?: { row: number; col: number }) => {
    closeCtxMenu();
    hideInsertMarker();
    editingCell = null;
    activeCell = null;
    rangeEnd = null;
    gridWrap.innerHTML = '';

    const table = document.createElement('table');
    table.className = 'sb-edit-table';

    let colgroup: HTMLTableColElement | null = null;
    if (hasColWidths && colWidths.length > 0) {
      table.style.tableLayout = 'fixed';
      const totalWidth = headers.reduce((sum, _, i) => {
        const w = colWidths[i];
        return sum + (w && w > 0 ? w : 140);
      }, 0);
      table.style.width = `${totalWidth}px`;
      colgroup = document.createElement('colgroup');
      headers.forEach((_, i) => {
        const col = document.createElement('col');
        const w = colWidths[i];
        if (w && w > 0) {
          col.style.width = `${w}px`;
          col.style.minWidth = `${w}px`;
        }
        colgroup!.appendChild(col);
      });
      table.appendChild(colgroup);
    }

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    let resizingColIdx: number | null = null;

    const startColumnResize = (colIdx: number, th: HTMLElement, startX: number) => {
      resizingColIdx = colIdx;
      const startWidth =
        th.getBoundingClientRect().width || th.offsetWidth || colWidths[colIdx] || 140;
      const thEls = Array.from(table.querySelectorAll('thead th')) as HTMLElement[];
      if (colWidths.length < headers.length) {
        colWidths = headers.map(
          (_, i) =>
            colWidths[i] ||
            Math.max(
              72,
              Math.round(thEls[i]?.getBoundingClientRect().width || thEls[i]?.offsetWidth || 140)
            )
        );
      }
      if (!hasColWidths) {
        hasColWidths = true;
        table.style.tableLayout = 'fixed';
        if (!colgroup) {
          colgroup = document.createElement('colgroup');
          colWidths.forEach((w) => {
            const col = document.createElement('col');
            col.style.width = `${w}px`;
            col.style.minWidth = `${w}px`;
            colgroup!.appendChild(col);
          });
          table.prepend(colgroup);
        }
      }

      const onMouseMove = (moveEv: MouseEvent) => {
        const nextWidth = Math.max(40, Math.round(startWidth + (moveEv.clientX - startX)));
        colWidths[colIdx] = nextWidth;
        th.style.width = `${nextWidth}px`;
        th.style.minWidth = `${nextWidth}px`;
        const colEl = colgroup?.children[colIdx] as HTMLElement | undefined;
        if (colEl) {
          colEl.style.width = `${nextWidth}px`;
          colEl.style.minWidth = `${nextWidth}px`;
        }
        const totalWidth = colWidths.reduce((sum, w) => sum + (w > 0 ? w : 140), 0);
        table.style.width = `${totalWidth}px`;
        if (colIdx < freezeCols - 1) applyEditStickyOffsets();
        setColumnEdgeHot(table, colIdx, true);
        if (activeColIdx === colIdx) positionColHandle(colIdx);
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        activeResizeCleanup = null;
        resizingColIdx = null;
        setColumnEdgeHot(table, colIdx, false);
        if (hasColWidths && colWidths.length > 0) {
          callbacks.onWidthsChange?.([...colWidths]);
        }
      };

      activeResizeCleanup?.();
      activeResizeCleanup = onMouseUp;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    };

    const buildResizeHandle = (colIdx: number, th: HTMLElement): HTMLElement => {
      const resizeHandle = document.createElement('span');
      resizeHandle.className = 'sb-col-resize-handle';
      resizeHandle.dataset.col = String(colIdx);
      resizeHandle.title = 'Drag to resize column';
      resizeHandle.addEventListener('mouseenter', () => setColumnEdgeHot(table, colIdx, true));
      resizeHandle.addEventListener('mouseleave', () => {
        if (resizingColIdx !== colIdx) setColumnEdgeHot(table, colIdx, false);
      });
      resizeHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startColumnResize(colIdx, th, e.clientX);
      });
      return resizeHandle;
    };

    headers.forEach((header, colIdx) => {
      const th = document.createElement('th');
      th.dataset.colIdx = String(colIdx);
      if (colIdx < freezeCols) {
        th.classList.add('freeze-col');
        th.dataset.freezeIdx = String(colIdx);
      } else {
        th.style.position = 'relative';
      }
      if (colWidths[colIdx] && colWidths[colIdx] > 0) {
        th.style.width = `${colWidths[colIdx]}px`;
        th.style.minWidth = `${colWidths[colIdx]}px`;
      }

      const cell = document.createElement('div');
      cell.className = 'sb-cell-editable';
      cell.contentEditable = 'false';
      cell.dataset.row = '-1';
      cell.dataset.col = String(colIdx);
      cell.innerHTML = renderTableCellHtml(header, renderInlineMarkdown);

      th.append(cell, buildResizeHandle(colIdx, th));
      headRow.appendChild(th);
    });

    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const frag = document.createDocumentFragment();
    rows.forEach((row, rowIdx) => {
      frag.appendChild(buildBodyRow(row, rowIdx));
    });
    tbody.appendChild(frag);
    table.appendChild(tbody);

    // Delegated right-edge column resize on body cells without per-cell handle nodes.
    let hoveredBodyEdgeCol: number | null = null;
    const findBodyEdgeCol = (e: MouseEvent): number | null => {
      const td = (e.target as HTMLElement).closest('tbody td') as HTMLTableCellElement | null;
      if (!td || !table.contains(td)) return null;
      const rect = td.getBoundingClientRect();
      return Math.abs(e.clientX - rect.right) <= 5 ? td.cellIndex : null;
    };
    table.addEventListener('mousemove', (e) => {
      if (resizingColIdx !== null) return;
      const col = findBodyEdgeCol(e);
      if (col !== hoveredBodyEdgeCol) {
        if (hoveredBodyEdgeCol !== null) setColumnEdgeHot(table, hoveredBodyEdgeCol, false);
        hoveredBodyEdgeCol = col;
        if (col !== null) {
          setColumnEdgeHot(table, col, true);
          table.style.cursor = 'col-resize';
        } else {
          table.style.cursor = '';
        }
      }
    });
    table.addEventListener('mouseleave', () => {
      if (hoveredBodyEdgeCol !== null && resizingColIdx === null) {
        setColumnEdgeHot(table, hoveredBodyEdgeCol, false);
        hoveredBodyEdgeCol = null;
        table.style.cursor = '';
      }
    });
    table.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const col = findBodyEdgeCol(e);
      if (col === null) return;
      const th = headRow.children[col] as HTMLElement | undefined;
      if (!th) return;
      e.preventDefault();
      e.stopPropagation();
      startColumnResize(col, th, e.clientX);
    });

    gridWrap.appendChild(table);
    applyEditStickyOffsets();
    requestAnimationFrame(() => applyEditStickyOffsets());

    if (focusTarget) {
      selectCell({ row: focusTarget.row + 1, col: focusTarget.col });
      gridWrap.focus({ preventScroll: true });
    }
  };

  renderGrid(initialCell);
  if (initialCell) {
    const startCell = cellAt({ row: initialCell.row + 1, col: initialCell.col });
    if (startCell) {
      startEdit(
        startCell,
        false,
        initialCell.x !== undefined && initialCell.y !== undefined ? { x: initialCell.x, y: initialCell.y } : undefined
      );
    }
  }

  const selSummary = (sel: number[]) => ({ lo: sel[0], hi: sel[sel.length - 1], n: sel.length });

  const openCtxMenu = (
    kind: 'row' | 'col',
    sel: number[],
    anchorBtn: HTMLElement,
    forceReopen = false
  ) => {
    const idx = sel[sel.length - 1];
    if (
      !forceReopen &&
      menuState &&
      menuState.kind === kind &&
      menuState.sel.length === 1 &&
      sel.length === 1 &&
      menuState.idx === idx
    ) {
      closeCtxMenu();
      return;
    }
    clearTableSelectionHighlight();
    clearCellSelection();
    menuState = { kind, idx, sel };
    const { lo, hi, n } = selSummary(sel);
    const deleteTableHtml = callbacks.onDelete
      ? `<div class="sb-ctx-sep" role="separator"></div>
        <button type="button" class="sb-ctx-item sb-ctx-danger" data-menu-act="table-del">${ICON_TRASH}<span>Delete table</span></button>`
      : '';
    if (kind === 'row') {
      rowHandleBtn.setAttribute('aria-expanded', 'true');
      colHandleBtn.setAttribute('aria-expanded', 'false');
      sel.forEach((i) =>
        gridWrap.querySelector(`tbody tr[data-row-idx="${i}"]`)?.classList.add('sb-table-row-selected')
      );
      const targetFreezeRows = hi + 2;
      const freezeBtnHtml =
        freezeRows !== targetFreezeRows
          ? `<button type="button" class="sb-ctx-item" data-menu-act="row-freeze">${ICON_PIN}<span>Freeze up to row ${hi + 1}</span></button>`
          : '';
      const unfreezeBtnHtml =
        freezeRows > 1
          ? `<button type="button" class="sb-ctx-item" data-menu-act="row-unfreeze">${ICON_PIN}<span>Unfreeze rows</span></button>`
          : '';
      ctxMenu.innerHTML = `
        <button type="button" class="sb-ctx-item" data-menu-act="row-insert-above">${ICON_PLUS}<span>Insert Above</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="row-insert-below">${ICON_PLUS}<span>Insert Below</span></button>
        ${freezeBtnHtml}
        ${unfreezeBtnHtml}
        <button type="button" class="sb-ctx-item" data-menu-act="copy-csv">${ICON_COPY}<span>Copy as CSV</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="copy-md">${ICON_COPY}<span>Copy as Markdown</span></button>
        <button type="button" class="sb-ctx-item sb-ctx-danger" data-menu-act="row-del" ${rows.length - n < 1 ? 'disabled' : ''}>${ICON_TRASH}<span>${n > 1 ? `Delete ${n} Rows` : 'Delete Row'}</span></button>
      `;
    } else {
      colHandleBtn.setAttribute('aria-expanded', 'true');
      rowHandleBtn.setAttribute('aria-expanded', 'false');
      sel.forEach((i) =>
        gridWrap
          .querySelectorAll(`thead th[data-col-idx="${i}"], tbody td[data-col-idx="${i}"]`)
          .forEach((cell) => cell.classList.add('sb-table-col-selected'))
      );
      const targetFreezeCols = hi + 1;
      const freezeBtnHtml =
        freezeCols !== targetFreezeCols
          ? `<button type="button" class="sb-ctx-item" data-menu-act="col-freeze">${ICON_PIN}<span>Freeze up to col ${targetFreezeCols}</span></button>`
          : '';
      const unfreezeBtnHtml =
        freezeCols > 1
          ? `<button type="button" class="sb-ctx-item" data-menu-act="col-unfreeze">${ICON_PIN}<span>Unfreeze columns</span></button>`
          : '';
      ctxMenu.innerHTML = `
        <button type="button" class="sb-ctx-item" data-menu-act="col-insert-left">${ICON_PLUS}<span>Insert Left</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="col-insert-right">${ICON_PLUS}<span>Insert Right</span></button>
        ${freezeBtnHtml}
        ${unfreezeBtnHtml}
        <button type="button" class="sb-ctx-item" data-menu-act="copy-csv">${ICON_COPY}<span>Copy as CSV</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="copy-md">${ICON_COPY}<span>Copy as Markdown</span></button>
        <button type="button" class="sb-ctx-item sb-ctx-danger" data-menu-act="col-del" ${headers.length - n < 1 ? 'disabled' : ''}>${ICON_TRASH}<span>${n > 1 ? `Delete ${n} Cols` : 'Delete Col'}</span></button>
        ${deleteTableHtml}
      `;
    }

    ctxMenu.style.display = 'block';
    const wrapRect = wrap.getBoundingClientRect();
    const btnRect = anchorBtn.getBoundingClientRect();
    const pos = computeTableMenuPosition(
      btnRect,
      { top: wrapRect.top, left: wrapRect.left, width: wrap.clientWidth },
      { width: ctxMenu.offsetWidth || 180, height: ctxMenu.offsetHeight || 200 },
      window.innerHeight || 720
    );
    ctxMenu.classList.toggle('is-open-up', pos.flipped);
    ctxMenu.style.top = `${pos.top}px`;
    ctxMenu.style.left = `${pos.left}px`;
  };

  rowHandleBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  colHandleBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  ctxMenu.addEventListener('mousedown', (e) => {
    e.stopPropagation();
  });

  // Plain click selects one; Shift+click selects a contiguous range from the anchor;
  // Ctrl/Cmd+click toggles one. The menu then acts on the whole selection.
  const onHandleClick = (kind: 'row' | 'col', idx: number, btn: HTMLElement, e: MouseEvent) => {
    const prev = menuState?.kind === kind ? menuState.sel : [];
    if (e.shiftKey) {
      const from = handleAnchor?.kind === kind ? handleAnchor.idx : (prev[0] ?? idx);
      handleAnchor = { kind, idx: from };
      openCtxMenu(kind, rangeIndices(from, idx), btn, true);
    } else if (e.ctrlKey || e.metaKey) {
      const next = toggleIndex(prev, idx);
      handleAnchor = { kind, idx };
      if (next.length === 0) closeCtxMenu();
      else openCtxMenu(kind, next, btn, true);
    } else {
      handleAnchor = { kind, idx };
      openCtxMenu(kind, [idx], btn);
    }
  };

  rowHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeRowIdx !== null && activeRowIdx >= 0 && activeRowIdx < rows.length) {
      onHandleClick('row', activeRowIdx, rowHandleBtn, e);
    }
  });

  colHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeColIdx !== null && activeColIdx >= 0 && activeColIdx < headers.length) {
      onHandleClick('col', activeColIdx, colHandleBtn, e);
    }
  });

  const insertRowAt = (insertIdx: number, focusCol = 0) => {
    const idx = Math.max(0, Math.min(rows.length, insertIdx));
    const blankRow = headers.map(() => '');
    rows.splice(idx, 0, blankRow);
    const tbody = gridWrap.querySelector('tbody');
    if (!tbody) {
      renderGrid({ row: idx, col: focusCol });
      checkDirty();
      return;
    }
    closeCtxMenu();
    hideInsertMarker();
    if (editingCell) {
      syncCellToState(editingCell);
      editingCell.contentEditable = 'false';
      editingCell.parentElement?.classList.remove('sb-cell-editing');
      editingCell = null;
    }
    const newTr = buildBodyRow(blankRow, idx);
    tbody.insertBefore(newTr, tbody.children[idx] ?? null);
    reindexBodyRows(tbody, idx + 1);
    selectCell({ row: idx + 1, col: focusCol });
    gridWrap.focus({ preventScroll: true });
    checkDirty();
  };

  const deleteRowsAt = (indices: number[], focusRow: number, focusCol: number) => {
    rows = removeIndices(rows, indices);
    freezeRows = Math.max(1, Math.min(freezeRows, rows.length + 1));
    const tbody = gridWrap.querySelector('tbody');
    if (!tbody) {
      renderGrid({ row: focusRow, col: focusCol });
      checkDirty();
      return;
    }
    closeCtxMenu();
    hideInsertMarker();
    if (editingCell) {
      syncCellToState(editingCell);
      editingCell.contentEditable = 'false';
      editingCell.parentElement?.classList.remove('sb-cell-editing');
      editingCell = null;
    }
    const sortedDesc = [...new Set(indices)].sort((a, b) => b - a);
    let minRemoved = tbody.children.length;
    for (const rIdx of sortedDesc) {
      const tr = tbody.children[rIdx];
      if (tr) {
        tr.remove();
        if (rIdx < minRemoved) minRemoved = rIdx;
      }
    }
    reindexBodyRows(tbody, minRemoved);
    gridWrap.setAttribute('data-freeze-rows', String(freezeRows));
    selectCell({ row: focusRow + 1, col: focusCol });
    gridWrap.focus({ preventScroll: true });
    checkDirty();
  };

  const insertColAt = (insertIdx: number, focusRow = -1) => {
    const idx = Math.max(0, Math.min(headers.length, insertIdx));
    headers.splice(idx, 0, `Col ${headers.length + 1}`);
    alignments.splice(idx, 0, 'left');
    if (hasColWidths) colWidths.splice(idx, 0, 140);
    rows.forEach((r) => r.splice(idx, 0, ''));
    renderGrid({ row: focusRow, col: idx });
    checkDirty();
  };

  const onInsertMarkerMouseDown = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const onInsertMarkerClick = (e: MouseEvent) => {
    e.stopPropagation();
    if (!activeInsertMarker) return;
    const hit = activeInsertMarker;
    syncEditingCell();
    if (hit.axis === 'row') {
      const activeCol = Math.max(0, Math.min(headers.length - 1, activeCell?.col ?? activeColIdx ?? 0));
      insertRowAt(hit.index, activeCol);
    } else {
      insertColAt(hit.index, -1);
    }
  };

  insertMarkerBtn.addEventListener('mousedown', onInsertMarkerMouseDown);
  insertMarkerBtn.addEventListener('click', onInsertMarkerClick);

  ctxMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-menu-act]') as HTMLButtonElement | null;
    if (!btn || btn.disabled || !menuState) return;
    const act = btn.dataset.menuAct;
    const sel = menuState.sel;
    const { lo, hi, n } = selSummary(sel);
    const activeCol = Math.max(0, Math.min(headers.length - 1, activeCell?.col ?? activeColIdx ?? 0));
    syncEditingCell();

    if (act === 'copy-csv' || act === 'copy-md') {
      const kind = menuState.kind;
      const text =
        act === 'copy-csv'
          ? selectionToCsv(kind, sel, headers, rows)
          : selectionToMarkdown(kind, sel, headers, alignments, rows);
      const what =
        kind === 'row'
          ? n > 1 ? `${n} rows` : `Row ${lo + 1}`
          : n > 1 ? `${n} columns` : `Column ${headers[lo] || lo + 1}`;
      callbacks.onCopyTsv(text, `${what} as ${act === 'copy-csv' ? 'CSV' : 'Markdown'}`);
      closeCtxMenu();
    } else if (act === 'row-insert-above') {
      insertRowAt(lo, activeCol);
    } else if (act === 'row-insert-below') {
      insertRowAt(hi + 1, activeCol);
    } else if (act === 'row-freeze') {
      freezeRows = hi + 2;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'row-unfreeze') {
      freezeRows = 1;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'row-del' && rows.length - n >= 1) {
      deleteRowsAt(sel, Math.min(lo, rows.length - n - 1), activeCol);
    } else if (act === 'col-insert-left') {
      insertColAt(lo, -1);
    } else if (act === 'col-insert-right') {
      insertColAt(hi + 1, -1);
    } else if (act === 'col-freeze') {
      freezeCols = hi + 1;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'col-unfreeze') {
      freezeCols = 1;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'col-del' && headers.length - n >= 1) {
      headers = removeIndices(headers, sel);
      alignments = removeIndices(alignments, sel);
      if (hasColWidths && colWidths.length > lo) colWidths = removeIndices(colWidths, sel);
      rows = rows.map((r) => removeIndices(r, sel));
      freezeCols = Math.max(1, Math.min(freezeCols, headers.length));
      renderGrid({ row: -1, col: Math.min(lo, headers.length - 1) });
      checkDirty();
    } else if (act === 'table-del') {
      closeCtxMenu();
      cleanup();
      callbacks.onDelete?.();
    }
  });

  const hideColHandle = () => {
    colHandleBtn.classList.remove('visible');
    colHandleBtn.style.display = 'none';
  };

  const onWrapMouseMove = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    // Keep the insert button in place while the pointer is on it (its hit area reaches past the border band).
    if (target.closest('.sb-table-insert-marker')) return;
    if (target.closest('.sb-col-resize-handle')) {
      hideInsertMarker();
      return;
    }
    if (target.closest('.sb-col-handle-btn, .sb-row-handle-btn, .sb-table-ctx-menu')) {
      cancelHideHandles();
      hideInsertMarker();
      return;
    }
    const tr = target.closest('tbody tr') as HTMLTableRowElement | null;
    const headCell = target.closest('thead th') as HTMLElement | null;
    let hoveredRowIdx: number | null = null;
    if (tr && tr.dataset.rowIdx !== undefined) {
      cancelHideHandles();
      hoveredRowIdx = Number(tr.dataset.rowIdx);
      activeRowIdx = hoveredRowIdx;
      positionRowHandle(activeRowIdx);
      if (menuState?.kind !== 'col') hideColHandle();
    } else if (headCell && headCell.dataset.colIdx !== undefined) {
      cancelHideHandles();
      activeColIdx = Number(headCell.dataset.colIdx);
      positionColHandle(activeColIdx);
      if (!menuState) {
        rowHandleBtn.classList.remove('visible');
        rowHandleBtn.style.display = 'none';
      }
    } else if (!menuState) {
      scheduleHideHandles();
    }

    if (menuState || dragSelecting) {
      hideInsertMarker();
      return;
    }
    const table = gridWrap.querySelector('table') as HTMLTableElement | null;
    if (!table) {
      hideInsertMarker();
      return;
    }
    const tbody = table.querySelector('tbody');
    const thead = table.querySelector('thead');
    const tableRect = table.getBoundingClientRect();
    const gridRect = gridWrap.getBoundingClientRect();
    const headerBottom = thead?.getBoundingClientRect().bottom ?? tableRect.top;
    const bodyRows = tbody?.children;
    const hit = resolveInsertTargetFast(
      { x: e.clientX, y: e.clientY },
      { left: tableRect.left, right: tableRect.right, top: tableRect.top, bottom: tableRect.bottom, headerBottom },
      bodyRows ? bodyRows.length : 0,
      (idx) => {
        const rowEl = bodyRows?.[idx] as HTMLElement | undefined;
        if (!rowEl) return null;
        const r = rowEl.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      },
      hoveredRowIdx,
      () =>
        Array.from(thead?.querySelectorAll('th') ?? []).map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right };
        })
    );
    if (!hit || (hit.axis === 'col' && (hit.pos < gridRect.left - 4 || hit.pos > gridRect.right + 4))) {
      hideInsertMarker();
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const layout = computeInsertLayout({
      axis: hit.axis,
      pos: hit.pos,
      tableTop: tableRect.top,
      tableBottom: tableRect.bottom,
      gridLeft: gridRect.left,
      gridRight: Math.min(tableRect.right, gridRect.right),
      wrapLeft: wrapRect.left,
      wrapTop: wrapRect.top,
    });
    activeInsertMarker = hit;
    insertMarkerBtn.dataset.axis = hit.axis;
    insertLineEl.dataset.axis = hit.axis;
    insertMarkerBtn.setAttribute('aria-label', hit.axis === 'row' ? 'Insert row' : 'Insert column');
    insertMarkerBtn.title = hit.axis === 'row' ? 'Insert row' : 'Insert column';
    insertMarkerBtn.style.display = 'inline-flex';
    insertMarkerBtn.style.left = `${layout.marker.left}px`;
    insertMarkerBtn.style.top = `${layout.marker.top}px`;
    Object.assign(insertLineEl.style, {
      display: 'block',
      left: `${layout.line.left}px`,
      top: `${layout.line.top}px`,
      width: `${layout.line.width}px`,
      height: `${layout.line.height}px`,
    });
    // The row ⋯ and the row + share the left strip: only one shows at a time.
    if (hit.axis === 'row' && !menuState) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
    }
  };

  const onGridScroll = () => {
    if (activeRowIdx !== null && rowHandleBtn.style.display !== 'none') {
      positionRowHandle(activeRowIdx);
    }
    if (activeColIdx !== null && colHandleBtn.style.display !== 'none') {
      positionColHandle(activeColIdx);
    }
    hideInsertMarker();
  };

  const onWrapMouseLeave = () => {
    if (!menuState) scheduleHideHandles();
    hideInsertMarker();
  };

  rowHandleBtn.addEventListener('mouseenter', cancelHideHandles);
  colHandleBtn.addEventListener('mouseenter', cancelHideHandles);
  wrap.addEventListener('mousemove', onWrapMouseMove);
  gridWrap.addEventListener('scroll', onGridScroll);
  wrap.addEventListener('mouseleave', onWrapMouseLeave);

  gridWrap.addEventListener('input', () => {
    if (editingCell) {
      convertTypedListMarker(editingCell);
      syncCellToState(editingCell);
    }
    if (!isCurrentlyDirty) checkDirty();
  });

  // Mouse: single-click edits a cell; Shift+click or dragging across cells selects a range.
  // Clicks inside the cell being edited keep native caret/text selection.
  const cellPosOf = (el: HTMLElement): CellPos | null => {
    const cell = el.closest('th, td')?.querySelector('.sb-cell-editable') as HTMLElement | null;
    if (!cell) return null;
    return { row: Number(cell.dataset.row) + 1, col: Number(cell.dataset.col) };
  };

  gridWrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const pos = cellPosOf(target);
    if (!pos) return;
    const cell = target.closest('th, td') as HTMLElement;
    const editableEl = cell.querySelector('.sb-cell-editable') as HTMLElement | null;
    if (editingCell && editingCell.parentElement === cell) return;
    e.preventDefault();
    gridWrap.focus({ preventScroll: true });
    stopEdit();
    selectCell(pos, e.shiftKey);
    dragSelecting = true;
    pendingClickEdit =
      !e.shiftKey && editableEl ? { cell: editableEl, pos, x: e.clientX, y: e.clientY } : null;
  });

  const onDocMouseMove = (e: MouseEvent) => {
    if (!dragSelecting) return;
    const pos = cellPosOf(e.target as HTMLElement);
    if (!pos || !gridWrap.contains(e.target as Node)) return;
    if (pendingClickEdit && (pos.row !== pendingClickEdit.pos.row || pos.col !== pendingClickEdit.pos.col)) {
      pendingClickEdit = null;
    }
    const end = rangeEnd ?? activeCell;
    if (end && end.row === pos.row && end.col === pos.col) return;
    selectCell(pos, true);
  };
  const onDocMouseUp = () => {
    dragSelecting = false;
    if (pendingClickEdit) {
      const hit = pendingClickEdit;
      pendingClickEdit = null;
      startEdit(hit.cell, false, { x: hit.x, y: hit.y });
    }
  };
  document.addEventListener('mousemove', onDocMouseMove);
  document.addEventListener('mouseup', onDocMouseUp);

  gridWrap.addEventListener('dblclick', (e) => {
    const cell = (e.target as HTMLElement).closest('th, td')?.querySelector('.sb-cell-editable') as HTMLElement | null;
    if (!cell || editingCell === cell) return;
    const pos = cellPosOf(cell);
    if (pos) selectCell(pos);
    startEdit(cell);
  });

  const selectedGrid = () => {
    syncStateFromDom();
    return [headers, ...rows];
  };

  // Copy/paste/clear for the selected range (not while editing text inside a cell).
  gridWrap.addEventListener('copy', (e) => {
    const rect = currentRect();
    if (editingCell || !rect) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', rectToTsv(selectedGrid(), rect));
  });

  const clearSelectedCells = () => {
    const rect = currentRect();
    if (!rect) return;
    const grid = selectedGrid();
    clearRect(grid, rect);
    const keepActive = activeCell as CellPos;
    const keepEnd = rangeEnd;
    renderGrid({ row: keepActive.row - 1, col: keepActive.col });
    if (keepEnd) selectCell(keepEnd, true);
    checkDirty();
  };

  gridWrap.addEventListener('paste', (e) => {
    const inCell = (e.target as HTMLElement).closest('.sb-cell-editable') as HTMLElement | null;
    const dt = e.clipboardData;
    const html = dt?.getData('text/html') ?? '';
    const text = dt?.getData('text/plain') ?? '';
    const isEditingThisCell = Boolean(editingCell && inCell === editingCell);

    let start: CellPos | null;
    if (isEditingThisCell && inCell) {
      start = cellPosOf(inCell);
    } else {
      const rect = currentRect();
      start = rect ? { row: rect.r1, col: rect.c1 } : null;
    }
    if (!start) return;

    const hasImages = Boolean(
      (dt?.items && Array.from(dt.items).some((it) => it.kind === 'file' && it.type.startsWith('image/'))) ||
      (dt?.files && Array.from(dt.files).some((f) => f.type.startsWith('image/')))
    );
    if (!html && !text && !hasImages) return;

    const sel = isEditingThisCell && typeof window !== 'undefined' ? window.getSelection() : null;
    const activeRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    const selectedText = activeRange && !activeRange.collapsed ? activeRange.toString() : '';

    const applyMatrix = (matrix: string[][], targetStart: CellPos) => {
      if (matrix.length === 0) return;
      syncStateFromDom();
      applyTsvMatrix(headers, rows, matrix, targetStart.row - 1, targetStart.col);
      stopEdit();
      renderGrid({ row: targetStart.row - 1, col: targetStart.col });
      checkDirty();
    };

    const insertInlineInCell = (md: string, range: Range | null, selection: Selection | null) => {
      if (!inCell || !range || !selection || !inCell.contains(range.commonAncestorContainer)) return false;
      range.deleteContents();
      const tmp = document.createElement('div');
      tmp.innerHTML = renderInlineMarkdown(md, false);
      const frag = document.createDocumentFragment();
      let lastInserted: Node | null = null;
      while (tmp.firstChild) {
        lastInserted = tmp.firstChild;
        frag.appendChild(tmp.firstChild);
      }
      if (lastInserted) {
        range.insertNode(frag);
      } else {
        const txt = document.createTextNode(md);
        lastInserted = txt;
        range.insertNode(txt);
      }
      const afterRange = document.createRange();
      afterRange.setStartAfter(lastInserted);
      afterRange.collapse(true);
      selection.removeAllRanges();
      selection.addRange(afterRange);
      syncStateFromDom();
      checkDirty();
      return true;
    };

    const applyResult = (
      result: ReturnType<typeof convertClipboardToMarkdown>,
      targetStart: CellPos,
      savedRange: Range | null
    ): boolean => {
      if (result.kind === 'empty') return false;
      if (result.kind === 'markdownWithWarnings') {
        for (const w of result.warnings) callbacks.onPasteWarning?.(w);
      }
      if (result.kind === 'table') {
        applyMatrix(result.grid, targetStart);
        return true;
      }
      if (result.kind === 'image') {
        if (!callbacks.onPasteImage) {
          callbacks.onPasteWarning?.('Image paste is not supported in this host.');
          return true;
        }
        void callbacks.onPasteImage(result.image, result.alt).then((imgMd) => {
          if (!imgMd || cleanedUp) return;
          if (isEditingThisCell && savedRange && insertInlineInCell(imgMd, savedRange, sel)) {
            return;
          }
          applyMatrix([[imgMd]], targetStart);
        });
        return true;
      }
      const md = result.markdown.replace(/\r\n/g, '\n');
      if (!md) return false;
      if (isEditingThisCell) {
        if (text.includes('\t') || text.includes('\n')) {
          applyMatrix(parseTsvClipboard(text), targetStart);
          return true;
        }
        if (result.kind === 'markdown' || result.kind === 'markdownWithWarnings') {
          return insertInlineInCell(md.replace(/\n+/g, '<br>'), savedRange, sel);
        }
        // Plain single-line text inside editing cell: let native paste handle it cleanly.
        return false;
      }
      const matrix = text.includes('\t') || text.includes('\n')
        ? parseTsvClipboard(text)
        : [[md.replace(/\n+/g, '<br>')]];
      applyMatrix(matrix, targetStart);
      return true;
    };

    if (hasImages) {
      e.preventDefault();
      const targetStart = start;
      const savedRange = activeRange ? activeRange.cloneRange() : null;
      void extractClipboardImages(dt).then((images) => {
        if (cleanedUp) return;
        const result = convertClipboardToMarkdown({ html, text, images, selectedText });
        applyResult(result, targetStart, savedRange);
      });
      return;
    }

    const result = convertClipboardToMarkdown({ html, text, selectedText });
    if (isEditingThisCell && result.kind === 'plain' && !text.includes('\t') && !text.includes('\n')) {
      return;
    }
    if (applyResult(result, start, activeRange)) {
      e.preventDefault();
    }
  });

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    cancelHideHandles();
    activeResizeCleanup?.();
    closeActiveMoveMenu();
    rowHandleBtn.removeEventListener('mouseenter', cancelHideHandles);
    colHandleBtn.removeEventListener('mouseenter', cancelHideHandles);
    wrap.removeEventListener('mousemove', onWrapMouseMove);
    gridWrap.removeEventListener('scroll', onGridScroll);
    wrap.removeEventListener('mouseleave', onWrapMouseLeave);
    insertMarkerBtn.removeEventListener('mousedown', onInsertMarkerMouseDown);
    insertMarkerBtn.removeEventListener('click', onInsertMarkerClick);
    insertMarkerBtn.remove();
    insertLineEl.remove();
    window.removeEventListener('resize', onWindowResize);
    document.removeEventListener('mousedown', onDocMouseDown);
    document.removeEventListener('keydown', onDocKeyDown, true);
    document.removeEventListener('mousemove', onDocMouseMove);
    document.removeEventListener('mouseup', onDocMouseUp);
    (toolbar.querySelector('.sb-link-popover') ?? toolbar.closest('.sb-root')?.querySelector('.sb-link-popover'))?.remove();
    untrackFloatingToolbar(toolbar);
    toolbar.remove();
    if (callbacks.toolbarHost) {
      callbacks.toolbarHost.innerHTML = '';
    }
    blockEl.classList.remove('sb-editing');
  };

  const commit = () => {
    syncStateFromDom();
    rows = pruneBlankTableRows(rows);
    freezeRows = Math.max(1, Math.min(freezeRows, rows.length + 1));
    const md = serializeTableMarkdown(headers, alignments, rows);
    if (hasColWidths && haveWidthsChanged()) {
      callbacks.onWidthsChange?.([...colWidths]);
    }
    const freezeChanged = haveFreezeChanged();
    const changed = md !== initialSerializedMd || freezeChanged;
    cleanup();
    if (changed) {
      callbacks.onSave(
        md,
        hasColWidths ? colWidths : undefined,
        { freezeCols, freezeRows }
      );
    } else {
      callbacks.onCancel();
    }
  };

  const cancel = () => {
    cleanup();
    callbacks.onCancel();
  };

  const onWindowResize = () => {
    applyEditStickyOffsets();
  };

  const onDocMouseDown = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (
      menuState &&
      !ctxMenu.contains(target) &&
      !rowHandleBtn.contains(target) &&
      !colHandleBtn.contains(target)
    ) {
      closeCtxMenu();
    }
  };

  const onDocKeyDown = (e: KeyboardEvent) => {
    if (menuState && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeCtxMenu();
      (editingCell ?? gridWrap).focus();
    }
  };

  window.addEventListener('resize', onWindowResize);
  document.addEventListener('mousedown', onDocMouseDown);
  document.addEventListener('keydown', onDocKeyDown, true);

  const onEditorKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      commit();
      return;
    }
    if (e.key === 'Escape') {
      if (menuState) {
        e.preventDefault();
        e.stopPropagation();
        closeCtxMenu();
        (editingCell ?? gridWrap).focus();
        return;
      }
      // Esc steps back: editing -> selected -> nothing selected -> leave the table editor.
      if (editingCell) {
        e.preventDefault();
        e.stopPropagation();
        stopEdit();
        return;
      }
      if (activeCell) {
        e.preventDefault();
        e.stopPropagation();
        clearCellSelection();
        return;
      }
      e.preventDefault();
      cancel();
      return;
    }
    {
      const target = e.target as HTMLElement;
      const inGrid = target === gridWrap || gridWrap.contains(target);
      if (!inGrid) return;

      const moveSelectionBy = (dRow: number, dCol: number, extend: boolean) => {
        const from = (extend ? rangeEnd : null) ?? activeCell ?? { row: 1, col: 0 };
        selectCell({ row: from.row + dRow, col: from.col + dCol }, extend);
      };

      const editCell = target.closest('.sb-cell-editable') as HTMLElement | null;
      if (editCell && editCell === editingCell) {
        if (handleListIndentKeyDown(e, editCell, checkDirty)) {
          return;
        }
        if (e.key === ' ' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && convertTypedListMarker(editCell)) {
          e.preventDefault();
          checkDirty();
          return;
        }

        if (
          handleEditorFormattingShortcut(e, {
            onFormat: (cmd) => {
              if (cmd === 'ul') {
                editCell.focus();
                document.execCommand('insertUnorderedList', false);
              } else if (cmd === 'ol') {
                editCell.focus();
                document.execCommand('insertOrderedList', false);
              } else {
                applyInlineFormat(editCell, cmd);
              }
              checkDirty();
            },
            onLink: () => openLinkPopover(editCell, editCell, toolbar, checkDirty),
          })
        ) {
          return;
        }
      }

      if (e.key === 'Tab') {
        const cols = headers.length;
        const total = gridRowCount() * cols;
        const cur = activeCell ?? (editCell ? cellPosOf(editCell) : null);
        if (!cur || total === 0) return;
        e.preventDefault();
        const next = (cur.row * cols + cur.col + (e.shiftKey ? -1 : 1) + total) % total;
        const nextPos = { row: Math.floor(next / cols), col: next % cols };
        stopEdit();
        selectCell(nextPos);
        const nextCell = cellAt(nextPos);
        if (nextCell) startEdit(nextCell);
        return;
      }

      if (editingCell) return;

      const arrows: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectCell({ row: 0, col: 0 });
        selectCell({ row: gridRowCount() - 1, col: headers.length - 1 }, true);
      } else if (e.key in arrows && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const [dRow, dCol] = arrows[e.key];
        moveSelectionBy(dRow, dCol, e.shiftKey);
      } else if ((e.key === 'Enter' || e.key === 'F2') && activeCell) {
        e.preventDefault();
        const cell = cellAt(activeCell);
        if (cell) startEdit(cell);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && activeCell) {
        e.preventDefault();
        clearSelectedCells();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && activeCell) {
        // Typing replaces the cell like a spreadsheet; the key press then lands in the editor.
        const cell = cellAt(activeCell);
        if (cell) startEdit(cell, true);
      }
    }
  };

  wrap.addEventListener('keydown', onEditorKeyDown);
  toolbar.addEventListener('keydown', onEditorKeyDown);
  return { commit, cancel };
}
