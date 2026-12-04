import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOverviewTicks, type OverviewMark } from '../src/diff/diffOverview.ts';

const m = (top: number, height: number, kind: OverviewMark['kind'] = 'add'): OverviewMark => ({ top, height, kind, label: `${kind}@${top}` });

test('empty or degenerate input gives no ticks', () => {
  assert.deepEqual(computeOverviewTicks([], 1000, 500), []);
  assert.deepEqual(computeOverviewTicks([m(0, 10)], 0, 500), []);
  assert.deepEqual(computeOverviewTicks([m(0, 10)], 1000, 0), []);
});

test('scales content space onto the track', () => {
  const [t] = computeOverviewTicks([m(1000, 200)], 2000, 500);
  assert.equal(t.top, 250);
  assert.equal(t.height, 50);
  assert.equal(t.index, 0);
});

test('enforces minimum tick height of 3px', () => {
  const [t] = computeOverviewTicks([m(1000, 10)], 10000, 500);
  assert.equal(t.height, 3);
});

test('short content is not stretched (1:1 when scrollHeight < trackHeight)', () => {
  const [t] = computeOverviewTicks([m(100, 20)], 300, 600);
  assert.equal(t.top, 100);
  assert.equal(t.height, 20);
});

test('merges same-kind neighbours, keeps first index', () => {
  const ticks = computeOverviewTicks([m(1000, 20), m(1030, 20), m(1060, 20)], 10000, 500);
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].index, 0);
  assert.equal(ticks[0].top, 50);
  assert.ok(ticks[0].height >= 6);
});

test('does not merge far-apart marks', () => {
  assert.equal(computeOverviewTicks([m(0, 20), m(5000, 20)], 10000, 500).length, 2);
});

test('does not merge different kinds; mod sorts before add/del at same spot', () => {
  const ticks = computeOverviewTicks([m(100, 20, 'add'), m(100, 20, 'mod')], 1000, 1000);
  assert.deepEqual(ticks.map((t) => t.kind), ['mod', 'add']);
});

test('ticks stay inside the track', () => {
  const [t] = computeOverviewTicks([m(9999, 1)], 10000, 500);
  assert.ok(t.top + t.height <= 500);
});
