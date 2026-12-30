import assert from 'node:assert/strict';
import { test } from 'node:test';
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
