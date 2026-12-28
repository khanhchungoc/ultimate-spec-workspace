import test from 'node:test';
import assert from 'node:assert/strict';
import { attachOverlayScrollbar, computeOverlayThumb } from '../src/ui/overlayScrollbar.ts';

type Listener = (evt?: unknown) => void;

function makeClassList() {
  const classes = new Set<string>();
  return {
    add: (...items: string[]) => items.forEach((c) => classes.add(c)),
    remove: (...items: string[]) => items.forEach((c) => classes.delete(c)),
    contains: (c: string) => classes.has(c),
  };
}

function makeFakeElement(initial: { clientHeight?: number; scrollHeight?: number; scrollTop?: number } = {}) {
  const listeners = new Map<string, Set<Listener>>();
  const captures: number[] = [];
  const releases: number[] = [];
  const el = {
    nodeType: 1,
    clientHeight: initial.clientHeight ?? 0,
    scrollHeight: initial.scrollHeight ?? 0,
    scrollTop: initial.scrollTop ?? 0,
    hidden: true,
    style: {} as Record<string, string>,
    classList: makeClassList(),
    ownerDocument: null as unknown,
    captures,
    releases,
    setPointerCapture(id: number) {
      captures.push(id);
    },
    releasePointerCapture(id: number) {
      releases.push(id);
    },
    addEventListener(type: string, fn: Listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, evt: Record<string, unknown> = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(evt);
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
  return el;
}

function makeFakeWindow(initial: { clientHeight: number; scrollHeight: number; scrollY?: number }) {
  const listeners = new Map<string, Set<Listener>>();
  const docEl = {
    clientHeight: initial.clientHeight,
    scrollHeight: initial.scrollHeight,
    scrollTop: initial.scrollY ?? 0,
    clientWidth: 1000,
  };
  const win = {
    innerHeight: initial.clientHeight,
    innerWidth: 1000,
    scrollX: 0,
    scrollY: initial.scrollY ?? 0,
    document: {
      documentElement: docEl,
    },
    scrollTo(x: number, y: number) {
      win.scrollX = x;
      win.scrollY = y;
      docEl.scrollTop = y;
    },
    addEventListener(type: string, fn: Listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, evt: Record<string, unknown> = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(evt);
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
  return { win, docEl };
}

test('computeOverlayThumb hides when viewport or track is invalid or content fits within 1px', () => {
  assert.deepEqual(computeOverlayThumb(0, 1000, 0), { visible: false, height: 0, top: 0 });
  assert.deepEqual(computeOverlayThumb(400, 400, 0), { visible: false, height: 0, top: 0 });
  assert.deepEqual(computeOverlayThumb(400, 401, 0), { visible: false, height: 0, top: 0 });
  assert.deepEqual(computeOverlayThumb(400, 1000, 0, 0), { visible: false, height: 0, top: 0 });
  assert.deepEqual(computeOverlayThumb(400, 1000, 0, -10), { visible: false, height: 0, top: 0 });
});

test('computeOverlayThumb enforces minThumbPx, clamps to short tracks, and scales scrollTop', () => {
  // Huge content clamps thumb to minThumbPx (24)
  const tinyRatio = computeOverlayThumb(500, 50000, 24750);
  assert.deepEqual(tinyRatio, { visible: true, height: 24, top: 238 });

  // Custom trackH smaller than viewH (e.g., minus 44px toolbar)
  const withTrack = computeOverlayThumb(500, 1000, 500, 456);
  assert.equal(withTrack.visible, true);
  assert.equal(withTrack.height, 228);
  assert.equal(withTrack.top, 228);

  // Track shorter than minThumbPx clamps thumb height to effectiveTrackH
  const shortTrack = computeOverlayThumb(100, 1000, 450, 16);
  assert.deepEqual(shortTrack, { visible: true, height: 16, top: 0 });

  // Out-of-bounds scrollTop clamps safely to [0, maxTop]
  assert.equal(computeOverlayThumb(400, 1200, -50, 400).top, 0);
  assert.equal(computeOverlayThumb(400, 1200, 9999, 400).top, 267);
});

test('attachOverlayScrollbar syncs HTMLElement scroller, flashes for 800ms, drags with pointer capture, and cleans up', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const observed: unknown[] = [];
  let roCallback: (() => void) | null = null;
  let roDisconnected = false;
  const origRO = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(cb: () => void) {
      roCallback = cb;
    }
    observe(target: Element) {
      observed.push(target);
    }
    disconnect() {
      roDisconnected = true;
    }
    unobserve() {}
  } as unknown as typeof ResizeObserver;

  try {
    const { win } = makeFakeWindow({ clientHeight: 400, scrollHeight: 400 });
    const doc = { defaultView: win, documentElement: win.document.documentElement };
    const scroller = makeFakeElement({ clientHeight: 400, scrollHeight: 400, scrollTop: 0 });
    scroller.ownerDocument = doc;
    const trackEl = makeFakeElement();
    trackEl.ownerDocument = doc;
    const thumbEl = makeFakeElement();
    thumbEl.ownerDocument = doc;
    const contentTarget = makeFakeElement();

    const ctrl = attachOverlayScrollbar({
      scroller: scroller as unknown as HTMLElement,
      trackEl: trackEl as unknown as HTMLElement,
      thumbEl: thumbEl as unknown as HTMLElement,
      topOffsetPx: () => 40,
      observeTargets: [contentTarget as unknown as HTMLElement],
    });

    assert.equal(trackEl.hidden, true);
    assert.equal(trackEl.style.top, '40px');
    assert.deepEqual(observed, [contentTarget, scroller]);

    // Grow content -> ResizeObserver callback syncs visible thumb
    scroller.scrollHeight = 1200;
    roCallback!();
    assert.equal(trackEl.hidden, false);
    assert.equal(thumbEl.style.height, '120px');
    assert.equal(thumbEl.style.transform, 'translateY(0px)');

    // Scroll event flashes is-scrolling and clears after 800ms
    scroller.scrollTop = 400;
    scroller.dispatch('scroll');
    assert.equal(trackEl.classList.contains('is-scrolling'), true);
    assert.equal(thumbEl.style.transform, 'translateY(120px)');
    t.mock.timers.tick(799);
    assert.equal(trackEl.classList.contains('is-scrolling'), true);
    t.mock.timers.tick(1);
    assert.equal(trackEl.classList.contains('is-scrolling'), false);

    // Non-primary pointer button is ignored
    let prevented = false;
    thumbEl.dispatch('pointerdown', {
      button: 2,
      clientY: 100,
      pointerId: 7,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    });
    assert.equal(prevented, false);
    assert.equal(trackEl.classList.contains('is-dragging'), false);

    // Primary drag updates scrollTop and releases capture
    thumbEl.dispatch('pointerdown', {
      button: 0,
      clientY: 100,
      pointerId: 9,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    });
    assert.equal(prevented, true);
    assert.equal(trackEl.classList.contains('is-dragging'), true);
    assert.deepEqual(thumbEl.captures, [9]);

    // trackH = 360, thumb = 120 -> maxTop = 240, maxScroll = 800; deltaY = 60 -> +200 scrollTop (400 -> 600)
    thumbEl.dispatch('pointermove', { clientY: 160, pointerId: 9 });
    assert.equal(scroller.scrollTop, 600);
    assert.equal(thumbEl.style.transform, 'translateY(180px)');

    thumbEl.dispatch('pointerup', { pointerId: 9 });
    assert.equal(trackEl.classList.contains('is-dragging'), false);
    assert.deepEqual(thumbEl.releases, [9]);

    // Destroy cleans up listeners, timer, and ResizeObserver
    ctrl.flash();
    assert.equal(trackEl.classList.contains('is-scrolling'), true);
    ctrl.destroy();
    assert.equal(roDisconnected, true);
    assert.equal(trackEl.classList.contains('is-scrolling'), false);
    assert.equal(scroller.listenerCount('scroll'), 0);
    assert.equal(win.listenerCount('resize'), 0);
    assert.equal(thumbEl.listenerCount('pointerdown'), 0);
    assert.equal(thumbEl.listenerCount('pointermove'), 0);
    assert.equal(thumbEl.listenerCount('pointerup'), 0);
    assert.equal(thumbEl.listenerCount('pointercancel'), 0);
  } finally {
    globalThis.ResizeObserver = origRO;
    t.mock.timers.reset();
  }
});

test('attachOverlayScrollbar supports Window scroller with topOffsetPx and scrollTo drag', () => {
  const { win, docEl } = makeFakeWindow({ clientHeight: 800, scrollHeight: 2400, scrollY: 400 });
  const trackEl = makeFakeElement();
  trackEl.ownerDocument = win.document;
  const thumbEl = makeFakeElement();
  thumbEl.ownerDocument = win.document;

  const ctrl = attachOverlayScrollbar({
    scroller: win as unknown as Window,
    trackEl: trackEl as unknown as HTMLElement,
    thumbEl: thumbEl as unknown as HTMLElement,
    topOffsetPx: () => 44,
  });

  // trackH = 800 - 44 = 756; height = round((800/2400) * 756) = 252; maxTop = 504; maxScroll = 1600; 400/1600 * 504 = 126
  assert.equal(trackEl.hidden, false);
  assert.equal(trackEl.style.top, '44px');
  assert.equal(thumbEl.style.height, '252px');
  assert.equal(thumbEl.style.transform, 'translateY(126px)');

  thumbEl.dispatch('pointerdown', {
    button: 0,
    clientY: 200,
    pointerId: 1,
    preventDefault() {},
    stopPropagation() {},
  });
  // deltaY = 126 -> +400 scrollY (400 -> 800)
  thumbEl.dispatch('pointermove', { clientY: 326, pointerId: 1 });
  assert.equal(win.scrollY, 800);
  assert.equal(docEl.scrollTop, 800);
  assert.equal(thumbEl.style.transform, 'translateY(252px)');

  thumbEl.dispatch('pointercancel', { pointerId: 1 });
  assert.equal(trackEl.classList.contains('is-dragging'), false);
  ctrl.destroy();
  assert.equal(win.listenerCount('scroll'), 0);
  assert.equal(win.listenerCount('resize'), 0);
});

test('a horizontal bar sizes, places and drags along the width, and hides when the content fits', () => {
  const { win } = makeFakeWindow({ clientHeight: 400, scrollHeight: 400 });
  const doc = { defaultView: win, documentElement: win.document.documentElement };
  // Taller content than the view: a horizontal bar must not look at it.
  const scroller = Object.assign(makeFakeElement({ clientHeight: 100, scrollHeight: 900 }), {
    clientWidth: 500,
    scrollWidth: 1000,
    scrollLeft: 250,
    ownerDocument: doc,
  });
  const trackEl = Object.assign(makeFakeElement(), { ownerDocument: doc });
  const thumbEl = Object.assign(makeFakeElement(), { ownerDocument: doc });
  const ctrl = attachOverlayScrollbar({
    scroller: scroller as unknown as HTMLElement,
    axis: 'x',
    trackEl: trackEl as unknown as HTMLElement,
    thumbEl: thumbEl as unknown as HTMLElement,
  });
  assert.equal(trackEl.hidden, false);
  assert.equal(thumbEl.style.width, '250px');
  assert.equal(thumbEl.style.transform, 'translateX(125px)');
  assert.equal(thumbEl.style.height, undefined);

  thumbEl.dispatch('pointerdown', { button: 0, clientX: 10, clientY: 0, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  // The pointer moves 50 of the 250 px of free track: a fifth of the 500 px to scroll. Up and down do nothing.
  thumbEl.dispatch('pointermove', { clientX: 60, clientY: 300, pointerId: 1 });
  assert.equal(scroller.scrollLeft, 350);
  assert.equal(scroller.scrollTop, 0);

  scroller.scrollWidth = 500;
  ctrl.sync();
  assert.equal(trackEl.hidden, true);
  ctrl.destroy();
});

test('trackLength shortens the track, and without it a vertical bar uses the whole view', () => {
  const { win } = makeFakeWindow({ clientHeight: 400, scrollHeight: 400 });
  const doc = { defaultView: win, documentElement: win.document.documentElement };
  const thumbAt = (trackLength?: () => number) => {
    const scroller = Object.assign(makeFakeElement({ clientHeight: 400, scrollHeight: 1000, scrollTop: 600 }), { ownerDocument: doc });
    const trackEl = Object.assign(makeFakeElement(), { ownerDocument: doc });
    const thumbEl = Object.assign(makeFakeElement(), { ownerDocument: doc });
    attachOverlayScrollbar({
      scroller: scroller as unknown as HTMLElement,
      trackEl: trackEl as unknown as HTMLElement,
      thumbEl: thumbEl as unknown as HTMLElement,
      trackLength,
    }).destroy();
    return [thumbEl.style.height, thumbEl.style.transform, thumbEl.style.width];
  };
  assert.deepEqual(thumbAt(), ['160px', 'translateY(240px)', undefined]);
  assert.deepEqual(thumbAt(() => 390), ['156px', 'translateY(234px)', undefined]);
});
