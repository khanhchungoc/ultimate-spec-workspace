import test from 'node:test';
import assert from 'node:assert/strict';
import { getActionBarGroups } from '../src/ui/actionBar.ts';
import {
  buildCommentMarkdown,
  buildSyntaxSnippet,
  convertBlockSyntax,
} from '../src/markdown/syntaxTransform.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { renderBlockHtml } from '../src/markdown/renderer.ts';
import {
  parseTableConfigComment,
  serializeTableConfigComment,
} from '../src/markdown/tableCells.ts';

function collectIds(groups: ReturnType<typeof getActionBarGroups>): string[] {
  return groups.flatMap((g) => g.items.map((i) => i.id));
}

test('getActionBarGroups filters insert mode to all insertable syntaxes plus comment', () => {
  const ids = collectIds(getActionBarGroups({ mode: 'insert', target: 'empty' }));
  assert.ok(ids.includes('insert:paragraph'));
  assert.ok(ids.includes('submenu:insert-heading'));
  assert.ok(ids.includes('insert:bulletList'));
  assert.ok(ids.includes('insert:orderedList'));
  assert.ok(ids.includes('insert:taskList'));
  assert.ok(ids.includes('insert:table'));
  assert.ok(ids.includes('insert:code'));
  assert.ok(ids.includes('insert:mermaid'));
  assert.ok(ids.includes('insert:blockquote'));
  assert.ok(ids.includes('submenu:insert-alert'));
  assert.ok(ids.includes('insert:divider'));
  assert.ok(ids.includes('submenu:comment'));
  // No inline formatting or quote/delete when inserting new content
  assert.ok(!ids.includes('fmt:bold'));
  assert.ok(!ids.includes('action:quote'));
  assert.ok(!ids.includes('block:delete'));

  const tableInsertIds = collectIds(getActionBarGroups({ mode: 'insert', target: 'table' }));
  assert.ok(tableInsertIds.includes('table:add-row-below'));
  assert.ok(tableInsertIds.includes('table:add-col-right'));
  assert.ok(tableInsertIds.includes('insert:paragraph'));
});

test('getActionBarGroups hides heading/block conversions when highlighting a table cell', () => {
  const ids = collectIds(
    getActionBarGroups({
      mode: 'selection',
      target: 'tableCell',
      freezeCols: 1,
      freezeRows: 1,
      maxCols: 3,
      maxRows: 4,
    })
  );
  assert.ok(ids.includes('fmt:bold'));
  assert.ok(ids.includes('fmt:strikethrough'));
  assert.ok(ids.includes('fmt:ul'));
  assert.ok(ids.includes('fmt:ol'));
  assert.ok(ids.includes('table:add-row-below'));
  assert.ok(ids.includes('table:add-col-right'));
  assert.ok(ids.includes('submenu:freeze'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  // Irrelevant in a table cell:
  assert.ok(!ids.includes('submenu:convert-heading'));
  assert.ok(!ids.includes('convert:blockquote'));
  assert.ok(!ids.includes('convert:code'));
  assert.ok(!ids.includes('convert:mermaid'));
});

test('getActionBarGroups shows heading levels and block conversions for prose/heading selection', () => {
  const groups = getActionBarGroups({
    mode: 'selection',
    target: 'heading',
    headingDepth: 2,
  });
  const ids = collectIds(groups);
  assert.ok(ids.includes('fmt:bold'));
  assert.ok(ids.includes('submenu:convert-heading'));
  assert.ok(ids.includes('convert:bulletList'));
  assert.ok(ids.includes('convert:mermaid'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  assert.ok(!ids.includes('submenu:freeze'));
  assert.ok(!ids.includes('table:add-row-below'));

  const headingItem = groups
    .flatMap((g) => g.items)
    .find((i) => i.id === 'submenu:convert-heading');
  assert.equal(headingItem?.label, 'H2▾');
  assert.equal(headingItem?.pressed, true);
});

test('getActionBarGroups shows edit/delete/comment/quote for diagram and code blocks', () => {
  const ids = collectIds(getActionBarGroups({ mode: 'block', target: 'diagram' }));
  assert.ok(ids.includes('block:edit'));
  assert.ok(ids.includes('block:add-below'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  assert.ok(ids.includes('block:delete'));
  assert.ok(!ids.includes('submenu:convert-heading'));
  assert.ok(!ids.includes('fmt:bold'));
});

test('syntaxTransform builds snippets and converts blocks across syntaxes', () => {
  assert.equal(buildSyntaxSnippet('mermaid'), '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```');
  assert.equal(buildSyntaxSnippet('taskList'), '- [ ] Task item');
  assert.equal(buildSyntaxSnippet('divider'), '---');

  const [headingBlock] = parseSpecBlocks('## Acceptance Criteria');
  assert.equal(convertBlockSyntax(headingBlock, 'bulletList'), '- Acceptance Criteria');
  assert.equal(convertBlockSyntax(headingBlock, 'heading3'), '### Acceptance Criteria');
  assert.equal(convertBlockSyntax(headingBlock, 'mermaid'), '```mermaid\nAcceptance Criteria\n```');

  const [listBlock] = parseSpecBlocks('- Item one\n- Item two');
  assert.equal(convertBlockSyntax(listBlock, 'orderedList'), '1. Item one\n2. Item two');
  assert.equal(convertBlockSyntax(listBlock, 'taskList'), '- [ ] Item one\n- [ ] Item two');

  assert.equal(
    buildCommentMarkdown('Check edge --> case'),
    '<!-- @comment[open]: Check edge --&gt; case -->'
  );
});

test('tableCells and renderer support freezeRows and @comment pills safely', () => {
  assert.deepEqual(
    parseTableConfigComment('<!-- table-config: freeze=2 rows=3 widths=120,240 -->'),
    { freezeCols: 2, freezeRows: 3, colWidths: [120, 240] }
  );
  assert.equal(
    serializeTableConfigComment({ freezeCols: 2, freezeRows: 3 }),
    '<!-- table-config: freeze=2 rows=3 -->'
  );
  assert.equal(serializeTableConfigComment({ freezeCols: 1, freezeRows: 1 }), '');

  const blocks = parseSpecBlocks(
    '<!-- table-config: freeze=2 rows=3 -->\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<!-- @comment[open]: Check <script>alert(1)</script> -->'
  );
  const tableBlock = blocks.find((b) => b.type === 'table');
  const commentBlock = blocks.find((b) => b.type === 'htmlComment' && b.raw.includes('@comment'));
  assert.ok(tableBlock);
  assert.ok(commentBlock);
  const tableHtml = renderBlockHtml(tableBlock);
  assert.ok(tableHtml.includes('data-freeze-cols="2"'));
  assert.ok(tableHtml.includes('data-freeze-rows="3"'));

  const commentHtml = renderBlockHtml(commentBlock);
  assert.ok(commentHtml.includes('Comment: Check &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!commentHtml.includes('<script>'));
});
