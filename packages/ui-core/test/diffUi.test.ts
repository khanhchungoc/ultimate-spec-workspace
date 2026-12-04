import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSpecDiff, type WordDiffToken } from '../src/diff/diffEngine.ts';
import { renderDiffBlockHtml, splitTokensIntoLines } from '../src/diff/diffUi.ts';
import { renderInlineMarkdown } from '../src/markdown/renderer.ts';

const tok = (kind: WordDiffToken['kind'], text: string): WordDiffToken => ({ kind, text });
const count = (html: string, needle: string) => html.split(needle).length - 1;

test('splitTokensIntoLines: single unchanged line', () => {
  const lines = splitTokensIntoLines([tok('equal', 'hello world')]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].kind, 'same');
});

test('splitTokensIntoLines: change on line 2 of 3 only', () => {
  const lines = splitTokensIntoLines([tok('equal', 'a\nb '), tok('add', 'X'), tok('equal', '\nc')]);
  assert.deepEqual(lines.map((l) => l.kind), ['same', 'add', 'same']);
});

test('splitTokensIntoLines: token spanning a newline keeps its kind on both pieces', () => {
  const lines = splitTokensIntoLines([tok('equal', 'a'), tok('add', 'x\ny'), tok('equal', 'b')]);
  assert.deepEqual(lines.map((l) => l.kind), ['add', 'add']);
  assert.deepEqual(lines[1].tokens, [tok('add', 'y'), tok('equal', 'b')]);
});

test('splitTokensIntoLines: add and del on one line is mod; whitespace-only add is not a change', () => {
  assert.equal(splitTokensIntoLines([tok('del', 'old'), tok('add', 'new')])[0].kind, 'mod');
  const lines = splitTokensIntoLines([tok('equal', 'a'), tok('add', '\n'), tok('equal', 'b')]);
  assert.deepEqual(lines.map((l) => l.kind), ['same', 'same']);
});

test('splitTokensIntoLines: empty lines are kept', () => {
  assert.equal(splitTokensIntoLines([tok('equal', 'a\n\nb')]).length, 3);
});

test('modified list marks only the changed item line', () => {
  const diff = computeSpecDiff('- one\n- two\n- three', '- one\n- TWO\n- three');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'class="sb-diff-line'), 3);
  assert.equal(count(html, 'is-changed'), 1);
});

test('modified paragraph on one line has exactly one changed line', () => {
  const diff = computeSpecDiff('The system MUST log.', 'The system SHOULD log.');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'is-changed'), 1);
  assert.ok(html.includes('is-mod'));
});

test('added block: every line is changed and added', () => {
  const diff = computeSpecDiff('', '- a\n- b\n- c');
  assert.equal(diff[0].status, 'added');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'sb-diff-line is-changed is-add'), 3);
  assert.equal(count(html, 'class="sb-diff-line'), 3);
});

test('removed block: every line is changed and removed', () => {
  const diff = computeSpecDiff('first\nsecond', '');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'sb-diff-line is-changed is-del'), 2);
});

test('table diff keeps row classes and has no line spans', () => {
  const oldMd = '| ID | Rule |\n| :--- | :--- |\n| R1 | Old |\n| R3 | Same |';
  const newMd = '| ID | Rule |\n| :--- | :--- |\n| R1 | New |\n| R2 | Extra |\n| R3 | Same |';
  const diff = computeSpecDiff(oldMd, newMd);
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('sb-diff-row-modified'));
  assert.ok(html.includes('sb-diff-row-added'));
  assert.ok(html.includes('sb-diff-row-unchanged'));
  assert.ok(!html.includes('sb-diff-line'));
});
