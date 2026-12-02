import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTsvMatrix,
  cellsInRect,
  clampPos,
  clearRect,
  isContiguous,
  moveBlock,
  normalizeRect,
  overflowFadeState,
  rangeIndices,
  rectCellCount,
  rectToTsv,
  removeIndices,
  toggleIndex,
} from '../src/ui/tableSelection.ts';

const grid = [
  ['H1', 'H2', 'H3'],
  ['a', 'b', 'c'],
  ['d', 'e\tx', 'f\ny'],
];

test('normalizeRect orders corners regardless of drag direction', () => {
  assert.deepEqual(normalizeRect({ row: 2, col: 0 }, { row: 1, col: 2 }), { r1: 1, c1: 0, r2: 2, c2: 2 });
  assert.equal(rectCellCount({ r1: 1, c1: 0, r2: 2, c2: 2 }), 6);
});

test('cellsInRect lists cells row by row', () => {
  assert.deepEqual(cellsInRect({ r1: 0, c1: 1, r2: 1, c2: 2 }), [
    { row: 0, col: 1 },
    { row: 0, col: 2 },
    { row: 1, col: 1 },
    { row: 1, col: 2 },
  ]);
});

test('rectToTsv copies a rectangle and sanitizes tabs/newlines', () => {
  assert.equal(rectToTsv(grid, { r1: 1, c1: 0, r2: 2, c2: 2 }), 'a\tb\tc\nd\te x\tf y');
  assert.equal(rectToTsv(grid, { r1: 0, c1: 1, r2: 0, c2: 1 }), 'H2');
});

test('rectToTsv clips to the grid rows', () => {
  assert.equal(rectToTsv(grid, { r1: 2, c1: 2, r2: 9, c2: 3 }), 'f y\t');
});

test('clearRect blanks only the rectangle', () => {
  const g = grid.map((r) => [...r]);
  clearRect(g, { r1: 1, c1: 1, r2: 2, c2: 2 });
  assert.deepEqual(g, [['H1', 'H2', 'H3'], ['a', '', ''], ['d', '', '']]);
});

test('applyTsvMatrix pastes into header and grows rows', () => {
  const headers = ['A', 'B'];
  const rows = [['1', '2']];
  applyTsvMatrix(headers, rows, [['x', 'y', 'dropped'], ['p', 'q'], ['r', 's']], -1, 0);
  assert.deepEqual(headers, ['x', 'y']);
  assert.deepEqual(rows, [['p', 'q'], ['r', 's']]);
});

test('applyTsvMatrix starts at an offset column', () => {
  const headers = ['A', 'B', 'C'];
  const rows = [['1', '2', '3']];
  applyTsvMatrix(headers, rows, [['x', 'y', 'z']], 0, 1);
  assert.deepEqual(rows, [['1', 'x', 'y']]);
});

test('clampPos keeps position inside the grid', () => {
  assert.deepEqual(clampPos({ row: -1, col: 9 }, 3, 3), { row: 0, col: 2 });
});

test('rangeIndices and toggleIndex', () => {
  assert.deepEqual(rangeIndices(4, 2), [2, 3, 4]);
  assert.deepEqual(toggleIndex([1, 3], 2), [1, 2, 3]);
  assert.deepEqual(toggleIndex([1, 2, 3], 2), [1, 3]);
});

test('isContiguous', () => {
  assert.equal(isContiguous([2, 3, 4]), true);
  assert.equal(isContiguous([1, 3]), false);
  assert.equal(isContiguous([5]), true);
});

test('moveBlock moves a contiguous block up and down', () => {
  assert.deepEqual(moveBlock(['a', 'b', 'c', 'd', 'e'], 2, 3, -1), ['a', 'c', 'd', 'b', 'e']);
  assert.deepEqual(moveBlock(['a', 'b', 'c', 'd', 'e'], 1, 2, 1), ['a', 'd', 'b', 'c', 'e']);
});

test('removeIndices drops several entries', () => {
  assert.deepEqual(removeIndices(['a', 'b', 'c', 'd'], [0, 2]), ['b', 'd']);
});

test('overflowFadeState reflects scroll position', () => {
  assert.deepEqual(overflowFadeState(0, 500, 500), { left: false, right: false });
  assert.deepEqual(overflowFadeState(0, 500, 900), { left: false, right: true });
  assert.deepEqual(overflowFadeState(200, 500, 900), { left: true, right: true });
  assert.deepEqual(overflowFadeState(400, 500, 900), { left: true, right: false });
});
