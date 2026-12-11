import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecBlocks, type SpecBlock } from '../src/markdown/parser.ts';
import {
  buildFormattedBlockEdits,
  detectCrossBlockFormats,
  extractBoundaryEdit,
  findHiddenBlocksInRange,
  getEditableContentRoot,
  getSelectedBlockSlices,
  UI_CHROME_SELECTOR,
} from '../src/ui/crossBlockSelection.ts';
import {
  extractRangeMarkdownInBlock,
  extractSelectionMarkdown,
} from '../src/markdown/selectionToMarkdown.ts';
import { replaceCrossBlockSelection } from '../src/markdown/crossBlockEdit.ts';

// ---------------------------------------------------------------------------
// Minimal W3C-faithful DOM + Range mock for Node unit tests
// ---------------------------------------------------------------------------

class MockNode {
  nodeType: number;
  parentNode: MockNode | null = null;
  childNodes: MockNode[] = [];
  ownerDocument: MockDocument;

  constructor(nodeType: number, ownerDocument: MockDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
  }

  get parentElement(): MockElement | null {
    return this.parentNode && this.parentNode.nodeType === 1
      ? (this.parentNode as MockElement)
      : null;
  }

  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): MockNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): MockNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx < this.parentNode.childNodes.length - 1
      ? this.parentNode.childNodes[idx + 1]
      : null;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  appendChild(child: MockNode): MockNode {
    if (child.nodeType === 11) {
      for (const c of [...child.childNodes]) this.appendChild(c);
      return child;
    }
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: MockNode, ref: MockNode | null): MockNode {
    if (!ref) return this.appendChild(child);
    if (child.nodeType === 11) {
      for (const c of [...child.childNodes]) this.insertBefore(c, ref);
      return child;
    }
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    const refIdx = this.childNodes.indexOf(ref);
    child.parentNode = this;
    if (refIdx === -1) this.childNodes.push(child);
    else this.childNodes.splice(refIdx, 0, child);
    return child;
  }

  removeChild(child: MockNode): MockNode {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  cloneNode(_deep = false): MockNode {
    throw new Error('Not implemented on base MockNode');
  }
}

class MockText extends MockNode {
  data: string;

  constructor(data: string, doc: MockDocument) {
    super(3, doc);
    this.data = data;
  }

  override get textContent(): string {
    return this.data;
  }

  splitText(offset: number): MockText {
    const tail = new MockText(this.data.slice(offset), this.ownerDocument);
    this.data = this.data.slice(0, offset);
    if (this.parentNode) {
      this.parentNode.insertBefore(tail, this.nextSibling);
    }
    return tail;
  }

  override cloneNode(): MockText {
    return new MockText(this.data, this.ownerDocument);
  }
}

function matchesSimpleSelector(el: MockElement, sel: string): boolean {
  let remaining = sel.trim();
  if (!remaining) return false;

  const notMatches: string[] = [];
  remaining = remaining.replace(/:not\(([^)]+)\)/g, (_m, inner: string) => {
    notMatches.push(inner.trim());
    return '';
  });

  const attrs: Array<{ name: string; value?: string }> = [];
  remaining = remaining.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g, (_m, name: string, value?: string) => {
    attrs.push({ name: name.trim(), value });
    return '';
  });

  const classes: string[] = [];
  remaining = remaining.replace(/\.([A-Za-z0-9_-]+)/g, (_m, cls: string) => {
    classes.push(cls);
    return '';
  });

  const tag = remaining.trim().toLowerCase();
  if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag) return false;
  for (const cls of classes) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const a of attrs) {
    const actual = el.getAttribute(a.name);
    if (actual === null) return false;
    if (a.value !== undefined && actual !== a.value) return false;
  }
  for (const neg of notMatches) {
    if (matchesSimpleSelector(el, neg)) return false;
  }
  return true;
}

function matchesSingleSelector(el: MockElement, selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed) return false;
  const tokens: Array<{ type: 'sel' | 'child' | 'desc'; value: string }> = [];
  let i = 0;
  while (i < trimmed.length) {
    while (i < trimmed.length && /\s/.test(trimmed[i])) i++;
    if (i >= trimmed.length) break;
    if (trimmed[i] === '>') {
      tokens.push({ type: 'child', value: '>' });
      i++;
      continue;
    }
    const start = i;
    let depth = 0;
    while (i < trimmed.length) {
      const ch = trimmed[i];
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (depth === 0 && (/\s/.test(ch) || ch === '>')) break;
      i++;
    }
    if (tokens.length > 0 && tokens[tokens.length - 1].type === 'sel') {
      tokens.push({ type: 'desc', value: ' ' });
    }
    tokens.push({ type: 'sel', value: trimmed.slice(start, i) });
  }

  if (tokens.length === 0) return false;
  let idx = tokens.length - 1;
  if (tokens[idx].type !== 'sel' || !matchesSimpleSelector(el, tokens[idx].value)) return false;
  idx--;

  let cur: MockElement | null = el;
  while (idx >= 0) {
    const comb = tokens[idx];
    const target = tokens[idx - 1];
    if (!target || target.type !== 'sel') return false;
    if (comb.type === 'child') {
      cur = cur?.parentElement ?? null;
      if (!cur || !matchesSimpleSelector(cur, target.value)) return false;
    } else {
      let anc: MockElement | null = cur?.parentElement ?? null;
      let found: MockElement | null = null;
      while (anc) {
        if (matchesSimpleSelector(anc, target.value)) {
          found = anc;
          break;
        }
        anc = anc.parentElement;
      }
      if (!found) return false;
      cur = found;
    }
    idx -= 2;
  }
  return true;
}

function matchesSelectorList(el: MockElement, selectorList: string): boolean {
  return selectorList.split(',').some((s) => matchesSingleSelector(el, s));
}

function queryAllInSubtree(root: MockNode, selector: string): MockElement[] {
  const out: MockElement[] = [];
  const walk = (node: MockNode) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 1) {
        const el = child as MockElement;
        if (matchesSelectorList(el, selector)) out.push(el);
        walk(el);
      }
    }
  };
  walk(root);
  return out;
}

class MockClassList {
  private el: MockElement;
  constructor(el: MockElement) {
    this.el = el;
  }
  private list(): string[] {
    return (this.el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
  }
  contains(cls: string): boolean {
    return this.list().includes(cls);
  }
}

class MockElement extends MockNode {
  tagName: string;
  attributes = new Map<string, string>();
  checked = false;
  classList: MockClassList;

  constructor(tagName: string, doc: MockDocument) {
    super(1, doc);
    this.tagName = tagName.toUpperCase();
    this.classList = new MockClassList(this);
  }

  get children(): MockElement[] {
    return this.childNodes.filter((c): c is MockElement => c.nodeType === 1);
  }

  get dataset(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.attributes.entries()) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
        out[camel] = v;
      }
    }
    return out;
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
    if (name === 'checked') this.checked = true;
  }

  matches(selector: string): boolean {
    return matchesSelectorList(this, selector);
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector(selector: string): MockElement | null {
    return queryAllInSubtree(this, selector)[0] ?? null;
  }

  querySelectorAll(selector: string): MockElement[] {
    return queryAllInSubtree(this, selector);
  }

  override cloneNode(deep = false): MockElement {
    const copy = new MockElement(this.tagName, this.ownerDocument);
    for (const [k, v] of this.attributes.entries()) copy.attributes.set(k, v);
    copy.checked = this.checked;
    if (deep) {
      for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    }
    return copy;
  }
}

class MockDocumentFragment extends MockNode {
  constructor(doc: MockDocument) {
    super(11, doc);
  }
  querySelector(selector: string): MockElement | null {
    return queryAllInSubtree(this, selector)[0] ?? null;
  }
  querySelectorAll(selector: string): MockElement[] {
    return queryAllInSubtree(this, selector);
  }
  override cloneNode(deep = false): MockDocumentFragment {
    const copy = new MockDocumentFragment(this.ownerDocument);
    if (deep) {
      for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    }
    return copy;
  }
}

function getAncestors(node: MockNode): MockNode[] {
  const chain: MockNode[] = [];
  let cur: MockNode | null = node;
  while (cur) {
    chain.push(cur);
    cur = cur.parentNode;
  }
  return chain.reverse();
}

function comparePoints(aNode: MockNode, aOff: number, bNode: MockNode, bOff: number): number {
  if (aNode === bNode) return aOff < bOff ? -1 : aOff > bOff ? 1 : 0;
  const aChain = getAncestors(aNode);
  const bChain = getAncestors(bNode);
  let i = 0;
  while (i < aChain.length && i < bChain.length && aChain[i] === bChain[i]) i++;
  if (i === aChain.length) {
    const bChildIdx = aNode.childNodes.indexOf(bChain[i]);
    return aOff <= bChildIdx ? -1 : 1;
  }
  if (i === bChain.length) {
    const aChildIdx = bNode.childNodes.indexOf(aChain[i]);
    return aChildIdx < bOff ? -1 : 1;
  }
  const common = aChain[i - 1];
  return common.childNodes.indexOf(aChain[i]) < common.childNodes.indexOf(bChain[i]) ? -1 : 1;
}

class MockRange {
  startContainer: MockNode;
  startOffset = 0;
  endContainer: MockNode;
  endOffset = 0;
  private doc: MockDocument;

  constructor(doc: MockDocument) {
    this.doc = doc;
    this.startContainer = doc.body;
    this.endContainer = doc.body;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): MockNode {
    const a = getAncestors(this.startContainer);
    const b = getAncestors(this.endContainer);
    let common = a[0];
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] === b[i]) common = a[i];
      else break;
    }
    return common;
  }

  setStart(node: MockNode, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: MockNode, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartBefore(node: MockNode): void {
    if (!node.parentNode) throw new Error('Node has no parent');
    this.startContainer = node.parentNode;
    this.startOffset = node.parentNode.childNodes.indexOf(node);
  }

  setEndAfter(node: MockNode): void {
    if (!node.parentNode) throw new Error('Node has no parent');
    this.endContainer = node.parentNode;
    this.endOffset = node.parentNode.childNodes.indexOf(node) + 1;
  }

  selectNode(node: MockNode): void {
    if (!node.parentNode) throw new Error('Node has no parent');
    const idx = node.parentNode.childNodes.indexOf(node);
    this.startContainer = node.parentNode;
    this.startOffset = idx;
    this.endContainer = node.parentNode;
    this.endOffset = idx + 1;
  }

  selectNodeContents(node: MockNode): void {
    this.startContainer = node;
    this.startOffset = 0;
    this.endContainer = node;
    this.endOffset = node.nodeType === 3 ? (node as MockText).data.length : node.childNodes.length;
  }

  intersectsNode(node: MockNode): boolean {
    const nr = this.doc.createRange();
    nr.selectNode(node);
    return this.compareBoundaryPoints(3, nr) < 0 && this.compareBoundaryPoints(1, nr) > 0;
  }

  compareBoundaryPoints(how: number, sourceRange: MockRange): number {
    if (how === 0) return comparePoints(this.startContainer, this.startOffset, sourceRange.startContainer, sourceRange.startOffset);
    if (how === 1) return comparePoints(this.endContainer, this.endOffset, sourceRange.startContainer, sourceRange.startOffset);
    if (how === 2) return comparePoints(this.endContainer, this.endOffset, sourceRange.endContainer, sourceRange.endOffset);
    if (how === 3) return comparePoints(this.startContainer, this.startOffset, sourceRange.endContainer, sourceRange.endOffset);
    throw new Error(`Unsupported how: ${how}`);
  }

  cloneContents(): MockDocumentFragment {
    const frag = this.doc.createDocumentFragment();
    if (this.collapsed) return frag;

    if (this.startContainer === this.endContainer) {
      if (this.startContainer.nodeType === 3) {
        const text = (this.startContainer as MockText).data.slice(this.startOffset, this.endOffset);
        if (text) frag.appendChild(this.doc.createTextNode(text));
        return frag;
      }
      for (let i = this.startOffset; i < this.endOffset; i++) {
        frag.appendChild(this.startContainer.childNodes[i].cloneNode(true));
      }
      return frag;
    }

    const common = this.commonAncestorContainer;
    const startChain = getAncestors(this.startContainer);
    const endChain = getAncestors(this.endContainer);
    const commonIdx = startChain.indexOf(common);
    const startTop = startChain[commonIdx + 1] ?? null;
    const endTop = endChain[commonIdx + 1] ?? null;

    const cloneRightFrom = (node: MockNode, chainIdx: number): MockNode => {
      if (node === this.startContainer) {
        if (node.nodeType === 3) return this.doc.createTextNode((node as MockText).data.slice(this.startOffset));
        const clone = node.cloneNode(false);
        for (let i = this.startOffset; i < node.childNodes.length; i++) clone.appendChild(node.childNodes[i].cloneNode(true));
        return clone;
      }
      const next = startChain[chainIdx + 1];
      const nextIdx = node.childNodes.indexOf(next);
      const clone = node.cloneNode(false);
      clone.appendChild(cloneRightFrom(next, chainIdx + 1));
      for (let i = nextIdx + 1; i < node.childNodes.length; i++) clone.appendChild(node.childNodes[i].cloneNode(true));
      return clone;
    };

    const cloneLeftTo = (node: MockNode, chainIdx: number): MockNode => {
      if (node === this.endContainer) {
        if (node.nodeType === 3) return this.doc.createTextNode((node as MockText).data.slice(0, this.endOffset));
        const clone = node.cloneNode(false);
        for (let i = 0; i < this.endOffset; i++) clone.appendChild(node.childNodes[i].cloneNode(true));
        return clone;
      }
      const next = endChain[chainIdx + 1];
      const nextIdx = node.childNodes.indexOf(next);
      const clone = node.cloneNode(false);
      for (let i = 0; i < nextIdx; i++) clone.appendChild(node.childNodes[i].cloneNode(true));
      clone.appendChild(cloneLeftTo(next, chainIdx + 1));
      return clone;
    };

    const firstMiddleIdx = startTop ? common.childNodes.indexOf(startTop) + 1 : this.startOffset;
    const lastMiddleExclusive = endTop ? common.childNodes.indexOf(endTop) : this.endOffset;
    if (startTop) frag.appendChild(cloneRightFrom(startTop, commonIdx + 1));
    for (let i = firstMiddleIdx; i < lastMiddleExclusive; i++) frag.appendChild(common.childNodes[i].cloneNode(true));
    if (endTop) frag.appendChild(cloneLeftTo(endTop, commonIdx + 1));
    return frag;
  }
}

class MockDocument {
  body: MockElement;
  constructor() {
    this.body = new MockElement('body', this);
  }
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }
  createTextNode(text: string): MockText {
    return new MockText(text, this);
  }
  createDocumentFragment(): MockDocumentFragment {
    return new MockDocumentFragment(this);
  }
  createRange(): MockRange {
    return new MockRange(this);
  }
}

function h(
  doc: MockDocument,
  tag: string,
  attrs: Record<string, string | boolean> | null,
  ...children: Array<MockNode | string>
): MockElement {
  const el = doc.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'checked') {
        el.checked = Boolean(v);
        if (v) el.setAttribute('checked', '');
      } else if (v !== false) {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  for (const child of children) {
    el.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child);
  }
  return el;
}

function makeRange(
  doc: MockDocument,
  startNode: MockNode,
  startOff: number,
  endNode: MockNode,
  endOff: number
): Range {
  const r = doc.createRange();
  r.setStart(startNode, startOff);
  r.setEnd(endNode, endOff);
  return r as unknown as Range;
}

function makeBlock(partial: Partial<SpecBlock> & Pick<SpecBlock, 'type' | 'raw'>): SpecBlock {
  return {
    id: partial.id ?? 'block-1-1',
    type: partial.type,
    startLine: partial.startLine ?? 1,
    endLine: partial.endLine ?? 1,
    raw: partial.raw,
    depth: partial.depth,
    lang: partial.lang,
  };
}

function buildMockTable(
  doc: MockDocument,
  headers: string[],
  rows: string[][]
): { tableEl: MockElement; cellTexts: MockText[][] } {
  const cellTexts: MockText[][] = [];
  const headerTexts = headers.map((text) => doc.createTextNode(text));
  cellTexts.push(headerTexts);

  const thead = h(
    doc,
    'thead',
    null,
    h(doc, 'tr', null, ...headerTexts.map((t) => h(doc, 'th', null, t)))
  );
  const tbodyTrs = rows.map((row) => {
    const rowTexts = row.map((cell) => doc.createTextNode(cell));
    cellTexts.push(rowTexts);
    return h(doc, 'tr', null, ...rowTexts.map((t) => h(doc, 'td', null, t)));
  });
  const tbody = h(doc, 'tbody', null, ...tbodyTrs);
  const tableEl = h(doc, 'table', null, thead, tbody);
  return { tableEl, cellTexts };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('extractTableMarkdown preserves column alignment when starting mid-row or selecting a column slice', () => {
  const doc = new MockDocument();
  const { tableEl, cellTexts } = buildMockTable(
    doc,
    ['C0', 'C1', 'C2', 'C3', 'C4'],
    [
      ['r1c0', 'r1c1', 'r1c2', 'r1c3', 'r1c4'],
      ['r2c0', 'r2c1', 'r2c2', 'r2c3', 'r2c4'],
      ['r3c0', 'r3c1', 'r3c2', 'r3c3', 'r3c4'],
    ]
  );
  const blockEl = h(doc, 'div', { class: 'sb-block' }, h(doc, 'div', { class: 'spec-table-wrap' }, tableEl));
  doc.body.appendChild(blockEl);
  const block = makeBlock({
    type: 'table',
    raw: '| C0 | C1 | C2 | C3 | C4 |\n| --- | --- | --- | --- | --- |\n| r1c0 | r1c1 | r1c2 | r1c3 | r1c4 |\n| r2c0 | r2c1 | r2c2 | r2c3 | r2c4 |\n| r3c0 | r3c1 | r3c2 | r3c3 | r3c4 |',
  });

  // Starts at row 2, column 2 (r2c2) and continues to row 3, column 4 (r3c4):
  // row 2 must pad columns 0..1 with empty cells so r2c2..r2c4 align under r3c2..r3c4.
  const midRowRange = makeRange(doc, cellTexts[2][2], 0, cellTexts[3][4], 4);
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, midRowRange),
    [
      '|  |  | r2c2 | r2c3 | r2c4 |',
      '| --- | --- | --- | --- | --- |',
      '| r3c0 | r3c1 | r3c2 | r3c3 | r3c4 |',
    ].join('\n')
  );

  // Selection spanning only columns 2..3 on a single row trims columns 0..1 cleanly
  const cols23Range = makeRange(doc, cellTexts[1][2], 0, cellTexts[1][3], 4);
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, cols23Range),
    ['| r1c2 | r1c3 |', '| --- | --- |'].join('\n')
  );

  // Selection starting at row 1, col 0 and ending mid-row at row 2, col 1 pads trailing cols 2..4
  const endMidRange = makeRange(doc, cellTexts[1][0], 0, cellTexts[2][1], 4);
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, endMidRange),
    [
      '| r1c0 | r1c1 | r1c2 | r1c3 | r1c4 |',
      '| --- | --- | --- | --- | --- |',
      '| r2c0 | r2c1 |  |  |  |',
    ].join('\n')
  );
});

test('partial table boundary survival preserves unselected rows verbatim in cross-block edits', () => {
  const md = [
    '# Intro',
    '',
    '<!-- table-config: freeze=2 -->',
    '| ID | Name | Role |',
    '| :--- | :---: | ---: |',
    '| 1 | Alice | Admin |',
    '| 2 | Bob | Editor |',
    '| 3 | Carol | Viewer |',
    '| 4 | Dave | Guest |',
    '| 5 | Eve | Owner |',
    '',
    '## Next Section',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const introIdx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '# Intro');
  const tableIdx = blocks.findIndex((b) => b.type === 'table');
  const nextIdx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '## Next Section');
  const tableBlock = blocks[tableIdx];
  const nextBlock = blocks[nextIdx];

  const doc = new MockDocument();
  const introText = doc.createTextNode('Intro');
  const introEl = h(doc, 'div', { class: 'sb-block', 'data-block-id': blocks[introIdx].id }, h(doc, 'h1', null, introText));

  const { tableEl, cellTexts } = buildMockTable(
    doc,
    ['ID', 'Name', 'Role'],
    [
      ['1', 'Alice', 'Admin'],
      ['2', 'Bob', 'Editor'],
      ['3', 'Carol', 'Viewer'],
      ['4', 'Dave', 'Guest'],
      ['5', 'Eve', 'Owner'],
    ]
  );
  const tableBlockEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': tableBlock.id },
    h(doc, 'div', { class: 'spec-table-wrap' }, tableEl)
  );

  const nextText = doc.createTextNode('Next Section');
  const nextEl = h(doc, 'div', { class: 'sb-block', 'data-block-id': nextBlock.id }, h(doc, 'h2', null, nextText));
  doc.body.appendChild(introEl);
  doc.body.appendChild(tableBlockEl);
  doc.body.appendChild(nextEl);

  // 1) Start at body row 2 ("2 | Bob | Editor") into "## Next Section": keeps header, alignment sep, and row 1 + table-config
  const startMidTableRange = makeRange(doc, cellTexts[2][1], 0, nextText, 12);
  const startEdit = extractBoundaryEdit(
    tableBlockEl as unknown as HTMLElement,
    tableBlock,
    tableIdx,
    startMidTableRange,
    'start'
  );
  assert.equal(startEdit.hasSurvivingContent, true);
  assert.equal(
    startEdit.survivingMarkdown,
    ['| ID | Name | Role |', '| :--- | :---: | ---: |', '| 1 | Alice | Admin |'].join('\n')
  );

  const endDeleteAllNext = extractBoundaryEdit(
    nextEl as unknown as HTMLElement,
    nextBlock,
    nextIdx,
    startMidTableRange,
    'end'
  );
  const deletedResult = replaceCrossBlockSelection(md, blocks, startEdit, endDeleteAllNext);
  assert.equal(
    deletedResult.text,
    [
      '# Intro',
      '',
      '<!-- table-config: freeze=2 -->',
      '| ID | Name | Role |',
      '| :--- | :---: | ---: |',
      '| 1 | Alice | Admin |',
    ].join('\n')
  );

  // Typing over a selection starting mid-table separates new text with a blank line instead of gluing onto `|`
  const typedResult = replaceCrossBlockSelection(md, blocks, startEdit, endDeleteAllNext, 'Summary note');
  assert.equal(
    typedResult.text,
    [
      '# Intro',
      '',
      '<!-- table-config: freeze=2 -->',
      '| ID | Name | Role |',
      '| :--- | :---: | ---: |',
      '| 1 | Alice | Admin |',
      '',
      'Summary note',
    ].join('\n')
  );

  // 2) Start in "# Intro" and end inside body row 2 ("2 | Bob | Editor"): keeps rows 3..5 verbatim
  const endMidTableRange = makeRange(doc, introText, 0, cellTexts[2][1], 3);
  const startEmpty = extractBoundaryEdit(
    introEl as unknown as HTMLElement,
    blocks[introIdx],
    introIdx,
    endMidTableRange,
    'start'
  );
  const endSurvivingRows = extractBoundaryEdit(
    tableBlockEl as unknown as HTMLElement,
    tableBlock,
    tableIdx,
    endMidTableRange,
    'end'
  );
  assert.equal(endSurvivingRows.hasSurvivingContent, true);
  assert.equal(
    endSurvivingRows.survivingMarkdown,
    [
      '| 3 | Carol | Viewer |',
      '| :--- | :---: | ---: |',
      '| 4 | Dave | Guest |',
      '| 5 | Eve | Owner |',
    ].join('\n')
  );

  const topDeletedResult = replaceCrossBlockSelection(md, blocks, startEmpty, endSurvivingRows);
  assert.equal(
    topDeletedResult.text,
    [
      '| 3 | Carol | Viewer |',
      '| :--- | :---: | ---: |',
      '| 4 | Dave | Guest |',
      '| 5 | Eve | Owner |',
      '',
      '## Next Section',
    ].join('\n')
  );

  // 3) Selecting the entire table falls back to hasSurvivingContent: false and removes table-config too
  const fullTableRange = makeRange(doc, cellTexts[0][0], 0, nextText, 12);
  const fullStartEdit = extractBoundaryEdit(
    tableBlockEl as unknown as HTMLElement,
    tableBlock,
    tableIdx,
    fullTableRange,
    'start'
  );
  assert.equal(fullStartEdit.hasSurvivingContent, false);
  const fullDeleted = replaceCrossBlockSelection(md, blocks, fullStartEdit, endDeleteAllNext);
  assert.equal(fullDeleted.text, '# Intro');
});

test('UI_CHROME_SELECTOR excludes .sb-gherkin-actions and .sb-diagram-lazy-header and handles Gherkin table mode', () => {
  assert.match(UI_CHROME_SELECTOR, /\.sb-gherkin-actions/);
  assert.match(UI_CHROME_SELECTOR, /\.sb-diagram-lazy-header/);

  const doc = new MockDocument();
  const { tableEl, cellTexts } = buildMockTable(
    doc,
    ['AC', 'Given', 'When', 'Then'],
    [['Login', 'user exists', 'clicks sign in', 'token issued']]
  );
  const gherkinBlockEl = h(
    doc,
    'div',
    { class: 'sb-block sb-gherkin-table-wrap', 'data-block-id': 'block-1-5' },
    h(doc, 'div', { class: 'spec-table-wrap' }, tableEl),
    h(
      doc,
      'div',
      { class: 'sb-gherkin-actions' },
      h(doc, 'button', { class: 'sb-btn sb-gherkin-mode-btn' }, 'Gherkin'),
      h(doc, 'button', { class: 'sb-btn sb-gherkin-copy-btn' }, 'Copy')
    )
  );
  const diagLazyHeader = h(
    doc,
    'div',
    { class: 'sb-diagram-lazy-header' },
    h(doc, 'span', { class: 'sb-diagram-lazy-badge' }, 'MERMAID'),
    h(doc, 'span', { class: 'sb-diagram-lazy-title' }, 'System Architecture')
  );
  const diagramBlockEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': 'block-7-10' },
    h(doc, 'div', { class: 'sb-diagram-card sb-diagram-lazy-placeholder' }, diagLazyHeader)
  );
  const container = h(doc, 'div', { class: 'sb-doc' }, gherkinBlockEl, diagramBlockEl);
  doc.body.appendChild(container);

  const gherkinBlock = makeBlock({
    id: 'block-1-5',
    type: 'code',
    lang: 'gherkin',
    startLine: 1,
    endLine: 5,
    raw: '```gherkin\nFeature: Auth\n  Scenario: Login\n    Given user exists\n```',
  });
  const diagramBlock = makeBlock({
    id: 'block-7-10',
    type: 'diagram',
    startLine: 7,
    endLine: 10,
    raw: '```mermaid\ngraph TD\n  A --> B\n```',
  });

  // getEditableContentRoot resolves the Gherkin table when pre.spec-code code is absent
  assert.equal(
    getEditableContentRoot(gherkinBlockEl as unknown as HTMLElement, 'code'),
    tableEl as unknown as HTMLElement
  );

  // Selecting over the whole Gherkin block (including .sb-gherkin-actions) never leaks "Gherkin" or "Copy"
  const fullGherkinRange = doc.createRange();
  fullGherkinRange.selectNodeContents(gherkinBlockEl);
  assert.equal(
    extractRangeMarkdownInBlock(
      gherkinBlockEl as unknown as HTMLElement,
      gherkinBlock,
      fullGherkinRange as unknown as Range
    ),
    gherkinBlock.raw
  );

  // Partial selection inside a Gherkin table cell extracts clean cell text without action button labels
  const partialCellRange = makeRange(doc, cellTexts[1][1], 0, cellTexts[1][2], 14);
  const partialExtracted = extractRangeMarkdownInBlock(
    gherkinBlockEl as unknown as HTMLElement,
    gherkinBlock,
    partialCellRange
  );
  assert.equal(partialExtracted, '| user exists | clicks sign in |\n| --- | --- |');
  assert.doesNotMatch(partialExtracted, /Gherkin|Copy/);

  // extractBoundaryEdit must never wrap Gherkin table DOM text in ```gherkin ...```
  const boundary = extractBoundaryEdit(
    gherkinBlockEl as unknown as HTMLElement,
    gherkinBlock,
    0,
    partialCellRange,
    'start'
  );
  assert.equal(boundary.hasSurvivingContent, false);

  // Selecting only inside .sb-diagram-lazy-header does not intersect diagram content
  const lazyHeaderOnly = doc.createRange();
  lazyHeaderOnly.selectNodeContents(diagLazyHeader);
  assert.deepEqual(
    getSelectedBlockSlices(
      container as unknown as HTMLElement,
      [gherkinBlock, diagramBlock],
      lazyHeaderOnly as unknown as Range
    ),
    []
  );
});

test('inline formatting skips nested <pre> and <table> elements inside list items', () => {
  const md = '- Plain item\n  ```ts\n  const codeVar = 1;\n  ```\n- Second item';
  const blocks = parseSpecBlocks(md);
  const doc = new MockDocument();

  const plainText = doc.createTextNode('Plain item');
  const nestedCodeText = doc.createTextNode('const codeVar = 1;');
  const { tableEl, cellTexts } = buildMockTable(doc, ['Col'], [['Cell']]);
  const secondText = doc.createTextNode('Second item');

  const listBlockEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[0].id },
    h(
      doc,
      'ul',
      null,
      h(
        doc,
        'li',
        null,
        plainText,
        h(doc, 'pre', { class: 'spec-code', 'data-lang': 'ts' }, h(doc, 'code', null, nestedCodeText)),
        h(doc, 'div', { class: 'spec-table-wrap' }, tableEl)
      ),
      h(doc, 'li', null, secondText)
    )
  );
  doc.body.appendChild(listBlockEl);

  const slices = [{ blockEl: listBlockEl as unknown as HTMLElement, block: blocks[0], blockIdx: 0 }];

  // Selection strictly inside nested <pre><code> -> no formatting edits
  const codeOnlyRange = makeRange(doc, nestedCodeText, 0, nestedCodeText, nestedCodeText.data.length);
  assert.deepEqual(detectCrossBlockFormats(slices, codeOnlyRange), {});
  assert.deepEqual(buildFormattedBlockEdits(slices, codeOnlyRange, 'bold'), []);

  // Selection strictly inside nested <table> -> no formatting edits
  const tableOnlyRange = makeRange(doc, cellTexts[1][0], 0, cellTexts[1][0], 4);
  assert.deepEqual(detectCrossBlockFormats(slices, tableOnlyRange), {});
  assert.deepEqual(buildFormattedBlockEdits(slices, tableOnlyRange, 'italic'), []);

  // Simple list without nested block-level code/table formats normal text cleanly
  const simpleMd = '- Alpha item\n- Beta item';
  const simpleBlocks = parseSpecBlocks(simpleMd);
  const aText = doc.createTextNode('Alpha item');
  const bText = doc.createTextNode('Beta item');
  const simpleEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': simpleBlocks[0].id },
    h(doc, 'ul', null, h(doc, 'li', null, aText), h(doc, 'li', null, bText))
  );
  doc.body.appendChild(simpleEl);
  const simpleEdits = buildFormattedBlockEdits(
    [{ blockEl: simpleEl as unknown as HTMLElement, block: simpleBlocks[0], blockIdx: 0 }],
    makeRange(doc, aText, 0, bText, 4),
    'bold'
  );
  assert.equal(simpleEdits.length, 1);
  assert.equal(simpleEdits[0].replacement, '- **Alpha item**\n- **Beta** item');
});

test('findHiddenBlocksInRange and extractSelectionMarkdown handle collapsed sections consistently', () => {
  const md = [
    '# 1. Overview',
    '',
    'Hidden para one.',
    '',
    '- Hidden item',
    '',
    '# 2. Details',
    '',
    'Visible tail.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const doc = new MockDocument();

  const h1Text = doc.createTextNode('1. Overview');
  const hiddenPText = doc.createTextNode('Hidden para one.');
  const hiddenLiText = doc.createTextNode('Hidden item');
  const h2Text = doc.createTextNode('2. Details');
  const tailText = doc.createTextNode('Visible tail.');

  const h1El = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[0].id },
    h(doc, 'h1', null, h1Text)
  );
  const hiddenPEl = h(
    doc,
    'div',
    { class: 'sb-block sb-section-hidden', 'data-block-id': blocks[1].id },
    h(doc, 'p', null, hiddenPText)
  );
  const hiddenListEl = h(
    doc,
    'div',
    { class: 'sb-block sb-section-hidden', 'data-block-id': blocks[2].id },
    h(doc, 'ul', null, h(doc, 'li', null, hiddenLiText))
  );
  const h2El = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[3].id },
    h(doc, 'h1', null, h2Text)
  );
  const tailEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[4].id },
    h(doc, 'p', null, tailText)
  );

  const container = h(doc, 'div', { class: 'sb-doc' }, h1El, hiddenPEl, hiddenListEl, h2El, tailEl);
  doc.body.appendChild(container);

  // findHiddenBlocksInRange detects both .sb-section-hidden blocks in forward or reverse ID order
  const hidden = findHiddenBlocksInRange(
    container as unknown as HTMLElement,
    blocks[0].id,
    blocks[3].id
  );
  assert.deepEqual(
    hidden.map((el) => (el as unknown as MockElement).dataset.blockId),
    [blocks[1].id, blocks[2].id]
  );
  assert.equal(
    findHiddenBlocksInRange(container as unknown as HTMLElement, blocks[3].id, blocks[0].id).length,
    2
  );
  assert.deepEqual(
    findHiddenBlocksInRange(container as unknown as HTMLElement, blocks[3].id, blocks[4].id),
    []
  );

  const range = makeRange(doc, h1Text, 0, h2Text, h2Text.data.length);

  // Default getSelectedBlockSlices skips .sb-section-hidden
  const visibleSlices = getSelectedBlockSlices(container as unknown as HTMLElement, blocks, range);
  assert.deepEqual(
    visibleSlices.map((s) => s.blockIdx),
    [0, 3]
  );

  // includeHidden: true includes the hidden blocks inside the range
  const allSlices = getSelectedBlockSlices(container as unknown as HTMLElement, blocks, range, {
    includeHidden: true,
  });
  assert.deepEqual(
    allSlices.map((s) => s.blockIdx),
    [0, 1, 2, 3]
  );

  // extractSelectionMarkdown with allBlocks or includeHidden preserves hidden blocks instead of omitting them
  const expectedMd = ['# 1. Overview', '', 'Hidden para one.', '', '- Hidden item', '', '# 2. Details'].join('\n');
  assert.equal(extractSelectionMarkdown(md, visibleSlices, range, { allBlocks: blocks }), expectedMd);
  assert.equal(extractSelectionMarkdown(md, visibleSlices, range, { includeHidden: true }), expectedMd);
  assert.equal(extractSelectionMarkdown(md, allSlices, range), expectedMd);
});
