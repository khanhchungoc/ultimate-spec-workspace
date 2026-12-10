import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPasteMatrix,
  applyTsvMatrix,
  cellsInRect,
  clampPos,
  clearRect,
  computeColHandlePosition,
  computeInsertLayout,
  computeRowHandlePosition,
  computeTableMenuPosition,
  deleteTableCols,
  deleteTableRows,
  duplicateTableCols,
  duplicateTableRows,
  findNearestRowBorderFast,
  findRowCrossingY,
  moveTableCols,
  moveTableRows,
  normalizeRect,
  rangeIndices,
  rectCellCount,
  rectToTsv,
  removeIndices,
  reorderDomNodes,
  resolveInsertTargetFast,
  selectionToCsv,
  selectionToMarkdown,
  setTableColumnAlignment,
  shiftTableCols,
  shiftTableRows,
  toggleIndex,
  type TableData,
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
  assert.equal(selectionToCsv('row', [-1, 1], headers, rows), 'Name,Note\nb,"say ""hi"""');
  assert.equal(selectionToCsv('row', [-1], headers, rows), 'Name,Note');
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
    selectionToMarkdown('row', [-1, 1], headers, ['left', 'right'], rows),
    '| Name | Note |\n| :--- | ---: |\n| b | z |'
  );
  assert.equal(
    selectionToMarkdown('row', [-1], headers, ['left', 'right'], rows),
    '| Name | Note |\n| :--- | ---: |'
  );
  assert.equal(
    selectionToMarkdown('col', [1], headers, ['left', 'right'], rows),
    '| Note |\n| ---: |\n| x\\|y |\n| z |'
  );
});

test('removeIndices drops several entries', () => {
  assert.deepEqual(removeIndices(['a', 'b', 'c', 'd'], [0, 2]), ['b', 'd']);
});

test('applyPasteMatrix handles empty matrices as a no-op', () => {
  const data: TableData = { headers: ['A', 'B'], alignments: ['left', null], rows: [['1', '2']] };
  assert.deepEqual(applyPasteMatrix(data, [], { r1: 0, c1: 0, r2: 1, c2: 1 }), {
    rect: { r1: 0, c1: 0, r2: 1, c2: 1 },
    addedCols: 0,
    addedRows: 0,
  });
  assert.deepEqual(applyPasteMatrix(data, [[]], { r1: 1, c1: 0, r2: 1, c2: 0 }), {
    rect: { r1: 1, c1: 0, r2: 1, c2: 0 },
    addedCols: 0,
    addedRows: 0,
  });
  assert.deepEqual(data.rows, [['1', '2']]);
});

test('applyPasteMatrix tiles 1x1, 1xN, Nx1, and divisible sub-matrices across targetRect', () => {
  const d1: TableData = {
    headers: ['H1', 'H2', 'H3'],
    alignments: [null, null, null],
    rows: [
      ['1', '2', '3'],
      ['4', '5', '6'],
    ],
  };
  const r1 = applyPasteMatrix(d1, [['X']], { r1: 0, c1: 1, r2: 2, c2: 2 });
  assert.deepEqual(r1, { rect: { r1: 0, c1: 1, r2: 2, c2: 2 }, addedCols: 0, addedRows: 0 });
  assert.deepEqual(d1.headers, ['H1', 'X', 'X']);
  assert.deepEqual(d1.rows, [
    ['1', 'X', 'X'],
    ['4', 'X', 'X'],
  ]);

  const d2: TableData = {
    headers: ['H1', 'H2', 'H3', 'H4'],
    alignments: [null, null, null, null],
    rows: [
      ['a', 'b', 'c', 'd'],
      ['e', 'f', 'g', 'h'],
    ],
  };
  applyPasteMatrix(d2, [['1', '2']], { r1: 1, c1: 0, r2: 2, c2: 3 });
  assert.deepEqual(d2.rows, [
    ['1', '2', '1', '2'],
    ['1', '2', '1', '2'],
  ]);

  const d3: TableData = {
    headers: ['H1', 'H2', 'H3'],
    alignments: [null, null, null],
    rows: [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
      ['g', 'h', 'i'],
      ['j', 'k', 'l'],
    ],
  };
  applyPasteMatrix(d3, [['p'], ['q']], { r1: 1, c1: 0, r2: 4, c2: 1 });
  assert.deepEqual(d3.rows, [
    ['p', 'p', 'c'],
    ['q', 'q', 'f'],
    ['p', 'p', 'i'],
    ['q', 'q', 'l'],
  ]);

  const d4: TableData = {
    headers: ['H1', 'H2', 'H3', 'H4'],
    alignments: [null, null, null, null],
    rows: [
      ['', '', '', ''],
      ['', '', '', ''],
      ['', '', '', ''],
      ['', '', '', ''],
    ],
  };
  applyPasteMatrix(
    d4,
    [
      ['1', '2'],
      ['3', '4'],
    ],
    { r1: 1, c1: 0, r2: 4, c2: 3 }
  );
  assert.deepEqual(d4.rows, [
    ['1', '2', '1', '2'],
    ['3', '4', '3', '4'],
    ['1', '2', '1', '2'],
    ['3', '4', '3', '4'],
  ]);
});

test('applyPasteMatrix pastes natural size on non-divisible selection and expands columns/rows', () => {
  const data: TableData = {
    headers: ['A', 'B'],
    alignments: ['left', 'right'],
    rows: [['1', '2']],
    colWidths: [100, 140],
  };
  const res = applyPasteMatrix(
    data,
    [
      ['h2', 'h3', 'h4'],
      ['x', 'y'],
      ['p', 'q', 'r'],
    ],
    { r1: 0, c1: 1, r2: 1, c2: 1 }
  );
  assert.deepEqual(res, {
    rect: { r1: 0, c1: 1, r2: 2, c2: 3 },
    addedCols: 2,
    addedRows: 1,
  });
  assert.deepEqual(data.headers, ['A', 'h2', 'h3', 'h4']);
  assert.deepEqual(data.alignments, ['left', 'right', null, null]);
  assert.deepEqual(data.colWidths, [100, 140, 120, 120]);
  assert.deepEqual(data.rows, [
    ['1', 'x', 'y', ''],
    ['', 'p', 'q', 'r'],
  ]);
});

test('deleteTableRows promotes row 0 when header is deleted and returns null if all rows deleted', () => {
  const data: TableData = {
    headers: ['H1', 'H2'],
    alignments: ['left', 'center'],
    rows: [
      ['r0a', 'r0b'],
      ['r1a', 'r1b'],
    ],
    colWidths: [100, 200],
  };
  const promoted = deleteTableRows(data, [-1]);
  assert.deepEqual(promoted, {
    headers: ['r0a', 'r0b'],
    alignments: ['left', 'center'],
    rows: [['r1a', 'r1b']],
    colWidths: [100, 200],
  });
  assert.equal(deleteTableRows(data, [-1, 0, 1]), null);
});

test('deleteTableCols deletes columns and returns null if all columns deleted', () => {
  const data: TableData = {
    headers: ['A', 'B', 'C'],
    alignments: ['left', 'center', 'right'],
    rows: [
      ['1', '2', '3'],
      ['4', '5', '6'],
    ],
    colWidths: [80, 100, 120],
  };
  assert.deepEqual(deleteTableCols(data, [1, 99]), {
    headers: ['A', 'C'],
    alignments: ['left', 'right'],
    rows: [
      ['1', '3'],
      ['4', '6'],
    ],
    colWidths: [80, 120],
  });
  assert.equal(deleteTableCols(data, [0, 1, 2]), null);
});

test('moveTableRows and shiftTableRows support moving header and non-contiguous rows', () => {
  const data: TableData = {
    headers: ['H'],
    alignments: ['left'],
    rows: [['R0'], ['R1'], ['R2']],
  };
  // Move header down before R2 (index 2)
  const movedHeader = moveTableRows(data, [-1], 2);
  assert.deepEqual(movedHeader.data.headers, ['R0']);
  assert.deepEqual(movedHeader.data.rows, [['R1'], ['H'], ['R2']]);
  assert.deepEqual(movedHeader.selected, [1]);

  // Move body row R1 to header position (-1)
  const promoted = moveTableRows(data, [1], -1);
  assert.deepEqual(promoted.data.headers, ['R1']);
  assert.deepEqual(promoted.data.rows, [['H'], ['R0'], ['R2']]);
  assert.deepEqual(promoted.selected, [-1]);

  // Non-contiguous rows [0, 2] shifted up
  const shiftedUp = shiftTableRows(data, [2, 0], -1);
  assert.ok(shiftedUp);
  assert.deepEqual(shiftedUp.data.headers, ['R0']);
  assert.deepEqual(shiftedUp.data.rows, [['R2'], ['H'], ['R1']]);
  assert.deepEqual(shiftedUp.selected, [-1, 0]);

  // Non-contiguous [-1, 1] shifted down
  const shiftedDown = shiftTableRows(data, [-1, 1], 1);
  assert.ok(shiftedDown);
  assert.deepEqual(shiftedDown.data.headers, ['R0']);
  assert.deepEqual(shiftedDown.data.rows, [['R2'], ['H'], ['R1']]);
  assert.deepEqual(shiftedDown.selected, [1, 2]);

  // Boundaries return null
  assert.equal(shiftTableRows(data, [-1], -1), null);
  assert.equal(shiftTableRows(data, [2], 1), null);
  assert.equal(shiftTableRows(data, [], 1), null);
});

test('moveTableCols and shiftTableCols support non-contiguous blocks and boundary checks', () => {
  const data: TableData = {
    headers: ['A', 'B', 'C', 'D'],
    alignments: ['left', 'center', 'right', null],
    rows: [['1', '2', '3', '4']],
    colWidths: [10, 20, 30, 40],
  };
  const moved = moveTableCols(data, [0, 2], 4);
  assert.deepEqual(moved.data.headers, ['B', 'D', 'A', 'C']);
  assert.deepEqual(moved.data.alignments, ['center', null, 'left', 'right']);
  assert.deepEqual(moved.data.rows, [['2', '4', '1', '3']]);
  assert.deepEqual(moved.data.colWidths, [20, 40, 10, 30]);
  assert.deepEqual(moved.selected, [2, 3]);

  const shiftedLeft = shiftTableCols(data, [1, 3], -1);
  assert.ok(shiftedLeft);
  assert.deepEqual(shiftedLeft.data.headers, ['B', 'D', 'A', 'C']);
  assert.deepEqual(shiftedLeft.selected, [0, 1]);

  const shiftedRight = shiftTableCols(data, [0, 2], 1);
  assert.ok(shiftedRight);
  assert.deepEqual(shiftedRight.data.headers, ['B', 'D', 'A', 'C']);
  assert.deepEqual(shiftedRight.selected, [2, 3]);

  assert.equal(shiftTableCols(data, [0], -1), null);
  assert.equal(shiftTableCols(data, [3], 1), null);
  assert.equal(shiftTableCols(data, [], -1), null);
});

test('duplicateTableRows and duplicateTableCols insert copies after the last selected index', () => {
  const data: TableData = {
    headers: ['A', 'B', 'C'],
    alignments: ['left', 'center', 'right'],
    rows: [
      ['1', '2', '3'],
      ['4', '5', '6'],
    ],
    colWidths: [80, 100, 120],
  };

  const dupHeader = duplicateTableRows(data, [-1]);
  assert.deepEqual(dupHeader.data.headers, ['A', 'B', 'C']);
  assert.deepEqual(dupHeader.data.rows, [
    ['A', 'B', 'C'],
    ['1', '2', '3'],
    ['4', '5', '6'],
  ]);
  assert.deepEqual(dupHeader.selected, [0]);

  const dupRows = duplicateTableRows(data, [-1, 1]);
  assert.deepEqual(dupRows.data.rows, [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['A', 'B', 'C'],
    ['4', '5', '6'],
  ]);
  assert.deepEqual(dupRows.selected, [2, 3]);

  const dupCols = duplicateTableCols(data, [0, 2]);
  assert.deepEqual(dupCols.data.headers, ['A', 'B', 'C', 'A', 'C']);
  assert.deepEqual(dupCols.data.alignments, ['left', 'center', 'right', 'left', 'right']);
  assert.deepEqual(dupCols.data.rows, [
    ['1', '2', '3', '1', '3'],
    ['4', '5', '6', '4', '6'],
  ]);
  assert.deepEqual(dupCols.data.colWidths, [80, 100, 120, 80, 120]);
  assert.deepEqual(dupCols.selected, [3, 4]);
});

test('setTableColumnAlignment pads alignments and updates only valid columns', () => {
  const data: TableData = {
    headers: ['A', 'B', 'C'],
    alignments: ['left'],
    rows: [['1', '2', '3']],
  };
  const updated = setTableColumnAlignment(data, [1, 2, 9], 'right');
  assert.deepEqual(updated.alignments, ['left', 'right', 'right']);
  assert.deepEqual(data.alignments, ['left']);
});

test('reorderDomNodes uses moveBefore when supported and falls back to append', () => {
  const origElement = (globalThis as { Element?: unknown }).Element;
  try {
    const calls: string[] = [];
    const nodeA = { id: 'a' } as unknown as Element;
    const nodeB = { id: 'b' } as unknown as Element;

    class FakeElementWithMoveBefore {
      moveBefore(node: Node, child: Node | null): void {
        calls.push(`moveBefore:${(node as unknown as { id: string }).id}:${String(child)}`);
      }
      append(node: Node): void {
        calls.push(`append:${(node as unknown as { id: string }).id}`);
      }
    }
    (globalThis as { Element?: unknown }).Element = FakeElementWithMoveBefore;
    const c1 = new FakeElementWithMoveBefore() as unknown as Element;
    reorderDomNodes(c1, [nodeB, nodeA]);
    assert.deepEqual(calls, ['moveBefore:b:null', 'moveBefore:a:null']);

    calls.length = 0;
    class FakeElementWithoutMoveBefore {
      append(node: Node): void {
        calls.push(`append:${(node as unknown as { id: string }).id}`);
      }
    }
    (globalThis as { Element?: unknown }).Element = FakeElementWithoutMoveBefore;
    const c2 = new FakeElementWithoutMoveBefore() as unknown as Element;
    reorderDomNodes(c2, [nodeB, nodeA]);
    assert.deepEqual(calls, ['append:b', 'append:a']);
  } finally {
    if (origElement === undefined) {
      delete (globalThis as { Element?: unknown }).Element;
    } else {
      (globalThis as { Element?: unknown }).Element = origElement;
    }
  }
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
