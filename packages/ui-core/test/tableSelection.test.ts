import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTsvMatrix,
  cellsInRect,
  clampPos,
  clearRect,
  computeColHandlePosition,
  computeInsertLayout,
  computeRowHandlePosition,
  computeTableMenuPosition,
  findNearestRowBorderFast,
  findRowCrossingY,
  normalizeRect,
  rangeIndices,
  rectCellCount,
  rectToTsv,
  removeIndices,
  resolveInsertTargetFast,
  selectionToCsv,
  selectionToMarkdown,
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

test('selectionToCsv copies rows as cells and columns with their header, quoting when needed', () => {
  const headers = ['Name', 'Note'];
  const rows = [
    ['a', 'x, y'],
    ['b', 'say "hi"'],
  ];
  assert.equal(selectionToCsv('row', [0, 1], headers, rows), 'a,"x, y"\nb,"say ""hi"""');
  assert.equal(selectionToCsv('col', [0], headers, rows), 'Name\na\nb');
});

test('selectionToMarkdown copies the selection as its own table with a header row', () => {
  const headers = ['Name', 'Note'];
  const rows = [
    ['a', 'x|y'],
    ['b', 'z'],
  ];
  assert.equal(
    selectionToMarkdown('row', [1], headers, ['left', 'right'], rows),
    '| Name | Note |\n| :--- | ---: |\n| b | z |'
  );
  assert.equal(
    selectionToMarkdown('col', [1], headers, ['left', 'right'], rows),
    '| Note |\n| ---: |\n| x\\|y |\n| z |'
  );
});

test('removeIndices drops several entries', () => {
  assert.deepEqual(removeIndices(['a', 'b', 'c', 'd'], [0, 2]), ['b', 'd']);
});

test('computeColHandlePosition sits inside the header cell at its right end, vertically centred', () => {
  assert.deepEqual(
    computeColHandlePosition({
      thLeft: 100,
      thRight: 200,
      thTop: 40,
      thBottom: 76,
      containerLeft: 50,
      containerRight: 400,
      wrapLeft: 50,
      wrapTop: 30,
    }),
    { left: 122, top: 17 }
  );
  // A narrow (here partly scrolled) cell moves the button above the header, centred.
  assert.deepEqual(
    computeColHandlePosition({
      thLeft: 0,
      thRight: 100,
      thTop: 40,
      thBottom: 76,
      containerLeft: 60,
      containerRight: 400,
      wrapLeft: 50,
      wrapTop: 30,
    }),
    { left: 18, top: -16 }
  );
  // Hidden when scrolled completely out of view.
  assert.equal(
    computeColHandlePosition({
      thLeft: 0,
      thRight: 60,
      thTop: 40,
      thBottom: 76,
      containerLeft: 60,
      containerRight: 400,
      wrapLeft: 50,
      wrapTop: 30,
    }),
    null
  );
});

test('computeRowHandlePosition sits in the strip left of the table, vertically centred on the row', () => {
  assert.deepEqual(
    computeRowHandlePosition({
      trTop: 80,
      trHeight: 36,
      gridLeft: 60,
      wrapLeft: 60,
      wrapTop: 30,
    }),
    { left: -28, top: 57 }
  );
});

test('computeInsertLayout centres the + exactly on its guide line', () => {
  const base = { tableTop: 100, tableBottom: 300, gridLeft: 60, gridRight: 400, wrapLeft: 50, wrapTop: 40 };
  const col = computeInsertLayout({ ...base, axis: 'col', pos: 150 });
  assert.deepEqual(col.marker, { left: 100, top: 43 });
  assert.equal(col.line.left + col.line.width / 2, col.marker.left);
  assert.equal(col.line.top, col.marker.top); // runs from the + down to the table's bottom edge
  assert.equal(col.line.top + col.line.height, 300 - base.wrapTop);
  const row = computeInsertLayout({ ...base, axis: 'row', pos: 180 });
  assert.deepEqual(row.marker, { left: -9, top: 140 });
  assert.equal(row.line.top + row.line.height / 2, row.marker.top);
  assert.equal(row.line.left, row.marker.left); // runs from the + across to the table's right edge
  assert.equal(row.line.left + row.line.width, 400 - base.wrapLeft);
});

test('computeTableMenuPosition opens downward with space and flips upward near viewport bottom', () => {
  const down = computeTableMenuPosition(
    { top: 100, bottom: 124, left: 200 },
    { top: 80, left: 180, width: 500 },
    { width: 180, height: 200 },
    800
  );
  assert.deepEqual(down, { top: 48, left: 20, flipped: false });

  const up = computeTableMenuPosition(
    { top: 680, bottom: 704, left: 200 },
    { top: 400, left: 180, width: 500 },
    { width: 180, height: 200 },
    750
  );
  assert.deepEqual(up, { top: 76, left: 20, flipped: true });
});

test('findRowCrossingY locates the single crossing row in O(log N) reads on 1700 rows', () => {
  const rowCount = 1700;
  const rowHeight = 32;
  let reads = 0;
  const getRect = (idx: number) => {
    reads++;
    return { top: 100 + idx * rowHeight, bottom: 100 + (idx + 1) * rowHeight };
  };

  const hit = findRowCrossingY(rowCount, getRect, 100 + 1234 * rowHeight + 10);
  assert.deepEqual(hit, {
    index: 1234,
    rect: { top: 100 + 1234 * rowHeight, bottom: 100 + 1235 * rowHeight },
  });
  assert.ok(reads <= 15, `expected O(log N) reads (<=15), got ${reads}`);

  reads = 0;
  assert.equal(findRowCrossingY(rowCount, getRect, 50), null);
  assert.ok(reads <= 15);
});

test('findNearestRowBorderFast and resolveInsertTargetFast avoid scanning all 1700 rows', () => {
  const rowCount = 1700;
  const rowHeight = 32;
  let reads = 0;
  const getRect = (idx: number) => {
    reads++;
    return { top: 100 + idx * rowHeight, bottom: 100 + (idx + 1) * rowHeight };
  };

  // Known hovered row: O(1) reads (at most 5 neighbor rects).
  const borderY = 100 + 850 * rowHeight;
  const direct = findNearestRowBorderFast(rowCount, getRect, borderY + 2, 850, 10);
  assert.equal(direct?.index, 850);
  assert.equal(direct?.pos, borderY);
  assert.ok(reads <= 5, `expected O(1) reads when hovered row is known, got ${reads}`);

  // Unknown hovered row (left insert strip): O(log N) reads.
  reads = 0;
  let colReads = 0;
  const hit = resolveInsertTargetFast(
    { x: 10, y: borderY - 1 },
    { left: 20, right: 500, top: 60, bottom: 100 + rowCount * rowHeight, headerBottom: 100 },
    rowCount,
    getRect,
    null,
    () => {
      colReads++;
      return [
        { left: 20, right: 200 },
        { left: 200, right: 500 },
      ];
    },
    10
  );
  assert.deepEqual(hit, { axis: 'row', index: 850, pos: borderY });
  assert.ok(reads <= 20, `expected O(log N) reads without hovered row, got ${reads}`);
  assert.equal(colReads, 0, 'should skip column header measurement when pointer is below header');
});
