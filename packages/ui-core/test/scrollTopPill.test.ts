import assert from 'node:assert/strict';
import test from 'node:test';
import { SPEC_FOLDERS_VIEW_PATH } from '../../shared/src/specs.ts';
import { HISTORY_VIEW_PATH } from '../src/accessHistory.ts';
import { SEARCH_VIEW_PATH } from '../src/search.ts';
import { BOARD_VIEW_PATH } from '../src/specView.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import {
  createScrollTopPill,
  shouldShowScrollTopButton,
  type ScrollTopVisibilityInput,
} from '../src/ui/scrollTopPill.ts';

function baseVisibilityInput(overrides: Partial<ScrollTopVisibilityInput> = {}): ScrollTopVisibilityInput {
  return {
    activePath: 'specs/auth.md',
    isDocumentView: true,
    isReviewMode: false,
    scrollTop: 801,
    viewportHeight: 800,
    ...overrides,
  };
}

class StubEl {
  tagName: string;
  className = '';
  type = '';
  hidden = false;
  title = '';
  innerHTML = '';
  scrollTop = 0;
  clientHeight = 0;
  style: { display: string } = { display: '' };
  children: StubEl[] = [];
  attrs = new Map<string, string>();
  listeners = new Map<string, Set<() => void>>();
  ownerDocument: StubDoc;
  parent: StubEl | null = null;
  scrollToCalls: ScrollToOptions[] = [];
  focusCalls: Array<FocusOptions | undefined> = [];
  disableScrollTo = false;
  classList = {
    classes: new Set<string>(),
    contains: (c: string) => this.classList.classes.has(c),
    add: (c: string) => this.classList.classes.add(c),
    remove: (c: string) => this.classList.classes.delete(c),
  };

  constructor(tag: string, ownerDocument: StubDoc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }

  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }

  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }

  append(...nodes: StubEl[]): void {
    for (const n of nodes) {
      n.parent = this;
      this.children.push(n);
    }
  }

  appendChild(node: StubEl): StubEl {
    node.parent = this;
    this.children.push(node);
    return node;
  }

  addEventListener(event: string, fn: () => void, opts?: boolean | { once?: boolean }): void {
    const set = this.listeners.get(event) ?? new Set();
    const wrapped =
      typeof opts === 'object' && opts?.once
        ? () => {
            set.delete(wrapped);
            fn();
          }
        : fn;
    set.add(wrapped);
    this.listeners.set(event, set);
  }

  removeEventListener(event: string, fn: () => void): void {
    this.listeners.get(event)?.delete(fn);
  }

  dispatch(event: string): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) fn();
  }

  click(): void {
    this.dispatch('click');
  }

  focus(opts?: FocusOptions): void {
    this.focusCalls.push(opts);
    this.ownerDocument.activeElement = this;
  }

  blur(): void {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
    this.dispatch('blur');
  }

  scrollTo(opts: ScrollToOptions): void {
    if (this.disableScrollTo) return;
    this.scrollToCalls.push(opts);
    if (typeof opts.top === 'number') this.scrollTop = opts.top;
  }

  remove(): void {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
}

class StubWin {
  scrollY = 0;
  innerHeight = 800;
  document: StubDoc;
  listeners = new Map<string, Set<() => void>>();
  scrollToCalls: ScrollToOptions[] = [];
  reducedMotion = false;
  nextRafId = 1;
  rafQueue = new Map<number, FrameRequestCallback>();
  cancelledRafIds: number[] = [];

  constructor(doc: StubDoc) {
    this.document = doc;
  }

  addEventListener(event: string, fn: () => void): void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(fn);
    this.listeners.set(event, set);
  }

  removeEventListener(event: string, fn: () => void): void {
    this.listeners.get(event)?.delete(fn);
  }

  dispatch(event: string): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) fn();
  }

  scrollTo(opts: ScrollToOptions): void {
    this.scrollToCalls.push(opts);
    if (typeof opts.top === 'number') this.scrollY = opts.top;
  }

  matchMedia(query: string): { matches: boolean } {
    return { matches: query === '(prefers-reduced-motion: reduce)' && this.reducedMotion };
  }

  requestAnimationFrame(cb: FrameRequestCallback): number {
    const id = this.nextRafId++;
    this.rafQueue.set(id, cb);
    return id;
  }

  cancelAnimationFrame(id: number): void {
    this.cancelledRafIds.push(id);
    this.rafQueue.delete(id);
  }

  flushRaf(): void {
    const entries = [...this.rafQueue.entries()];
    this.rafQueue.clear();
    for (const [, cb] of entries) cb(16);
  }
}

class StubDoc {
  defaultView: StubWin;
  documentElement: StubEl;
  body: StubEl;
  activeElement: StubEl | null = null;

  constructor() {
    this.defaultView = new StubWin(this);
    this.documentElement = new StubEl('html', this);
    this.body = new StubEl('body', this);
  }

  createElement(tag: string): StubEl {
    return new StubEl(tag, this);
  }
}

function setupPill(options: { useContainerScroller?: boolean; isDocumentView?: () => boolean; isReviewMode?: () => boolean } = {}) {
  const doc = new StubDoc();
  const hostEl = doc.createElement('div');
  const focusTarget = doc.createElement('div');
  const scrollerEl = options.useContainerScroller ? doc.createElement('div') : null;
  if (scrollerEl) scrollerEl.clientHeight = 800;

  const session = createAppSession();
  session.activePath = 'specs/auth.md';
  let documentView = true;

  const pill = createScrollTopPill(session, {
    hostEl: hostEl as unknown as HTMLElement,
    scrollerEl: scrollerEl as unknown as HTMLElement | null,
    isDocumentView: options.isDocumentView ?? (() => documentView),
    isReviewMode: options.isReviewMode ?? (() => session.reviewMode),
    focusTarget: focusTarget as unknown as HTMLElement,
  });

  const pillEl = hostEl.children[0]!;
  const [actionBtn] = pillEl.children;

  return {
    doc,
    win: doc.defaultView,
    session,
    hostEl,
    scrollerEl,
    focusTarget,
    pillEl,
    actionBtn,
    pill,
    setDocumentView: (on: boolean) => {
      documentView = on;
    },
  };
}

test('shouldShowScrollTopButton enforces Markdown, doc view, review mode, and strict > 1 viewport rules', () => {
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput()), true);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ activePath: 'specs/auth.markdown' })), true);

  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ scrollTop: 0 })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ scrollTop: 800, viewportHeight: 800 })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ viewportHeight: 0 })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ viewportHeight: -10 })), false);

  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ activePath: '' })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ activePath: 'notes.txt' })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ activePath: 'data.json' })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ isDocumentView: false })), false);
  assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ isReviewMode: true })), false);

  for (const special of [BOARD_VIEW_PATH, SEARCH_VIEW_PATH, HISTORY_VIEW_PATH, SPEC_FOLDERS_VIEW_PATH]) {
    assert.equal(shouldShowScrollTopButton(baseVisibilityInput({ activePath: special })), false);
  }
});

test('window scroller and container scroller toggle visibility on scroll and resize with rAF coalescing', () => {
  const winCtx = setupPill();
  assert.equal(winCtx.pillEl.className, 'sb-scroll-top-pill');
  assert.equal(winCtx.pillEl.hidden, true);
  assert.equal(winCtx.actionBtn.className, 'sb-scroll-top-action');
  assert.equal(winCtx.actionBtn.getAttribute('aria-label'), 'Scroll to top');
  assert.equal(winCtx.actionBtn.title, 'Scroll to top');

  // Coalesces multiple scroll events in one frame.
  winCtx.win.scrollY = 800;
  winCtx.win.dispatch('scroll');
  winCtx.win.scrollY = 801;
  winCtx.win.dispatch('scroll');
  assert.equal(winCtx.win.rafQueue.size, 1);
  winCtx.win.flushRaf();
  assert.equal(winCtx.pillEl.hidden, false);
  assert.equal(winCtx.pillEl.style.display, '');

  // Resize making viewport taller than scrollTop hides button.
  winCtx.win.innerHeight = 900;
  winCtx.win.dispatch('resize');
  winCtx.win.flushRaf();
  assert.equal(winCtx.pillEl.hidden, true);
  assert.equal(winCtx.pillEl.style.display, 'none');

  // Container scroller reads scrollerEl scrollTop and clientHeight.
  const contCtx = setupPill({ useContainerScroller: true });
  contCtx.scrollerEl!.scrollTop = 500;
  contCtx.scrollerEl!.clientHeight = 500;
  contCtx.scrollerEl!.dispatch('scroll');
  contCtx.win.flushRaf();
  assert.equal(contCtx.pillEl.hidden, true);

  contCtx.scrollerEl!.scrollTop = 501;
  contCtx.scrollerEl!.dispatch('scroll');
  contCtx.win.flushRaf();
  assert.equal(contCtx.pillEl.hidden, false);
});

test('click scrolls smoothly when motion enabled, instantly when reduced, and falls back when scrollTo missing', () => {
  const prevWindow = globalThis.window;
  try {
    const ctx = setupPill();
    globalThis.window = ctx.win as unknown as Window & typeof globalThis;

    ctx.win.scrollY = 2000;
    ctx.pill.syncVisibility();
    ctx.actionBtn.click();
    assert.deepEqual(ctx.win.scrollToCalls[0], { top: 0, behavior: 'smooth' });

    ctx.win.reducedMotion = true;
    ctx.actionBtn.click();
    assert.deepEqual(ctx.win.scrollToCalls[1], { top: 0, behavior: 'instant' });

    ctx.win.reducedMotion = false;
    ctx.doc.body.classList.add('vscode-reduce-motion');
    ctx.actionBtn.click();
    assert.deepEqual(ctx.win.scrollToCalls[2], { top: 0, behavior: 'instant' });

    // Missing scrollTo fallback on container scroller.
    const contCtx = setupPill({ useContainerScroller: true });
    globalThis.window = contCtx.win as unknown as Window & typeof globalThis;
    contCtx.scrollerEl!.scrollTop = 1200;
    (contCtx.scrollerEl as unknown as { scrollTo?: unknown }).scrollTo = undefined;
    contCtx.actionBtn.click();
    assert.equal(contCtx.scrollerEl!.scrollTop, 0);

    // Missing scrollTo fallback on window scroller.
    const noScrollToCtx = setupPill();
    globalThis.window = noScrollToCtx.win as unknown as Window & typeof globalThis;
    noScrollToCtx.doc.documentElement.scrollTop = 950;
    (noScrollToCtx.win as unknown as { scrollTo?: unknown }).scrollTo = undefined;
    noScrollToCtx.actionBtn.click();
    assert.equal(noScrollToCtx.doc.documentElement.scrollTop, 0);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('hiding while button is focused moves focus to focusTarget with preventScroll and cleans temporary tabindex on blur', () => {
  const ctx = setupPill();
  ctx.win.scrollY = 1000;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, false);

  ctx.doc.activeElement = ctx.actionBtn;
  ctx.win.scrollY = 100;
  ctx.pill.syncVisibility();

  assert.equal(ctx.pillEl.hidden, true);
  assert.equal(ctx.doc.activeElement, ctx.focusTarget);
  assert.deepEqual(ctx.focusTarget.focusCalls, [{ preventScroll: true }]);
  assert.equal(ctx.focusTarget.getAttribute('tabindex'), '-1');

  ctx.focusTarget.blur();
  assert.equal(ctx.focusTarget.getAttribute('tabindex'), null);

  // Preserves pre-existing tabindex on focusTarget.
  ctx.focusTarget.setAttribute('tabindex', '0');
  ctx.win.scrollY = 1000;
  ctx.pill.syncVisibility();
  ctx.doc.activeElement = ctx.actionBtn;
  ctx.win.scrollY = 0;
  ctx.pill.syncVisibility();
  assert.equal(ctx.focusTarget.getAttribute('tabindex'), '0');
  ctx.focusTarget.blur();
  assert.equal(ctx.focusTarget.getAttribute('tabindex'), '0');
});

test('hides button and recovers focus when entering review mode while scrolled past viewport', () => {
  const ctx = setupPill();
  ctx.win.scrollY = 1000;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, false);

  ctx.doc.activeElement = ctx.actionBtn;
  ctx.session.reviewMode = true;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, true);
  assert.equal(ctx.pillEl.style.display, 'none');
  assert.equal(ctx.doc.activeElement, ctx.focusTarget);
  assert.deepEqual(ctx.focusTarget.focusCalls, [{ preventScroll: true }]);

  ctx.session.reviewMode = false;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, false);
});

test('destroy cancels pending rAF, removes listeners, and removes element', () => {
  const ctx = setupPill({ useContainerScroller: true });
  ctx.scrollerEl!.scrollTop = 1000;
  ctx.scrollerEl!.dispatch('scroll');
  assert.equal(ctx.win.rafQueue.size, 1);

  ctx.pill.destroy();
  assert.equal(ctx.win.cancelledRafIds.length, 1);
  assert.equal(ctx.hostEl.children.length, 0);
  assert.equal(ctx.scrollerEl!.listeners.get('scroll')?.size ?? 0, 0);
  assert.equal(ctx.win.listeners.get('resize')?.size ?? 0, 0);
  assert.equal(ctx.actionBtn.listeners.get('click')?.size ?? 0, 0);
});
