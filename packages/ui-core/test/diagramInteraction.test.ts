import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  attachDiagramInteraction,
  centerOffset,
  DEFAULT_DIAGRAM_ZOOM,
  getDocumentNonce,
  scaledContentHeight,
  INITIAL_FOCUS_STATE,
  iframeFitHeight,
  injectDiagramHostScript,
  nextFocusState,
  type DiagramFocusEvent,
} from '../src/diagrams/diagramInteraction.ts';

const run = (...events: DiagramFocusEvent[]) =>
  events.reduce(nextFocusState, INITIAL_FOCUS_STATE);

test('starts inactive and activates on click', () => {
  assert.equal(INITIAL_FOCUS_STATE.active, false);
  assert.equal(run('pointer-enter', 'activate').active, true);
});

test('deactivates on outside click and Esc', () => {
  assert.equal(run('pointer-enter', 'activate', 'outside-click').active, false);
  assert.equal(run('pointer-enter', 'activate', 'escape').active, false);
});

test('stays active while pointer leaves but focus remains inside', () => {
  assert.equal(run('pointer-enter', 'activate', 'pointer-leave').active, true);
});

test('deactivates when pointer left and focus moved elsewhere', () => {
  assert.equal(run('pointer-enter', 'activate', 'pointer-leave', 'focus-out').active, false);
});

test('stays active while pointer is inside and focus moves', () => {
  assert.equal(run('pointer-enter', 'activate', 'focus-out').active, true);
});

test('never deactivates mid-drag, then releases after drag ends', () => {
  const s = run('pointer-enter', 'activate', 'drag-start', 'outside-click', 'pointer-leave');
  assert.equal(s.active, true);
  assert.equal(nextFocusState(s, 'drag-end').active, false);
});

test('injectDiagramHostScript inserts before the last closing body tag', () => {
  const out = injectDiagramHostScript('<html><body><p>x</p></body></html>');
  assert.match(out, /<p>x<\/p><script data-sb-host-script>[\s\S]*<\/script><\/body><\/html>$/);
  assert.ok(out.includes('btn-present'));
});

test('injectDiagramHostScript removes the exit toast right after the automatic Present switch', () => {
  const out = injectDiagramHostScript('<body></body>');
  assert.match(out, /b\.click\(\);document\.querySelectorAll\('\.toast'\)\.forEach\(function\(n\)\{n\.remove\(\);\}\)/);
});

test('injectDiagramHostScript appends when there is no body tag', () => {
  assert.ok(injectDiagramHostScript('<svg></svg>').startsWith('<svg></svg><script'));
});

test('standalone frames keep editor mode while embedded frames enter Present mode', () => {
  for (const [startInPresentation, expectedClicks] of [[false, 0], [true, 1]] as const) {
    let clicks = 0;
    const messages: unknown[] = [];
    const output = injectDiagramHostScript('<body></body>', null, startInPresentation);
    const script = output.match(/<script data-sb-host-script>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(script);
    runInNewContext(script, {
      document: {
        readyState: 'complete',
        body: { classList: { contains: () => false } },
        getElementById: (id: string) => id === 'btn-present' ? { click: () => clicks++ } : null,
        querySelectorAll: () => [],
      },
      window: { parent: { postMessage: (message: unknown) => messages.push(message) } },
      addEventListener: () => {},
      requestAnimationFrame: (callback: () => void) => callback(),
      setTimeout: (callback: () => void) => callback(),
    });
    assert.equal(clicks, expectedClicks);
    assert.equal(messages.some((message) => (message as { type: string }).type === 'sb-diagram-ready'), true);
  }
});

test('attachDiagramInteraction toggles selection classes and floating toolbar on click, outside click, and Escape', () => {
  class MiniClassList {
    private set = new Set<string>();
    add(...tokens: string[]) { for (const t of tokens) this.set.add(t); }
    remove(...tokens: string[]) { for (const t of tokens) this.set.delete(t); }
    toggle(token: string, force?: boolean) {
      if (force === true) { this.set.add(token); return true; }
      if (force === false) { this.set.delete(token); return false; }
      if (this.set.has(token)) { this.set.delete(token); return false; }
      this.set.add(token); return true;
    }
    contains(token: string) { return this.set.has(token); }
  }
  class MiniEl {
    tagName: string;
    children: MiniEl[] = [];
    parentNode: MiniEl | null = null;
    classList = new MiniClassList();
    style: Record<string, string> = {};
    hidden = false;
    tabIndex = 0;
    textContent = '';
    private _className = '';
    private listeners = new Map<string, Array<(e: unknown) => void>>();
    constructor(tag: string) { this.tagName = tag.toUpperCase(); }
    get className() { return this._className; }
    set className(v: string) {
      this._className = v;
      for (const t of v.split(/\s+/).filter(Boolean)) this.classList.add(t);
    }
    setAttribute() {}
    appendChild(c: MiniEl) { c.parentNode = this; this.children.push(c); return c; }
    contains(node: unknown): boolean {
      return this === node || this.children.some((c) => c.contains(node));
    }
    focus() {}
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
    }
    dispatch(type: string, ev: Record<string, unknown> = {}) {
      for (const fn of this.listeners.get(type) ?? []) fn({ preventDefault: () => {}, ...ev });
    }
  }
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const mockDoc = {
    defaultView: null,
    createElement: (tag: string) => new MiniEl(tag),
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      docListeners.set(type, (docListeners.get(type) ?? []).filter((f) => f !== fn));
    },
  };
  const dispatchDoc = (type: string, ev: Record<string, unknown> = {}) => {
    for (const fn of docListeners.get(type) ?? []) fn({ preventDefault: () => {}, ...ev });
  };

  const card = new MiniEl('div');
  const toolbar = new MiniEl('div');
  toolbar.className = 'sb-diagram-floating-toolbar';
  const target = new MiniEl('div');
  const outside = new MiniEl('p');
  card.appendChild(toolbar);
  card.appendChild(target);

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => target as unknown as HTMLElement,
    { toolbar: toolbar as unknown as HTMLElement }
  );

  assert.equal(toolbar.hidden, true);
  assert.equal(card.classList.contains('is-diagram-active'), false);
  assert.equal(card.classList.contains('is-diagram-selected'), false);

  const shield = card.children.find((c) => c.classList.contains('sb-diagram-shield'));
  assert.ok(shield);
  shield.dispatch('click');

  assert.equal(interaction.isActive(), true);
  assert.equal(toolbar.hidden, false);
  assert.equal(toolbar.classList.contains('is-visible'), true);
  assert.equal(card.classList.contains('is-diagram-active'), true);
  assert.equal(card.classList.contains('is-diagram-selected'), true);

  dispatchDoc('pointerdown', { target: outside });
  assert.equal(interaction.isActive(), false);
  assert.equal(toolbar.hidden, true);
  assert.equal(card.classList.contains('is-diagram-active'), false);
  assert.equal(card.classList.contains('is-diagram-selected'), false);

  shield.dispatch('click');
  assert.equal(toolbar.hidden, false);
  dispatchDoc('keydown', { key: 'Escape' });
  assert.equal(interaction.isActive(), false);
  assert.equal(toolbar.hidden, true);

  interaction.destroy();
});

test('scaledContentHeight scales the natural height and rounds up', () => {
  assert.equal(scaledContentHeight(100, DEFAULT_DIAGRAM_ZOOM), 80);
  assert.equal(scaledContentHeight(101, DEFAULT_DIAGRAM_ZOOM), 81);
  assert.equal(scaledContentHeight(-5, 0.8), 0);
});

test('centerOffset centres a scaled diagram and never goes negative', () => {
  assert.equal(centerOffset(500, 250, 0.8), 150);
  assert.equal(centerOffset(100, 400, 0.8), 0);
});

test("iframeFitHeight leaves room for the app padding and chrome around the 80% diagram", () => {
  assert.equal(iframeFitHeight(124, 54), Math.ceil(124 * 0.8 + 80 + 54));
  assert.equal(iframeFitHeight(100, 0, 1), 180);
});

test('attachDiagramInteraction posts sb-diagram-refit on fullscreen transitions', () => {
  const posted: unknown[] = [];
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const classSet = new Set<string>();
  const card = {
    classList: {
      add: (c: string) => classSet.add(c),
      remove: (c: string) => classSet.delete(c),
      toggle: (c: string, f?: boolean) => (f ? classSet.add(c) : classSet.delete(c)),
      contains: (c: string) => classSet.has(c),
    },
    appendChild: () => {},
    contains: () => false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const iframe = {
    parentNode: card,
    offsetTop: 0,
    offsetLeft: 0,
    offsetWidth: 400,
    offsetHeight: 300,
    style: {} as Record<string, string>,
    contentWindow: { postMessage: (msg: unknown) => posted.push(msg) },
  };
  const mockDoc = {
    defaultView: null,
    fullscreenElement: null as unknown,
    createElement: () => ({
      className: '',
      tabIndex: 0,
      style: {} as Record<string, string>,
      hidden: false,
      textContent: '',
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      setAttribute: () => {},
      appendChild: () => {},
      addEventListener: () => {},
    }),
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      docListeners.set(type, (docListeners.get(type) ?? []).filter((f) => f !== fn));
    },
  };

  const interaction = attachDiagramInteraction(
    mockDoc as unknown as Document,
    card as unknown as HTMLElement,
    () => iframe as unknown as HTMLElement
  );
  classSet.add('sb-diagram-fullscreen');
  mockDoc.fullscreenElement = card;
  for (const fn of docListeners.get('fullscreenchange') ?? []) fn({});
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  posted.length = 0;
  classSet.delete('sb-diagram-fullscreen');
  mockDoc.fullscreenElement = null;
  for (const fn of docListeners.get('fullscreenchange') ?? []) fn({});
  assert.equal(posted.some((m) => (m as { type?: string }).type === 'sb-diagram-refit'), true);

  interaction.destroy();
});

test('getDocumentNonce and injectDiagramHostScript propagate valid host nonces', () => {
  const validDoc = { querySelector: () => ({ nonce: 'abc+123=' }) } as unknown as Document;
  const badDoc = { querySelector: () => ({ nonce: 'bad"quote' }) } as unknown as Document;
  assert.equal(getDocumentNonce(validDoc), 'abc+123=');
  assert.equal(getDocumentNonce(badDoc), undefined);
  assert.equal(getDocumentNonce(undefined), undefined);

  const out = injectDiagramHostScript('<body></body>', null, true, 'abc+123=');
  assert.match(out, /<script data-sb-host-script nonce="abc\+123=">/);
});
