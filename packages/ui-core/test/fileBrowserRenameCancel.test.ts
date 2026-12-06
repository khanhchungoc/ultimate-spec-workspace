import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFileBrowser } from '../src/ui/fileBrowser.ts';

if (!('CSS' in globalThis)) {
  (globalThis as Record<string, unknown>).CSS = { escape: (s: string) => s };
}
if (!('getComputedStyle' in globalThis)) {
  (globalThis as Record<string, unknown>).getComputedStyle = () => ({ paddingLeft: '0' });
}

class DomStub {
  tagName: string;
  children: DomStub[] = [];
  parentElement: DomStub | null = null;
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  classes = new Set<string>();
  listeners = new Map<string, Array<(e: unknown) => void>>();
  hidden = false;
  tabIndex = 0;
  type = '';
  value = '';
  placeholder = '';
  spellcheck = true;
  disabled = false;
  title = '';
  draggable = false;
  textContent = '';
  clientWidth = 240;
  clientHeight = 600;
  offsetWidth = 140;
  offsetHeight = 200;
  scrollTop = 0;
  scrollLeft = 0;
  scrollWidth = 100;
  style = {
    height: '',
    left: '',
    top: '',
    maxHeight: '',
    overflowY: '',
    right: '',
    scrollPaddingTop: '',
    props: new Map<string, string>(),
    setProperty: (k: string, v: string) => {
      this.style.props.set(k, v);
    },
    getPropertyValue: (k: string) => this.style.props.get(k) ?? '',
  };

  private _innerHTML = '';

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }
  get className(): string {
    return [...this.classes].join(' ');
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

  set innerHTML(v: string) {
    this._innerHTML = v;
    this.children = [];
    // Parse lightweight element tree needed by fileBrowser & fileManage
    const stack: DomStub[] = [this];
    const tokenRe = /<\/([a-z0-9-]+)>|<([a-z0-9-]+)([^>]*)>/gi;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(v)) !== null) {
      if (m[1]) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const tag = m[2].toLowerCase();
      const attrStr = m[3];
      const selfClosing = attrStr.endsWith('/') || tag === 'input' || tag === 'path';
      const el = new DomStub(tag);
      const attrRe = /([a-z0-9:-]+)(?:="([^"]*)")?/gi;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const val = am[2] ?? '';
        if (k === 'class') el.className = val;
        else if (k === 'hidden') el.hidden = true;
        else if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
          el.dataset[camel] = val;
          el.attrs.set(k, val);
        } else {
          el.attrs.set(k, val);
        }
      }
      const parent = stack[stack.length - 1];
      el.parentElement = parent;
      parent.children.push(el);
      if (!selfClosing) stack.push(el);
    }
  }
  get innerHTML(): string {
    return this._innerHTML;
  }

  get firstElementChild(): DomStub | null {
    return this.children[0] ?? null;
  }

  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  append(...nodes: DomStub[]) {
    for (const n of nodes) {
      n.parentElement = this;
      this.children.push(n);
    }
  }
  appendChild(node: DomStub) {
    this.append(node);
    return node;
  }
  replaceChildren(...nodes: DomStub[]) {
    this.children = [];
    this.append(...nodes);
  }
  contains(node: DomStub | null): boolean {
    if (!node) return false;
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, bottom: 20, right: 200, width: 200, height: 600 };
  }
  focus() {}
  setSelectionRange() {}
  setCustomValidity() {}
  reportValidity() {}
  scrollIntoView() {}

  matches(sel: string): boolean {
    return sel.split(',').some((part) => {
      const s = part.trim();
      if (!s) return false;
      const attrMatches = [...s.matchAll(/\[([a-z0-9-]+)(?:="([^"]*)")?\]/gi)];
      const stripped = s.replace(/\[[^\]]+\]/g, '');
      const clsMatches = [...stripped.matchAll(/\.([a-z0-9_-]+)/gi)].map((m) => m[1]);
      const tagMatch = stripped.match(/^[a-z0-9-]+/i)?.[0];
      if (tagMatch && this.tagName !== tagMatch.toUpperCase()) return false;
      if (!clsMatches.every((c) => this.classes.has(c))) return false;
      for (const am of attrMatches) {
        const key = am[1];
        const expected = am[2];
        const has = this.attrs.has(key);
        if (!has) return false;
        if (expected !== undefined && this.attrs.get(key) !== expected) return false;
      }
      return true;
    });
  }

  closest(sel: string): DomStub | null {
    let cur: DomStub | null = this;
    while (cur) {
      if (cur.matches(sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(sel: string): DomStub[] {
    const out: DomStub[] = [];
    const walk = (n: DomStub) => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  querySelector(sel: string): DomStub | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }

  addEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    const ev = { preventDefault() {}, stopPropagation() {}, ...event };
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
}

function makeDoc() {
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  return {
    activeElement: null as DomStub | null,
    defaultView: { addEventListener() {} },
    createElement: (tag: string) => new DomStub(tag),
    addEventListener: (t: string, fn: (e: unknown) => void) => {
      docListeners.set(t, [...(docListeners.get(t) ?? []), fn]);
    },
  } as unknown as Document;
}

test('canceling rename on a non-active file restores selection to the active file', async () => {
  const doc = makeDoc();
  const ops: unknown[] = [];
  const browser = createFileBrowser(doc, {
    listTree: async () => [
      { kind: 'file', name: 'a.md', path: 'a.md' },
      { kind: 'file', name: 'b.md', path: 'b.md' },
    ],
    readText: async () => '# Hi',
    open: () => {},
    saveExpandedDirs: () => {},
    fileOp: async (op) => {
      ops.push(op);
      return { paths: [] };
    },
  });

  await browser.reload();
  browser.setActivePath('a.md', '# Hi');

  const root = browser.el as unknown as DomStub;
  const treeEl = root.querySelector('.sb-tree')!;
  const rowA = () => treeEl.querySelector('[data-open-path="a.md"]')!;
  const rowB = () => treeEl.querySelector('[data-open-path="b.md"]')!;

  assert.equal(rowA().classList.contains('is-selected'), true);
  assert.equal(rowB().classList.contains('is-selected'), false);

  // Right-click non-active row b.md -> selects b.md and opens context menu
  treeEl.fire('contextmenu', { target: rowB(), clientX: 20, clientY: 20 });
  assert.equal(rowB().classList.contains('is-selected'), true);
  assert.equal(rowA().classList.contains('is-selected'), false);

  // Click "Rename…" in the context menu
  const menuEl = root.querySelector('.sb-fb-menu')!;
  const renameBtn = menuEl
    .querySelectorAll('button')
    .find((b) => b.querySelector('.sb-fb-menu-label')?.textContent === 'Rename…');
  assert.ok(renameBtn, 'Rename menu item should exist');
  renameBtn.fire('click');

  const input = treeEl.querySelector('.sb-fb-name-input')!;
  assert.ok(input, 'inline rename input should appear');

  // Press Escape to cancel rename
  input.fire('keydown', { key: 'Escape' });

  assert.equal(ops.length, 0, 'canceled rename must not invoke fileOp');
  assert.equal(rowB().classList.contains('is-selected'), false, 'canceled row must not stay selected');
  assert.equal(rowB().getAttribute('aria-selected'), 'false');
  assert.equal(rowA().classList.contains('is-selected'), true, 'active file must regain selection');
  assert.equal(rowA().getAttribute('aria-selected'), 'true');
  assert.equal(rowA().classList.contains('active'), true);
});
