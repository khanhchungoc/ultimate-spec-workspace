import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestBlockIndex, nearestCaretIndex, type BlockRectCandidate, type CharRect } from '../src/ui/caretFromPoint.ts';

// Two lines of three 10px-wide characters; line height 20.
const rects: CharRect[] = [
  ...[0, 1, 2].map((i) => ({ top: 0, bottom: 20, left: i * 10, right: i * 10 + 10 })),
  ...[0, 1, 2].map((i) => ({ top: 24, bottom: 44, left: i * 10, right: i * 10 + 10 })),
];

test('click right of a line puts the caret after its last character', () => {
  assert.deepEqual(nearestCaretIndex(rects, 400, 10), { index: 2, after: true });
  assert.deepEqual(nearestCaretIndex(rects, 400, 30), { index: 5, after: true });
});

test('click left of a line puts the caret before its first character', () => {
  assert.deepEqual(nearestCaretIndex(rects, -50, 30), { index: 3, after: false });
});

test('click between lines picks the nearest line', () => {
  assert.equal(nearestCaretIndex(rects, 12, 21)?.index, 1);
  assert.equal(nearestCaretIndex(rects, 12, 23)?.index, 4);
});

test('click inside a character picks the side by its middle', () => {
  assert.deepEqual(nearestCaretIndex(rects, 13, 10), { index: 1, after: false });
  assert.deepEqual(nearestCaretIndex(rects, 17, 10), { index: 1, after: true });
});

test('click below everything lands on the last line; empty input gives null', () => {
  assert.deepEqual(nearestCaretIndex(rects, 5, 500), { index: 3, after: false });
  assert.equal(nearestCaretIndex([], 1, 1), null);
});

const blockRects: BlockRectCandidate[] = [
  { top: 100, bottom: 140, left: 200, right: 800 },
  { top: 160, bottom: 220, left: 200, right: 800 },
  { top: 240, bottom: 280, left: 200, right: 800 },
];

test('nearestBlockIndex picks the block beside a left or right margin click', () => {
  assert.equal(nearestBlockIndex(blockRects, 50, 180), 1);
  assert.equal(nearestBlockIndex(blockRects, 950, 180), 1);
});

test('nearestBlockIndex picks the closer block in a vertical gap and keeps earlier block on exact tie', () => {
  assert.equal(nearestBlockIndex(blockRects, 400, 145), 0);
  assert.equal(nearestBlockIndex(blockRects, 400, 155), 1);
  assert.equal(nearestBlockIndex(blockRects, 400, 150), 0);
});

test('nearestBlockIndex picks first block above, last block below, and -1 when empty', () => {
  assert.equal(nearestBlockIndex(blockRects, 400, 20), 0);
  assert.equal(nearestBlockIndex(blockRects, 400, 600), 2);
  assert.equal(nearestBlockIndex([], 400, 100), -1);
});
