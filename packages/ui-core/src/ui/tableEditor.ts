import { parseSpecBlocks, serializeTableMarkdown, type SpecBlock } from '../markdown/parser.ts';
import { renderInlineMarkdown } from '../markdown/renderer.ts';
import { inlineNodeToMarkdown, parseTsvClipboard } from '../markdown/richSerializer.ts';
import {
  computeFitToWidthColumnWidths,
  renderTableCellHtml,
  serializeTableCellHtml,
} from '../markdown/tableCells.ts';
import {
  applyInlineFormat,
  createEditorToolbar,
  openLinkPopover,
  positionFloatingToolbar,
  type EditorHandle,
} from './blockEditor.ts';
import { iconSvg } from './icons.ts';
import { closeActiveMoveMenu } from './leftMoveTab.ts';
import { handleEditorFormattingShortcut, handleListIndentKeyDown } from './richEditHelpers.ts';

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
}

const SVG_ATTRS =
  'width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICON_MORE_VERT = `<svg ${SVG_ATTRS}><circle cx="8" cy="3.5" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="12.5" r="1" fill="currentColor" stroke="none"/></svg>`;
const ICON_ARROW_UP = `<svg ${SVG_ATTRS}><path d="M8 12V4"/><path d="M4.5 7.5L8 4l3.5 3.5"/></svg>`;
const ICON_ARROW_DOWN = `<svg ${SVG_ATTRS}><path d="M8 4v8"/><path d="M4.5 8.5L8 12l3.5-3.5"/></svg>`;
const ICON_PLUS = `<svg ${SVG_ATTRS}><path d="M8 3.5v9"/><path d="M3.5 8h9"/></svg>`;
const ICON_COPY = `<svg ${SVG_ATTRS}><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1"/><path d="M10.5 3H4a1 1 0 0 0-1 1v6.5"/></svg>`;
const ICON_TRASH = `<svg ${SVG_ATTRS}><path d="M3 4.5h10"/><path d="M6 4.5V3h4v1.5"/><path d="M4.5 4.5l.7 8.2a1 1 0 0 0 1 .8h3.6a1 1 0 0 0 1-.8l.7-8.2"/></svg>`;
const ICON_PIN = iconSvg('pin', 14);

export function mountTableEditor(
  blockEl: HTMLElement,
  block: SpecBlock,
  callbacks: TableEditorCallbacks,
  initialCell?: { row: number; col: number },
  initialColWidths?: number[]
): EditorHandle {
  blockEl.innerHTML = '';
  blockEl.classList.add('sb-editing');

  const initialHeaders = [...(block.table?.headers ?? ['Col 1', 'Col 2'])];
  const initialAlignments = [...(block.table?.alignments ?? initialHeaders.map(() => 'left' as const))];
  const initialRows = (block.table?.rows ?? [['', '']]).map((r) => [...r]);
  const initialFreezeCols = Math.max(1, block.table?.freezeCols ?? 1);
  const initialFreezeRows = Math.max(1, block.table?.freezeRows ?? 1);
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
  let isRawMode = false;
  let focusedCell: HTMLElement | null = null;
  let activeResizeCleanup: (() => void) | null = null;
  let activeRowIdx: number | null = null;
  let activeColIdx: number | null = null;
  let menuState: { kind: 'row'; idx: number } | { kind: 'col'; idx: number } | null = null;
  let isCurrentlyDirty = false;
  let cleanedUp = false;

  const wrap = document.createElement('div');
  wrap.className = 'sb-table-editor';
  wrap.style.position = 'relative';

  const toolbar = createEditorToolbar(
    `
    <button type="button" class="sb-btn sb-btn-compact sb-fit-table" aria-label="Fit table to current UI width" title="Fit table to current UI width">${iconSvg('fit-width', 14)}<span>Fit</span></button>
    <button type="button" class="sb-btn sb-btn-compact sb-copy-table" aria-label="Copy Table as TSV" title="Copy Table as TSV">TSV</button>
    <button type="button" class="sb-btn sb-btn-compact sb-raw-toggle" title="Toggle Raw Markdown">Raw</button>
    <span class="sb-toolbar-sep"></span>
    <button type="button" class="sb-btn sb-btn-compact primary sb-edit-done" title="Done (Ctrl+S)">Done</button>
    <button type="button" class="sb-btn sb-btn-compact sb-edit-cancel" title="Cancel (Esc)">Cancel</button>
    `,
    blockEl,
    callbacks.toolbarHost
  );

  const gridWrap = document.createElement('div');
  gridWrap.className = 'spec-table-wrap sb-table-grid-wrap';
  gridWrap.tabIndex = 0;
  gridWrap.setAttribute('role', 'region');
  gridWrap.setAttribute('aria-label', 'Edit specification table');
  gridWrap.setAttribute('data-freeze-cols', String(freezeCols));
  gridWrap.setAttribute('data-freeze-rows', String(freezeRows));

  const rawTextarea = document.createElement('textarea');
  rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
  rawTextarea.value = block.raw;
  rawTextarea.rows = Math.max(5, block.raw.split(/\r?\n/).length + 1);
  rawTextarea.style.display = 'none';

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
  colHandleBtn.innerHTML = ICON_MORE_VERT;
  colHandleBtn.style.position = 'absolute';
  colHandleBtn.style.display = 'none';

  const ctxMenu = document.createElement('div');
  ctxMenu.className = 'sb-table-ctx-menu';
  ctxMenu.setAttribute('role', 'menu');
  ctxMenu.style.position = 'absolute';
  ctxMenu.style.display = 'none';

  wrap.append(gridWrap, rawTextarea, rowHandleBtn, colHandleBtn, ctxMenu);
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

  const checkDirty = () => {
    if (isRawMode) {
      notifyDirty(rawTextarea.value !== block.raw);
      return;
    }
    syncStateFromDom();
    const md = serializeTableMarkdown(headers, alignments, rows);
    notifyDirty(md !== initialSerializedMd || haveFreezeChanged());
  };

  const toTsv = (data: string[][]) =>
    data.map((row) => row.map((c) => c.replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t')).join('\n');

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
    table.querySelectorAll('tr').forEach((tr) => {
      for (let i = 0; i < tr.children.length; i++) {
        const cell = tr.children[i] as HTMLElement;
        if (i < freezeCols) {
          cell.classList.add('freeze-col');
          cell.dataset.freezeIdx = String(i);
          cell.style.left = `${offsets[i] ?? 0}px`;
        } else {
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

  const hideHandles = () => {
    rowHandleBtn.classList.remove('visible');
    colHandleBtn.classList.remove('visible');
    rowHandleBtn.style.display = 'none';
    colHandleBtn.style.display = 'none';
  };

  const closeCtxMenu = () => {
    menuState = null;
    ctxMenu.style.display = 'none';
    ctxMenu.innerHTML = '';
    rowHandleBtn.setAttribute('aria-expanded', 'false');
    colHandleBtn.setAttribute('aria-expanded', 'false');
    clearTableSelectionHighlight();
  };

  const positionRowHandle = (rowIdx: number) => {
    if (isRawMode) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
      return;
    }
    const tr = gridWrap.querySelector(`tbody tr[data-row-idx="${rowIdx}"]`) as HTMLElement | null;
    if (!tr) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const trRect = tr.getBoundingClientRect();
    const gridRect = gridWrap.getBoundingClientRect();
    rowHandleBtn.style.display = 'inline-flex';
    rowHandleBtn.classList.add('visible');
    rowHandleBtn.style.top = `${Math.round(trRect.top - wrapRect.top + Math.max(2, (trRect.height - 20) / 2))}px`;
    rowHandleBtn.style.left = `${Math.round(gridRect.left - wrapRect.left - 22)}px`;
  };

  const positionColHandle = (colIdx: number) => {
    if (isRawMode) {
      colHandleBtn.classList.remove('visible');
      colHandleBtn.style.display = 'none';
      return;
    }
    const th = gridWrap.querySelector(`thead th[data-col-idx="${colIdx}"]`) as HTMLElement | null;
    if (!th) {
      colHandleBtn.classList.remove('visible');
      colHandleBtn.style.display = 'none';
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const thRect = th.getBoundingClientRect();
    const gridRect = gridWrap.getBoundingClientRect();
    if (thRect.width > 0 && (thRect.right < gridRect.left + 12 || thRect.left > gridRect.right - 12)) {
      colHandleBtn.classList.remove('visible');
      colHandleBtn.style.display = 'none';
      return;
    }
    colHandleBtn.style.display = 'inline-flex';
    colHandleBtn.classList.add('visible');
    colHandleBtn.style.top = `${Math.round(thRect.top - wrapRect.top + 3)}px`;
    const visibleRight = gridRect.width > 0 ? Math.min(gridRect.right, thRect.right) : thRect.right;
    colHandleBtn.style.left = `${Math.round(visibleRight - wrapRect.left - 24)}px`;
  };

  const renderGrid = (focusTarget?: { row: number; col: number }) => {
    closeCtxMenu();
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
      cell.contentEditable = 'true';
      cell.dataset.row = '-1';
      cell.dataset.col = String(colIdx);
      cell.innerHTML = renderTableCellHtml(header, renderInlineMarkdown);

      const resizeHandle = document.createElement('span');
      resizeHandle.className = 'sb-col-resize-handle';
      resizeHandle.dataset.col = String(colIdx);
      resizeHandle.title = 'Drag to resize column';
      resizeHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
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
          applyEditStickyOffsets();
          if (activeColIdx === colIdx) positionColHandle(colIdx);
          checkDirty();
        };

        const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          activeResizeCleanup = null;
          if (hasColWidths && colWidths.length > 0) {
            callbacks.onWidthsChange?.([...colWidths]);
          }
          checkDirty();
        };

        activeResizeCleanup?.();
        activeResizeCleanup = onMouseUp;
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      });

      th.append(cell, resizeHandle);
      headRow.appendChild(th);
    });

    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.forEach((row, rowIdx) => {
      const tr = document.createElement('tr');
      tr.dataset.rowIdx = String(rowIdx);

      headers.forEach((_, colIdx) => {
        const td = document.createElement('td');
        td.dataset.colIdx = String(colIdx);
        if (colIdx < freezeCols) {
          td.classList.add('freeze-col');
          td.dataset.freezeIdx = String(colIdx);
        }
        const cell = document.createElement('div');
        cell.className = 'sb-cell-editable';
        cell.contentEditable = 'true';
        cell.dataset.row = String(rowIdx);
        cell.dataset.col = String(colIdx);
        cell.innerHTML = renderTableCellHtml(row[colIdx] ?? '', renderInlineMarkdown);
        td.appendChild(cell);
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    gridWrap.appendChild(table);
    applyEditStickyOffsets();
    requestAnimationFrame(() => applyEditStickyOffsets());

    if (focusTarget) {
      const next = gridWrap.querySelector(
        `.sb-cell-editable[data-row="${focusTarget.row}"][data-col="${focusTarget.col}"]`
      ) as HTMLElement | null;
      if (next) {
        focusedCell = next;
        next.focus();
      }
    }
  };

  renderGrid(initialCell);

  const openCtxMenu = (kind: 'row' | 'col', idx: number, anchorBtn: HTMLElement) => {
    if (menuState && menuState.kind === kind && menuState.idx === idx) {
      closeCtxMenu();
      return;
    }
    clearTableSelectionHighlight();
    menuState = { kind, idx };
    if (kind === 'row') {
      rowHandleBtn.setAttribute('aria-expanded', 'true');
      colHandleBtn.setAttribute('aria-expanded', 'false');
      gridWrap.querySelector(`tbody tr[data-row-idx="${idx}"]`)?.classList.add('sb-table-row-selected');
      const targetFreezeRows = idx + 2;
      const freezeBtnHtml =
        freezeRows !== targetFreezeRows
          ? `<button type="button" class="sb-ctx-item" data-menu-act="row-freeze">${ICON_PIN}<span>Freeze up to row ${idx + 1}</span></button>`
          : '';
      const unfreezeBtnHtml =
        freezeRows > 1
          ? `<button type="button" class="sb-ctx-item" data-menu-act="row-unfreeze">${ICON_PIN}<span>Unfreeze rows</span></button>`
          : '';
      ctxMenu.innerHTML = `
        <button type="button" class="sb-ctx-item" data-menu-act="row-up" ${idx <= 0 ? 'disabled' : ''}>${ICON_ARROW_UP}<span>Move Up</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="row-down" ${idx >= rows.length - 1 ? 'disabled' : ''}>${ICON_ARROW_DOWN}<span>Move Down</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="row-insert-above">${ICON_PLUS}<span>Insert Above</span></button>
        <button type="button" class="sb-ctx-item" data-menu-act="row-insert-below">${ICON_PLUS}<span>Insert Below</span></button>
        ${freezeBtnHtml}
        ${unfreezeBtnHtml}
        <button type="button" class="sb-ctx-item" data-menu-act="row-copy">${ICON_COPY}<span>Copy Row TSV</span></button>
        <button type="button" class="sb-ctx-item sb-ctx-danger" data-menu-act="row-del" ${rows.length <= 1 ? 'disabled' : ''}>${ICON_TRASH}<span>Delete Row</span></button>
      `;
    } else {
      colHandleBtn.setAttribute('aria-expanded', 'true');
      rowHandleBtn.setAttribute('aria-expanded', 'false');
      gridWrap
        .querySelectorAll(`thead th[data-col-idx="${idx}"], tbody td[data-col-idx="${idx}"]`)
        .forEach((cell) => cell.classList.add('sb-table-col-selected'));
      const targetFreezeCols = idx + 1;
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
        <button type="button" class="sb-ctx-item" data-menu-act="col-copy">${ICON_COPY}<span>Copy Col TSV</span></button>
        <button type="button" class="sb-ctx-item sb-ctx-danger" data-menu-act="col-del" ${headers.length <= 1 ? 'disabled' : ''}>${ICON_TRASH}<span>Delete Col</span></button>
      `;
    }

    ctxMenu.style.display = 'block';
    const wrapRect = wrap.getBoundingClientRect();
    const btnRect = anchorBtn.getBoundingClientRect();
    const menuWidth = ctxMenu.offsetWidth || 180;
    const rawLeft = btnRect.left - wrapRect.left;
    const clampedLeft = Math.max(0, Math.min(Math.max(0, wrap.clientWidth - menuWidth), rawLeft));
    ctxMenu.style.top = `${Math.round(btnRect.bottom - wrapRect.top + 4)}px`;
    ctxMenu.style.left = `${Math.round(clampedLeft)}px`;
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

  rowHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeRowIdx !== null && activeRowIdx >= 0 && activeRowIdx < rows.length) {
      openCtxMenu('row', activeRowIdx, rowHandleBtn);
    }
  });

  colHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeColIdx !== null && activeColIdx >= 0 && activeColIdx < headers.length) {
      openCtxMenu('col', activeColIdx, colHandleBtn);
    }
  });

  ctxMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-menu-act]') as HTMLButtonElement | null;
    if (!btn || btn.disabled || !menuState) return;
    const act = btn.dataset.menuAct;
    const idx = menuState.idx;
    const activeCol = Math.max(0, Number(focusedCell?.dataset.col ?? 0));
    syncStateFromDom();

    if (act === 'row-up' && idx > 0) {
      [rows[idx - 1], rows[idx]] = [rows[idx], rows[idx - 1]];
      renderGrid({ row: idx - 1, col: activeCol });
      checkDirty();
    } else if (act === 'row-down' && idx < rows.length - 1) {
      [rows[idx + 1], rows[idx]] = [rows[idx], rows[idx + 1]];
      renderGrid({ row: idx + 1, col: activeCol });
      checkDirty();
    } else if (act === 'row-insert-above') {
      rows.splice(idx, 0, headers.map(() => ''));
      renderGrid({ row: idx, col: activeCol });
      checkDirty();
    } else if (act === 'row-insert-below') {
      rows.splice(idx + 1, 0, headers.map(() => ''));
      renderGrid({ row: idx + 1, col: activeCol });
      checkDirty();
    } else if (act === 'row-freeze') {
      freezeRows = idx + 2;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'row-unfreeze') {
      freezeRows = 1;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'row-copy') {
      callbacks.onCopyTsv(toTsv([rows[idx] ?? []]), `Row ${idx + 1}`);
      closeCtxMenu();
    } else if (act === 'row-del' && rows.length > 1) {
      rows.splice(idx, 1);
      freezeRows = Math.max(1, Math.min(freezeRows, rows.length + 1));
      renderGrid({ row: Math.min(idx, rows.length - 1), col: activeCol });
      checkDirty();
    } else if (act === 'col-insert-left') {
      headers.splice(idx, 0, `Col ${headers.length + 1}`);
      alignments.splice(idx, 0, 'left');
      if (hasColWidths) colWidths.splice(idx, 0, 140);
      rows.forEach((r) => r.splice(idx, 0, ''));
      renderGrid({ row: -1, col: idx });
      checkDirty();
    } else if (act === 'col-insert-right') {
      headers.splice(idx + 1, 0, `Col ${headers.length + 1}`);
      alignments.splice(idx + 1, 0, 'left');
      if (hasColWidths) colWidths.splice(idx + 1, 0, 140);
      rows.forEach((r) => r.splice(idx + 1, 0, ''));
      renderGrid({ row: -1, col: idx + 1 });
      checkDirty();
    } else if (act === 'col-freeze') {
      freezeCols = idx + 1;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'col-unfreeze') {
      freezeCols = 1;
      applyEditStickyOffsets();
      closeCtxMenu();
      checkDirty();
    } else if (act === 'col-copy') {
      const colValues = [headers[idx] ?? '', ...rows.map((r) => r[idx] ?? '')];
      callbacks.onCopyTsv(colValues.join('\n'), `Column ${headers[idx] || idx + 1}`);
      closeCtxMenu();
    } else if (act === 'col-del' && headers.length > 1) {
      headers.splice(idx, 1);
      alignments.splice(idx, 1);
      if (hasColWidths && colWidths.length > idx) {
        colWidths.splice(idx, 1);
      }
      rows.forEach((r) => r.splice(idx, 1));
      freezeCols = Math.max(1, Math.min(freezeCols, headers.length));
      renderGrid({ row: -1, col: Math.min(idx, headers.length - 1) });
      checkDirty();
    }
  });

  gridWrap.addEventListener('mousemove', (e) => {
    if (isRawMode) return;
    const target = e.target as HTMLElement;
    const tr = target.closest('tbody tr') as HTMLElement | null;
    if (tr && tr.dataset.rowIdx !== undefined) {
      activeRowIdx = Number(tr.dataset.rowIdx);
      positionRowHandle(activeRowIdx);
    } else if (!menuState) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
    }
    const cellEl = target.closest('th, td') as HTMLElement | null;
    if (cellEl && cellEl.dataset.colIdx !== undefined) {
      activeColIdx = Number(cellEl.dataset.colIdx);
      positionColHandle(activeColIdx);
    }
  });

  gridWrap.addEventListener('focusin', (e) => {
    const cell = (e.target as HTMLElement).closest('.sb-cell-editable') as HTMLElement | null;
    if (!cell) return;
    focusedCell = cell;
    const r = Number(cell.dataset.row);
    const c = Number(cell.dataset.col);
    if (Number.isFinite(c)) {
      activeColIdx = c;
      positionColHandle(c);
    }
    if (Number.isFinite(r) && r >= 0) {
      activeRowIdx = r;
      positionRowHandle(r);
    } else if (!menuState) {
      rowHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
    }
  });

  gridWrap.addEventListener('scroll', () => {
    if (activeRowIdx !== null && rowHandleBtn.style.display !== 'none') {
      positionRowHandle(activeRowIdx);
    }
    if (activeColIdx !== null && colHandleBtn.style.display !== 'none') {
      positionColHandle(activeColIdx);
    }
  });

  wrap.addEventListener('mouseleave', () => {
    if (!menuState) hideHandles();
  });

  gridWrap.addEventListener('input', () => {
    checkDirty();
  });

  rawTextarea.addEventListener('input', () => {
    checkDirty();
  });

  gridWrap.addEventListener('paste', (e) => {
    const cell = (e.target as HTMLElement).closest('.sb-cell-editable') as HTMLElement | null;
    if (!cell) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return;

    e.preventDefault();
    syncStateFromDom();
    const matrix = parseTsvClipboard(text);
    const startRow = Number(cell.dataset.row ?? '0');
    const startCol = Number(cell.dataset.col ?? '0');

    matrix.forEach((tsvRow, rOffset) => {
      const targetRow = startRow + rOffset;
      if (targetRow < 0) {
        tsvRow.forEach((val, cOffset) => {
          const targetCol = startCol + cOffset;
          if (targetCol < headers.length) headers[targetCol] = val;
        });
        return;
      }
      while (rows.length <= targetRow) {
        rows.push(headers.map(() => ''));
      }
      tsvRow.forEach((val, cOffset) => {
        const targetCol = startCol + cOffset;
        if (targetCol < headers.length) {
          rows[targetRow][targetCol] = val;
        }
      });
    });

    renderGrid({ row: startRow, col: startCol });
    checkDirty();
  });

  const rawToggleBtn = toolbar.querySelector('.sb-raw-toggle') as HTMLButtonElement;
  const rawDisableButtons = Array.from(
    toolbar.querySelectorAll<HTMLButtonElement>('[data-fmt], .sb-fit-table')
  );

  const setRawMode = (nextRaw: boolean) => {
    isRawMode = nextRaw;
    rawDisableButtons.forEach((b) => {
      b.disabled = isRawMode;
    });
    if (isRawMode) {
      closeCtxMenu();
      hideHandles();
      (toolbar.querySelector('.sb-link-popover') ?? toolbar.closest('.sb-root')?.querySelector('.sb-link-popover'))?.remove();
      syncStateFromDom();
      rawTextarea.value = serializeTableMarkdown(headers, alignments, rows);
      rawTextarea.rows = Math.max(5, rawTextarea.value.split(/\r?\n/).length + 1);
      gridWrap.style.display = 'none';
      rawTextarea.style.display = 'block';
      rawToggleBtn.classList.add('primary');
      rawTextarea.focus();
      positionFloatingToolbar(toolbar, rawTextarea);
    } else {
      const parsed = parseSpecBlocks(rawTextarea.value);
      const parsedTable = parsed.find((b) => b.type === 'table')?.table;
      if (parsedTable) {
        headers = [...parsedTable.headers];
        alignments = [...parsedTable.alignments];
        rows = parsedTable.rows.map((r) => [...r]);
        if (hasColWidths) {
          colWidths = headers.map((_, i) => colWidths[i] ?? 140);
        }
      }
      rawTextarea.style.display = 'none';
      gridWrap.style.display = 'block';
      rawToggleBtn.classList.remove('primary');
      renderGrid();
      (focusedCell ?? gridWrap).focus();
      positionFloatingToolbar(toolbar, gridWrap);
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    activeResizeCleanup?.();
    closeActiveMoveMenu();
    window.removeEventListener('resize', onWindowResize);
    document.removeEventListener('mousedown', onDocMouseDown);
    document.removeEventListener('keydown', onDocKeyDown, true);
    (toolbar.querySelector('.sb-link-popover') ?? toolbar.closest('.sb-root')?.querySelector('.sb-link-popover'))?.remove();
    toolbar.remove();
    if (callbacks.toolbarHost) {
      callbacks.toolbarHost.innerHTML = '';
    }
    blockEl.classList.remove('sb-editing');
  };

  const commit = () => {
    const md = isRawMode
      ? rawTextarea.value
      : (() => {
          syncStateFromDom();
          return serializeTableMarkdown(headers, alignments, rows);
        })();
    if (hasColWidths && haveWidthsChanged()) {
      callbacks.onWidthsChange?.([...colWidths]);
    }
    const freezeChanged = haveFreezeChanged();
    const changed = isRawMode ? md !== block.raw : md !== initialSerializedMd || freezeChanged;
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

  toolbar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;

    if (btn.classList.contains('sb-fit-table')) {
      if (isRawMode) return;
      syncStateFromDom();
      const thEls = Array.from(gridWrap.querySelectorAll('thead th')) as HTMLElement[];
      const measured = headers.map((_, i) => {
        const domW = thEls[i]?.getBoundingClientRect().width || thEls[i]?.offsetWidth || 0;
        return domW > 0 ? domW : colWidths[i] || 140;
      });
      const containerWidth = Math.max(120, Math.floor((gridWrap.clientWidth || wrap.clientWidth) - 2));
      colWidths = computeFitToWidthColumnWidths(measured, containerWidth);
      hasColWidths = true;
      renderGrid();
      callbacks.onWidthsChange?.([...colWidths]);
      checkDirty();
      return;
    }
    if (btn.classList.contains('sb-copy-table')) {
      if (!isRawMode) syncStateFromDom();
      callbacks.onCopyTsv(toTsv([headers, ...rows]), 'Table');
      return;
    }
    if (btn === rawToggleBtn) {
      setRawMode(!isRawMode);
      return;
    }
    if (btn.classList.contains('sb-edit-done')) {
      commit();
      return;
    }
    if (btn.classList.contains('sb-edit-cancel')) {
      cancel();
      return;
    }
  });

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
      (focusedCell ?? gridWrap).focus();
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
        (focusedCell ?? gridWrap).focus();
        return;
      }
      e.preventDefault();
      cancel();
      return;
    }
    if (!isRawMode) {
      const activeCell = (e.target as HTMLElement).closest('.sb-cell-editable') as HTMLElement | null;
      if (!activeCell || !gridWrap.contains(activeCell)) return;

      if (handleListIndentKeyDown(e, activeCell, checkDirty)) {
        return;
      }

      if (
        handleEditorFormattingShortcut(e, {
          onFormat: (cmd) => {
            if (cmd === 'ul') {
              activeCell.focus();
              document.execCommand('insertUnorderedList', false);
            } else if (cmd === 'ol') {
              activeCell.focus();
              document.execCommand('insertOrderedList', false);
            } else {
              applyInlineFormat(activeCell, cmd);
            }
            checkDirty();
          },
          onLink: () => openLinkPopover(activeCell, activeCell, toolbar, checkDirty),
        })
      ) {
        return;
      }

      if (e.key === 'Tab') {
        const allCells = Array.from(gridWrap.querySelectorAll('.sb-cell-editable')) as HTMLElement[];
        const idx = allCells.indexOf(activeCell);
        if (idx === -1 || allCells.length === 0) return;
        e.preventDefault();
        const nextIdx = (idx + (e.shiftKey ? -1 : 1) + allCells.length) % allCells.length;
        const nextCell = allCells[nextIdx];
        focusedCell = nextCell;
        nextCell.focus();
      }
    }
  };

  wrap.addEventListener('keydown', onEditorKeyDown);
  toolbar.addEventListener('keydown', onEditorKeyDown);
  return { commit, cancel };
}
