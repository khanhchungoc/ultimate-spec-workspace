import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatShortcutHint,
  getActionBarGroups,
  getBlockMenuItems,
  getBlockTypeLabel,
} from '../src/ui/actionBar.ts';
import {
  buildCommentMarkdown,
  buildSyntaxSnippet,
  convertBlockSyntax,
  convertSelectedPartInBlock,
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

function findItem(groups: ReturnType<typeof getActionBarGroups>, id: string) {
  return groups.flatMap((g) => g.items).find((i) => i.id === id);
}

test('getActionBarGroups shares compact Add block dropdown, Comment, and Overflow in insert mode', () => {
  const groups = getActionBarGroups({ mode: 'insert', target: 'empty' });
  assert.deepEqual(
    groups.map((g) => g.id),
    ['block-type', 'review', 'overflow']
  );
  const ids = collectIds(groups);
  assert.ok(ids.includes('submenu:insert-block'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('submenu:overflow'));
  assert.ok(!ids.includes('fmt:bold'));
  assert.ok(!ids.includes('action:quote'));
  assert.ok(!ids.includes('block:delete'));

  const addItem = findItem(groups, 'submenu:insert-block');
  assert.equal(addItem?.label, 'Add block');
  assert.equal(addItem?.isDropdown, true);
  assert.equal(addItem?.icon, 'plus');

  const tableInsertIds = collectIds(getActionBarGroups({ mode: 'insert', target: 'table' }));
  assert.ok(tableInsertIds.includes('submenu:insert-block'));
  assert.ok(!tableInsertIds.includes('table:add-row-below'));
  assert.ok(!tableInsertIds.includes('table:add-col-right'));
});

test('getActionBarGroups hides block dropdown, freeze, and add/remove col/row in table cell selection', () => {
  const groups = getActionBarGroups({
    mode: 'selection',
    target: 'tableCell',
    freezeCols: 1,
    freezeRows: 1,
    maxCols: 3,
    maxRows: 4,
  });
  const ids = collectIds(groups);
  assert.ok(ids.includes('fmt:bold'));
  assert.ok(ids.includes('fmt:italic'));
  assert.ok(ids.includes('fmt:underline'));
  assert.ok(ids.includes('fmt:strikethrough'));
  assert.ok(ids.includes('fmt:code'));
  assert.ok(ids.includes('fmt:link'));
  assert.ok(ids.includes('fmt:ul'));
  assert.ok(ids.includes('fmt:ol'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  assert.ok(ids.includes('submenu:overflow'));

  // Irrelevant or forbidden inside a table cell:
  assert.ok(!ids.includes('submenu:block-type'));
  assert.ok(!ids.includes('table:add-row-below'));
  assert.ok(!ids.includes('table:add-col-right'));
  assert.ok(!ids.includes('submenu:freeze'));
  assert.ok(!ids.includes('submenu:convert-heading'));
  assert.ok(!ids.includes('convert:blockquote'));
  assert.ok(!ids.includes('convert:code'));
  assert.ok(!ids.includes('convert:mermaid'));

  const textGroup = groups.find((g) => g.id === 'text-style');
  assert.ok(textGroup);
  assert.ok(textGroup.items.every((item) => item.iconOnly === true));
});

test('getActionBarGroups consolidates block conversions into one dropdown and renames Quote to Cite', () => {
  const groups = getActionBarGroups({
    mode: 'selection',
    target: 'heading',
    headingDepth: 2,
    activeFormats: { bold: true },
  });
  const ids = collectIds(groups);
  assert.deepEqual(
    groups.map((g) => g.id),
    ['block-type', 'text-style', 'review', 'overflow']
  );

  // Old separate block conversion buttons are consolidated into submenu:block-type
  assert.ok(ids.includes('submenu:block-type'));
  assert.ok(!ids.includes('submenu:convert-heading'));
  assert.ok(!ids.includes('convert:bulletList'));
  assert.ok(!ids.includes('convert:orderedList'));
  assert.ok(!ids.includes('convert:taskList'));
  assert.ok(!ids.includes('convert:blockquote'));
  assert.ok(!ids.includes('submenu:convert-alert'));
  assert.ok(!ids.includes('convert:code'));
  assert.ok(!ids.includes('convert:mermaid'));
  assert.ok(!ids.includes('submenu:freeze'));
  assert.ok(!ids.includes('table:add-row-below'));
  assert.ok(!ids.includes('fmt:ul'));
  assert.ok(!ids.includes('fmt:ol'));

  const textStyleGroup = groups.find((g) => g.id === 'text-style');
  assert.deepEqual(
    textStyleGroup?.items.map((i) => i.id),
    ['fmt:bold', 'fmt:italic', 'fmt:underline', 'fmt:strikethrough', 'fmt:code', 'fmt:link']
  );

  const blockTypeItem = findItem(groups, 'submenu:block-type');
  assert.equal(blockTypeItem?.label, 'H2');
  assert.equal(blockTypeItem?.isDropdown, true);

  const boldItem = findItem(groups, 'fmt:bold');
  assert.equal(boldItem?.iconOnly, true);
  assert.equal(boldItem?.pressed, true);
  assert.equal(boldItem?.shortcut, '⌘B');

  const citeItem = findItem(groups, 'action:quote');
  assert.equal(citeItem?.label, 'Cite');
  assert.equal(citeItem?.icon, 'quote');

  assert.equal(formatShortcutHint('⌘B', true), '⌘B');
  assert.equal(formatShortcutHint('⌘⇧X', false), 'Ctrl+Shift+X');
});

test('getBlockMenuItems omits mermaid, table, and divider when converting and includes them when inserting', () => {
  const convertMenu = getBlockMenuItems(false);
  const convertKinds = [
    ...convertMenu.textAndHeadings,
    ...convertMenu.lists,
    ...convertMenu.blocksBeforeCallout,
    ...convertMenu.blocksAfterCallout,
  ].map((o) => o.kind);
  assert.ok(!convertKinds.includes('mermaid'));
  assert.ok(!convertKinds.includes('table'));
  assert.ok(!convertKinds.includes('divider'));
  assert.ok(convertKinds.includes('code'));

  const insertMenu = getBlockMenuItems(true);
  const insertKinds = [
    ...insertMenu.textAndHeadings,
    ...insertMenu.lists,
    ...insertMenu.blocksBeforeCallout,
    ...insertMenu.blocksAfterCallout,
  ].map((o) => o.kind);
  assert.ok(insertKinds.includes('mermaid'));
  assert.ok(insertKinds.includes('table'));
  assert.ok(insertKinds.includes('divider'));
  assert.ok(insertKinds.includes('code'));
});

test('getBlockTypeLabel reflects current block target and subtype', () => {
  assert.equal(getBlockTypeLabel({ mode: 'selection', target: 'prose' }), 'Text');
  assert.equal(getBlockTypeLabel({ mode: 'selection', target: 'heading', headingDepth: 3 }), 'H3');
  assert.equal(getBlockTypeLabel({ mode: 'selection', target: 'list', listKind: 'ul' }), 'Bullet');
  assert.equal(getBlockTypeLabel({ mode: 'selection', target: 'list', listKind: 'ol' }), 'Numbered');
  assert.equal(getBlockTypeLabel({ mode: 'selection', target: 'list', listKind: 'task' }), 'Task');
  assert.equal(getBlockTypeLabel({ mode: 'selection', target: 'blockquote' }), 'Quote');
  assert.equal(
    getBlockTypeLabel({ mode: 'selection', target: 'blockquote', alertKind: 'NOTE' }),
    'Callout'
  );
});

test('getActionBarGroups shows edit, comment, cite, and overflow for diagram and code blocks', () => {
  const groups = getActionBarGroups({ mode: 'block', target: 'diagram' });
  const ids = collectIds(groups);
  assert.ok(ids.includes('block:edit'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  assert.ok(ids.includes('submenu:overflow'));
  assert.ok(!ids.includes('submenu:block-type'));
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

test('convertSelectedPartInBlock converts only selected list items, lines, or substrings', () => {
  const [listBlock] = parseSpecBlocks('- First item\n- Second item\n- Third item');
  assert.equal(
    convertSelectedPartInBlock(listBlock, 'heading2', {
      selectedText: 'Second item',
      selectedListItemIndices: [1],
    }),
    '- First item\n\n## Second item\n\n- Third item'
  );

  const [paraBlock] = parseSpecBlocks('Line one\nLine two\nLine three');
  assert.equal(
    convertSelectedPartInBlock(paraBlock, 'bulletList', {
      selectedText: 'Line two',
    }),
    'Line one\n\n- Line two\n\nLine three'
  );

  const [inlineBlock] = parseSpecBlocks('Intro sentence. Highlighted part. Trailing sentence.');
  assert.equal(
    convertSelectedPartInBlock(inlineBlock, 'heading3', {
      selectedText: 'Highlighted part.',
    }),
    'Intro sentence.\n\n### Highlighted part.\n\nTrailing sentence.'
  );

  assert.equal(
    convertSelectedPartInBlock(listBlock, 'orderedList', {
      selectedText: 'First item\nSecond item\nThird item',
      selectedListItemIndices: [0, 1, 2],
    }),
    '1. First item\n2. Second item\n3. Third item'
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
  // rows=3 exceeds this 1-row table (header + 1), so it is clamped to 2 at render time.
  assert.ok(tableHtml.includes('data-freeze-rows="2"'));

  const commentHtml = renderBlockHtml(commentBlock);
  assert.ok(commentHtml.includes('Comment: Check &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!commentHtml.includes('<script>'));
});

test('getActionBarGroups supports multiBlock selection with formatting, review, and delete actions', () => {
  const withText = getActionBarGroups({
    mode: 'selection',
    target: 'multiBlock',
    hasTextBlocks: true,
    activeFormats: { bold: true },
  });
  const textIds = collectIds(withText);
  assert.deepEqual(
    withText.map((g) => g.id),
    ['text-style', 'review', 'selection-ops', 'overflow']
  );
  assert.ok(textIds.includes('fmt:bold'));
  assert.ok(textIds.includes('fmt:italic'));
  assert.ok(textIds.includes('fmt:code'));
  assert.ok(!textIds.includes('fmt:link'));
  assert.ok(textIds.includes('submenu:comment'));
  assert.ok(textIds.includes('action:quote'));
  assert.ok(textIds.includes('selection:delete'));
  assert.ok(textIds.includes('submenu:overflow'));
  assert.equal(findItem(withText, 'fmt:bold')?.pressed, true);
  assert.equal(findItem(withText, 'selection:delete')?.danger, true);

  const nonTextOnly = getActionBarGroups({
    mode: 'selection',
    target: 'multiBlock',
    hasTextBlocks: false,
  });
  const nonTextIds = collectIds(nonTextOnly);
  assert.deepEqual(
    nonTextOnly.map((g) => g.id),
    ['review', 'selection-ops']
  );
  assert.ok(!nonTextIds.includes('fmt:bold'));
  assert.ok(!nonTextIds.includes('submenu:overflow'));
  assert.ok(nonTextIds.includes('selection:delete'));
});
