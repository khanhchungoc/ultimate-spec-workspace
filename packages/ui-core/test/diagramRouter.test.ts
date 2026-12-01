import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDiagramEmbed,
  classifyDiagramFence,
  mountDiagramCard,
} from '../src/diagrams/diagramRouter.ts';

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
  constructor() {
    this.body = new MockElement('body', this);
  }
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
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
  assert.equal(iframe.srcdoc, '<html><body>Init</body></html>');

  iframe.contentWindow = {
    postMessage: (msg) => posted.push(msg),
  };

  handle.updateContent('<html><body>Updated</body></html>');
  assert.equal(iframe.srcdoc, '<html><body>Updated</body></html>');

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
      { kind: 'mermaid', source: 'fence', title: 'Mermaid Diagram', code: 'graph LR; A-->B;' },
      undefined,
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
      ['Zoom +', 'Zoom -', 'Reset', 'Export SVG', 'Export PNG']
    );

    const stage = hostMock.findAll((el) => el.className.includes('sb-diagram-stage'))[0];
    assert.equal(stage.innerHTML, '<svg data-code="16"></svg>');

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
