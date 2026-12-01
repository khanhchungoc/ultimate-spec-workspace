import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  DEFAULT_ROW_LIMIT,
  mountSpreadsheetPreview,
  normalizeSheetMatrix,
  parseDelimitedText,
} from '../src/previews/spreadsheetPreview.ts';
import type { PreviewContext } from '../src/previews/previewTypes.ts';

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
  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.aoa_to_sheet([
    ['ID', 'Payload', 'Notes'],
    ['0042', '<script>alert(1)</script>', 'First\nSecond'],
    ['0043', '<img src=x onerror=alert(1)>', 'Normal'],
  ]);
  const ws2 = XLSX.utils.aoa_to_sheet([
    ['Metric', 'Value'],
    ['Latency', '12ms'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws1, 'Summary');
  XLSX.utils.book_append_sheet(wb, ws2, 'Details');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  const bytes = out instanceof Uint8Array ? out : new Uint8Array(out);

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

  const badge = container.querySelector('.sb-preview-badge');
  assert.equal(badge?.textContent, 'XLSX');

  const meta = container.querySelector('.sb-preview-meta-text');
  assert.ok(meta?.textContent.includes('2 rows'));
  assert.ok(meta?.textContent.includes('3 cols'));
  assert.ok(meta?.textContent.includes('2 sheets'));

  const tabs = container.querySelectorAll('.sb-sheet-tab');
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].textContent, 'Summary');
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.ok(tabs[0].className.includes('active'));
  assert.equal(tabs[1].textContent, 'Details');
  assert.equal(tabs[1].getAttribute('aria-selected'), 'false');

  const tableHost = container.querySelector('.sb-sheet-table-host');
  assert.ok(tableHost);
  assert.ok(tableHost.innerHTML.includes('<div class="spec-table-wrap" data-freeze-cols="1">'));
  assert.ok(tableHost.innerHTML.includes('<th class="freeze-col" data-freeze-idx="0">ID</th>'));
  assert.ok(tableHost.innerHTML.includes('<td class="freeze-col" data-freeze-idx="0">0042</td>'));
  assert.ok(tableHost.innerHTML.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!tableHost.innerHTML.includes('<script>'));
  assert.ok(tableHost.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(tableHost.innerHTML.includes('First<br>Second'));

  // Test Quote File on sheet 1 and Open External
  const quoteBtn = container.querySelector('.sb-preview-quote-btn');
  const extBtn = container.querySelector('.sb-open-external-btn');
  quoteBtn?.click();
  extBtn?.click();
  assert.equal(externalCalls, 1);
  assert.deepEqual(quotedSuffixes, ['Summary']);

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
  assert.ok(meta?.textContent.includes('1 rows'));
  assert.ok(meta?.textContent.includes('2 cols'));

  // Quote File now sends sheet 2 name
  quoteBtn?.click();
  assert.deepEqual(quotedSuffixes, ['Summary', 'Details']);

  handle.destroy();
  assert.equal(container.innerHTML, '');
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
  assert.equal(csvContainer.querySelector('.sb-preview-badge')?.textContent, 'CSV');
  assert.equal(csvContainer.querySelectorAll('.sb-sheet-tab').length, 0);
  const csvTable = csvContainer.querySelector('.sb-sheet-table-host')?.innerHTML ?? '';
  assert.ok(csvTable.includes('<div class="spec-table-wrap" data-freeze-cols="1">'));
  assert.ok(csvTable.includes('007'));
  assert.ok(csvTable.includes('&lt;bob&gt;'));
  csvContainer.querySelector('.sb-preview-quote-btn')?.click();
  assert.deepEqual(csvQuoted, [undefined]);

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

  assert.equal(tsvContainer.querySelector('.sb-preview-badge')?.textContent, 'TSV');
  const tsvTable = tsvContainer.querySelector('.sb-sheet-table-host')?.innerHTML ?? '';
  assert.ok(tsvTable.includes('<th>action</th>'));
  assert.ok(tsvTable.includes('<td>login</td>'));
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
  const initialRowMatches = tableHost.innerHTML.match(/<tr><td /g) ?? [];
  assert.equal(initialRowMatches.length, DEFAULT_ROW_LIMIT);

  const moreInfo = container.querySelector('.sb-sheet-more-info');
  assert.equal(moreInfo?.textContent, `Showing ${DEFAULT_ROW_LIMIT} of ${totalRows} rows`);

  const showMoreBtn = container.querySelector('.sb-sheet-more-btn');
  showMoreBtn?.click();

  assert.equal(renderedCount, 2);
  const expandedRowMatches = tableHost.innerHTML.match(/<tr><td /g) ?? [];
  assert.equal(expandedRowMatches.length, totalRows);
  assert.equal(container.querySelector('.sb-sheet-more-bar'), null);
});
