import type { ParsedXlsxSheet } from './previews/xlsxReader.ts';
import { isWithinSearchPath, isWorkbookFile, MAX_SEARCH_FILE_BYTES, type TextHit } from './search.ts';
import { LruCache } from './ui/lruCache.ts';

const MAX_SNIPPET_CHARS = 160;
/** Unpacked size limit, lower than in the viewer: a search must not hold up the page. */
const MAX_UNPACKED_BYTES = 40 * 1024 * 1024;
const MAX_CACHED_WORKBOOKS = 12;

export interface WorkbookCell {
  sheet: string;
  /** 0-based, counted from the top of the sheet (row 0 is the header row of the viewer). */
  row: number;
  col: number;
}

/** Address of a cell as Excel writes it: `Lookups!C5`. */
export function formatCellRef({ sheet, row, col }: WorkbookCell): string {
  let letters = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return `${sheet}!${letters}${row + 1}`;
}

export function parseCellRef(ref: string): WorkbookCell | null {
  const match = /^(.*)!([A-Z]+)([1-9]\d*)$/s.exec(ref);
  if (!match) return null;
  let col = 0;
  for (const letter of match[2]) col = col * 26 + letter.charCodeAt(0) - 64;
  return { sheet: match[1], row: Number(match[3]) - 1, col: col - 1 };
}

/** The filled cells of a row, cut to a window around the match when they are too long. */
function rowSnippet(row: readonly string[], col: number, matchIndex: number): string {
  let text = '';
  let at = 0;
  row.forEach((cell, i) => {
    if (!cell.trim()) return;
    if (text) text += ' · ';
    if (i === col) at = text.length + matchIndex;
    text += cell.replace(/\s/g, ' ');
  });
  if (text.length <= MAX_SNIPPET_CHARS) return text;
  const start = Math.max(0, Math.min(at - 40, text.length - MAX_SNIPPET_CHARS));
  const end = start + MAX_SNIPPET_CHARS;
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

/** One hit for each row with a match, in sheet order. `headingSlug` holds the address of the first matching cell. */
export function searchWorkbookSheets(
  path: string,
  sheets: readonly ParsedXlsxSheet[],
  query: string,
  limit: number
): TextHit[] {
  const needle = query.trim().toLowerCase();
  const hits: TextHit[] = [];
  if (!needle) return hits;
  for (const { name, matrix } of sheets) {
    for (let row = 0; row < matrix.length; row++) {
      for (let col = 0; col < matrix[row].length; col++) {
        const at = matrix[row][col].toLowerCase().indexOf(needle);
        if (at < 0) continue;
        if (hits.length >= limit) return hits;
        hits.push({
          path,
          line: row + 1,
          snippet: rowSnippet(matrix[row], col, at),
          headingSlug: formatCellRef({ sheet: name, row, col }),
          headingTrail: [name],
        });
        break;
      }
    }
  }
  return hits;
}

export interface WorkbookSearchHost {
  listFiles(): readonly string[];
  readBinary(path: string): Promise<Uint8Array>;
  getFileInfo(path: string): Promise<{ size: number; modifiedAt: string }>;
}

export interface WorkbookSearchOptions {
  limit: number;
  withinPath?: string;
  signal?: AbortSignal;
}

/**
 * Text search inside `.xlsx` files. The hosts only search plain text, so the page reads the workbooks itself.
 * Read workbooks are kept until the file changes. A file that cannot be read is skipped.
 */
export function createWorkbookSearch(host: WorkbookSearchHost) {
  const cache = new LruCache<string, { stamp: string; sheets: Promise<ParsedXlsxSheet[]> }>(MAX_CACHED_WORKBOOKS);

  async function read(path: string): Promise<ParsedXlsxSheet[]> {
    const info = await host.getFileInfo(path);
    if (info.size > MAX_SEARCH_FILE_BYTES) return [];
    const stamp = `${info.modifiedAt}:${info.size}`;
    const known = cache.get(path);
    if (known?.stamp === stamp) return known.sheets;
    const sheets = (async () => {
      const bytes = await host.readBinary(path);
      const { parseXlsxWorkbook } = await import('./previews/xlsxReader.ts');
      return parseXlsxWorkbook(bytes, { maxBytes: MAX_UNPACKED_BYTES });
    })().catch((): ParsedXlsxSheet[] => []);
    cache.set(path, { stamp, sheets });
    return sheets;
  }

  return async (query: string, { limit, withinPath, signal }: WorkbookSearchOptions): Promise<TextHit[]> => {
    const hits: TextHit[] = [];
    for (const path of host.listFiles()) {
      if (hits.length >= limit) break;
      if (!isWorkbookFile(path) || !isWithinSearchPath(path, withinPath)) continue;
      signal?.throwIfAborted();
      const sheets = await read(path).catch((): ParsedXlsxSheet[] => []);
      hits.push(...searchWorkbookSheets(path, sheets, query, limit - hits.length));
    }
    signal?.throwIfAborted();
    return hits;
  };
}

/** Joins both lists within `limit`. Workbooks keep a quarter of the places when plain text alone would fill them all. */
export function mergeTextHits(text: readonly TextHit[], workbook: readonly TextHit[], limit: number): TextHit[] {
  const keep = Math.min(workbook.length, Math.max(limit - text.length, Math.floor(limit / 4)));
  return [...text.slice(0, limit - keep), ...workbook.slice(0, keep)];
}
