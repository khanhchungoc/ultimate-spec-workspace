import test from 'node:test';
import assert from 'node:assert/strict';
import { listItemLineRanges, locateListItem } from '../src/markdown/listItemLines.ts';

test('flat bullet list', () => {
  assert.deepEqual(listItemLineRanges('- a\n- b\n- c'), [
    { start: 1, end: 1 },
    { start: 2, end: 2 },
    { start: 3, end: 3 },
  ]);
});

test('nested list: parent spans children, document order', () => {
  const raw = '- a\n  - a1\n  - a2\n- b';
  assert.deepEqual(listItemLineRanges(raw), [
    { start: 1, end: 3 },
    { start: 2, end: 2 },
    { start: 3, end: 3 },
    { start: 4, end: 4 },
  ]);
});

test('ordered list with under-indented nesting', () => {
  const raw = '1. one\n  - x\n2. two';
  const r = listItemLineRanges(raw);
  assert.equal(r.length, 3);
  assert.deepEqual(r[0], { start: 1, end: 2 });
  assert.deepEqual(r[2], { start: 3, end: 3 });
});

test('task list items', () => {
  const raw = '- [ ] todo\n- [x] done';
  assert.deepEqual(listItemLineRanges(raw), [
    { start: 1, end: 1 },
    { start: 2, end: 2 },
  ]);
});

test('locateListItem offsets by block start line and returns source', () => {
  const raw = '- a\n  - a1\n- b';
  assert.deepEqual(locateListItem(raw, 10, 1, 3), { startLine: 11, endLine: 11, snippet: '  - a1' });
  assert.deepEqual(locateListItem(raw, 10, 0, 3), { startLine: 10, endLine: 11, snippet: '- a\n  - a1' });
});

test('locateListItem returns null on count mismatch', () => {
  assert.equal(locateListItem('- a\n- b', 1, 0, 3), null);
});
