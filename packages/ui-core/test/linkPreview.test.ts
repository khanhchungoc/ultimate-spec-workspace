import test from 'node:test';
import assert from 'node:assert/strict';
import { createLinkActionController } from '../src/ui/linkPreview.ts';
import { findBrokenLocalLinkTarget, resolveWorkspaceFallbackPath } from '../src/markdown/linkSlicer.ts';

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
      const title = new MockEl('span', this.ownerDocument);
      title.className = 'sb-link-modal-title';
      const closeBtn = new MockEl('button', this.ownerDocument);
      closeBtn.setAttribute('data-link-act', 'close');
      header.appendChild(title);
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
  querySelector(sel: string) {
    return this.body.querySelector(sel);
  }
}

test('createLinkActionController opens non-markdown reference links in a bottom sheet', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const block = new MockEl('div', doc);
  block.className = 'sb-block';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './references/config/build.cs');
  block.appendChild(anchor);
  docEl.appendChild(block);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => '01-master-specification.md',
    {
      readFile: async () => 'class A {}',
      renderMarkdown: (md) => `<p>${md}</p>`,
      onOpenInTab: () => {},
    }
  );

  assert.equal(await controller.handleLinkClick(anchor as unknown as HTMLAnchorElement, { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent), true);
  assert.ok(root.querySelector('.sb-link-modal'), 'expected bottom sheet to mount');
  assert.equal(root.querySelector('.sb-link-action-popover'), null);
  assert.ok(root.querySelector('.sb-link-modal-body')?.innerHTML.includes('class="spec-code"'));
  controller.closeAll();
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

  const modal = root.querySelector('.sb-link-modal');
  assert.ok(modal, 'expected bottom sheet to mount');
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
  const modal = root.querySelector('.sb-link-modal');
  assert.ok(modal, 'expected bottom sheet to mount');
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
  const modal = root.querySelector('.sb-link-modal')!;
  modal.querySelector('[data-link-act="open-tab"]')!.click();

  assert.deepEqual(opened, [{ relPath: 'domains/rules/validation.md', headingSlug: 'rule-1' }]);
  controller.closeAll();
});

test('createLinkActionController routes external http(s)/mailto links without inline iframe and blocks dangerous schemes', async () => {
  const doc = new MockDoc();
  const openedViaWindow: Array<{ url: string; target: string; features: string }> = [];
  doc.defaultView = {
    innerWidth: 1024,
    innerHeight: 768,
    open: (url?: string, target?: string, features?: string) => {
      openedViaWindow.push({ url: url ?? '', target: target ?? '', features: features ?? '' });
    },
  } as any;

  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const tableWrap = new MockEl('div', doc);
  tableWrap.className = 'spec-table-wrap';
  const httpsAnchor = new MockEl('a', doc);
  httpsAnchor.setAttribute('href', 'https://example.com/spec');
  const mailtoAnchor = new MockEl('a', doc);
  mailtoAnchor.setAttribute('href', 'mailto:team@example.com');
  const jsAnchor = new MockEl('a', doc);
  jsAnchor.setAttribute('href', 'javascript:alert(1)');
  tableWrap.append(httpsAnchor, mailtoAnchor, jsAnchor);
  docEl.appendChild(tableWrap);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  // 1. With onOpenExternalUrl callback
  const openedViaHost: string[] = [];
  const hostController = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'spec.md',
    {
      readFile: async () => '',
      renderMarkdown: (md) => md,
      onOpenInTab: () => {},
      onOpenExternalUrl: (url) => {
        openedViaHost.push(url);
      },
    }
  );

  assert.equal(
    await hostController.handleLinkClick(
      httpsAnchor as unknown as HTMLAnchorElement,
      { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
    ),
    true
  );
  assert.equal(
    await hostController.handleLinkClick(
      mailtoAnchor as unknown as HTMLAnchorElement,
      { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
    ),
    true
  );
  assert.equal(
    await hostController.handleLinkClick(
      jsAnchor as unknown as HTMLAnchorElement,
      { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
    ),
    true
  );

  assert.deepEqual(openedViaHost, ['https://example.com/spec', 'mailto:team@example.com']);
  assert.equal(openedViaWindow.length, 0);
  assert.equal(root.querySelector('.sb-link-modal'), null);
  assert.equal(root.querySelector('.sb-link-action-popover'), null);
  hostController.closeAll();

  // 2. Fallback to window.open with noopener,noreferrer when onOpenExternalUrl is omitted
  const fallbackController = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'spec.md',
    {
      readFile: async () => '',
      renderMarkdown: (md) => md,
      onOpenInTab: () => {},
    }
  );
  await fallbackController.handleLinkClick(
    httpsAnchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  await fallbackController.handleLinkClick(
    jsAnchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );

  assert.deepEqual(openedViaWindow, [
    { url: 'https://example.com/spec', target: '_blank', features: 'noopener,noreferrer' },
  ]);
  assert.equal(root.querySelector('.sb-link-modal'), null);
  fallbackController.closeAll();
});

test('createLinkActionController preserves and restores underlying document scroll on Escape and Close', async () => {
  const doc = new MockDoc();
  let winScrollX = 12;
  let winScrollY = 640;
  doc.defaultView = {
    innerWidth: 1024,
    innerHeight: 768,
    get scrollX() {
      return winScrollX;
    },
    get scrollY() {
      return winScrollY;
    },
    scrollTo: (x: number, y: number) => {
      winScrollX = x;
      winScrollY = y;
    },
  } as any;

  const root = new MockEl('div', doc) as MockEl & { scrollTop?: number; scrollLeft?: number };
  root.className = 'sb-root';
  root.scrollTop = 180;
  root.scrollLeft = 0;
  const docEl = new MockEl('div', doc) as MockEl & { scrollTop?: number; scrollLeft?: number };
  docEl.scrollTop = 95;
  docEl.scrollLeft = 0;
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './linked.md#section');
  docEl.appendChild(anchor);
  root.appendChild(docEl);
  doc.body.appendChild(root);
  const docHtml = new MockEl('html', doc) as MockEl & { scrollTop: number; scrollLeft: number };
  docHtml.scrollTop = 640;
  docHtml.scrollLeft = 12;
  (doc as unknown as { documentElement: typeof docHtml }).documentElement = docHtml;

  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'main.md',
    {
      readFile: async () => '# Linked\n\n## Section\n\nBody',
      renderMarkdown: (md) => `<p>${md}</p>`,
      onOpenInTab: () => {},
    }
  );

  // 1. Open and close with Close button after scroll is disturbed while modal is open
  await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  winScrollY = 0;
  root.scrollTop = 0;
  docEl.scrollTop = 0;
  ((doc as unknown as { documentElement: { scrollTop: number } }).documentElement).scrollTop = 0;

  const modalCloseBtn = root.querySelector('[data-link-act="close"]')!;
  modalCloseBtn.click();

  assert.equal(winScrollX, 12);
  assert.equal(winScrollY, 640);
  assert.equal(root.scrollTop, 180);
  assert.equal(docEl.scrollTop, 95);
  assert.equal(((doc as unknown as { documentElement: { scrollTop: number } }).documentElement).scrollTop, 640);

  // 2. Open and close with Escape after scroll is disturbed while modal is open
  await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  winScrollY = 0;
  root.scrollTop = 0;
  docEl.scrollTop = 0;

  for (const fn of doc.listeners.get('keydown') ?? []) {
    fn({ key: 'Escape' });
  }

  assert.equal(winScrollY, 640);
  assert.equal(root.scrollTop, 180);
  assert.equal(docEl.scrollTop, 95);
  controller.closeAll();
});

test('createLinkActionController opens bottom sheet on table link click, puts bottom sheet first in toolbar, reuses sheet, and handles Backspace', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const tableWrap = new MockEl('div', doc);
  tableWrap.className = 'spec-table-wrap';
  const tableAnchor = new MockEl('a', doc);
  tableAnchor.setAttribute('href', './one.md');
  tableWrap.appendChild(tableAnchor);
  docEl.appendChild(tableWrap);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'main.md',
    {
      readFile: async (p) => `# ${p}`,
      renderMarkdown: (md) => `<p>${md}</p>`,
      onOpenInTab: () => {},
    }
  );

  // 1. Hover toolbar puts quick-popup (bottom sheet) first
  controller.showLinkToolbar(tableAnchor as unknown as HTMLAnchorElement, { hover: true });
  const popover = root.querySelector('.sb-link-action-popover')!;
  assert.equal(popover.children[0].getAttribute('data-link-act'), 'quick-popup');
  controller.closeAll();

  // 2. Single-click on table link opens the bottom sheet directly
  await controller.handleLinkClick(
    tableAnchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  const firstBackdrop = root.querySelector('.sb-link-modal-backdrop')!;
  const firstModal = root.querySelector('.sb-link-modal')!;
  assert.ok(firstBackdrop.classList.contains('is-open'));

  // 3. Navigating to a nested link inside the sheet reuses the same backdrop/modal DOM
  const bodyEl = firstModal.querySelector('.sb-link-modal-body')!;
  const nestedAnchor = new MockEl('a', doc);
  nestedAnchor.setAttribute('href', './two.md');
  nestedAnchor.closest = (sel: string) => (sel === 'a' ? nestedAnchor : null);
  bodyEl.appendChild(nestedAnchor);
  (bodyEl.listeners.get('click') ?? []).forEach((fn) =>
    fn({ target: nestedAnchor, preventDefault() {}, stopPropagation() {} })
  );
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(root.querySelector('.sb-link-modal-backdrop'), firstBackdrop);
  assert.equal(root.querySelector('.sb-link-modal'), firstModal);
  assert.equal(firstModal.getAttribute('aria-label'), 'two.md');

  // 4. Backspace inside an input does NOT navigate back
  const inputEl = new MockEl('input', doc);
  inputEl.closest = (sel: string) => (sel.includes('input') ? inputEl : null);
  for (const fn of doc.listeners.get('keydown') ?? []) {
    fn({ key: 'Backspace', target: inputEl, preventDefault() {} });
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(firstModal.getAttribute('aria-label'), 'two.md');

  // 5. Backspace outside inputs navigates back to one.md without recreating the sheet
  firstModal.closest = () => null;
  for (const fn of doc.listeners.get('keydown') ?? []) {
    fn({ key: 'Backspace', target: firstModal, preventDefault() {} });
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(root.querySelector('.sb-link-modal-backdrop'), firstBackdrop);
  assert.equal(firstModal.getAttribute('aria-label'), 'one.md');

  controller.closeAll();
});

test('createLinkActionController opens unsupported file types in default IDE viewer instead of modal', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const block = new MockEl('div', doc);
  block.className = 'sb-block';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './assets/archive.zip');
  block.appendChild(anchor);
  docEl.appendChild(block);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const openedUnsupported: string[] = [];
  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'docs/spec.md',
    {
      readFile: async () => '',
      renderMarkdown: (md) => md,
      onOpenInTab: () => {},
      onOpenUnsupported: (relPath) => {
        openedUnsupported.push(relPath);
      },
    }
  );

  const handled = await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  assert.equal(handled, true);
  assert.deepEqual(openedUnsupported, ['docs/assets/archive.zip']);
  assert.equal(root.querySelector('.sb-link-modal'), null);
});

test('findBrokenLocalLinkTarget flags missing workspace files from cached knownPaths while skipping valid, external, and lazy paths', () => {
  const known = new Set(['', 'docs/spec.md', 'docs/existing.md', 'node_modules']);
  assert.equal(
    findBrokenLocalLinkTarget('./missing/SKILL.md', 'docs/spec.md', known, ['node_modules']),
    'docs/missing/SKILL.md'
  );
  assert.equal(findBrokenLocalLinkTarget('./existing.md#intro', 'docs/spec.md', known, ['node_modules']), null);
  assert.equal(findBrokenLocalLinkTarget('#local-heading', 'docs/spec.md', known, ['node_modules']), null);
  assert.equal(findBrokenLocalLinkTarget('https://example.com', 'docs/spec.md', known, ['node_modules']), null);
  assert.equal(findBrokenLocalLinkTarget('../node_modules/pkg/index.js', 'docs/spec.md', known, ['node_modules']), null);
  assert.equal(findBrokenLocalLinkTarget('./missing.md', 'docs/spec.md', new Set([''])), null);
});

test('resolveWorkspaceFallbackPath resolves sidebar workspace-root links pasted into nested specs', () => {
  const known = new Set([
    '',
    'Detective/.agent-artifacts/project-knowledge-base',
    'Detective/.agent-artifacts/requirements/output/epic-04/spec.md',
  ]);
  assert.equal(
    resolveWorkspaceFallbackPath(
      'Detective/.agent-artifacts/project-knowledge-base',
      'Detective/.agent-artifacts/requirements/output/epic-04/Detective/.agent-artifacts/project-knowledge-base',
      known
    ),
    'Detective/.agent-artifacts/project-knowledge-base'
  );
  assert.equal(
    findBrokenLocalLinkTarget(
      'Detective/.agent-artifacts/project-knowledge-base',
      'Detective/.agent-artifacts/requirements/output/epic-04/spec.md',
      known
    ),
    null
  );
  assert.equal(
    findBrokenLocalLinkTarget('file:///C:/Users/demo/Spec%20Doc.docx', 'docs/spec.md', known),
    null
  );
});

test('createLinkActionController routes local file:/// links to onOpenExternalUrl and never opens the current file', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const fileHref =
    'file:///C:/Users/KhanhChuNgoc/OneDrive%20-%20NASHTECH/Shortcuts/Dec2026%20copy%20of%20UTB_LightWeight_SRS.docx';
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', fileHref);
  docEl.appendChild(anchor);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const openedViaHost: string[] = [];
  const openedTabs: string[] = [];
  const errors: string[] = [];

  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'docs/spec.md',
    {
      readFile: async () => '# Current Spec',
      renderMarkdown: (md) => md,
      onOpenInTab: (relPath) => {
        openedTabs.push(relPath);
      },
      onOpenExternalUrl: async (url) => {
        openedViaHost.push(url);
      },
      onExternalLinkError: (msg) => {
        errors.push(msg);
      },
    }
  );

  const handled = await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  assert.equal(handled, true);
  assert.deepEqual(openedViaHost, [fileHref]);
  assert.deepEqual(openedTabs, []);
  assert.deepEqual(errors, []);
  assert.equal(root.querySelector('.sb-link-modal'), null);

  // When host rejects (e.g. web adapter blocking file://), surface the error via onExternalLinkError.
  const webErrors: string[] = [];
  const webController = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'docs/spec.md',
    {
      readFile: async () => '# Current Spec',
      renderMarkdown: (md) => md,
      onOpenInTab: () => {},
      onOpenExternalUrl: async () => {
        throw new Error('Blocked external URL with unsupported scheme');
      },
      onExternalLinkError: (msg) => {
        webErrors.push(msg);
      },
    }
  );
  await webController.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(webErrors, ['Blocked external URL with unsupported scheme']);
  assert.equal(root.querySelector('.sb-link-modal'), null);
});

test('bottom sheet passes resolved targetPath to afterRender and ignores Escape while an image lightbox is open', async () => {
  const doc = new MockDoc();
  const root = new MockEl('div', doc);
  root.className = 'sb-root';
  const docEl = new MockEl('div', doc);
  const anchor = new MockEl('a', doc);
  anchor.setAttribute('href', './nested/gui-spec.md');
  docEl.appendChild(anchor);
  root.appendChild(docEl);
  doc.body.appendChild(root);

  const afterRenderCalls: Array<{ markdown: string; targetPath?: string }> = [];
  const controller = createLinkActionController(
    docEl as unknown as HTMLElement,
    () => 'docs/index.md',
    {
      readFile: async () => '![Screen](./screen.png)',
      renderMarkdown: (md) => `<figure class="spec-image-figure"><img class="spec-inline-img" src="./screen.png" alt="${md}"></figure>`,
      afterRender: (_bodyEl, markdown, targetPath) => {
        afterRenderCalls.push({ markdown, targetPath });
      },
      onOpenInTab: () => {},
    }
  );

  await controller.handleLinkClick(
    anchor as unknown as HTMLAnchorElement,
    { preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent
  );
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(afterRenderCalls.length, 1);
  assert.equal(afterRenderCalls[0].targetPath, 'docs/nested/gui-spec.md');
  assert.ok(root.querySelector('.sb-link-modal'), 'expected bottom sheet to be open');

  // Simulate an open image lightbox on top of the bottom sheet.
  const lightbox = new MockEl('div', doc);
  lightbox.className = 'sb-lightbox-backdrop';
  doc.body.appendChild(lightbox);

  const keyHandlers = [...(doc.listeners.get('keydown') ?? [])];
  for (const fn of keyHandlers) fn({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.ok(root.querySelector('.sb-link-modal'), 'Escape should not close bottom sheet while lightbox is open');

  // Once the lightbox closes, Escape should dismiss the bottom sheet.
  lightbox.remove();
  for (const fn of [...(doc.listeners.get('keydown') ?? [])]) {
    fn({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  }
  assert.equal(root.querySelector('.sb-link-modal'), null);
});




