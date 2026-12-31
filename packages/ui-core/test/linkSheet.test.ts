import test from 'node:test';
import assert from 'node:assert/strict';
import { createLinkActionController } from '../src/ui/linkPreview.ts';

class MockEl {
  tagName: string;
  ownerDocument: MockDoc;
  children: MockEl[] = [];
  parentElement: MockEl | null = null;
  parentNode: MockEl | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  style: Record<string, string> = {};
  className = '';
  textContent = '';
  disabled = false;
  hidden = false;
  isConnected = true;
  private _innerHTML = '';

  constructor(tagName: string, doc: MockDoc) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
  }
  get classList() {
    return { contains: (c: string) => this.className.split(/\s+/).includes(c) };
  }
  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = val;
    this.children = [];
    if (val.includes('sb-link-modal-body')) {
      const header = new MockEl('div', this.ownerDocument);
      header.className = 'sb-link-modal-header';
      for (const act of ['open-tab', 'close']) {
        const b = new MockEl('button', this.ownerDocument);
        b.setAttribute('data-link-act', act);
        header.appendChild(b);
      }
      const body = new MockEl('div', this.ownerDocument);
      body.className = 'sb-link-modal-body';
      this.appendChild(header);
      this.appendChild(body);
    }
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, v);
  }
  getAttribute(k: string) {
    return this.attributes.get(k) ?? null;
  }
  appendChild(child: MockEl) {
    child.parentElement = this;
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: MockEl[]) {
    nodes.forEach((n) => this.appendChild(n));
  }
  remove() {
    this.isConnected = false;
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
      this.parentNode = null;
    }
  }
  closest(sel: string): MockEl | null {
    const classes = sel.split(',').map((s) => s.trim().replace(/^\./, ''));
    let cur: MockEl | null = this;
    while (cur) {
      if (classes.some((c) => cur!.classList.contains(c))) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelector(sel: string): MockEl | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  querySelectorAll(sel: string): MockEl[] {
    const out: MockEl[] = [];
    const act = /^\[data-link-act="(.+)"\]$/.exec(sel)?.[1];
    const match = (el: MockEl) => (act ? el.getAttribute('data-link-act') === act : sel.startsWith('.') && el.classList.contains(sel.slice(1)));
    for (const c of this.children) {
      if (match(c)) out.push(c);
      out.push(...c.querySelectorAll(sel));
    }
    return out;
  }
  getBoundingClientRect() {
    return { left: 10, top: 10, bottom: 30, right: 100, width: 90, height: 20 };
  }
  addEventListener(type: string, fn: (ev: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener() {}
  click() {
    (this.listeners.get('click') ?? []).forEach((fn) => fn({ target: this, preventDefault() {}, stopPropagation() {} }));
  }
  focus() {}
}

class MockDoc {
  body: MockEl;
  activeElement: MockEl | null = null;
  defaultView = { innerWidth: 1024, innerHeight: 768, open: () => {} };
  constructor() {
    this.body = new MockEl('body', this);
  }
  createElement(tag: string) {
    return new MockEl(tag, this);
  }
  addEventListener() {}
  removeEventListener() {}
}

function setupLink(href: string, currentPath: string) {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', href);
  docEl.appendChild(anchor);
  root.appendChild(docEl);
  doc.body.appendChild(root);
  const opened: Array<{ relPath: string; headingSlug: string | null }> = [];
  const edited: unknown[] = [];
  const controller = createLinkActionController(docEl as unknown as HTMLElement, () => currentPath, {
    readFile: async () => '',
    renderMarkdown: (md) => md,
    onOpenInTab: (relPath, headingSlug) => opened.push({ relPath, headingSlug }),
    onEditLink: (a) => edited.push(a),
  });
  return { root, anchor: anchor as unknown as HTMLAnchorElement, controller, opened, edited };
}

const fakeEvent = (button = 0) =>
  ({ button, preventDefault() {}, stopPropagation() {} }) as unknown as MouseEvent;

test('same-file #heading link jumps straight to the section without a popup', async () => {
  for (const href of ['#rule-1', 'spec.md#rule-1']) {
    const { root, anchor, controller, opened } = setupLink(href, 'spec.md');
    assert.equal(await controller.handleLinkClick(anchor, fakeEvent()), true);
    assert.equal(root.querySelector('.sb-link-action-popover'), null);
    assert.deepEqual(opened, [{ relPath: 'spec.md', headingSlug: 'rule-1' }]);
  }
});

test('links to other files open the bottom sheet on left click', async () => {
  const { root, anchor, controller, opened } = setupLink('other.md#rule-1', 'spec.md');
  await controller.handleLinkClick(anchor, fakeEvent());
  assert.ok(root.querySelector('.sb-link-modal'));
  assert.equal(root.querySelector('.sb-link-action-popover'), null);
  assert.deepEqual(opened, []);
});

test('middle click opens the linked file in a new tab; other buttons and external links are ignored', () => {
  const { anchor, controller, opened } = setupLink('../rules/validation.md#rule-1', 'domains/spec.md');
  assert.equal(controller.handleLinkAuxClick(anchor, fakeEvent(2)), false);
  assert.equal(controller.handleLinkAuxClick(anchor, fakeEvent(1)), true);
  assert.deepEqual(opened, [{ relPath: 'rules/validation.md', headingSlug: 'rule-1' }]);

  const ext = setupLink('https://example.com', 'spec.md');
  assert.equal(ext.controller.handleLinkAuxClick(ext.anchor, fakeEvent(1)), false);
  assert.deepEqual(ext.opened, []);
});

test('Quick Popup is a read-only bottom sheet with Open in Tab in the header', async () => {
  const { root, anchor, controller } = setupLink('other.md', 'spec.md');
  await controller.handleLinkClick(anchor, fakeEvent());
  assert.ok(root.querySelector('.sb-link-modal'));
  await new Promise((r) => setTimeout(r, 10));
  const modal = root.querySelector('.sb-link-modal')!;
  assert.equal(modal.getAttribute('data-read-only'), 'true');
  assert.ok(modal.innerHTML.includes('sb-link-modal-body sb-doc'));
  assert.ok(modal.querySelector('.sb-link-modal-header')!.children.some((c) => c.getAttribute('data-link-act') === 'open-tab'));
  assert.ok(!modal.innerHTML.includes('sb-link-modal-actions'));
  controller.closeAll();
});

const byAct = (el: MockEl, act: string): MockEl | null => {
  for (const c of el.children) {
    if (c.getAttribute('data-link-act') === act) return c;
    const hit = byAct(c, act);
    if (hit) return hit;
  }
  return null;
};

test('link toolbar: local link gets all four actions, web link only Edit Link', () => {
  const local = setupLink('other.md', 'spec.md');
  local.controller.showLinkToolbar(local.anchor, { hover: true });
  const pop = local.root.querySelector('.sb-link-action-popover')!;
  for (const a of ['open-tab', 'quick-popup', 'expand-below', 'edit-link']) {
    assert.ok(byAct(pop, a), a);
  }
  byAct(pop, 'edit-link')!.click();
  assert.deepEqual(local.edited, [local.anchor]);

  const web = setupLink('https://example.com', 'spec.md');
  web.controller.showLinkToolbar(web.anchor);
  const webPop = web.root.querySelector('.sb-link-action-popover')!;
  assert.ok(byAct(webPop, 'edit-link'));
  assert.equal(byAct(webPop, 'open-tab'), null);
  assert.equal(byAct(webPop, 'quick-popup'), null);
});

test('bare # link does not open the current file in a modal or new tab', async () => {
  const { root, anchor, controller, opened } = setupLink('#', 'spec.md');
  assert.equal(await controller.handleLinkClick(anchor, fakeEvent()), true);
  assert.equal(root.querySelector('.sb-link-modal'), null);
  assert.deepEqual(opened, []);
  assert.equal(controller.handleLinkAuxClick(anchor, fakeEvent(1)), false);
  assert.deepEqual(opened, []);
});

test('a sheet with openHere opens in the same tab, and Ctrl+click opens a new tab', () => {
  const { root, controller, opened } = setupLink('other.md', 'spec.md');
  const here: string[] = [];
  const press = (event: object) => {
    controller.previewSection('story.md', 'pick-a-date', undefined, (path, slug) => here.push(`${path}#${slug}`));
    const modal = root.querySelector('.sb-link-modal')!;
    assert.match(modal.innerHTML, /data-link-act="open-tab">Open</);
    byAct(modal, 'open-tab')!.listeners.get('click')!.forEach((fn) => fn(event));
    assert.equal(root.querySelector('.sb-link-modal'), null, 'the sheet closes');
  };
  press({ button: 0 });
  assert.deepEqual([here, opened], [['story.md#pick-a-date'], []]);
  press({ button: 0, ctrlKey: true });
  assert.deepEqual([here.length, opened], [1, [{ relPath: 'story.md', headingSlug: 'pick-a-date' }]]);
  // The next sheet from another place has its normal button again.
  controller.preview('plan.md');
  assert.match(root.querySelector('.sb-link-modal')!.innerHTML, /Open in Tab/);
  controller.closeAll();
});

test('Escape gives the focus back, also if the page was drawn again while the sheet was open', () => {
  const { root, controller } = setupLink('other.md', 'spec.md');
  const focused: string[] = [];
  const button = (name: string): MockEl => {
    const el = new MockEl('button', root.ownerDocument);
    el.focus = () => focused.push(name);
    return el;
  };
  const pressed = button('pressed');
  root.ownerDocument.activeElement = pressed;
  const open = () => controller.preview('plan.md', undefined, () => button('drawn again') as unknown as HTMLElement);
  open();
  controller.closeAll(true);
  open();
  pressed.isConnected = false;
  controller.closeAll(true);
  open();
  controller.closeAll();
  assert.deepEqual(focused, ['pressed', 'drawn again'], 'a change of page leaves the focus alone');
});

test('find keys belong to the sheet only while one is open, and replace keys open nothing there', () => {
  const { root, controller } = setupLink('other.md', 'spec.md');
  assert.equal(controller.handleFindKey(false), false, 'no sheet: the page handles the key');
  controller.preview('plan.md');
  assert.equal(controller.handleFindKey(true), true);
  assert.equal(root.querySelector('.sb-find-bar'), null);
  controller.closeAll();
  assert.equal(controller.handleFindKey(true), false);
});
