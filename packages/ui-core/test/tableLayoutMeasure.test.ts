import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import {
  applyTableColumnWidthsToDom,
  measureTableLayoutBatch,
  premeasureDocumentTables,
  sampleTableRowsForMeasurement,
} from '../src/ui/tableLayoutMeasure.ts';

class MockMeasureEl {
  tagName: string;
  ownerDocument: MockDoc;
  parentElement: MockMeasureEl | null = null;
  children: MockMeasureEl[] = [];
  attrs = new Map<string, string>();
  className = '';
  isConnected = true;
  clientWidth = 0;
  private html = '';
  style: Record<string, string> = { cssText: '', width: '', minWidth: '', tableLayout: '' };
  constructor(tagName: string, ownerDocument: MockDoc) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument;
  }
  set innerHTML(v: string) {
    this.html = v;
    this.children = [];
    // Parse just enough structure (.spec-table-wrap > table > thead > tr > th) from renderBlockHtml output.
    const thMatches = [...v.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)];
    if (v.includes('spec-table-wrap') && v.includes('<table')) {
      const wrap = new MockMeasureEl('div', this.ownerDocument);
      wrap.className = 'spec-table-wrap';
      const table = new MockMeasureEl('table', this.ownerDocument);
      const thead = new MockMeasureEl('thead', this.ownerDocument);
      const tr = new MockMeasureEl('tr', this.ownerDocument);
      for (const m of thMatches) {
        const th = new MockMeasureEl('th', this.ownerDocument);
        th.innerHTML = m[1];
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      table.appendChild(thead);
      wrap.appendChild(table);
      this.appendChild(wrap);
    }
  }
  get innerHTML() {
    return this.html;
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  appendChild(child: MockMeasureEl) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  prepend(child: MockMeasureEl) {
    child.parentElement = this;
    this.children.unshift(child);
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }
  querySelectorAll(sel: string): MockMeasureEl[] {
    const matches = (el: MockMeasureEl): boolean => {
      if (sel === 'thead th') return el.tagName === 'th' && el.parentElement?.parentElement?.tagName === 'thead';
      if (sel === 'col') return el.tagName === 'col';
      if (sel === '.spec-table-wrap') return el.className.split(' ').includes('spec-table-wrap');
      return el.tagName === sel;
    };
    const out: MockMeasureEl[] = [];
    const walk = (node: MockMeasureEl) => {
      for (const c of node.children) {
        if (matches(c)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): MockMeasureEl | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  getBoundingClientRect(): { width: number } {
    this.ownerDocument.layoutReads += 1;
    if (this.className.includes('spec-table-wrap')) {
      return { width: this.ownerDocument.wrapWidth };
    }
    if (this.tagName === 'th') {
      const idx = this.parentElement?.children.indexOf(this) ?? 0;
      return { width: 80 + idx * 40 };
    }
    return { width: 0 };
  }
}

class MockDoc {
  layoutReads = 0;
  wrapWidth = 720;
  createElement(tag: string) {
    return new MockMeasureEl(tag, this);
  }
}

test('measureTableLayoutBatch measures N tables in a single host append + remove pass', () => {
  const doc = new MockDoc();
  const host = new MockMeasureEl('div', doc);
  host.clientWidth = 740;

  let appendCalls = 0;
  const origAppend = host.appendChild.bind(host);
  host.appendChild = (child: MockMeasureEl) => {
    appendCalls += 1;
    return origAppend(child);
  };

  const md = [
    '| A | B |\n| --- | --- |\n| 1 | 2 |',
    '| C | D | E |\n| --- | --- | --- |\n| 1 | 2 | 3 |',
    '| F | G |\n| --- | --- |\n| x | y |',
  ].join('\n\n');
  const blocks = parseSpecBlocks(md).filter((b) => b.type === 'table');
  assert.equal(blocks.length, 3);

  const results = measureTableLayoutBatch(
    blocks.map((block) => ({ block, reuseWrap: true })),
    host as unknown as HTMLElement
  );

  assert.equal(appendCalls, 1, 'must attach only ONE batch container to host');
  assert.equal(host.children.length, 0, 'batch container must be removed after measurement');
  assert.equal(results.length, 3);
  assert.deepEqual(results[0]?.natural, [82, 122]);
  assert.deepEqual(results[1]?.natural, [82, 122, 162]);
  assert.equal(results[0]?.available, 718);
  assert.ok(results[0]?.reusedWrapEl, '<=60 row table keeps reusable .spec-table-wrap');
  assert.equal(results[0]?.reusedWrapEl?.style.width, '', 'reusedWrapEl clears temporary probe width');
});

test('measureTableLayoutBatch returns nulls when host is disconnected or has zero width', () => {
  const doc = new MockDoc();
  const host = new MockMeasureEl('div', doc);
  const blocks = parseSpecBlocks('| A | B |\n| --- | --- |\n| 1 | 2 |');

  host.isConnected = false;
  host.clientWidth = 700;
  assert.deepEqual(measureTableLayoutBatch([{ block: blocks[0] }], host as unknown as HTMLElement), [null]);

  host.isConnected = true;
  host.clientWidth = 0;
  assert.deepEqual(measureTableLayoutBatch([{ block: blocks[0] }], host as unknown as HTMLElement), [null]);
});

test('measureTableLayoutBatch does not reuse wrap when table exceeds 60 rows', () => {
  const doc = new MockDoc();
  const host = new MockMeasureEl('div', doc);
  host.clientWidth = 740;
  const rows = Array.from({ length: 65 }, (_, i) => `| R${i} | Val${i} |`).join('\n');
  const blocks = parseSpecBlocks(`| ID | Name |\n| --- | --- |\n${rows}`);

  assert.equal(sampleTableRowsForMeasurement(['ID', 'Name'], blocks[0].table!.rows).length < 65, true);
  const [res] = measureTableLayoutBatch([{ block: blocks[0], reuseWrap: true }], host as unknown as HTMLElement);
  assert.ok(res);
  assert.equal(res.reusedWrapEl, undefined);
});

test('applyTableColumnWidthsToDom inserts colgroup and sets fixed table width', () => {
  const doc = new MockDoc();
  const wrap = new MockMeasureEl('div', doc);
  wrap.innerHTML =
    '<div class="spec-table-wrap"><table><thead><tr><th>A</th><th>B</th></tr></thead></table></div>';
  const tableEl = wrap.querySelector('table')!;

  applyTableColumnWidthsToDom(tableEl as unknown as HTMLTableElement, [110, 240]);

  const colgroup = tableEl.querySelector('colgroup');
  assert.ok(colgroup);
  const cols = colgroup.querySelectorAll('col');
  const ths = tableEl.querySelectorAll('thead th');
  assert.equal(cols.length, 2);
  assert.equal(cols[0].style.width, '110px');
  assert.equal(cols[1].style.minWidth, '240px');
  assert.equal(ths[0].style.width, '110px');
  assert.equal(ths[1].style.width, '240px');
  assert.equal(tableEl.style.tableLayout, 'fixed');
  assert.equal(tableEl.style.width, '350px');
});

test('premeasureDocumentTables skips tables classified as not needing measurement', () => {
  const doc = new MockDoc();
  const host = new MockMeasureEl('div', doc);
  host.clientWidth = 740;
  const blocks = parseSpecBlocks(
    '# Heading\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |\n| --- | --- |\n| 3 | 4 |'
  );
  const map = premeasureDocumentTables(blocks, host as unknown as HTMLElement, (_b, idx) => ({
    needed: idx === 2,
    reuseWrap: true,
  }));
  assert.equal(map.has(1), false);
  assert.equal(map.has(2), true);
  assert.ok(map.get(2)?.reusedWrapEl);
});
