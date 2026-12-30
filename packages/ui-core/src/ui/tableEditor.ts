import { createCellUndo } from './cellUndo.ts';
import { historyMetaForInput, type HistoryPushOptions } from './documentHistory.ts';
import { serializeTableMarkdown, type SpecBlock } from '../markdown/parser.ts';
import { caretRangeNearPoint } from './caretFromPoint.ts';
import { renderInlineMarkdown } from '../markdown/renderer.ts';
import {
  inlineNodeToMarkdown,
  parseTsvClipboard,
  replaceInlineImagesWithEditableLinks,
} from '../markdown/richSerializer.ts';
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
  applyPasteMatrix,
  cellsInRect,
  clampPos,
  clearRect,
  computeColHandlePosition,
  computeInsertLayout,
  getRowInsertEdgeSide,
  computeTableMenuPosition,
  createInsertHoverStrips,
  deleteTableCols,
  deleteTableRows,
  duplicateTableCols,
  duplicateTableRows,
  makeInsertLineClickable,
  moveTableCols,
  moveTableRows,
  computeRowHandlePosition,
  setColumnEdgeHot,
  shiftTableCols,
  shiftTableRows,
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
  type TableAlignment,
  type TableData,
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
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: () => boolean;
  canMoveDown?: () => boolean;
  onDirtyChange?: (dirty: boolean) => void;
  /** Each change of the cells or the table shape while the editor is open. */
  onContentChange?: (md: string, historyMeta: HistoryPushOptions, freeze: { freezeCols: number; freezeRows: number }) => void;
  toolbarHost?: HTMLElement;
  onWidthsChange?: (colWidths: number[]) => void;
  onResetWidths?: () => void;
  onPasteImage?: (image: ClipboardImagePayload, alt: string) => Promise<string | null>;
  onPasteWarning?: (message: string) => void;
  /** Called after table cells are rendered or pasted so hosts can hydrate relative inline images. */
  onContentRendered?: (container: ParentNode) => void;
}

export interface TableEditorOptions {
  /** True when initialColWidths came from explicit/saved user widths rather than auto-sizing. */
  hasExplicitWidths?: boolean;
}

const SVG_ATTRS =
  'width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICON_MORE_VERT = `<svg ${SVG_ATTRS}><circle cx="8" cy="3.5" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="12.5" r="1" fill="currentColor" stroke="none"/></svg>`;
const ICON_PLUS = `<svg ${SVG_ATTRS}><path d="M8 3.5v9"/><path d="M3.5 8h9"/></svg>`;
const ICON_COPY = `<svg ${SVG_ATTRS}><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1"/><path d="M10.5 3H4a1 1 0 0 0-1 1v6.5"/></svg>`;
const ICON_TRASH = `<svg ${SVG_ATTRS}><path d="M3 4.5h10"/><path d="M6 4.5V3h4v1.5"/><path d="M4.5 4.5l.7 8.2a1 1 0 0 0 1 .8h3.6a1 1 0 0 0 1-.8l.7-8.2"/></svg>`;
const ICON_PIN = iconSvg('pin', 14);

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
  initialColWidths?: number[],
  options?: TableEditorOptions
): EditorHandle {
  const gutterEl = Array.from(blockEl.childNodes).find(
    (node) => node.nodeType === 1 && (node as HTMLElement).classList?.contains('sb-block-gutter')
  ) as HTMLElement | undefined;
  const savedChildren = document.createDocumentFragment();
  for (const child of Array.from(blockEl.childNodes)) {
    if (child !== gutterEl) {
      savedChildren.appendChild(child);
    }
  }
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
  let alignments: TableAlignment[] = initialAlignments;
  let rows = initialRows;
  const normalizedInitialWidths = initialColWidths?.length
    ? headers.map((_, i) => {
        const w = initialColWidths[i];
        return Number.isFinite(w) && w > 0 ? Math.round(w) : 140;
      })
    : [];
  let hasColWidths = normalizedInitialWidths.length > 0;
  let widthsPersisted = options?.hasExplicitWidths ?? hasColWidths;
  let colWidths: number[] = [...normalizedInitialWidths];
  let activeResizeCleanup: (() => void) | null = null;
  let handleDragCleanup: (() => void) | null = null;
  let suppressHandleClick = false;
  let suppressHandleClickTimer: ReturnType<typeof setTimeout> | null = null;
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
  let editDragOrigin: CellPos | null = null;
  let pendingClickEdit: { cell: HTMLElement; pos: CellPos; x: number; y: number } | null = null;
  let hideHandlesTimer: ReturnType<typeof setTimeout> | null = null;
  let toolbarRafId: number | null = null;
  let stickyRafId: number | null = null;
  let tableHoverRafId: number | null = null;
  let wrapMoveRafId: number | null = null;
  let activeInsertMarker: { axis: 'row' | 'col'; index: number; pos: number } | null = null;
  let isCurrentlyDirty = false;
  let cleanedUp = false;
  let pendingEmptyRow: string[] | null = null;

  interface TableSnapshot {
    headers: string[];
    alignments: TableAlignment[];
    rows: string[][];
    colWidths: number[];
    widthsPersisted?: boolean;
    freezeCols: number;
    freezeRows: number;
  }
  const MAX_UNDO = 50;
  const undoStack: TableSnapshot[] = [];
  const redoStack: TableSnapshot[] = [];
  let editStartSnapshot: TableSnapshot | null = null;
  let editStartCellVal = '';
  const cellUndo = createCellUndo();
  let newRun = true;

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

  const statusEl = document.createElement('div');
  statusEl.className = 'sb-sr-only';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  gridWrap.appendChild(statusEl);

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

  const dropLineEl = document.createElement('div');
  dropLineEl.className = 'sb-table-drop-line';
  dropLineEl.setAttribute('aria-hidden', 'true');
  dropLineEl.style.display = 'none';

  const ctxMenu = document.createElement('div');
  ctxMenu.className = 'sb-menu sb-table-ctx-menu';
  ctxMenu.setAttribute('role', 'menu');
  ctxMenu.style.position = 'absolute';
  ctxMenu.style.display = 'none';

  wrap.append(
    gridWrap,
    ...createInsertHoverStrips(true),
    rowHandleBtn,
    colHandleBtn,
    insertLineEl,
    insertMarkerBtn,
    dropLineEl,
    ctxMenu
  );
  makeInsertLineClickable(insertLineEl, insertMarkerBtn);
  if (gutterEl && gutterEl.parentNode === blockEl) {
    blockEl.insertBefore(wrap, gutterEl);
  } else {
    blockEl.appendChild(wrap);
  }
  {
    let ranSync = false;
    const id = requestAnimationFrame(() => {
      ranSync = true;
      toolbarRafId = null;
      if (!cleanedUp) positionFloatingToolbar(toolbar, gridWrap);
    });
    if (!ranSync) toolbarRafId = id;
  }

  const announce = (msg: string) => {
    statusEl.textContent = msg;
  };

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

  const syncCellFromDom = (cell: HTMLTableCellElement | HTMLElement | null): string => {
    if (!cell) return '';
    const editable = cell.classList.contains('sb-cell-editable')
      ? cell
      : (cell.querySelector('.sb-cell-editable') as HTMLElement | null);
    let rowIdx: number;
    let colIdx: number;
    let targetEl: HTMLElement;
    if (editable) {
      targetEl = editable;
      rowIdx = Number(editable.dataset.row);
      colIdx = Number(editable.dataset.col);
    } else {
      targetEl = cell;
      const inHead = Boolean(cell.closest('thead'));
      rowIdx = inHead ? -1 : Number(cell.parentElement?.dataset.rowIdx);
      const colAttr = cell.dataset.colIdx ?? cell.dataset.col;
      colIdx = colAttr !== undefined ? Number(colAttr) : (cell as HTMLTableCellElement).cellIndex;
    }
    const serialized = serializeTableCellHtml(targetEl, inlineNodeToMarkdown);
    if (!Number.isInteger(rowIdx) || !Number.isInteger(colIdx) || colIdx < 0) return serialized;
    if (rowIdx === -1) {
      if (colIdx < headers.length) headers[colIdx] = serialized;
    } else if (rowIdx >= 0 && rowIdx < rows.length && colIdx < rows[rowIdx].length) {
      rows[rowIdx][colIdx] = serialized;
    }
    return serialized;
  };

  const syncActiveCellFromDom = () => {
    syncCellFromDom(editingCell);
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
    else syncActiveCellFromDom();
    const md = serializeTableMarkdown(headers, alignments, rows);
    notifyDirty(md !== initialSerializedMd || haveFreezeChanged());
    emitChange();
  };

  const emitChange = (meta: HistoryPushOptions = { kind: 'discrete' }) => {
    const md = serializeTableMarkdown(headers, alignments, rows);
    callbacks.onContentChange?.(md, meta, { freezeCols, freezeRows });
  };

  const captureSnapshot = (): TableSnapshot => ({
    headers: [...headers],
    alignments: [...alignments],
    rows: rows.map((r) => [...r]),
    colWidths: [...colWidths],
    widthsPersisted,
    freezeCols,
    freezeRows,
  });

  const pushUndo = (snap = captureSnapshot()) => {
    undoStack.push(snap);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack.length = 0;
  };

  const currentTableData = (): TableData => ({
    headers: [...headers],
    alignments: [...alignments],
    rows: rows.map((r) => [...r]),
    ...(hasColWidths ? { colWidths: [...colWidths] } : {}),
  });

  const applyTableData = (next: TableData) => {
    pendingEmptyRow = null;
    headers = [...next.headers];
    alignments = [...next.alignments];
    rows = next.rows.map((r) => [...r]);
    if (next.colWidths && next.colWidths.length > 0) {
      colWidths = [...next.colWidths];
      hasColWidths = true;
    } else if (next.colWidths) {
      colWidths = [];
      hasColWidths = false;
    }
    freezeCols = Math.max(1, Math.min(freezeCols, Math.max(1, headers.length)));
    freezeRows = Math.max(1, Math.min(freezeRows, rows.length + 1));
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
    const hadImgLink = Boolean(cell.querySelector('a[data-img-link="1"]'));
    const afterVal = syncCellFromDom(cell);
    const snap = editStartSnapshot;
    const prevVal = editStartCellVal;
    editStartSnapshot = null;
    editStartCellVal = '';
    editingCell = null;
    cell.contentEditable = 'false';
    cell.parentElement?.classList.remove('sb-cell-editing');
    if (hadImgLink || afterVal.includes('![') || afterVal.includes('<img')) {
      cell.innerHTML = renderTableCellHtml(afterVal, renderInlineMarkdown);
      callbacks.onContentRendered?.(cell);
    }
    gridWrap.focus({ preventScroll: true });
    if (afterVal !== prevVal) {
      if (!isCurrentlyDirty) {
        notifyDirty(true);
      }
      if (snap) {
        pushUndo(snap);
      }
    }
  };

  const startEdit = (cell: HTMLElement, replace = false, point?: { x: number; y: number }) => {
    if (editingCell === cell) return;
    stopEdit();
    editStartSnapshot = captureSnapshot();
    editStartCellVal = serializeTableCellHtml(cell, inlineNodeToMarkdown);
    editingCell = cell;
    cell.contentEditable = 'true';
    cell.parentElement?.classList.add('sb-cell-editing');
    if (replace) {
      cell.innerHTML = '';
    } else {
      replaceInlineImagesWithEditableLinks(cell);
    }
    cellUndo.start(cell);
    newRun = true;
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

  const hideRowHandle = () => {
    rowHandleBtn.classList.remove('visible');
    rowHandleBtn.style.display = 'none';
  };

  const hideColHandle = () => {
    colHandleBtn.classList.remove('visible');
    colHandleBtn.style.display = 'none';
  };

  const positionRowHandle = (rowIdx: number) => {
    const table = gridWrap.querySelector('table');
    const tr = table
      ? rowIdx === -1
        ? (table.querySelector('thead tr') as HTMLElement | null)
        : rowIdx >= 0
          ? ((table.querySelector('tbody')?.children[rowIdx] as HTMLElement | undefined) ?? null)
          : null
      : null;
    if (!tr) {
      hideRowHandle();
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
      hideColHandle();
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
      hideColHandle();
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
      hideColHandle();
    }
    activeRowIdx = target.row - 1;
    positionRowHandle(activeRowIdx);
  };

  const buildBodyRow = (row: string[], rowIdx: number): HTMLTableRowElement => {
    const tr = document.createElement('tr');
    tr.dataset.rowIdx = String(rowIdx);

    headers.forEach((_, colIdx) => {
      const td = document.createElement('td');
      td.dataset.colIdx = String(colIdx);
      const align = alignments[colIdx];
      if (align) td.style.textAlign = align;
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
    if (stickyRafId !== null) {
      cancelAnimationFrame(stickyRafId);
      stickyRafId = null;
    }
    if (tableHoverRafId !== null) {
      cancelAnimationFrame(tableHoverRafId);
      tableHoverRafId = null;
    }
    closeCtxMenu();
    hideInsertMarker();
    editingCell = null;
    editStartSnapshot = null;
    editStartCellVal = '';
    activeCell = null;
    rangeEnd = null;
    gridWrap.querySelector('table')?.remove();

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
      syncActiveCellFromDom();
      const resizeStartSnap = captureSnapshot();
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

      let resizeRafId: number | null = null;
      let latestClientX = startX;
      let hasPendingMove = false;

      const applyResizeWidth = () => {
        hasPendingMove = false;
        const nextWidth = Math.max(40, Math.round(startWidth + (latestClientX - startX)));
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

      const cancelResizeRaf = () => {
        if (resizeRafId !== null) {
          cancelAnimationFrame(resizeRafId);
          resizeRafId = null;
        }
      };

      const onMouseMove = (moveEv: MouseEvent) => {
        latestClientX = moveEv.clientX;
        hasPendingMove = true;
        if (resizeRafId !== null) return;
        let ranSync = false;
        const id = requestAnimationFrame(() => {
          ranSync = true;
          resizeRafId = null;
          if (cleanedUp || resizingColIdx !== colIdx) return;
          applyResizeWidth();
        });
        if (!ranSync) resizeRafId = id;
      };

      const teardownResize = () => {
        cancelResizeRaf();
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.removeEventListener('pointerup', onMouseUp);
        activeResizeCleanup = null;
        resizingColIdx = null;
        setColumnEdgeHot(table, colIdx, false);
      };

      const onMouseUp = () => {
        const shouldFlush = hasPendingMove;
        teardownResize();
        if (shouldFlush) applyResizeWidth();
        setColumnEdgeHot(table, colIdx, false);
        const widthsChanged =
          resizeStartSnap.colWidths.length !== colWidths.length ||
          colWidths.some((w, i) => w !== resizeStartSnap.colWidths[i]);
        if (widthsChanged) {
          pushUndo(resizeStartSnap);
          widthsPersisted = true;
          if (hasColWidths && colWidths.length > 0) {
            callbacks.onWidthsChange?.([...colWidths]);
          }
        }
        checkDirty();
      };

      activeResizeCleanup?.();
      activeResizeCleanup = teardownResize;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      document.addEventListener('pointerup', onMouseUp);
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
      th.setAttribute('scope', 'col');
      th.dataset.colIdx = String(colIdx);
      const align = alignments[colIdx];
      if (align) th.style.textAlign = align;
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
    let pendingTableHover: { target: EventTarget | null; clientX: number } | null = null;
    const findBodyEdgeCol = (target: EventTarget | null, clientX: number): number | null => {
      const td = (target as HTMLElement | null)?.closest('tbody td') as HTMLTableCellElement | null;
      if (!td || !table.contains(td)) return null;
      const rect = td.getBoundingClientRect();
      return Math.abs(clientX - rect.right) <= 5 ? td.cellIndex : null;
    };
    table.addEventListener('mousemove', (e) => {
      if (resizingColIdx !== null) return;
      pendingTableHover = { target: e.target, clientX: e.clientX };
      if (tableHoverRafId !== null) return;
      let ranSync = false;
      const id = requestAnimationFrame(() => {
        ranSync = true;
        tableHoverRafId = null;
        const move = pendingTableHover;
        pendingTableHover = null;
        if (!move || cleanedUp || resizingColIdx !== null || !table.isConnected) return;
        const col = findBodyEdgeCol(move.target, move.clientX);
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
      if (!ranSync) tableHoverRafId = id;
    });
    table.addEventListener('mouseleave', () => {
      if (tableHoverRafId !== null) {
        cancelAnimationFrame(tableHoverRafId);
        tableHoverRafId = null;
      }
      pendingTableHover = null;
      if (hoveredBodyEdgeCol !== null && resizingColIdx === null) {
        setColumnEdgeHot(table, hoveredBodyEdgeCol, false);
        hoveredBodyEdgeCol = null;
        table.style.cursor = '';
      }
    });
    table.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const col = findBodyEdgeCol(e.target, e.clientX);
      if (col === null) return;
      const th = headRow.children[col] as HTMLElement | undefined;
      if (!th) return;
      e.preventDefault();
      e.stopPropagation();
      startColumnResize(col, th, e.clientX);
    });

    gridWrap.insertBefore(table, statusEl);
    callbacks.onContentRendered?.(table);
    applyEditStickyOffsets();
    {
      let ranSync = false;
      const id = requestAnimationFrame(() => {
        ranSync = true;
        stickyRafId = null;
        if (!cleanedUp) applyEditStickyOffsets();
      });
      if (!ranSync) stickyRafId = id;
    }

    if (focusTarget) {
      selectCell({ row: focusTarget.row + 1, col: focusTarget.col });
      gridWrap.focus({ preventScroll: true });
    }
  };

  const restoreSnapshot = (snap: TableSnapshot) => {
    pendingEmptyRow = null;
    const prevActive = activeCell ? { ...activeCell } : null;
    headers = [...snap.headers];
    alignments = [...snap.alignments];
    rows = snap.rows.map((r) => [...r]);
    colWidths = [...snap.colWidths];
    hasColWidths = colWidths.length > 0;
    if (snap.widthsPersisted !== undefined) {
      widthsPersisted = snap.widthsPersisted;
    }
    freezeCols = Math.max(1, Math.min(snap.freezeCols, Math.max(1, headers.length)));
    freezeRows = Math.max(1, Math.min(snap.freezeRows, rows.length + 1));
    const focusTarget = prevActive
      ? {
          row: Math.max(-1, Math.min(rows.length - 1, prevActive.row - 1)),
          col: Math.max(0, Math.min(headers.length - 1, prevActive.col)),
        }
      : undefined;
    renderGrid(focusTarget);
    if (!focusTarget) {
      gridWrap.focus({ preventScroll: true });
    }
    checkDirty();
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
    const moveTableUpHtml = callbacks.onMoveUp
      ? `<button type="button" class="sb-menu-item" data-menu-act="table-move-up" ${callbacks.canMoveUp?.() === false ? 'disabled' : ''}>${iconSvg('arrow-up', 14)}<span>Move table up</span></button>`
      : '';
    const moveTableDownHtml = callbacks.onMoveDown
      ? `<button type="button" class="sb-menu-item" data-menu-act="table-move-down" ${callbacks.canMoveDown?.() === false ? 'disabled' : ''}>${iconSvg('arrow-down', 14)}<span>Move table down</span></button>`
      : '';
    const deleteTableHtml = callbacks.onDelete
      ? `<button type="button" class="sb-menu-item is-danger" data-menu-act="table-del">${ICON_TRASH}<span>Delete table</span></button>`
      : '';
    const tableSectionHtml = `
      <div class="sb-menu-sep" role="separator"></div>
      <button type="button" class="sb-menu-item" data-menu-act="table-select">${iconSvg('table', 14)}<span>Select table</span></button>
      ${moveTableUpHtml}
      ${moveTableDownHtml}
      ${deleteTableHtml}
    `;
    if (kind === 'row') {
      rowHandleBtn.setAttribute('aria-expanded', 'true');
      colHandleBtn.setAttribute('aria-expanded', 'false');
      sel.forEach((i) => {
        if (i === -1) {
          gridWrap.querySelector('thead tr')?.classList.add('sb-table-row-selected');
        } else {
          gridWrap.querySelector(`tbody tr[data-row-idx="${i}"]`)?.classList.add('sb-table-row-selected');
        }
      });
      const targetFreezeRows = hi + 2;
      const freezeBtnHtml =
        hi >= 0 && freezeRows !== targetFreezeRows
          ? `<button type="button" class="sb-menu-item" data-menu-act="row-freeze">${ICON_PIN}<span>Freeze up to row ${hi + 1}</span></button>`
          : '';
      const unfreezeBtnHtml =
        freezeRows > 1
          ? `<button type="button" class="sb-menu-item" data-menu-act="row-unfreeze">${ICON_PIN}<span>Unfreeze rows</span></button>`
          : '';
      ctxMenu.innerHTML = `
        <button type="button" class="sb-menu-item" data-menu-act="row-insert-above">${ICON_PLUS}<span>Insert Above</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="row-insert-below">${ICON_PLUS}<span>Insert Below</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="row-move-up" ${lo <= -1 ? 'disabled' : ''}>${iconSvg('arrow-up', 14)}<span>Move Up</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="row-move-down" ${hi >= rows.length - 1 ? 'disabled' : ''}>${iconSvg('arrow-down', 14)}<span>Move Down</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="row-dup">${ICON_COPY}<span>${n > 1 ? `Duplicate ${n} Rows` : 'Duplicate Row'}</span></button>
        ${freezeBtnHtml}
        ${unfreezeBtnHtml}
        <button type="button" class="sb-menu-item" data-menu-act="copy-csv">${ICON_COPY}<span>Copy as CSV</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="copy-md">${ICON_COPY}<span>Copy as Markdown</span></button>
        <button type="button" class="sb-menu-item is-danger" data-menu-act="row-del">${ICON_TRASH}<span>${n > 1 ? `Delete ${n} Rows` : 'Delete Row'}</span></button>
        ${tableSectionHtml}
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
          ? `<button type="button" class="sb-menu-item" data-menu-act="col-freeze">${ICON_PIN}<span>Freeze up to col ${targetFreezeCols}</span></button>`
          : '';
      const unfreezeBtnHtml =
        freezeCols > 1
          ? `<button type="button" class="sb-menu-item" data-menu-act="col-unfreeze">${ICON_PIN}<span>Unfreeze columns</span></button>`
          : '';
      const resetWidthsHtml =
        widthsPersisted && callbacks.onResetWidths
          ? `<button type="button" class="sb-menu-item" data-menu-act="table-reset-widths">${iconSvg('refresh', 14)}<span>Reset column widths</span></button>`
          : '';
      ctxMenu.innerHTML = `
        <button type="button" class="sb-menu-item" data-menu-act="col-insert-left">${ICON_PLUS}<span>Insert Left</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="col-insert-right">${ICON_PLUS}<span>Insert Right</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="col-dup">${ICON_COPY}<span>${n > 1 ? `Duplicate ${n} Cols` : 'Duplicate Col'}</span></button>
        ${freezeBtnHtml}
        ${unfreezeBtnHtml}
        <button type="button" class="sb-menu-item" data-menu-act="copy-csv">${ICON_COPY}<span>Copy as CSV</span></button>
        <button type="button" class="sb-menu-item" data-menu-act="copy-md">${ICON_COPY}<span>Copy as Markdown</span></button>
        ${resetWidthsHtml}
        <button type="button" class="sb-menu-item is-danger" data-menu-act="col-del" ${!callbacks.onDelete && headers.length - n < 1 ? 'disabled' : ''}>${ICON_TRASH}<span>${n > 1 ? `Delete ${n} Cols` : 'Delete Col'}</span></button>
        ${tableSectionHtml}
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

  const beginHandleDrag = (kind: 'row' | 'col', e: MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey || e.ctrlKey || e.metaKey) return;

    const activeIdx = kind === 'row' ? activeRowIdx : activeColIdx;
    if (activeIdx === null) return;
    if (kind === 'row' && (activeIdx < -1 || activeIdx >= rows.length)) return;
    if (kind === 'col' && (activeIdx < 0 || activeIdx >= headers.length)) return;

    const sel =
      menuState?.kind === kind && menuState.sel.includes(activeIdx)
        ? [...menuState.sel]
        : [activeIdx];

    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let targetIndex: number | null = null;

    const updateHighlight = () => {
      clearTableSelectionHighlight();
      if (kind === 'row') {
        sel.forEach((i) => {
          if (i === -1) {
            gridWrap.querySelector('thead tr')?.classList.add('sb-table-row-selected');
          } else {
            gridWrap.querySelector(`tbody tr[data-row-idx="${i}"]`)?.classList.add('sb-table-row-selected');
          }
        });
      } else {
        sel.forEach((i) => {
          gridWrap
            .querySelectorAll(`thead th[data-col-idx="${i}"], tbody td[data-col-idx="${i}"]`)
            .forEach((cell) => cell.classList.add('sb-table-col-selected'));
        });
      }
    };

    const hideDropLine = () => {
      dropLineEl.style.display = 'none';
      delete dropLineEl.dataset.axis;
    };

    let dragRafId: number | null = null;
    let latestDragX = startX;
    let latestDragY = startY;
    let hasPendingDragMove = false;

    const cancelDragRaf = () => {
      if (dragRafId !== null) {
        cancelAnimationFrame(dragRafId);
        dragRafId = null;
      }
    };

    const updateDropTarget = () => {
      hasPendingDragMove = false;
      const table = gridWrap.querySelector('table');
      if (!table) return;
      const wrapRect = wrap.getBoundingClientRect();
      const tableRect = table.getBoundingClientRect();
      const gridRect = gridWrap.getBoundingClientRect();

      if (kind === 'row') {
        const rowEls: HTMLElement[] = [];
        const headTr = table.querySelector('thead tr') as HTMLElement | null;
        if (headTr) rowEls.push(headTr);
        table.querySelectorAll('tbody tr').forEach((tr) => rowEls.push(tr as HTMLElement));
        if (rowEls.length === 0) return;

        const rects = rowEls.map((el) => el.getBoundingClientRect());
        const gaps: Array<{ idx: number; y: number }> = [];
        gaps.push({ idx: -1, y: rects[0].top });
        for (let i = 1; i < rects.length; i++) {
          gaps.push({ idx: i - 1, y: (rects[i - 1].bottom + rects[i].top) / 2 });
        }
        gaps.push({ idx: rects.length - 1, y: rects[rects.length - 1].bottom });

        let best = gaps[0];
        let bestDist = Math.abs(latestDragY - best.y);
        for (let i = 1; i < gaps.length; i++) {
          const d = Math.abs(latestDragY - gaps[i].y);
          if (d < bestDist) {
            bestDist = d;
            best = gaps[i];
          }
        }
        targetIndex = best.idx;
        const left = Math.round(Math.max(tableRect.left, gridRect.left) - wrapRect.left);
        const right = Math.round(Math.min(tableRect.right, gridRect.right) - wrapRect.left);
        dropLineEl.dataset.axis = 'row';
        dropLineEl.style.display = 'block';
        dropLineEl.style.left = `${left}px`;
        dropLineEl.style.top = `${Math.round(best.y - wrapRect.top) - 1}px`;
        dropLineEl.style.width = `${Math.max(0, right - left)}px`;
        dropLineEl.style.height = '2px';
      } else {
        const thEls = Array.from(table.querySelectorAll('thead th')) as HTMLElement[];
        if (thEls.length === 0) return;

        const rects = thEls.map((el) => el.getBoundingClientRect());
        const gaps: Array<{ idx: number; x: number }> = [];
        gaps.push({ idx: 0, x: rects[0].left });
        for (let i = 1; i < rects.length; i++) {
          gaps.push({ idx: i, x: (rects[i - 1].right + rects[i].left) / 2 });
        }
        gaps.push({ idx: rects.length, x: rects[rects.length - 1].right });

        let best = gaps[0];
        let bestDist = Math.abs(latestDragX - best.x);
        for (let i = 1; i < gaps.length; i++) {
          const d = Math.abs(latestDragX - gaps[i].x);
          if (d < bestDist) {
            bestDist = d;
            best = gaps[i];
          }
        }
        targetIndex = best.idx;
        const top = Math.round(Math.max(tableRect.top, gridRect.top) - wrapRect.top);
        const bottom = Math.round(Math.min(tableRect.bottom, gridRect.bottom) - wrapRect.top);
        dropLineEl.dataset.axis = 'col';
        dropLineEl.style.display = 'block';
        dropLineEl.style.left = `${Math.round(best.x - wrapRect.left) - 1}px`;
        dropLineEl.style.top = `${top}px`;
        dropLineEl.style.width = '2px';
        dropLineEl.style.height = `${Math.max(0, bottom - top)}px`;
      }
    };

    const onMove = (moveEv: MouseEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved) {
        if (Math.hypot(dx, dy) <= 5) return;
        moved = true;
        stopEdit();
        closeCtxMenu();
        updateHighlight();
      }
      latestDragX = moveEv.clientX;
      latestDragY = moveEv.clientY;
      hasPendingDragMove = true;
      if (dragRafId !== null) return;
      let ranSync = false;
      const id = requestAnimationFrame(() => {
        ranSync = true;
        dragRafId = null;
        if (cleanedUp) return;
        updateDropTarget();
      });
      if (!ranSync) dragRafId = id;
    };

    const teardown = () => {
      cancelDragRaf();
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('pointerup', onUp);
      handleDragCleanup = null;
      hideDropLine();
    };

    const onUp = () => {
      const shouldFlush = moved && hasPendingDragMove;
      teardown();
      if (!moved) return;
      if (shouldFlush) updateDropTarget();
      suppressHandleClick = true;
      if (suppressHandleClickTimer !== null) clearTimeout(suppressHandleClickTimer);
      suppressHandleClickTimer = setTimeout(() => {
        suppressHandleClickTimer = null;
        suppressHandleClick = false;
      }, 0);
      clearTableSelectionHighlight();
      if (targetIndex === null) return;
      syncActiveCellFromDom();
      const beforeMd = serializeTableMarkdown(headers, alignments, rows);
      const beforeWidths = [...colWidths];

      if (kind === 'row') {
        const res = moveTableRows(currentTableData(), sel, targetIndex);
        const orderChanged =
          res.selected.length === sel.length && res.selected.some((v, i) => v !== sel[i]);
        const afterMd = serializeTableMarkdown(res.data.headers, res.data.alignments, res.data.rows);
        if (orderChanged || afterMd !== beforeMd) {
          pushUndo();
          applyTableData(res.data);
          renderGrid({ row: res.selected[0] ?? -1, col: activeColIdx ?? 0 });
          checkDirty();
          announce(sel.length > 1 ? `Moved ${sel.length} rows` : 'Moved row');
        }
      } else {
        const res = moveTableCols(currentTableData(), sel, targetIndex);
        const orderChanged =
          res.selected.length === sel.length && res.selected.some((v, i) => v !== sel[i]);
        const afterMd = serializeTableMarkdown(res.data.headers, res.data.alignments, res.data.rows);
        const widthsChanged =
          hasColWidths &&
          (res.data.colWidths?.some((w, i) => w !== beforeWidths[i]) ?? false);
        if (orderChanged || afterMd !== beforeMd || widthsChanged) {
          pushUndo();
          applyTableData(res.data);
          renderGrid({ row: -1, col: res.selected[0] ?? 0 });
          checkDirty();
          announce(sel.length > 1 ? `Moved ${sel.length} columns` : 'Moved column');
        }
      }
    };

    handleDragCleanup?.();
    handleDragCleanup = teardown;
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('pointerup', onUp);
  };

  rowHandleBtn.addEventListener('mousedown', (e) => beginHandleDrag('row', e));
  colHandleBtn.addEventListener('mousedown', (e) => beginHandleDrag('col', e));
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

  const isRowBlank = (row: readonly string[]): boolean =>
    row.every((cell) => cell.replace(/\u00a0/g, ' ').trim() === '');

  const prunePendingEmptyRowIfLeft = (nextGridRow?: number): number => {
    if (!pendingEmptyRow) return -1;
    const idx = rows.indexOf(pendingEmptyRow);
    if (idx < 0) {
      pendingEmptyRow = null;
      return -1;
    }
    syncActiveCellFromDom();
    const pendingTr = gridWrap.querySelector('tbody')?.children[idx];
    if (pendingTr) {
      Array.from(pendingTr.querySelectorAll('td .sb-cell-editable')).forEach((el, colIdx) => {
        if (colIdx < rows[idx].length) {
          rows[idx][colIdx] = serializeTableCellHtml(el as HTMLElement, inlineNodeToMarkdown);
        }
      });
    }
    if (!isRowBlank(rows[idx])) {
      pendingEmptyRow = null;
      return -1;
    }
    if (nextGridRow !== undefined && nextGridRow - 1 === idx) {
      return -1;
    }
    if (rows.length <= 1) {
      pendingEmptyRow = null;
      return -1;
    }
    rows.splice(idx, 1);
    freezeRows = Math.max(1, Math.min(freezeRows, rows.length + 1));
    pendingEmptyRow = null;
    const tbody = gridWrap.querySelector('tbody');
    if (tbody) {
      const tr = tbody.children[idx];
      if (tr) {
        if (editingCell && tr.contains(editingCell)) {
          editingCell = null;
          editStartSnapshot = null;
          editStartCellVal = '';
        }
        tr.remove();
      }
      reindexBodyRows(tbody, idx);
      gridWrap.setAttribute('data-freeze-rows', String(freezeRows));
    } else {
      renderGrid(activeCell ? { row: activeCell.row - 1, col: activeCell.col } : undefined);
    }
    if (activeRowIdx !== null) {
      if (activeRowIdx === idx) activeRowIdx = Math.min(idx, rows.length - 1);
      else if (activeRowIdx > idx) activeRowIdx -= 1;
    }
    if (activeCell) {
      const bodyRow = activeCell.row - 1;
      if (bodyRow === idx) {
        activeCell = { row: Math.min(idx, rows.length - 1) + 1, col: activeCell.col };
      } else if (bodyRow > idx) {
        activeCell = { row: activeCell.row - 1, col: activeCell.col };
      }
    }
    if (rangeEnd) {
      const bodyRow = rangeEnd.row - 1;
      if (bodyRow === idx) {
        rangeEnd = { row: Math.min(idx, rows.length - 1) + 1, col: rangeEnd.col };
      } else if (bodyRow > idx) {
        rangeEnd = { row: rangeEnd.row - 1, col: rangeEnd.col };
      }
    }
    if (undoStack.length > 0) {
      const top = undoStack[undoStack.length - 1];
      if (
        serializeTableMarkdown(top.headers, top.alignments, top.rows) ===
          serializeTableMarkdown(headers, alignments, rows) &&
        top.freezeCols === freezeCols &&
        top.freezeRows === freezeRows
      ) {
        undoStack.pop();
      }
    }
    checkDirty();
    return idx;
  };

  rowHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (suppressHandleClick) {
      suppressHandleClick = false;
      return;
    }
    if (activeRowIdx !== null && activeRowIdx >= -1 && activeRowIdx < rows.length) {
      prunePendingEmptyRowIfLeft(activeRowIdx + 1);
      if (activeRowIdx >= -1 && activeRowIdx < rows.length) {
        onHandleClick('row', activeRowIdx, rowHandleBtn, e);
      }
    }
  });

  colHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (suppressHandleClick) {
      suppressHandleClick = false;
      return;
    }
    if (activeColIdx !== null && activeColIdx >= 0 && activeColIdx < headers.length) {
      onHandleClick('col', activeColIdx, colHandleBtn, e);
    }
  });

  const insertRowAt = (insertIdx: number, focusCol = 0) => {
    stopEdit();
    syncActiveCellFromDom();
    const prevRemovedIdx = prunePendingEmptyRowIfLeft();
    if (prevRemovedIdx >= 0 && insertIdx > prevRemovedIdx) {
      insertIdx -= 1;
    }
    pushUndo();
    const idx = Math.max(0, Math.min(rows.length, insertIdx));
    const blankRow = headers.map(() => '');
    rows.splice(idx, 0, blankRow);
    pendingEmptyRow = blankRow;
    const tbody = gridWrap.querySelector('tbody');
    if (!tbody) {
      renderGrid({ row: idx, col: focusCol });
      checkDirty();
      return;
    }
    closeCtxMenu();
    hideInsertMarker();
    if (editingCell) {
      syncCellFromDom(editingCell);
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
      syncCellFromDom(editingCell);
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
    stopEdit();
    syncActiveCellFromDom();
    pushUndo();
    const idx = Math.max(0, Math.min(headers.length, insertIdx));
    headers.splice(idx, 0, `Col ${headers.length + 1}`);
    alignments.splice(idx, 0, 'left');
    if (hasColWidths) {
      colWidths.splice(idx, 0, 140);
    }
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
    syncActiveCellFromDom();
    if (hit.axis === 'row') {
      const activeCol = Math.max(0, Math.min(headers.length - 1, activeCell?.col ?? activeColIdx ?? 0));
      insertRowAt(hit.index, activeCol);
      announce('Inserted row');
    } else {
      insertColAt(hit.index, -1);
      announce('Inserted column');
    }
  };

  insertMarkerBtn.addEventListener('mousedown', onInsertMarkerMouseDown);
  insertMarkerBtn.addEventListener('click', onInsertMarkerClick);

  let pendingWrapMove: { target: HTMLElement | null; clientX: number; clientY: number } | null = null;
  const cancelWrapMoveRaf = () => {
    if (wrapMoveRafId !== null) {
      cancelAnimationFrame(wrapMoveRafId);
      wrapMoveRafId = null;
    }
    pendingWrapMove = null;
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    cancelHideHandles();
    if (suppressHandleClickTimer !== null) {
      clearTimeout(suppressHandleClickTimer);
      suppressHandleClickTimer = null;
    }
    if (toolbarRafId !== null) {
      cancelAnimationFrame(toolbarRafId);
      toolbarRafId = null;
    }
    if (stickyRafId !== null) {
      cancelAnimationFrame(stickyRafId);
      stickyRafId = null;
    }
    if (tableHoverRafId !== null) {
      cancelAnimationFrame(tableHoverRafId);
      tableHoverRafId = null;
    }
    cancelWrapMoveRaf();
    activeResizeCleanup?.();
    handleDragCleanup?.();
    editDragOrigin = null;
    dragSelecting = false;
    pendingClickEdit = null;
    if (editingCell) {
      editingCell.contentEditable = 'false';
      editingCell.parentElement?.classList.remove('sb-cell-editing');
      editingCell = null;
    }
    closeActiveMoveMenu();
    rowHandleBtn.removeEventListener('mouseenter', cancelHideHandles);
    colHandleBtn.removeEventListener('mouseenter', cancelHideHandles);
    wrap.removeEventListener('mousemove', onWrapMouseMove);
    gridWrap.removeEventListener('scroll', onGridScroll);
    wrap.removeEventListener('mouseleave', onWrapMouseLeave);
    wrap.removeEventListener('keydown', onEditorKeyDown);
    toolbar.removeEventListener('keydown', onEditorKeyDown);
    insertMarkerBtn.removeEventListener('mousedown', onInsertMarkerMouseDown);
    insertMarkerBtn.removeEventListener('click', onInsertMarkerClick);
    insertMarkerBtn.remove();
    insertLineEl.remove();
    dropLineEl.remove();
    window.removeEventListener('resize', onWindowResize);
    document.removeEventListener('mousedown', onDocMouseDown);
    document.removeEventListener('keydown', onDocKeyDown, true);
    document.removeEventListener('mousemove', onDocMouseMove);
    document.removeEventListener('mouseup', onDocMouseUp);
    (
      toolbar.querySelector('.sb-link-popover') ??
      toolbar.closest('dialog[open]')?.querySelector('.sb-link-popover') ??
      toolbar.closest('.sb-root')?.querySelector('.sb-link-popover') ??
      document.querySelector('.sb-link-popover')
    )?.remove();
    untrackFloatingToolbar(toolbar);
    toolbar.remove();
    if (callbacks.toolbarHost) {
      callbacks.toolbarHost.innerHTML = '';
    }
    blockEl.classList.remove('sb-editing');
  };

  const deleteSelectedRows = (sel: number[]) => {
    const { lo, n } = selSummary(sel);
    const activeCol = Math.max(0, Math.min(headers.length - 1, activeCell?.col ?? activeColIdx ?? 0));
    stopEdit();
    syncActiveCellFromDom();
    const res = deleteTableRows(currentTableData(), sel);
    if (!res) {
      if (callbacks.onDelete) {
        closeCtxMenu();
        cleanup();
        callbacks.onDelete();
        return;
      }
      pushUndo();
      headers = headers.map(() => '');
      rows = [];
      freezeRows = 1;
      renderGrid({ row: -1, col: activeCol });
      checkDirty();
      announce('Cleared table rows');
      return;
    }
    pushUndo();
    if (!sel.includes(-1) && res.rows.length >= 1 && gridWrap.querySelector('tbody')) {
      deleteRowsAt(sel, Math.max(0, Math.min(lo, res.rows.length - 1)), activeCol);
    } else {
      applyTableData(res);
      renderGrid({ row: Math.min(lo, rows.length - 1), col: activeCol });
      checkDirty();
    }
    announce(n > 1 ? `Deleted ${n} rows` : 'Deleted row');
  };

  const deleteSelectedCols = (sel: number[]) => {
    const { lo, n } = selSummary(sel);
    stopEdit();
    syncActiveCellFromDom();
    const res = deleteTableCols(currentTableData(), sel);
    if (!res) {
      if (callbacks.onDelete) {
        closeCtxMenu();
        cleanup();
        callbacks.onDelete();
      }
      return;
    }
    pushUndo();
    applyTableData(res);
    renderGrid({ row: -1, col: Math.min(lo, headers.length - 1) });
    checkDirty();
    announce(n > 1 ? `Deleted ${n} columns` : 'Deleted column');
  };

  const shiftSelectedRows = (delta: -1 | 1, sel: number[], keepMenu = false) => {
    stopEdit();
    syncActiveCellFromDom();
    const res = shiftTableRows(currentTableData(), sel, delta);
    if (!res) return;
    const prevActive = activeCell ? { ...activeCell } : null;
    const prevEnd = rangeEnd ? { ...rangeEnd } : null;
    pushUndo();
    applyTableData(res.data);
    const focusCol = prevActive?.col ?? activeColIdx ?? 0;
    renderGrid({ row: res.selected[0] ?? -1, col: focusCol });
    if (keepMenu && res.selected.length > 0) {
      activeRowIdx = res.selected[res.selected.length - 1];
      positionRowHandle(activeRowIdx);
      openCtxMenu('row', res.selected, rowHandleBtn, true);
    } else if (prevActive) {
      selectCell({ row: prevActive.row + delta, col: prevActive.col });
      if (prevEnd) selectCell({ row: prevEnd.row + delta, col: prevEnd.col }, true);
    }
    checkDirty();
    announce(
      sel.length > 1
        ? `Moved ${sel.length} rows ${delta === -1 ? 'up' : 'down'}`
        : `Moved row ${delta === -1 ? 'up' : 'down'}`
    );
  };

  const shiftSelectedCols = (delta: -1 | 1, sel: number[], keepMenu = false) => {
    stopEdit();
    syncActiveCellFromDom();
    const res = shiftTableCols(currentTableData(), sel, delta);
    if (!res) return;
    const prevActive = activeCell ? { ...activeCell } : null;
    const prevEnd = rangeEnd ? { ...rangeEnd } : null;
    pushUndo();
    applyTableData(res.data);
    const focusRow = prevActive ? prevActive.row - 1 : -1;
    renderGrid({ row: focusRow, col: res.selected[0] ?? 0 });
    if (keepMenu && res.selected.length > 0) {
      activeColIdx = res.selected[res.selected.length - 1];
      positionColHandle(activeColIdx);
      openCtxMenu('col', res.selected, colHandleBtn, true);
    } else if (prevActive) {
      selectCell({ row: prevActive.row, col: prevActive.col + delta });
      if (prevEnd) selectCell({ row: prevEnd.row, col: prevEnd.col + delta }, true);
    }
    checkDirty();
    announce(
      sel.length > 1
        ? `Moved ${sel.length} columns ${delta === -1 ? 'left' : 'right'}`
        : `Moved column ${delta === -1 ? 'left' : 'right'}`
    );
  };

  ctxMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-menu-act]') as HTMLButtonElement | null;
    if (!btn || btn.disabled || !menuState) return;
    const act = btn.dataset.menuAct;
    const sel = menuState.sel;
    const { lo, hi, n } = selSummary(sel);
    const activeCol = Math.max(0, Math.min(headers.length - 1, activeCell?.col ?? activeColIdx ?? 0));
    syncActiveCellFromDom();

    if (act === 'copy-csv' || act === 'copy-md') {
      const kind = menuState.kind;
      const text =
        act === 'copy-csv'
          ? selectionToCsv(kind, sel, headers, rows)
          : selectionToMarkdown(kind, sel, headers, alignments, rows);
      const what =
        kind === 'row'
          ? n > 1 ? `${n} rows` : lo === -1 ? 'Header row' : `Row ${lo + 1}`
          : n > 1 ? `${n} columns` : `Column ${headers[lo] || lo + 1}`;
      callbacks.onCopyTsv(text, `${what} as ${act === 'copy-csv' ? 'CSV' : 'Markdown'}`);
      closeCtxMenu();
    } else if (act === 'row-insert-above') {
      if (lo === -1) {
        stopEdit();
        syncActiveCellFromDom();
        pushUndo();
        rows.unshift([...headers]);
        headers = headers.map(() => '');
        renderGrid({ row: -1, col: activeCol });
        checkDirty();
        announce('Inserted header row above');
      } else {
        insertRowAt(lo, activeCol);
        announce('Inserted row above');
      }
    } else if (act === 'row-insert-below') {
      insertRowAt(hi + 1, activeCol);
      announce('Inserted row below');
    } else if (act === 'row-move-up') {
      shiftSelectedRows(-1, sel, false);
    } else if (act === 'row-move-down') {
      shiftSelectedRows(1, sel, false);
    } else if (act === 'row-dup') {
      stopEdit();
      syncActiveCellFromDom();
      pushUndo();
      const res = duplicateTableRows(currentTableData(), sel);
      applyTableData(res.data);
      renderGrid({ row: res.selected[0] ?? hi, col: activeCol });
      checkDirty();
      announce(n > 1 ? `Duplicated ${n} rows` : 'Duplicated row');
    } else if (act === 'row-freeze') {
      stopEdit();
      syncActiveCellFromDom();
      if (freezeRows !== hi + 2) {
        pushUndo();
        freezeRows = hi + 2;
        applyEditStickyOffsets();
        checkDirty();
      }
      closeCtxMenu();
    } else if (act === 'row-unfreeze') {
      stopEdit();
      syncActiveCellFromDom();
      if (freezeRows !== 1) {
        pushUndo();
        freezeRows = 1;
        applyEditStickyOffsets();
        checkDirty();
      }
      closeCtxMenu();
    } else if (act === 'row-del') {
      deleteSelectedRows(sel);
    } else if (act === 'col-insert-left') {
      insertColAt(lo, -1);
      announce('Inserted column left');
    } else if (act === 'col-insert-right') {
      insertColAt(hi + 1, -1);
      announce('Inserted column right');
    } else if (act === 'col-dup') {
      stopEdit();
      syncActiveCellFromDom();
      pushUndo();
      const res = duplicateTableCols(currentTableData(), sel);
      applyTableData(res.data);
      renderGrid({ row: -1, col: res.selected[0] ?? hi });
      checkDirty();
      announce(n > 1 ? `Duplicated ${n} columns` : 'Duplicated column');
    } else if (act === 'col-freeze') {
      stopEdit();
      syncActiveCellFromDom();
      if (freezeCols !== hi + 1) {
        pushUndo();
        freezeCols = hi + 1;
        applyEditStickyOffsets();
        checkDirty();
      }
      closeCtxMenu();
    } else if (act === 'col-unfreeze') {
      stopEdit();
      syncActiveCellFromDom();
      if (freezeCols !== 1) {
        pushUndo();
        freezeCols = 1;
        applyEditStickyOffsets();
        checkDirty();
      }
      closeCtxMenu();
    } else if (act === 'table-reset-widths') {
      stopEdit();
      syncActiveCellFromDom();
      pushUndo();
      widthsPersisted = false;
      hasColWidths = false;
      colWidths = [];
      callbacks.onResetWidths?.();
      renderGrid({ row: -1, col: lo });
      announce('Reset column widths to auto');
    } else if (act === 'col-del') {
      deleteSelectedCols(sel);
    } else if (act === 'table-select') {
      stopEdit();
      closeCtxMenu();
      selectCell({ row: 0, col: 0 });
      selectCell({ row: gridRowCount() - 1, col: headers.length - 1 }, true);
      gridWrap.focus({ preventScroll: true });
      announce(`Selected table (${gridRowCount()} rows, ${headers.length} columns)`);
    } else if (act === 'table-move-up') {
      if (callbacks.onMoveUp && (callbacks.canMoveUp?.() ?? true)) {
        closeCtxMenu();
        commit();
        callbacks.onMoveUp();
      }
    } else if (act === 'table-move-down') {
      if (callbacks.onMoveDown && (callbacks.canMoveDown?.() ?? true)) {
        closeCtxMenu();
        commit();
        callbacks.onMoveDown();
      }
    } else if (act === 'table-del') {
      closeCtxMenu();
      cleanup();
      callbacks.onDelete?.();
    }
  });

  const processWrapMouseMove = (move: { target: HTMLElement | null; clientX: number; clientY: number }) => {
    if (cleanedUp) return;
    const target = move.target;
    if (!target) return;
    // Keep the insert button in place while the pointer is on it (its hit area reaches past the border band).
    if (target.closest('.sb-table-insert-marker')) return;
    if (target.closest('.sb-col-resize-handle')) {
      hideInsertMarker();
      return;
    }
    if (target.closest('.sb-col-handle-btn, .sb-row-handle-btn, .sb-table-ctx-menu, .sb-block-gutter')) {
      cancelHideHandles();
      hideInsertMarker();
      return;
    }
    const tr = target.closest('tbody tr') as HTMLTableRowElement | null;
    const headTr = target.closest('thead tr') as HTMLElement | null;
    const headCell = target.closest('thead th') as HTMLElement | null;
    let hoveredRowIdx: number | null = null;
    if (tr && tr.dataset.rowIdx !== undefined) {
      cancelHideHandles();
      hoveredRowIdx = Number(tr.dataset.rowIdx);
      activeRowIdx = hoveredRowIdx;
      positionRowHandle(activeRowIdx);
      if (menuState?.kind !== 'col') hideColHandle();
    } else if (headTr) {
      cancelHideHandles();
      activeRowIdx = -1;
      positionRowHandle(-1);
      if (headCell && headCell.dataset.colIdx !== undefined) {
        activeColIdx = Number(headCell.dataset.colIdx);
        positionColHandle(activeColIdx);
      } else if (menuState?.kind !== 'col') {
        hideColHandle();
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
    const gridLeft = gridRect.left;
    const gridRight = Math.min(tableRect.right, gridRect.right);
    const headerBottom = thead?.getBoundingClientRect().bottom ?? tableRect.top;
    const bodyRows = tbody?.children;
    const hit = resolveInsertTargetFast(
      { x: move.clientX, y: move.clientY },
      { left: gridLeft, right: gridRight, top: tableRect.top, bottom: tableRect.bottom, headerBottom },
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
    const side = hit.axis === 'row' ? (getRowInsertEdgeSide(move.clientX, gridLeft, gridRight) ?? 'left') : undefined;
    const layout = computeInsertLayout({
      axis: hit.axis,
      pos: hit.pos,
      tableTop: tableRect.top,
      tableBottom: tableRect.bottom,
      gridLeft,
      gridRight,
      wrapLeft: wrapRect.left,
      wrapTop: wrapRect.top,
      side,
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
      hideRowHandle();
    }
  };

  const onWrapMouseMove = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.sb-table-insert-marker')) {
      cancelWrapMoveRaf();
      return;
    }
    pendingWrapMove = { target, clientX: e.clientX, clientY: e.clientY };
    if (wrapMoveRafId !== null) return;
    let ranSync = false;
    const id = requestAnimationFrame(() => {
      ranSync = true;
      wrapMoveRafId = null;
      const move = pendingWrapMove;
      pendingWrapMove = null;
      if (move) processWrapMouseMove(move);
    });
    if (!ranSync) wrapMoveRafId = id;
  };

  const onGridScroll = () => {
    cancelWrapMoveRaf();
    if (activeRowIdx !== null && rowHandleBtn.style.display !== 'none') {
      positionRowHandle(activeRowIdx);
    }
    if (activeColIdx !== null && colHandleBtn.style.display !== 'none') {
      positionColHandle(activeColIdx);
    }
    hideInsertMarker();
  };

  const onWrapMouseLeave = () => {
    cancelWrapMoveRaf();
    if (!menuState) scheduleHideHandles();
    hideInsertMarker();
  };

  rowHandleBtn.addEventListener('mouseenter', cancelHideHandles);
  colHandleBtn.addEventListener('mouseenter', cancelHideHandles);
  wrap.addEventListener('mousemove', onWrapMouseMove);
  gridWrap.addEventListener('scroll', onGridScroll);
  wrap.addEventListener('mouseleave', onWrapMouseLeave);

  gridWrap.addEventListener('input', (e) => {
    if (editingCell) {
      convertTypedListMarker(editingCell);
      cellUndo.record(editingCell, e);
      const afterVal = syncCellFromDom(editingCell);
      if (!isCurrentlyDirty && afterVal !== editStartCellVal) {
        notifyDirty(true);
      }
      emitChange({ ...historyMetaForInput(e), newRun });
      newRun = false;
    } else if (!isCurrentlyDirty) {
      checkDirty();
    }
  });

  // Mouse: single-click edits a cell; Shift+click or dragging across cells selects a range.
  // Clicks inside the cell being edited keep native caret/text selection until crossing into another cell.
  const cellPosOf = (el: HTMLElement): CellPos | null => {
    const cell = el.closest('th, td')?.querySelector('.sb-cell-editable') as HTMLElement | null;
    if (!cell) return null;
    return { row: Number(cell.dataset.row) + 1, col: Number(cell.dataset.col) };
  };

  gridWrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    let pos = cellPosOf(target);
    if (!pos) {
      stopEdit();
      prunePendingEmptyRowIfLeft();
      return;
    }
    const cell = target.closest('th, td') as HTMLElement;
    const editableEl = cell.querySelector('.sb-cell-editable') as HTMLElement | null;

    if (e.shiftKey) {
      e.preventDefault();
      editDragOrigin = null;
      pendingClickEdit = null;
      stopEdit();
      const removedIdx = prunePendingEmptyRowIfLeft(pos.row);
      if (removedIdx >= 0 && pos.row - 1 > removedIdx) {
        pos = { row: pos.row - 1, col: pos.col };
      }
      gridWrap.focus({ preventScroll: true });
      selectCell(pos, true);
      dragSelecting = true;
      return;
    }

    if (editingCell && editingCell.parentElement === cell) {
      editDragOrigin = pos;
      return;
    }

    e.preventDefault();
    editDragOrigin = null;
    gridWrap.focus({ preventScroll: true });
    stopEdit();
    const removedIdx = prunePendingEmptyRowIfLeft(pos.row);
    if (removedIdx >= 0 && pos.row - 1 > removedIdx) {
      pos = { row: pos.row - 1, col: pos.col };
    }
    selectCell(pos, false);
    dragSelecting = true;
    pendingClickEdit =
      editableEl ? { cell: editableEl, pos, x: e.clientX, y: e.clientY } : null;
  });

  const onDocMouseMove = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (editDragOrigin && target && gridWrap.contains(target)) {
      const pos = cellPosOf(target);
      if (pos && (pos.row !== editDragOrigin.row || pos.col !== editDragOrigin.col)) {
        const origin = editDragOrigin;
        editDragOrigin = null;
        stopEdit();
        if (typeof window !== 'undefined') {
          window.getSelection()?.removeAllRanges();
        }
        gridWrap.focus({ preventScroll: true });
        activeCell = clampPos(origin, gridRowCount(), headers.length);
        rangeEnd = null;
        dragSelecting = true;
        selectCell(pos, true);
        return;
      }
    }
    if (!dragSelecting) return;
    const pos = target ? cellPosOf(target) : null;
    if (!pos || !target || !gridWrap.contains(target)) return;
    if (pendingClickEdit && (pos.row !== pendingClickEdit.pos.row || pos.col !== pendingClickEdit.pos.col)) {
      pendingClickEdit = null;
    }
    const end = rangeEnd ?? activeCell;
    if (end && end.row === pos.row && end.col === pos.col) return;
    selectCell(pos, true);
  };
  const onDocMouseUp = () => {
    editDragOrigin = null;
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
    syncActiveCellFromDom();
    return [headers, ...rows];
  };

  const clearSelectedCells = () => {
    const rect = currentRect();
    if (!rect) return;
    const grid = selectedGrid();
    pushUndo();
    clearRect(grid, rect);
    const keepActive = activeCell as CellPos;
    const keepEnd = rangeEnd;
    renderGrid({ row: keepActive.row - 1, col: keepActive.col });
    if (keepEnd) selectCell(keepEnd, true);
    checkDirty();
  };

  // Copy/cut/paste/clear for the selected range (not while editing text inside a cell).
  gridWrap.addEventListener('copy', (e) => {
    const rect = currentRect();
    if (editingCell || !rect) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', rectToTsv(selectedGrid(), rect));
  });

  gridWrap.addEventListener('cut', (e) => {
    const rect = currentRect();
    if (editingCell || !rect) return;
    e.preventDefault();
    const tsv = rectToTsv(selectedGrid(), rect);
    e.clipboardData?.setData('text/plain', tsv);
    clearSelectedCells();
    const count = rectCellCount(rect);
    callbacks.onCopyTsv(tsv, count > 1 ? `Cut ${count} cells` : 'Cut cell');
    announce(count > 1 ? `Cut ${count} cells` : 'Cut cell');
  });

  gridWrap.addEventListener('paste', (e) => {
    const inCell = (e.target as HTMLElement).closest('.sb-cell-editable') as HTMLElement | null;
    const dt = e.clipboardData;
    const html = dt?.getData('text/html') ?? '';
    const text = dt?.getData('text/plain') ?? '';
    const isEditingThisCell = Boolean(editingCell && inCell === editingCell);

    let targetRect: CellRect | null;
    if (isEditingThisCell && inCell) {
      const start = cellPosOf(inCell);
      targetRect = start ? { r1: start.row, c1: start.col, r2: start.row, c2: start.col } : null;
    } else {
      targetRect = currentRect();
    }
    if (!targetRect) return;

    const hasImages = Boolean(
      (dt?.items && Array.from(dt.items).some((it) => it.kind === 'file' && it.type.startsWith('image/'))) ||
      (dt?.files && Array.from(dt.files).some((f) => f.type.startsWith('image/')))
    );
    if (!html && !text && !hasImages) return;

    const sel = isEditingThisCell && typeof window !== 'undefined' ? window.getSelection() : null;
    const activeRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    const selectedText = activeRange && !activeRange.collapsed ? activeRange.toString() : '';

    const applyMatrix = (matrix: string[][], rectForPaste: CellRect) => {
      if (matrix.length === 0) return;
      stopEdit();
      syncActiveCellFromDom();
      pushUndo();
      const data = currentTableData();
      const pasteRes = applyPasteMatrix(data, matrix, rectForPaste);
      applyTableData(data);
      renderGrid({ row: pasteRes.rect.r1 - 1, col: pasteRes.rect.c1 });
      selectCell({ row: pasteRes.rect.r1, col: pasteRes.rect.c1 });
      if (pasteRes.rect.r2 !== pasteRes.rect.r1 || pasteRes.rect.c2 !== pasteRes.rect.c1) {
        selectCell({ row: pasteRes.rect.r2, col: pasteRes.rect.c2 }, true);
      }
      checkDirty();
      const filledCount = rectCellCount(pasteRes.rect);
      announce(filledCount > 1 ? `Pasted into ${filledCount} cells` : 'Pasted cell');
    };

    const insertInlineInCell = (md: string, range: Range | null, selection: Selection | null) => {
      if (!inCell || !range || !selection || !inCell.contains(range.commonAncestorContainer)) return false;
      range.deleteContents();
      const tmp = document.createElement('div');
      tmp.innerHTML = renderTableCellHtml(md, renderInlineMarkdown);
      const frag = document.createDocumentFragment();
      let lastInserted: Node | null = null;
      while (tmp.firstChild) {
        lastInserted = tmp.firstChild;
        frag.appendChild(tmp.firstChild);
      }
      if (lastInserted) {
        range.insertNode(frag);
        replaceInlineImagesWithEditableLinks(inCell);
        callbacks.onContentRendered?.(inCell);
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
      cellUndo.record(inCell, { kind: 'discrete' });
      syncCellFromDom(inCell);
      checkDirty();
      return true;
    };

    const applyResult = (
      result: ReturnType<typeof convertClipboardToMarkdown>,
      rectForPaste: CellRect,
      savedRange: Range | null
    ): boolean => {
      if (result.kind === 'empty') return false;
      if (result.kind === 'markdownWithWarnings') {
        for (const w of result.warnings) callbacks.onPasteWarning?.(w);
      }
      if (result.kind === 'table') {
        applyMatrix(result.grid, rectForPaste);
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
          applyMatrix([[imgMd]], rectForPaste);
        });
        return true;
      }
      const md = result.markdown.replace(/\r\n/g, '\n');
      if (!md) return false;
      if (isEditingThisCell) {
        if (text.includes('\t')) {
          applyMatrix(parseTsvClipboard(text), rectForPaste);
          return true;
        }
        if (
          result.kind === 'markdown' ||
          result.kind === 'markdownWithWarnings' ||
          text.includes('\n') ||
          md.includes('\n')
        ) {
          return insertInlineInCell(md.replace(/\r?\n/g, '<br>'), savedRange, sel);
        }
        // Plain single-line text inside editing cell: let native paste handle it cleanly.
        return false;
      }
      const matrix =
        text.includes('\t') || (result.kind === 'plain' && text.includes('\n'))
          ? parseTsvClipboard(text)
          : [[md.replace(/\r?\n/g, '<br>')]];
      applyMatrix(matrix, rectForPaste);
      return true;
    };

    if (hasImages) {
      e.preventDefault();
      const savedRect = targetRect;
      const savedRange = activeRange ? activeRange.cloneRange() : null;
      void extractClipboardImages(dt).then((images) => {
        if (cleanedUp) return;
        const result = convertClipboardToMarkdown({ html, text, images, selectedText });
        applyResult(result, savedRect, savedRange);
      });
      return;
    }

    const result = convertClipboardToMarkdown({ html, text, selectedText });
    if (isEditingThisCell && result.kind === 'plain' && !text.includes('\t') && !text.includes('\n')) {
      return;
    }
    if (applyResult(result, targetRect, activeRange)) {
      e.preventDefault();
    }
  });

  const commit = () => {
    syncStateFromDom();
    rows = pruneBlankTableRows(rows);
    freezeRows = Math.max(1, Math.min(freezeRows, rows.length + 1));
    const md = serializeTableMarkdown(headers, alignments, rows);
    if (widthsPersisted && hasColWidths && haveWidthsChanged()) {
      callbacks.onWidthsChange?.([...colWidths]);
    }
    const freezeChanged = haveFreezeChanged();
    const changed = md !== initialSerializedMd || freezeChanged;
    cleanup();
    if (changed) {
      callbacks.onSave(
        md,
        widthsPersisted && hasColWidths ? colWidths : undefined,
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

  const detach = () => {
    if (cleanedUp) return;
    cleanup();
    wrap.remove();
    for (const child of Array.from(blockEl.childNodes)) {
      if (child !== gutterEl) {
        blockEl.removeChild(child);
      }
    }
    if (gutterEl && gutterEl.parentNode === blockEl) {
      blockEl.insertBefore(savedChildren, gutterEl);
    } else {
      blockEl.appendChild(savedChildren);
    }
  };

  const stepCell = (direction: 'undo' | 'redo') => {
    if (!editingCell || !cellUndo.step(editingCell, direction)) return false;
    syncCellFromDom(editingCell);
    return true;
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
    if (
      !wrap.contains(target) &&
      !toolbar.contains(target) &&
      !ctxMenu.contains(target) &&
      !rowHandleBtn.contains(target) &&
      !colHandleBtn.contains(target) &&
      !insertMarkerBtn.contains(target)
    ) {
      prunePendingEmptyRowIfLeft();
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
    const isMod = (e.ctrlKey || e.metaKey) && !e.altKey;
    const lowerKey = e.key.toLowerCase();

    if (isMod && !e.shiftKey && lowerKey === 's') {
      e.preventDefault();
      commit();
      return;
    }

    if (isMod && lowerKey === 'z' && !e.shiftKey) {
      const canUndoWhileEditing =
        editingCell !== null &&
        serializeTableCellHtml(editingCell, inlineNodeToMarkdown) === editStartCellVal;
      if (!editingCell || canUndoWhileEditing) {
        e.preventDefault();
        e.stopPropagation();
        if (undoStack.length > 0) {
          if (editingCell) {
            editingCell.contentEditable = 'false';
            editingCell.parentElement?.classList.remove('sb-cell-editing');
            editingCell = null;
          }
          syncActiveCellFromDom();
          redoStack.push(captureSnapshot());
          if (redoStack.length > MAX_UNDO) redoStack.shift();
          const snap = undoStack.pop()!;
          restoreSnapshot(snap);
          announce('Undid table change');
        }
        return;
      }
    }

    if (isMod && ((lowerKey === 'y' && !e.shiftKey) || (lowerKey === 'z' && e.shiftKey))) {
      if (!editingCell) {
        e.preventDefault();
        e.stopPropagation();
        if (redoStack.length > 0) {
          syncActiveCellFromDom();
          undoStack.push(captureSnapshot());
          if (undoStack.length > MAX_UNDO) undoStack.shift();
          const snap = redoStack.pop()!;
          restoreSnapshot(snap);
          announce('Redid table change');
        }
        return;
      }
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

    if (menuState && !editingCell && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      e.stopPropagation();
      if (menuState.kind === 'row') {
        deleteSelectedRows(menuState.sel);
      } else {
        deleteSelectedCols(menuState.sel);
      }
      return;
    }

    {
      const target = e.target as HTMLElement;
      const inWrap = target === wrap || wrap.contains(target);
      if (!editingCell && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && inWrap) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          const delta: -1 | 1 = e.key === 'ArrowUp' ? -1 : 1;
          const targetRows =
            menuState?.kind === 'row'
              ? menuState.sel
              : activeCell
                ? rangeIndices(
                    Math.min(activeCell.row, (rangeEnd ?? activeCell).row) - 1,
                    Math.max(activeCell.row, (rangeEnd ?? activeCell).row) - 1
                  )
                : [];
          if (targetRows.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            shiftSelectedRows(delta, targetRows, menuState !== null);
          }
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const delta: -1 | 1 = e.key === 'ArrowLeft' ? -1 : 1;
          const targetCols =
            menuState?.kind === 'col'
              ? menuState.sel
              : activeCell
                ? rangeIndices(
                    Math.min(activeCell.col, (rangeEnd ?? activeCell).col),
                    Math.max(activeCell.col, (rangeEnd ?? activeCell).col)
                  )
                : [];
          if (targetCols.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            shiftSelectedCols(delta, targetCols, menuState !== null);
          }
          return;
        }
      }

      const inGrid = target === gridWrap || gridWrap.contains(target);
      if (!inGrid) return;

      const moveSelectionBy = (dRow: number, dCol: number, extend: boolean) => {
        const from = (extend ? rangeEnd : null) ?? activeCell ?? { row: 1, col: 0 };
        let nextRow = from.row + dRow;
        if (!extend && dRow !== 0) {
          const removedIdx = prunePendingEmptyRowIfLeft(nextRow);
          if (removedIdx >= 0 && nextRow - 1 > removedIdx) {
            nextRow -= 1;
          }
        }
        selectCell({ row: nextRow, col: from.col + dCol }, extend);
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

      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const cols = headers.length;
        const total = gridRowCount() * cols;
        const cur = activeCell ?? (editCell ? cellPosOf(editCell) : null);
        if (!cur || total === 0) return;
        e.preventDefault();
        const curIndex = cur.row * cols + cur.col;
        const nextIndex = curIndex + (e.shiftKey ? -1 : 1);
        if (nextIndex < 0 || nextIndex >= total) {
          stopEdit();
          commit();
          return;
        }
        let nextPos = { row: Math.floor(nextIndex / cols), col: nextIndex % cols };
        stopEdit();
        if (nextPos.row !== cur.row) {
          const removedIdx = prunePendingEmptyRowIfLeft(nextPos.row);
          if (removedIdx >= 0 && nextPos.row - 1 > removedIdx) {
            nextPos = { row: nextPos.row - 1, col: nextPos.col };
          }
        }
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
  // With `onContentChange`, the document history has each cell change, so it does Undo for the cells too.
  return { commit, cancel, detach, stepCell: callbacks.onContentChange ? undefined : stepCell };
}
