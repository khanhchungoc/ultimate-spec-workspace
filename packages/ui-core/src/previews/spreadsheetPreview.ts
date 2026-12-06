import { escapeHtml } from '../markdown/renderer.ts';
import {
  createPreviewHeader,
  formatByteSize,
  getFileBasename,
  getFileExtension,
  loadBinaryPreviewBytes,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';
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

function buildSheetTableHtml(sheet: SheetTableData, rowLimit: number): string {
  if (sheet.headers.length === 0) {
    return '<div class="sb-preview-empty">This sheet is empty.</div>';
  }

  const ths = sheet.headers
    .map((header, colIdx) => {
      const cls = colIdx === 0 ? ' class="freeze-col" data-freeze-idx="0"' : '';
      return `<th${cls}>${formatCellHtml(header)}</th>`;
    })
    .join('');

  const visibleRows = sheet.rows.slice(0, rowLimit);
  const trs = visibleRows
    .map((row) => {
      const tds = sheet.headers
        .map((_, colIdx) => {
          const cls = colIdx === 0 ? ' class="freeze-col" data-freeze-idx="0"' : '';
          return `<td${cls}>${formatCellHtml(row[colIdx] ?? '')}</td>`;
        })
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');

  return `<div class="spec-table-wrap" data-freeze-cols="1"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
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
    const fileInfo = await fileInfoPromise;
    container.innerHTML = '';
    const root = doc.createElement('div');
    root.className = 'sb-spreadsheet-preview';
    root.appendChild(
      createPreviewHeader(doc, {
        badge,
        title: getFileBasename(ctx.relativePath),
        metaText: fileInfo ? formatByteSize(fileInfo.size) : undefined,
        onOpenExternal: ctx.onOpenExternal,
      })
    );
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

  const getActiveSheet = (): SheetTableData =>
    sheets[activeIdx] ?? { name: '', headers: [], rows: [] };

  const buildMetaText = (sheet: SheetTableData): string => {
    const parts = [`${sheet.rows.length} rows`, `${sheet.headers.length} cols`];
    if (isXlsx && sheets.length > 1) {
      parts.push(`${sheets.length} sheets`);
    }
    if (fileInfo) {
      parts.push(formatByteSize(fileInfo.size));
    }
    return parts.join(' · ');
  };

  container.innerHTML = '';

  const root = doc.createElement('div');
  root.className = 'sb-spreadsheet-preview';

  const headerEl = createPreviewHeader(doc, {
    badge,
    title: getFileBasename(ctx.relativePath),
    metaText: buildMetaText(getActiveSheet()),
    onOpenExternal: ctx.onOpenExternal,
    onQuoteFile: ctx.onQuoteFile
      ? () => ctx.onQuoteFile?.(isXlsx ? getActiveSheet().name : undefined)
      : undefined,
  });
  root.appendChild(headerEl);

  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const bloatWrap = doc.createElement('div');
    bloatWrap.innerHTML = bloatHtml;
    root.appendChild(bloatWrap);
  }

  const tabButtons: HTMLButtonElement[] = [];
  if (isXlsx && sheets.length > 0) {
    const tabsEl = doc.createElement('div');
    tabsEl.className = 'sb-sheet-tabs';
    tabsEl.setAttribute('role', 'tablist');

    sheets.forEach((sheet, idx) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = idx === activeIdx ? 'sb-sheet-tab active' : 'sb-sheet-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', idx === activeIdx ? 'true' : 'false');
      btn.textContent = sheet.name;
      btn.addEventListener('click', () => {
        if (idx === activeIdx) return;
        activeIdx = idx;
        rowLimit = DEFAULT_ROW_LIMIT;
        updateTabStates();
        updateMetaText();
        renderActiveTable();
      });
      tabButtons.push(btn);
      tabsEl.appendChild(btn);
    });

    root.appendChild(tabsEl);
  }

  const bodyEl = doc.createElement('div');
  bodyEl.className = 'sb-sheet-body';

  const tableHost = doc.createElement('div');
  tableHost.className = 'sb-sheet-table-host';
  bodyEl.appendChild(tableHost);

  const footerHost = doc.createElement('div');
  footerHost.className = 'sb-sheet-footer-host';
  bodyEl.appendChild(footerHost);

  root.appendChild(bodyEl);
  container.appendChild(root);

  function updateTabStates(): void {
    tabButtons.forEach((btn, idx) => {
      const isActive = idx === activeIdx;
      btn.className = isActive ? 'sb-sheet-tab active' : 'sb-sheet-tab';
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }

  function updateMetaText(): void {
    const metaEl = headerEl.querySelector('.sb-preview-meta-text');
    if (metaEl) {
      metaEl.textContent = buildMetaText(getActiveSheet());
    }
  }

  function renderActiveTable(): void {
    const activeSheet = getActiveSheet();
    if (isXlsx && sheets.length === 0) {
      tableHost.innerHTML = '<div class="sb-preview-empty">Workbook contains no sheets.</div>';
      footerHost.innerHTML = '';
      ctx.onTableRendered?.();
      return;
    }

    tableHost.innerHTML = buildSheetTableHtml(activeSheet, rowLimit);
    footerHost.innerHTML = '';

    if (activeSheet.rows.length > rowLimit) {
      const moreBar = doc.createElement('div');
      moreBar.className = 'sb-sheet-more-bar';

      const infoSpan = doc.createElement('span');
      infoSpan.className = 'sb-sheet-more-info';
      infoSpan.textContent = `Showing ${Math.min(rowLimit, activeSheet.rows.length)} of ${activeSheet.rows.length} rows`;
      moreBar.appendChild(infoSpan);

      const showMoreBtn = doc.createElement('button');
      showMoreBtn.type = 'button';
      showMoreBtn.className = 'sb-btn sb-sheet-more-btn';
      showMoreBtn.textContent = `Show +${DEFAULT_ROW_LIMIT} rows`;
      showMoreBtn.addEventListener('click', () => {
        rowLimit += DEFAULT_ROW_LIMIT;
        renderActiveTable();
      });
      moreBar.appendChild(showMoreBtn);

      const showAllBtn = doc.createElement('button');
      showAllBtn.type = 'button';
      showAllBtn.className = 'sb-btn sb-sheet-all-btn';
      showAllBtn.textContent = 'Show All';
      showAllBtn.addEventListener('click', () => {
        rowLimit = activeSheet.rows.length;
        renderActiveTable();
      });
      moreBar.appendChild(showAllBtn);

      footerHost.appendChild(moreBar);
    }

    ctx.onTableRendered?.();
  }

  renderActiveTable();

  return {
    destroy: () => {
      container.innerHTML = '';
    },
  };
}
