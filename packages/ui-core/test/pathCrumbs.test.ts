import test from 'node:test';
import assert from 'node:assert/strict';
import { createPathCrumbs, pathCrumbSegments } from '../src/ui/pathCrumbs.ts';

test('only paths inside the workspace become items', () => {
  assert.deepEqual(pathCrumbSegments('docs/plans/my-plan.md'), ['docs', 'plans', 'my-plan.md']);
  for (const path of ['', '/etc/hosts', 'C:/x.md', '../x.md', '__sb_search__', 'https://a.b/c']) {
    assert.deepEqual(pathCrumbSegments(path), [], path);
  }
});

type Handler = (e: unknown) => void;
class StubEl {
  listeners = new Map<string, Handler>();
  attrs = new Map<string, string>();
  parts = new Map<string, StubEl>();
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  classList = { toggle() {}, add() {}, remove() {} };
  hidden = false;
  innerHTML = '';
  textContent = '';
  className = '';
  focused = 0;
  removed = false;
  addEventListener(type: string, fn: Handler) {
    this.listeners.set(type, fn);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  querySelector(sel: string): StubEl {
    if (!this.parts.has(sel)) this.parts.set(sel, new StubEl());
    return this.parts.get(sel)!;
  }
  querySelectorAll(): StubEl[] {
    return (this.innerHTML.match(/sb-crumb-stair/g) ?? []).map((_, i) => this.querySelector(`#${i}`));
  }
  closest(): StubEl | null {
    return null;
  }
  contains() {
    return false;
  }
  focus() {
    this.focused++;
  }
  remove() {
    this.removed = true;
  }
}

/** A bar with room for three buttons beside the file name. */
function mount(rootName?: () => string) {
  const doc = Object.assign(new StubEl(), { body: new StubEl(), defaultView: null, createElement: () => new StubEl() });
  const appended: StubEl[] = [];
  const field = Object.assign(new StubEl(), { ownerDocument: doc });
  const root = { appendChild: (el: StubEl) => appended.push(el) };
  field.closest = () => root as unknown as StubEl;
  const layer = field.querySelector('.sb-addr-crumbs');
  const row = layer.querySelector('.sb-crumb-row');
  Object.defineProperty(row, 'clientWidth', { value: 300 });
  Object.defineProperty(row, 'scrollWidth', { get: () => (row.innerHTML.match(/<button/g) ?? []).length * 100 });
  const opened: string[] = [];
  const crumbs = createPathCrumbs(field as unknown as HTMLElement, (path) => opened.push(path), undefined, rootName);
  Object.assign(row.querySelector('.sb-crumb-more'), { ownerDocument: doc });
  const click = (match: string, crumb?: number) => {
    const target = new StubEl();
    const hit = Object.assign(new StubEl(), { dataset: { crumb: String(crumb) } });
    target.closest = ((sel: string) => (sel === match ? (match === '.sb-crumb-more' ? row.querySelector(match) : hit) : null)) as () => StubEl | null;
    layer.listeners.get('click')!({ target });
  };
  return { crumbs, doc, layer, row, opened, appended, click };
}

test('a folder item opens its own path, and its press does not reach the input', () => {
  const { crumbs, layer, row, opened, click } = mount();
  crumbs.setPath('docs/plans/my-plan.md');
  assert.equal(layer.hidden, false);
  assert.match(row.innerHTML, /data-crumb="1" title="plans">plans<\/button>/);
  let prevented = false;
  layer.listeners.get('mousedown')!({ preventDefault: () => (prevented = true) });
  assert.equal(prevented, true);
  click('[data-crumb]', 1);
  assert.deepEqual(opened, ['docs/plans']);
});

test('folders that do not fit are steps of the "…" menu, and Escape gives the focus back', () => {
  const { crumbs, doc, row, opened, appended, click } = mount();
  crumbs.setPath('a/b/c/d/e/f.md');
  assert.match(row.innerHTML, /sb-crumb-more/);
  assert.doesNotMatch(row.innerHTML, /title="b"/);
  click('.sb-crumb-more');
  const menu = appended[0];
  const steps = [...menu.innerHTML.matchAll(/--sb-stair:(\d+)" title="(\w+)"/g)].map((m) => `${m[1]}${m[2]}`);
  assert.deepEqual(steps, ['0a', '1b', '2c']);
  assert.equal(menu.querySelectorAll()[0].focused, 1);

  doc.listeners.get('keydown')!({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(menu.removed, true);
  const more = row.querySelector('.sb-crumb-more');
  assert.equal(more.focused, 1);
  assert.equal(more.attrs.get('aria-expanded'), 'false');
  assert.deepEqual(opened, []);
});

test('each folder item and each step of the menu takes drops for its own folder, the file name for none', () => {
  const { crumbs, row, appended, click } = mount();
  crumbs.setPath('a b/c/d/e/f/g.md');
  const targets = (html: string) => [...html.matchAll(/data-drill-drop-dir="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(targets(row.innerHTML), ['a b/c/d/e', 'a b/c/d/e/f']);
  click('.sb-crumb-more');
  assert.deepEqual(targets(appended[0].innerHTML), ['a b', 'a b/c', 'a b/c/d']);
  assert.match(row.innerHTML, /<span class="sb-crumb-file" tabindex="0">g\.md<\/span>/);
});

test('a new fit during a press waits for the release, so that the pressed item stays', async (t) => {
  let resized = (): void => {};
  const before = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(fn: () => void) {
      resized = fn;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  t.after(() => (globalThis.ResizeObserver = before));
  const { crumbs, doc, layer, row } = mount();
  crumbs.setPath('docs/plans/my-plan.md');
  row.innerHTML = 'the pressed items';
  layer.listeners.get('pointerdown')!({ button: 0, target: new StubEl(), clientX: 0, clientY: 0 });
  resized();
  assert.equal(row.innerHTML, 'the pressed items');
  doc.listeners.get('pointerup')!({ type: 'pointerup', target: new StubEl(), clientX: 0, clientY: 0 });
  assert.equal(row.innerHTML, 'the pressed items', 'not before the click');
  await new Promise((done) => setTimeout(done, 5));
  assert.match(row.innerHTML, /data-crumb="1"/);
});

test('the workspace is the first item, stays beside "…" and opens the whole workspace', () => {
  const { crumbs, row, opened, click } = mount(() => 'my-specs');
  crumbs.setPath('docs/my-plan.md');
  assert.match(row.innerHTML, /^<button[^>]*sb-crumb-root" data-crumb="-1"[^>]*aria-label="my-specs \(workspace root\)"/);
  click('[data-crumb]', -1);
  assert.deepEqual(opened, ['']);
  crumbs.setPath('a/b/c/d/e/f.md');
  assert.match(row.innerHTML, /sb-crumb-more/);
  assert.match(row.innerHTML, /sb-crumb-root/);
});
