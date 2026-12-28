/** A DOM stand-in for tests of UI modules: elements remember listeners and make children on request. */
type Handler = (e: unknown) => void;

export class StubEl {
  children = new Map<string, StubEl>();
  style: Record<string, string> & { setProperty(k: string, v: string): void } = Object.assign(Object.create(null), {
    setProperty() {},
  });
  dataset: Record<string, string> = {};
  listeners = new Map<string, Handler[]>();
  attrs = new Map<string, string>();
  classes = new Set<string>();
  ownerDocument: unknown;
  hidden = false;
  innerHTML = '';
  textContent = '';
  value = '';
  title = '';
  focused = 0;
  offsetHeight = 0;
  offsetWidth = 0;
  clientWidth = 0;
  scrollWidth = 0;
  scrollLeft = 0;
  scrollTop = 0;
  tabIndex = 0;
  classList = {
    toggle: (c: string, on?: boolean) => ((on ?? !this.classes.has(c)) ? this.classes.add(c) : this.classes.delete(c)),
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
  };
  constructor(ownerDocument?: unknown) {
    this.ownerDocument = ownerDocument;
  }
  set className(v: string) {
    this.classes = new Set(v.split(' ').filter(Boolean));
  }
  addEventListener(t: string, fn: Handler) {
    this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]);
  }
  removeEventListener(t: string, fn: Handler) {
    this.listeners.set(t, (this.listeners.get(t) ?? []).filter((f) => f !== fn));
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  querySelector(sel: string): StubEl {
    if (!this.children.has(sel)) this.children.set(sel, new StubEl(this.ownerDocument));
    return this.children.get(sel)!;
  }
  querySelectorAll(): StubEl[] {
    return [];
  }
  appended: StubEl[] = [];
  appendChild(child: StubEl) {
    this.appended.push(child);
  }
  prepend(child: StubEl) {
    this.appended.unshift(child);
  }
  append(...children: StubEl[]) {
    this.appended.push(...children);
  }
  after() {}
  remove() {}
  closest(): StubEl | null {
    return null;
  }
  contains(_node?: unknown) {
    return false;
  }
  getClientRects(): unknown[] {
    return [{}];
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  scrollIntoView() {}
  focus() {
    this.focused++;
  }
  blur() {}
  select() {}
  fire(t: string, e: unknown = {}) {
    (this.listeners.get(t) ?? []).forEach((fn) => fn(e));
  }
}
