import test from 'node:test';
import assert from 'node:assert/strict';
import { attachColumnScrollbars, wheelDeltaPx } from '../src/ui/columnScrollbars.ts';
import { StubEl } from './stubDom.ts';

function mountScrollbars() {
  const doc: Record<string, unknown> = {
    createElement: () => new StubEl(doc),
    addEventListener() {},
    removeEventListener() {},
    defaultView: {
      addEventListener() {},
      removeEventListener() {},
    },
  };
  const view = new StubEl(doc);
  const cols = new StubEl(doc);
  cols.clientWidth = 400;
  cols.scrollWidth = 900;
  const bars = attachColumnScrollbars(view as unknown as HTMLElement, cols as unknown as HTMLElement);
  const trackX = view.appended[0];
  return { view, cols, bars, trackX };
}

test('wheelDeltaPx converts pixel, line, and page wheel deltas', () => {
  assert.equal(wheelDeltaPx(40, 0, 300), 40);
  assert.equal(wheelDeltaPx(3, 1, 300), 48);
  assert.equal(wheelDeltaPx(1, 2, 300), 300);
});

test('Shift + vertical wheel on columns scrolls horizontally and prevents default', () => {
  const { cols, bars } = mountScrollbars();
  let prevented = 0;
  cols.fire('wheel', {
    shiftKey: true,
    ctrlKey: false,
    metaKey: false,
    deltaX: 0,
    deltaY: 60,
    deltaMode: 0,
    preventDefault: () => {
      prevented++;
    },
  });
  assert.equal(cols.scrollLeft, 60);
  assert.equal(prevented, 1);

  // Line-mode wheel scales by 16px per line.
  cols.fire('wheel', {
    shiftKey: true,
    ctrlKey: false,
    metaKey: false,
    deltaX: 0,
    deltaY: 2,
    deltaMode: 1,
    preventDefault: () => {
      prevented++;
    },
  });
  assert.equal(cols.scrollLeft, 92);
  assert.equal(prevented, 2);
  bars.destroy();
});

test('plain vertical wheel, zoom wheel, native deltaX, and non-overflowing columns are left to the browser', () => {
  const { cols, bars } = mountScrollbars();
  let prevented = 0;
  const preventDefault = () => {
    prevented++;
  };
  cols.fire('wheel', { shiftKey: false, ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 50, deltaMode: 0, preventDefault });
  cols.fire('wheel', { shiftKey: true, ctrlKey: true, metaKey: false, deltaX: 0, deltaY: 50, deltaMode: 0, preventDefault });
  cols.fire('wheel', { shiftKey: true, ctrlKey: false, metaKey: false, deltaX: 30, deltaY: 50, deltaMode: 0, preventDefault });
  cols.scrollWidth = 400;
  cols.fire('wheel', { shiftKey: true, ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 50, deltaMode: 0, preventDefault });
  assert.equal(cols.scrollLeft, 0);
  assert.equal(prevented, 0);
  bars.destroy();
});

test('wheel over the horizontal scrollbar track scrolls with either deltaX or deltaY, and destroy removes cols wheel listener', () => {
  const { cols, bars, trackX } = mountScrollbars();
  trackX.fire('wheel', { deltaX: 45, deltaY: 0, deltaMode: 0 });
  assert.equal(cols.scrollLeft, 45);
  trackX.fire('wheel', { deltaX: 0, deltaY: 30, deltaMode: 0 });
  assert.equal(cols.scrollLeft, 75);

  assert.equal(cols.listeners.get('wheel')?.length, 1);
  bars.destroy();
  assert.equal(cols.listeners.get('wheel')?.length, 0);
});
