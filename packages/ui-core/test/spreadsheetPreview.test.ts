import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  DEFAULT_ROW_LIMIT,
  LEGACY_XLS_UNSUPPORTED_MESSAGE,
  mountSpreadsheetPreview,
  normalizeSheetMatrix,
  parseDelimitedText,
} from '../src/previews/spreadsheetPreview.ts';
import {
  assertSafeZipArchive,
  parseXlsxWorkbook,
  ZipArchiveLimitError,
} from '../src/previews/xlsxReader.ts';
import type { PreviewContext } from '../src/previews/previewTypes.ts';

async function buildXlsxBytes(opts: {
  sheets: Array<{ name: string; xml: string }>;
  sharedStrings?: string[];
  stylesXml?: string;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  const sheetEntries = opts.sheets
    .map(
      (s, i) =>
        `<sheet name="${s.name.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetEntries}</sheets>
</workbook>`
  );
  const relEntries = opts.sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relEntries}</Relationships>`
  );
  if (opts.sharedStrings) {
    const sis = opts.sharedStrings
      .map(
        (s) =>
          `<si><t xml:space="preserve">${s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</t></si>`
      )
      .join('');
    zip.file(
      'xl/sharedStrings.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${opts.sharedStrings.length}" uniqueCount="${opts.sharedStrings.length}">${sis}</sst>`
    );
  }
  if (opts.stylesXml) {
    zip.file('xl/styles.xml', opts.stylesXml);
  }
  opts.sheets.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, s.xml);
  });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

class MockElement {
  tagName: string;
  ownerDocument: MockDocument;
  children: MockElement[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<() => void>> = {};
  type = '';
  private _textContent = '';
  private _innerHTML = '';

  constructor(tagName: string, ownerDocument: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  get className(): string {
    return this.attrs['class'] ?? '';
  }

  set className(value: string) {
    this.attrs['class'] = value;
  }

  get textContent(): string {
    if (this.children.length > 0) {
      return this.children.map((c) => c.textContent).join('');
    }
    return this._textContent;
  }

  set textContent(value: string) {
    this._textContent = value;
    this.children = [];
    this._innerHTML = '';
  }

  get innerHTML(): string {
    if (this.children.length > 0) {
      return this.children.map((c) => c.outerHTML).join('');
    }
    return this._innerHTML;
  }

  set innerHTML(value: string) {
    this._innerHTML = value;
    this.children = [];
    this._textContent = '';
  }

  get outerHTML(): string {
    const attrPairs = Object.entries(this.attrs)
      .map(([k, v]) => ` ${k}="${v}"`)
      .join('');
    const tag = this.tagName.toLowerCase();
    const inner = this.children.length > 0 ? this.innerHTML : this._innerHTML || this._textContent;
    return `<${tag}${attrPairs}>${inner}</${tag}>`;
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name] : null;
  }

  appendChild(child: MockElement): MockElement {
    this.children.push(child);
    return child;
  }

  addEventListener(event: string, cb: () => void): void {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(cb);
  }

  click(): void {
    for (const cb of this.listeners['click'] ?? []) {
      cb();
    }
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const cls = selector.startsWith('.') ? selector.slice(1) : null;
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (cls) {
          const classes = child.className.split(/\s+/).filter(Boolean);
          if (classes.includes(cls)) results.push(child);
        } else if (child.tagName.toLowerCase() === selector.toLowerCase()) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class MockDocument {
  createElement(tagName: string): MockElement {
    return new MockElement(tagName, this);
  }
}

function createContainer(): MockElement {
  const doc = new MockDocument();
  return doc.createElement('div');
}

function createContext(overrides: Partial<PreviewContext> = {}): PreviewContext {
  return {
    relativePath: 'data/sample.csv',
    readBinary: async () => new Uint8Array(),
    readText: async () => '',
    getAssetUrl: async () => '',
    getFileInfo: async () => ({ name: 'sample.csv', size: 128, modifiedAt: '2026-01-05T00:00:00.000Z' }),
    onOpenExternal: () => {},
    ...overrides,
  };
}

test('parseDelimitedText handles RFC-4180 quotes, escaped quotes, embedded newlines, CRLF, BOM, and leading zeros', () => {
  const csv = [
    '\uFEFFid,name,notes,date',
    '"0042","Alice ""Al""","Line 1\nLine 2",2026-01-05',
    '0099,Bob,"Multi\r\nCRLF",2026-02-10',
    '',
    '',
  ].join('\r\n');

  const parsed = parseDelimitedText(csv, ',');
  assert.deepEqual(parsed.headers, ['id', 'name', 'notes', 'date']);
  assert.deepEqual(parsed.rows, [
    ['0042', 'Alice "Al"', 'Line 1\nLine 2', '2026-01-05'],
    ['0099', 'Bob', 'Multi\r\nCRLF', '2026-02-10'],
  ]);
});

test('parseDelimitedText handles TSV tabs, ragged rows, blank headers, and empty input', () => {
  assert.deepEqual(parseDelimitedText('', ','), { headers: [], rows: [] });
  assert.deepEqual(parseDelimitedText('\n\r\n', '\t'), { headers: [], rows: [] });

  const tsv = 'ColA\t\n1\t2\t3\n4';
  const parsed = parseDelimitedText(tsv, '\t');
  assert.deepEqual(parsed.headers, ['ColA', 'Col 2', 'Col 3']);
  assert.deepEqual(parsed.rows, [
    ['1', '2', '3'],
    ['4', '', ''],
  ]);
});

test('normalizeSheetMatrix strips trailing empty rows, preserves strings, and normalizes widths', () => {
  const matrix: unknown[][] = [
    ['Name', '', 'Count'],
    ['Alpha', null, 12],
    ['', '', ''],
    ['Beta', undefined, 0],
    ['', '', ''],
    [],
  ];

  const normalized = normalizeSheetMatrix(matrix);
  assert.deepEqual(normalized.headers, ['Name', 'Col 2', 'Count']);
  assert.deepEqual(normalized.rows, [
    ['Alpha', '', '12'],
    ['', '', ''],
    ['Beta', '', '0'],
  ]);
});

test('mountSpreadsheetPreview renders multi-sheet .xlsx, switches tabs, escapes XSS, and fires callbacks', async () => {
  const bytes = await buildXlsxBytes({
    sharedStrings: [
      'ID',
      'Payload',
      'Notes',
      '0042',
      '<script>alert(1)</script>',
      'First\nSecond',
      '0043',
      '<img src=x onerror=alert(1)>',
      'Normal',
      'Metric',
      'Value',
      'Latency',
      '12ms',
    ],
    sheets: [
      {
        name: 'Summary',
        xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
          <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
          <row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c></row>
          <row r="3"><c r="A3" t="s"><v>6</v></c><c r="B3" t="s"><v>7</v></c><c r="C3" t="s"><v>8</v></c></row>
        </sheetData></worksheet>`,
      },
      {
        name: 'Details',
        xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
          <row r="1"><c r="A1" t="s"><v>9</v></c><c r="B1" t="s"><v>10</v></c></row>
          <row r="2"><c r="A2" t="s"><v>11</v></c><c r="B2" t="s"><v>12</v></c></row>
        </sheetData></worksheet>`,
      },
    ],
  });

  const container = createContainer();
  let externalCalls = 0;
  const quotedSuffixes: Array<string | undefined> = [];
  let tableRenderedCount = 0;

  const handle = await mountSpreadsheetPreview(
    container as unknown as HTMLElement,
    createContext({
      relativePath: 'specs/metrics.xlsx',
      readBinary: async () => bytes,
      getFileInfo: async () => ({ name: 'metrics.xlsx', size: bytes.byteLength, modifiedAt: '2026-01-05T00:00:00Z' }),
      onOpenExternal: () => {
        externalCalls++;
      },
      onQuoteFile: (suffix) => {
        quotedSuffixes.push(suffix);
      },
      onTableRendered: () => {
        tableRenderedCount++;
      },
    })
  );

  assert.equal(tableRenderedCount, 1);
  assert.equal(container.querySelector('.sb-preview-header'), null);
  assert.equal(container.querySelector('.sb-preview-quote-btn'), null);

  assert.equal(container.querySelector('.sb-preview-meta-text'), null);

  const tabs = container.querySelectorAll('.sb-sheet-tab');
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].textContent, 'Summary');
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.ok(tabs[0].className.includes('active'));
  assert.equal(tabs[1].textContent, 'Details');
  assert.equal(tabs[1].getAttribute('aria-selected'), 'false');

  const tableHost = container.querySelector('.sb-sheet-table-host');
  assert.ok(tableHost);
  assert.ok(tableHost.innerHTML.includes('class="spec-table-wrap sb-sheet-table-wrap"'));
  assert.ok(tableHost.innerHTML.includes('role="region"'));
  assert.ok(tableHost.innerHTML.includes('tabindex="0"'));
  assert.ok(tableHost.innerHTML.includes('<th scope="col" class="freeze-col" data-freeze-idx="0">ID</th>'));
  assert.ok(tableHost.innerHTML.includes('<th scope="row" class="sb-sheet-row-num">1</th>'));
  assert.ok(tableHost.innerHTML.includes('<td class="freeze-col sb-sheet-num" data-freeze-idx="0">0042</td>'));
  assert.ok(tableHost.innerHTML.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!tableHost.innerHTML.includes('<script>'));
  assert.ok(tableHost.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(tableHost.innerHTML.includes('First<br>Second'));

  // The sheet tabs sit below the grid, as in a spreadsheet app.
  const root = container.querySelector('.sb-spreadsheet-preview');
  assert.deepEqual(root?.children.map((c) => c.className), ['sb-sheet-toolbar', 'sb-sheet-body', 'sb-sheet-bar']);

  // Switch to tab 2 ("Details")
  tabs[1].click();
  assert.equal(tableRenderedCount, 2);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'false');
  assert.ok(!tabs[0].className.includes('active'));
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.ok(tabs[1].className.includes('active'));

  assert.ok(tableHost.innerHTML.includes('Latency'));
  assert.ok(tableHost.innerHTML.includes('12ms'));
  assert.ok(!tableHost.innerHTML.includes('0042'));

  // Find covers every sheet and starts at the open one.
  assert.deepEqual(handle.workbook?.find(/latency|payload/i), { count: 2, start: 1 });
  assert.deepEqual(handle.workbook?.find(null), { count: 0, start: 0 });

  handle.destroy();
  assert.equal(container.innerHTML, '');
});

test('parseXlsxWorkbook supports sparse cells, inline strings, booleans, formulas, and Excel serial dates', async () => {
  const bytes = await buildXlsxBytes({
    sharedStrings: ['SharedVal'],
    stylesXml: `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cellXfs count="2">
    <xf numFmtId="0"/>
    <xf numFmtId="14"/>
  </cellXfs>
</styleSheet>`,
    sheets: [
      {
        name: 'Sparse',
        xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>Inline</t></is></c>
            <c r="C1" t="s"><v>0</v></c>
          </row>
          <row r="3">
            <c r="A3" t="b"><v>1</v></c>
            <c r="B3"><f>10+32</f><v>42</v></c>
            <c r="D3" s="1"><v>46027</v></c>
            <c r="AA3" t="inlineStr"><is><t>Col27</t></is></c>
          </row>
        </sheetData></worksheet>`,
      },
    ],
  });

  const sheets = await parseXlsxWorkbook(bytes);
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].name, 'Sparse');
  assert.equal(sheets[0].matrix[0][0], 'Inline');
  assert.equal(sheets[0].matrix[0][1], '');
  assert.equal(sheets[0].matrix[0][2], 'SharedVal');
  assert.deepEqual(sheets[0].matrix[1], []);
  assert.equal(sheets[0].matrix[2][0], 'TRUE');
  assert.equal(sheets[0].matrix[2][1], '42');
  assert.equal(sheets[0].matrix[2][3], '2026-01-05');
  assert.equal(sheets[0].matrix[2][26], 'Col27');
});

test('parseXlsxWorkbook shows decimals as Excel does and keeps integers as written', async () => {
  const raw = ['7.0000000000000007E-2', '0.30000000000000004', '1.5E3', '0.75', '12345678901234567890', '-2'];
  const cells = raw.map((v) => `<c><v>${v}</v></c>`).join('');
  const bytes = await buildXlsxBytes({
    sheets: [{ name: 'Numbers', xml: `<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>` }],
  });
  const [sheet] = await parseXlsxWorkbook(bytes);
  assert.deepEqual(sheet.matrix[0], ['0.07', '0.3', '1500', '0.75', '12345678901234567890', '-2']);
});

test('mountSpreadsheetPreview shows friendly message for legacy binary .xls files', async () => {
  const container = createContainer();
  const ole2Magic = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);

  await mountSpreadsheetPreview(
    container as unknown as HTMLElement,
    createContext({
      relativePath: 'legacy/report.xls',
      readBinary: async () => ole2Magic,
    })
  );
  assert.ok(container.innerHTML.includes(LEGACY_XLS_UNSUPPORTED_MESSAGE));

  const renamedContainer = createContainer();
  await mountSpreadsheetPreview(
    renamedContainer as unknown as HTMLElement,
    createContext({
      relativePath: 'legacy/renamed.xlsx',
      readBinary: async () => ole2Magic,
    })
  );
  assert.ok(renamedContainer.innerHTML.includes(LEGACY_XLS_UNSUPPORTED_MESSAGE));
});

test('xlsxReader rejects zip-bomb entry count, decompressed byte size, and sheet dimension caps', async () => {
  // 1. Entry count cap
  const manyEntriesZip = new JSZip();
  for (let i = 0; i < 6; i++) {
    manyEntriesZip.file(`entry-${i}.txt`, 'x');
  }
  const manyBuf = await manyEntriesZip.generateAsync({ type: 'uint8array' });
  const loadedMany = await JSZip.loadAsync(manyBuf);
  assert.throws(() => assertSafeZipArchive(loadedMany, { maxEntries: 5 }), ZipArchiveLimitError);

  // 2. Decompressed byte size cap (highly compressible payload)
  const bigBytes = await buildXlsxBytes({
    sheets: [
      {
        name: 'Huge',
        xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${'A'.repeat(20_000)}</t></is></c></row></sheetData></worksheet>`,
      },
    ],
  });
  await assert.rejects(
    () => parseXlsxWorkbook(bigBytes, { maxBytes: 4_096 }),
    ZipArchiveLimitError
  );

  // 3. Row and column dimension caps
  const highRowBytes = await buildXlsxBytes({
    sheets: [
      {
        name: 'TooTall',
        xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="50001"><c r="A50001"><v>1</v></c></row></sheetData></worksheet>`,
      },
    ],
  });
  await assert.rejects(() => parseXlsxWorkbook(highRowBytes), ZipArchiveLimitError);

  const wideColBytes = await buildXlsxBytes({
    sheets: [
      {
        name: 'TooWide',
        xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="ZZ1"><v>1</v></c></row></sheetData></worksheet>`,
      },
    ],
  });
  await assert.rejects(() => parseXlsxWorkbook(wideColBytes), ZipArchiveLimitError);
});

test('mountSpreadsheetPreview renders .csv and .tsv files with frozen column table and no sheet tabs', async () => {
  const csvContainer = createContainer();
  const csvQuoted: Array<string | undefined> = [];
  let csvRendered = 0;

  await mountSpreadsheetPreview(
    csvContainer as unknown as HTMLElement,
    createContext({
      relativePath: 'exports/users.csv',
      readText: async () => 'code,user\n"007","<bob>"',
      onQuoteFile: (s) => csvQuoted.push(s),
      onTableRendered: () => {
        csvRendered++;
      },
    })
  );

  assert.equal(csvRendered, 1);
  assert.equal(csvContainer.querySelector('.sb-preview-header'), null);
  assert.equal(csvContainer.querySelector('.sb-preview-quote-btn'), null);
  assert.equal(csvContainer.querySelectorAll('.sb-sheet-tab').length, 0);
  const csvTable = csvContainer.querySelector('.sb-sheet-table-host')?.innerHTML ?? '';
  assert.ok(csvTable.includes('class="spec-table-wrap sb-sheet-table-wrap"'));
  assert.ok(csvTable.includes('data-freeze-cols="2"'));
  assert.ok(csvTable.includes('007'));
  assert.ok(csvTable.includes('&lt;bob&gt;'));

  const tsvContainer = createContainer();
  await mountSpreadsheetPreview(
    tsvContainer as unknown as HTMLElement,
    createContext({
      relativePath: 'exports/events.tsv',
      readText: async () => 'id\taction\n1\tlogin',
      getFileInfo: async () => {
        throw new Error('stat unavailable');
      },
    })
  );

  assert.equal(tsvContainer.querySelector('.sb-preview-header'), null);
  const tsvTable = tsvContainer.querySelector('.sb-sheet-table-host')?.innerHTML ?? '';
  assert.ok(tsvTable.includes('<th scope="col">action</th>'));
  assert.ok(tsvTable.includes('<td>login</td>'));
});

test('mountSpreadsheetPreview filters rows live and shows empty message when no rows match', async () => {
  const container = createContainer();
  await mountSpreadsheetPreview(
    container as unknown as HTMLElement,
    createContext({
      relativePath: 'data/orders.csv',
      readText: async () => 'id,customer,amount\n101,Alice,250\n102,Bob,400\n103,Alice,120',
    })
  );

  const input = container.querySelector('.sb-sheet-filter-input') as unknown as {
    value: string;
    listeners: Record<string, Array<() => void>>;
  };
  const status = container.querySelector('.sb-sheet-filter-status')!;
  const tableHost = container.querySelector('.sb-sheet-table-host')!;

  input.value = 'alice';
  for (const cb of input.listeners['input'] ?? []) cb();
  assert.equal(status.textContent, '2 of 3 rows match');
  assert.ok(tableHost.innerHTML.includes('Alice'));
  assert.ok(!tableHost.innerHTML.includes('Bob'));

  input.value = 'missing';
  for (const cb of input.listeners['input'] ?? []) cb();
  assert.equal(status.textContent, '0 of 3 rows match');
  assert.ok(tableHost.innerHTML.includes('No rows match'));
});

test('mountSpreadsheetPreview paginates large tables over DEFAULT_ROW_LIMIT and shows bloat banner over 10 MB', async () => {
  const totalRows = DEFAULT_ROW_LIMIT + 25;
  const lines = ['idx,val'];
  for (let i = 1; i <= totalRows; i++) {
    lines.push(`${i},row-${i}`);
  }

  const container = createContainer();
  let renderedCount = 0;

  await mountSpreadsheetPreview(
    container as unknown as HTMLElement,
    createContext({
      relativePath: 'big/large.csv',
      readText: async () => lines.join('\n'),
      getFileInfo: async () => ({
        name: 'large.csv',
        size: 12 * 1024 * 1024,
        modifiedAt: '2026-01-05T00:00:00Z',
      }),
      onTableRendered: () => {
        renderedCount++;
      },
    })
  );

  assert.equal(renderedCount, 1);
  assert.ok(container.innerHTML.includes('sb-bloat-banner'));

  const tableHost = container.querySelector('.sb-sheet-table-host')!;
  const initialRowMatches = tableHost.innerHTML.match(/<tr><th scope="row" class="sb-sheet-row-num">/g) ?? [];
  assert.equal(initialRowMatches.length, DEFAULT_ROW_LIMIT);

  const moreInfo = container.querySelector('.sb-sheet-more-info');
  assert.equal(moreInfo?.textContent, `Showing ${DEFAULT_ROW_LIMIT} of ${totalRows} rows`);

  const showMoreBtn = container.querySelector('.sb-sheet-more-btn');
  showMoreBtn?.click();

  assert.equal(renderedCount, 2);
  const expandedRowMatches = tableHost.innerHTML.match(/<tr><th scope="row" class="sb-sheet-row-num">/g) ?? [];
  assert.equal(expandedRowMatches.length, totalRows);
  assert.equal(container.querySelector('.sb-sheet-more-bar'), null);
});
