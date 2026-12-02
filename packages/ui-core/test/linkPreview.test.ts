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
    return {
      contains: (c: string) => this.className.split(/\s+/).includes(c),
      add: (...cs: string[]) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        cs.forEach((c) => set.add(c));
        this.className = Array.from(set).join(' ');
      },
    };
  }

  get innerHTML() {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = val;
    this.children = [];
    // Minimal parse for modal/accordion structure used in tests
    if (val.includes('sb-link-modal-body')) {
      const header = new MockEl('div', this.ownerDocument);
      header.className = 'sb-link-modal-header';
      const closeBtn = new MockEl('button', this.ownerDocument);
      closeBtn.setAttribute('data-link-act', 'close');
      header.appendChild(closeBtn);
      const body = new MockEl('div', this.ownerDocument);
      body.className = 'sb-link-modal-body';
      const actions = new MockEl('div', this.ownerDocument);
      actions.className = 'sb-link-modal-actions';
      const openTab = new MockEl('button', this.ownerDocument);
      openTab.setAttribute('data-link-act', 'open-tab');
      actions.appendChild(openTab);
      this.appendChild(header);
      this.appendChild(body);
      this.appendChild(actions);
    } else if (val.includes('sb-link-accordion-body')) {
      const bar = new MockEl('div', this.ownerDocument);
      bar.className = 'sb-link-accordion-bar';
      const openTab = new MockEl('button', this.ownerDocument);
      openTab.setAttribute('data-link-act', 'open-tab');
      const collapse = new MockEl('button', this.ownerDocument);
      collapse.setAttribute('data-link-act', 'collapse');
      bar.appendChild(openTab);
      bar.appendChild(collapse);
      const body = new MockEl('div', this.ownerDocument);
      body.className = 'sb-link-accordion-body';
      this.appendChild(bar);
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
  insertAdjacentElement(pos: string, el: MockEl) {
    if (pos === 'afterend' && this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      el.parentElement = this.parentElement;
      el.parentNode = this.parentElement;
      this.parentElement.children.splice(idx + 1, 0, el);
    }
  }
  get nextElementSibling(): MockEl | null {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return this.parentElement.children[idx + 1] ?? null;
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
    const match = (el: MockEl) => {
      if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
      const attrMatch = sel.match(/^\[([^=]+)="([^"]+)"\]$/);
      if (attrMatch) return el.getAttribute(attrMatch[1]) === attrMatch[2];
      return false;
    };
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
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  removeEventListener(type: string, fn: (ev: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    this.listeners.set(type, arr.filter((f) => f !== fn));
  }
  click() {
    (this.listeners.get('click') ?? []).forEach((fn) => fn({ target: this, preventDefault() {}, stopPropagation() {} }));
  }
  focus() {}
}

class MockDoc {
  body: MockEl;
  activeElement: MockEl | null = null;
  defaultView = { innerWidth: 1024, innerHeight: 768, open: () => {} };
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  constructor() {
    this.body = new MockEl('body', this);
  }
  createElement(tag: string) {
    return new MockEl(tag, this);
  }
  addEventListener(type: string, fn: (ev: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  removeEventListener(type: string, fn: (ev: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    this.listeners.set(type, arr.filter((f) => f !== fn));
  }
}

test('createLinkActionController shows Open in Tab, Quick Popup, and Expand Below for non-markdown reference links', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const block = new MockEl('div', doc);
  block.className = 'sb-block';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './references/config/spec-settings.json');
  block.appendChild(anchor);
  docEl.appendChild(block);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const opened: string[] = [];
  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => '01-master-specification.md',
    {
      readFile: async () => '{"ok":true}',
      renderMarkdown: (md) => `<p>${md}</p>`,
      onOpenInTab: (p) => opened.push(p),
    }
  );

  const handled = await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  assert.equal(handled, true);

  const popover = root.querySelector('.sb-link-action-popover');
  assert.ok(popover, 'expected popover to mount');
  assert.deepEqual(
    popover.children.map((b) => b.getAttribute('data-link-act')),
    ['open-tab', 'quick-popup', 'expand-below']
  );

  // Trigger Expand Below on JSON file
  popover.children[2].click();
  await new Promise((r) => setTimeout(r, 10));

  const accordion = docEl.querySelector('.sb-link-accordion');
  assert.ok(accordion, 'expected inline accordion');
  const body = accordion.querySelector('.sb-link-accordion-body');
  assert.ok(body?.innerHTML.includes('class="spec-code"'));
  assert.ok(body?.innerHTML.includes('data-lang="json"'));

  controller.closeAll();
  assert.deepEqual(opened, []);
});

test('createLinkActionController mounts diagrams inside Quick Popup modal and cleans up on close', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const block = new MockEl('div', doc);
  block.className = 'sb-block';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './linked-spec.md');
  block.appendChild(anchor);
  docEl.appendChild(block);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  let mountedCount = 0;
  let cleanedCount = 0;

  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => '01-master-specification.md',
    {
      readFile: async () => '```mermaid\nflowchart LR\nA-->B\n```',
      renderMarkdown: () => '<div class="spec-diagram-placeholder">Mermaid Diagram</div>',
      onOpenInTab: () => {},
      mountDiagrams: () => {
        mountedCount++;
        return () => {
          cleanedCount++;
        };
      },
    }
  );

  await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );

  const popover = root.querySelector('.sb-link-action-popover')!;
  popover.children[1].click(); // Quick Popup
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(mountedCount, 1);
  assert.equal(cleanedCount, 0);

  controller.closeAll();
  assert.equal(cleanedCount, 1);
});

test('createLinkActionController previews external mermaid links via onPreviewDiagramInModal', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const block = new MockEl('div', doc);
  block.className = 'sb-block';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './diagrams/flows/checkout.mmd');
  block.appendChild(anchor);
  docEl.appendChild(block);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const previewed: string[] = [];
  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => '01-master-specification.md',
    {
      readFile: async () => 'flowchart LR\nA-->B',
      renderMarkdown: (md) => md,
      onOpenInTab: () => {},
      onPreviewDiagramInModal: async (_bodyEl, relPath) => {
        previewed.push(relPath);
      },
    }
  );

  await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  const popover = root.querySelector('.sb-link-action-popover')!;
  popover.children[1].click(); // Quick Popup
  await new Promise((r) => setTimeout(r, 10));

  assert.deepEqual(previewed, ['diagrams/flows/checkout.mmd']);
  controller.closeAll();
});

test('createLinkActionController passes targetPath and headingSlug when clicking Open in Tab', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const block = new MockEl('div', doc);
  block.className = 'sb-block';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', '../rules/validation.md#rule-1');
  block.appendChild(anchor);
  docEl.appendChild(block);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const opened: Array<{ relPath: string; headingSlug: string | null }> = [];
  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'domains/payments/spec.md',
    {
      readFile: async () => '# Validation\n\n## Rule 1\nBody',
      renderMarkdown: (md) => md,
      onOpenInTab: (relPath, headingSlug) => {
        opened.push({ relPath, headingSlug });
      },
    }
  );

  await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  const popover = root.querySelector('.sb-link-action-popover')!;
  popover.children[0].click(); // Open in Tab

  assert.deepEqual(opened, [{ relPath: 'domains/rules/validation.md', headingSlug: 'rule-1' }]);
  controller.closeAll();
});

