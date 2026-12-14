import test from 'node:test';
import assert from 'node:assert/strict';
import { pickNextDiffIndex } from '../src/diff/diffUi.ts';

test('pickNextDiffIndex returns -1 when there are no diff targets', () => {
  assert.equal(pickNextDiffIndex(1, [], 800, -1), -1);
  assert.equal(pickNextDiffIndex(-1, [], 800, 0), -1);
});

test('pickNextDiffIndex steps sequentially while the current target is visible', () => {
  const rects = [
    { top: 100, bottom: 180 },
    { top: 500, bottom: 580 },
    { top: 1200, bottom: 1280 },
  ];
  assert.equal(pickNextDiffIndex(1, rects, 800, 0), 1);
  assert.equal(pickNextDiffIndex(1, rects, 800, 1), 2);
  assert.equal(pickNextDiffIndex(-1, rects, 800, 0), 2);
});

test('pickNextDiffIndex picks the next change below viewport midpoint after manual scroll', () => {
  // User manually scrolled past index 0 and 1; index 0 was last active but is now far above viewport.
  const rects = [
    { top: -1500, bottom: -1400 },
    { top: -400, bottom: -320 },
    { top: 520, bottom: 600 },
    { top: 1100, bottom: 1200 },
  ];
  assert.equal(pickNextDiffIndex(1, rects, 800, 0), 2);
  assert.equal(pickNextDiffIndex(1, rects, 800, -1), 2);
});

test('pickNextDiffIndex picks the previous change above viewport midpoint after manual scroll', () => {
  const rects = [
    { top: -900, bottom: -820 },
    { top: 120, bottom: 200 },
    { top: 900, bottom: 980 },
  ];
  // Active index 2 is off-screen below; Prev should pick index 1 (closest above midpoint 400).
  assert.equal(pickNextDiffIndex(-1, rects, 800, 2), 1);
});

test('pickNextDiffIndex wraps around when no target exists in the requested direction', () => {
  const rects = [
    { top: -600, bottom: -500 },
    { top: -200, bottom: -120 },
  ];
  assert.equal(pickNextDiffIndex(1, rects, 800, -1), 0);

  const belowRects = [
    { top: 600, bottom: 700 },
    { top: 1200, bottom: 1300 },
  ];
  assert.equal(pickNextDiffIndex(-1, belowRects, 800, -1), 1);
});
