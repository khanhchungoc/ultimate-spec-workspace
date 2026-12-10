import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToMarkdown } from '../src/markdown/richSerializer.ts';
import { isBlockMarkerPrefix } from '../src/markdown/syntaxTransform.ts';
import {
  detectLiveMarkdownTrigger,
  handleEditorFormattingShortcut,
  isCaretAtBlockEdge,
} from '../src/ui/richEditHelpers.ts';
import { isCalloutTrailingLineEmpty, mountVisualBlockEditor } from '../src/ui/blockEditor.ts';
import { createActionBar } from '../src/ui/actionBar.ts';
import { mountTableEditor } from '../src/ui/tableEditor.ts';
import { createDocumentHistory } from '../src/ui/documentHistory.ts';
import { computeSaveUiState, isEditableCtrlBTarget } from '../src/ui/app.ts';

type Listener = (event: any) => void;

class MockNode {
  nodeType: number;
  parentNode: MockNode | null = null;
  parentElement: MockElement | null = null;
  childNodes: MockNode[] = [];
  ownerDocument: MockDocument;

  constructor(nodeType: number, ownerDocument: MockDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
  }

  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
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

  set textContent(val: string) {
    this.childNodes = [];
    if (val) {
      this.appendChild(new MockText(val, this.ownerDocument));
    }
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
    child.parentElement = this.nodeType === 1 ? (this as unknown as MockElement) : null;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: MockNode, ref: MockNode | null): MockNode {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    const refIdx = this.childNodes.indexOf(ref);
    child.parentNode = this;
    child.parentElement = this.nodeType === 1 ? (this as unknown as MockElement) : null;
    if (refIdx < 0) this.childNodes.push(child);
    else this.childNodes.splice(refIdx, 0, child);
    return child;
  }

  removeChild(child: MockNode): MockNode {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
    }
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  contains(other: MockNode | null): boolean {
    let cur: MockNode | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  cloneNode(deep = false): MockNode {
    const copy = new MockNode(this.nodeType, this.ownerDocument);
    if (deep) {
      for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    }
    return copy;
  }
}

class MockText extends MockNode {
  data: string;
  constructor(data: string, ownerDocument: MockDocument) {
    super(3, ownerDocument);
    this.data = data;
  }
  get length(): number {
    return this.data.length;
  }
  override get textContent(): string {
    return this.data;
  }
  override set textContent(val: string) {
    this.data = val;
  }
  override cloneNode(): MockText {
    return new MockText(this.data, this.ownerDocument);
  }
}

class MockElement extends MockNode {
  tagName: string;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  tabIndex = 0;
  contentEditable = 'inherit';
  listeners = new Map<string, Listener[]>();
  offsetWidth = 200;
  offsetHeight = 32;
  clientWidth = 600;
  scrollWidth = 600;
  private _classes = new Set<string>();
  classList = {
    add: (...cls: string[]) => cls.forEach((c) => this._classes.add(c)),
    remove: (...cls: string[]) => cls.forEach((c) => this._classes.delete(c)),
    toggle: (cls: string, force?: boolean) => {
      if (force === undefined) {
        if (this._classes.has(cls)) this._classes.delete(cls);
        else this._classes.add(cls);
      } else if (force) {
        this._classes.add(cls);
      } else {
        this._classes.delete(cls);
      }
    },
    contains: (cls: string) => this._classes.has(cls),
  };

  constructor(tagName: string, ownerDocument: MockDocument) {
    super(1, ownerDocument);
    this.tagName = tagName.toUpperCase();
  }

  get children(): MockElement[] {
    return this.childNodes.filter((c): c is MockElement => c.nodeType === 1);
  }

  get firstElementChild(): MockElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): MockElement | null {
    const kids = this.children;
    return kids[kids.length - 1] ?? null;
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get isConnected(): boolean {
    let cur: MockNode | null = this;
    while (cur) {
      if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  get className(): string {
    return Array.from(this._classes).join(' ');
  }

  set className(val: string) {
    this._classes = new Set(val.split(/\s+/).filter(Boolean));
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
    if (name === 'class') this.className = value;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = value;
    }
    if (name === 'contenteditable') this.contentEditable = value;
  }

  getAttribute(name: string): string | null {
    if (name === 'class') return this.className || null;
    if (name === 'contenteditable') return this.contentEditable === 'inherit' ? null : this.contentEditable;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      if (camel in this.dataset) return this.dataset[camel];
    }
    return this.attrs[name] ?? null;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
    if (name === 'contenteditable') this.contentEditable = 'inherit';
  }

  matches(selector: string): boolean {
    return selector
      .split(',')
      .map((s) => s.trim())
      .some((part) => {
        if (!part) return false;
        if (part.includes(' ')) {
          const segs = part.split(/\s+/);
          if (!this.matches(segs[segs.length - 1])) return false;
          let anc: MockElement | null = this.parentElement;
          for (let i = segs.length - 2; i >= 0; i--) {
            while (anc && !anc.matches(segs[i])) anc = anc.parentElement;
            if (!anc) return false;
            anc = anc.parentElement;
          }
          return true;
        }
        let rem = part;
        const tagMatch = rem.match(/^[a-zA-Z0-9_-]+/);
        if (tagMatch) {
          if (this.tagName !== tagMatch[0].toUpperCase()) return false;
          rem = rem.slice(tagMatch[0].length);
        }
        while (rem.length > 0) {
          if (rem.startsWith('.')) {
            const clsMatch = rem.match(/^\.([a-zA-Z0-9_-]+)/);
            if (!clsMatch || !this._classes.has(clsMatch[1])) return false;
            rem = rem.slice(clsMatch[0].length);
          } else if (rem.startsWith('[')) {
            const attrMatch = rem.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
            if (!attrMatch) return false;
            const attrVal = this.getAttribute(attrMatch[1]);
            if (attrMatch[2] !== undefined ? attrVal !== attrMatch[2] : attrVal === null) return false;
            rem = rem.slice(attrMatch[0].length);
          } else {
            return false;
          }
        }
        return true;
      });
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const branches = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const out: MockElement[] = [];
    const seen = new Set<MockElement>();

    const matchesChain = (el: MockElement, parts: string[]): boolean => {
      if (!el.matches(parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (cur && cur !== this && !cur.matches(parts[i])) {
          cur = cur.parentElement;
        }
        if (!cur || (cur === this && !cur.matches(parts[i]))) return false;
        cur = cur.parentElement;
      }
      return true;
    };

    const visit = (node: MockElement) => {
      for (const child of node.children) {
        for (const branch of branches) {
          const parts = branch.split(/\s+/).filter(Boolean);
          if (parts.length > 0 && matchesChain(child, parts) && !seen.has(child)) {
            seen.add(child);
            out.push(child);
          }
        }
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((f) => f !== fn));
  }

  dispatchEvent(event: any): boolean {
    if (!event.target) event.target = this;
    let cur: MockElement | null = this;
    while (cur) {
      event.currentTarget = cur;
      for (const fn of [...(cur.listeners.get(event.type) ?? [])]) {
        fn(event);
      }
      if (!event.bubbles || event._stopped) break;
      cur = cur.parentElement;
    }
    return !event.defaultPrevented;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  append(...nodes: Array<MockNode | string>): void {
    for (const n of nodes) {
      if (typeof n === 'string') this.appendChild(new MockText(n, this.ownerDocument));
      else this.appendChild(n);
    }
  }

  replaceWith(...nodes: MockNode[]): void {
    const parent = this.parentNode;
    if (!parent) return;
    for (const n of nodes) parent.insertBefore(n, this);
    parent.removeChild(this);
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 120, left: 50, right: 250, width: 200, height: 20 };
  }

  scrollIntoView(): void {}

  set innerHTML(html: string) {
    this.childNodes = [];
    if (!html) return;
    // Lightweight HTML parser for test buttons & table cells
    const buttonRe = /<button([^>]*)>([\s\S]*?)<\/button>/gi;
    let match: RegExpExecArray | null;
    let matched = false;
    while ((match = buttonRe.exec(html))) {
      matched = true;
      const btn = this.ownerDocument.createElement('button');
      const attrsStr = match[1];
      const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrsStr))) {
        btn.setAttribute(am[1], am[2]);
      }
      btn.textContent = match[2].replace(/<[^>]+>/g, '');
      this.appendChild(btn);
    }
    if (!matched) {
      const stripped = html.replace(/<[^>]+>/g, '');
      if (stripped) this.appendChild(new MockText(stripped, this.ownerDocument));
    }
  }

  get innerHTML(): string {
    return this.textContent;
  }

  override cloneNode(deep = false): MockElement {
    const copy = this.ownerDocument.createElement(this.tagName.toLowerCase());
    copy.attrs = { ...this.attrs };
    copy.dataset = { ...this.dataset };
    copy.className = this.className;
    if (deep) {
      for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    }
    return copy;
  }
}

class MockRange {
  startContainer: MockNode;
  startOffset: number;
  endContainer: MockNode;
  endOffset: number;
  private doc: MockDocument;

  constructor(doc: MockDocument) {
    this.doc = doc;
    this.startContainer = doc.body;
    this.startOffset = 0;
    this.endContainer = doc.body;
    this.endOffset = 0;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): MockNode {
    return this.startContainer;
  }

  selectNodeContents(node: MockNode): void {
    this.startContainer = node;
    this.startOffset = 0;
    this.endContainer = node;
    this.endOffset = node.nodeType === 3 ? (node as MockText).length : node.childNodes.length;
  }

  setStart(node: MockNode, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: MockNode, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartAfter(node: MockNode): void {
    if (!node.parentNode) return;
    this.startContainer = node.parentNode;
    this.startOffset = node.parentNode.childNodes.indexOf(node) + 1;
  }

  collapse(toStart = false): void {
    if (toStart) {
      this.endContainer = this.startContainer;
      this.endOffset = this.startOffset;
    } else {
      this.startContainer = this.endContainer;
      this.startOffset = this.endOffset;
    }
  }

  deleteContents(): void {}

  insertNode(node: MockNode): void {
    if (this.startContainer.nodeType === 3 && this.startContainer.parentNode) {
      const txt = this.startContainer as MockText;
      const before = txt.data.slice(0, this.startOffset);
      const after = txt.data.slice(this.startOffset);
      txt.data = before;
      const parent = txt.parentNode;
      if (parent) {
        const ref = txt.nextSibling;
        parent.insertBefore(node, ref);
        if (after) parent.insertBefore(new MockText(after, this.doc), node.nextSibling);
      }
    } else {
      const ref = this.startContainer.childNodes[this.startOffset] ?? null;
      this.startContainer.insertBefore(node, ref);
    }
  }

  cloneRange(): MockRange {
    const r = new MockRange(this.doc);
    r.startContainer = this.startContainer;
    r.startOffset = this.startOffset;
    r.endContainer = this.endContainer;
    r.endOffset = this.endOffset;
    return r;
  }

  cloneContents(): MockNode {
    const frag = this.doc.createDocumentFragment();
    if (this.startContainer.nodeType === 3 && this.startContainer === this.endContainer) {
      const slice = (this.startContainer as MockText).data.slice(this.startOffset, this.endOffset);
      if (slice) frag.appendChild(new MockText(slice, this.doc));
      return frag;
    }
    // Walk text nodes inside parent for simple range slicing
    const collect = (node: MockNode, start: number, end: number) => {
      if (node.nodeType === 3) {
        const s = (node as MockText).data.slice(start, end);
        if (s) frag.appendChild(new MockText(s, this.doc));
      } else {
        for (const c of node.childNodes) {
          frag.appendChild(c.cloneNode(true));
        }
      }
    };
    if (this.startContainer === this.endContainer) {
      const children = this.startContainer.childNodes.slice(this.startOffset, this.endOffset);
      for (const c of children) frag.appendChild(c.cloneNode(true));
    } else if (this.endContainer.nodeType === 3 && this.startContainer.contains(this.endContainer)) {
      collect(this.endContainer, 0, this.endOffset);
    } else if (this.startContainer.nodeType === 3 && this.endContainer.contains(this.startContainer)) {
      collect(this.startContainer, this.startOffset, (this.startContainer as MockText).length);
    }
    return frag;
  }

  toString(): string {
    return this.cloneContents().textContent;
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 120, left: 50, right: 150, width: 100, height: 20 };
  }
}

class MockSelection {
  private ranges: MockRange[] = [];
  get rangeCount(): number {
    return this.ranges.length;
  }
  get isCollapsed(): boolean {
    return this.ranges.length === 0 || this.ranges[0].collapsed;
  }
  get anchorNode(): MockNode | null {
    return this.ranges[0]?.startContainer ?? null;
  }
  get anchorOffset(): number {
    return this.ranges[0]?.startOffset ?? 0;
  }
  getRangeAt(i: number): MockRange {
    return this.ranges[i];
  }
  removeAllRanges(): void {
    this.ranges = [];
  }
  addRange(r: MockRange): void {
    this.ranges.push(r);
  }
}

class MockDocument {
  documentElement: MockElement;
  body: MockElement;
  activeElement: MockElement | null = null;
  listeners = new Map<string, Listener[]>();

  constructor() {
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }

  createTextNode(data: string): MockText {
    return new MockText(data, this);
  }

  createDocumentFragment(): MockNode {
    const frag = new MockElement('#document-fragment', this);
    frag.nodeType = 11;
    return frag;
  }

  createRange(): MockRange {
    return new MockRange(this);
  }

  querySelectorAll(sel: string): MockElement[] {
    return this.body.querySelectorAll(sel);
  }

  querySelector(sel: string): MockElement | null {
    return this.body.querySelector(sel);
  }

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((f) => f !== fn));
  }

  execCommand(): boolean {
    return true;
  }
}

function makeKeyEvent(
  key: string,
  opts: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean; target?: any } = {}
) {
  let defaultPrevented = false;
  let stopped = false;
  return {
    type: 'keydown',
    key,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    shiftKey: Boolean(opts.shiftKey),
    altKey: Boolean(opts.altKey),
    isComposing: false,
    bubbles: true,
    target: opts.target ?? null,
    currentTarget: opts.target ?? null,
    get defaultPrevented() {
      return defaultPrevented;
    },
    get _stopped() {
      return stopped;
    },
    preventDefault() {
      defaultPrevented = true;
    },
    stopPropagation() {
      stopped = true;
    },
  };
}

function withMockDom(run: (doc: MockDocument, sel: MockSelection) => void): void {
  const prevDoc = (globalThis as any).document;
  const prevWin = (globalThis as any).window;
  const prevNode = (globalThis as any).Node;
  const prevElement = (globalThis as any).Element;
  const prevRaf = (globalThis as any).requestAnimationFrame;
  const prevCaf = (globalThis as any).cancelAnimationFrame;

  const doc = new MockDocument();
  const sel = new MockSelection();
  (globalThis as any).document = doc;
  (globalThis as any).window = {
    innerWidth: 1280,
    innerHeight: 800,
    getSelection: () => sel,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as any).Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  (globalThis as any).Element = MockElement;
  (globalThis as any).requestAnimationFrame = () => 1;
  (globalThis as any).cancelAnimationFrame = () => {};

  try {
    run(doc, sel);
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).Node = prevNode;
    (globalThis as any).Element = prevElement;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCaf;
  }
}

test('Enter inside paragraph calls onSplitParagraph with before/after markdown and Shift+Enter inserts soft <br>', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const p = doc.createElement('p');
    const textNode = doc.createTextNode('Line1Line2');
    p.appendChild(textNode);
    blockEl.appendChild(p);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string }> = [];
    const changes: string[] = [];

    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'b1', type: 'paragraph', startLine: 1, endLine: 1, raw: 'Line1Line2' },
      {
        onSave: () => {},
        onCancel: () => {},
        onContentChange: (md) => changes.push(md),
        onSplitParagraph: (beforeMd, afterMd) => {
          splits.push({ beforeMd, afterMd });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(textNode, 5);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    const enterEv = makeKeyEvent('Enter', { target: p });
    p.dispatchEvent(enterEv);
    assert.equal(enterEv.defaultPrevented, true);
    assert.deepEqual(splits, [{ beforeMd: 'Line1', afterMd: 'Line2' }]);

    const shiftEnterEv = makeKeyEvent('Enter', { shiftKey: true, target: p });
    p.dispatchEvent(shiftEnterEv);
    assert.equal(shiftEnterEv.defaultPrevented, true);
    assert.equal(splits.length, 1);
    assert.equal(changes.at(-1), 'Line1\nLine2');

    handle.detach?.();
  });
});

test('htmlToMarkdown never merges div/p children without newline and separates --- / ``` from blockquote', () => {
  withMockDom((doc) => {
    const pWrap = doc.createElement('div');
    const p = doc.createElement('p');
    p.appendChild(doc.createTextNode('Line1'));
    const innerDiv = doc.createElement('div');
    innerDiv.appendChild(doc.createTextNode('Line2'));
    p.appendChild(innerDiv);
    pWrap.appendChild(p);
    assert.equal(htmlToMarkdown(pWrap as any, 'paragraph'), 'Line1\nLine2');

    const quoteWrap = doc.createElement('div');
    const bq = doc.createElement('blockquote');
    bq.appendChild(doc.createTextNode('Quote line'));
    bq.appendChild(doc.createElement('br'));
    bq.appendChild(doc.createTextNode('---'));
    quoteWrap.appendChild(bq);
    assert.equal(htmlToMarkdown(quoteWrap as any, 'blockquote'), '> Quote line\n\n---');

    const quoteFenceWrap = doc.createElement('div');
    const bq2 = doc.createElement('blockquote');
    bq2.appendChild(doc.createTextNode('Quote line'));
    bq2.appendChild(doc.createElement('br'));
    bq2.appendChild(doc.createTextNode('```'));
    quoteFenceWrap.appendChild(bq2);
    assert.equal(htmlToMarkdown(quoteFenceWrap as any, 'blockquote'), '> Quote line\n\n```');
  });
});

test('live Markdown triggers detect # , ## , - , 1. , - [ ] , > , ---, and ``` and fire onLiveBlockConvert', () => {
  assert.equal(detectLiveMarkdownTrigger('# ')?.kind, 'heading');
  assert.equal(detectLiveMarkdownTrigger('## ')?.kind, 'heading');
  assert.equal(detectLiveMarkdownTrigger('- ')?.kind, 'bulletList');
  assert.equal(detectLiveMarkdownTrigger('1. ')?.kind, 'orderedList');
  assert.equal(detectLiveMarkdownTrigger('- [ ] ')?.kind, 'taskList');
  assert.equal(detectLiveMarkdownTrigger('> ')?.kind, 'blockquote');
  assert.equal(detectLiveMarkdownTrigger('---')?.kind, 'thematicBreak');
  assert.equal(detectLiveMarkdownTrigger('```')?.kind, 'code');
  assert.equal(detectLiveMarkdownTrigger('plain text'), null);

  assert.equal(isBlockMarkerPrefix('--'), true);
  assert.equal(isBlockMarkerPrefix('`'), true);
  assert.equal(isBlockMarkerPrefix('``'), true);

  withMockDom((doc, sel) => {
    for (const [typed, expectedMd, expectedKind] of [
      ['# ', '# ', 'heading'],
      ['## ', '## ', 'heading'],
      ['- ', '- ', 'bulletList'],
      ['1. ', '1. ', 'orderedList'],
      ['- [ ] ', '- [ ] ', 'taskList'],
      ['> ', '> ', 'blockquote'],
      ['---', '---', 'thematicBreak'],
      ['```', '```\n\n```', 'code'],
    ] as const) {
      const blockEl = doc.createElement('div');
      const p = doc.createElement('p');
      const txt = doc.createTextNode(typed);
      p.appendChild(txt);
      blockEl.appendChild(p);
      doc.body.appendChild(blockEl);

      const converted: Array<{ md: string; kind: string }> = [];
      const handle = mountVisualBlockEditor(
        blockEl as any,
        { id: 'b2', type: 'paragraph', startLine: 1, endLine: 1, raw: '' },
        {
          onSave: () => {},
          onCancel: () => {},
          onLiveBlockConvert: (md, trigger) => {
            converted.push({ md, kind: trigger.kind });
            return true;
          },
        }
      );

      const r = doc.createRange();
      r.setStart(txt, typed.length);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);

      p.dispatchEvent({ type: 'input', bubbles: true });
      assert.deepEqual(converted, [{ md: expectedMd, kind: expectedKind }]);
      handle.detach?.();
    }
  });
});

test('Ctrl+B stays isolated in editable blocks and frontmatter inputs', () => {
  withMockDom((doc) => {
    const editableP = doc.createElement('p');
    editableP.contentEditable = 'true';
    const fmWrap = doc.createElement('div');
    fmWrap.className = 'sb-frontmatter-table';
    const fmInput = doc.createElement('input');
    fmWrap.appendChild(fmInput);
    const nonEditableDiv = doc.createElement('div');

    assert.equal(isEditableCtrlBTarget(editableP as any), true);
    assert.equal(isEditableCtrlBTarget(fmInput as any), true);
    assert.equal(isEditableCtrlBTarget(nonEditableDiv as any), false);

    const formats: string[] = [];
    const ev = makeKeyEvent('b', { ctrlKey: true, target: editableP });
    const handled = handleEditorFormattingShortcut(ev as any, {
      onFormat: (cmd) => formats.push(cmd),
      onLink: () => {},
    });
    assert.equal(handled, true);
    assert.equal(ev.defaultPrevented, true);
    assert.equal(ev._stopped, true);
    assert.deepEqual(formats, ['bold']);
  });
});

test('floating actionBar prevents mousedown focus loss and applies formatting on click', () => {
  withMockDom((doc) => {
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    const applied: string[] = [];
    const bar = createActionBar(host as any, {
      onInlineFormat: (cmd) => applied.push(cmd),
      onInsertSyntax: () => {},
      onConvertSyntax: () => {},
      onTableAction: () => {},
      onFreezeTable: () => {},
      onAddComment: () => {},
      onQuoteToChat: () => {},
      onEditBlock: () => {},
      onDeleteBlock: () => {},
      onOpenInsertBelow: () => {},
    });

    bar.openAtRect({ top: 100, bottom: 120, left: 50, right: 150, width: 100, height: 20 } as DOMRect, {
      mode: 'selection',
      target: 'prose',
    });

    const boldBtn = bar.element.querySelector('button[data-act-id="fmt:bold"]') as unknown as MockElement;
    assert.ok(boldBtn);

    const mdEv = makeKeyEvent('mouse', { target: boldBtn });
    (mdEv as any).type = 'mousedown';
    boldBtn.dispatchEvent(mdEv);
    assert.equal(mdEv.defaultPrevented, true);

    const clickEv = { type: 'click', bubbles: true, target: boldBtn, defaultPrevented: false, preventDefault() {} };
    boldBtn.dispatchEvent(clickEv);
    assert.deepEqual(applied, ['bold']);

    bar.destroy();
  });
});

test('immediate undo tracking records Ctrl+B / Ctrl+I and typing before block commit', () => {
  withMockDom((doc) => {
    const blockEl = doc.createElement('div');
    const p = doc.createElement('p');
    p.appendChild(doc.createTextNode('Hello'));
    blockEl.appendChild(p);
    doc.body.appendChild(blockEl);

    const history = createDocumentHistory();
    history.reset('Hello');

    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'b3', type: 'paragraph', startLine: 1, endLine: 1, raw: 'Hello' },
      {
        onSave: () => {},
        onCancel: () => {},
        onContentChange: (md) => {
          history.push(md);
        },
      }
    );

    assert.equal(history.canUndo(), false);
    p.textContent = 'Hello world';
    p.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(history.canUndo(), true);

    // Formatting shortcut (Ctrl+B / Ctrl+I) also triggers onContentChange
    let contentChangeCalls = 0;
    const handle2 = mountVisualBlockEditor(
      blockEl as any,
      { id: 'b3', type: 'paragraph', startLine: 1, endLine: 1, raw: 'Hello world' },
      {
        onSave: () => {},
        onCancel: () => {},
        onContentChange: () => {
          contentChangeCalls += 1;
        },
      }
    );
    p.dispatchEvent(makeKeyEvent('b', { ctrlKey: true, target: p }) as any);
    p.dispatchEvent(makeKeyEvent('i', { ctrlKey: true, target: p }) as any);
    assert.equal(contentChangeCalls >= 2, true);

    const ui = computeSaveUiState({
      activePath: 'spec.md',
      isMarkdown: true,
      effectiveDirty: true,
      hasActiveEditor: true,
      canUndo: history.canUndo(),
      canRedo: history.canRedo(),
    });
    assert.equal(ui.canUndo, true);
    assert.equal(history.undo(), 'Hello');

    handle2.detach?.();
    handle.detach?.();
  });
});

test('table Tab and Shift+Tab immediately activate cell editing on the target cell', () => {
  withMockDom((doc) => {
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);

    const handle = mountTableEditor(
      blockEl as any,
      {
        id: 't1',
        type: 'table',
        startLine: 1,
        endLine: 4,
        raw: '| A | B |\n| --- | --- |\n| 1 | 2 |',
        table: {
          headers: ['A', 'B'],
          alignments: ['left', 'left'],
          rows: [['1', '2']],
          freezeCols: 1,
          freezeRows: 1,
        },
      },
      {
        onSave: () => {},
        onCancel: () => {},
        onCopyTsv: () => {},
      },
      { row: 0, col: 0 }
    );

    const cells = blockEl.querySelectorAll('.sb-cell-editable');
    assert.equal(cells.length, 4);
    assert.equal(
      cells[2].contentEditable,
      'true',
      JSON.stringify(cells.map((c) => [c.dataset.row, c.dataset.col, c.contentEditable]))
    );

    const tabEv = makeKeyEvent('Tab', { target: cells[2] });
    cells[2].dispatchEvent(tabEv);
    assert.equal(tabEv.defaultPrevented, true);
    assert.equal(cells[2].contentEditable, 'false');
    assert.equal(cells[3].contentEditable, 'true');
    assert.equal(doc.activeElement, cells[3]);

    const shiftTabEv = makeKeyEvent('Tab', { shiftKey: true, target: cells[3] });
    cells[3].dispatchEvent(shiftTabEv);
    assert.equal(shiftTabEv.defaultPrevented, true);
    assert.equal(cells[3].contentEditable, 'false');
    assert.equal(
      cells[2].contentEditable,
      'true',
      JSON.stringify(cells.map((c) => [c.dataset.row, c.dataset.col, c.contentEditable]))
    );
    assert.equal(doc.activeElement, cells[2]);

    handle.cancel();
  });
});

test('Enter inside heading splits heading or adds new line below without removing heading', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const row = doc.createElement('div');
    row.className = 'sb-heading-row';
    const h1 = doc.createElement('h1');
    const textNode = doc.createTextNode('HelloWorld');
    h1.appendChild(textNode);
    row.appendChild(h1);
    blockEl.appendChild(row);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'h1', type: 'heading', depth: 1, startLine: 1, endLine: 1, raw: '# HelloWorld' },
      {
        onSave: () => {},
        onCancel: () => {},
        onSplitParagraph: (beforeMd, afterMd) => {
          splits.push({ beforeMd, afterMd });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(textNode, 10);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    const endEnter = makeKeyEvent('Enter', { target: h1 });
    h1.dispatchEvent(endEnter);
    assert.equal(endEnter.defaultPrevented, true);

    range.setStart(textNode, 5);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    const midEnter = makeKeyEvent('Enter', { target: h1 });
    h1.dispatchEvent(midEnter);
    assert.equal(midEnter.defaultPrevented, true);

    assert.deepEqual(splits, [
      { beforeMd: '# HelloWorld', afterMd: '' },
      { beforeMd: '# Hello', afterMd: 'World' },
    ]);

    handle.detach?.();
  });
});

test('Enter on empty bullet or numbered list item exits list to new line', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const ul = doc.createElement('ul');
    const li1 = doc.createElement('li');
    li1.appendChild(doc.createTextNode('First'));
    const li2 = doc.createElement('li');
    li2.appendChild(doc.createElement('br'));
    ul.append(li1, li2);
    blockEl.appendChild(ul);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'l1', type: 'list', startLine: 1, endLine: 2, raw: '- First\n- ' },
      {
        onSave: () => {},
        onCancel: () => {},
        onSplitParagraph: (beforeMd, afterMd) => {
          splits.push({ beforeMd, afterMd });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(li2, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    const enterEv = makeKeyEvent('Enter', { target: ul });
    ul.dispatchEvent(enterEv);
    assert.equal(enterEv.defaultPrevented, true);
    assert.deepEqual(splits, [{ beforeMd: '- First', afterMd: '' }]);

    handle.detach?.();
  });
});

test('isCalloutTrailingLineEmpty detects empty trailing line in standard blockquote', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const bq = doc.createElement('blockquote');
    bq.appendChild(doc.createTextNode('Quote text'));
    const br = doc.createElement('br');
    bq.appendChild(br);
    blockEl.appendChild(bq);
    doc.body.appendChild(blockEl);

    const range = doc.createRange();
    range.setStart(bq, 2);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    assert.equal(isCalloutTrailingLineEmpty(blockEl as any), true);
  });
});

test('isCaretAtBlockEdge detects exact start, end, middle, and empty blocks', () => {
  withMockDom((doc, sel) => {
    const p = doc.createElement('p');
    const txt = doc.createTextNode('Hello');
    p.appendChild(txt);
    doc.body.appendChild(p);

    const range = doc.createRange();
    range.setStart(txt, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    assert.equal(isCaretAtBlockEdge(p as any, 'start'), true);
    assert.equal(isCaretAtBlockEdge(p as any, 'end'), false);

    range.setStart(txt, 2);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    assert.equal(isCaretAtBlockEdge(p as any, 'start'), false);
    assert.equal(isCaretAtBlockEdge(p as any, 'end'), false);

    range.setStart(txt, 5);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    assert.equal(isCaretAtBlockEdge(p as any, 'start'), false);
    assert.equal(isCaretAtBlockEdge(p as any, 'end'), true);

    const empty = doc.createElement('p');
    empty.appendChild(doc.createElement('br'));
    doc.body.appendChild(empty);
    const emptyRange = doc.createRange();
    emptyRange.setStart(empty, 0);
    emptyRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(emptyRange);
    assert.equal(isCaretAtBlockEdge(empty as any, 'start'), true);
    assert.equal(isCaretAtBlockEdge(empty as any, 'end'), true);
  });
});

test('mountVisualBlockEditor triggers onEdgeDelete only at exact block start/end on Backspace/Delete', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const p = doc.createElement('p');
    const txt = doc.createTextNode('Hello');
    p.appendChild(txt);
    blockEl.appendChild(p);
    doc.body.appendChild(blockEl);

    const calls: Array<'Backspace' | 'Delete'> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'p1', type: 'paragraph', startLine: 1, endLine: 1, raw: 'Hello' },
      {
        onSave: () => {},
        onCancel: () => {},
        onEdgeDelete: (key) => {
          calls.push(key);
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(txt, 2);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    const midBs = makeKeyEvent('Backspace', { target: p });
    p.dispatchEvent(midBs);
    assert.equal(midBs.defaultPrevented, false);

    range.setStart(txt, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    const startBs = makeKeyEvent('Backspace', { target: p });
    p.dispatchEvent(startBs);
    assert.equal(startBs.defaultPrevented, true);

    range.setStart(txt, 5);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    const endDel = makeKeyEvent('Delete', { target: p });
    p.dispatchEvent(endDel);
    assert.equal(endDel.defaultPrevented, true);

    assert.deepEqual(calls, ['Backspace', 'Delete']);
    handle.detach?.();
  });
});

test('isCaretAtBlockEdge treats a single trailing br on a non-empty block as end', () => {
  withMockDom((doc, sel) => {
    const p = doc.createElement('p');
    const txt = doc.createTextNode('Hello');
    p.appendChild(txt);
    p.appendChild(doc.createElement('br'));
    doc.body.appendChild(p);

    const range = doc.createRange();
    range.setStart(txt, 5);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    assert.equal(isCaretAtBlockEdge(p as any, 'end'), true);
  });
});

test('mountVisualBlockEditor triggers onEdgeDelete on Backspace at start of top-level list item', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const ul = doc.createElement('ul');
    const li = doc.createElement('li');
    const txt = doc.createTextNode('Item');
    li.appendChild(txt);
    ul.appendChild(li);
    blockEl.appendChild(ul);
    doc.body.appendChild(blockEl);

    const calls: Array<'Backspace' | 'Delete'> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'l1', type: 'list', startLine: 3, endLine: 3, raw: '- Item' },
      {
        onSave: () => {},
        onCancel: () => {},
        onEdgeDelete: (key) => {
          calls.push(key);
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(txt, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    const bs = makeKeyEvent('Backspace', { target: ul });
    ul.dispatchEvent(bs);
    assert.equal(bs.defaultPrevented, true);
    assert.deepEqual(calls, ['Backspace']);
    assert.equal(ul.parentElement, blockEl);
    handle.detach?.();
  });
});

test('Enter on empty nested list item outdents level by level and exits at top level with blank line', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const ol1 = doc.createElement('ol');
    const li1 = doc.createElement('li');
    li1.appendChild(doc.createTextNode('Level 1'));
    const ol2 = doc.createElement('ol');
    const li2 = doc.createElement('li');
    li2.appendChild(doc.createTextNode('Level 2'));
    const ol3 = doc.createElement('ol');
    const li3 = doc.createElement('li');
    li3.appendChild(doc.createTextNode('\u200B'));
    ol3.appendChild(li3);
    li2.appendChild(ol3);
    ol2.appendChild(li2);
    li1.appendChild(ol2);
    const liAfter = doc.createElement('li');
    liAfter.appendChild(doc.createTextNode('Trailing'));
    ol1.appendChild(li1);
    ol1.appendChild(liAfter);
    blockEl.appendChild(ol1);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string; insertBlankBetween?: boolean }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'l2', type: 'list', startLine: 1, endLine: 4, raw: '1. Level 1\n  1. Level 2\n    1. \n2. Trailing' },
      {
        onSave: () => {},
        onCancel: () => {},
        onSplitParagraph: (beforeMd, afterMd, options) => {
          splits.push({ beforeMd, afterMd, insertBlankBetween: options?.insertBlankBetween });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(li3.firstChild!, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    // Level 3 -> Level 2
    ol1.dispatchEvent(makeKeyEvent('Enter', { target: ol1 }));
    assert.equal(li3.parentElement, ol2);
    assert.equal(splits.length, 0);

    // Level 2 -> Level 1
    ol1.dispatchEvent(makeKeyEvent('Enter', { target: ol1 }));
    assert.equal(li3.parentElement, ol1);
    assert.equal(splits.length, 0);

    // Level 1 -> Exit list and open blank line between beforeMd and afterMd
    ol1.dispatchEvent(makeKeyEvent('Enter', { target: ol1 }));
    assert.equal(splits.length, 1);
    assert.match(splits[0].beforeMd, /1\. Level 1/);
    assert.ok(!splits[0].beforeMd.includes('Trailing'));
    assert.match(splits[0].afterMd, /1\) Trailing/);
    assert.equal(splits[0].insertBlankBetween, true);
    handle.detach?.();
  });
});

test('Enter on empty bullet list item splits before/after without duplicating trailing items', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const ul = doc.createElement('ul');
    const li1 = doc.createElement('li');
    li1.appendChild(doc.createTextNode('First'));
    const liEmpty = doc.createElement('li');
    liEmpty.appendChild(doc.createElement('br'));
    const li3 = doc.createElement('li');
    li3.appendChild(doc.createTextNode('Second'));
    ul.append(li1, liEmpty, li3);
    blockEl.appendChild(ul);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string; insertBlankBetween?: boolean }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'ul-split', type: 'list', startLine: 1, endLine: 3, raw: '- First\n- \n- Second' },
      {
        onSave: () => {},
        onCancel: () => {},
        onSplitParagraph: (beforeMd, afterMd, options) => {
          splits.push({ beforeMd, afterMd, insertBlankBetween: options?.insertBlankBetween });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(liEmpty, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    ul.dispatchEvent(makeKeyEvent('Enter', { target: ul }));
    assert.equal(splits.length, 1);
    assert.equal(splits[0].beforeMd.trim(), '- First');
    assert.equal(splits[0].afterMd.trim(), '* Second');
    assert.equal(splits[0].insertBlankBetween, true);
    handle.detach?.();
  });
});

test('Enter on empty numbered list item splits into two lists and restarts numbering at 1 on the second list', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const ol = doc.createElement('ol');
    const li1 = doc.createElement('li');
    li1.appendChild(doc.createTextNode('First'));
    const liEmpty = doc.createElement('li');
    liEmpty.appendChild(doc.createElement('br'));
    const li3 = doc.createElement('li');
    li3.appendChild(doc.createTextNode('Second'));
    ol.append(li1, liEmpty, li3);
    blockEl.appendChild(ol);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string; insertBlankBetween?: boolean }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'ol-split', type: 'list', startLine: 1, endLine: 3, raw: '1. First\n2. \n3. Second' },
      {
        onSave: () => {},
        onCancel: () => {},
        onSplitParagraph: (beforeMd, afterMd, options) => {
          splits.push({ beforeMd, afterMd, insertBlankBetween: options?.insertBlankBetween });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(liEmpty, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    ol.dispatchEvent(makeKeyEvent('Enter', { target: ol }));
    assert.equal(splits.length, 1);
    assert.equal(splits[0].beforeMd.trim(), '1. First');
    assert.equal(splits[0].afterMd.trim(), '1) Second');
    assert.equal(splits[0].insertBlankBetween, true);
    handle.detach?.();
  });
});

test('Backspace at start of 2nd top-level list item splits into an editable paragraph block', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    const ul = doc.createElement('ul');
    const li1 = doc.createElement('li');
    li1.appendChild(doc.createTextNode('First'));
    const li2 = doc.createElement('li');
    const txt2 = doc.createTextNode('Second');
    li2.appendChild(txt2);
    const li3 = doc.createElement('li');
    li3.appendChild(doc.createTextNode('Third'));
    ul.appendChild(li1);
    ul.appendChild(li2);
    ul.appendChild(li3);
    blockEl.appendChild(ul);
    doc.body.appendChild(blockEl);

    const splits: Array<{ beforeMd: string; afterMd: string }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'l3', type: 'list', startLine: 1, endLine: 3, raw: '- First\n- Second\n- Third' },
      {
        onSave: () => {},
        onCancel: () => {},
        onEdgeDelete: () => false,
        onSplitParagraph: (beforeMd, afterMd) => {
          splits.push({ beforeMd, afterMd });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(txt2, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    const bs = makeKeyEvent('Backspace', { target: ul });
    ul.dispatchEvent(bs);
    assert.equal(bs.defaultPrevented, true);
    assert.equal(splits.length, 1);
    assert.equal(splits[0].beforeMd, '- First');
    assert.equal(splits[0].afterMd, 'Second\n\n- Third');
    handle.detach?.();
  });
});

test('mountVisualBlockEditor places code textarea caret at clicked character offset when initialPoint is given', () => {
  withMockDom((doc) => {
    const blockEl = doc.createElement('div');
    const pre = doc.createElement('pre');
    pre.classList.add('spec-code');
    const code = doc.createElement('code');
    const txt = doc.createTextNode('Feature: Auth\nScenario: Login');
    (txt as any).data = 'Feature: Auth\nScenario: Login';
    (txt as any).getBoundingClientRect = () => ({ top: 0, bottom: 20, left: 0, right: 50, width: 50, height: 20 });
    code.appendChild(txt);
    pre.appendChild(code);
    blockEl.appendChild(pre);
    doc.body.appendChild(blockEl);

    // Mock Range.getBoundingClientRect and createTreeWalker on the probe range inside caretRangeNearPoint
    const origCreateEl = (globalThis as any).document.createElement.bind((globalThis as any).document);
    (globalThis as any).document.createElement = (tag: string) => {
      const el = origCreateEl(tag);
      if (tag === 'textarea') {
        el.setSelectionRange = (s: number, e: number) => {
          el.selectionStart = s;
          el.selectionEnd = e;
        };
      }
      return el;
    };
    const origCreateRange = doc.createRange.bind(doc);
    (doc as any).createTreeWalker = () => {
      let done = false;
      return {
        nextNode: () => {
          if (done) return null;
          done = true;
          return txt;
        },
      };
    };
    doc.createRange = () => {
      const r = origCreateRange();
      r.setStart = (n: any, o: number) => {
        r.startContainer = n;
        r.startOffset = o;
      };
      r.setEnd = (n: any, o: number) => {
        r.endContainer = n;
        r.endOffset = o;
      };
      r.toString = () => (r.endContainer === txt ? txt.data.slice(0, r.endOffset) : '');
      r.getBoundingClientRect = () => {
        const idx = r.startOffset ?? 0;
        const line = idx >= 6 ? 1 : 0;
        const col = idx >= 6 ? idx - 6 : idx;
        return {
          top: line * 20,
          bottom: (line + 1) * 20,
          left: col * 10,
          right: (col + 1) * 10,
          width: 10,
          height: 20,
        };
      };
      return r;
    };

    const prevTa = (globalThis as any).HTMLTextAreaElement;
    const prevClear = (globalThis as any).window.clearTimeout;
    const prevSet = (globalThis as any).window.setTimeout;
    (globalThis as any).window.clearTimeout = clearTimeout;
    (globalThis as any).window.setTimeout = setTimeout;
    (globalThis as any).HTMLTextAreaElement = class {
      get value() {
        return '';
      }
      set value(_v: string) {}
    };
    try {
      const handle = mountVisualBlockEditor(
        blockEl as any,
        { id: 'c1', type: 'code', startLine: 1, endLine: 3, raw: '```\nline1\nline2\n```', value: 'line1\nline2', lang: '' },
        {
          onSave: () => {},
          onCancel: () => {},
          initialPoint: { x: 22, y: 10 },
        }
      );

      const ta = blockEl.querySelector('.sb-code-edit-textarea') as any;
      assert.ok(ta);
      assert.equal(ta.selectionStart, 2);
      assert.equal(ta.selectionEnd, 2);
      handle.cancel();
    } finally {
      (globalThis as any).HTMLTextAreaElement = prevTa;
      (globalThis as any).window.clearTimeout = prevClear;
      (globalThis as any).window.setTimeout = prevSet;
    }
  });
});

test('mountVisualBlockEditor pastes inline Markdown as formatted HTML and delegates multi-line Markdown', () => {
  withMockDom((doc, sel) => {
    const blockEl = doc.createElement('div');
    blockEl.className = 'sb-block';
    const p = doc.createElement('p');
    const txt = doc.createTextNode('Hello ');
    p.appendChild(txt);
    blockEl.appendChild(p);
    doc.body.appendChild(blockEl);

    const pastedBlocks: Array<{ before: string; pasted: string; after: string }> = [];
    const handle = mountVisualBlockEditor(
      blockEl as any,
      { id: 'p1', type: 'paragraph', startLine: 1, endLine: 1, raw: 'Hello ' },
      {
        onSave: () => {},
        onCancel: () => {},
        onPasteMarkdown: (before, pasted, after) => {
          pastedBlocks.push({ before, pasted, after });
          return true;
        },
      }
    );

    const range = doc.createRange();
    range.setStart(txt, 6);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);

    const inlinePasteEvent: any = {
      type: 'paste',
      target: p,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      clipboardData: {
        getData: (t: string) => (t === 'text/plain' ? '**world**' : ''),
      },
    };
    p.dispatchEvent(inlinePasteEvent);
    assert.equal(inlinePasteEvent.defaultPrevented, true);

    p.dispatchEvent({
      type: 'paste',
      target: p,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      clipboardData: {
        getData: (t: string) => (t === 'text/plain' ? '# Heading\n\n- item 1' : ''),
      },
    } as any);
    assert.equal(pastedBlocks.length, 1);
    assert.equal(pastedBlocks[0].pasted, '# Heading\n\n- item 1');

    handle.cancel();
  });
});

test('mountTableEditor omits per-td resize handles and inserts rows incrementally without rebuilding existing tr nodes', () => {
  withMockDom((doc) => {
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);
    const saved: string[] = [];
    const handle = mountTableEditor(
      blockEl as any,
      {
        id: 't-inc',
        type: 'table',
        startLine: 1,
        endLine: 5,
        raw: '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |',
        table: {
          headers: ['A', 'B'],
          alignments: ['left', 'left'],
          rows: [
            ['1', '2'],
            ['3', '4'],
          ],
          freezeCols: 1,
        },
      },
      {
        onSave: (md) => saved.push(md),
        onCancel: () => {},
        onCopyTsv: () => {},
      },
      { row: 0, col: 0 }
    );

    const headerHandles = blockEl.querySelectorAll('thead th .sb-col-resize-handle');
    const bodyHandles = blockEl.querySelectorAll('tbody td .sb-col-resize-handle');
    assert.equal(headerHandles.length, 2, 'only header cells should contain resize handle DOM nodes');
    assert.equal(bodyHandles.length, 0, 'body cells must not allocate per-cell resize handles');

    const tbody = blockEl.querySelector('tbody')!;
    const originalRow0 = tbody.children[0];
    const originalRow1 = tbody.children[1];

    // Open row 0 context menu and click Insert Below.
    const rowHandleBtn = blockEl.querySelector('.sb-row-handle-btn')!;
    rowHandleBtn.dispatchEvent({ type: 'click', target: rowHandleBtn, stopPropagation() {} } as any);
    const insertBelowBtn = blockEl.querySelector('button[data-menu-act="row-insert-below"]')!;
    assert.ok(insertBelowBtn, 'row context menu should render Insert Below');
    const ctxMenu = blockEl.querySelector('.sb-table-ctx-menu')!;
    ctxMenu.dispatchEvent({ type: 'click', target: insertBelowBtn, stopPropagation() {} } as any);

    assert.equal(tbody.children.length, 3);
    assert.equal(tbody.children[0], originalRow0, 'existing row 0 DOM node must be preserved');
    assert.equal(tbody.children[2], originalRow1, 'existing row 1 DOM node must be preserved and shifted');
    assert.equal((tbody.children[2] as any).dataset.rowIdx, '2');
    assert.equal((tbody.children[2].querySelector('.sb-cell-editable') as any).dataset.row, '2');

    // Fill the newly inserted row so pruneBlankTableRows keeps it on commit.
    const insertedCell = tbody.children[1].querySelector('.sb-cell-editable')!;
    insertedCell.textContent = 'mid';
    handle.commit();

    assert.equal(saved.length, 1);
    assert.ok(saved[0].includes('| mid |  |') || saved[0].includes('| mid |'));
  });
});

