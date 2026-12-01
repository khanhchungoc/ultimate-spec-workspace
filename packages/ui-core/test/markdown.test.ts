import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteBlockLines,
  detectMergeConflict,
  formatQuoteForChat,
  moveBlockLines,
  parseSpecBlocks,
  serializeTableMarkdown,
  spliceBlockLines,
} from '../src/markdown/parser.ts';

test('spliceBlockLines keeps untouched lines byte-for-byte identical (LF & CRLF)', () => {
  const lf = '# Title\n\nLine A MUST work.\n\nLine B stays.\n';
  const nextLf = spliceBlockLines(lf, 3, 3, 'Line A SHOULD work.');
  assert.equal(nextLf, '# Title\n\nLine A SHOULD work.\n\nLine B stays.\n');

  const crlf = '# Title\r\n\r\nLine A MUST work.\r\n\r\nLine B stays.\r\n';
  const nextCrlf = spliceBlockLines(crlf, 3, 3, 'Line A SHOULD work.');
  assert.equal(nextCrlf, '# Title\r\n\r\nLine A SHOULD work.\r\n\r\nLine B stays.\r\n');
});

test('parseSpecBlocks parses table-config freeze=2, comments, alerts, and html diagrams', () => {
  const md = [
    '# Spec',
    '',
    '<!-- @comment[open]: id=c1 Check -->',
    '<!-- table-config: freeze=2 -->',
    '| ID | Name | Rule |',
    '| :--- | :--- | :--- |',
    '| A1 | Foo | MUST |',
    '',
    '![Seq](./diagrams/seq.html)',
    '',
    '> [!IMPORTANT]',
    '> Keep this.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const table = blocks.find((b) => b.type === 'table');
  assert.ok(table?.table);
  assert.equal(table.table.freezeCols, 2);
  assert.deepEqual(table.table.headers, ['ID', 'Name', 'Rule']);

  const diagram = blocks.find((b) => b.type === 'htmlDiagram');
  assert.equal(diagram?.diagramPath, './diagrams/seq.html');

  const comment = blocks.find((b) => b.type === 'htmlComment');
  assert.ok(comment);
});

test('detectMergeConflict detects standard git conflict markers', () => {
  assert.equal(detectMergeConflict('# Normal\nNo conflicts here.'), false);
  assert.equal(
    detectMergeConflict('<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> main'),
    true
  );
});

test('formatQuoteForChat formats prose and table quotes', () => {
  const prose = formatQuoteForChat('docs\\spec.md', 12, 13, 'Line 1\nLine 2');
  assert.equal(prose, '@docs/spec.md:L12-L13\n> Line 1\n> Line 2');

  const table = formatQuoteForChat(
    'docs/spec.md',
    20,
    20,
    '| A1 | Foo |',
    '| ID | Name |\n| :--- | :--- |'
  );
  assert.equal(table, '@docs/spec.md:L20-L20\n| ID | Name |\n| :--- | :--- |\n| A1 | Foo |');
});

test('serializeTableMarkdown escapes pipes and formats GFM table', () => {
  const md = serializeTableMarkdown(['Col1', 'Col2'], ['left', 'right'], [['a|b', '100']]);
  assert.equal(md, '| Col1 | Col2 |\n| :--- | ---: |\n| a\\|b | 100 |');
});

test('deleteBlockLines removes block cleanly and collapses duplicate blank line', () => {
  const md = '# Title\n\n| A | B |\n| :--- | :--- |\n| 1 | 2 |\n\nAfter.';
  const next = deleteBlockLines(md, 3, 5);
  assert.equal(next, '# Title\n\nAfter.');
});

test('moveBlockLines moves a table upward and downward cleanly', () => {
  const md = '# Title\n\nPara 1\n\n| A | B |\n| :--- | :--- |\n| 1 | 2 |\n\nPara 2';
  const movedUp = moveBlockLines(md, 5, 7, 1);
  assert.ok(movedUp.indexOf('| A | B |') < movedUp.indexOf('Para 1'));

  const movedDown = moveBlockLines(md, 5, 7, 9);
  assert.ok(movedDown.indexOf('Para 2') < movedDown.indexOf('| A | B |'));
});

test('parseSpecBlocks preserves inline markdown, escaped pipes, links, and <br> inside table cells', () => {
  const md = [
    '| **Priority** | Feature | Notes |',
    '| :--- | :--- | :--- |',
    '| **Must** | `Ctrl+S` Save | See [Guide](./guide.md) & `a \\| b` \\| literal<br>- item 1<br>- item 2 |',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const table = blocks.find((b) => b.type === 'table');
  assert.ok(table?.table);
  assert.deepEqual(table.table.headers, ['**Priority**', 'Feature', 'Notes']);
  assert.deepEqual(table.table.rows[0], [
    '**Must**',
    '`Ctrl+S` Save',
    'See [Guide](./guide.md) & `a | b` | literal<br>- item 1<br>- item 2',
  ]);
  const roundTrip = serializeTableMarkdown(
    table.table.headers,
    table.table.alignments,
    table.table.rows
  );
  assert.equal(roundTrip, md);
});
