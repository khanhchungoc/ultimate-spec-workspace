import JSZip from 'jszip';

export const MAX_ZIP_DECOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_ZIP_ENTRIES = 2_000;
export const MAX_XLSX_ROWS = 50_000;
export const MAX_XLSX_COLS = 500;

export class ZipArchiveLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipArchiveLimitError';
  }
}

export interface ZipBoundsOptions {
  maxEntries?: number;
  maxBytes?: number;
}

export interface XlsxReadLimits extends ZipBoundsOptions {
  maxRows?: number;
  maxCols?: number;
}

export interface ParsedXlsxSheet {
  name: string;
  matrix: string[][];
}

/** Checks for the OLE2 Compound Document header used by legacy binary `.xls` files. */
export function isLegacyBinaryXls(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

/**
 * Validates entry count and declared total uncompressed bytes of a ZIP archive
 * BEFORE any entry is decompressed (zip-bomb defense).
 */
export function assertSafeZipArchive(zip: JSZip, opts: ZipBoundsOptions = {}): void {
  const maxEntries = opts.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxBytes = opts.maxBytes ?? MAX_ZIP_DECOMPRESSED_BYTES;
  const files = Object.values(zip.files);

  if (files.length > maxEntries) {
    throw new ZipArchiveLimitError(
      `Archive contains too many entries (${files.length} exceeds the ${maxEntries} limit).`
    );
  }

  let declaredBytes = 0;
  for (const file of files) {
    const internal = (file as unknown as { _data?: { uncompressedSize?: number } })._data;
    const size = internal?.uncompressedSize;
    if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
      declaredBytes += size;
      if (declaredBytes > maxBytes) {
        throw new ZipArchiveLimitError(
          `Archive decompressed size exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`
        );
      }
    }
  }
}

/**
 * Decompresses a ZIP entry as UTF-8 text while enforcing a cumulative decompressed byte budget
 * (protects against spoofed ZIP central directory headers).
 */
export async function readBoundedZipText(
  zip: JSZip,
  entryPath: string,
  budget: { remainingBytes: number; maxBytes?: number }
): Promise<string> {
  const file = zip.files[entryPath];
  if (!file) {
    throw new Error(`Missing archive entry: ${entryPath}`);
  }
  const bytes = await file.async('uint8array');
  budget.remainingBytes -= bytes.byteLength;
  if (budget.remainingBytes < 0) {
    const limitMb = Math.round((budget.maxBytes ?? MAX_ZIP_DECOMPRESSED_BYTES) / (1024 * 1024));
    throw new ZipArchiveLimitError(`Archive decompressed size exceeds the ${limitMb} MB limit.`);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(lt|gt|quot|apos|amp));/g, (match, dec, hex, named) => {
    if (dec) {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (hex) {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    switch (named) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      case 'amp':
        return '&';
      default:
        return match;
    }
  });
}

function localName(rawName: string): string {
  const colonIdx = rawName.indexOf(':');
  return colonIdx >= 0 ? rawName.slice(colonIdx + 1) : rawName;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = raw.length;
  while (i < len) {
    while (i < len && /\s/.test(raw[i])) i++;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(raw[i])) i++;
    const fullName = raw.slice(nameStart, i);
    if (!fullName) {
      i++;
      continue;
    }
    while (i < len && /\s/.test(raw[i])) i++;
    if (raw[i] !== '=') continue;
    i++;
    while (i < len && /\s/.test(raw[i])) i++;
    const quote = raw[i];
    if (quote !== '"' && quote !== "'") continue;
    i++;
    const valStart = i;
    while (i < len && raw[i] !== quote) i++;
    const value = decodeXmlEntities(raw.slice(valStart, i));
    if (i < len) i++;
    attrs[fullName] = value;
    const local = localName(fullName);
    if (!(local in attrs)) {
      attrs[local] = value;
    }
  }
  return attrs;
}

/**
 * Minimal, non-backtracking XML tree parser that works identically in browsers and Node.js
 * without DOMParser and without external entity (XXE) expansion.
 */
function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let i = 0;
  const len = xml.length;

  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      if (i < len) {
        stack[stack.length - 1].text += decodeXmlEntities(xml.slice(i));
      }
      break;
    }

    if (lt > i) {
      stack[stack.length - 1].text += decodeXmlEntities(xml.slice(i, lt));
    }

    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      const data = end === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      stack[stack.length - 1].text += data;
      i = end === -1 ? len : end + 3;
      continue;
    }

    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }

    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Find closing '>' outside of quoted attribute values.
    let gt = lt + 1;
    let inQuote: string | null = null;
    while (gt < len) {
      const ch = xml[gt];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    const tagContent = xml.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!tagContent) continue;

    if (tagContent.startsWith('/')) {
      const closeTag = localName(tagContent.slice(1).trim());
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = tagContent.endsWith('/');
    const body = selfClosing ? tagContent.slice(0, -1).trim() : tagContent;
    const spaceIdx = body.search(/\s/);
    const rawTag = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
    const rawAttrs = spaceIdx === -1 ? '' : body.slice(spaceIdx + 1);

    const node: XmlNode = {
      tag: localName(rawTag),
      attrs: rawAttrs ? parseAttributes(rawAttrs) : {},
      children: [],
      text: '',
    };

    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root;
}

function findDescendants(node: XmlNode, tag: string, out: XmlNode[] = []): XmlNode[] {
  for (const child of node.children) {
    if (child.tag === tag) out.push(child);
    findDescendants(child, tag, out);
  }
  return out;
}

function findChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

/** Collects text from `<t>` nodes inside `<si>` or `<is>`, skipping `<rPh>` phonetic runs. */
function collectRichText(node: XmlNode): string {
  let result = '';
  const walk = (cur: XmlNode) => {
    if (cur.tag === 'rPh') return;
    if (cur.tag === 't') {
      result += cur.text;
      return;
    }
    for (const child of cur.children) {
      walk(child);
    }
  };
  walk(node);
  return result;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i);
    const upper = code >= 97 ? code - 32 : code;
    if (upper < 65 || upper > 90) return -1;
    idx = idx * 26 + (upper - 64);
  }
  return idx - 1;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const match = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!match) return null;
  const col = colLettersToIndex(match[1]);
  const row = Number.parseInt(match[2], 10) - 1;
  if (col < 0 || !Number.isFinite(row) || row < 0) return null;
  return { row, col };
}

function resolveZipEntry(zip: JSZip, targetPath: string): string | null {
  const normalized = targetPath.replace(/^\/+/, '');
  if (zip.files[normalized]) return normalized;
  const lower = normalized.toLowerCase();
  for (const key of Object.keys(zip.files)) {
    if (key.toLowerCase() === lower) return key;
  }
  return null;
}

function resolveWorkbookTarget(target: string): string {
  const cleaned = target.replace(/\\/g, '/').trim();
  if (cleaned.startsWith('/')) {
    return cleaned.slice(1);
  }
  const parts = `xl/${cleaned}`.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

const BUILTIN_DATE_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormatCode(code: string): boolean {
  // Remove quoted literals and bracketed locale/color tokens before checking date tokens.
  const stripped = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
  return /[ymdhs]/i.test(stripped) && !/[#0?]/.test(stripped);
}

function parseDateStyleIndices(stylesXml: string): Set<number> {
  const dateStyles = new Set<number>();
  const doc = parseXml(stylesXml);
  const customDateFmtIds = new Set<number>();

  for (const numFmt of findDescendants(doc, 'numFmt')) {
    const id = Number.parseInt(numFmt.attrs['numFmtId'] ?? '', 10);
    const code = numFmt.attrs['formatCode'] ?? '';
    if (Number.isFinite(id) && isDateFormatCode(code)) {
      customDateFmtIds.add(id);
    }
  }

  const cellXfs = findDescendants(doc, 'cellXfs')[0];
  if (!cellXfs) return dateStyles;
  const xfs = cellXfs.children.filter((c) => c.tag === 'xf');
  xfs.forEach((xf, idx) => {
    const fmtId = Number.parseInt(xf.attrs['numFmtId'] ?? '', 10);
    if (BUILTIN_DATE_FMT_IDS.has(fmtId) || customDateFmtIds.has(fmtId)) {
      dateStyles.add(idx);
    }
  });
  return dateStyles;
}

/**
 * Files store the full binary value (`7.0000000000000007E-2`); Excel shows 15 significant digits (`0.07`).
 * Plain integers are kept as written.
 */
function formatRawNumber(raw: string): string {
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(raw) || !/[.eE]/.test(raw)) return raw;
  const num = Number(raw);
  return Number.isFinite(num) ? String(Number(num.toPrecision(15))) : raw;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatExcelSerialDate(serial: number, date1904: boolean): string {
  if (!Number.isFinite(serial) || serial < 0) return String(serial);
  const wholeDays = Math.floor(serial);
  const fracDay = serial - wholeDays;
  const msPerDay = 86_400_000;
  let epochMs: number;
  if (date1904) {
    epochMs = Date.UTC(1904, 0, 1) + wholeDays * msPerDay;
  } else {
    // Excel 1900 date system treats 1900 as a leap year (day 60 = 1900-02-29).
    const adjustedDays = wholeDays >= 60 ? wholeDays - 1 : wholeDays;
    epochMs = Date.UTC(1899, 11, 31) + adjustedDays * msPerDay;
  }
  const timeMs = Math.round(fracDay * msPerDay);
  const dt = new Date(epochMs + timeMs);
  const datePart = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  if (timeMs === 0) return datePart;
  return `${datePart} ${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}:${pad2(dt.getUTCSeconds())}`;
}

/**
 * Parses an OOXML `.xlsx` workbook from raw bytes using `jszip` and a lightweight XML parser.
 * Enforces zip-bomb bounds (entry count, decompressed size) and sheet dimension bounds.
 */
export async function parseXlsxWorkbook(
  bytes: Uint8Array,
  limits: XlsxReadLimits = {}
): Promise<ParsedXlsxSheet[]> {
  const maxEntries = limits.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxBytes = limits.maxBytes ?? MAX_ZIP_DECOMPRESSED_BYTES;
  const maxRows = limits.maxRows ?? MAX_XLSX_ROWS;
  const maxCols = limits.maxCols ?? MAX_XLSX_COLS;

  const zip = await JSZip.loadAsync(bytes);
  assertSafeZipArchive(zip, { maxEntries, maxBytes });

  const budget = { remainingBytes: maxBytes, maxBytes };

  const workbookEntry = resolveZipEntry(zip, 'xl/workbook.xml');
  if (!workbookEntry) {
    throw new Error('Invalid .xlsx archive: missing xl/workbook.xml.');
  }
  const workbookXml = await readBoundedZipText(zip, workbookEntry, budget);
  const workbookDoc = parseXml(workbookXml);

  const wbPr = findDescendants(workbookDoc, 'workbookPr')[0];
  const date1904 = wbPr?.attrs['date1904'] === '1' || wbPr?.attrs['date1904']?.toLowerCase() === 'true';

  // Map relationship IDs -> worksheet paths.
  const relMap = new Map<string, string>();
  const relsEntry = resolveZipEntry(zip, 'xl/_rels/workbook.xml.rels');
  if (relsEntry) {
    const relsXml = await readBoundedZipText(zip, relsEntry, budget);
    const relsDoc = parseXml(relsXml);
    for (const rel of findDescendants(relsDoc, 'Relationship')) {
      const id = rel.attrs['Id'];
      const target = rel.attrs['Target'];
      if (id && target) {
        relMap.set(id, resolveWorkbookTarget(target));
      }
    }
  }

  // Load shared strings if present.
  const sharedStrings: string[] = [];
  const sstEntry = resolveZipEntry(zip, 'xl/sharedStrings.xml');
  if (sstEntry) {
    const sstXml = await readBoundedZipText(zip, sstEntry, budget);
    const sstDoc = parseXml(sstXml);
    for (const si of findDescendants(sstDoc, 'si')) {
      sharedStrings.push(collectRichText(si));
    }
  }

  // Load styles for basic date detection if present.
  let dateStyleIndices = new Set<number>();
  const stylesEntry = resolveZipEntry(zip, 'xl/styles.xml');
  if (stylesEntry) {
    const stylesXml = await readBoundedZipText(zip, stylesEntry, budget);
    dateStyleIndices = parseDateStyleIndices(stylesXml);
  }

  const sheetEls = findDescendants(workbookDoc, 'sheet');
  const sheets: ParsedXlsxSheet[] = [];

  for (let sheetIdx = 0; sheetIdx < sheetEls.length; sheetIdx++) {
    const sheetEl = sheetEls[sheetIdx];
    const name = sheetEl.attrs['name'] || `Sheet ${sheetIdx + 1}`;
    const relId = sheetEl.attrs['r:id'] ?? sheetEl.attrs['id'] ?? '';
    const targetPath = relMap.get(relId) ?? `xl/worksheets/sheet${sheetIdx + 1}.xml`;
    const sheetEntry = resolveZipEntry(zip, targetPath);

    if (!sheetEntry) {
      sheets.push({ name, matrix: [] });
      continue;
    }

    const sheetXml = await readBoundedZipText(zip, sheetEntry, budget);
    const sheetDoc = parseXml(sheetXml);
    const sheetData = findDescendants(sheetDoc, 'sheetData')[0];
    if (!sheetData) {
      sheets.push({ name, matrix: [] });
      continue;
    }

    const matrix: string[][] = [];
    let currentRowIdx = -1;

    for (const rowNode of sheetData.children) {
      if (rowNode.tag !== 'row') continue;
      const rowAttr = rowNode.attrs['r'];
      const parsedRowNum = rowAttr ? Number.parseInt(rowAttr, 10) - 1 : currentRowIdx + 1;
      const rowIdx = Number.isFinite(parsedRowNum) && parsedRowNum >= 0 ? parsedRowNum : currentRowIdx + 1;
      currentRowIdx = rowIdx;

      if (rowIdx >= maxRows) {
        throw new ZipArchiveLimitError(
          `Sheet "${name}" exceeds the maximum supported row limit (${maxRows} rows).`
        );
      }

      let currentColIdx = -1;
      for (const cellNode of rowNode.children) {
        if (cellNode.tag !== 'c') continue;
        const cellRef = cellNode.attrs['r'];
        const parsedRef = cellRef ? parseCellRef(cellRef) : null;
        const targetRow = parsedRef ? parsedRef.row : rowIdx;
        const targetCol = parsedRef ? parsedRef.col : currentColIdx + 1;
        currentColIdx = targetCol;

        if (targetRow >= maxRows) {
          throw new ZipArchiveLimitError(
            `Sheet "${name}" exceeds the maximum supported row limit (${maxRows} rows).`
          );
        }
        if (targetCol >= maxCols) {
          throw new ZipArchiveLimitError(
            `Sheet "${name}" exceeds the maximum supported column limit (${maxCols} columns).`
          );
        }

        const cellType = cellNode.attrs['t'] ?? '';
        let value = '';

        if (cellType === 'inlineStr') {
          const isNode = findChild(cellNode, 'is');
          value = isNode ? collectRichText(isNode) : '';
        } else {
          const vNode = findChild(cellNode, 'v');
          const rawVal = vNode ? vNode.text : '';
          if (cellType === 's') {
            const sstIdx = Number.parseInt(rawVal, 10);
            value = Number.isFinite(sstIdx) && sstIdx >= 0 && sstIdx < sharedStrings.length
              ? sharedStrings[sstIdx]
              : '';
          } else if (cellType === 'b') {
            value = rawVal === '1' || rawVal.toLowerCase() === 'true' ? 'TRUE' : rawVal === '0' ? 'FALSE' : rawVal;
          } else if (cellType === 'str' || cellType === 'e') {
            value = rawVal;
          } else if (rawVal !== '') {
            const styleAttr = cellNode.attrs['s'];
            const styleIdx = styleAttr ? Number.parseInt(styleAttr, 10) : -1;
            if (styleIdx >= 0 && dateStyleIndices.has(styleIdx)) {
              const num = Number(rawVal);
              value = Number.isFinite(num) ? formatExcelSerialDate(num, date1904) : rawVal;
            } else {
              value = formatRawNumber(rawVal);
            }
          }
        }

        while (matrix.length <= targetRow) {
          matrix.push([]);
        }
        const rowArr = matrix[targetRow];
        while (rowArr.length <= targetCol) {
          rowArr.push('');
        }
        rowArr[targetCol] = value;
      }
    }

    sheets.push({ name, matrix });
  }

  return sheets;
}
