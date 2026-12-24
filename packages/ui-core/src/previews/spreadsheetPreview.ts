import { escapeHtml } from '../markdown/renderer.ts';
import {
  getFileBasename,
  getFileExtension,
  loadBinaryPreviewBytes,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';
import { parseCellRef, type WorkbookCell } from '../workbookSearch.ts';
import { iconSvg } from '../ui/icons.ts';
import { isLegacyBinaryXls, parseXlsxWorkbook } from './xlsxReader.ts';

export const DEFAULT_ROW_LIMIT = 500;
export const LEGACY_XLS_UNSUPPORTED_MESSAGE =
  'Legacy .xls binary format is not supported for security reasons; save as .xlsx or .csv';

export interface SheetTableData {
  name: string;
  headers: string[];
  rows: string[][];
}

/**
 * Normalizes a 2D cell matrix into headers + padded string rows,
 * trimming trailing completely-empty rows and filling blank headers.
 */
export function normalizeSheetMatrix(matrix: unknown[][]): { headers: string[]; rows: string[][] } {
  const stringMatrix = matrix.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []
  );

  while (
    stringMatrix.length > 0 &&
    stringMatrix[stringMatrix.length - 1].every((cell) => cell === '')
  ) {
    stringMatrix.pop();
  }

  if (stringMatrix.length === 0) {
    return { headers: [], rows: [] };
  }

  let maxCols = 0;
  for (const row of stringMatrix) {
    if (row.length > maxCols) maxCols = row.length;
  }

  if (maxCols === 0) {
    return { headers: [], rows: [] };
  }

  const rawHeaders = stringMatrix[0];
  const headers: string[] = [];
  for (let i = 0; i < maxCols; i++) {
    const val = rawHeaders[i] ?? '';
    headers.push(val.trim() === '' ? `Col ${i + 1}` : val);
  }

  const rows: string[][] = [];
  for (let r = 1; r < stringMatrix.length; r++) {
    const src = stringMatrix[r];
    const row: string[] = [];
    for (let c = 0; c < maxCols; c++) {
      row.push(src[c] ?? '');
    }
    rows.push(row);
  }

  return { headers, rows };
}

/**
 * RFC-4180 compliant delimited text parser (CSV / TSV).
 * Preserves exact string values without numeric or date coercion.
 */
export function parseDelimitedText(
  text: string,
  delimiter: ',' | '\t'
): { headers: string[]; rows: string[][] } {
  const clean = text.startsWith('\uFEFF') ? text.slice(1) : text;
  if (clean.length === 0) {
    return { headers: [], rows: [] };
  }

  const matrix: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];

    if (atFieldStart && ch === '"') {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < clean.length && clean[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
      atFieldStart = true;
    } else if (ch === '\r') {
      if (i + 1 < clean.length && clean[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      matrix.push(currentRow);
      currentRow = [];
      currentField = '';
      atFieldStart = true;
    } else if (ch === '\n') {
      currentRow.push(currentField);
      matrix.push(currentRow);
      currentRow = [];
      currentField = '';
      atFieldStart = true;
    } else {
      currentField += ch;
      atFieldStart = false;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0 || !atFieldStart) {
    currentRow.push(currentField);
    matrix.push(currentRow);
  }

  return normalizeSheetMatrix(matrix);
}

function formatCellHtml(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, '<br>');
}

function isNumericCell(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^[-+]?\$?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$/.test(trimmed) || /^[-+]?\d+(?:\.\d+)?%?$/.test(trimmed);
}

function buildSheetTableHtml(sheet: SheetTableData, rowLimit: number, filterQuery: string): {
  html: string;
  matchedCount: number;
  visibleCount: number;
} {
  if (sheet.headers.length === 0) {
    return {
      html: '<div class="sb-preview-empty">This sheet is empty.</div>',
      matchedCount: 0,
      visibleCount: 0,
    };
  }

  const normalizedQuery = filterQuery.trim().toLowerCase();
  const indexedRows = sheet.rows
    .map((row, idx) => ({ row, rowNumber: idx + 1 }))
    .filter(({ row }) =>
      normalizedQuery === ''
        ? true
        : row.some((cell) => cell.toLowerCase().includes(normalizedQuery))
    );

  if (indexedRows.length === 0 && normalizedQuery !== '') {
    return {
      html: `<div class="sb-preview-empty">No rows match &ldquo;${escapeHtml(filterQuery.trim())}&rdquo;.</div>`,
      matchedCount: 0,
      visibleCount: 0,
    };
  }

  const ths = sheet.headers
    .map((header, colIdx) => {
      const cls = colIdx === 0 ? ' class="freeze-col" data-freeze-idx="0"' : '';
      return `<th scope="col"${cls}>${formatCellHtml(header)}</th>`;
    })
    .join('');

  const visibleRows = indexedRows.slice(0, rowLimit);
  const trs = visibleRows
    .map(({ row, rowNumber }) => {
      const tds = sheet.headers
        .map((_, colIdx) => {
          const val = row[colIdx] ?? '';
          const classes: string[] = [];
          if (colIdx === 0) classes.push('freeze-col');
          if (isNumericCell(val)) classes.push('sb-sheet-num');
          const cls = classes.length > 0 ? ` class="${classes.join(' ')}"` : '';
          const freezeAttr = colIdx === 0 ? ' data-freeze-idx="0"' : '';
          return `<td${cls}${freezeAttr}>${formatCellHtml(val)}</td>`;
        })
        .join('');
      return `<tr><th scope="row" class="sb-sheet-row-num">${rowNumber}</th>${tds}</tr>`;
    })
    .join('');

  const regionLabel = escapeHtml(`${sheet.name || 'Sheet'} table`);
  return {
    html: `<div class="spec-table-wrap sb-sheet-table-wrap" tabindex="0" role="region" aria-label="${regionLabel}" data-freeze-cols="2"><table class="sb-sheet-table"><thead><tr><th scope="col" class="sb-sheet-row-num-head" aria-label="Row number">#</th>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`,
    matchedCount: indexedRows.length,
    visibleCount: visibleRows.length,
  };
}

/**
 * Mounts a read-only Excel (.xlsx) or delimited (.csv/.tsv) table preview.
 */
export async function mountSpreadsheetPreview(
  container: HTMLElement,
  ctx: PreviewContext
): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const ext = getFileExtension(ctx.relativePath);
  const isLegacyXls = ext === '.xls';
  const isXlsx = ext === '.xlsx';
  const badge: 'XLSX' | 'XLS' | 'CSV' | 'TSV' = isLegacyXls
    ? 'XLS'
    : isXlsx
      ? 'XLSX'
      : ext === '.tsv'
        ? 'TSV'
        : 'CSV';

  const fileInfoPromise = ctx.getFileInfo().catch(() => undefined);

  const renderUnsupportedLegacyXls = async (): Promise<PreviewMountHandle> => {
    container.innerHTML = '';
    const root = doc.createElement('div');
    root.className = 'sb-spreadsheet-preview';
    const bodyEl = doc.createElement('div');
    bodyEl.className = 'sb-sheet-body';
    bodyEl.innerHTML = `<div class="sb-preview-empty">${escapeHtml(LEGACY_XLS_UNSUPPORTED_MESSAGE)}</div>`;
    root.appendChild(bodyEl);
    container.appendChild(root);
    return {
      destroy: () => {
        container.innerHTML = '';
      },
    };
  };

  if (isLegacyXls) {
    return renderUnsupportedLegacyXls();
  }

  let sheets: SheetTableData[];
  if (isXlsx) {
    const bytes = await loadBinaryPreviewBytes(ctx);
    if (isLegacyBinaryXls(bytes)) {
      return renderUnsupportedLegacyXls();
    }
    const parsedSheets = await parseXlsxWorkbook(bytes);
    sheets = parsedSheets.map((sheet) => {
      const { headers, rows } = normalizeSheetMatrix(sheet.matrix);
      return { name: sheet.name, headers, rows };
    });
  } else {
    const delimiter: ',' | '\t' = ext === '.tsv' ? '\t' : ',';
    const text = await ctx.readText();
    const { headers, rows } = parseDelimitedText(text, delimiter);
    sheets = [{ name: getFileBasename(ctx.relativePath), headers, rows }];
  }

  const fileInfo = await fileInfoPromise;

  let activeIdx = 0;
  let rowLimit = DEFAULT_ROW_LIMIT;
  let filterQuery = '';

  const getActiveSheet = (): SheetTableData =>
    sheets[activeIdx] ?? { name: '', headers: [], rows: [] };

  container.innerHTML = '';

  const root = doc.createElement('div');
  root.className = 'sb-spreadsheet-preview';

  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const bloatWrap = doc.createElement('div');
    bloatWrap.innerHTML = bloatHtml;
    root.appendChild(bloatWrap);
  }

  const filterBar = doc.createElement('div');
  filterBar.className = 'sb-sheet-toolbar';

  const filterInput = doc.createElement('input');
  filterInput.type = 'search';
  filterInput.className = 'sb-sheet-filter-input';
  filterInput.setAttribute('placeholder', 'Filter rows…');
  filterInput.setAttribute('aria-label', 'Filter rows in current sheet');
  filterBar.appendChild(filterInput);

  const filterStatus = doc.createElement('span');
  filterStatus.className = 'sb-sheet-filter-status';
  filterStatus.setAttribute('aria-live', 'polite');
  filterBar.appendChild(filterStatus);

  root.appendChild(filterBar);

  const tabButtons: HTMLButtonElement[] = [];
  let sheetSelect: HTMLSelectElement | null = null;
  let sheetBar: HTMLElement | null = null;

  const selectSheet = (idx: number): void => {
    if (idx === activeIdx || !sheets[idx]) return;
    activeIdx = idx;
    rowLimit = DEFAULT_ROW_LIMIT;
    filterQuery = '';
    filterInput.value = '';
    updateTabStates();
    renderActiveTable();
  };

  if (isXlsx && sheets.length > 0) {
    sheetBar = doc.createElement('div');
    sheetBar.className = 'sb-sheet-bar';

    // The tab strip scrolls, so a native list gives one-step access to every sheet.
    if (sheets.length > 1) {
      const picker = doc.createElement('span');
      picker.className = 'sb-sheet-picker';
      picker.setAttribute('title', 'All sheets');
      const pickerIcon = doc.createElement('span');
      pickerIcon.innerHTML = iconSvg('list-ul', 16);
      picker.appendChild(pickerIcon);
      const select = doc.createElement('select');
      select.className = 'sb-sheet-select';
      select.setAttribute('aria-label', 'All sheets');
      sheets.forEach((sheet, idx) => {
        const option = doc.createElement('option');
        option.value = String(idx);
        option.textContent = sheet.name;
        select.appendChild(option);
      });
      select.addEventListener('change', () => selectSheet(Number(select.value)));
      picker.appendChild(select);
      sheetBar.appendChild(picker);
      sheetSelect = select;
    }

    const tabsEl = doc.createElement('div');
    tabsEl.className = 'sb-sheet-tabs';
    tabsEl.setAttribute('role', 'tablist');
    tabsEl.setAttribute('aria-label', 'Sheets');

    sheets.forEach((sheet, idx) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.textContent = sheet.name;
      btn.addEventListener('click', () => selectSheet(idx));
      tabButtons.push(btn);
      tabsEl.appendChild(btn);
    });

    // Arrow keys move focus only; Enter or Space opens the sheet, because a large one is slow to draw.
    tabsEl.addEventListener('keydown', (e) => {
      const from = tabButtons.indexOf(e.target as HTMLButtonElement);
      if (from < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
      const last = tabButtons.length - 1;
      const to =
        e.key === 'ArrowRight' ? (from === last ? 0 : from + 1)
        : e.key === 'ArrowLeft' ? (from === 0 ? last : from - 1)
        : e.key === 'Home' ? 0
        : e.key === 'End' ? last
        : -1;
      if (to < 0) return;
      e.preventDefault();
      tabButtons[to].focus();
    });

    // A plain mouse wheel scrolls the strip sideways.
    tabsEl.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (tabsEl.scrollWidth <= tabsEl.clientWidth) return;
        e.preventDefault();
        tabsEl.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      },
      { passive: false }
    );

    sheetBar.appendChild(tabsEl);
    updateTabStates();
  }

  filterInput.addEventListener('input', () => {
    filterQuery = filterInput.value ?? '';
    rowLimit = DEFAULT_ROW_LIMIT;
    renderActiveTable();
  });

  const bodyEl = doc.createElement('div');
  bodyEl.className = 'sb-sheet-body';

  const tableHost = doc.createElement('div');
  tableHost.className = 'sb-sheet-table-host';
  bodyEl.appendChild(tableHost);

  const footerHost = doc.createElement('div');
  footerHost.className = 'sb-sheet-footer-host';
  bodyEl.appendChild(footerHost);

  root.appendChild(bodyEl);
  if (sheetBar) root.appendChild(sheetBar);
  container.appendChild(root);

  function updateTabStates(): void {
    tabButtons.forEach((btn, idx) => {
      const isActive = idx === activeIdx;
      btn.className = isActive ? 'sb-sheet-tab active' : 'sb-sheet-tab';
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.tabIndex = isActive ? 0 : -1;
      if (isActive) btn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
    if (sheetSelect) sheetSelect.value = String(activeIdx);
  }

  /** Draws more rows of the same sheet without losing the reader's place. */
  function renderMoreRows(): void {
    const before = tableHost.querySelector('.sb-sheet-table-wrap');
    const top = before?.scrollTop ?? 0;
    const left = before?.scrollLeft ?? 0;
    renderActiveTable();
    const after = tableHost.querySelector('.sb-sheet-table-wrap');
    if (after) {
      after.scrollTop = top;
      after.scrollLeft = left;
    }
  }

  function renderActiveTable(): void {
    const activeSheet = getActiveSheet();
    if (isXlsx && sheets.length === 0) {
      tableHost.innerHTML = '<div class="sb-preview-empty">Workbook contains no sheets.</div>';
      filterStatus.textContent = '';
      footerHost.innerHTML = '';
      ctx.onTableRendered?.();
      return;
    }

    const { html, matchedCount, visibleCount } = buildSheetTableHtml(activeSheet, rowLimit, filterQuery);
    tableHost.innerHTML = html;
    footerHost.innerHTML = '';

    const hasFilter = filterQuery.trim().length > 0;
    filterStatus.textContent = hasFilter
      ? `${matchedCount} of ${activeSheet.rows.length} rows match`
      : '';

    if (matchedCount > rowLimit) {
      const moreBar = doc.createElement('div');
      moreBar.className = 'sb-sheet-more-bar';

      const infoSpan = doc.createElement('span');
      infoSpan.className = 'sb-sheet-more-info';
      infoSpan.textContent = `Showing ${visibleCount} of ${matchedCount} rows`;
      moreBar.appendChild(infoSpan);

      const showMoreBtn = doc.createElement('button');
      showMoreBtn.type = 'button';
      showMoreBtn.className = 'sb-btn sb-sheet-more-btn';
      showMoreBtn.textContent = `Show +${DEFAULT_ROW_LIMIT} rows`;
      showMoreBtn.addEventListener('click', () => {
        rowLimit += DEFAULT_ROW_LIMIT;
        renderMoreRows();
      });
      moreBar.appendChild(showMoreBtn);

      const showAllBtn = doc.createElement('button');
      showAllBtn.type = 'button';
      showAllBtn.className = 'sb-btn sb-sheet-all-btn';
      showAllBtn.textContent = 'Show All';
      showAllBtn.addEventListener('click', () => {
        rowLimit = matchedCount;
        renderMoreRows();
      });
      moreBar.appendChild(showAllBtn);

      footerHost.appendChild(moreBar);
    }

    ctx.onTableRendered?.();
  }

  function revealCell({ sheet, row, col }: WorkbookCell): void {
    const idx = sheets.findIndex((s) => s.name === sheet);
    if (idx < 0) return;
    selectSheet(idx);
    if (filterQuery || row > rowLimit) {
      filterQuery = '';
      filterInput.value = '';
      rowLimit = Math.max(rowLimit, Math.ceil(row / DEFAULT_ROW_LIMIT) * DEFAULT_ROW_LIMIT);
      renderActiveTable();
    }
    tableHost.querySelector('.sb-sheet-hit')?.classList.remove('sb-sheet-hit');
    // Row 0 is the header row; the first cell of each row is its number.
    const tr = tableHost.querySelector(row === 0 ? 'thead tr' : `tbody tr:nth-child(${row})`);
    const cell = tr?.children[col + 1];
    if (!cell) return;
    cell.classList.add('sb-sheet-hit');
    cell.scrollIntoView({ block: 'center', inline: 'center' });
  }

  let matches: WorkbookCell[] = [];

  renderActiveTable();

  return {
    destroy: () => {
      container.innerHTML = '';
    },
    workbook: {
      revealCell: (ref) => {
        const cell = parseCellRef(ref);
        if (cell) revealCell(cell);
      },
      find: (re) => {
        matches = [];
        let start = -1;
        sheets.forEach(({ name, headers, rows }, idx) => {
          if (!re) return;
          if (idx === activeIdx) start = matches.length;
          [headers, ...rows].forEach((cells, row) =>
            cells.forEach((value, col) => {
              if (value.search(re) >= 0) matches.push({ sheet: name, row, col });
            })
          );
        });
        return { count: matches.length, start: start >= 0 && start < matches.length ? start : 0 };
      },
      revealMatch: (index) => {
        if (matches[index]) revealCell(matches[index]);
      },
    },
  };
}
