import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findTextMatches,
  formatMatchCount,
  replaceAllInText,
  replaceInLineRange,
} from '../src/ui/findReplace.ts';

const plain = { caseSensitive: false, wholeWord: false };

test('findTextMatches ignores case by default and honours match case', () => {
  assert.deepEqual(findTextMatches('Order order ORDER', 'order', plain).length, 3);
  assert.deepEqual(findTextMatches('Order order ORDER', 'order', { ...plain, caseSensitive: true }), [
    { start: 6, end: 11 },
  ]);
});

test('findTextMatches treats the query as plain text, not a pattern', () => {
  assert.equal(findTextMatches('a.b axb (x)', 'a.b', plain).length, 1);
  assert.equal(findTextMatches('cost $5 (x)', '(x)', plain).length, 1);
  assert.deepEqual(findTextMatches('anything', '', plain), []);
});

test('whole word skips matches inside longer words, including accented ones', () => {
  const opts = { ...plain, wholeWord: true };
  assert.deepEqual(findTextMatches('user users superuser user_id user.', 'user', opts), [
    { start: 0, end: 4 },
    { start: 29, end: 33 },
  ]);
  assert.equal(findTextMatches('caféuser user', 'user', opts).length, 1);
});

test('replaceInLineRange changes only the chosen match inside the block lines', () => {
  const src = '# Title\n\nThe user and the user.\n\nuser outside';
  const next = replaceInLineRange(src, 3, 3, 'user', plain, 'customer', 1, 2);
  assert.equal(next, '# Title\n\nThe user and the customer.\n\nuser outside');
});

test('replaceInLineRange replaces all matches in the block and keeps CRLF line endings', () => {
  const src = 'a user\r\nuser b\r\nuser c';
  assert.equal(replaceInLineRange(src, 1, 2, 'user', plain, 'x', 'all', 2), 'a x\r\nx b\r\nuser c');
  assert.equal(replaceInLineRange(src, 3, 3, 'user', plain, 'x', 'all', 1), 'a user\r\nuser b\r\nx c');
});

test('replaceInLineRange refuses when the source holds hidden matches (e.g. a link address)', () => {
  const src = 'See [the spec](spec.md) for details.';
  // The reader sees "spec" once; the source has it twice.
  assert.equal(replaceInLineRange(src, 1, 1, 'spec', plain, 'doc', 0, 1), null);
});

test('replaceInLineRange refuses out-of-range lines and missing occurrences', () => {
  assert.equal(replaceInLineRange('one\ntwo', 3, 3, 'one', plain, 'x', 0, 1), null);
  assert.equal(replaceInLineRange('one\ntwo', 1, 1, 'one', plain, 'x', 4, 1), null);
});

test('replacement text is inserted literally ($ patterns are not expanded)', () => {
  assert.equal(replaceInLineRange('price', 1, 1, 'price', plain, '$& $1', 0, 1), '$& $1');
  assert.deepEqual(replaceAllInText('a a', 'a', plain, '$&$&'), { text: '$&$& $&$&', count: 2 });
});

test('replaceAllInText counts replacements', () => {
  assert.deepEqual(replaceAllInText('MUST must Must', 'must', { ...plain, caseSensitive: true }, 'SHOULD'), {
    text: 'MUST SHOULD Must',
    count: 1,
  });
});

test('formatMatchCount', () => {
  assert.equal(formatMatchCount(0, 0, ''), '');
  assert.equal(formatMatchCount(0, 0, 'x'), 'No results');
  assert.equal(formatMatchCount(2, 7, 'x'), '3 of 7');
});
