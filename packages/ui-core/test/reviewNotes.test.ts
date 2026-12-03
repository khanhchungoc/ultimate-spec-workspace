import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countReviewNotesByPath,
  addReviewNote,
  createReviewNoteId,
  formatReviewNoteLocation,
  formatReviewNotesForChat,
  moveReviewNote,
  removeReviewNote,
  summarizeReviewNote,
  updateReviewNoteComment,
  type ReviewNote,
} from '../src/markdown/reviewNotes.ts';

const mk = (over: Partial<ReviewNote> = {}): ReviewNote => ({
  id: 'a',
  path: 'specs/a.md',
  kind: 'text',
  startLine: 12,
  endLine: 20,
  snippet: 'hello',
  comment: '',
  ...over,
});

test('createReviewNoteId is unique', () => {
  assert.notEqual(createReviewNoteId(), createReviewNoteId());
});

test('add/update/remove are immutable', () => {
  const orig: readonly ReviewNote[] = [mk()];
  const added = addReviewNote(orig, mk({ id: 'b' }));
  assert.equal(orig.length, 1);
  assert.equal(added.length, 2);
  const updated = updateReviewNoteComment(added, 'b', 'hi');
  assert.equal(added[1].comment, '');
  assert.equal(updated[1].comment, 'hi');
  const removed = removeReviewNote(updated, 'a');
  assert.equal(updated.length, 2);
  assert.deepEqual(removed.map((n) => n.id), ['b']);
});

test('moveReviewNote swaps and no-ops at edges', () => {
  const list = [mk({ id: '1' }), mk({ id: '2' }), mk({ id: '3' })];
  assert.deepEqual(moveReviewNote(list, '2', -1).map((n) => n.id), ['2', '1', '3']);
  assert.deepEqual(moveReviewNote(list, '2', 1).map((n) => n.id), ['1', '3', '2']);
  assert.deepEqual(moveReviewNote(list, '1', -1).map((n) => n.id), ['1', '2', '3']);
  assert.deepEqual(moveReviewNote(list, '3', 1).map((n) => n.id), ['1', '2', '3']);
  assert.deepEqual(list.map((n) => n.id), ['1', '2', '3']);
});

test('location variants', () => {
  assert.equal(formatReviewNoteLocation(mk()), '@specs/a.md:L12-L20');
  assert.equal(formatReviewNoteLocation(mk({ endLine: 12 })), '@specs/a.md:L12');
  assert.equal(formatReviewNoteLocation(mk({ endLine: undefined })), '@specs/a.md:L12');
  assert.equal(formatReviewNoteLocation(mk({ startLine: undefined, endLine: undefined })), '@specs/a.md');
  assert.equal(formatReviewNoteLocation(mk({ kind: 'file' })), '@specs/a.md');
  assert.equal(formatReviewNoteLocation(mk({ context: 'table "Fee"' })), '@specs/a.md:L12-L20 (table "Fee")');
  assert.equal(formatReviewNoteLocation(mk({ path: 'specs\\sub\\a.md' })), '@specs/sub/a.md:L12-L20');
});

test('summarize', () => {
  assert.equal(summarizeReviewNote(mk({ snippet: '\n  foo   bar \nbaz' })).preview, 'foo bar');
  const long = summarizeReviewNote(mk({ snippet: 'x'.repeat(200) })).preview;
  assert.equal(long.length, 80);
  assert.ok(long.endsWith('…'));
  assert.equal(summarizeReviewNote(mk({ kind: 'file' })).preview, 'Whole file');
});

test('empty list', () => {
  assert.equal(formatReviewNotesForChat([]), '');
});

test('full format with text and table, pluralisation', () => {
  const out = formatReviewNotesForChat([
    mk({ path: 'specs/payments.md', startLine: 42, endLine: 44, snippet: 'Refunds MUST be processed within 5 days', comment: 'change to 3 business days' }),
    mk({
      id: 'b',
      path: 'specs\\payments.md',
      kind: 'table',
      startLine: 88,
      endLine: 88,
      context: 'table "Fee matrix"',
      tableHeaderMd: '| Currency | Fee | Cap |\n| :--- | :--- | :--- |',
      snippet: '| EUR | 1.2% | 50 |',
      comment: 'cap should be 40',
    }),
  ]);
  assert.equal(
    out,
    [
      'Review notes (2 items, 1 file)',
      '',
      '1. @specs/payments.md:L42-L44',
      '   > Refunds MUST be processed within 5 days',
      '   Note: change to 3 business days',
      '',
      '2. @specs/payments.md:L88 (table "Fee matrix")',
      '   | Currency | Fee | Cap |',
      '   | :--- | :--- | :--- |',
      '   | EUR | 1.2% | 50 |',
      '   Note: cap should be 40',
    ].join('\n'),
  );
});

test('pluralisation: 1 item, 3 files', () => {
  assert.ok(formatReviewNotesForChat([mk()]).startsWith('Review notes (1 item, 1 file)'));
  const three = formatReviewNotesForChat([mk({ path: 'a.md' }), mk({ path: 'b.md' }), mk({ path: 'c.md' })]);
  assert.ok(three.startsWith('Review notes (3 items, 3 files)'));
});

test('file kind, empty comment omitted, blank snippet lines, multi-line comment', () => {
  const file = formatReviewNotesForChat([mk({ kind: 'file', startLine: undefined, endLine: undefined, snippet: '', comment: 'split it' })]);
  assert.equal(file, 'Review notes (1 item, 1 file)\n\n1. @specs/a.md\n   Note: split it');
  const out = formatReviewNotesForChat([mk({ snippet: 'a\n\nb', comment: '  \n' })]);
  assert.equal(out, 'Review notes (1 item, 1 file)\n\n1. @specs/a.md:L12-L20\n   > a\n   >\n   > b');
  const multi = formatReviewNotesForChat([mk({ snippet: 'x', comment: 'one\ntwo' })]);
  assert.ok(multi.endsWith('   Note: one\n   two'));
});

test('snippet cap', () => {
  const snippet = Array.from({ length: 35 }, (_, i) => `l${i + 1}`).join('\n');
  const out = formatReviewNotesForChat([mk({ snippet })]).split('\n');
  assert.ok(out.includes('   > l30'));
  assert.ok(!out.includes('   > l31'));
  assert.equal(out[out.length - 1], '   > … (5 more lines)');
  const table = formatReviewNotesForChat([mk({ kind: 'table', snippet })]).split('\n');
  assert.equal(table[table.length - 1], '   … (5 more lines)');
});

test('countReviewNotesByPath counts notes per normalised path', () => {
  const base = { kind: 'text' as const, snippet: 's', comment: '' };
  const counts = countReviewNotesByPath([
    { ...base, id: 'a', path: 'specs/a.md' },
    { ...base, id: 'b', path: 'specs\\a.md' },
    { ...base, id: 'c', path: 'specs/b.md', kind: 'file' as const, snippet: '' },
  ]);
  assert.equal(counts.get('specs/a.md'), 2);
  assert.equal(counts.get('specs/b.md'), 1);
  assert.equal(counts.size, 2);
});
