import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { createTableSplice } from '../src/markdown/tableReplace.ts';
import { createDocumentHistory, historyMetaForInput } from '../src/ui/documentHistory.ts';
import { changedCell, changeEnd } from '../src/ui/textChange.ts';

test('changeEnd puts the caret where the change ends', () => {
  assert.equal(changeEnd('one two', 'one'), 3, 'typing undone');
  assert.equal(changeEnd('one', 'one two'), 7, 'typing redone');
  assert.equal(changeEnd('ab ef', 'ab cd ef'), 6, 'deleted text back in the middle');
  assert.equal(changeEnd('aaa', 'aaaa'), 4, 'repeated characters');
  assert.equal(changeEnd('same', 'same'), 4);
});

test('changedCell finds the first different cell, header as row -1', () => {
  const table = { headers: ['A', 'B'], rows: [['1', '2']] };
  assert.deepEqual(changedCell(table, { headers: ['A', 'B'], rows: [['1', 'x']] }), { row: 0, col: 1 });
  assert.deepEqual(changedCell(table, { headers: ['Z', 'B'], rows: table.rows }), { row: -1, col: 0 });
  assert.equal(changedCell(table, table), null);
  const longer = { headers: ['A', 'B'], rows: [['1', '2'], ['', '']] };
  assert.deepEqual(changedCell(longer, table), { row: 0, col: 1 }, 'a row at the end went away');
});

test('a pause of one second since the last key starts a new undo step; a paste is its own step', () => {
  const history = createDocumentHistory();
  const type = (text: string, now: number, inputType = 'insertText') =>
    history.push(text, { ...historyMetaForInput({ inputType } as unknown as Event), now });
  history.reset('');
  type('a', 0);
  type('ab', 999);
  type('abc', 1998); // 999 ms after the last key: the same step, however long the run is
  type('abcd', 2998);
  type('abcd pasted', 3000, 'insertFromPaste');
  type('abcd pasted!', 3001);
  assert.deepEqual(history.exportSnapshot().entries, ['', 'abc', 'abcd', 'abcd pasted', 'abcd pasted!']);
});

test('a table splice keeps the lines that did not change, while the table grows and shrinks', () => {
  const text = '# T\n\n| Name | Value |\n| --- | --- |\n|cell|1|\n\nLast line.\n';
  const blocks = parseSpecBlocks(text);
  const splice = createTableSplice(text, blocks, blocks.findIndex((b) => b.type === 'table'));
  const edit = (rows: string) => `| Name | Value |\n| :--- | :--- |\n${rows}`;
  const longer = splice(text, edit('| cell | 1 |\n| new |  |'));
  assert.equal(longer, text.replace('|cell|1|\n', '|cell|1|\n| new |  |\n'));
  assert.equal(splice(longer, edit('| cell | 2 |')), text.replace('|cell|1|', '| cell | 2 |'));
});

test('a new run starts its own step without a pause', () => {
  const history = createDocumentHistory();
  history.reset('');
  history.push('a', { coalesce: true, kind: 'insert', now: 0 });
  history.push('ab', { coalesce: true, kind: 'insert', newRun: true, now: 1 });
  history.push('abc', { coalesce: true, kind: 'insert', now: 2 });
  assert.deepEqual(history.exportSnapshot().entries, ['', 'a', 'abc']);
});
