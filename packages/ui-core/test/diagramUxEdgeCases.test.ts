import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  attachDiagramInteraction,
  iframeFitSize,
  injectDiagramHostScript,
} from '../src/diagrams/diagramInteraction.ts';
import {
  mountDiagramCard,
  normalizePickedDiagramItem,
  pickRegularMermaidItemAt,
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

class MockEl {
  tagName: string;
  ownerDocument: MockDoc;
  children: MockEl[] = [];
  parentNode: MockEl | null = null;
  parentElement: MockEl | null = null;
  classList = new MockClassList();
  style: Record<string, string> = {};
  attributes = new Map<string, string>();
  hidden = false;
  tabIndex = 0;
  offsetTop = 0;
  offsetLeft = 0;
  offsetWidth = 600;
  offsetHeight = 300;
  clientWidth = 600;
  srcdoc = '';
  contentWindow: { postMessage: (msg: unknown, origin?: string) => void } | null = null;
  capturedPointerIds: number[] = [];
  releasedPointerIds: number[] = [];
  private _className = '';
  private _textContent = '';
  private _innerHTML = '';
  private rect = { left: 0, top: 0, width: 600, height: 300, right: 600, bottom: 300 };
  private listeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(tag: string, doc: MockDoc) {
    this.tagName = tag.toUpperCase();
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
    this.attributes.set('class', val);
  }
  get textContent(): string {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join(' ');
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
  }
  get firstElementChild(): MockEl | null {
    return this.children[0] ?? null;
  }
  get id(): string {
    return this.attributes.get('id') ?? '';
  }
  set id(val: string) {
    this.attributes.set('id', val);
  }
  setAttribute(name: string, val: string): void {
    this.attributes.set(name, val);
    if (name === 'class') this.className = val;
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setBoundingClientRect(r: { left: number; top: number; width: number; height: number }): void {
    this.rect = { ...r, right: r.left + r.width, bottom: r.top + r.height };
  }
  getBoundingClientRect() {
    const inlineH = parseFloat(this.style.height || '');
    if (Number.isFinite(inlineH) && inlineH > 0) {
      return { ...this.rect, height: inlineH, bottom: this.rect.top + inlineH };
    }
    return this.rect;
  }
  appendChild(child: MockEl): MockEl {
    child.parentNode = this;
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes: MockEl[]): void {
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }
  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
    this.parentElement = null;
  }
  contains(node: unknown): boolean {
    return this === node || this.children.some((c) => c.contains(node));
  }
  focus(): void {}
  setPointerCapture(pid: number): void {
    this.capturedPointerIds.push(pid);
  }
  releasePointerCapture(pid: number): void {
    this.releasedPointerIds.push(pid);
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  dispatch(type: string, ev: Record<string, unknown> = {}): void {
    let stopped = false;
    const event = {
      preventDefault: () => {},
      stopPropagation: () => {
        stopped = true;
      },
      target: this,
      ...ev,
    };
    for (const fn of [...(this.listeners.get(type) ?? [])]) {
      fn(event);
    }
    if (!stopped && this.parentNode) {
      this.parentNode.dispatch(type, event);
    }
  }
  querySelector(selector: string): MockEl | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector: string): MockEl[] {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const out: MockEl[] = [];
    const visit = (el: MockEl) => {
      if (el !== this && parts.some((p) => matchesSimpleSelector(el, p))) {
        out.push(el);
      }
      for (const c of el.children) visit(c);
    };
    visit(this);
    return out;
  }
}

function matchesSimpleSelector(el: MockEl, sel: string): boolean {
  const tokens = sel.split(/\s+/).filter(Boolean);
  const last = tokens[tokens.length - 1];
  const m = last.match(/^([a-zA-Z0-9_-]+)?(?:\.([a-zA-Z0-9_.-]+))?$/);
  if (!m) return false;
  const tag = m[1];
  const classes = m[2] ? m[2].split('.') : [];
  if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
  for (const cls of classes) {
    if (!el.classList.contains(cls)) return false;
  }
  return true;
}

class MockDoc {
  body: MockEl;
  documentElement = { clientHeight: 900 };
  fullscreenElement: MockEl | null = null;
  activeElement: MockEl | null = null;
  defaultView: {
    innerHeight: number;
    addEventListener: (t: string, fn: (e: unknown) => void) => void;
    removeEventListener: (t: string, fn: (e: unknown) => void) => void;
    dispatch: (t: string, ev?: Record<string, unknown>) => void;
  };
  elementsAtPoint: MockEl[] = [];
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  private winListeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(innerHeight = 900) {
    this.body = new MockEl('body', this);
    this.defaultView = {
      innerHeight,
      addEventListener: (type, fn) => {
        const list = this.winListeners.get(type) ?? [];
        list.push(fn);
        this.winListeners.set(type, list);
      },
      removeEventListener: (type, fn) => {
        this.winListeners.set(type, (this.winListeners.get(type) ?? []).filter((f) => f !== fn));
      },
      dispatch: (type, ev = {}) => {
        for (const fn of [...(this.winListeners.get(type) ?? [])]) fn(ev);
      },
    };
  }

  createElement(tag: string): MockEl {
    return new MockEl(tag, this);
  }
  elementsFromPoint(): MockEl[] {
    return this.elementsAtPoint;
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  dispatch(type: string, ev: Record<string, unknown> = {}): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) {
      fn({ preventDefault: () => {}, ...ev });
    }
  }
}

test('hostScript auto-sizes small Gantt custom-viewport diagrams instead of staying at 540px', () => {
  const messages: Array<Record<string, unknown>> = [];
  const output = injectDiagramHostScript('<body></body>', null, false);
  const script = output.match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);

  const ganttHeader = { offsetHeight: 58 };
  const ganttBody = { style: { height: '88px' }, scrollHeight: 338, offsetHeight: 338 };
  const ganttTimeline = { scrollWidth: 600, clientWidth: 600 };
  const ganttRoot = {
    offsetHeight: 396,
    scrollHeight: 396,
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 70, bottom: 466, height: 396 }),
  };

  runInNewContext(script, {
    innerHeight: 540,
    document: {
      readyState: 'complete',
      body: { classList: { contains: () => false } },
      getElementById: (id: string) => {
        if (id === 'stage') {
          return { style: { transform: 'none' }, firstElementChild: ganttRoot };
        }
        if (id === 'viewport') {
          return { getBoundingClientRect: () => ({ top: 0, bottom: 540, height: 540 }) };
        }
        if (id === 'gantt-header') return ganttHeader;
        if (id === 'gantt-body') return ganttBody;
        if (id === 'gantt-timeline') return ganttTimeline;
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: { parent: { postMessage: (msg: Record<string, unknown>) => messages.push(msg) } },
    addEventListener: () => {},
    requestAnimationFrame: (cb: () => void) => cb(),
    setTimeout: (cb: () => void) => cb(),
  });

  const sizeMsg = messages.find((m) => m.type === 'sb-diagram-size');
  assert.deepEqual({ ...sizeMsg }, {
    type: 'sb-diagram-size',
    contentH: 146,
    chrome: 144,
    unscaled: true,
  });

  const fit = iframeFitSize(
    undefined,
    sizeMsg!.contentH as number,
    sizeMsg!.chrome as number,
    { maxWidth: 900, viewportHeight: 900, unscaled: true }
  );
  assert.equal(fit.height, 400);
  assert.equal(fit.width, undefined);
});

test('attachDiagramInteraction adds resize handle for inline cards and omits it for standalone cards', () => {
  const doc = new MockDoc();
  const inlineCard = doc.createElement('div');
  const inlineTarget = doc.createElement('iframe');
  inlineCard.appendChild(inlineTarget);

  const inlineInteraction = attachDiagramInteraction(
    doc as unknown as Document,
    inlineCard as unknown as HTMLElement,
    () => inlineTarget as unknown as HTMLElement,
    { fitFrame: true }
  );
  const inlineHandle = inlineCard.children.find((c) => c.classList.contains('sb-diagram-resize-handle'));
  assert.ok(inlineHandle);
  assert.equal(inlineHandle.getAttribute('role'), 'separator');
  assert.equal(inlineHandle.getAttribute('aria-orientation'), 'horizontal');
  assert.equal(inlineHandle.tabIndex, 0);
  inlineInteraction.destroy();
  assert.equal(inlineCard.children.some((c) => c.classList.contains('sb-diagram-resize-handle')), false);

  const standaloneCard = doc.createElement('div');
  const standaloneTarget = doc.createElement('iframe');
  standaloneCard.appendChild(standaloneTarget);
  const standaloneInteraction = attachDiagramInteraction(
    doc as unknown as Document,
    standaloneCard as unknown as HTMLElement,
    () => standaloneTarget as unknown as HTMLElement,
    { fitFrame: false, alwaysInteractive: true }
  );
  assert.equal(standaloneCard.children.some((c) => c.classList.contains('sb-diagram-resize-handle')), false);
  standaloneInteraction.destroy();
});

test('attachDiagramInteraction supports pointer drag-to-resize, userResized preservation, double-click reset, and keyboard resize', () => {
  const doc = new MockDoc(900);
  const host = doc.createElement('div');
  host.clientWidth = 900;
  const card = doc.createElement('div');
  card.clientWidth = 900;
  host.appendChild(card);

  const posted: unknown[] = [];
  const frameWin = { postMessage: (m: unknown) => posted.push(m) };
  const target = doc.createElement('iframe');
  target.contentWindow = frameWin;
  target.offsetHeight = 400;
  target.style.height = '400px';
  card.appendChild(target);

  const interaction = attachDiagramInteraction(
    doc as unknown as Document,
    card as unknown as HTMLElement,
    () => target as unknown as HTMLElement,
    { fitFrame: true }
  );

  // Initial sb-diagram-size sizes the frame to 400px (400*0.8 + 80 = 400)
  doc.defaultView.dispatch('message', {
    source: frameWin,
    data: { type: 'sb-diagram-size', contentW: 700, contentH: 400, chrome: 0 },
  });
  assert.equal(target.style.height, '400px');
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  const handle = card.children.find((c) => c.classList.contains('sb-diagram-resize-handle'));
  assert.ok(handle);

  // Drag handle down by +180px -> 580px
  handle.dispatch('pointerdown', { button: 0, pointerId: 7, clientY: 500 });
  assert.equal(card.classList.contains('is-resizing'), true);
  assert.deepEqual(handle.capturedPointerIds, [7]);

  handle.dispatch('pointermove', { pointerId: 7, clientY: 680 });
  assert.equal(target.style.height, '580px');
  assert.equal(target.style.maxHeight, 'none');
  assert.equal(card.classList.contains('is-user-resized'), true);

  // Clamping: drag far down (max = max(1200, floor(900 * 1.5)) = 1350) and far up (min = 180)
  handle.dispatch('pointermove', { pointerId: 7, clientY: 2500 });
  assert.equal(target.style.height, '1350px');
  handle.dispatch('pointermove', { pointerId: 7, clientY: -500 });
  assert.equal(target.style.height, '180px');

  // Settle at 620px
  handle.dispatch('pointermove', { pointerId: 7, clientY: 720 });
  assert.equal(target.style.height, '620px');
  handle.dispatch('pointerup', { pointerId: 7 });
  assert.equal(card.classList.contains('is-resizing'), false);
  assert.deepEqual(handle.releasedPointerIds, [7]);

  // userResized prevents onResize, sb-diagram-size, and fullscreen exit from overwriting height
  doc.defaultView.innerHeight = 700;
  doc.defaultView.dispatch('resize');
  assert.equal(target.style.height, '620px');

  doc.defaultView.dispatch('message', {
    source: frameWin,
    data: { type: 'sb-diagram-size', contentW: 700, contentH: 300, chrome: 0 },
  });
  assert.equal(target.style.height, '620px');

  // Keyboard resize: ArrowDown (+24), Shift+ArrowDown (+80), ArrowUp (-24), Shift+ArrowUp (-80)
  handle.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(target.style.height, '644px');
  handle.dispatch('keydown', { key: 'ArrowDown', shiftKey: true });
  assert.equal(target.style.height, '724px');
  handle.dispatch('keydown', { key: 'ArrowUp' });
  assert.equal(target.style.height, '700px');
  handle.dispatch('keydown', { key: 'ArrowUp', shiftKey: true });
  assert.equal(target.style.height, '620px');

  // Double-click resets userResized and restores auto-fit height (clamped to MIN_FRAME_HEIGHT)
  handle.dispatch('dblclick');
  assert.equal(card.classList.contains('is-user-resized'), false);
  assert.equal(target.style.maxHeight, '');
  assert.equal(target.style.height, '400px'); // 300*0.8 + 80 = 320 -> min 400

  // Keyboard Home also resets after manual resize
  handle.dispatch('keydown', { key: 'ArrowDown', shiftKey: true });
  assert.equal(target.style.height, '480px');
  handle.dispatch('keydown', { key: 'Home' });
  assert.equal(target.style.height, '400px');

  // While active, sb-diagram-size updates height without firing sb-diagram-refit
  const shield = card.children.find((c) => c.classList.contains('sb-diagram-shield'));
  assert.ok(shield);
  shield.dispatch('click');
  assert.equal(interaction.isActive(), true);
  posted.length = 0;
  doc.defaultView.dispatch('message', {
    source: frameWin,
    data: { type: 'sb-diagram-size', contentW: 700, contentH: 450, chrome: 0 },
  });
  assert.equal(target.style.height, '440px'); // 450*0.8 + 80 = 440
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), false);

  interaction.destroy();
});

test('normalizePickedDiagramItem cleans Sequence message badge concatenation and C4 whitespace', () => {
  assert.deepEqual(
    normalizePickedDiagramItem({ kind: 'msg', itemId: 'm1', label: '1POST /login' }),
    { kind: 'msg', itemId: 'm1', label: '1: POST /login' }
  );
  assert.deepEqual(
    normalizePickedDiagramItem({ kind: 'msg', itemId: 'm12', label: '12GET   /orders\n' }),
    { kind: 'msg', itemId: 'm12', label: '12: GET /orders' }
  );
  assert.deepEqual(
    normalizePickedDiagramItem({ kind: 'msg', itemId: 'm2', label: '2: Already formatted' }),
    { kind: 'msg', itemId: 'm2', label: '2: Already formatted' }
  );
  assert.deepEqual(
    normalizePickedDiagramItem({ kind: 'msg', itemId: 'm3', label: '3. Dot formatted' }),
    { kind: 'msg', itemId: 'm3', label: '3. Dot formatted' }
  );
  assert.deepEqual(
    normalizePickedDiagramItem({ kind: 'element', itemId: 'user', label: '  Customer   Uses\n the app  ' }),
    { kind: 'element', itemId: 'user', label: 'Customer Uses the app' }
  );
});

test('pickRegularMermaidItemAt picks elements from stateDiagram-v2, classDiagram, pie, and flowchart SVGs', () => {
  const doc = new MockDoc();

  // 1. stateDiagram-v2
  const stateSvg = doc.createElement('svg');
  stateSvg.setAttribute('aria-roledescription', 'stateDiagram');
  const stateGroup = doc.createElement('g');
  stateGroup.className = 'node statediagram-state';
  stateGroup.id = 'state-Idle-0';
  const stateText = doc.createElement('span');
  stateText.className = 'nodeLabel';
  stateText.textContent = 'Idle';
  stateGroup.appendChild(stateText);
  stateSvg.appendChild(stateGroup);

  doc.elementsAtPoint = [stateText, stateGroup, stateSvg];
  assert.deepEqual(
    pickRegularMermaidItemAt(stateSvg as unknown as SVGSVGElement, 50, 50),
    { kind: 'state', itemId: 'state-Idle-0', label: 'Idle' }
  );

  // 2. classDiagram
  const classSvg = doc.createElement('svg');
  classSvg.setAttribute('aria-roledescription', 'classDiagram');
  const classGroup = doc.createElement('g');
  classGroup.className = 'classGroup';
  classGroup.id = 'classId-Order-0';
  const classTitle = doc.createElement('text');
  classTitle.className = 'classTitle';
  classTitle.textContent = 'Order';
  const classMethod = doc.createElement('text');
  classMethod.textContent = '+submit()';
  classGroup.appendChild(classTitle);
  classGroup.appendChild(classMethod);
  classSvg.appendChild(classGroup);

  doc.elementsAtPoint = [classMethod, classGroup, classSvg];
  assert.deepEqual(
    pickRegularMermaidItemAt(classSvg as unknown as SVGSVGElement, 80, 80),
    { kind: 'class', itemId: 'classId-Order-0', label: 'Order' }
  );

  // 3. pie chart (pairs .pieCircle with .legend and text.slice)
  const pieSvg = doc.createElement('svg');
  pieSvg.setAttribute('aria-roledescription', 'pie');
  const slice0 = doc.createElement('path');
  slice0.className = 'pieCircle';
  const slice1 = doc.createElement('path');
  slice1.className = 'pieCircle';
  const pct0 = doc.createElement('text');
  pct0.className = 'slice';
  pct0.textContent = '60%';
  const pct1 = doc.createElement('text');
  pct1.className = 'slice';
  pct1.textContent = '40%';
  const legend0 = doc.createElement('g');
  legend0.className = 'legend';
  legend0.textContent = 'Cats';
  const legend1 = doc.createElement('g');
  legend1.className = 'legend';
  legend1.textContent = 'Dogs';
  pieSvg.appendChild(slice0);
  pieSvg.appendChild(slice1);
  pieSvg.appendChild(pct0);
  pieSvg.appendChild(pct1);
  pieSvg.appendChild(legend0);
  pieSvg.appendChild(legend1);

  doc.elementsAtPoint = [slice1, pieSvg];
  assert.deepEqual(
    pickRegularMermaidItemAt(pieSvg as unknown as SVGSVGElement, 120, 90),
    { kind: 'slice', itemId: 'slice-1', label: 'Dogs (40%)' }
  );

  // 4. bounding-box fallback when elementsFromPoint has no hits
  doc.elementsAtPoint = [];
  const flowSvg = doc.createElement('svg');
  const nodeGroup = doc.createElement('g');
  nodeGroup.className = 'node';
  nodeGroup.id = 'flowchart-Auth-1';
  nodeGroup.setBoundingClientRect({ left: 10, top: 10, width: 100, height: 40 });
  nodeGroup.textContent = 'Auth Service';
  flowSvg.appendChild(nodeGroup);

  assert.deepEqual(
    pickRegularMermaidItemAt(flowSvg as unknown as SVGSVGElement, 40, 25),
    { kind: 'node', itemId: 'flowchart-Auth-1', label: 'Auth Service' }
  );
  assert.equal(pickRegularMermaidItemAt(flowSvg as unknown as SVGSVGElement, 300, 300), null);
});

test('mountDiagramCard pickItemAt picks elements from regular Mermaid SVG while isHosted stays false', async () => {
  const doc = new MockDoc();
  const host = doc.createElement('div');
  const prevMermaid = (globalThis as Record<string, unknown>).mermaid;

  const renderedSvgEl = doc.createElement('svg');
  renderedSvgEl.setAttribute('aria-roledescription', 'stateDiagram');
  const stateNode = doc.createElement('g');
  stateNode.className = 'statediagram-state';
  stateNode.id = 'state-Active-1';
  stateNode.setBoundingClientRect({ left: 20, top: 20, width: 80, height: 36 });
  stateNode.textContent = 'Active';
  renderedSvgEl.appendChild(stateNode);

  (globalThis as Record<string, unknown>).mermaid = {
    initialize() {},
    async render() {
      return { svg: '<svg aria-roledescription="stateDiagram"><g class="statediagram-state">Active</g></svg>' };
    },
  };

  try {
    const handle = mountDiagramCard(
      host as unknown as HTMLElement,
      { kind: 'mermaid', source: 'fence', title: 'State', code: 'classDiagram\n  Idle <|-- Active' },
      'classDiagram\n  Idle <|-- Active',
      { theme: 'light' }
    );
    await new Promise((r) => setTimeout(r, 15));

    // Attach parsed SVG child onto mock stage (since MockEl.innerHTML does not parse HTML strings)
    const stage = host.querySelector('.sb-diagram-stage');
    assert.ok(stage);
    stage.appendChild(renderedSvgEl);

    assert.equal(handle.isHosted(), false);
    const picked = await handle.pickItemAt(50, 35);
    assert.deepEqual(picked, { kind: 'state', itemId: 'state-Active-1', label: 'Active' });

    handle.destroy();
  } finally {
    if (prevMermaid !== undefined) {
      (globalThis as Record<string, unknown>).mermaid = prevMermaid;
    } else {
      delete (globalThis as Record<string, unknown>).mermaid;
    }
  }
});
