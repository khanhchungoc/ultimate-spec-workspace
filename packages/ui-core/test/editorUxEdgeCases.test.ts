import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFloatingToolbarPosition,
  mountVisualBlockEditor,
  openLinkPopover,
  positionFloatingToolbar,
} from '../src/ui/blockEditor.ts';
import { createActionBar } from '../src/ui/actionBar.ts';
import { createFrontmatterTable } from '../src/ui/frontmatterTable.ts';
import { mountTableEditor } from '../src/ui/tableEditor.ts';
import { createDocumentHistory } from '../src/ui/documentHistory.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';

class MockNode {
  nodeType: number;
  tagName: string;
  textContentValue = '';
  parentNode: MockNode | null = null;
  childNodes: MockNode[] = [];
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  tabIndex = 0;
  type = '';
  checked = false;
  private _taValue = '';
  get value(): string {
    return this._taValue;
  }
  set value(v: string) {
    this._taValue = String(v ?? '');
  }
  rows = 1;
  selectionStart = 0;
  selectionEnd = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  contentEditable = 'inherit';
  listeners = new Map<string, Array<{ fn: (e: any) => void; capture: boolean }>>();
  ownerDocument: MockDoc;
  private classes = new Set<string>();
  private rectOverride: { top: number; bottom: number; left: number; right: number; width: number; height: number } | null = null;

  constructor(nodeType: number, tagName: string, ownerDocument: MockDoc) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
  }

  get parentElement(): MockNode | null {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get children(): MockNode[] {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
  }

  get firstElementChild(): MockNode | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): MockNode | null {
    const ch = this.children;
    return ch[ch.length - 1] ?? null;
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

  get isConnected(): boolean {
    let cur: MockNode | null = this;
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
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (v) {
      this.appendChild(this.ownerDocument.createTextNode(v));
    }
  }

  get innerHTML(): string {
    return this.textContent;
  }

  set innerHTML(html: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (!html) return;
    const stack: MockNode[] = [this];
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

  append(...nodes: Array<MockNode | string>): void {
    for (const n of nodes) {
      this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n);
    }
  }

  appendChild(child: MockNode): MockNode {
    if (child.nodeType === 11) {
      for (const k of [...child.childNodes]) this.appendChild(k);
      return child;
    }
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: MockNode, ref: MockNode | null): MockNode {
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

  removeChild(child: MockNode): MockNode {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  replaceChildren(...nodes: Array<MockNode | string>): void {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  cloneNode(deep = false): MockNode {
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

  contains(other: MockNode | null): boolean {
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
        let cur: MockNode | null = this.parentElement;
        for (let i = parts.length - 2; i >= 0; i--) {
          while (cur && !cur.matches(parts[i])) {
            cur = cur.parentElement;
          }
          if (!cur) return false;
          cur = cur.parentElement;
        }
        return true;
      }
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

  closest(selector: string): MockNode | null {
    let cur: MockNode | null = this;
    while (cur) {
      if (cur.nodeType === 1 && cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): MockNode[] {
    const out: MockNode[] = [];
    const walk = (n: MockNode) => {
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

  querySelector(selector: string): MockNode | null {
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
    if (ev.target == null) {
      try {
        Object.defineProperty(ev, 'target', { value: this, configurable: true, writable: true });
      } catch {
        // ignore
      }
    }
    const setCurrentTarget = (node: MockNode) => {
      try {
        Object.defineProperty(ev, 'currentTarget', { value: node, configurable: true, writable: true });
      } catch {
        // ignore
      }
    };
    const path: MockNode[] = [];
    let cur: MockNode | null = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    for (const node of [...path].reverse()) {
      for (const l of node.listeners.get(ev.type) ?? []) {
        if (l.capture && !ev._stopped) {
          setCurrentTarget(node);
          l.fn(ev);
        }
      }
    }
    for (const node of path) {
      for (const l of node.listeners.get(ev.type) ?? []) {
        if (!l.capture && !ev._stopped) {
          setCurrentTarget(node);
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

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  setRect(rect: { top: number; bottom: number; left: number; right: number; width: number; height: number }) {
    this.rectOverride = rect;
  }

  getBoundingClientRect() {
    return (
      this.rectOverride ?? { top: 100, bottom: 124, left: 100, right: 300, width: 200, height: 24 }
    );
  }

  scrollIntoView(): void {}
}

class MockRange {
  startContainer: MockNode;
  startOffset: number;
  endContainer: MockNode;
  endOffset: number;

  constructor(doc: MockDoc) {
    this.startContainer = doc.body;
    this.startOffset = 0;
    this.endContainer = doc.body;
    this.endOffset = 0;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): MockNode {
    let cur: MockNode | null = this.startContainer;
    while (cur) {
      if (cur.contains(this.endContainer)) return cur;
      cur = cur.parentNode;
    }
    return this.startContainer;
  }

  setStart(node: MockNode, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: MockNode, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  selectNodeContents(node: MockNode): void {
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

  cloneRange(): MockRange {
    const r = new MockRange(this.startContainer.ownerDocument);
    r.startContainer = this.startContainer;
    r.startOffset = this.startOffset;
    r.endContainer = this.endContainer;
    r.endOffset = this.endOffset;
    return r;
  }

  toString(): string {
    return '';
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 120, left: 100, right: 160, width: 60, height: 20 };
  }
}

class MockDoc {
  documentElement: MockNode;
  body: MockNode;
  activeElement: MockNode | null = null;

  constructor() {
    this.documentElement = new MockNode(1, 'HTML', this);
    this.body = new MockNode(1, 'BODY', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MockNode {
    return new MockNode(1, tag.toUpperCase(), this);
  }

  createTextNode(text: string): MockNode {
    const n = new MockNode(3, '#text', this);
    n.textContentValue = text;
    return n;
  }

  createDocumentFragment(): MockNode {
    return new MockNode(11, '#fragment', this);
  }

  createRange(): MockRange {
    return new MockRange(this);
  }

  querySelectorAll(sel: string): MockNode[] {
    return this.body.querySelectorAll(sel);
  }

  querySelector(sel: string): MockNode | null {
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

function withMockDom<T>(
  fn: (
    doc: MockDoc,
    sel: any,
    setComputedStyle: (fn: (el: MockNode) => Record<string, string>) => void
  ) => T,
  viewport = { width: 1024, height: 768 }
): T {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = (globalThis as any).Element;
  const prevTa = (globalThis as any).HTMLTextAreaElement;
  const prevNode = (globalThis as any).Node;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevGetComputedStyle = (globalThis as any).getComputedStyle;

  const doc = new MockDoc();
  let styleResolver: (el: MockNode) => Record<string, string> = () => ({ direction: 'ltr', opacity: '1' });
  const selState: any = {
    range: null as MockRange | null,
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
    addRange(r: MockRange) {
      selState.range = r;
    },
    getRangeAt() {
      return selState.range;
    },
  };

  (globalThis as any).document = doc;
  (globalThis as any).Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  (globalThis as any).Element = MockNode;
  (globalThis as any).HTMLTextAreaElement = class {
    get value() {
      return (this as any)._taValue ?? '';
    }
    set value(v: string) {
      (this as any)._taValue = String(v ?? '');
    }
  };
  (globalThis as any).window = {
    innerWidth: viewport.width,
    innerHeight: viewport.height,
    getSelection: () => selState,
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
  };
  (globalThis as any).requestAnimationFrame = () => 1;
  (globalThis as any).cancelAnimationFrame = () => {};
  (globalThis as any).getComputedStyle = (el: MockNode) => styleResolver(el);

  try {
    return fn(doc, selState, (next) => {
      styleResolver = next;
    });
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).Element = prevElement;
    (globalThis as any).HTMLTextAreaElement = prevTa;
    (globalThis as any).Node = prevNode;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    (globalThis as any).getComputedStyle = prevGetComputedStyle;
  }
}

test('openLinkPopover mounts inside open <dialog> and flips/clamps above when near bottom of viewport', () => {
  withMockDom(
    (doc) => {
      const root = doc.createElement('div');
      root.className = 'sb-root';
      const dialog = doc.createElement('dialog');
      dialog.setAttribute('open', '');
      const toolbar = doc.createElement('div');
      const btn = doc.createElement('button');
      btn.setRect({ top: 350, bottom: 374, left: 100, right: 140, width: 40, height: 24 });
      const editable = doc.createElement('div');
      editable.contentEditable = 'true';

      toolbar.appendChild(btn);
      dialog.append(toolbar, editable);
      root.appendChild(dialog);
      doc.body.appendChild(root);

      // Simulate viewport height 400 where opening below (380 + popH=52) would clip past 400 - 8 = 392.
      openLinkPopover(btn as any, editable as any, toolbar as any);

      const pop = dialog.querySelector('.sb-link-popover') as MockNode | null;
      assert.ok(pop, 'popover must be mounted inside dialog[open] top layer');
      assert.equal(pop.parentElement, dialog);

      // Above position: 350 - 52 - 6 = 292 (does not overlap bottom 400 - 52 - 8 = 340)
      const topPx = Number.parseInt(pop.style.top, 10);
      assert.ok(topPx <= 340, `expected popover top (${topPx}) clamped within viewport`);
      assert.ok(topPx < 350, `expected popover top (${topPx}) to flip above anchor top 350`);

      // Calling again toggles it closed cleanly even when mounted on dialog
      openLinkPopover(btn as any, editable as any, toolbar as any);
      assert.equal(dialog.querySelector('.sb-link-popover'), null);
    },
    { width: 800, height: 400 }
  );
});

test('openLinkPopover clamps inside [8, window.innerHeight - popH - 8] when neither above nor below fits', () => {
  withMockDom(
    (doc) => {
      const root = doc.createElement('div');
      root.className = 'sb-root';
      const toolbar = doc.createElement('div');
      const btn = doc.createElement('button');
      btn.setRect({ top: 40, bottom: 84, left: 50, right: 90, width: 40, height: 44 });
      const editable = doc.createElement('div');
      toolbar.appendChild(btn);
      root.append(toolbar, editable);
      doc.body.appendChild(root);

      openLinkPopover(btn as any, editable as any, toolbar as any);
      const pop = root.querySelector('.sb-link-popover') as MockNode | null;
      assert.ok(pop);
      assert.equal(pop.parentElement, root);
      // Fallback popHeight is 52, viewport height 100 => maxTop = 100 - 52 - 8 = 40
      const topPx = Number.parseInt(pop.style.top, 10);
      assert.ok(topPx >= 8 && topPx <= 40, `expected top (${topPx}) clamped to [8, 40]`);
    },
    { width: 800, height: 100 }
  );
});

test('positionFloatingToolbar and ActionBar positionFloatingBox flip below sticky toolbar and visible breadcrumbs', () => {
  withMockDom((doc, _sel, setComputedStyle) => {
    const root = doc.createElement('div');
    root.className = 'sb-root';

    const stickyToolbar = doc.createElement('div');
    stickyToolbar.className = 'sb-toolbar';
    stickyToolbar.setRect({ top: 0, bottom: 44, left: 0, right: 1024, width: 1024, height: 44 });

    const breadcrumbs = doc.createElement('nav');
    breadcrumbs.className = 'sb-heading-breadcrumbs';
    breadcrumbs.setRect({ top: 44, bottom: 74, left: 0, right: 1024, width: 1024, height: 30 });

    const blockEl = doc.createElement('p');
    // Selection top at 105: above = 105 - 34 - 8 = 63, which overlaps breadcrumbs bottom (74)!
    blockEl.setRect({ top: 105, bottom: 129, left: 200, right: 400, width: 200, height: 24 });

    root.append(stickyToolbar, breadcrumbs, blockEl);
    doc.body.appendChild(root);

    const floatingBar = doc.createElement('div');
    floatingBar.className = 'sb-floating-bar';
    floatingBar.offsetWidth = 320;
    floatingBar.offsetHeight = 34;
    root.appendChild(floatingBar);

    positionFloatingToolbar(floatingBar as any, blockEl as any);
    // Must flip below 129 + 8 = 137 because 63 < 74 + 8 (82)
    assert.equal(floatingBar.style.top, '137px');

    // ActionBar must also flip below when breadcrumbs are visible
    const actionBar = createActionBar(root as any, {
      onInlineFormat: () => {},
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
    (actionBar.element as unknown as MockNode).offsetWidth = 260;
    (actionBar.element as unknown as MockNode).offsetHeight = 38;

    actionBar.openAtRect(
      { top: 105, bottom: 129, left: 200, right: 400, width: 200, height: 24 } as any,
      { mode: 'selection', target: 'prose', anchorEl: blockEl as any }
    );
    assert.equal((actionBar.element as unknown as MockNode).style.top, '137px');

    // When breadcrumbs have opacity: 0, sticky bottom is just .sb-toolbar (44 + 8 = 52)
    setComputedStyle((el) =>
      el === breadcrumbs ? { direction: 'ltr', opacity: '0' } : { direction: 'ltr', opacity: '1' }
    );
    positionFloatingToolbar(floatingBar as any, blockEl as any);
    // 105 - 34 - 8 = 63 >= 52 => stays above!
    assert.equal(floatingBar.style.top, '63px');

    // computeFloatingToolbarPosition backwards-compatible floor check when flipped above sticky bottom
    const pushedBelowSticky = computeFloatingToolbarPosition(
      { top: 10, bottom: 30, left: 200, width: 100 },
      { width: 200, height: 34 },
      { width: 1024, height: 768 },
      82
    );
    assert.equal(pushedBelowSticky.flipped, true);
    assert.equal(pushedBelowSticky.top, 82);

    actionBar.destroy();
  });
});

test('code textarea Tab indents with two spaces and Shift+Tab outdents without blurring', () => {
  withMockDom((doc) => {
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);
    const liveChanges: string[] = [];
    const block = parseSpecBlocks('```ts\nconst a = 1;\n```')[0];

    const handle = mountVisualBlockEditor(blockEl as any, block, {
      onSave: () => {},
      onCancel: () => {},
      onContentChange: (md) => liveChanges.push(md),
    });

    const ta = blockEl.querySelector('.sb-code-edit-textarea') as MockNode;
    assert.ok(ta);
    ta.setSelectionRange(0, 0);

    const tabEv = makeEvent('keydown', {
      key: 'Tab',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
    });
    ta.dispatchEvent(tabEv);

    assert.equal(tabEv.defaultPrevented, true);
    assert.equal(ta.value, '  const a = 1;');
    assert.equal(ta.selectionStart, 2);
    assert.equal(ta.selectionEnd, 2);
    assert.equal(doc.activeElement, ta);
    assert.equal(liveChanges[liveChanges.length - 1], '```ts\n  const a = 1;\n```');

    const shiftTabEv = makeEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
    });
    ta.dispatchEvent(shiftTabEv);

    assert.equal(shiftTabEv.defaultPrevented, true);
    assert.equal(ta.value, 'const a = 1;');
    assert.equal(ta.selectionStart, 0);
    assert.equal(ta.selectionEnd, 0);

    handle.cancel();
  });
});

test('native historyUndo and historyRedo input events do not push duplicate entries into docHistory', () => {
  withMockDom((doc) => {
    const history = createDocumentHistory();
    history.reset('initial');

    const blockEl = doc.createElement('div');
    const p = doc.createElement('p');
    p.textContent = 'initial';
    blockEl.appendChild(p);
    doc.body.appendChild(blockEl);

    const dirtyStates: boolean[] = [];
    const block = parseSpecBlocks('initial')[0];
    const handle = mountVisualBlockEditor(blockEl as any, block, {
      onSave: () => {},
      onCancel: () => {},
      onDirtyChange: (d) => dirtyStates.push(d),
      onContentChange: (md, meta) => history.push(md, meta),
    });

    // Normal edit pushes to docHistory
    p.textContent = 'edited';
    p.dispatchEvent(makeEvent('input', { inputType: 'insertText' }));
    assert.equal(history.total(), 2);
    assert.equal(history.current(), 'edited');

    // Native browser undo fires inputType: 'historyUndo' — must NOT push 'initial' as a forward entry
    p.textContent = 'initial';
    p.dispatchEvent(makeEvent('input', { inputType: 'historyUndo' }));
    assert.equal(history.total(), 2);
    assert.equal(history.current(), 'edited');
    assert.equal(dirtyStates[dirtyStates.length - 1], false);

    // Same for code textarea
    const codeEl = doc.createElement('div');
    doc.body.appendChild(codeEl);
    const codeHistory = createDocumentHistory();
    codeHistory.reset('```js\n1\n```');
    const codeBlock = parseSpecBlocks('```js\n1\n```')[0];
    const codeHandle = mountVisualBlockEditor(codeEl as any, codeBlock, {
      onSave: () => {},
      onCancel: () => {},
      onContentChange: (md, meta) => codeHistory.push(md, meta),
    });
    const ta = codeEl.querySelector('.sb-code-edit-textarea') as MockNode;
    ta.value = '12';
    ta.dispatchEvent(makeEvent('input', { inputType: 'insertText' }));
    assert.equal(codeHistory.total(), 2);

    ta.value = '1';
    ta.dispatchEvent(makeEvent('input', { inputType: 'historyUndo' }));
    assert.equal(codeHistory.total(), 2);

    codeHandle.cancel();
    handle.cancel();
  });
});

test('frontmatter Tab and Shift+Tab preserve focus across fields even after apply() re-renders', () => {
  withMockDom((doc) => {
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    let currentMd = '---\nstatus: Draft\nowner: Alice\n---';

    const mountFm = () => {
      container.innerHTML = '';
      const fmBlock = parseSpecBlocks(currentMd)[0];
      const entries = (fmBlock.value ?? '')
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [key, ...rest] = line.split(':');
          return { key: key.trim(), text: rest.join(':').trim() };
        });
      const table = createFrontmatterTable({
        entries,
        getText: () => currentMd,
        apply: (next) => {
          currentMd = next;
          mountFm();
        },
      }) as unknown as MockNode;
      container.appendChild(table);
    };

    mountFm();

    // Edit status value and press Tab -> apply() rebuilds DOM, focus must land on owner key
    const firstVal = container.querySelector('tr[data-row-idx="0"] .sb-fm-crud-value') as MockNode;
    firstVal.dispatchEvent(makeEvent('focus'));
    firstVal.textContent = 'Ready';
    const tabEv = makeEvent('keydown', {
      key: 'Tab',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
    });
    firstVal.dispatchEvent(tabEv);

    assert.equal(tabEv.defaultPrevented, true);
    assert.match(currentMd, /status: Ready/);
    const ownerKey = container.querySelector('tr[data-row-idx="1"] .sb-fm-crud-key') as MockNode;
    assert.equal(doc.activeElement, ownerKey);

    // Edit owner key (no change) and press Shift+Tab -> focus must return to row 0 value
    ownerKey.dispatchEvent(makeEvent('focus'));
    const shiftTabEv = makeEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
    });
    ownerKey.dispatchEvent(shiftTabEv);

    assert.equal(shiftTabEv.defaultPrevented, true);
    const refreshedFirstVal = container.querySelector('tr[data-row-idx="0"] .sb-fm-crud-value') as MockNode;
    assert.equal(doc.activeElement, refreshedFirstVal);
  });
});

test('tableEditor commits and exits cleanly on Tab from last cell and Shift+Tab from first cell', () => {
  withMockDom((doc) => {
    const md = '| A | B |\n| --- | --- |\n| 1 | 2 |';
    const block = parseSpecBlocks(md)[0];

    // 1) Tab from last cell (row 0 body, col 1) commits and exits instead of wrapping to cell 0
    const blockEl1 = doc.createElement('div');
    doc.body.appendChild(blockEl1);
    let saved1 = '';
    let canceled1 = 0;
    mountTableEditor(
      blockEl1 as any,
      block,
      {
        onSave: (nextMd) => {
          saved1 = nextMd;
        },
        onCancel: () => {
          canceled1++;
        },
        onCopyTsv: () => {},
      },
      { row: 0, col: 1 }
    );
    const lastCell = blockEl1.querySelector('.sb-cell-editable[data-row="0"][data-col="1"]') as MockNode;
    lastCell.textContent = '2-edited';
    const lastTab = makeEvent('keydown', { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
    lastCell.dispatchEvent(lastTab);
    assert.equal(lastTab.defaultPrevented, true);
    assert.match(saved1, /2-edited/);
    assert.equal(canceled1, 0);
    assert.equal(blockEl1.classList.contains('sb-editing'), false);

    // 2) Shift+Tab from first cell (header col 0) exits cleanly instead of wrapping to last cell
    const blockEl2 = doc.createElement('div');
    doc.body.appendChild(blockEl2);
    let canceled2 = 0;
    mountTableEditor(
      blockEl2 as any,
      block,
      {
        onSave: () => {},
        onCancel: () => {
          canceled2++;
        },
        onCopyTsv: () => {},
      },
      { row: -1, col: 0 }
    );
    const firstCell = blockEl2.querySelector('.sb-cell-editable[data-row="-1"][data-col="0"]') as MockNode;
    const firstShiftTab = makeEvent('keydown', { key: 'Tab', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false });
    firstCell.dispatchEvent(firstShiftTab);
    assert.equal(firstShiftTab.defaultPrevented, true);
    assert.equal(canceled2, 1);
    assert.equal(blockEl2.classList.contains('sb-editing'), false);
  });
});
