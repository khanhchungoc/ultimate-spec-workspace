import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDiagramEmbed,
  classifyDiagramFence,
  isMermaidFile,
  mountDiagramCard,
} from '../src/diagrams/diagramRouter.ts';
import { DIAGRAM_HOST_TIMEOUTS } from '../src/diagrams/diagramRouter.ts';
import { injectDiagramHostScript } from '../src/diagrams/diagramInteraction.ts';
import { injectSandboxCsp, SANDBOX_CSP_META } from '../src/diagrams/htmlPreview.ts';
import {
  buildUltimateDiagramHtml,
  detectUltimateDiagram,
} from '../src/diagrams/ultimateDiagram/renderer.ts';

class MockClassList {
  private set = new Set<string>();
  syncFromClassName(className: string): void {
    this.set = new Set(className.split(/\s+/).filter(Boolean));
  }
  add(...tokens: string[]): void {
    for (const t of tokens) this.set.add(t);
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
  }
  toggle(token: string, force?: boolean): boolean {
    if (force === true) {
      this.set.add(token);
      return true;
    }
    if (force === false) {
      this.set.delete(token);
      return false;
    }
    if (this.set.has(token)) {
      this.set.delete(token);
      return false;
    }
    this.set.add(token);
    return true;
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockElement {
  tagName: string;
  ownerDocument: MockDocument;
  children: MockElement[] = [];
  parentNode: MockElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  style: Record<string, string> = {};
  classList = new MockClassList();
  hidden = false;
  tabIndex = 0;
  type = '';
  srcdoc = '';
  href = '';
  download = '';
  value = '';
  contentWindow: { postMessage: (msg: unknown, origin: string) => void } | null = null;
  private _className = '';
  private _textContent = '';
  private _innerHTML = '';

  constructor(tagName: string, doc: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
    if (this.tagName === 'IFRAME') {
      this.contentWindow = { postMessage: () => {} };
    }
  }

  get className(): string {
    return this._className;
  }
  set className(val: string) {
    this._className = val;
    this.classList.syncFromClassName(val);
  }

  get textContent(): string {
    return this._textContent + this.children.map((c) => c.textContent).join('');
  }
  set textContent(val: string) {
    this._textContent = val;
    this.children = [];
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = val;
    this.children = [];
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  prepend(...nodes: MockElement[]): void {
    for (const n of nodes) n.remove();
    this.children = [...nodes, ...this.children];
    for (const n of nodes) n.parentNode = this;
  }

  append(...nodes: MockElement[]): void {
    for (const n of nodes) this.appendChild(n);
  }

  appendChild(child: MockElement): MockElement {
    child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: MockElement[]): void {
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  addEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((l) => l !== listener)
    );
  }

  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const list = this.listeners.get(type) ?? [];
    for (const fn of list) fn({ preventDefault: () => {}, ...event });
  }

  click(): void {
    this.dispatchEvent('click');
  }

  select(): void {}

  focus(): void {}

  contains(node: unknown): boolean {
    return this === node || this.children.some((c) => c.contains(node));
  }

  findAll(predicate: (el: MockElement) => boolean): MockElement[] {
    const out: MockElement[] = [];
    if (predicate(this)) out.push(this);
    for (const child of this.children) {
      out.push(...child.findAll(predicate));
    }
    return out;
  }
}

class MockDocument {
  body: MockElement;
  defaultView: unknown = null;
  fullscreenElement: MockElement | null = null;
  activeElement: MockElement | null = null;
  private listeners = new Map<string, Array<(ev: unknown) => void>>();
  constructor() {
    this.body = new MockElement('body', this);
  }
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }
  addEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((l) => l !== listener));
  }
  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const list = this.listeners.get(type) ?? [];
    for (const fn of list) fn({ preventDefault: () => {}, ...event });
  }
}

test('classifyDiagramEmbed recognizes all supported diagram extensions (case-insensitive)', () => {
  const cases: Array<[string, string, string, string]> = [
    ['![Sequence](./diagrams/seq.html)', 'html', 'Sequence', './diagrams/seq.html'],
    ['  ![Upper HTML](./diagrams/ARCH.HTML)  ', 'html', 'Upper HTML', './diagrams/ARCH.HTML'],
    ['![Flow](./diagrams/flow.mmd)', 'mermaid', 'Flow', './diagrams/flow.mmd'],
    ['![Class](./diagrams/class.mermaid)', 'mermaid', 'Class', './diagrams/class.mermaid'],
    ['![System](./diagrams/sys.drawio)', 'drawio', 'System', './diagrams/sys.drawio'],
    ['![Legacy](./diagrams/legacy.dio)', 'drawio', 'Legacy', './diagrams/legacy.dio'],
    ['![Hybrid SVG](./diagrams/arch.drawio.svg)', 'drawio', 'Hybrid SVG', './diagrams/arch.drawio.svg'],
    ['![Hybrid Upper](./diagrams/arch.DRAWIO.SVG?v=1)', 'drawio', 'Hybrid Upper', './diagrams/arch.DRAWIO.SVG?v=1'],
    ['![Process](./diagrams/order.bpmn)', 'bpmn', 'Process', './diagrams/order.bpmn'],
    ['![Rules](./diagrams/pricing.dmn)', 'dmn', 'Rules', './diagrams/pricing.dmn'],
  ];

  for (const [raw, kind, title, path] of cases) {
    const result = classifyDiagramEmbed(raw);
    assert.deepEqual(result, {
      kind,
      source: 'embed',
      title,
      path,
    });
  }
});

test('classifyDiagramEmbed returns null for regular images and prose paragraphs', () => {
  assert.equal(classifyDiagramEmbed('![Screenshot](./images/ui.png)'), null);
  assert.equal(classifyDiagramEmbed('![Logo](./images/logo.svg)'), null);
  assert.equal(classifyDiagramEmbed('Just a normal prose paragraph mentioning ./seq.html.'), null);
  assert.equal(classifyDiagramEmbed('![One](./a.html)\nExtra line'), null);
  assert.equal(classifyDiagramEmbed(''), null);
});

test('classifyDiagramFence matches mermaid and mmd case-insensitively and rejects others', () => {
  assert.deepEqual(classifyDiagramFence('mermaid', 'graph TD; A-->B;'), {
    kind: 'mermaid',
    source: 'fence',
    title: 'Mermaid Diagram',
    code: 'graph TD; A-->B;',
  });

  assert.deepEqual(classifyDiagramFence('  MMD  ', 'sequenceDiagram\nA->>B: Hi'), {
    kind: 'mermaid',
    source: 'fence',
    title: 'Mermaid Diagram',
    code: 'sequenceDiagram\nA->>B: Hi',
  });

  assert.equal(classifyDiagramFence('ts', 'const x = 1;'), null);
  assert.equal(classifyDiagramFence('html', '<div></div>'), null);
  assert.equal(classifyDiagramFence(undefined, 'plain code'), null);
});

test('mountDiagramCard mounts sandboxed HTML iframe without allow-same-origin and wires controls', () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;

  const opened: string[] = [];

  const handle = mountDiagramCard(
    host,
    { kind: 'html', source: 'embed', title: 'Seq', path: './diagrams/seq.html' },
    '<html><body>Init</body></html>',
    {
      onOpenSource: (p) => opened.push(p),
    }
  );

  const iframe = handle.getIframe() as unknown as MockElement | null;
  assert.ok(iframe);
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts allow-downloads');
  assert.equal(iframe.getAttribute('allow'), 'clipboard-write');
  assert.equal(iframe.getAttribute('sandbox')?.includes('allow-same-origin'), false);
  assert.ok(iframe.srcdoc.includes(SANDBOX_CSP_META));
  assert.equal(iframe.srcdoc, injectDiagramHostScript(injectSandboxCsp('<html><body>Init</body></html>')));

  handle.updateContent('<html><body>Updated</body></html>');
  assert.ok(iframe.srcdoc.includes(SANDBOX_CSP_META));
  assert.equal(iframe.srcdoc, injectDiagramHostScript(injectSandboxCsp('<html><body>Updated</body></html>')));

  const hostMock = host as unknown as MockElement;
  const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
  const labels = buttons.map((b) => b.getAttribute('aria-label') ?? '');
  // Fullscreen lives in the card corner, not the toolbar; no Export PNG / Quote.
  assert.deepEqual(labels.filter((l) => !l.includes('Full screen') && !l.includes('Exit Fullscreen')), ['Open diagram source']);
  assert.ok(labels.some((l) => l.includes('Full screen')));

  const fsBtn = buttons.find((b) => b.classList.contains('sb-diagram-fullscreen-btn'))!;
  const card = hostMock.children[0];
  assert.equal(fsBtn.parentNode === card, true);
  fsBtn.click(); // Fullscreen
  assert.equal(card.classList.contains('sb-diagram-fullscreen'), true);
  fsBtn.click(); // Exit Fullscreen
  assert.equal(card.classList.contains('sb-diagram-fullscreen'), false);

  buttons.find((b) => b.textContent === 'Open Source')!.click();
  assert.deepEqual(opened, ['./diagrams/seq.html']);

  handle.destroy();
  assert.equal(hostMock.children.length, 0);
});

test('a plain HTML page in a card may run its own scripts under the host CSP, and has a white background', () => {
  const doc = new MockDocument();
  (doc as unknown as { querySelector: unknown }).querySelector = (sel: string) => (sel.startsWith('script') ? { nonce: 'abc123' } : null);
  const host = doc.createElement('div') as unknown as HTMLElement;
  const page = '<html><body><script>document.body.append("Sign in");</script></body></html>';
  const handle = mountDiagramCard(host, { kind: 'html', source: 'embed', title: 'Page', path: 'page.html' }, page);
  const iframe = handle.getIframe() as unknown as MockElement;
  assert.ok(iframe.srcdoc.includes('<script nonce="abc123">document.body.append'));
  assert.equal(iframe.getAttribute('sandbox')?.includes('allow-same-origin'), false);
  assert.ok(iframe.className.includes('sb-diagram-page-iframe'));
  // The file is read after the card shows, so an update must do the same.
  handle.updateContent(page.replace('Sign in', 'Sign out'));
  assert.ok(iframe.srcdoc.includes('<script nonce="abc123">document.body.append("Sign out")'));
  handle.destroy();
});

test('mountDiagramCard sends unsupported Mermaid diagrams to the default Mermaid runtime', async () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;
  const prevMermaid = (globalThis as Record<string, unknown>).mermaid;
  const rendered: string[] = [];
  (globalThis as Record<string, unknown>).mermaid = {
    initialize() {},
    async render(_id: string, code: string) {
      rendered.push(code);
      return { svg: '<svg data-renderer="default-mermaid"></svg>' };
    },
  };

  try {
    const handle = mountDiagramCard(
      host,
      { kind: 'mermaid', source: 'embed', title: 'Class', path: './class.mmd' },
      'classDiagram\n  Animal <|-- Duck',
    );

    await new Promise((resolve) => setTimeout(resolve, 10));

    const hostMock = host as unknown as MockElement;
    const stage = hostMock.findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.deepEqual(rendered, ['classDiagram\n  Animal <|-- Duck']);
    assert.equal(stage.innerHTML, '<svg data-renderer="default-mermaid"></svg>');
    handle.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
    } else {
      delete (globalThis as Record<string, unknown>).mermaid;
    }
  }
});

test('mountDiagramCard initializes global mermaid with strict securityLevel and supports zoom/reset', async () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;
  const prevMermaid = (globalThis as Record<string, unknown>).mermaid;
  const initCalls: unknown[] = [];

  (globalThis as Record<string, unknown>).mermaid = {
    initialize(cfg: unknown) {
      initCalls.push(cfg);
    },
    async render(_id: string, code: string) {
      return { svg: `<svg data-code="${code.length}"></svg>` };
    },
  };

  try {
    const handle = mountDiagramCard(
      host,
      { kind: 'mermaid', source: 'embed', title: 'State Diagram', path: './state.mmd' },
      'classDiagram\nA <|-- B',
      { theme: 'dark' }
    );

    await new Promise((r) => setTimeout(r, 10));

    assert.deepEqual(initCalls, [
      { startOnLoad: false, securityLevel: 'strict', theme: 'dark' },
    ]);

    const hostMock = host as unknown as MockElement;
    const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON' && !el.classList.contains('sb-diagram-fullscreen-btn'));
    assert.deepEqual(
      buttons.map((b) => b.textContent),
      ['Zoom +', 'Zoom -', 'Reset', 'Export SVG', 'Open Source']
    );

    const stage = hostMock.findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.equal(stage.innerHTML, '<svg data-code="21"></svg>');

    buttons[0].click(); // Zoom +
    assert.equal(stage.style.transform, 'translate(0px, 0px) scale(1)');
    buttons[2].click(); // Reset
    assert.equal(stage.style.transform, 'translate(0px, 0px) scale(0.8)');

    handle.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
    } else {
      delete (globalThis as Record<string, unknown>).mermaid;
    }
  }
});

test('mountDiagramCard renders drawio, bpmn, and dmn offline cards with Open in IDE Extension', () => {
  const doc = new MockDocument();

  for (const [kind, path, content] of [
    ['drawio', './arch.drawio.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
    ['bpmn', './order.bpmn', '<definitions></definitions>'],
    ['dmn', './rules.dmn', '<definitions></definitions>'],
  ] as const) {
    const host = doc.createElement('div') as unknown as HTMLElement;
    const opened: string[] = [];

    const handle = mountDiagramCard(
      host,
      { kind, source: 'embed', title: `${kind.toUpperCase()} Spec`, path },
      content,
      {
        onOpenSource: (p) => opened.push(p),
      }
    );

    assert.equal(handle.getIframe(), null);
    const hostMock = host as unknown as MockElement;
    const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON' && !el.classList.contains('sb-diagram-fullscreen-btn'));
    assert.deepEqual(buttons.map((b) => b.textContent), ['Open in IDE Extension']);

    buttons[0].click();
    assert.deepEqual(opened, [path]);

    const wrap = hostMock.findAll((el) => el.className.includes('sb-diagram-offline-wrap'))[0];
    if (kind === 'drawio') {
      assert.ok(wrap.innerHTML.includes('sb-diagram-preview-img'));
    }

    handle.destroy();
  }
});

test('isMermaidFile detects .mmd and .mermaid paths', () => {
  assert.equal(isMermaidFile('diagrams/flow.mmd'), true);
  assert.equal(isMermaidFile('diagrams/class.MERMAID?v=1#top'), true);
  assert.equal(isMermaidFile('specs/readme.md'), false);
  assert.equal(isMermaidFile('diagrams/flow.html'), false);
});

test('detectUltimateDiagram and buildUltimateDiagramHtml support all 7 Ultimate Diagram types and reject unsupported ones', async () => {
  assert.equal(detectUltimateDiagram('flowchart LR\nA-->B').kind, 'flowchart');
  assert.equal(detectUltimateDiagram('%% @type usecase\nflowchart LR\nA([User])-->uc1((Login))').kind, 'usecase');
  assert.equal(detectUltimateDiagram('sequenceDiagram\nAlice->>Bob: Hi').kind, 'sequence');
  assert.equal(detectUltimateDiagram('erDiagram\nUSER ||--o{ ORDER : places').kind, 'erd');
  assert.equal(detectUltimateDiagram('C4Context\nPerson(u, "User")').kind, 'c4');
  assert.equal(detectUltimateDiagram('gantt\ntitle Roadmap\nsection S\nTask :t1, 2026-01-01, 3d').kind, 'gantt');

  assert.equal(detectUltimateDiagram('stateDiagram-v2\n[*] --> Active').kind, 'state');
  assert.equal(detectUltimateDiagram('classDiagram\nClass01 <|-- Class02').kind, '');
  assert.equal(detectUltimateDiagram('pie\n"A": 50\n"B": 50').kind, '');

  const built = await buildUltimateDiagramHtml('flowchart', 'flowchart LR\n  A[Start] --> B[End]', {
    title: 'Checkout Flow',
    theme: 'dark',
  });
  assert.ok(built.html.includes('name="sb-mermaid-host"'));
  assert.ok(built.html.includes('data-theme","dark"'));
  assert.ok(built.html.includes('Checkout Flow'));
  assert.ok(built.html.includes('id="diagram-data"'));
  assert.ok(!built.html.includes('__SB_DATA__'));
  assert.ok(!built.html.includes('__SB_TITLE__'));
  assert.ok(!built.html.includes('__SB_THEME__'));
});

test('mountDiagramCard mounts supported mermaid diagrams in sandboxed Ultimate Diagram iframe with editable controls and save bridge', async () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;
  const saved: string[] = [];
  const edited: number[] = [];

  const handle = mountDiagramCard(
    host,
    { kind: 'mermaid', source: 'fence', title: 'Flow', code: 'flowchart LR\n  A[Start] --> B[End]' },
    undefined,
    {
      theme: 'light',
      standalone: true,
      onEditSource: () => edited.push(1),
      onSaveMermaidDiagram: (mmd) => {
        saved.push(mmd);
      },
    }
  );

  await new Promise((r) => setTimeout(r, 30));

  const iframe = handle.getIframe() as unknown as MockElement | null;
  assert.ok(iframe, 'expected Ultimate Diagram iframe to be mounted');
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts allow-downloads');
  assert.equal(iframe.getAttribute('allow'), 'clipboard-write');
  assert.equal(iframe.getAttribute('sandbox')?.includes('allow-same-origin'), false);
  assert.equal(iframe.getAttribute('data-ultimate-kind'), 'flowchart');
  assert.ok(String(iframe.srcdoc).includes(SANDBOX_CSP_META));
  assert.ok(String(iframe.srcdoc).includes('name="sb-mermaid-host"'));
  assert.doesNotMatch(String(iframe.srcdoc), /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|127\.0\.0\.1/);

  const hostMock = host as unknown as MockElement;
  const card = hostMock.findAll((el) => el.className.includes('sb-diagram-card'))[0];
  assert.ok(card.classList.contains('sb-diagram-standalone'));

  const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
  assert.deepEqual(
    buttons.filter((b) => !b.classList.contains('sb-diagram-fullscreen-btn')).map((b) => b.textContent),
    []
  );
  assert.equal(edited.length, 0);

  handle.destroy();
  assert.deepEqual(saved, []);
});

test('mountDiagramCard omits .sb-diagram-bar on all diagram kinds and shows .sb-diagram-floating-toolbar only when selected', () => {
  const doc = new MockDocument();
  const outside = doc.createElement('p') as unknown as MockElement;

  for (const [descriptor, content, standalone] of [
    [{ kind: 'html', source: 'embed', title: 'Seq', path: './seq.html' }, '<html><body>Hi</body></html>', false],
    [{ kind: 'mermaid', source: 'embed', title: 'Flow', path: './flow.mmd' }, 'classDiagram\nA <|-- B', false],
    [{ kind: 'drawio', source: 'embed', title: 'Arch', path: './arch.drawio.svg' }, '<svg></svg>', false],
  ] as const) {
    const host = doc.createElement('div') as unknown as HTMLElement;
    const handle = mountDiagramCard(host, descriptor, content, { standalone });

    const hostMock = host as unknown as MockElement;
    const card = hostMock.children[0];
    assert.equal(hostMock.findAll((el) => el.classList.contains('sb-diagram-bar')).length, 0);

    const toolbar = hostMock.findAll((el) => el.classList.contains('sb-diagram-floating-toolbar'))[0];
    assert.ok(toolbar, `expected floating toolbar for ${descriptor.kind}`);
    assert.equal(toolbar.hidden, true);
    assert.equal(card.classList.contains('is-diagram-active'), false);
    assert.equal(card.classList.contains('is-diagram-selected'), false);

    const shield = hostMock.findAll((el) => el.classList.contains('sb-diagram-shield'))[0];
    assert.ok(shield);
    shield.click();

    assert.equal(card.classList.contains('is-diagram-active'), true);
    assert.equal(card.classList.contains('is-diagram-selected'), true);
    assert.equal(toolbar.hidden, false);

    // Clicking a button inside the floating toolbar keeps the card selected.
    const firstBtn = toolbar.findAll((el) => el.tagName === 'BUTTON')[0];
    if (firstBtn) {
      doc.dispatchEvent('pointerdown', { target: firstBtn });
      assert.equal(toolbar.hidden, false);
    }

    // Clicking outside deselects the card and hides the floating toolbar.
    doc.dispatchEvent('pointerdown', { target: outside });
    assert.equal(card.classList.contains('is-diagram-active'), false);
    assert.equal(card.classList.contains('is-diagram-selected'), false);
    assert.equal(toolbar.hidden, true);

    // Re-select then press Escape to deselect and hide.
    shield.click();
    assert.equal(toolbar.hidden, false);
    doc.dispatchEvent('keydown', { key: 'Escape' });
    assert.equal(card.classList.contains('is-diagram-active'), false);
    assert.equal(card.classList.contains('is-diagram-selected'), false);
    assert.equal(toolbar.hidden, true);

    handle.destroy();
  }
});

test('standalone HTML and Mermaid diagrams open interactive without fullscreen or in-card Open Source', async () => {
  const doc = new MockDocument();
  for (const [descriptor, content] of [
    [{ kind: 'html', source: 'embed', title: 'Flow', path: './flow.html' }, '<html><body></body></html>'],
    [{ kind: 'mermaid', source: 'embed', title: 'Gantt', path: './gantt.mmd' }, 'gantt\ntitle Roadmap\nsection S\nTask :t1, 2026-01-01, 3d'],
  ] as const) {
    const host = doc.createElement('div');
    let focusCount = 0;
    const originalCreateElement = doc.createElement.bind(doc);
    doc.createElement = (tag: string) => {
      const el = originalCreateElement(tag);
      el.focus = () => { focusCount++; };
      return el;
    };
    const handle = mountDiagramCard(host as unknown as HTMLElement, descriptor, content, {
      standalone: true,
      onOpenSource: () => {},
    });
    doc.createElement = originalCreateElement;

    const card = host.children[0];
    const shield = card.findAll((el) => el.classList.contains('sb-diagram-shield'))[0];
    assert.equal(card.classList.contains('sb-diagram-standalone'), true);
    assert.equal(card.classList.contains('sb-diagram-fullscreen'), false);
    assert.equal(card.findAll((el) => el.classList.contains('sb-diagram-fullscreen-btn')).length, 0);
    assert.equal(card.findAll((el) => el.classList.contains('sb-diagram-open-btn')).length, 0);
    assert.equal(card.classList.contains('is-diagram-active'), true);
    assert.equal(shield.classList.contains('is-off'), true);
    assert.equal(focusCount, 0);

    doc.dispatchEvent('pointerdown', { target: doc.body });
    assert.equal(shield.classList.contains('is-off'), true);

    if (descriptor.kind === 'mermaid') {
      await new Promise((resolve) => setTimeout(resolve, 50));
      handle.updateContent(content);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(card.findAll((el) => el.classList.contains('sb-diagram-open-btn')).length, 0);
      assert.equal(card.findAll((el) => el.classList.contains('sb-diagram-fullscreen-btn')).length, 0);
    }
    handle.destroy();
    assert.equal(host.children.length, 0);
  }
});

test('flowcharts without swimlane subgraphs lay out boxes view by default while multi-lane subgraphs use swimlane view', async () => {
  const plain = await buildUltimateDiagramHtml('flowchart', 'flowchart TD\n  A[Start] --> B[End]');
  assert.match(plain.html, /"bx":\s*\d+/);

  const laned = await buildUltimateDiagramHtml(
    'flowchart',
    'flowchart TD\n  subgraph User\n    A[Start]\n  end\n  subgraph System\n    B[End]\n  end\n  A --> B'
  );
  assert.doesNotMatch(laned.html, /"bx":\s*\d+/);
});

// ---- Host Contract v1 ----

const VALID_HTML =
  '<html><body><button id="btn-save"></button><script id="diagram-data" type="application/json">{}</script></body></html>';

function setupHosted(
  kind: 'html' | 'mermaid',
  callbacks: Parameters<typeof mountDiagramCard>[3] = {}
) {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const winListeners: Array<(ev: unknown) => void> = [];
  (globalThis as { window?: unknown }).window = {
    addEventListener: (t: string, fn: (ev: unknown) => void) => {
      if (t === 'message') winListeners.push(fn);
    },
    removeEventListener: (t: string, fn: (ev: unknown) => void) => {
      const i = winListeners.indexOf(fn);
      if (t === 'message' && i >= 0) winListeners.splice(i, 1);
    },
  };
  const doc = new MockDocument();
  doc.defaultView = (globalThis as { window?: unknown }).window;
  const host = doc.createElement('div') as unknown as HTMLElement;
  const handle = mountDiagramCard(
    host,
    kind === 'html'
      ? { kind: 'html', source: 'embed', title: 'F', path: 'flow.html' }
      : { kind: 'mermaid', source: 'embed', title: 'F', path: 'flow.mmd' },
    kind === 'html' ? VALID_HTML : 'flowchart LR\n  A[Start] --> B[End]',
    { theme: 'light', standalone: true, ...callbacks }
  );
  return { handle, winListeners, prevWindow, host, doc };
}

function mounted(setup: ReturnType<typeof setupHosted>) {
  const iframe = setup.handle.getIframe() as unknown as MockElement;
  const posted: Array<Record<string, unknown>> = [];
  iframe.contentWindow = { postMessage: (m: unknown) => posted.push(m as Record<string, unknown>) };
  const send = (data: unknown, source: unknown = iframe.contentWindow) => {
    for (const fn of setup.winListeners) fn({ data, source });
  };
  return { iframe, posted, send, load: () => iframe.dispatchEvent('load') };
}

function restore(setup: ReturnType<typeof setupHosted>) {
  setup.handle.destroy();
  if (setup.prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
  else (globalThis as { window?: unknown }).window = setup.prevWindow;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

const EMBED_HTML = VALID_HTML.replace('<html>', '<html><head><meta name="diagram-host-views" content="full embed"></head>');
const byClass = (s: ReturnType<typeof setupHosted>, cls: string) =>
  (s.host as unknown as MockElement).findAll((e) => e.classList.contains(cls))[0];

test('embed view: the hello asks for it, and Edit, Done switch between the editor and the figure', () => {
  const s = setupHosted('html', { standalone: false, onSaveHtmlDiagram: () => {} });
  try {
    s.handle.updateContent(EMBED_HTML);
    const m = mounted(s);
    m.load();
    assert.equal(m.posted[0].view, 'embed');
    assert.deepEqual(m.posted[1], { type: 'set-theme', theme: 'light' });

    const card = byClass(s, 'sb-diagram-card');
    const edit = byClass(s, 'sb-diagram-edit-btn');
    const fullscreen = byClass(s, 'sb-diagram-fullscreen-btn');
    assert.equal(card.classList.contains('sb-diagram-embed'), true);
    assert.equal(edit.hidden, false);

    edit.click();
    assert.deepEqual(m.posted.at(-1), { type: 'diagram-set-view', view: 'full' });
    assert.equal(card.classList.contains('sb-diagram-fullscreen'), true);
    assert.equal(fullscreen.textContent, 'Done');
    // Escape in the editor closes a menu or a label there, never the editor
    m.send({ type: 'sb-diagram-escape' });
    assert.equal(card.classList.contains('is-diagram-editing'), true);
    // A page that loads again while the editor is open opens as the editor
    m.load();
    assert.equal(m.posted.filter((p) => p.type === 'diagram-host-hello').at(-1)!.view, 'full');

    fullscreen.click();
    assert.deepEqual(m.posted.filter((p) => p.type === 'diagram-set-view').at(-1), { type: 'diagram-set-view', view: 'embed' });
    assert.equal(card.classList.contains('is-diagram-editing'), false);
    assert.equal(card.classList.contains('sb-diagram-fullscreen'), false);

    // A file saved before the skill had the view goes back to the old preview
    s.handle.updateContent(VALID_HTML);
    m.load();
    assert.equal('view' in m.posted.at(-1)!, false);
    assert.equal(card.classList.contains('sb-diagram-embed'), false);
    assert.equal(fullscreen.parentNode, card);
  } finally {
    restore(s);
  }
});

test('embed view: no Edit button where a diagram cannot be saved', () => {
  const s = setupHosted('html', { standalone: false });
  try {
    s.handle.updateContent(EMBED_HTML);
    assert.equal(byClass(s, 'sb-diagram-edit-btn').hidden, true);
    assert.equal(byClass(s, 'sb-diagram-fit-btn').hidden, false);
  } finally {
    restore(s);
  }
});

test('embed view: diagram-size sets the frame height and Fit takes back a height set by hand', () => {
  const s = setupHosted('html', { standalone: false });
  try {
    s.handle.updateContent(EMBED_HTML);
    const m = mounted(s);
    m.load();
    assert.equal(m.iframe.style.visibility, 'hidden');
    m.send({ type: 'diagram-size', width: 'wide', height: 200, padX: 16, padY: 16 });
    assert.equal(m.iframe.style.visibility, 'hidden');
    m.send({ type: 'diagram-size', width: 200, height: 100, padX: 16, padY: 16 });
    assert.equal(m.iframe.style.height, '116px');
    assert.equal(m.iframe.style.visibility, '');

    const handle = byClass(s, 'sb-diagram-resize-handle');
    handle.dispatchEvent('keydown', { key: 'ArrowUp', stopPropagation: () => {} });
    assert.equal(m.iframe.style.height, '92px');
    byClass(s, 'sb-diagram-fit-btn').click();
    assert.equal(m.iframe.style.height, '116px');
    assert.deepEqual(m.posted.at(-1), { type: 'diagram-fit', animate: true });
  } finally {
    restore(s);
  }
});

test('Escape from the diagram frame exits fullscreen, but foreign frames cannot', () => {
  const s = setupHosted('html', { standalone: false });
  try {
    const m = mounted(s);
    const card = s.handle.getCard() as unknown as MockElement;
    const fullscreen = card.findAll((el) => el.classList.contains('sb-diagram-fullscreen-btn'))[0];
    fullscreen.click();
    assert.equal(card.classList.contains('sb-diagram-fullscreen'), true);
    m.send({ type: 'sb-diagram-escape' }, { foreign: true });
    assert.equal(card.classList.contains('sb-diagram-fullscreen'), true);
    m.send({ type: 'sb-diagram-escape' });
    assert.equal(card.classList.contains('sb-diagram-fullscreen'), false);
  } finally {
    restore(s);
  }
});

test('html card: hello on load, ready, dirty and updateContent source', () => {
  const dirties: boolean[] = [];
  const s = setupHosted('html', { onDirtyChange: (d) => dirties.push(d) });
  try {
    const m = mounted(s);
    m.load();
    assert.deepEqual(m.posted[0], { type: 'diagram-host-hello', version: 1, mode: 'html', source: VALID_HTML });
    assert.equal(s.handle.isHosted(), false);
    m.send({ type: 'diagram-host-ready', version: 1, mode: 'html' });
    assert.equal(s.handle.isHosted(), true);
    m.send({ type: 'diagram-dirty', dirty: true });
    assert.equal(s.handle.isDirty(), true);
    m.send({ type: 'diagram-dirty', dirty: true, }, { foreign: true });
    assert.deepEqual(dirties, [true]);
    s.handle.updateContent('<p>next</p>');
    m.load();
    assert.equal(m.posted[1].source, '<p>next</p>');
    assert.equal(s.handle.isHosted(), false);
    assert.equal(s.handle.isDirty(), false);
    assert.deepEqual(dirties, [true, false]);
  } finally {
    restore(s);
  }
});

test('html card: save ok / invalid / oversize / throw / no callback / foreign source', async () => {
  const saved: Array<[string, string]> = [];
  let fail: Error | null = null;
  const s = setupHosted('html', {
    onSaveHtmlDiagram: async (p, h) => {
      if (fail) throw fail;
      saved.push([p, h]);
    },
  });
  try {
    const m = mounted(s);
    s.doc.activeElement = m.iframe;
    const html2 = VALID_HTML + '<!-- v2 -->';
    m.send({ type: 'save-html-diagram', html: html2 });
    await tick();
    assert.deepEqual(saved, [['flow.html', html2]]);
    assert.deepEqual(m.posted.at(-1), { type: 'save-confirmed' });
    m.load();
    assert.equal(m.posted.at(-1)!.source, html2);

    m.send({ type: 'save-html-diagram', html: '<p>diagram-data only</p>' });
    m.send({ type: 'save-html-diagram', html: 42 });
    m.send({ type: 'save-html-diagram', html: VALID_HTML + 'x'.repeat(20 * 1024 * 1024) });
    await tick();
    assert.equal(saved.length, 1);
    assert.equal(m.posted.filter((p) => p.type === 'save-failed').length, 3);

    fail = new Error('disk full');
    m.send({ type: 'save-html-diagram', html: VALID_HTML });
    await tick();
    assert.deepEqual(m.posted.at(-1), { type: 'save-failed', message: 'disk full' });

    const before = m.posted.length;
    m.send({ type: 'save-html-diagram', html: VALID_HTML }, {});
    await tick();
    assert.equal(m.posted.length, before);

    s.handle.updateCallbacks({});
    m.send({ type: 'save-html-diagram', html: VALID_HTML });
    await tick();
    assert.deepEqual(m.posted.at(-1), { type: 'save-failed', message: 'Saving is not available here' });
  } finally {
    restore(s);
  }
});

test('html card: blocks unsolicited save-html-diagram without user interaction, allows after focus/pointerdown or requestSave', async () => {
  const saved: Array<[string, string]> = [];
  const s = setupHosted('html', {
    onSaveHtmlDiagram: (p, h) => {
      saved.push([p, h]);
    },
  });
  try {
    const m = mounted(s);
    // Unsolicited save with no focus and no recent user interaction is rejected.
    m.send({ type: 'save-html-diagram', html: VALID_HTML });
    await tick();
    assert.equal(saved.length, 0);
    assert.deepEqual(m.posted.at(-1), {
      type: 'save-failed',
      message: 'Save requires active user interaction with the diagram',
    });

    // Host-initiated requestSave() succeeds even when iframe is not focused.
    m.send({ type: 'diagram-host-ready', version: 1, mode: 'html' });
    m.send({ type: 'diagram-dirty', dirty: true });
    const req = s.handle.requestSave();
    m.send({ type: 'save-html-diagram', html: VALID_HTML + '<!-- host -->' });
    assert.equal(await req, true);
    assert.equal(saved.length, 1);

    // Recent pointerdown interaction inside the iframe authorizes save.
    m.iframe.dispatchEvent('pointerdown');
    m.send({ type: 'save-html-diagram', html: VALID_HTML + '<!-- pointer -->' });
    await tick();
    assert.equal(saved.length, 2);
    assert.deepEqual(m.posted.at(-1), { type: 'save-confirmed' });
    assert.equal(s.handle.isDirty(), false);
  } finally {
    restore(s);
  }
});

test('html card: diagram-initiated save and host requestSave both clear dirty state and confirm', async () => {
  const saved: string[] = [];
  const dirties: boolean[] = [];
  const s = setupHosted('html', {
    onSaveHtmlDiagram: (_p, html) => {
      saved.push(html);
    },
    onDirtyChange: (d) => dirties.push(d),
  });
  try {
    const m = mounted(s);
    m.load();
    m.send({ type: 'diagram-host-ready', version: 1, mode: 'html' });
    m.iframe.dispatchEvent('pointerdown');

    // 1. Diagram-initiated save (clicking Save inside the diagram)
    m.send({ type: 'diagram-dirty', dirty: true });
    assert.equal(s.handle.isDirty(), true);
    m.send({ type: 'save-html-diagram', html: VALID_HTML + '<!-- a -->' });
    await tick();
    assert.equal(saved.length, 1);
    assert.equal(s.handle.isDirty(), false);
    assert.deepEqual(dirties, [true, false]);
    assert.deepEqual(m.posted.at(-1), { type: 'save-confirmed' });

    // 2. Host-initiated save (clicking Save in the navbar / Ctrl+S)
    m.send({ type: 'diagram-dirty', dirty: true });
    assert.equal(s.handle.isDirty(), true);
    const pending = s.handle.requestSave();
    assert.deepEqual(m.posted.at(-1), { type: 'diagram-save-request' });
    m.send({ type: 'save-html-diagram', html: VALID_HTML + '<!-- b -->' });
    assert.equal(await pending, true);
    assert.equal(saved.length, 2);
    assert.equal(s.handle.isDirty(), false);
    assert.deepEqual(dirties, [true, false, true, false]);
    assert.deepEqual(m.posted.at(-1), { type: 'save-confirmed' });
  } finally {
    restore(s);
  }
});

test('requestSave resolves true on confirm, false on failure/timeout, !dirty when idle', async () => {
  const prev = DIAGRAM_HOST_TIMEOUTS.save;
  DIAGRAM_HOST_TIMEOUTS.save = 30;
  let fail = false;
  const s = setupHosted('html', {
    onSaveHtmlDiagram: () => {
      if (fail) throw new Error('nope');
    },
  });
  try {
    const m = mounted(s);
    assert.equal(await s.handle.requestSave(), true); // not hosted, not dirty
    m.send({ type: 'diagram-host-ready', version: 1, mode: 'html' });
    assert.equal(await s.handle.requestSave(), true); // hosted, clean
    m.send({ type: 'diagram-dirty', dirty: true });

    let p = s.handle.requestSave();
    assert.deepEqual(m.posted.at(-1), { type: 'diagram-save-request' });
    m.send({ type: 'save-html-diagram', html: VALID_HTML });
    assert.equal(await p, true);

    fail = true;
    m.send({ type: 'diagram-dirty', dirty: true });
    p = s.handle.requestSave();
    m.send({ type: 'save-html-diagram', html: VALID_HTML });
    assert.equal(await p, false);

    assert.equal(await s.handle.requestSave(), false); // times out
  } finally {
    DIAGRAM_HOST_TIMEOUTS.save = prev;
    restore(s);
  }
});

test('pickItemAt converts to frame coords (with scale), resolves item, null on timeout/unhosted', async () => {
  const prev = DIAGRAM_HOST_TIMEOUTS.pick;
  DIAGRAM_HOST_TIMEOUTS.pick = 30;
  const s = setupHosted('html');
  try {
    const m = mounted(s);
    const el = m.iframe as unknown as Record<string, unknown>;
    el.getBoundingClientRect = () => ({ left: 100, top: 50, width: 400, height: 300 });
    el.clientWidth = 800; // frame scaled by 0.5
    assert.equal(await s.handle.pickItemAt(1, 1), null); // not hosted
    m.send({ type: 'diagram-host-ready', version: 1, mode: 'html' });

    const p = s.handle.pickItemAt(200, 100);
    const req = m.posted.at(-1)!;
    assert.equal(req.type, 'diagram-pick-at');
    assert.equal(req.x, 200);
    assert.equal(req.y, 100);
    m.send({ type: 'diagram-item-picked', id: 'other', item: null });
    m.send({ type: 'diagram-item-picked', id: req.id, item: { kind: 'node', itemId: 'n12', label: 'Approve order' } });
    assert.deepEqual(await p, { kind: 'node', itemId: 'n12', label: 'Approve order' });

    assert.equal(await s.handle.pickItemAt(200, 100), null); // timeout
  } finally {
    DIAGRAM_HOST_TIMEOUTS.pick = prev;
    restore(s);
  }
});

test('mermaid card: hello without source, save path replies and accepts any string', async () => {
  const saved: string[] = [];
  const s = setupHosted('mermaid', {
    onSaveMermaidDiagram: (m) => {
      saved.push(m);
    },
  });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const m = mounted(s);
    m.load();
    assert.deepEqual(m.posted[0], { type: 'diagram-host-hello', version: 1, mode: 'mermaid' });
    m.send({ type: 'save-mermaid-diagram', mermaid: 'flowchart LR\n  A --> C' });
    await tick();
    assert.deepEqual(saved, ['flowchart LR\n  A --> C']);
    assert.deepEqual(m.posted.at(-1), { type: 'save-confirmed' });
    m.send({ type: 'save-mermaid-diagram', mermaid: 'x'.repeat(2 * 1024 * 1024 + 1) });
    m.send({ type: 'save-html-diagram', html: VALID_HTML });
    await tick();
    assert.equal(saved.length, 1);
    assert.equal(m.posted.at(-1)!.type, 'save-failed');
  } finally {
    restore(s);
  }
});

test('mountDiagramCard renders Mermaid inside a scoped offscreen container and removes it on parse error', async () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;
  const prevMermaid = (globalThis as Record<string, unknown>).mermaid;
  let capturedContainer: MockElement | undefined;

  (globalThis as Record<string, unknown>).mermaid = {
    initialize() {},
    async render(id: string, _code: string, container?: Element) {
      capturedContainer = container as unknown as MockElement;
      if (container) {
        const errSvg = doc.createElement('svg');
        (errSvg as unknown as { id: string }).id = `d${id}`;
        errSvg.innerHTML = '<text>Syntax error in text</text>';
        (container as unknown as MockElement).appendChild(errSvg);
      }
      throw new Error('Syntax error in text');
    },
  };

  try {
    const handle = mountDiagramCard(
      host,
      { kind: 'mermaid', source: 'fence', title: 'Mermaid Diagram', code: 'classDiagram\n  broken ->' },
      'classDiagram\n  broken ->',
      { theme: 'light' }
    );

    await new Promise((r) => setTimeout(r, 15));

    assert.ok(capturedContainer, 'expected mermaid.render to receive a scoped offscreen container');
    assert.equal(capturedContainer.parentNode, null, 'offscreen container must be removed from document.body on error');
    assert.equal(doc.body.children.length, 0, 'no leaked error SVG may remain in document.body');

    const hostMock = host as unknown as MockElement;
    const stage = hostMock.findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.ok(stage.innerHTML.includes('sb-diagram-mermaid-offline'));
    assert.ok(stage.innerHTML.includes('Mermaid render failed'));

    handle.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
    } else {
      delete (globalThis as Record<string, unknown>).mermaid;
    }
  }
});

test('mountDiagramCard reuses cached Mermaid SVG for identical theme and source without calling mermaid.render again', async () => {
  const doc = new MockDocument();
  const host1 = doc.createElement('div') as unknown as HTMLElement;
  const host2 = doc.createElement('div') as unknown as HTMLElement;
  const prevMermaid = (globalThis as Record<string, unknown>).mermaid;
  let renderCalls = 0;

  (globalThis as Record<string, unknown>).mermaid = {
    initialize() {},
    async render() {
      renderCalls++;
      return { svg: '<svg><g>cached-shape</g></svg>' };
    },
  };

  try {
    const code = 'classDiagram\n  Idle <|-- Active';
    const h1 = mountDiagramCard(
      host1,
      { kind: 'mermaid', source: 'fence', title: 'State', code },
      code,
      { theme: 'light' }
    );
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(renderCalls, 1);

    const h2 = mountDiagramCard(
      host2,
      { kind: 'mermaid', source: 'fence', title: 'State', code },
      code,
      { theme: 'light' }
    );
    // Cache hit resolves synchronously with zero extra mermaid.render calls
    assert.equal(renderCalls, 1);
    const stage2 = (host2 as unknown as MockElement).findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.ok(stage2.innerHTML.includes('cached-shape'));

    h1.destroy();
    h2.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
    } else {
      delete (globalThis as Record<string, unknown>).mermaid;
    }
  }
});

test('buildUltimateDiagramHtml preserves distinct titles and themes across layout cache hits', async () => {
  const code = 'flowchart TD\n  A[Start] --> B[End]';
  const det = detectUltimateDiagram(code);
  assert.equal(det.kind, 'flowchart');
  const first = await buildUltimateDiagramHtml('flowchart', det.text, { title: 'Flow One', theme: 'light' });
  const second = await buildUltimateDiagramHtml('flowchart', det.text, { title: 'Flow Two', theme: 'dark' });

  assert.equal(first.title, 'Flow One');
  assert.equal(second.title, 'Flow Two');
  assert.ok(first.html.includes('Flow One'));
  assert.ok(second.html.includes('Flow Two'));
  assert.ok(!second.html.includes('Flow One'));
});

test('a plain HTML page in a card gets its local files, a diagram does not, and only the last content shows', async () => {
  const doc = new MockDocument();
  const calls: string[] = [];
  const waiting: Array<() => void> = [];
  const embedAssets = (html: string, pagePath: string) => {
    calls.push(pagePath);
    return new Promise<string>((resolve) => waiting.push(() => resolve(html.replace('a.png', 'data:x'))));
  };
  const flush = async () => {
    waiting.splice(0).reverse().forEach((done) => done());
    await new Promise((r) => setTimeout(r, 0));
  };
  const mount = (html: string) =>
    mountDiagramCard(
      doc.createElement('div') as unknown as HTMLElement,
      { kind: 'html', source: 'embed', title: 'Page', path: '../pages/a.html' },
      html,
      { embedAssets }
    );

  const page = mount('<p>one</p><img src="a.png">');
  const frame = page.getIframe() as unknown as MockElement;
  page.updateContent('<p>two</p><img src="a.png">');
  await flush();
  assert.deepEqual(calls, ['../pages/a.html', '../pages/a.html']);
  assert.ok(frame.srcdoc.includes('<p>two</p><img src="data:x">'));

  page.updateContent('<p>three</p>');
  page.destroy();
  await flush();
  assert.equal(frame.srcdoc, '');

  calls.length = 0;
  const diagram = mount('<script type="application/json" id="diagram-data">{}</script><button id="btn-save"></button><img src="a.png">');
  assert.ok((diagram.getIframe() as unknown as MockElement).srcdoc.includes('src="a.png"'));
  assert.deepEqual(calls, []);
  diagram.destroy();
});

test('standalone HTML diagrams skip hideUntilReady while embedded HTML diagrams hide iframe on mount and updateContent', () => {
  const doc = new MockDocument();

  const standaloneHost = doc.createElement('div') as unknown as HTMLElement;
  const standaloneHandle = mountDiagramCard(
    standaloneHost,
    { kind: 'html', source: 'embed', title: 'Standalone', path: './standalone.html' },
    '<html><body>Init</body></html>',
    { standalone: true }
  );
  const standaloneIframe = standaloneHandle.getIframe() as unknown as MockElement;
  assert.notEqual(standaloneIframe.style.visibility, 'hidden');
  standaloneHandle.updateContent('<html><body>Updated</body></html>');
  assert.notEqual(standaloneIframe.style.visibility, 'hidden');
  standaloneHandle.destroy();

  const embeddedHost = doc.createElement('div') as unknown as HTMLElement;
  const embeddedHandle = mountDiagramCard(
    embeddedHost,
    { kind: 'html', source: 'embed', title: 'Embedded', path: './embedded.html' },
    '<html><body>Init</body></html>',
    { standalone: false }
  );
  const embeddedIframe = embeddedHandle.getIframe() as unknown as MockElement;
  assert.equal(embeddedIframe.style.visibility, 'hidden');
  embeddedIframe.style.visibility = '';
  embeddedHandle.updateContent('<html><body>Updated</body></html>');
  assert.equal(embeddedIframe.style.visibility, 'hidden');
  embeddedHandle.destroy();
});

test('an HTML diagram loads nothing into its frame before its text arrives', () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;
  const handle = mountDiagramCard(host, { kind: 'html', source: 'embed', title: 'Late', path: './late.html' }, undefined);
  const iframe = handle.getIframe() as unknown as MockElement;
  // VS Code can leave a frame blank when a second page replaces the first while that still loads.
  assert.ok(!iframe.srcdoc);
  handle.updateContent('<html><body>Late text</body></html>');
  assert.ok(iframe.srcdoc.includes('Late text'));
  handle.destroy();
});

test('a diagram that fills its box keeps the size of the box, and the diagram fits itself to it', () => {
  const s = setupHosted('html', { standalone: false, fill: true });
  try {
    const m = mounted(s);
    const card = s.handle.getCard() as unknown as MockElement;
    assert.equal(card.classList.contains('sb-diagram-fill'), true);
    m.send({ type: 'sb-diagram-size', contentW: 400, contentH: 1000, chrome: 0 });
    assert.ok(!card.style.maxWidth);
    assert.ok(!(m.iframe as unknown as MockElement).style.height);
    assert.equal(m.posted.some((msg) => msg.type === 'sb-diagram-refit'), true);
  } finally {
    restore(s);
  }
});

test('embedded HTML Ultimate Diagrams use ultimate iframe class and fit portrait containers on sb-diagram-size', () => {
  const s = setupHosted('html', { standalone: false });
  try {
    const m = mounted(s);
    const iframe = m.iframe as unknown as MockElement;
    const card = s.handle.getCard() as unknown as MockElement;
    assert.ok(iframe.className.includes('sb-diagram-ultimate-iframe'));

    (s.host as unknown as Record<string, unknown>).clientWidth = 900;
    (card as unknown as Record<string, unknown>).parentElement = s.host;
    (s.doc.defaultView as Record<string, unknown>).innerHeight = 900;

    m.send({ type: 'sb-diagram-size', contentW: 400, contentH: 1000, chrome: 0 });
    assert.equal(card.classList.contains('sb-diagram-portrait'), true);
    assert.equal(card.classList.contains('sb-diagram-fitted'), true);
    assert.ok(parseInt(card.style.maxWidth, 10) < 900);
    assert.ok(parseInt(iframe.style.height, 10) <= 720);
    assert.ok(parseInt(iframe.style.height, 10) < 900);
    assert.equal(m.posted.some((msg) => msg.type === 'sb-diagram-refit'), true);

    s.handle.updateContent('<html><body>Plain HTML</body></html>');
    assert.equal(card.style.maxWidth, '');
    assert.equal(iframe.style.height, '');
    assert.equal(card.classList.contains('sb-diagram-portrait'), false);
    assert.equal(card.classList.contains('sb-diagram-fitted'), false);
  } finally {
    restore(s);
  }
});

