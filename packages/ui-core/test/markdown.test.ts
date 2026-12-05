import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteBlockLines,
  detectMergeConflict,
  formatQuoteForChat,
  getSectionLineRange,
  getSectionMoveTargets,
  moveBlockLines,
  moveTableRowLines,
  extractMarkdownHeadings,
  parseSpecBlocks,
  serializeTableMarkdown,
  spliceBlockLines,
} from '../src/markdown/parser.ts';

test('extractMarkdownHeadings reuses Markdown parsing and skips frontmatter and deep headings', () => {
  const headings = extractMarkdownHeadings('---\ntitle: Hidden\n---\n\n# One *title*\n\n## Two\n\n#### Four', 3);
  assert.deepEqual(headings, [
    { depth: 1, text: 'One *title*' },
    { depth: 2, text: 'Two' },
  ]);
});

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

test('moveTableRowLines reorders body rows byte-for-byte in LF and CRLF tables', () => {
  const md = [
    '# Spec',
    '',
    '| ID | Rule |',
    '| :--- | :--- |',
    '| R1 | Keep **bold** |',
    '| R2 | Keep `a \\| b` |',
    '| R3 | Last row |',
  ].join('\n');

  const movedDown = moveTableRowLines(md, 3, 7, 0, 2);
  assert.equal(
    movedDown,
    [
      '# Spec',
      '',
      '| ID | Rule |',
      '| :--- | :--- |',
      '| R2 | Keep `a \\| b` |',
      '| R3 | Last row |',
      '| R1 | Keep **bold** |',
    ].join('\n')
  );

  const crlf = md.replace(/\n/g, '\r\n');
  const movedUpCrlf = moveTableRowLines(crlf, 3, 7, 2, 0);
  assert.equal(
    movedUpCrlf,
    [
      '# Spec',
      '',
      '| ID | Rule |',
      '| :--- | :--- |',
      '| R3 | Last row |',
      '| R1 | Keep **bold** |',
      '| R2 | Keep `a \\| b` |',
    ].join('\r\n')
  );

  assert.equal(moveTableRowLines(md, 3, 7, 1, 1), md);
  assert.equal(moveTableRowLines(md, 3, 7, 0, 9), md);
});

test('getSectionLineRange and getSectionMoveTargets group heading sections and table-config comments', () => {
  const md = [
    '# Title',
    '',
    '## Section 1',
    '',
    'Para 1',
    '',
    '### Sub 1.1',
    '',
    'Sub para',
    '',
    '## Section 2',
    '',
    '<!-- table-config: freeze=2 -->',
    '| A | B |',
    '| :--- | :--- |',
    '| 1 | 2 |',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const sec1Idx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '## Section 1');
  const sec2Idx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '## Section 2');
  const tableIdx = blocks.findIndex((b) => b.type === 'table');

  const sec1Range = getSectionLineRange(blocks, sec1Idx);
  assert.equal(sec1Range.startLine, 3);
  assert.equal(sec1Range.endLine, 9);

  const tableRange = getSectionLineRange(blocks, tableIdx);
  assert.equal(tableRange.startLine, 13);
  assert.equal(tableRange.endLine, 16);

  const sec1Targets = getSectionMoveTargets(blocks, sec1Idx);
  assert.equal(sec1Targets.upAfterLine, 0);
  assert.equal(sec1Targets.downAfterLine, 16);

  const sec2Targets = getSectionMoveTargets(blocks, sec2Idx);
  assert.equal(sec2Targets.upAfterLine, 2);
  assert.equal(sec2Targets.downAfterLine, null);

  const swapped = moveBlockLines(md, 11, 16, sec2Targets.upAfterLine!);
  assert.equal(
    swapped,
    [
      '# Title',
      '',
      '## Section 2',
      '',
      '<!-- table-config: freeze=2 -->',
      '| A | B |',
      '| :--- | :--- |',
      '| 1 | 2 |',
      '',
      '## Section 1',
      '',
      'Para 1',
      '',
      '### Sub 1.1',
      '',
      'Sub para',
    ].join('\n')
  );
});

test('parseSpecBlocks extracts YAML frontmatter and preserves subsequent line numbers', () => {
  const md = [
    '---',
    'title: Payment Gateway Spec',
    'status: Draft',
    'tags: [payments, api]',
    '---',
    '',
    '# Overview',
    '',
    'Body paragraph.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  assert.equal(blocks[0]?.type, 'frontmatter');
  assert.equal(blocks[0]?.startLine, 1);
  assert.equal(blocks[0]?.endLine, 5);
  assert.equal(blocks[0]?.value, 'title: Payment Gateway Spec\nstatus: Draft\ntags: [payments, api]');

  const heading = blocks.find((b) => b.type === 'heading');
  assert.equal(heading?.startLine, 7);
  assert.equal(heading?.endLine, 7);

  const para = blocks.find((b) => b.type === 'paragraph');
  assert.equal(para?.startLine, 9);
});

test('parseSpecBlocks does not misclassify a leading thematicBreak as frontmatter', () => {
  const md = [
    '---',
    '',
    '# Title',
    '',
    '---',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  assert.equal(blocks[0]?.type, 'thematicBreak');
  assert.equal(blocks.some((b) => b.type === 'frontmatter'), false);
});

test('parseSpecBlocks keeps numbered list with 2-space and 3-space bullet children as one list block and preserves line numbers', () => {
  const md = [
    '# Steps',
    '',
    '1. Step one',
    '  - Child bullet A',
    '    - Grandchild bullet',
    '  - Child bullet B',
    '2. Step two',
    '   * Three-space child',
    '',
    'After list.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const lists = blocks.filter((b) => b.type === 'list');
  assert.equal(lists.length, 1);
  assert.equal(lists[0].startLine, 3);
  assert.equal(lists[0].endLine, 8);
  assert.ok(lists[0].raw.includes('  - Child bullet A'));

  const para = blocks.find((b) => b.type === 'paragraph');
  assert.equal(para?.startLine, 10);
});

