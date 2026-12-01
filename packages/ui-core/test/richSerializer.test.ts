import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTsvClipboard,
  toTsvClipboard,
  moveRow,
  moveColumn,
  createBlankTableMarkdown,
} from '../src/markdown/richSerializer.ts';
import { renderInlineMarkdown, renderBlockHtml } from '../src/markdown/renderer.ts';

test('parseTsvClipboard parses CRLF, LF, and trailing newline', () => {
  assert.deepEqual(parseTsvClipboard('a\tb\r\nc\td\r\n'), [
    ['a', 'b'],
    ['c', 'd'],
  ]);
  assert.deepEqual(parseTsvClipboard('x\ty\nz\tw'), [
    ['x', 'y'],
    ['z', 'w'],
  ]);
  assert.deepEqual(parseTsvClipboard(''), []);
});

test('toTsvClipboard serializes 2D rows to TSV', () => {
  assert.equal(
    toTsvClipboard([
      ['h1', 'h2'],
      ['v1', 'v2'],
    ]),
    'h1\th2\nv1\tv2',
  );
});

test('moveRow reorders rows immutably', () => {
  const rows = [['r0'], ['r1'], ['r2']];
  assert.deepEqual(moveRow(rows, 0, 2), [['r1'], ['r2'], ['r0']]);
  assert.deepEqual(moveRow(rows, 2, 0), [['r2'], ['r0'], ['r1']]);
  assert.deepEqual(moveRow(rows, 1, 1), [['r0'], ['r1'], ['r2']]);
  assert.deepEqual(rows, [['r0'], ['r1'], ['r2']]);
});

test('moveColumn reorders headers, alignments, and rows immutably', () => {
  const headers = ['A', 'B', 'C'];
  const alignments: Array<'left' | 'center' | 'right' | null> = ['left', 'center', 'right'];
  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
  ];

  const moved = moveColumn(headers, alignments, rows, 0, 2);
  assert.deepEqual(moved.headers, ['B', 'C', 'A']);
  assert.deepEqual(moved.alignments, ['center', 'right', 'left']);
  assert.deepEqual(moved.rows, [
    ['2', '3', '1'],
    ['5', '6', '4'],
  ]);
});

test('createBlankTableMarkdown defaults to 3 cols x 2 rows', () => {
  assert.equal(
    createBlankTableMarkdown(),
    ['| Column 1 | Column 2 | Column 3 |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |'].join(
      '\n',
    ),
  );
});

test('renderInlineMarkdown allows <u> while escaping <script> XSS', () => {
  const rendered = renderInlineMarkdown('<u>hello</u> <script>alert(1)</script>');
  assert.equal(
    rendered,
    '<u>hello</u> &lt;script&gt;alert(1)&lt;/script&gt;',
  );
});

test('renderInlineMarkdown protects code spans from formatting and renders inline images before links', () => {
  const rendered = renderInlineMarkdown('Use `*bold*` and ![icon](./a.png) plus [doc](./b.md)');
  assert.equal(
    rendered,
    'Use <code>*bold*</code> and <img src="./a.png" alt="icon" class="spec-inline-img" /> plus <a href="./b.md" data-spec-link="true">doc</a>',
  );
});

test('renderBlockHtml adds spec-h{depth} class and keeps collapse button outside heading text', () => {
  const html = renderBlockHtml({
    id: 'b1',
    type: 'heading',
    depth: 2,
    startLine: 0,
    endLine: 0,
    raw: '## Overview',
  });
  assert.ok(html.includes('<div class="sb-heading-row">'));
  assert.ok(html.includes('<h2 class="spec-h2">Overview</h2>'));
  assert.ok(html.includes('<button class="sb-collapse-btn" type="button" aria-expanded="true" aria-label="Collapse or expand section" title="Collapse/Expand section">'));
});
