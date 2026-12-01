import { serializeTableMarkdown, type SpecBlock } from '../markdown/parser.ts';
import { renderInlineMarkdown } from '../markdown/renderer.ts';
import { inlineNodeToMarkdown, parseTsvClipboard } from '../markdown/richSerializer.ts';
import { renderTableCellHtml, serializeTableCellHtml } from '../markdown/tableCells.ts';
import {
  applyInlineFormat,
  createFloatingToolbar,
  openLinkPopover,
  positionFloatingToolbar,
  type EditorHandle,
} from './blockEditor.ts';
import {
  attachLeftTabInteraction,
  closeActiveMoveMenu,
  createLeftTabButton,
} from './leftMoveTab.ts';

export interface TableEditorCallbacks {
  onSave: (md: string, colWidths?: number[]) => void;
  onCancel: () => void;
  onCopyTsv: (tsv: string, label: string) => void;
  onDelete?: () => void;
  onWidthsChange?: (colWidths: number[]) => void;
}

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
  let dragRowIdx: number | null = null;
  let activeResizeCleanup: (() => void) | null = null;

  const wrap = document.createElement('div');
  wrap.className = 'sb-table-editor';

  const toolbar = createFloatingToolbar(`
    <button type="button" class="sb-btn" data-fmt="bold" title="Bold"><strong>B</strong></button>
    <button type="button" class="sb-btn" data-fmt="italic" title="Italic"><em>I</em></button>
    <button type="button" class="sb-btn" data-fmt="underline" title="Underline"><u>U</u></button>
    <button type="button" class="sb-btn" data-fmt="code" title="Inline Code">Code</button>
    <button type="button" class="sb-btn" data-fmt="link" title="Link">Link</button>
    <button type="button" class="sb-btn" data-fmt="br" title="Line Break">↵ Break</button>
    <button type="button" class="sb-btn" data-fmt="ul" title="Bulleted List">• List</button>
    <button type="button" class="sb-btn" data-fmt="ol" title="Numbered List">1. List</button>
    <span class="sb-toolbar-sep"></span>
    <button type="button" class="sb-btn sb-add-row">+ Row</button>
    <button type="button" class="sb-btn sb-add-col">+ Col</button>
    <button type="button" class="sb-btn sb-copy-table">Copy TSV</button>
    <button type="button" class="sb-btn sb-raw-toggle">Raw MD</button>
    <button type="button" class="sb-btn sb-btn-danger sb-delete-table" title="Delete entire table">🗑 Delete</button>
  `);

  const gridWrap = document.createElement('div');
  gridWrap.className = 'spec-table-wrap sb-table-grid-wrap';

  const rawTextarea = document.createElement('textarea');
  rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
  rawTextarea.value = block.raw;
  rawTextarea.rows = Math.max(5, block.raw.split(/\r?\n/).length + 1);
  rawTextarea.style.display = 'none';

  wrap.append(gridWrap, rawTextarea);

  const rowTab = createLeftTabButton('Move row', 'sb-row-hover-tab sb-edit-row-tab');
  wrap.appendChild(rowTab);

  let hoveredRowIdx: number | null = null;
  let rowTabMenuOrDrag = false;

  const showRowTab = (tr: HTMLTableRowElement, rowIdx: number) => {
    hoveredRowIdx = rowIdx;
    const wrapRect = wrap.getBoundingClientRect();
    const trRect = tr.getBoundingClientRect();
    const top = trRect.top - wrapRect.top + Math.max(0, (trRect.height - 24) / 2);
    rowTab.style.top = `${top}px`;
    rowTab.classList.add('is-visible');
  };

  const hideRowTab = () => {
    if (rowTabMenuOrDrag) return;
    hoveredRowIdx = null;
    rowTab.classList.remove('is-visible');
  };

  const moveEditRow = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= rows.length || toIdx >= rows.length) {
      return;
    }
    syncStateFromDom();
    const [moved] = rows.splice(fromIdx, 1);
    rows.splice(toIdx, 0, moved);
    hoveredRowIdx = toIdx;
    renderGrid();
    const nextTr = gridWrap.querySelector(`tbody tr[data-row-idx="${toIdx}"]`) as HTMLTableRowElement | null;
    if (nextTr) showRowTab(nextTr, toIdx);
  };

  wrap.addEventListener('mousemove', (e) => {
    if (isRawMode || rowTabMenuOrDrag) return;
    const target = e.target as HTMLElement;
    if (target.closest('.sb-row-hover-tab')) return;
    const tr = target.closest('tbody tr') as HTMLTableRowElement | null;
    if (tr && gridWrap.contains(tr)) {
      const idx = Number(tr.dataset.rowIdx ?? '-1');
      if (idx >= 0) showRowTab(tr, idx);
    } else {
      hideRowTab();
    }
  });
  wrap.addEventListener('mouseleave', () => hideRowTab());

  const detachRowTab = attachLeftTabInteraction({
    tabEl: rowTab,
    rootEl: (blockEl.closest('.sb-root') as HTMLElement | null) ?? document.body,
    canMoveUp: () => hoveredRowIdx !== null && hoveredRowIdx > 0,
    canMoveDown: () => hoveredRowIdx !== null && hoveredRowIdx < rows.length - 1,
    onMoveUp: () => {
      if (hoveredRowIdx !== null && hoveredRowIdx > 0) moveEditRow(hoveredRowIdx, hoveredRowIdx - 1);
    },
    onMoveDown: () => {
      if (hoveredRowIdx !== null && hoveredRowIdx < rows.length - 1) {
        moveEditRow(hoveredRowIdx, hoveredRowIdx + 1);
      }
    },
    onMenuOpenChange: (open) => {
      rowTabMenuOrDrag = open;
      if (!open && !wrap.matches(':hover')) hideRowTab();
    },
    getDragPlan: () => {
      const trs = Array.from(gridWrap.querySelectorAll('tbody tr')) as HTMLElement[];
      const src = hoveredRowIdx;
      if (src === null || src < 0 || src >= trs.length) return null;
      return {
        candidates: trs,
        sourceElements: [trs[src]],
        isValidSlot: (slotIdx) => slotIdx !== src && slotIdx !== src + 1,
        onDropSlot: (slotIdx) => {
          const toIdx = slotIdx > src ? slotIdx - 1 : slotIdx;
          moveEditRow(src, toIdx);
        },
      };
    },
  });

  blockEl.appendChild(wrap);
  requestAnimationFrame(() => positionFloatingToolbar(toolbar, gridWrap));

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

  const toTsv = (data: string[][]) =>
    data.map((row) => row.map((c) => c.replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t')).join('\n');

  const renderGrid = () => {
    gridWrap.innerHTML = '';
    const table = document.createElement('table');
    table.className = 'sb-edit-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');

    const cornerTh = document.createElement('th');
    cornerTh.className = 'sb-row-ctrl-col';
    cornerTh.textContent = '#';
    headRow.appendChild(cornerTh);

    headers.forEach((header, colIdx) => {
      const th = document.createElement('th');
      th.style.position = 'relative';
      if (colWidths[colIdx] && colWidths[colIdx] > 0) {
        th.style.width = `${colWidths[colIdx]}px`;
        th.style.minWidth = `${colWidths[colIdx]}px`;
      }

      const colCtrl = document.createElement('div');
      colCtrl.className = 'sb-col-controls';
      colCtrl.innerHTML = `
        <button type="button" class="sb-mini-btn" data-col-act="left" data-col="${colIdx}" title="Move Col Left">◀</button>
        <button type="button" class="sb-mini-btn" data-col-act="right" data-col="${colIdx}" title="Move Col Right">▶</button>
        <button type="button" class="sb-mini-btn" data-col-act="copy" data-col="${colIdx}" title="Copy Col (TSV)">Copy</button>
        <button type="button" class="sb-mini-btn" data-col-act="del" data-col="${colIdx}" title="Delete Col">✕</button>
      `;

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
        if (colWidths.length < headers.length) {
          const thEls = Array.from(
            table.querySelectorAll('thead th:not(.sb-row-ctrl-col)')
          ) as HTMLElement[];
          colWidths = headers.map(
            (_, i) =>
              colWidths[i] ||
              Math.max(
                72,
                Math.round(thEls[i]?.getBoundingClientRect().width || thEls[i]?.offsetWidth || 140)
              )
          );
        }
        hasColWidths = true;

        const onMouseMove = (moveEv: MouseEvent) => {
          const nextWidth = Math.max(72, Math.round(startWidth + (moveEv.clientX - startX)));
          colWidths[colIdx] = nextWidth;
          th.style.width = `${nextWidth}px`;
          th.style.minWidth = `${nextWidth}px`;
        };

        const onMouseUp = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          activeResizeCleanup = null;
          if (hasColWidths && colWidths.length > 0) {
            callbacks.onWidthsChange?.([...colWidths]);
          }
        };

        activeResizeCleanup?.();
        activeResizeCleanup = onMouseUp;
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      });

      th.append(colCtrl, cell, resizeHandle);
      headRow.appendChild(th);
    });

    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.forEach((row, rowIdx) => {
      const tr = document.createElement('tr');
      tr.draggable = true;
      tr.dataset.rowIdx = String(rowIdx);

      const ctrlTd = document.createElement('td');
      ctrlTd.className = 'sb-row-ctrl-col';
      ctrlTd.innerHTML = `
        <div class="sb-row-controls">
          <span class="sb-drag-handle" title="Drag to reorder">⋮⋮</span>
          <button type="button" class="sb-mini-btn" data-row-act="up" data-row="${rowIdx}" title="Move Row Up">▲</button>
          <button type="button" class="sb-mini-btn" data-row-act="down" data-row="${rowIdx}" title="Move Row Down">▼</button>
          <button type="button" class="sb-mini-btn" data-row-act="copy" data-row="${rowIdx}" title="Copy Row (TSV)">Copy</button>
          <button type="button" class="sb-mini-btn" data-row-act="del" data-row="${rowIdx}" title="Delete Row">✕</button>
        </div>
      `;
      tr.appendChild(ctrlTd);

      headers.forEach((_, colIdx) => {
        const td = document.createElement('td');
        const cell = document.createElement('div');
        cell.className = 'sb-cell-editable';
        cell.contentEditable = 'true';
        cell.dataset.row = String(rowIdx);
        cell.dataset.col = String(colIdx);
        cell.innerHTML = renderTableCellHtml(row[colIdx] ?? '', renderInlineMarkdown);
        td.appendChild(cell);
        tr.appendChild(td);
      });

      tr.addEventListener('dragstart', () => {
        dragRowIdx = rowIdx;
        tr.classList.add('sb-dragging');
      });
      tr.addEventListener('dragend', () => {
        dragRowIdx = null;
        tr.classList.remove('sb-dragging');
      });
      tr.addEventListener('dragover', (e) => {
        e.preventDefault();
      });
      tr.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragRowIdx === null || dragRowIdx === rowIdx) return;
        syncStateFromDom();
        const [moved] = rows.splice(dragRowIdx, 1);
        rows.splice(rowIdx, 0, moved);
        dragRowIdx = null;
        renderGrid();
      });

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    gridWrap.appendChild(table);
  };

  renderGrid();

  gridWrap.addEventListener('focusin', (e) => {
    const cell = (e.target as HTMLElement).closest('.sb-cell-editable') as HTMLElement | null;
    if (cell) focusedCell = cell;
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

    renderGrid();
  });

  gridWrap.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;

    const rowAct = btn.dataset.rowAct;
    if (rowAct) {
      const idx = Number(btn.dataset.row);
      syncStateFromDom();
      if (rowAct === 'up' && idx > 0) {
        [rows[idx - 1], rows[idx]] = [rows[idx], rows[idx - 1]];
        renderGrid();
      } else if (rowAct === 'down' && idx < rows.length - 1) {
        [rows[idx + 1], rows[idx]] = [rows[idx], rows[idx + 1]];
        renderGrid();
      } else if (rowAct === 'del' && rows.length > 1) {
        rows.splice(idx, 1);
        renderGrid();
      } else if (rowAct === 'copy') {
        callbacks.onCopyTsv(toTsv([rows[idx] ?? []]), `Row ${idx + 1}`);
      }
      return;
    }

    const colAct = btn.dataset.colAct;
    if (colAct) {
      const idx = Number(btn.dataset.col);
      syncStateFromDom();
      if (colAct === 'left' && idx > 0) {
        [headers[idx - 1], headers[idx]] = [headers[idx], headers[idx - 1]];
        [alignments[idx - 1], alignments[idx]] = [alignments[idx], alignments[idx - 1]];
        if (hasColWidths && colWidths.length > idx) {
          [colWidths[idx - 1], colWidths[idx]] = [colWidths[idx], colWidths[idx - 1]];
        }
        rows.forEach((r) => {
          [r[idx - 1], r[idx]] = [r[idx], r[idx - 1]];
        });
        renderGrid();
      } else if (colAct === 'right' && idx < headers.length - 1) {
        [headers[idx + 1], headers[idx]] = [headers[idx], headers[idx + 1]];
        [alignments[idx + 1], alignments[idx]] = [alignments[idx], alignments[idx + 1]];
        if (hasColWidths && colWidths.length > idx + 1) {
          [colWidths[idx + 1], colWidths[idx]] = [colWidths[idx], colWidths[idx + 1]];
        }
        rows.forEach((r) => {
          [r[idx + 1], r[idx]] = [r[idx], r[idx + 1]];
        });
        renderGrid();
      } else if (colAct === 'del' && headers.length > 1) {
        headers.splice(idx, 1);
        alignments.splice(idx, 1);
        if (hasColWidths && colWidths.length > idx) {
          colWidths.splice(idx, 1);
        }
        rows.forEach((r) => r.splice(idx, 1));
        renderGrid();
      } else if (colAct === 'copy') {
        const colValues = [headers[idx] ?? '', ...rows.map((r) => r[idx] ?? '')];
        callbacks.onCopyTsv(colValues.join('\n'), `Column ${headers[idx] || idx + 1}`);
      }
    }
  });

  const rawToggleBtn = toolbar.querySelector('.sb-raw-toggle') as HTMLButtonElement;

  toolbar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;

    if (btn.classList.contains('sb-add-row')) {
      syncStateFromDom();
      rows.push(headers.map(() => ''));
      renderGrid();
      return;
    }
    if (btn.classList.contains('sb-add-col')) {
      syncStateFromDom();
      headers.push(`Col ${headers.length + 1}`);
      alignments.push('left');
      if (hasColWidths) {
        colWidths.push(140);
      }
      rows.forEach((r) => r.push(''));
      renderGrid();
      return;
    }
    if (btn.classList.contains('sb-copy-table')) {
      syncStateFromDom();
      callbacks.onCopyTsv(toTsv([headers, ...rows]), 'Table');
      return;
    }
    if (btn.classList.contains('sb-delete-table')) {
      activeResizeCleanup?.();
      detachRowTab();
      closeActiveMoveMenu();
      toolbar.remove();
      callbacks.onDelete?.();
      return;
    }
    if (btn === rawToggleBtn) {
      isRawMode = !isRawMode;
      if (isRawMode) {
        syncStateFromDom();
        rawTextarea.value = serializeTableMarkdown(headers, alignments, rows);
        gridWrap.style.display = 'none';
        rawTextarea.style.display = 'block';
        rawToggleBtn.classList.add('primary');
        rawTextarea.focus();
      } else {
        rawTextarea.style.display = 'none';
        gridWrap.style.display = 'block';
        rawToggleBtn.classList.remove('primary');
      }
      return;
    }

    const fmt = btn.dataset.fmt as
      | 'bold'
      | 'italic'
      | 'underline'
      | 'code'
      | 'link'
      | 'br'
      | 'ul'
      | 'ol'
      | undefined;
    if (!fmt || isRawMode || !focusedCell) return;

    if (fmt === 'link') {
      openLinkPopover(btn, focusedCell, toolbar);
    } else if (fmt === 'ul') {
      focusedCell.focus();
      document.execCommand('insertUnorderedList', false);
    } else if (fmt === 'ol') {
      focusedCell.focus();
      document.execCommand('insertOrderedList', false);
    } else {
      applyInlineFormat(focusedCell, fmt);
    }
  });

  if (initialCell) {
    const target = gridWrap.querySelector(
      `.sb-cell-editable[data-row="${initialCell.row}"][data-col="${initialCell.col}"]`
    ) as HTMLElement | null;
    if (target) {
      focusedCell = target;
      target.focus();
    }
  }

  const haveWidthsChanged = () => {
    if (!hasColWidths) return false;
    if (colWidths.length !== normalizedInitialWidths.length) return true;
    return colWidths.some((w, i) => w !== normalizedInitialWidths[i]);
  };

  const commit = () => {
    activeResizeCleanup?.();
    detachRowTab();
    closeActiveMoveMenu();
    toolbar.remove();
    const md = isRawMode
      ? rawTextarea.value
      : (() => {
          syncStateFromDom();
          return serializeTableMarkdown(headers, alignments, rows);
        })();
    if (hasColWidths && haveWidthsChanged()) {
      callbacks.onWidthsChange?.([...colWidths]);
    }
    if (md !== block.raw) {
      callbacks.onSave(md);
    } else {
      callbacks.onCancel();
    }
  };

  const cancel = () => {
    activeResizeCleanup?.();
    detachRowTab();
    closeActiveMoveMenu();
    toolbar.remove();
    callbacks.onCancel();
  };

  wrap.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });
  return { commit, cancel };
}
