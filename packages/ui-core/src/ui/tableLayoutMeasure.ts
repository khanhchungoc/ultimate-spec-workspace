import type { SpecBlock } from '../markdown/parser.ts';
import { renderBlockHtml } from '../markdown/renderer.ts';

export interface TableMeasureItem {
  block: SpecBlock;
  /** Keep the rendered `.spec-table-wrap` element when all rows were rendered (<= 60 rows). */
  reuseWrap?: boolean;
}

export interface TableMeasureResult {
  natural: number[];
  available: number;
  reusedWrapEl?: HTMLElement;
}

/** Picks up to 20 head rows plus the 3 longest cells per column for layout probing. */
export function sampleTableRowsForMeasurement(headers: string[], rows: string[][]): string[][] {
  if (rows.length <= 60) return rows;
  const picked = new Set<number>();
  const headCount = Math.min(20, rows.length);
  for (let i = 0; i < headCount; i++) picked.add(i);
  for (let c = 0; c < headers.length; c++) {
    const top: Array<{ idx: number; len: number }> = [];
    for (let r = 0; r < rows.length; r++) {
      const len = (rows[r]?.[c] ?? '').length;
      if (top.length < 3 || len > top[top.length - 1].len) {
        top.push({ idx: r, len });
        top.sort((a, b) => b.len - a.len);
        if (top.length > 3) top.pop();
      }
    }
    for (const item of top) picked.add(item.idx);
  }
  return [...picked].sort((a, b) => a - b).map((idx) => rows[idx]);
}

/** Applies computed column widths to an already-rendered `<table>` DOM element. */
export function applyTableColumnWidthsToDom(
  tableEl: HTMLTableElement,
  widths: readonly number[],
  diffActionsColWidth = 0
): void {
  const ths = tableEl.querySelectorAll<HTMLElement>('thead th');
  const expectedCols = diffActionsColWidth > 0 ? widths.length + 1 : widths.length;
  if (widths.length === 0 || ths.length !== expectedCols) return;

  const doc = tableEl.ownerDocument ?? document;
  let colgroup = tableEl.querySelector('colgroup') as HTMLTableColElement | null;
  if (!colgroup) {
    colgroup = doc.createElement('colgroup') as HTMLTableColElement;
    for (let i = 0; i < expectedCols; i++) {
      const col = doc.createElement('col');
      if (diffActionsColWidth > 0 && i === widths.length) {
        col.style.width = `${diffActionsColWidth}px`;
        col.style.minWidth = `${diffActionsColWidth}px`;
      }
      colgroup.appendChild(col);
    }
    tableEl.prepend(colgroup);
  }

  const cols = colgroup.querySelectorAll<HTMLElement>('col');
  if (cols.length !== expectedCols) return;
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i];
    if (!(w > 0)) continue;
    const px = `${w}px`;
    cols[i].style.width = px;
    cols[i].style.minWidth = px;
    ths[i].style.width = px;
    ths[i].style.minWidth = px;
  }

  const total = widths.reduce((sum, w) => sum + (w > 0 ? w : 140), 0) + diffActionsColWidth;
  tableEl.style.tableLayout = 'fixed';
  tableEl.style.width = `${total}px`;
}

/**
 * Measures natural column widths and available inner width for all requested tables
 * in a single DOM append + layout read pass.
 */
export function measureTableLayoutBatch(
  items: readonly TableMeasureItem[],
  host: HTMLElement
): (TableMeasureResult | null)[] {
  const results: (TableMeasureResult | null)[] = new Array(items.length).fill(null);
  if (items.length === 0 || !host.isConnected || host.clientWidth <= 0) return results;

  const doc = host.ownerDocument ?? document;
  const batchRoot = doc.createElement('div');
  batchRoot.className = 'sb-table-measure-batch';
  batchRoot.setAttribute('aria-hidden', 'true');
  batchRoot.style.cssText = 'width:100%;height:0;margin:0;overflow:hidden;visibility:hidden;contain:layout paint;';

  const entries: Array<{
    index: number;
    probe: HTMLElement;
    wrapEl: HTMLElement;
    tableEl: HTMLTableElement;
    canReuse: boolean;
  }> = [];

  for (let i = 0; i < items.length; i++) {
    const { block, reuseWrap } = items[i];
    if (!block.table) continue;
    const isFullRender = block.table.rows.length <= 60;
    const sampledRows = isFullRender
      ? block.table.rows
      : sampleTableRowsForMeasurement(block.table.headers, block.table.rows);
    const probe = doc.createElement('div');
    probe.className = 'sb-block';
    probe.setAttribute('data-block-type', 'table');
    probe.style.cssText = 'height:0;margin:0;overflow:hidden;visibility:hidden;contain:layout paint;';
    probe.innerHTML = renderBlockHtml({
      ...block,
      table: { ...block.table, rows: sampledRows, colWidths: undefined },
    });
    const wrapEl = probe.querySelector('.spec-table-wrap') as HTMLElement | null;
    const tableEl = wrapEl?.querySelector('table') as HTMLTableElement | null;
    if (!wrapEl || !tableEl) continue;
    wrapEl.style.width = '100%';
    tableEl.style.width = 'max-content';
    batchRoot.appendChild(probe);
    entries.push({ index: i, probe, wrapEl, tableEl, canReuse: Boolean(reuseWrap && isFullRender) });
  }

  if (entries.length === 0) return results;

  host.appendChild(batchRoot);
  try {
    const first = entries[0];
    const wrapStyle = typeof getComputedStyle === 'function' ? getComputedStyle(first.wrapEl) : null;
    const wrapBorderX = wrapStyle
      ? (parseFloat(wrapStyle.borderLeftWidth) || 0) + (parseFloat(wrapStyle.borderRightWidth) || 0)
      : 2;
    const wrapPadX = wrapStyle
      ? (parseFloat(wrapStyle.paddingLeft) || 0) + (parseFloat(wrapStyle.paddingRight) || 0)
      : 0;
    const wrapRectW = first.wrapEl.getBoundingClientRect().width;
    let available: number;
    if (wrapRectW > 0) {
      available = Math.floor(wrapRectW - wrapBorderX - wrapPadX);
    } else {
      const probeStyle = typeof getComputedStyle === 'function' ? getComputedStyle(first.probe) : null;
      const probePadX = probeStyle
        ? (parseFloat(probeStyle.paddingLeft) || 0) + (parseFloat(probeStyle.paddingRight) || 0)
        : 0;
      available = Math.floor(first.probe.clientWidth - probePadX - (wrapBorderX || 2) - wrapPadX);
    }
    if (available <= 0) return results;

    for (const entry of entries) {
      const natural = Array.from(entry.tableEl.querySelectorAll('thead th')).map(
        (th) => Math.ceil(th.getBoundingClientRect().width) + 2
      );
      results[entry.index] = {
        natural,
        available,
        reusedWrapEl: entry.canReuse ? entry.wrapEl : undefined,
      };
    }
  } finally {
    batchRoot.remove();
  }

  for (const entry of entries) {
    if (!entry.canReuse) continue;
    entry.wrapEl.style.width = '';
    entry.tableEl.style.width = '';
  }

  return results;
}

/** Batch-measures all auto-width tables in `blocks` that are not reused or explicitly sized. */
export function premeasureDocumentTables(
  blocks: readonly SpecBlock[],
  host: HTMLElement,
  classify: (block: SpecBlock, idx: number) => { needed: boolean; reuseWrap: boolean }
): Map<number, TableMeasureResult | null> {
  const targets: Array<{ idx: number; item: TableMeasureItem }> = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type !== 'table' || !block.table) continue;
    const info = classify(block, i);
    if (!info.needed) continue;
    targets.push({ idx: i, item: { block, reuseWrap: info.reuseWrap } });
  }
  const map = new Map<number, TableMeasureResult | null>();
  if (targets.length === 0) return map;
  const measured = measureTableLayoutBatch(
    targets.map((t) => t.item),
    host
  );
  targets.forEach((t, pos) => {
    map.set(t.idx, measured[pos] ?? null);
  });
  return map;
}
