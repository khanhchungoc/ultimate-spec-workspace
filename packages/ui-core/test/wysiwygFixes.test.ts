import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToMarkdown } from '../src/markdown/richSerializer.ts';
import { isBlockMarkerPrefix } from '../src/markdown/syntaxTransform.ts';
import {
  convertTypedTaskMarkerInListItem,
  detectLiveMarkdownTrigger,
  handleEditorFormattingShortcut,
} from '../src/ui/richEditHelpers.ts';
import { createActionBar } from '../src/ui/actionBar.ts';
import { createFloatingToolbar, mountVisualBlockEditor } from '../src/ui/blockEditor.ts';
import { createFrontmatterTable } from '../src/ui/frontmatterTable.ts';
import { mountTableEditor } from '../src/ui/tableEditor.ts';
import { createDocumentHistory } from '../src/ui/documentHistory.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';

class MiniNode {
  nodeType: number;
  tagName: string;
  textContentValue = '';
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  tabIndex = 0;
  type = '';
  checked = false;
  value = '';
  contentEditable = 'inherit';
  listeners = new Map<string, Array<{ fn: (e: any) => void; capture: boolean }>>();
  ownerDocument: MiniDoc;
  private classes = new Set<string>();

  constructor(nodeType: number, tagName: string, ownerDocument: MiniDoc) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
  }

  get parentElement(): MiniNode | null {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get children(): MiniNode[] {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }

  get firstElementChild(): MiniNode | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): MiniNode | null {
    const ch = this.children;
    return ch[ch.length - 1] ?? null;
  }

  get previousSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
  }

  get nextSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx < this.parentNode.childNodes.length - 1
      ? this.parentNode.childNodes[idx + 1]
      : null;
  }

  get isConnected(): boolean {
    let cur: MiniNode | null = this;
    while (cur) {
      if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }

  classList = {
    add: (...names: string[]) => names.forEach((n) => this.classes.add(n)),
    remove: (...names: string[]) => names.forEach((n) => this.classes.delete(n)),
    toggle: (name: string, force?: boolean) => {
      const next = force ?? !this.classes.has(name);
      if (next) this.classes.add(name);
      else this.classes.delete(name);
      return next;
    },
    contains: (name: string) => this.classes.has(name),
  };

  get textContent(): string {
    if (this.nodeType === 3) return this.textContentValue;
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(v: string) {
    if (this.nodeType === 3) {
      this.textContentValue = String(v ?? '');
      return;
    }
    this.childNodes = [];
    if (v) {
      this.appendChild(this.ownerDocument.createTextNode(v));
    }
  }

  get innerHTML(): string {
    return this.textContent;
  }

  set innerHTML(html: string) {
    this.childNodes = [];
    if (!html) return;
    // Minimal HTML parser for test fragments (buttons, spans, tags, text)
    const stack: MiniNode[] = [this];
    const tokenRe = /(<\/?[a-zA-Z0-9-]+(?:\s+[^>]*)?>)|([^<]+)/g;
    const voidTags = new Set(['br', 'img', 'hr', 'input']);
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(html)) !== null) {
      const [, tagToken, textToken] = m;
      const top = stack[stack.length - 1];
      if (textToken !== undefined) {
        const decoded = textToken
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&');
        top.appendChild(this.ownerDocument.createTextNode(decoded));
        continue;
      }
      if (tagToken.startsWith('</')) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const selfClosing = tagToken.endsWith('/>');
      const inner = tagToken.slice(1, selfClosing ? -2 : -1).trim();
      const spaceIdx = inner.search(/\s/);
      const tagName = (spaceIdx === -1 ? inner : inner.slice(0, spaceIdx)).toLowerCase();
      const attrPart = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
      const el = this.ownerDocument.createElement(tagName);
      const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)"|='([^']*)')?/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrPart)) !== null) {
        const key = am[1];
        const val = am[2] ?? am[3] ?? '';
        el.setAttribute(key, val);
      }
      top.appendChild(el);
      if (!selfClosing && !voidTags.has(tagName)) {
        stack.push(el);
      }
    }
  }

  getAttribute(name: string): string | null {
    if (name === 'class') return this.className || null;
    if (name === 'type' && this.type) return this.type;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      if (camel in this.dataset) return this.dataset[camel];
    }
    return name in this.attrs ? this.attrs[name] : null;
  }

  setAttribute(name: string, val: string): void {
    this.attrs[name] = val;
    if (name === 'class') this.className = val;
    if (name === 'type') this.type = val;
    if (name === 'contenteditable') this.contentEditable = val;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = val;
    }
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
    if (name === 'contenteditable') this.contentEditable = 'inherit';
  }

  append(...nodes: Array<MiniNode | string>): void {
    for (const n of nodes) {
      this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n);
    }
  }

  appendChild(child: MiniNode): MiniNode {
    if (child.nodeType === 11) {
      for (const k of [...child.childNodes]) this.appendChild(k);
      return child;
    }
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: MiniNode, ref: MiniNode | null): MiniNode {
    if (!ref) return this.appendChild(child);
    if (child.nodeType === 11) {
      for (const k of [...child.childNodes]) this.insertBefore(k, ref);
      return child;
    }
    child.parentNode?.removeChild(child);
    const idx = this.childNodes.indexOf(ref);
    child.parentNode = this;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild(child: MiniNode): MiniNode {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  replaceWith(next: MiniNode): void {
    if (!this.parentNode) return;
    this.parentNode.insertBefore(next, this);
    this.parentNode.removeChild(this);
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  cloneNode(deep = false): MiniNode {
    const copy = this.nodeType === 3
      ? this.ownerDocument.createTextNode(this.textContentValue)
      : this.ownerDocument.createElement(this.tagName.toLowerCase());
    copy.attrs = { ...this.attrs };
    copy.dataset = { ...this.dataset };
    copy.className = this.className;
    copy.type = this.type;
    copy.checked = this.checked;
    if (deep) {
      for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    }
    return copy;
  }

  contains(other: MiniNode | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const s = part.trim();
      if (!s) return false;
      if (s.includes(' ')) {
        const parts = s.trim().split(/\s+/);
        if (!this.matches(parts[parts.length - 1])) return false;
        let cur: MiniNode | null = this.parentElement;
        for (let i = parts.length - 2; i >= 0; i--) {
          while (cur && !cur.matches(parts[i])) {
            cur = cur.parentElement;
          }
          if (!cur) return false;
          cur = cur.parentElement;
        }
        return true;
      }
      if (s === 'button:not([type="submit"])') return this.tagName === 'BUTTON' && this.type !== 'submit';
      let rest = s;
      const tagMatch = rest.match(/^([a-zA-Z0-9-]+)/);
      if (tagMatch) {
        if (this.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
        rest = rest.slice(tagMatch[1].length);
      }
      const tokenRe = /(\.[a-zA-Z0-9_-]+|#[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_-]+(?:="[^"]*")?\])/g;
      let tm: RegExpExecArray | null;
      while ((tm = tokenRe.exec(rest)) !== null) {
        const tok = tm[1];
        if (tok.startsWith('.')) {
          if (!this.classes.has(tok.slice(1))) return false;
        } else if (tok.startsWith('#')) {
          if (this.attrs.id !== tok.slice(1)) return false;
        } else {
          const am = tok.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
          if (!am) return false;
          const actual = this.getAttribute(am[1]);
          if (am[2] === undefined ? actual === null : actual !== am[2]) return false;
        }
      }
      return true;
    });
  }

  closest(selector: string): MiniNode | null {
    let cur: MiniNode | null = this;
    while (cur) {
      if (cur.nodeType === 1 && cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): MiniNode[] {
    const out: MiniNode[] = [];
    const walk = (n: MiniNode) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 1) {
          if (c.matches(selector)) out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): MiniNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type: string, fn: (e: any) => void, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture: Boolean(capture) });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (e: any) => void, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item.fn !== fn || item.capture !== Boolean(capture))
    );
  }

  dispatchEvent(ev: any): boolean {
    ev.target ??= this;
    const path: MiniNode[] = [];
    let cur: MiniNode | null = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    for (const node of [...path].reverse()) {
      for (const l of node.listeners.get(ev.type) ?? []) {
        if (l.capture && !ev._stopped) {
          ev.currentTarget = node;
          l.fn(ev);
        }
      }
    }
    for (const node of path) {
      for (const l of node.listeners.get(ev.type) ?? []) {
        if (!l.capture && !ev._stopped) {
          ev.currentTarget = node;
          l.fn(ev);
        }
      }
      if (ev._stopped) break;
    }
    return !ev.defaultPrevented;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 124, left: 100, right: 300, width: 200, height: 24 };
  }

  scrollIntoView(): void {}
}

class MiniRange {
  startContainer: MiniNode;
  startOffset: number;
  endContainer: MiniNode;
  endOffset: number;

  constructor(doc: MiniDoc) {
    this.startContainer = doc.body;
    this.startOffset = 0;
    this.endContainer = doc.body;
    this.endOffset = 0;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): MiniNode {
    let cur: MiniNode | null = this.startContainer;
    while (cur) {
      if (cur.contains(this.endContainer)) return cur;
      cur = cur.parentNode;
    }
    return this.startContainer;
  }

  setStart(node: MiniNode, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: MiniNode, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartAfter(node: MiniNode): void {
    const p = node.parentNode!;
    this.setStart(p, p.childNodes.indexOf(node) + 1);
  }

  selectNodeContents(node: MiniNode): void {
    this.startContainer = node;
    this.startOffset = 0;
    this.endContainer = node;
    this.endOffset = node.nodeType === 3 ? node.textContent.length : node.childNodes.length;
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

  cloneRange(): MiniRange {
    const r = new MiniRange(this.startContainer.ownerDocument);
    r.startContainer = this.startContainer;
    r.startOffset = this.startOffset;
    r.endContainer = this.endContainer;
    r.endOffset = this.endOffset;
    return r;
  }

  deleteContents(): void {}

  cloneContents(): MiniNode {
    const frag = this.startContainer.ownerDocument.createDocumentFragment();
    if (this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      const slice = this.startContainer.textContent.slice(this.startOffset, this.endOffset);
      if (slice) frag.appendChild(this.startContainer.ownerDocument.createTextNode(slice));
      return frag;
    }
    // Walk text nodes inside common ancestor
    const root = this.commonAncestorContainer;
    if (this.startContainer === root && this.endContainer.nodeType === 3) {
      const slice = this.endContainer.textContent.slice(0, this.endOffset);
      if (slice) frag.appendChild(this.startContainer.ownerDocument.createTextNode(slice));
      return frag;
    }
    if (this.startContainer.nodeType === 3 && this.endContainer === root) {
      const slice = this.startContainer.textContent.slice(this.startOffset);
      if (slice) frag.appendChild(this.startContainer.ownerDocument.createTextNode(slice));
      return frag;
    }
    return frag;
  }

  extractContents(): MiniNode {
    const frag = this.cloneContents();
    if (this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      const full = this.startContainer.textContent;
      this.startContainer.textContent = full.slice(0, this.startOffset) + full.slice(this.endOffset);
    }
    return frag;
  }

  insertNode(node: MiniNode): void {
    if (this.startContainer.nodeType === 3) {
      const parent = this.startContainer.parentNode!;
      const text = this.startContainer.textContent;
      const before = this.startContainer.ownerDocument.createTextNode(text.slice(0, this.startOffset));
      const after = this.startContainer.ownerDocument.createTextNode(text.slice(this.startOffset));
      parent.insertBefore(before, this.startContainer);
      parent.insertBefore(node, this.startContainer);
      parent.insertBefore(after, this.startContainer);
      parent.removeChild(this.startContainer);
    } else {
      this.startContainer.insertBefore(node, this.startContainer.childNodes[this.startOffset] ?? null);
    }
  }

  toString(): string {
    return this.cloneContents().textContent;
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 120, left: 100, right: 160, width: 60, height: 20 };
  }
}

class MiniDoc {
  documentElement: MiniNode;
  body: MiniNode;
  activeElement: MiniNode | null = null;

  constructor() {
    this.documentElement = new MiniNode(1, 'HTML', this);
    this.body = new MiniNode(1, 'BODY', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MiniNode {
    return new MiniNode(1, tag.toUpperCase(), this);
  }

  createTextNode(text: string): MiniNode {
    const n = new MiniNode(3, '#text', this);
    n.textContentValue = text;
    return n;
  }

  createDocumentFragment(): MiniNode {
    return new MiniNode(11, '#fragment', this);
  }

  createRange(): MiniRange {
    return new MiniRange(this);
  }

  querySelectorAll(sel: string): MiniNode[] {
    return this.body.querySelectorAll(sel);
  }

  querySelector(sel: string): MiniNode | null {
    return this.body.querySelector(sel);
  }

  addEventListener(type: string, fn: (e: any) => void, capture = false): void {
    this.documentElement.addEventListener(type, fn, capture);
  }

  removeEventListener(type: string, fn: (e: any) => void, capture = false): void {
    this.documentElement.removeEventListener(type, fn, capture);
  }
}

function makeEvent(type: string, props: Record<string, any> = {}) {
  const ev: any = {
    type,
    defaultPrevented: false,
    _stopped: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
    stopPropagation() {
      ev._stopped = true;
    },
    ...props,
  };
  return ev;
}

function withMiniDom<T>(fn: (doc: MiniDoc, sel: { range: MiniRange | null; addRange: (r: MiniRange) => void; removeAllRanges: () => void; getRangeAt: (i: number) => MiniRange; rangeCount: number; isCollapsed: boolean; anchorNode: MiniNode | null; anchorOffset: number }) => T): T {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = (globalThis as any).Element;
  const prevNode = (globalThis as any).Node;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevGetComputedStyle = (globalThis as any).getComputedStyle;

  const doc = new MiniDoc();
  const selState: any = {
    range: null as MiniRange | null,
    get rangeCount() {
      return selState.range ? 1 : 0;
    },
    get isCollapsed() {
      return !selState.range || selState.range.collapsed;
    },
    get anchorNode() {
      return selState.range?.startContainer ?? null;
    },
    get anchorOffset() {
      return selState.range?.startOffset ?? 0;
    },
    removeAllRanges() {
      selState.range = null;
    },
    addRange(r: MiniRange) {
      selState.range = r;
    },
    getRangeAt() {
      return selState.range;
    },
  };

  (globalThis as any).document = doc;
  (globalThis as any).Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  (globalThis as any).Element = MiniNode;
  (globalThis as any).window = {
    innerWidth: 1024,
    innerHeight: 768,
    getSelection: () => selState,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as any).requestAnimationFrame = () => 1;
  (globalThis as any).cancelAnimationFrame = () => {};
  (globalThis as any).getComputedStyle = () => ({ direction: 'ltr' });

  try {
    return fn(doc, selState);
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).Element = prevElement;
    (globalThis as any).Node = prevNode;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    (globalThis as any).getComputedStyle = prevGetComputedStyle;
  }
}

test('htmlToMarkdown preserves line breaks for nested div/p in paragraph and breaks out --- and ``` from blockquote', () => {
  withMiniDom((doc) => {
    const pWrap = doc.createElement('div');
    const p = doc.createElement('p');
    p.appendChild(doc.createTextNode('Line1'));
    const div = doc.createElement('div');
    div.appendChild(doc.createTextNode('Line2'));
    p.appendChild(div);
    pWrap.appendChild(p);
    assert.equal(htmlToMarkdown(pWrap as any, 'paragraph'), 'Line1\nLine2');

    const bqWrap = doc.createElement('div');
    const bq = doc.createElement('blockquote');
    bq.appendChild(doc.createTextNode('Quoted line'));
    bq.appendChild(doc.createElement('br'));
    bq.appendChild(doc.createTextNode('---'));
    bqWrap.appendChild(bq);
    assert.equal(htmlToMarkdown(bqWrap as any, 'blockquote'), '> Quoted line\n\n---');

    const bqCodeWrap = doc.createElement('div');
    const bqCode = doc.createElement('blockquote');
    bqCode.appendChild(doc.createTextNode('Quoted'));
    bqCode.appendChild(doc.createElement('br'));
    bqCode.appendChild(doc.createTextNode('```ts'));
    bqCode.appendChild(doc.createElement('br'));
    bqCode.appendChild(doc.createTextNode('const x = 1;'));
    bqCode.appendChild(doc.createElement('br'));
    bqCode.appendChild(doc.createTextNode('```'));
    bqCodeWrap.appendChild(bqCode);
    assert.equal(
      htmlToMarkdown(bqCodeWrap as any, 'blockquote'),
      '> Quoted\n\n```ts\nconst x = 1;\n```'
    );
  });
});

test('detectLiveMarkdownTrigger and isBlockMarkerPrefix support all live Markdown shortcuts', () => {
  assert.equal(detectLiveMarkdownTrigger('# ')?.kind, 'heading');
  assert.equal((detectLiveMarkdownTrigger('## ') as any)?.depth, 2);
  assert.equal(detectLiveMarkdownTrigger('- ')?.kind, 'bulletList');
  assert.equal(detectLiveMarkdownTrigger('1. ')?.kind, 'orderedList');
  assert.equal(detectLiveMarkdownTrigger('- [ ] ')?.kind, 'taskList');
  assert.equal((detectLiveMarkdownTrigger('- [x] ') as any)?.checked, true);
  assert.equal(detectLiveMarkdownTrigger('> ')?.kind, 'blockquote');
  assert.equal(detectLiveMarkdownTrigger('---')?.kind, 'thematicBreak');
  assert.equal(detectLiveMarkdownTrigger('```')?.kind, 'code');
  assert.equal(detectLiveMarkdownTrigger('plain text'), null);

  assert.equal(isBlockMarkerPrefix('-'), true);
  assert.equal(isBlockMarkerPrefix('--'), true);
  assert.equal(isBlockMarkerPrefix('---'), false);
  assert.equal(isBlockMarkerPrefix('`'), true);
  assert.equal(isBlockMarkerPrefix('``'), true);
  assert.equal(isBlockMarkerPrefix('```'), false);
});

test('convertTypedTaskMarkerInListItem converts [ ] inside bullet li into checkbox task', () => {
  withMiniDom((doc, sel) => {
    const ul = doc.createElement('ul');
    const li = doc.createElement('li');
    const txt = doc.createTextNode('[ ] Buy milk');
    li.appendChild(txt);
    ul.appendChild(li);
    doc.body.appendChild(ul);

    const range = doc.createRange();
    range.setStart(txt, 4);
    range.collapse(true);
    sel.addRange(range);

    assert.equal(convertTypedTaskMarkerInListItem(ul as any), true);
    assert.ok(li.querySelector('input[type="checkbox"]'));
    assert.equal(li.textContent.trim(), 'Buy milk');
  });
});

test('floating toolbar mousedown prevents editor blur so inline format click applies reliably', () => {
  withMiniDom((doc) => {
    const formatted: string[] = [];
    const bar = createActionBar(doc.body as any, {
      onInlineFormat: (cmd) => formatted.push(cmd),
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

    bar.openAtRect(
      { top: 100, bottom: 120, left: 100, right: 200, width: 100, height: 20 } as any,
      { mode: 'selection', target: 'prose' }
    );

    const boldBtn = bar.element.querySelector('[data-act-id="fmt:bold"]') as unknown as MiniNode;
    assert.ok(boldBtn);
    const mdEv = makeEvent('mousedown', { target: boldBtn });
    boldBtn.dispatchEvent(mdEv);
    assert.equal(mdEv.defaultPrevented, true);

    const surfaceMdEv = makeEvent('mousedown', { target: bar.element });
    (bar.element as unknown as MiniNode).dispatchEvent(surfaceMdEv);
    assert.equal(surfaceMdEv.defaultPrevented, true);

    for (const cmd of ['bold', 'italic', 'underline', 'strikethrough', 'code', 'link']) {
      const btn = bar.element.querySelector(`[data-act-id="fmt:${cmd}"]`) as unknown as MiniNode;
      assert.ok(btn, `missing fmt:${cmd} button`);
      btn.dispatchEvent(makeEvent('click', { target: btn }));
    }
    assert.deepEqual(formatted, ['bold', 'italic', 'underline', 'strikethrough', 'code', 'link']);

    const floating = createFloatingToolbar('<button data-fmt="bold">B</button>', doc.body as any);
    const flMd = makeEvent('mousedown', { target: floating });
    (floating as unknown as MiniNode).dispatchEvent(flMd);
    assert.equal(flMd.defaultPrevented, true);
  });
});

test('Ctrl+B stops propagation inside editable blocks and frontmatter inputs', () => {
  withMiniDom((doc) => {
    let boldCalls = 0;
    const ev = makeEvent('keydown', { key: 'b', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false });
    const handled = handleEditorFormattingShortcut(ev, {
      onFormat: (cmd) => {
        if (cmd === 'bold') boldCalls++;
      },
      onLink: () => {},
    });
    assert.equal(handled, true);
    assert.equal(boldCalls, 1);
    assert.equal(ev.defaultPrevented, true);
    assert.equal(ev._stopped, true);

    const fmTable = createFrontmatterTable({
      entries: [{ key: 'title', text: 'Spec' }],
      getText: () => '---\ntitle: Spec\n---',
      apply: () => {},
    }) as unknown as MiniNode;
    doc.body.appendChild(fmTable);
    const fmInput = fmTable.querySelector('[role="textbox"]');
    assert.ok(fmInput);
    const fmCtrlB = makeEvent('keydown', { key: 'b', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false });
    fmInput.dispatchEvent(fmCtrlB);
    assert.equal(fmCtrlB._stopped, true);

    // Blurring an unchanged cell keeps sibling cells connected (no 2-click edit bug).
    const multiTable = createFrontmatterTable({
      entries: [
        { key: 'status', text: 'Done' },
        { key: 'priority', text: 'Must' },
      ],
      getText: () => '---\nstatus: Done\npriority: Must\n---',
      apply: () => {},
    }) as unknown as MiniNode;
    doc.body.appendChild(multiTable);
    const values = multiTable.querySelectorAll('.sb-fm-crud-value');
    assert.equal(values.length, 2);
    const [statusVal, priorityVal] = values;
    statusVal.dispatchEvent(makeEvent('focus'));
    statusVal.dispatchEvent(makeEvent('blur'));
    assert.equal(priorityVal.isConnected, true);

    // Clicking the key <td> padding focuses the key textbox in one click.
    const firstKeyCell = multiTable.querySelector('td') as MiniNode;
    const firstKeyCode = firstKeyCell.querySelector('.sb-fm-crud-key') as MiniNode;
    let focusedKey = false;
    firstKeyCode.focus = () => {
      focusedKey = true;
    };
    firstKeyCell.dispatchEvent(makeEvent('click', { target: firstKeyCell }));
    assert.equal(focusedKey, true);
  });
});

test('mountVisualBlockEditor splits paragraph on Enter, inserts <br> on Shift+Enter, and tracks live undo snapshots', () => {
  withMiniDom((doc, sel) => {
    const history = createDocumentHistory();
    history.reset('Line1Line2');

    const blockEl = doc.createElement('div');
    const p = doc.createElement('p');
    const txt = doc.createTextNode('Line1Line2');
    p.appendChild(txt);
    blockEl.appendChild(p);
    doc.body.appendChild(blockEl);

    const splits: Array<{ before: string; after: string }> = [];
    const liveUpdates: string[] = [];
    const block = parseSpecBlocks('Line1Line2')[0];

    const handle = mountVisualBlockEditor(blockEl as any, block, {
      onSave: () => {},
      onCancel: () => {},
      onContentChange: (md) => {
        liveUpdates.push(md);
        history.push(md);
      },
      onSplitParagraph: (beforeMd, afterMd) => {
        splits.push({ before: beforeMd, after: afterMd });
        return true;
      },
    });

    // Shift+Enter inserts <br> and records live undo snapshot
    const rShift = doc.createRange();
    rShift.setStart(txt, 5);
    rShift.collapse(true);
    sel.addRange(rShift);
    p.dispatchEvent(makeEvent('keydown', { key: 'Enter', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false }));
    assert.ok(p.querySelector('br'));
    assert.equal(history.canUndo(), true);
    assert.equal(liveUpdates[liveUpdates.length - 1], 'Line1\nLine2');
    assert.equal(history.undo(), 'Line1Line2');

    // Reset to clean text node and test Enter split
    p.innerHTML = '';
    const txt2 = doc.createTextNode('Line1Line2');
    p.appendChild(txt2);
    const rEnter = doc.createRange();
    rEnter.setStart(txt2, 5);
    rEnter.collapse(true);
    sel.addRange(rEnter);
    const enterEv = makeEvent('keydown', { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
    p.dispatchEvent(enterEv);
    assert.equal(enterEv.defaultPrevented, true);
    assert.deepEqual(splits, [{ before: 'Line1', after: 'Line2' }]);

    handle.detach?.();
  });
});

test('mountVisualBlockEditor fires live Markdown trigger conversion and immediate undo on Ctrl+B', () => {
  withMiniDom((doc, sel) => {
    const history = createDocumentHistory();
    history.reset('hello');
    const prevExec = (doc as any).execCommand;
    (doc as any).execCommand = () => {
      const pNode = doc.querySelector('p');
      if (pNode) {
        pNode.innerHTML = '';
        const strong = doc.createElement('strong');
        strong.appendChild(doc.createTextNode('hello'));
        pNode.appendChild(strong);
      }
      return true;
    };

    try {
      const blockEl = doc.createElement('div');
      const p = doc.createElement('p');
      const txt = doc.createTextNode('hello');
      p.appendChild(txt);
      blockEl.appendChild(p);
      doc.body.appendChild(blockEl);

      const conversions: Array<{ md: string; kind: string }> = [];
      const block = parseSpecBlocks('hello')[0];
      const handle = mountVisualBlockEditor(blockEl as any, block, {
        onSave: () => {},
        onCancel: () => {},
        onContentChange: (md) => history.push(md),
        onLiveBlockConvert: (md, trigger) => {
          conversions.push({ md, kind: trigger.kind });
          return true;
        },
      });

      // Ctrl+B records bold immediately in undo stack before commit
      p.dispatchEvent(makeEvent('keydown', { key: 'b', ctrlKey: true, shiftKey: false, metaKey: false, altKey: false }));
      assert.equal(history.canUndo(), true);
      assert.equal(history.current(), '**hello**');
      assert.equal(history.undo(), 'hello');

      // Typing "## " triggers live heading conversion
      p.innerHTML = '';
      const hTxt = doc.createTextNode('## ');
      p.appendChild(hTxt);
      const r = doc.createRange();
      r.setStart(hTxt, 3);
      r.collapse(true);
      sel.addRange(r);
      p.dispatchEvent(makeEvent('input', {}));
      assert.deepEqual(conversions, [{ md: '## ', kind: 'heading' }]);

      handle.detach?.();
    } finally {
      (doc as any).execCommand = prevExec;
    }
  });
});

test('mountTableEditor activates cell editing immediately on Tab and Shift+Tab', () => {
  withMiniDom((doc) => {
    const md = '| A | B |\n| --- | --- |\n| 1 | 2 |';
    const block = parseSpecBlocks(md)[0];
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);

    const handle = mountTableEditor(
      blockEl as any,
      block,
      {
        onSave: () => {},
        onCancel: () => {},
        onCopyTsv: () => {},
      },
      { row: -1, col: 0 }
    );

    const wrap = blockEl.querySelector('.sb-table-editor')!;
    const cellA = blockEl.querySelector('.sb-cell-editable[data-row="-1"][data-col="0"]')!;
    const cellB = blockEl.querySelector('.sb-cell-editable[data-row="-1"][data-col="1"]')!;
    assert.equal(cellA.contentEditable, 'true');
    assert.equal(doc.activeElement, cellA);

    cellA.dispatchEvent(makeEvent('keydown', { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }));
    assert.equal(cellA.contentEditable, 'false');
    assert.equal(cellB.contentEditable, 'true');
    assert.equal(doc.activeElement, cellB);

    cellB.dispatchEvent(makeEvent('keydown', { key: 'Tab', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false }));
    assert.equal(cellB.contentEditable, 'false');
    assert.equal(cellA.contentEditable, 'true');
    assert.equal(doc.activeElement, cellA);

    // Tab from header col 1 into body row 0 col 0, then Tab to col 1, then Shift+Tab back to body row 0 col 0
    cellA.dispatchEvent(makeEvent('keydown', { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }));
    cellB.dispatchEvent(makeEvent('keydown', { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }));
    const body0 = blockEl.querySelector('.sb-cell-editable[data-row="0"][data-col="0"]')!;
    const body1 = blockEl.querySelector('.sb-cell-editable[data-row="0"][data-col="1"]')!;
    assert.equal(
      body0.contentEditable,
      'true',
      JSON.stringify(blockEl.querySelectorAll('.sb-cell-editable').map((c) => [c.dataset.row, c.dataset.col, c.contentEditable]))
    );
    body0.dispatchEvent(makeEvent('keydown', { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }));
    assert.equal(body1.contentEditable, 'true');
    body1.dispatchEvent(makeEvent('keydown', { key: 'Tab', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false }));
    assert.equal(body1.contentEditable, 'false');
    assert.equal(
      body0.contentEditable,
      'true',
      JSON.stringify(blockEl.querySelectorAll('.sb-cell-editable').map((c) => [c.dataset.row, c.dataset.col, c.contentEditable]))
    );

    void wrap;
    handle.cancel();
  });
});
