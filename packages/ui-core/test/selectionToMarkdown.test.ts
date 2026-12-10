import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecBlocks, type SpecBlock } from '../src/markdown/parser.ts';
import type { SelectedBlockSlice } from '../src/ui/crossBlockSelection.ts';
import {
  extractRangeMarkdownInBlock,
  extractSelectionMarkdown,
} from '../src/markdown/selectionToMarkdown.ts';

// ---------------------------------------------------------------------------
// Minimal W3C-faithful DOM + Range implementation for Node unit tests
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

  get previousSibling(): MockNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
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
      for (const c of [...child.childNodes]) {
        this.appendChild(c);
      }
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
      for (const c of [...child.childNodes]) {
        this.insertBefore(c, ref);
      }
      return child;
    }
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    const refIdx = this.childNodes.indexOf(ref);
    child.parentNode = this;
    if (refIdx === -1) {
      this.childNodes.push(child);
    } else {
      this.childNodes.splice(refIdx, 0, child);
    }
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

  override cloneNode(): MockText {
    return new MockText(this.data, this.ownerDocument);
  }
}

function matchesSimpleSelector(el: MockElement, sel: string): boolean {
  let remaining = sel.trim();
  if (!remaining) return false;

  // Handle :not(...)
  const notMatches: string[] = [];
  remaining = remaining.replace(/:not\(([^)]+)\)/g, (_m, inner: string) => {
    notMatches.push(inner.trim());
    return '';
  });

  // Extract attribute selectors [attr] or [attr="val"]
  const attrs: Array<{ name: string; value?: string }> = [];
  remaining = remaining.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g, (_m, name: string, value?: string) => {
    attrs.push({ name: name.trim(), value });
    return '';
  });

  // Extract classes
  const classes: string[] = [];
  remaining = remaining.replace(/\.([A-Za-z0-9_-]+)/g, (_m, cls: string) => {
    classes.push(cls);
    return '';
  });

  const tag = remaining.trim().toLowerCase();
  if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag) {
    return false;
  }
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

  // Split by combinators (`>` or whitespace)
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
    let start = i;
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
  if (tokens[idx].type !== 'sel' || !matchesSimpleSelector(el, tokens[idx].value)) {
    return false;
  }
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
    const raw = this.el.getAttribute('class') ?? '';
    return raw.split(/\s+/).filter(Boolean);
  }
  contains(cls: string): boolean {
    return this.list().includes(cls);
  }
  add(...names: string[]): void {
    const set = new Set(this.list());
    for (const n of names) set.add(n);
    this.el.setAttribute('class', Array.from(set).join(' '));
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

  get type(): string {
    return this.attributes.get('type') ?? '';
  }

  get children(): MockElement[] {
    return this.childNodes.filter((c): c is MockElement => c.nodeType === 1);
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
    for (const [k, v] of this.attributes.entries()) {
      copy.attributes.set(k, v);
    }
    copy.checked = this.checked;
    if (deep) {
      for (const child of this.childNodes) {
        copy.appendChild(child.cloneNode(true));
      }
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
      for (const child of this.childNodes) {
        copy.appendChild(child.cloneNode(true));
      }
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
  if (aNode === bNode) {
    return aOff < bOff ? -1 : aOff > bOff ? 1 : 0;
  }
  const aChain = getAncestors(aNode);
  const bChain = getAncestors(bNode);
  let i = 0;
  while (i < aChain.length && i < bChain.length && aChain[i] === bChain[i]) {
    i++;
  }
  if (i === aChain.length) {
    // aNode is an ancestor of bNode
    const bChildIdx = aNode.childNodes.indexOf(bChain[i]);
    return aOff <= bChildIdx ? -1 : 1;
  }
  if (i === bChain.length) {
    // bNode is an ancestor of aNode
    const aChildIdx = bNode.childNodes.indexOf(aChain[i]);
    return aChildIdx < bOff ? -1 : 1;
  }
  const common = aChain[i - 1];
  const aIdx = common.childNodes.indexOf(aChain[i]);
  const bIdx = common.childNodes.indexOf(bChain[i]);
  return aIdx < bIdx ? -1 : 1;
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

  compareBoundaryPoints(how: number, sourceRange: MockRange): number {
    if (how === 0) {
      return comparePoints(this.startContainer, this.startOffset, sourceRange.startContainer, sourceRange.startOffset);
    }
    if (how === 1) {
      return comparePoints(this.endContainer, this.endOffset, sourceRange.startContainer, sourceRange.startOffset);
    }
    if (how === 2) {
      return comparePoints(this.endContainer, this.endOffset, sourceRange.endContainer, sourceRange.endOffset);
    }
    if (how === 3) {
      return comparePoints(this.startContainer, this.startOffset, sourceRange.endContainer, sourceRange.endOffset);
    }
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
        if (node.nodeType === 3) {
          return this.doc.createTextNode((node as MockText).data.slice(this.startOffset));
        }
        const clone = node.cloneNode(false);
        for (let i = this.startOffset; i < node.childNodes.length; i++) {
          clone.appendChild(node.childNodes[i].cloneNode(true));
        }
        return clone;
      }
      const next = startChain[chainIdx + 1];
      const nextIdx = node.childNodes.indexOf(next);
      const clone = node.cloneNode(false);
      clone.appendChild(cloneRightFrom(next, chainIdx + 1));
      for (let i = nextIdx + 1; i < node.childNodes.length; i++) {
        clone.appendChild(node.childNodes[i].cloneNode(true));
      }
      return clone;
    };

    const cloneLeftTo = (node: MockNode, chainIdx: number): MockNode => {
      if (node === this.endContainer) {
        if (node.nodeType === 3) {
          return this.doc.createTextNode((node as MockText).data.slice(0, this.endOffset));
        }
        const clone = node.cloneNode(false);
        for (let i = 0; i < this.endOffset; i++) {
          clone.appendChild(node.childNodes[i].cloneNode(true));
        }
        return clone;
      }
      const next = endChain[chainIdx + 1];
      const nextIdx = node.childNodes.indexOf(next);
      const clone = node.cloneNode(false);
      for (let i = 0; i < nextIdx; i++) {
        clone.appendChild(node.childNodes[i].cloneNode(true));
      }
      clone.appendChild(cloneLeftTo(next, chainIdx + 1));
      return clone;
    };

    const firstMiddleIdx = startTop ? common.childNodes.indexOf(startTop) + 1 : this.startOffset;
    const lastMiddleExclusive = endTop ? common.childNodes.indexOf(endTop) : this.endOffset;

    if (startTop) {
      frag.appendChild(cloneRightFrom(startTop, commonIdx + 1));
    }
    for (let i = firstMiddleIdx; i < lastMiddleExclusive; i++) {
      frag.appendChild(common.childNodes[i].cloneNode(true));
    }
    if (endTop) {
      frag.appendChild(cloneLeftTo(endTop, commonIdx + 1));
    }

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

// Helper to build DOM trees concisely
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('partial selection inside <strong>, <em>, <code>, <del>, <a href="..."> preserves inline Markdown syntax', () => {
  const doc = new MockDocument();
  const strongText = doc.createTextNode('bold words');
  const emText = doc.createTextNode('italic words');
  const codeText = doc.createTextNode('myFunc()');
  const delText = doc.createTextNode('removed text');
  const linkText = doc.createTextNode('click here');
  const nestedText = doc.createTextNode('both styles');

  const p = h(
    doc,
    'p',
    null,
    'Start ',
    h(doc, 'strong', null, strongText),
    ' ',
    h(doc, 'em', null, emText),
    ' ',
    h(doc, 'code', null, codeText),
    ' ',
    h(doc, 'del', null, delText),
    ' ',
    h(doc, 'a', { href: 'https://example.com' }, linkText),
    ' ',
    h(doc, 'strong', null, h(doc, 'em', null, nestedText)),
    ' end.'
  );
  const blockEl = h(doc, 'div', { class: 'sb-block' }, p);
  doc.body.appendChild(blockEl);
  const block = makeBlock({ type: 'paragraph', raw: 'irrelevant' });

  // Substring inside <strong>
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, strongText, 0, strongText, 4)),
    '**bold**'
  );

  // Substring inside <em>
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, emText, 7, emText, 12)),
    '*words*'
  );

  // Substring inside <code>
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, codeText, 0, codeText, 6)),
    '`myFunc`'
  );

  // Substring inside <del>
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, delText, 0, delText, 7)),
    '~~removed~~'
  );

  // Substring inside <a>
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, linkText, 0, linkText, 5)),
    '[click](https://example.com)'
  );

  // Substring inside nested <strong><em>...</em></strong>
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, nestedText, 0, nestedText, 4)),
    '***both***'
  );

  // Cross-inline selection spanning from plain text through part of <strong>
  const leadText = p.childNodes[0] as MockText;
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, leadText, 0, strongText, 4)),
    'Start **bold**'
  );
});

test('heading: full selection includes # prefix, partial selection returns inline Markdown only', () => {
  const doc = new MockDocument();
  const lead = doc.createTextNode('My ');
  const emph = doc.createTextNode('Awesome');
  const tail = doc.createTextNode(' Heading');

  const h2 = h(doc, 'h2', { class: 'spec-h2' }, lead, h(doc, 'strong', null, emph), tail);
  const blockEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(
      doc,
      'div',
      { class: 'sb-heading-row' },
      h(doc, 'button', { class: 'sb-collapse-btn' }, 'v'),
      h2,
      h(doc, 'button', { class: 'sb-heading-copy-btn' }, '#')
    )
  );
  doc.body.appendChild(blockEl);
  const block = makeBlock({ type: 'heading', depth: 2, raw: '## My **Awesome** Heading' });

  // Full selection across the entire heading (even if range includes surrounding chrome buttons)
  const fullRange = doc.createRange();
  fullRange.selectNodeContents(blockEl);
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, fullRange as unknown as Range),
    '## My **Awesome** Heading'
  );

  // Partial selection inside the heading (formatted word only)
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, emph, 0, emph, 7)),
    '**Awesome**'
  );

  // Partial selection across plain + bold inside heading
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, lead, 0, emph, 7)),
    'My **Awesome**'
  );
});

test('blockquote and callout: full selection vs partial single-line vs partial multi-line', () => {
  const doc = new MockDocument();
  const line1 = doc.createTextNode('First quoted line');
  const line2 = doc.createTextNode('Second quoted line');
  const bq = h(doc, 'blockquote', null, line1, h(doc, 'br', null), line2);
  const blockEl = h(doc, 'div', { class: 'sb-block' }, bq);
  doc.body.appendChild(blockEl);
  const block = makeBlock({ type: 'blockquote', raw: '> First quoted line\n> Second quoted line' });

  // Full blockquote selection
  const full = doc.createRange();
  full.selectNodeContents(bq);
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, full as unknown as Range),
    '> First quoted line\n> Second quoted line'
  );

  // Partial single-line selection inside blockquote
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, line1, 6, line1, 12)),
    'quoted'
  );

  // Partial multi-line selection inside blockquote gets > prefix
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, line1, 6, line2, 6)),
    '> quoted line\n> Second'
  );

  // GitHub callout full selection returns block.raw
  const alertBodyText = doc.createTextNode('Important note');
  const alertEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(
      doc,
      'div',
      { class: 'spec-alert spec-alert-note', 'data-alert-kind': 'NOTE', 'data-alert-style': 'gh' },
      h(doc, 'div', { class: 'spec-alert-title' }, 'Note'),
      h(doc, 'div', { class: 'spec-alert-body' }, alertBodyText)
    )
  );
  doc.body.appendChild(alertEl);
  const alertBlock = makeBlock({ type: 'blockquote', raw: '> [!NOTE]\n> Important note' });
  const alertFull = doc.createRange();
  alertFull.selectNodeContents(alertEl);
  assert.equal(
    extractRangeMarkdownInBlock(alertEl as unknown as HTMLElement, alertBlock, alertFull as unknown as Range),
    '> [!NOTE]\n> Important note'
  );
});

test('list: single item partial vs full item vs multi-item nested list and task list', () => {
  const doc = new MockDocument();
  const item1Text = doc.createTextNode('Alpha ');
  const item1Bold = doc.createTextNode('bold');
  const item2Text = doc.createTextNode('Beta');
  const nested1Text = doc.createTextNode('Sub one');
  const nested2Text = doc.createTextNode('Sub two');

  const ul = h(
    doc,
    'ul',
    null,
    h(doc, 'li', null, item1Text, h(doc, 'strong', null, item1Bold)),
    h(
      doc,
      'li',
      null,
      item2Text,
      h(
        doc,
        'ul',
        null,
        h(doc, 'li', null, nested1Text),
        h(doc, 'li', null, nested2Text)
      )
    )
  );
  const blockEl = h(doc, 'div', { class: 'sb-block' }, ul);
  doc.body.appendChild(blockEl);
  const block = makeBlock({ type: 'list', raw: '- Alpha **bold**\n- Beta\n  - Sub one\n  - Sub two' });

  // Partial text inside a single <li> -> inline Markdown only
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, item1Bold, 0, item1Bold, 4)),
    '**bold**'
  );

  // Full single <li> -> preserves list marker
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, item1Text, 0, item1Bold, 4)),
    '- Alpha **bold**'
  );

  // Multi-item nested list selection
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, item1Text, 0, nested2Text, 7)),
    '- Alpha **bold**\n- Beta\n  - Sub one\n  - Sub two'
  );

  // Ordered list partial multi-item selection preserves numbering (2., 3.)
  const ol1 = doc.createTextNode('First');
  const ol2 = doc.createTextNode('Second');
  const ol3 = doc.createTextNode('Third');
  const olBlockEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(doc, 'ol', null, h(doc, 'li', null, ol1), h(doc, 'li', null, ol2), h(doc, 'li', null, ol3))
  );
  doc.body.appendChild(olBlockEl);
  const olBlock = makeBlock({ type: 'list', raw: '1. First\n2. Second\n3. Third' });

  assert.equal(
    extractRangeMarkdownInBlock(olBlockEl as unknown as HTMLElement, olBlock, makeRange(doc, ol2, 0, ol3, 5)),
    '2. Second\n3. Third'
  );

  // Task list selection starting inside the task text span still preserves `- [x] ` and `- [ ] `
  const task1Text = doc.createTextNode('Done task');
  const task2Text = doc.createTextNode('Todo task');
  const taskBlockEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(
      doc,
      'ul',
      null,
      h(
        doc,
        'li',
        { class: 'spec-task' },
        h(
          doc,
          'span',
          { class: 'spec-task-row' },
          h(doc, 'input', { type: 'checkbox', checked: true }),
          ' ',
          h(doc, 'span', null, task1Text)
        )
      ),
      h(
        doc,
        'li',
        { class: 'spec-task' },
        h(
          doc,
          'span',
          { class: 'spec-task-row' },
          h(doc, 'input', { type: 'checkbox', checked: false }),
          ' ',
          h(doc, 'span', null, task2Text)
        )
      )
    )
  );
  doc.body.appendChild(taskBlockEl);
  const taskBlock = makeBlock({ type: 'list', raw: '- [x] Done task\n- [ ] Todo task' });

  assert.equal(
    extractRangeMarkdownInBlock(taskBlockEl as unknown as HTMLElement, taskBlock, makeRange(doc, task1Text, 0, task2Text, 9)),
    '- [x] Done task\n- [ ] Todo task'
  );
});

test('read-mode table: single cell inline vs multi-row GFM pipe table (with and without thead)', () => {
  const doc = new MockDocument();
  const h1Text = doc.createTextNode('Name');
  const h2Text = doc.createTextNode('Status');
  const r1c1Bold = doc.createTextNode('Auth');
  const r1c2Text = doc.createTextNode('Done');
  const r2c1Text = doc.createTextNode('Search');
  const r2c2Code = doc.createTextNode('WIP');

  const table = h(
    doc,
    'table',
    null,
    h(doc, 'thead', null, h(doc, 'tr', null, h(doc, 'th', null, h1Text), h(doc, 'th', null, h2Text))),
    h(
      doc,
      'tbody',
      null,
      h(doc, 'tr', null, h(doc, 'td', null, h(doc, 'strong', null, r1c1Bold)), h(doc, 'td', null, r1c2Text)),
      h(doc, 'tr', null, h(doc, 'td', null, r2c1Text), h(doc, 'td', null, h(doc, 'code', null, r2c2Code)))
    )
  );
  const blockEl = h(doc, 'div', { class: 'sb-block' }, h(doc, 'div', { class: 'spec-table-wrap' }, table));
  doc.body.appendChild(blockEl);
  const block = makeBlock({
    type: 'table',
    raw: '| Name | Status |\n| --- | --- |\n| **Auth** | Done |\n| Search | `WIP` |',
  });

  // Single cell selection -> inline Markdown only
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, r1c1Bold, 0, r1c1Bold, 4)),
    '**Auth**'
  );

  // Full table including <thead> -> valid GFM pipe table
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, h1Text, 0, r2c2Code, 3)),
    '| Name | Status |\n| --- | --- |\n| **Auth** | Done |\n| Search | `WIP` |'
  );

  // Multi-row selection inside <tbody> only (no <thead>) -> first selected row becomes header with --- separator
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, r1c1Bold, 0, r2c2Code, 3)),
    '| **Auth** | Done |\n| --- | --- |\n| Search | `WIP` |'
  );
});

test('code block: partial text verbatim vs full fenced block with language', () => {
  const doc = new MockDocument();
  const codeLine = doc.createTextNode('const x = 1;\n  return x + 1;');
  const blockEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(doc, 'pre', { class: 'spec-code', 'data-lang': 'ts' }, h(doc, 'code', null, codeLine))
  );
  doc.body.appendChild(blockEl);
  const block = makeBlock({
    type: 'code',
    lang: 'ts',
    raw: '```ts\nconst x = 1;\n  return x + 1;\n```',
  });

  // Partial selection inside code returns verbatim text (including indentation)
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, codeLine, 13, codeLine, 27)),
    '  return x + 1'
  );

  // Full selection returns block.raw with fences and language
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, makeRange(doc, codeLine, 0, codeLine, codeLine.data.length)),
    '```ts\nconst x = 1;\n  return x + 1;\n```'
  );
});

test('atomic blocks (diagram, thematicBreak, frontmatter, standalone image) return block.raw', () => {
  const doc = new MockDocument();
  const hrEl = h(doc, 'div', { class: 'sb-block' }, h(doc, 'hr', null));
  const figEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(doc, 'figure', { class: 'spec-image-figure' }, h(doc, 'img', { src: './arch.png', alt: 'Arch' }))
  );
  const diagEl = h(doc, 'div', { class: 'sb-block' }, h(doc, 'div', { class: 'spec-diagram' }, 'SVG'));
  doc.body.appendChild(hrEl);
  doc.body.appendChild(figEl);
  doc.body.appendChild(diagEl);

  const r = doc.createRange();
  r.selectNodeContents(hrEl);

  assert.equal(
    extractRangeMarkdownInBlock(hrEl as unknown as HTMLElement, makeBlock({ type: 'thematicBreak', raw: '---' }), r as unknown as Range),
    '---'
  );
  assert.equal(
    extractRangeMarkdownInBlock(
      figEl as unknown as HTMLElement,
      makeBlock({ type: 'paragraph', raw: '![Arch](./arch.png)' }),
      r as unknown as Range
    ),
    '![Arch](./arch.png)'
  );
  assert.equal(
    extractRangeMarkdownInBlock(
      diagEl as unknown as HTMLElement,
      makeBlock({ type: 'diagram', raw: '```mermaid\ngraph TD\n  A --> B\n```' }),
      r as unknown as Range
    ),
    '```mermaid\ngraph TD\n  A --> B\n```'
  );
});

test('multi-block selection (heading + paragraph + list + table + code block) preserves Markdown and strips UI chrome', () => {
  const md = [
    '# Spec Title',
    '',
    'Intro with **bold** text.',
    '',
    '- Item one',
    '- Item two',
    '',
    '| Col A | Col B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```ts',
    'const ok = true;',
    '```',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const doc = new MockDocument();
  const container = h(doc, 'div', { class: 'sb-doc' });
  doc.body.appendChild(container);

  // Heading block with UI chrome
  const headingText = doc.createTextNode('Spec Title');
  const headingEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[0].id },
    h(doc, 'div', { class: 'sb-block-gutter' }, '::'),
    h(
      doc,
      'div',
      { class: 'sb-heading-row' },
      h(doc, 'button', { class: 'sb-collapse-btn' }, 'v'),
      h(doc, 'h1', { class: 'spec-h1' }, headingText),
      h(doc, 'button', { class: 'sb-heading-copy-btn' }, '#')
    )
  );

  // Paragraph block with UI chrome
  const paraLead = doc.createTextNode('Intro with ');
  const paraBold = doc.createTextNode('bold');
  const paraTail = doc.createTextNode(' text.');
  const paraEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[1].id },
    h(doc, 'div', { class: 'sb-block-gutter' }, '::'),
    h(doc, 'p', null, paraLead, h(doc, 'strong', null, paraBold), paraTail)
  );

  // List block
  const listEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[2].id },
    h(doc, 'ul', null, h(doc, 'li', null, 'Item one'), h(doc, 'li', null, 'Item two'))
  );

  // Table block
  const tableEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[3].id },
    h(
      doc,
      'table',
      null,
      h(doc, 'thead', null, h(doc, 'tr', null, h(doc, 'th', null, 'Col A'), h(doc, 'th', null, 'Col B'))),
      h(doc, 'tbody', null, h(doc, 'tr', null, h(doc, 'td', null, '1'), h(doc, 'td', null, '2')))
    )
  );

  // Code block
  const codeText = doc.createTextNode('const ok = true;');
  const codeEl = h(
    doc,
    'div',
    { class: 'sb-block', 'data-block-id': blocks[4].id },
    h(doc, 'div', { class: 'sb-block-gutter' }, '::'),
    h(doc, 'pre', { class: 'spec-code', 'data-lang': 'ts' }, h(doc, 'code', null, codeText))
  );

  for (const el of [headingEl, paraEl, listEl, tableEl, codeEl]) {
    container.appendChild(el);
  }

  const slices: SelectedBlockSlice[] = [
    { blockEl: headingEl as unknown as HTMLElement, block: blocks[0], blockIdx: 0 },
    { blockEl: paraEl as unknown as HTMLElement, block: blocks[1], blockIdx: 1 },
    { blockEl: listEl as unknown as HTMLElement, block: blocks[2], blockIdx: 2 },
    { blockEl: tableEl as unknown as HTMLElement, block: blocks[3], blockIdx: 3 },
    { blockEl: codeEl as unknown as HTMLElement, block: blocks[4], blockIdx: 4 },
  ];

  // Full multi-block selection from heading start to code end
  const fullMultiRange = makeRange(doc, headingText, 0, codeText, codeText.data.length);
  assert.equal(extractSelectionMarkdown(md, slices, fullMultiRange), md);

  // Partial boundary multi-block selection: from "Title" in heading to "const ok" in code block
  const partialMultiRange = makeRange(doc, headingText, 5, codeText, 8);
  assert.equal(
    extractSelectionMarkdown(md, slices, partialMultiRange),
    [
      'Title',
      '',
      'Intro with **bold** text.',
      '',
      '- Item one',
      '- Item two',
      '',
      '| Col A | Col B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      'const ok',
    ].join('\n')
  );

  // Empty slices returns ''
  assert.equal(extractSelectionMarkdown(md, [], fullMultiRange), '');
});

test('UI chrome elements inside a block are stripped during single-block extraction', () => {
  const doc = new MockDocument();
  const pText = doc.createTextNode('Visible text');
  const blockEl = h(
    doc,
    'div',
    { class: 'sb-block' },
    h(doc, 'div', { class: 'sb-block-gutter' }, 'DRAG'),
    h(
      doc,
      'p',
      null,
      pText,
      h(doc, 'span', { class: 'sb-comment-body-badge' }, '3 comments'),
      h(doc, 'div', { class: 'sb-editor-toolbar' }, 'Toolbar')
    ),
    h(doc, 'div', { class: 'sb-insert-line' }, '+ Insert')
  );
  doc.body.appendChild(blockEl);
  const block = makeBlock({ type: 'paragraph', raw: 'Visible text' });

  const fullRange = doc.createRange();
  fullRange.selectNodeContents(blockEl);
  assert.equal(
    extractRangeMarkdownInBlock(blockEl as unknown as HTMLElement, block, fullRange as unknown as Range),
    'Visible text'
  );
});
