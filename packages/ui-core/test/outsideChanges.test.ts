import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeLineChanges,
  findRemovedNotes,
  mergeLineEdits,
  restoreNotes,
} from '../src/markdown/outsideChanges.ts';
import {
  computeTableWidthKeys,
  pickTableWidths,
  resolveSavedTableWidths,
} from '../src/markdown/tableWidthKeys.ts';
import { extractDocumentComments } from '../src/markdown/comments.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { renderBlockHtml } from '../src/markdown/renderer.ts';

const base = ['# Title', '', 'Alpha', '', 'Beta', '', 'Gamma', '', 'Delta'].join('\n');

test('mergeLineEdits merges disjoint edits and refuses overlapping or touching ones', () => {
  const ours = base.replace('Alpha', 'Alpha mine');
  const theirs = base.replace('Delta', 'Delta theirs');
  assert.equal(
    mergeLineEdits(base, ours, theirs),
    base.replace('Alpha', 'Alpha mine').replace('Delta', 'Delta theirs')
  );
  // Same line changed on both sides.
  assert.equal(mergeLineEdits(base, ours, base.replace('Alpha', 'Alpha theirs')), null);
  // Adjacent lines count as touching.
  assert.equal(mergeLineEdits('a\nb\nc', 'A\nb\nc', 'a\nB\nc'), null);
  // Inserts at the same point conflict.
  assert.equal(mergeLineEdits(base, base.replace('Beta', 'X\nBeta'), base.replace('Beta', 'Y\nBeta')), null);
  // One side unchanged.
  assert.equal(mergeLineEdits(base, base, theirs), theirs);
  assert.equal(mergeLineEdits(base, ours, base), ours);
});

test('mergeLineEdits keeps CRLF endings and handles insert plus delete', () => {
  const crlf = base.replace(/\n/g, '\r\n');
  const merged = mergeLineEdits(crlf, crlf.replace('Alpha', 'Alpha 2'), crlf.replace('Gamma\r\n\r\n', ''));
  assert.equal(merged, crlf.replace('Alpha', 'Alpha 2').replace('Gamma\r\n\r\n', ''));
});

test('describeLineChanges lists removed and added lines', () => {
  assert.deepEqual(describeLineChanges('a\nb\nc', 'a\nB\nc'), [
    { line: 2, removed: ['b'], added: ['B'] },
  ]);
  assert.deepEqual(describeLineChanges('a', 'a'), []);
});

const table = '| Name | Value |\n|---|---|\n| a | 1 |';
const doc = [
  '# Spec',
  '',
  '<!-- @comment[open] kind="text" quote="Beta paragraph": Check this -->',
  'Beta paragraph here.',
  '',
  '<!-- table-config: freeze=2 rows=2 -->',
  table,
].join('\n');

test('findRemovedNotes counts removed table settings and comments, ignores edits and moves', () => {
  const stripped = doc
    .replace(/<!-- table-config[^\n]*\n/, '')
    .replace(/<!-- @comment[^\n]*\n/, '');
  const removed = findRemovedNotes(doc, stripped);
  assert.deepEqual(removed.map((n) => n.kind).sort(), ['comment', 'tableConfig']);

  // Reply added / resolved / freeze changed: edits, not removals.
  const edited = doc
    .replace('[open]', '[resolved]')
    .replace('freeze=2 rows=2', 'freeze=3');
  assert.deepEqual(findRemovedNotes(doc, edited), []);

  // Table deleted together with its config: not reported.
  assert.equal(findRemovedNotes(doc, doc.split('\n<!-- table-config')[0]).length, 0);

  // Legacy widths-only config is personal now: ignored.
  const legacy = `<!-- table-config: widths=100,200 -->\n${table}`;
  assert.deepEqual(findRemovedNotes(legacy, table), []);
});

test('restoreNotes re-inserts above the original target and orphans unknown targets', () => {
  const stripped = doc
    .replace(/<!-- table-config[^\n]*\n/, '')
    .replace(/<!-- @comment[^\n]*\n/, '');
  const removed = findRemovedNotes(doc, stripped);
  const result = restoreNotes(stripped, removed);
  assert.equal(result.restored.length, 2);
  assert.equal(result.orphaned.length, 0);
  assert.equal(result.text.split('\n').sort().join('\n'), doc.split('\n').sort().join('\n'));
  assert.ok(result.text.includes('<!-- table-config: freeze=2 rows=2 -->\n| Name | Value |'));
  assert.ok(result.text.includes('Check this -->\nBeta paragraph here.'));

  // Target text rewritten and quote gone: nothing inserted.
  const rewritten = stripped.replace('Beta paragraph here.', 'Totally new text.').replace('Name', 'Label');
  const r2 = restoreNotes(rewritten, removed);
  assert.equal(r2.restored.length, 0);
  assert.equal(r2.orphaned.length, 2);
  assert.equal(r2.text, rewritten);

  // Anchor text edited but quote still present: still found.
  const edited = stripped.replace('Beta paragraph here.', 'Beta paragraph here, extended.');
  assert.equal(restoreNotes(edited, removed.filter((n) => n.kind === 'comment')).restored.length, 1);
});

test('restoreNotes keeps table-config adjacent when a comment sits above the same table', () => {
  const withBoth = `<!-- @comment[open]: Table note -->\n<!-- table-config: freeze=2 -->\n${table}`;
  const stripped = table;
  const out = restoreNotes(stripped, findRemovedNotes(withBoth, stripped));
  assert.equal(out.text.split('\n')[1].startsWith('<!-- table-config'), true);
  assert.equal(out.text.split('\n').at(-4), '<!-- table-config: freeze=2 -->');
});

test('table width keys use header signature, disambiguate duplicates, and migrate legacy keys', () => {
  const md = `${table}\n\n| name | VALUE |\n|---|---|\n| b | 2 |\n\n| Name | Value |\n|---|---|\n| c | 3 |`;
  const blocks = parseSpecBlocks(md);
  const keys = [...computeTableWidthKeys('a.md', blocks).values()];
  assert.equal(keys[0].key, 'a.md::name|value');
  assert.equal(keys[1].key, 'a.md::name|value#2');
  assert.equal(keys[2].key, 'a.md::name|value#3');
  assert.deepEqual(keys.map((k) => k.legacyKey), ['a.md::0', 'a.md::1', 'a.md::2']);

  // New key wins; legacy used once and flagged for migration; nothing otherwise.
  assert.deepEqual(resolveSavedTableWidths({ 'a.md::name|value': [1], 'a.md::0': [2] }, keys[0]), {
    widths: [1],
    migrate: false,
  });
  assert.deepEqual(resolveSavedTableWidths({ 'a.md::0': [2] }, keys[0]), { widths: [2], migrate: true });
  assert.deepEqual(resolveSavedTableWidths({ 'a.md::0': [2] }, keys[1]), { migrate: false });
  assert.deepEqual(resolveSavedTableWidths(undefined, keys[0]), { migrate: false });
});

test('width precedence is personal, then legacy file widths, then defaults', () => {
  assert.deepEqual(pickTableWidths([10, 20], [30, 40]), [10, 20]);
  assert.deepEqual(pickTableWidths(undefined, [30, 40]), [30, 40]);
  assert.deepEqual(pickTableWidths([], [30, 40]), [30, 40]);
  assert.equal(pickTableWidths(undefined, undefined), undefined);
  // Legacy widths= is still read from the file.
  const t = parseSpecBlocks(`<!-- table-config: widths=120,240 -->\n${table}`).find((b) => b.type === 'table');
  assert.deepEqual(t?.table?.colWidths, [120, 240]);
});

test('width and freeze mismatches render safely without needing a rewrite', () => {
  const tooMany = parseSpecBlocks(`<!-- table-config: freeze=9 rows=9 widths=100,200,300,400 -->\n${table}`);
  const html = renderBlockHtml(tooMany.find((b) => b.type === 'table')!);
  assert.equal((html.match(/<col /g) ?? []).length, 2);
  assert.ok(html.includes('data-freeze-cols="2"'));
  assert.ok(html.includes('data-freeze-rows="2"'));

  const tooFew = parseSpecBlocks(`<!-- table-config: widths=150 -->\n${table}`);
  const html2 = renderBlockHtml(tooFew.find((b) => b.type === 'table')!);
  assert.ok(html2.includes('<col style="width:150px;min-width:150px;"><col>'));
});

test('comments with missing quotes or no following block are flagged orphaned', () => {
  const ok = extractDocumentComments(
    parseSpecBlocks('<!-- @comment[open] kind="text" quote="hello world": x -->\nSay **hello** [world](http://u).')
  );
  assert.equal(ok[0].orphaned, false);
  const gone = extractDocumentComments(
    parseSpecBlocks('<!-- @comment[open] kind="text" quote="vanished text": x -->\nSomething else.')
  );
  assert.equal(gone[0].orphaned, true);
  const trailing = extractDocumentComments(parseSpecBlocks('Para.\n\n<!-- @comment[open]: dangling -->'));
  assert.equal(trailing[0].orphaned, true);
  const plain = extractDocumentComments(parseSpecBlocks('<!-- @comment[open]: general -->\nPara.'));
  assert.equal(plain[0].orphaned, false);
});
