import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDiagramEmbed,
  classifyDiagramFence,
  isMermaidFile,
  mountDiagramCard,
} from '../src/diagrams/diagramRouter.ts';
import { injectDiagramHostScript } from '../src/diagrams/diagramInteraction.ts';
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

  appendChild(child: MockElement): MockElement {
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
  fullscreenElement: MockElement | null = null;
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
  const quoted: Array<[string, string]> = [];
  const posted: unknown[] = [];

  const handle = mountDiagramCard(
    host,
    { kind: 'html', source: 'embed', title: 'Seq', path: './diagrams/seq.html' },
    '<html><body>Init</body></html>',
    {
      onOpenSource: (p) => opened.push(p),
      onQuoteDiagram: (p, t) => quoted.push([p, t]),
    }
  );

  const iframe = handle.getIframe() as unknown as MockElement | null;
  assert.ok(iframe);
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts');
  assert.equal(iframe.getAttribute('sandbox')?.includes('allow-same-origin'), false);
  assert.equal(iframe.srcdoc, injectDiagramHostScript('<html><body>Init</body></html>'));

  iframe.contentWindow = {
    postMessage: (msg) => posted.push(msg),
  };

  handle.updateContent('<html><body>Updated</body></html>');
  assert.equal(iframe.srcdoc, injectDiagramHostScript('<html><body>Updated</body></html>'));

  const hostMock = host as unknown as MockElement;
  const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
  const labels = buttons.map((b) => b.textContent);
  assert.deepEqual(labels, ['Fullscreen', 'Open Source', 'Export PNG', 'Quote']);

  buttons[0].click(); // Fullscreen
  const card = hostMock.children[0];
  assert.equal(card.classList.contains('sb-diagram-fullscreen'), true);
  buttons[0].click(); // Exit Fullscreen
  assert.equal(card.classList.contains('sb-diagram-fullscreen'), false);

  buttons[1].click(); // Open Source
  assert.deepEqual(opened, ['./diagrams/seq.html']);

  buttons[2].click(); // Export PNG
  assert.deepEqual(posted, [{ type: 'export-png' }]);

  buttons[3].click(); // Quote
  assert.deepEqual(quoted, [['./diagrams/seq.html', 'Seq']]);

  handle.destroy();
  assert.equal(hostMock.children.length, 0);
});

test('mountDiagramCard renders mermaid offline fallback cleanly when mermaid runtime is absent', () => {
  const doc = new MockDocument();
  const host = doc.createElement('div') as unknown as HTMLElement;
  const prevMermaid = (globalThis as Record<string, unknown>).mermaid;
  delete (globalThis as Record<string, unknown>).mermaid;

  try {
    const opened: string[] = [];
    const handle = mountDiagramCard(
      host,
      { kind: 'mermaid', source: 'embed', title: 'Flow', path: './flow.mmd' },
      'graph TD\nA-->B<script>',
      { onOpenSource: (p) => opened.push(p) }
    );

    assert.equal(handle.getIframe(), null);
    const hostMock = host as unknown as MockElement;
    const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
    assert.deepEqual(buttons.map((b) => b.textContent), ['Copy Mermaid', 'Open Source']);
    buttons[1].click();
    assert.deepEqual(opened, ['./flow.mmd']);

    const stage = hostMock.findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.ok(stage.innerHTML.includes('&lt;script&gt;'));
    handle.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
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
      'stateDiagram-v2\n[*] --> Active',
      { theme: 'dark' }
    );

    await new Promise((r) => setTimeout(r, 10));

    assert.deepEqual(initCalls, [
      { startOnLoad: false, securityLevel: 'strict', theme: 'dark' },
    ]);

    const hostMock = host as unknown as MockElement;
    const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
    assert.deepEqual(
      buttons.map((b) => b.textContent),
      ['Zoom +', 'Zoom -', 'Reset', 'Export SVG', 'Export PNG', 'Open Source']
    );

    const stage = hostMock.findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.equal(stage.innerHTML, '<svg data-code="30"></svg>');

    buttons[0].click(); // Zoom +
    assert.equal(stage.style.transform, 'translate(0px, 0px) scale(1.2)');
    buttons[2].click(); // Reset
    assert.equal(stage.style.transform, 'translate(0px, 0px) scale(1)');

    handle.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
    } else {
      delete (globalThis as Record<string, unknown>).mermaid;
    }
  }
});

test('mountDiagramCard renders drawio, bpmn, and dmn offline cards with Open in IDE Extension and Quote', () => {
  const doc = new MockDocument();

  for (const [kind, path, content] of [
    ['drawio', './arch.drawio.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
    ['bpmn', './order.bpmn', '<definitions></definitions>'],
    ['dmn', './rules.dmn', '<definitions></definitions>'],
  ] as const) {
    const host = doc.createElement('div') as unknown as HTMLElement;
    const opened: string[] = [];
    const quoted: Array<[string, string]> = [];

    const handle = mountDiagramCard(
      host,
      { kind, source: 'embed', title: `${kind.toUpperCase()} Spec`, path },
      content,
      {
        onOpenSource: (p) => opened.push(p),
        onQuoteDiagram: (p, t) => quoted.push([p, t]),
      }
    );

    assert.equal(handle.getIframe(), null);
    const hostMock = host as unknown as MockElement;
    const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
    assert.deepEqual(buttons.map((b) => b.textContent), ['Open in IDE Extension', 'Quote']);

    buttons[0].click();
    buttons[1].click();
    assert.deepEqual(opened, [path]);
    assert.deepEqual(quoted, [[path, `${kind.toUpperCase()} Spec`]]);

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

test('detectUltimateDiagram and buildUltimateDiagramHtml support all 6 Ultimate Diagram types and reject unsupported ones', async () => {
  assert.equal(detectUltimateDiagram('flowchart LR\nA-->B').kind, 'flowchart');
  assert.equal(detectUltimateDiagram('%% @type usecase\nflowchart LR\nA([User])-->uc1((Login))').kind, 'usecase');
  assert.equal(detectUltimateDiagram('sequenceDiagram\nAlice->>Bob: Hi').kind, 'sequence');
  assert.equal(detectUltimateDiagram('erDiagram\nUSER ||--o{ ORDER : places').kind, 'erd');
  assert.equal(detectUltimateDiagram('C4Context\nPerson(u, "User")').kind, 'c4');
  assert.equal(detectUltimateDiagram('gantt\ntitle Roadmap\nsection S\nTask :t1, 2026-01-01, 3d').kind, 'gantt');

  assert.equal(detectUltimateDiagram('stateDiagram-v2\n[*] --> Active').kind, '');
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
      onSaveMermaidDiagram: (mmd) => saved.push(mmd),
    }
  );

  await new Promise((r) => setTimeout(r, 30));

  const iframe = handle.getIframe() as unknown as MockElement | null;
  assert.ok(iframe, 'expected Ultimate Diagram iframe to be mounted');
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts');
  assert.equal(iframe.getAttribute('data-ultimate-kind'), 'flowchart');
  assert.ok(String(iframe.srcdoc).includes('name="sb-mermaid-host"'));

  const hostMock = host as unknown as MockElement;
  const card = hostMock.findAll((el) => el.className.includes('sb-diagram-card'))[0];
  assert.ok(card.classList.contains('sb-diagram-standalone'));

  const buttons = hostMock.findAll((el) => el.tagName === 'BUTTON');
  assert.deepEqual(
    buttons.map((b) => b.textContent),
    ['Fullscreen', 'Export PNG', 'Edit Source']
  );
  buttons[2].click();
  assert.equal(edited.length, 1);

  handle.destroy();
  assert.deepEqual(saved, []);
});

test('mountDiagramCard omits .sb-diagram-bar on all diagram kinds and shows .sb-diagram-floating-toolbar only when selected', () => {
  const doc = new MockDocument();
  const outside = doc.createElement('p') as unknown as MockElement;

  for (const [descriptor, content, standalone] of [
    [{ kind: 'html', source: 'embed', title: 'Seq', path: './seq.html' }, '<html><body>Hi</body></html>', false],
    [{ kind: 'mermaid', source: 'embed', title: 'Flow', path: './flow.mmd' }, 'stateDiagram-v2\n[*] --> Active', false],
    [{ kind: 'mermaid', source: 'fence', title: 'Mermaid Diagram', code: 'stateDiagram-v2\n[*] --> Active' }, undefined, true],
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

test('flowcharts without swimlane subgraphs lay out boxes view by default while multi-lane subgraphs use swimlane view', async () => {
  const plain = await buildUltimateDiagramHtml('flowchart', 'flowchart TD\n  A[Start] --> B[End]');
  assert.match(plain.html, /"bx":\s*\d+/);

  const laned = await buildUltimateDiagramHtml(
    'flowchart',
    'flowchart TD\n  subgraph User\n    A[Start]\n  end\n  subgraph System\n    B[End]\n  end\n  A --> B'
  );
  assert.doesNotMatch(laned.html, /"bx":\s*\d+/);
});
