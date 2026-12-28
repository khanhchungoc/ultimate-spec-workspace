import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createActionBar,
  formatShortcutHint,
  getActionBarGroups,
  getBlockMenuItems,
  getVisibleBlockMenuSections,
  getCalloutKindInfo,
  getBlockTypeLabel,
  renderItemHtml,
  reorderMenuForUpwardOpen,
} from '../src/ui/actionBar.ts';
import {
  buildCommentMarkdown,
  buildMultiBlockConversionEdits,
  buildSyntaxSnippet,
  changeCalloutKind,
  convertBlockSyntax,
  convertSelectedPartInBlock,
  isBlockMarkerPrefix,
  toggleTaskAtLine,
  type MultiBlockConvertItem,
} from '../src/markdown/syntaxTransform.ts';
import { spliceMultipleBlocks } from '../src/markdown/crossBlockEdit.ts';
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

test('getActionBarGroups shares compact Add block dropdown and Comment without empty overflow in insert mode', () => {
  const groups = getActionBarGroups({ mode: 'insert', target: 'empty' });
  assert.deepEqual(
    groups.map((g) => g.id),
    ['block-type', 'review']
  );
  const ids = collectIds(groups);
  assert.ok(ids.includes('submenu:insert-block'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(!ids.includes('submenu:overflow'));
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
  assert.ok(ids.includes('fmt:clear'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  assert.ok(!ids.includes('submenu:overflow'));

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
  assert.ok(!ids.includes('table:copy-markdown'));
});

test('getActionBarGroups includes Copy table as Markdown on whole-table block toolbar', () => {
  const groups = getActionBarGroups({ mode: 'block', target: 'table' });
  const ids = collectIds(groups);
  assert.ok(ids.includes('table:copy-markdown'));
  assert.ok(ids.includes('table:add-row-below'));
  assert.ok(ids.includes('table:add-col-right'));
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
    // Text selected: formatting first, block type next, review last.
    ['text-style', 'block-type', 'review']
  );

  // Old separate block conversion buttons are consolidated into submenu:block-type
  assert.ok(ids.includes('submenu:block-type'));
  assert.ok(!ids.includes('submenu:overflow'));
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
    ['fmt:bold', 'fmt:italic', 'fmt:underline', 'fmt:strikethrough', 'fmt:code', 'fmt:link', 'fmt:clear']
  );

  const clearItem = findItem(groups, 'fmt:clear');
  assert.equal(clearItem?.icon, 'clear-format');
  assert.equal(clearItem?.iconOnly, true);
  assert.equal(clearItem?.pressed, undefined);

  const blockTypeItem = findItem(groups, 'submenu:block-type');
  assert.equal(blockTypeItem?.ariaLabel, 'Text style: H2');
  assert.equal(blockTypeItem?.icon, 'heading-2');
  assert.equal(blockTypeItem?.isDropdown, true);
  assert.equal(blockTypeItem?.compactDropdown, true);
  const blockTypeHtml = renderItemHtml(blockTypeItem!);
  assert.ok(blockTypeHtml.includes('sb-actionbar-compact-dropdown'));
  assert.ok(!blockTypeHtml.includes('sb-actionbar-label'));

  const boldItem = findItem(groups, 'fmt:bold');
  assert.equal(boldItem?.iconOnly, true);
  assert.equal(boldItem?.pressed, true);
  assert.equal(boldItem?.shortcut, '⌘B');

  const citeItem = findItem(groups, 'action:quote');
  assert.equal(citeItem?.label, 'Cite to AI');
  assert.equal(citeItem?.icon, 'cite');
  assert.equal(citeItem?.iconOnly, true);

  assert.equal(formatShortcutHint('⌘B', true), '⌘B');
  assert.equal(formatShortcutHint('⌘⇧X', false), 'Ctrl+Shift+X');
});

test('getBlockMenuItems omits mermaid, table, and divider when converting and includes them when inserting', () => {
  const convertMenu = getBlockMenuItems(false);
  const convertKinds = [
    ...convertMenu.textAndHeadings,
    ...convertMenu.lists,
    ...convertMenu.blocks,
  ].map((o) => o.kind);
  assert.ok(!convertKinds.includes('mermaid'));
  assert.ok(!convertKinds.includes('table'));
  assert.ok(!convertKinds.includes('divider'));
  assert.ok(convertKinds.includes('code'));

  const insertMenu = getBlockMenuItems(true);
  const insertKinds = [
    ...insertMenu.textAndHeadings,
    ...insertMenu.lists,
    ...insertMenu.blocks,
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

test('getActionBarGroups shows edit, add-below, delete, comment and cite for diagram and code blocks', () => {
  const groups = getActionBarGroups({ mode: 'block', target: 'diagram' });
  const ids = collectIds(groups);
  assert.ok(ids.includes('block:edit'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
  assert.ok(ids.includes('block:add-below'));
  assert.ok(ids.includes('block:delete'));
  assert.ok(!ids.includes('submenu:overflow'));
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

test('getActionBarGroups supports multiBlock selection with formatting, block conversion, review, and delete actions', () => {
  const withText = getActionBarGroups({
    mode: 'selection',
    target: 'multiBlock',
    hasTextBlocks: true,
    activeFormats: { bold: true },
  });
  const textIds = collectIds(withText);
  assert.deepEqual(
    withText.map((g) => g.id),
    ['text-style', 'block-type', 'review', 'selection-ops']
  );
  assert.ok(textIds.includes('fmt:bold'));
  assert.ok(textIds.includes('fmt:italic'));
  assert.ok(textIds.includes('fmt:code'));
  assert.ok(textIds.includes('fmt:clear'));
  assert.ok(!textIds.includes('fmt:link'));
  assert.ok(textIds.includes('submenu:block-type'));
  assert.ok(textIds.includes('submenu:list-type'));
  assert.ok(textIds.includes('submenu:block-kind'));
  assert.ok(textIds.includes('submenu:comment'));
  assert.ok(textIds.includes('action:quote'));
  assert.ok(textIds.includes('selection:delete'));
  assert.ok(!textIds.includes('submenu:overflow'));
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
  assert.ok(!nonTextIds.includes('submenu:block-type'));
  assert.ok(!nonTextIds.includes('submenu:list-type'));
  assert.ok(!nonTextIds.includes('submenu:block-kind'));
  assert.ok(!nonTextIds.includes('submenu:overflow'));
  assert.ok(nonTextIds.includes('selection:delete'));
});

test('getActionBarGroups splits turn-into into Text, List and Block dropdowns, plus callout type on callouts', () => {
  const para = getActionBarGroups({ mode: 'selection', target: 'prose' });
  assert.deepEqual(
    para.find((g) => g.id === 'block-type')?.items.map((i) => i.id),
    ['submenu:block-type', 'submenu:list-type', 'submenu:block-kind']
  );
  const list = getActionBarGroups({ mode: 'block', target: 'list', listKind: 'task' });
  const listBtn = findItem(list, 'submenu:list-type');
  assert.equal(listBtn?.pressed, true);
  assert.equal(listBtn?.icon, 'list-todo');
  assert.equal(listBtn?.compactDropdown, true);

  const callout = getActionBarGroups({ mode: 'selection', target: 'blockquote', alertKind: 'WARNING' });
  const typeBtn = findItem(callout, 'submenu:callout-type');
  assert.equal(typeBtn?.label, 'Warning');
  assert.equal(typeBtn?.icon, 'alert-warning');
  assert.ok(!collectIds(para).includes('submenu:callout-type'));
});

test('getBlockMenuItems lists H1-H6 with secondary on H4-H6 and a single Callout entry that inserts a Note', () => {
  const menu = getBlockMenuItems(true);
  assert.deepEqual(
    menu.textAndHeadings.map((o) => o.kind),
    ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6']
  );
  assert.deepEqual(
    menu.textAndHeadings.filter((o) => o.secondary).map((o) => o.kind),
    ['heading4', 'heading5', 'heading6']
  );
  const callouts = menu.blocks.filter((o) => String(o.kind).startsWith('alert'));
  assert.deepEqual(callouts.map((o) => [o.kind, o.label]), [['alertNote', 'Callout']]);
  assert.ok([...menu.textAndHeadings, ...menu.lists, ...menu.blocks].every((o) => o.icon));
});

test('getVisibleBlockMenuSections collapses H4-H6 behind More headings unless expanded, active H4-H6, or filtered', () => {
  const paraDefault = getVisibleBlockMenuSections('submenu:block-type', { mode: 'selection', target: 'prose' });
  assert.deepEqual(
    paraDefault.textAndHeadings.map((o) => o.kind),
    ['paragraph', 'heading1', 'heading2', 'heading3']
  );
  assert.equal(paraDefault.showMoreHeadings, true);

  const paraExpanded = getVisibleBlockMenuSections('submenu:block-type', { mode: 'selection', target: 'prose' }, '', true);
  assert.deepEqual(
    paraExpanded.textAndHeadings.map((o) => o.kind),
    ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6']
  );
  assert.equal(paraExpanded.showMoreHeadings, false);

  const h5Active = getVisibleBlockMenuSections('submenu:block-type', {
    mode: 'selection',
    target: 'heading',
    headingDepth: 5,
  });
  assert.deepEqual(
    h5Active.textAndHeadings.map((o) => o.kind),
    ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6']
  );
  assert.equal(h5Active.showMoreHeadings, false);

  const filtered = getVisibleBlockMenuSections('submenu:block-type', { mode: 'selection', target: 'prose' }, 'h5');
  assert.deepEqual(
    filtered.textAndHeadings.map((o) => o.kind),
    ['heading5']
  );
  assert.equal(filtered.showMoreHeadings, false);

  const insertUnfiltered = getVisibleBlockMenuSections('submenu:insert-block', { mode: 'insert', target: 'empty' });
  assert.deepEqual(
    insertUnfiltered.textAndHeadings.map((o) => o.kind),
    ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6']
  );
  assert.equal(insertUnfiltered.showMoreHeadings, false);

  const insertFiltered = getVisibleBlockMenuSections('submenu:insert-block', { mode: 'insert', target: 'empty' }, 'heading 6');
  assert.deepEqual(
    insertFiltered.textAndHeadings.map((o) => o.kind),
    ['heading6']
  );
  assert.equal(insertFiltered.showMoreHeadings, false);
});

test('getCalloutKindInfo maps callout keywords to labels and icons', () => {
  assert.equal(getCalloutKindInfo('TIP').label, 'Tip');
  assert.equal(getCalloutKindInfo('caution').icon, 'alert-caution');
  assert.equal(getCalloutKindInfo(undefined).kind, 'alertNote');
});

test('changeCalloutKind swaps only the type keyword and keeps the body byte-for-byte', () => {
  assert.equal(changeCalloutKind('> [!NOTE]\n> Body **x**\n> more', 'alertWarning'), '> [!WARNING]\n> Body **x**\n> more');
  assert.equal(changeCalloutKind('> TIP<br>Inline body', 'alertCaution'), '> CAUTION<br>Inline body');
  assert.equal(changeCalloutKind('> plain quote', 'alertTip'), null);
  assert.equal(changeCalloutKind('> [!NOTE]\n> x', 'paragraph'), null);
});

test('toggleTaskAtLine flips only that task marker', () => {
  const text = 'Intro\n- [ ] one\n  - [x] two\n1. [ ] three\n- plain';
  assert.equal(toggleTaskAtLine(text, 2), 'Intro\n- [x] one\n  - [x] two\n1. [ ] three\n- plain');
  assert.equal(toggleTaskAtLine(text, 3), 'Intro\n- [ ] one\n  - [ ] two\n1. [ ] three\n- plain');
  assert.equal(toggleTaskAtLine(text, 4), 'Intro\n- [ ] one\n  - [x] two\n1. [x] three\n- plain');
  assert.equal(toggleTaskAtLine(text, 5), text);
  assert.equal(toggleTaskAtLine(text, 99), text);
});

test('convertSelectedPartInBlock converts only the selected child list item and preserves indent for list targets', () => {
  const [nested] = parseSpecBlocks('- Parent\n  - Child A\n  - Child B');
  assert.equal(
    convertSelectedPartInBlock(nested, 'orderedList', {
      selectedText: 'Child A',
      selectedListItemIndices: [1],
    }),
    '- Parent\n  1. Child A\n  - Child B'
  );
  assert.equal(
    convertSelectedPartInBlock(nested, 'paragraph', {
      selectedText: 'Child',
      selectedListItemIndices: [1],
    }),
    '- Parent\n\nChild A\n\n  - Child B'
  );
});

test('reorderMenuForUpwardOpen reverses items and sections while keeping group labels above their group', () => {
  const mkEl = (tag: string, label = '', cls = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      label,
      className: cls,
      classList: { contains: (c: string) => cls.split(/\s+/).includes(c) },
    };
    return el;
  };
  const children: ReturnType<typeof mkEl>[] = [
    mkEl('div', 'Text', 'sb-actionbar-menu-group-label'),
    mkEl('button', 'Paragraph'),
    mkEl('button', 'H1'),
    mkEl('hr'),
    mkEl('div', 'Lists', 'sb-actionbar-menu-group-label'),
    mkEl('button', 'Bullet'),
    mkEl('button', 'Numbered'),
  ];
  const menuEl = {
    children,
    ownerDocument: {
      createElement: (tag: string) => mkEl(tag),
    },
    replaceChildren(...next: ReturnType<typeof mkEl>[]) {
      this.children = next;
    },
  };
  reorderMenuForUpwardOpen(menuEl as unknown as HTMLElement);
  assert.deepEqual(
    menuEl.children.map((c) => `${c.tagName}:${c.label}`),
    [
      'DIV:Lists',
      'BUTTON:Numbered',
      'BUTTON:Bullet',
      'HR:',
      'DIV:Text',
      'BUTTON:H1',
      'BUTTON:Paragraph',
    ]
  );
});

test('isBlockMarkerPrefix holds a new line while it could still become a block marker', () => {
  for (const text of ['#', '###', '-', '*', '+', '>', '1', '12', '1.', '3)', '10 ']) {
    assert.equal(isBlockMarkerPrefix(text), true, text);
  }
  for (const text of ['', 'H', '- ', '# ', '-x', '#hi', '1. ', '10 apples', '#######', '/']) {
    assert.equal(isBlockMarkerPrefix(text), false, text);
  }
});

test('getActionBarGroups includes show-history when canShowHistory is true on eligible targets', () => {
  const proseSel = getActionBarGroups({ mode: 'selection', target: 'prose', canShowHistory: true });
  const proseReview = proseSel.find((g) => g.id === 'review');
  assert.ok(proseReview?.items.some((i) => i.id === 'show-history' && i.label === 'See history' && i.icon === 'history'));

  const multiSel = getActionBarGroups({ mode: 'selection', target: 'multiBlock', canShowHistory: true });
  const multiReview = multiSel.find((g) => g.id === 'review');
  assert.ok(multiReview?.items.some((i) => i.id === 'show-history'));

  const tableBlock = getActionBarGroups({ mode: 'block', target: 'table', canShowHistory: true });
  const tableReview = tableBlock.find((g) => g.id === 'review');
  assert.ok(tableReview?.items.some((i) => i.id === 'show-history'));

  const diagramBlock = getActionBarGroups({ mode: 'block', target: 'diagram', canShowHistory: true });
  assert.ok(!diagramBlock.flatMap((g) => g.items).some((i) => i.id === 'show-history'));

  const insertMode = getActionBarGroups({ mode: 'insert', target: 'prose', canShowHistory: true });
  assert.ok(!insertMode.flatMap((g) => g.items).some((i) => i.id === 'show-history'));

  const withoutFlag = getActionBarGroups({ mode: 'block', target: 'prose' });
  assert.ok(!withoutFlag.flatMap((g) => g.items).some((i) => i.id === 'show-history'));
});

function applyMultiConvert(
  doc: string,
  indices: number[],
  target: Parameters<typeof buildMultiBlockConversionEdits>[1],
  listSelections?: Record<number, number[]>
): string {
  const blocks = parseSpecBlocks(doc);
  const eol = doc.includes('\r\n') ? '\r\n' : '\n';
  const items: MultiBlockConvertItem[] = indices.map((blockIdx) => ({
    block: blocks[blockIdx],
    blockIdx,
    ...(listSelections?.[blockIdx] ? { selectedListItemIndices: listSelections[blockIdx] } : {}),
  }));
  const edits = buildMultiBlockConversionEdits(items, target, eol);
  return edits.length > 0 ? spliceMultipleBlocks(doc, edits) : doc;
}

test('buildMultiBlockConversionEdits converts multiple paragraphs into bullet, numbered, task, code, quote, and callout blocks', () => {
  const doc = [
    '### UR-ENQ-001 View Enquiry List',
    '',
    'As an Authorized User',
    '',
    'I want to view a list of enquiries',
    '',
    'So that I can quickly locate relevant enquiries',
  ].join('\n');

  assert.equal(
    applyMultiConvert(doc, [1, 2, 3], 'bulletList'),
    [
      '### UR-ENQ-001 View Enquiry List',
      '',
      '- As an Authorized User',
      '- I want to view a list of enquiries',
      '- So that I can quickly locate relevant enquiries',
    ].join('\n')
  );

  assert.equal(
    applyMultiConvert(doc, [1, 2, 3], 'orderedList'),
    [
      '### UR-ENQ-001 View Enquiry List',
      '',
      '1. As an Authorized User',
      '2. I want to view a list of enquiries',
      '3. So that I can quickly locate relevant enquiries',
    ].join('\n')
  );

  assert.equal(
    applyMultiConvert(doc, [1, 2, 3], 'taskList'),
    [
      '### UR-ENQ-001 View Enquiry List',
      '',
      '- [ ] As an Authorized User',
      '- [ ] I want to view a list of enquiries',
      '- [ ] So that I can quickly locate relevant enquiries',
    ].join('\n')
  );

  assert.equal(
    applyMultiConvert(doc, [1, 2, 3], 'code'),
    [
      '### UR-ENQ-001 View Enquiry List',
      '',
      '```',
      'As an Authorized User',
      '',
      'I want to view a list of enquiries',
      '',
      'So that I can quickly locate relevant enquiries',
      '```',
    ].join('\n')
  );

  assert.equal(
    applyMultiConvert(doc, [1, 2, 3], 'blockquote'),
    [
      '### UR-ENQ-001 View Enquiry List',
      '',
      '> As an Authorized User',
      '>',
      '> I want to view a list of enquiries',
      '>',
      '> So that I can quickly locate relevant enquiries',
    ].join('\n')
  );

  assert.equal(
    applyMultiConvert(doc, [1, 2, 3], 'alertNote'),
    [
      '### UR-ENQ-001 View Enquiry List',
      '',
      '> [!NOTE]',
      '> As an Authorized User',
      '>',
      '> I want to view a list of enquiries',
      '>',
      '> So that I can quickly locate relevant enquiries',
    ].join('\n')
  );
});

test('buildMultiBlockConversionEdits handles cross-section headings per target type', () => {
  const doc = [
    '## Section A',
    '',
    'Alpha one',
    '',
    'Alpha two',
    '',
    '## Section B',
    '',
    'Beta one',
    '',
    'Beta two',
  ].join('\n');

  // Lists keep headings untouched as section dividers and restart numbering per section.
  assert.equal(
    applyMultiConvert(doc, [0, 1, 2, 3, 4, 5], 'orderedList'),
    [
      '## Section A',
      '',
      '1. Alpha one',
      '2. Alpha two',
      '',
      '## Section B',
      '',
      '1. Beta one',
      '2. Beta two',
    ].join('\n')
  );

  // Code block includes headings inside one unified fenced block.
  assert.equal(
    applyMultiConvert(doc, [0, 1, 2, 3, 4], 'code'),
    [
      '```',
      '## Section A',
      '',
      'Alpha one',
      '',
      'Alpha two',
      '',
      '## Section B',
      '',
      'Beta one',
      '```',
      '',
      'Beta two',
    ].join('\n')
  );

  // Callout includes headings inside one unified callout.
  assert.equal(
    applyMultiConvert(doc, [0, 1, 3, 4], 'alertTip'),
    // Non-contiguous [0, 1] and [3, 4] because block 2 is skipped -> two separate callouts (protects hidden gap).
    [
      '> [!TIP]',
      '> ## Section A',
      '>',
      '> Alpha one',
      '',
      'Alpha two',
      '',
      '> [!TIP]',
      '> ## Section B',
      '>',
      '> Beta one',
      '',
      'Beta two',
    ].join('\n')
  );
});

test('buildMultiBlockConversionEdits preserves untouched list items at partial list boundaries and nested indentation', () => {
  const doc = [
    '- Keep me',
    '- Convert A',
    '  - Nested child',
    '- Convert B',
    '',
    'Trailing paragraph',
  ].join('\n');

  assert.equal(
    applyMultiConvert(doc, [0, 1], 'orderedList', { 0: [1, 2, 3] }),
    [
      '- Keep me',
      '1. Convert A',
      '  1. Nested child',
      '2. Convert B',
      '3. Trailing paragraph',
    ].join('\n')
  );

  const doc2 = [
    'Intro paragraph',
    '',
    '- First item',
    '- Second item',
    '- Keep last item',
  ].join('\n');

  assert.equal(
    applyMultiConvert(doc2, [0, 1], 'code', { 1: [0, 1] }),
    [
      '```',
      'Intro paragraph',
      '',
      '- First item',
      '- Second item',
      '```',
      '',
      '- Keep last item',
    ].join('\n')
  );

  assert.equal(
    applyMultiConvert(doc2, [0, 1], 'paragraph', { 1: [0, 1] }),
    [
      'Intro paragraph',
      '',
      'First item',
      '',
      'Second item',
      '',
      '- Keep last item',
    ].join('\n')
  );
});

test('buildMultiBlockConversionEdits keeps tables, dividers, and comments untouched while converting surrounding text', () => {
  const doc = [
    'Before para',
    '',
    '| Col A | Col B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    'After para one',
    '',
    'After para two',
  ].join('\n');

  assert.equal(
    applyMultiConvert(doc, [0, 1, 2, 3], 'bulletList'),
    [
      '- Before para',
      '',
      '| Col A | Col B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '- After para one',
      '- After para two',
    ].join('\n')
  );

  const withCode = [
    'Before',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
    'After',
  ].join('\n');

  // Merging into a code block unwraps inner fences instead of nesting backticks.
  assert.equal(
    applyMultiConvert(withCode, [0, 1, 2], 'code'),
    [
      '```',
      'Before',
      '',
      'const x = 1;',
      '',
      'After',
      '```',
    ].join('\n')
  );

  // Converting to a bullet list leaves existing code blocks untouched.
  assert.equal(
    applyMultiConvert(withCode, [0, 1, 2], 'bulletList'),
    [
      '- Before',
      '',
      '```js',
      'const x = 1;',
      '```',
      '',
      '- After',
    ].join('\n')
  );
});

test('buildMultiBlockConversionEdits preserves CRLF, avoids nested backticks, and skips no-op edits', () => {
  const crlfDoc = 'First\r\n\r\nSecond\r\n\r\nThird';
  assert.equal(
    applyMultiConvert(crlfDoc, [0, 1, 2], 'bulletList'),
    '- First\r\n- Second\r\n- Third'
  );

  const headingsOnly = '## One\n\n## Two';
  assert.equal(applyMultiConvert(headingsOnly, [0, 1], 'bulletList'), headingsOnly);

  const backtickDoc = 'Use ``` inline\n\nSecond paragraph';
  assert.equal(
    applyMultiConvert(backtickDoc, [0, 1], 'code'),
    ['````', 'Use ``` inline', '', 'Second paragraph', '````'].join('\n')
  );
});

test('getActionBarGroups exposes Copy table and Delete table when a whole table is selected', () => {
  const groups = getActionBarGroups({ mode: 'selection', target: 'table' });
  const ids = collectIds(groups);
  assert.ok(ids.includes('table:copy-markdown'));
  assert.ok(ids.includes('block:delete'));
  assert.ok(ids.includes('submenu:comment'));
  assert.ok(ids.includes('action:quote'));
});

function withActionBarMockDom(run: (doc: any) => void): void {
  type Listener = (ev: any) => void;
  class MiniEl {
    tagName: string;
    ownerDocument: MiniDoc;
    parentNode: MiniEl | null = null;
    parentElement: MiniEl | null = null;
    children: MiniEl[] = [];
    attrs: Record<string, string> = {};
    dataset: Record<string, string> = {};
    style: Record<string, string> = {};
    hidden = false;
    tabIndex = 0;
    offsetWidth = 220;
    offsetHeight = 160;
    listeners = new Map<string, Listener[]>();
    private classes = new Set<string>();
    classList = {
      add: (...names: string[]) => names.forEach((n) => this.classes.add(n)),
      remove: (...names: string[]) => names.forEach((n) => this.classes.delete(n)),
      toggle: (name: string, force?: boolean) => {
        if (force === undefined) {
          if (this.classes.has(name)) this.classes.delete(name);
          else this.classes.add(name);
        } else if (force) this.classes.add(name);
        else this.classes.delete(name);
      },
      contains: (name: string) => this.classes.has(name),
    };

    constructor(tagName: string, doc: MiniDoc) {
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = doc;
    }

    get className() {
      return Array.from(this.classes).join(' ');
    }
    set className(val: string) {
      this.classes = new Set(val.split(/\s+/).filter(Boolean));
    }
    get isConnected() {
      let cur: MiniEl | null = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    appendChild(child: MiniEl) {
      child.remove();
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...nodes: MiniEl[]) {
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
      this.parentNode = null;
    }
    contains(other: MiniEl | null) {
      let cur: MiniEl | null = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    setAttribute(name: string, value: string) {
      this.attrs[name] = value;
      if (name === 'class') this.className = value;
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = value;
      }
    }
    getAttribute(name: string): string | null {
      if (name === 'class') return this.className || null;
      return this.attrs[name] ?? null;
    }
    removeAttribute(name: string) {
      delete this.attrs[name];
    }
    matches(selector: string): boolean {
      return selector
        .split(',')
        .map((s) => s.trim())
        .some((part) => {
          if (!part) return false;
          let rem = part;
          const tagMatch = rem.match(/^[a-zA-Z0-9_-]+/);
          if (tagMatch) {
            if (this.tagName !== tagMatch[0].toUpperCase()) return false;
            rem = rem.slice(tagMatch[0].length);
          }
          while (rem.length > 0) {
            if (rem.startsWith('.')) {
              const cls = rem.match(/^\.([a-zA-Z0-9_-]+)/);
              if (!cls || !this.classes.has(cls[1])) return false;
              rem = rem.slice(cls[0].length);
            } else if (rem.startsWith('[')) {
              const attr = rem.match(/^\[([^=\]]+)(?:="([^"]*)")?\]/);
              if (!attr) return false;
              const val = this.getAttribute(attr[1]);
              if (attr[2] !== undefined ? val !== attr[2] : val === null) return false;
              rem = rem.slice(attr[0].length);
            } else if (rem.startsWith(':not(')) {
              const closeIdx = rem.indexOf(')');
              if (closeIdx < 0) return false;
              const inner = rem.slice(5, closeIdx);
              if (inner === ':disabled' && this.getAttribute('disabled') !== null) return false;
              rem = rem.slice(closeIdx + 1);
            } else {
              return false;
            }
          }
          return true;
        });
    }
    closest(selector: string): MiniEl | null {
      let cur: MiniEl | null = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector: string): MiniEl[] {
      const out: MiniEl[] = [];
      const visit = (node: MiniEl) => {
        for (const child of node.children) {
          if (child.matches(selector)) out.push(child);
          visit(child);
        }
      };
      visit(this);
      return out;
    }
    querySelector(selector: string): MiniEl | null {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    addEventListener(type: string, fn: Listener) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, fn: Listener) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((f) => f !== fn));
    }
    click() {
      const ev: any = {
        type: 'click',
        bubbles: true,
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
      };
      let cur: MiniEl | null = this as MiniEl;
      while (cur) {
        ev.currentTarget = cur;
        for (const fn of [...(cur.listeners.get('click') ?? [])]) fn(ev);
        cur = cur.parentElement;
      }
    }
    focus() {}
    scrollIntoView() {}
    getBoundingClientRect() {
      return { top: 100, bottom: 120, left: 50, right: 250, width: 200, height: 20 };
    }
    set innerHTML(html: string) {
      this.children = [];
      if (!html) return;
      let target: MiniEl = this;
      if (html.includes('sb-actionbar-menu')) {
        const menu = this.ownerDocument.createElement('div');
        menu.className = 'sb-actionbar-menu';
        this.appendChild(menu);
        target = menu;
      }
      const buttonRe = /<button([^>]*)>([\s\S]*?)<\/button>/gi;
      let match: RegExpExecArray | null;
      while ((match = buttonRe.exec(html))) {
        const btn = this.ownerDocument.createElement('button');
        const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
        let am: RegExpExecArray | null;
        while ((am = attrRe.exec(match[1]))) btn.setAttribute(am[1], am[2]);
        target.appendChild(btn);
      }
    }
    get innerHTML() {
      return '';
    }
  }

  class MiniDoc {
    documentElement: MiniEl;
    body: MiniEl;
    activeElement: MiniEl | null = null;
    listeners = new Map<string, Listener[]>();
    constructor() {
      this.documentElement = new MiniEl('html', this);
      this.body = new MiniEl('body', this);
      this.documentElement.appendChild(this.body);
    }
    createElement(tag: string) {
      return new MiniEl(tag, this);
    }
    querySelectorAll(sel: string) {
      return this.body.querySelectorAll(sel);
    }
    querySelector(sel: string) {
      return this.body.querySelector(sel);
    }
    addEventListener(type: string, fn: Listener) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type: string, fn: Listener) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((f) => f !== fn));
    }
  }

  const prevDoc = (globalThis as any).document;
  const prevWin = (globalThis as any).window;
  const prevNode = (globalThis as any).Node;
  const prevElement = (globalThis as any).Element;
  const prevRaf = (globalThis as any).requestAnimationFrame;
  const prevCaf = (globalThis as any).cancelAnimationFrame;

  const doc = new MiniDoc();
  (globalThis as any).document = doc;
  (globalThis as any).window = {
    innerWidth: 1280,
    innerHeight: 800,
    getSelection: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as any).Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  (globalThis as any).Element = MiniEl;
  (globalThis as any).requestAnimationFrame = () => 1;
  (globalThis as any).cancelAnimationFrame = () => {};

  try {
    run(doc);
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).Node = prevNode;
    (globalThis as any).Element = prevElement;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCaf;
  }
}

test('insert menu expands inline Diagram choices, collapses cleanly, and direct slash filters match gantt/flowchart', () => {
  withActionBarMockDom((doc) => {
    const host = doc.createElement('div');
    const anchor = doc.createElement('div');
    doc.body.append(host, anchor);
    const insertedDiagrams: string[] = [];
    const bar = createActionBar(host as any, {
      onInlineFormat: () => {},
      onInsertSyntax: () => {},
      onInsertDiagram: (choice) => insertedDiagrams.push(choice),
      onConvertSyntax: () => {},
      onTableAction: () => {},
      onFreezeTable: () => {},
      onAddComment: () => {},
      onQuoteToChat: () => {},
      onEditBlock: () => {},
      onDeleteBlock: () => {},
      onOpenInsertBelow: () => {},
    });

    bar.openInsertMenu(anchor as any);
    const subPop = host.querySelector('.sb-actionbar-popover');
    assert.ok(subPop);

    const toggle = subPop.querySelector('[data-menu-toggle="diagrams"]');
    assert.ok(toggle, 'Unfiltered insert menu should render Diagram toggle');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(subPop.querySelectorAll('[data-diagram-choice]').length, 0);

    // Expanding shows all 8 choices inline without closing the menu.
    toggle.click();
    const expandedChoices = subPop.querySelectorAll('[data-diagram-choice]').map((el: any) => el.dataset.diagramChoice);
    assert.deepEqual(expandedChoices, [
      'flowchart',
      'sequence',
      'erd',
      'c4',
      'state',
      'usecase',
      'gantt',
      'other-mermaid',
    ]);
    assert.equal(subPop.querySelector('[data-menu-toggle="diagrams"]')?.getAttribute('aria-expanded'), 'true');

    // Second click collapses inline choices; close() also resets expanded state.
    subPop.querySelector('[data-menu-toggle="diagrams"]').click();
    assert.equal(subPop.querySelectorAll('[data-diagram-choice]').length, 0);
    subPop.querySelector('[data-menu-toggle="diagrams"]').click();
    assert.equal(subPop.querySelectorAll('[data-diagram-choice]').length, 8);
    bar.close();

    // Reopening starts collapsed again.
    bar.openInsertMenu(anchor as any);
    assert.equal(subPop.querySelectorAll('[data-diagram-choice]').length, 0);
    assert.equal(subPop.querySelector('[data-menu-toggle="diagrams"]')?.getAttribute('aria-expanded'), 'false');

    // Direct slash search bypasses the Diagram toggle and picks matching diagram choice on Enter.
    bar.setMenuFilter('gantt');
    assert.equal(subPop.querySelector('[data-menu-toggle="diagrams"]'), null);
    assert.ok(subPop.querySelector('button[data-diagram-choice="gantt"]'));
    assert.equal(bar.pickFirstMenuItem(), true);
    assert.deepEqual(insertedDiagrams, ['gantt']);

    bar.openInsertMenu(anchor as any);
    bar.setMenuFilter('flowchart');
    assert.equal(subPop.querySelector('[data-menu-toggle="diagrams"]'), null);
    assert.ok(subPop.querySelector('button[data-diagram-choice="flowchart"]'));
    assert.equal(bar.pickFirstMenuItem(), true);
    assert.deepEqual(insertedDiagrams, ['gantt', 'flowchart']);

    bar.destroy();
  });
});



