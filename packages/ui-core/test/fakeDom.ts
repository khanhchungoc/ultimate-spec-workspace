/** A small element tree for tests that must find and click real buttons. It parses no HTML. */
type Handler = (e: unknown) => void;

export class FakeEl {
  tagName: string;
  ownerDocument: unknown;
  parentElement: FakeEl | null = null;
  childNodes: FakeEl[] = [];
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  listeners = new Map<string, Handler[]>();
  classes = new Set<string>();
  hidden = false;
  disabled = false;
  value = '';
  title = '';
  isConnected = true;
  private text = '';
  private html = '';
  classList = {
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
  };
  constructor(tagName: string, ownerDocument?: unknown) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument;
  }
  get className() { return [...this.classes].join(' '); }
  set className(v: string) { this.classes = new Set(v.split(' ').filter(Boolean)); }
  get textContent(): string { return this.text + this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v: string) { this.childNodes = []; this.text = v; }
  get innerHTML() { return this.html; }
  set innerHTML(v: string) { this.childNodes = []; this.text = ''; this.html = v; }
  append(...nodes: FakeEl[]) { for (const n of nodes) { n.remove(); n.parentElement = this; this.childNodes.push(n); } }
  appendChild(n: FakeEl) { this.append(n); return n; }
  prepend(n: FakeEl) { n.remove(); n.parentElement = this; this.childNodes.unshift(n); }
  replaceChildren(...nodes: FakeEl[]) { this.childNodes = []; this.append(...nodes); }
  remove() {
    const p = this.parentElement;
    if (p) p.childNodes = p.childNodes.filter((c) => c !== this);
    this.parentElement = null;
  }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  addEventListener(t: string, fn: Handler) { this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]); }
  removeEventListener() {}
  fire(t: string, e: Record<string, unknown> = {}) {
    const event = { stopPropagation() {}, preventDefault() {}, target: this, ...e };
    for (const fn of this.listeners.get(t) ?? []) fn(event);
  }
  click() { this.fire('click'); }
  focus() {}
  closest() { return null; }
  contains() { return false; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  private matches(sel: string): boolean {
    const wanted = sel.replace(':not(:disabled)', '');
    if (wanted !== sel && this.disabled) return false;
    if (wanted.startsWith('.')) return wanted.slice(1).split('.').every((c) => this.classes.has(c));
    if (wanted.startsWith('#')) return this.attrs.get('id') === wanted.slice(1) || (this as { id?: string }).id === wanted.slice(1);
    if (wanted.startsWith('[') && wanted.endsWith(']')) return this.attrs.has(wanted.slice(1, -1));
    return this.tagName === wanted;
  }
  querySelectorAll(sel: string): FakeEl[] {
    return this.childNodes.flatMap((c) => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]);
  }
  querySelector(sel: string): FakeEl | null { return this.querySelectorAll(sel)[0] ?? null; }
}

export function createFakeDocument() {
  const doc = {
    createElement: (tag: string): FakeEl => new FakeEl(tag, doc),
    body: null as unknown as FakeEl,
    addEventListener() {},
    removeEventListener() {},
  };
  doc.body = new FakeEl('body', doc);
  return doc;
}
