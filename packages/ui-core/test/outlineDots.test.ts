import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dotFor, markVisuals, planDots, type OutlineHeading } from '../src/ui/outlineDots.ts';

const h = (id: string, depth: number): OutlineHeading => ({ id, depth, title: id });
const doc = [h('a', 1), h('b', 2), h('b1', 3), h('b2', 4), h('c', 2), h('c1', 3)];

test('every heading has a dot while the dots fit', () => {
  assert.deepEqual(planDots(doc, 600), { shown: doc, pitch: 14 });
  const tight = planDots(doc, 60);
  assert.equal(tight.shown.length, 6);
  assert.equal(tight.pitch, 10, 'the dots move closer before any goes away');
});

test('with too little height, only H1 and H2 have a dot', () => {
  assert.deepEqual(planDots(doc, 40).shown.map((x) => x.id), ['a', 'b', 'c']);
  const deep = [h('x', 3), h('y', 4)];
  assert.deepEqual(planDots(deep, 5).shown, deep, 'a file without H1 and H2 keeps its dots');
  assert.deepEqual(planDots([], 100).shown, []);
});

test('a heading without a dot counts for the shown heading before it', () => {
  const { shown } = planDots(doc, 40);
  assert.equal(dotFor(doc, shown, 'b2'), 'b');
  assert.equal(dotFor(doc, shown, 'c'), 'c');
  assert.equal(dotFor(doc, shown, 'gone'), '');
  assert.equal(dotFor([h('x', 3), h('a', 1)], [h('a', 1)], 'x'), '', 'no shown heading before it');
});

test('a visual marks the heading above it', () => {
  const at = (id: string, depth: number, line: number) => ({ ...h(id, depth), line });
  const marked = (lines: number[]) =>
    markVisuals([at('a', 1, 5), at('b', 2, 10), at('b1', 4, 20), at('deep', 5, 30), at('c', 2, 40)], lines).filter((x) => x.hasVisual).map((x) => x.id);
  assert.deepEqual(marked([12, 14]), ['b']);
  assert.deepEqual(marked([10, 41]), ['b', 'c'], 'an image in the heading line itself counts');
  assert.deepEqual(marked([33]), ['b1'], 'H5 is not in the outline');
  assert.deepEqual(marked([2]), [], 'a visual above the first heading');
});
