import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addReplyInMarkdown,
  deleteCommentInMarkdown,
  deleteReplyInMarkdown,
  editCommentInMarkdown,
  editReplyInMarkdown,
  extractDocumentComments,
  isSpecCommentRaw,
  parseCommentBlockRaw,
  serializeCommentMarkdown,
  setCommentStatusInMarkdown,
} from '../src/markdown/comments.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { buildCommentMarkdown } from '../src/markdown/syntaxTransform.ts';
import { renderBlockHtml } from '../src/markdown/renderer.ts';
import {
  computeCommentTargetScrollTop,
  findActiveVisibleCommentId,
} from '../src/ui/commentsPanel.ts';

test('serializeCommentMarkdown and parseCommentBlockRaw round-trip legacy, targeted, and replied comments', () => {
  const legacy = buildCommentMarkdown('Check edge --> case');
  assert.equal(legacy, '<!-- @comment[open]: Check edge --&gt; case -->');
  assert.equal(isSpecCommentRaw(legacy), true);
  assert.equal(isSpecCommentRaw('<!-- plain note -->'), false);
  assert.deepEqual(parseCommentBlockRaw(legacy), {
    status: 'open',
    text: 'Check edge --> case',
    replies: [],
  });

  const targeted = serializeCommentMarkdown({
    status: 'open',
    text: 'Clarify "status: active" rule --> here',
    replies: ['Added clarification in v2.', 'Confirmed by BA lead.'],
    target: {
      kind: 'text',
      quote: 'status: "active" \\ edge',
      occ: 2,
      line: 14,
    },
  });
  const parsed = parseCommentBlockRaw(targeted);
  assert.deepEqual(parsed, {
    status: 'open',
    text: 'Clarify "status: active" rule --> here',
    replies: ['Added clarification in v2.', 'Confirmed by BA lead.'],
    target: {
      kind: 'text',
      quote: 'status: "active" \\ edge',
      occ: 2,
      line: 14,
    },
  });

  const blocks = parseSpecBlocks(`Paragraph before\n\n${targeted}\n\nTarget paragraph with status: "active" \\ edge.`);
  const commentBlocks = blocks.filter((b) => b.type === 'htmlComment' && isSpecCommentRaw(b.raw));
  assert.equal(commentBlocks.length, 1);
  assert.deepEqual(parseCommentBlockRaw(commentBlocks[0].raw), parsed);
});

test('extractDocumentComments resolves comments across table-config, sections, rows, cells, and EOF', () => {
  const md = [
    '# Spec Title',
    '',
    '<!-- @comment[open] kind="section" quote="Payment Rules" line="4": Split into two subsections -->',
    '## Payment Rules',
    '',
    'The API MUST validate token and MUST log errors.',
    '',
    '<!-- @comment[open] kind="tableCell" quote="MUST" line="11" row="0" col="1": Too strict? -->',
    '<!-- @comment[resolved] kind="tableRow" line="11" row="0": Verified with risk team -->',
    '<!-- table-config: freeze=2 -->',
    '| ID | Rule |',
    '| :--- | :--- |',
    '| R1 | MUST pass |',
    '',
    '<!-- @comment[open]: Trailing comment -->',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const items = extractDocumentComments(blocks);
  assert.equal(items.length, 4);

  // Section comment anchors to heading and spans full section
  assert.equal(items[0].targetLabel, 'H2 Section');
  assert.equal(items[0].targetPreview, 'Payment Rules');
  assert.equal(items[0].targetBlockType, 'heading');
  assert.deepEqual(items[0].targetLineRange, { startLine: 4, endLine: 15 });

  // Both table comments skip table-config and anchor to the table block
  assert.equal(items[1].status, 'open');
  assert.equal(items[1].targetBlockType, 'table');
  assert.equal(items[1].targetLabel, 'Cell · Rule');
  assert.equal(items[1].targetPreview, 'MUST');

  assert.equal(items[2].status, 'resolved');
  assert.equal(items[2].targetBlockType, 'table');
  assert.equal(items[2].targetLabel, 'Row 1');
  assert.equal(items[2].targetPreview, 'R1 · MUST pass');

  // EOF comment falls back to preceding non-comment block (the table)
  assert.equal(items[3].targetBlockType, 'table');
  assert.equal(items[3].text, 'Trailing comment');
});

test('comment markdown mutations edit, reply, resolve/reopen, and delete surgically with CRLF/LF fidelity', () => {
  const md = [
    '# Overview',
    '',
    '<!-- @comment[open] kind="text" quote="MUST" line="4": Initial note -->',
    'System MUST respond within 200ms.',
    '',
    'Untouched footer.',
  ].join('\r\n');

  const blocks0 = parseSpecBlocks(md);
  const [c0] = extractDocumentComments(blocks0);
  assert.ok(c0);

  // Edit main text
  const edited = editCommentInMarkdown(md, c0.blockId, 'Updated note');
  assert.ok(edited.includes('\r\n'));
  assert.ok(edited.includes('<!-- @comment[open] kind="text" quote="MUST" line="4": Updated note -->'));
  assert.ok(edited.endsWith('\r\nUntouched footer.'));

  // Add reply
  const c1 = extractDocumentComments(parseSpecBlocks(edited))[0];
  const withReply = addReplyInMarkdown(edited, c1.blockId, 'First reply');
  const c2 = extractDocumentComments(parseSpecBlocks(withReply))[0];
  assert.equal(c2.text, 'Updated note');
  assert.deepEqual(c2.replies, ['First reply']);

  // Edit reply
  const editedReply = editReplyInMarkdown(withReply, c2.blockId, 0, 'Edited reply');
  const c3 = extractDocumentComments(parseSpecBlocks(editedReply))[0];
  assert.deepEqual(c3.replies, ['Edited reply']);

  // Close (resolve) and reopen
  const resolved = setCommentStatusInMarkdown(editedReply, c3.blockId, 'resolved');
  const c4 = extractDocumentComments(parseSpecBlocks(resolved))[0];
  assert.equal(c4.status, 'resolved');
  assert.deepEqual(c4.replies, ['Edited reply']);

  const reopened = setCommentStatusInMarkdown(resolved, c4.blockId, 'open');
  const c5 = extractDocumentComments(parseSpecBlocks(reopened))[0];
  assert.equal(c5.status, 'open');

  // Delete reply collapses back to single-line comment
  const replyDeleted = deleteReplyInMarkdown(reopened, c5.blockId, 0);
  assert.ok(
    replyDeleted.includes('<!-- @comment[open] kind="text" quote="MUST" line="4": Updated note -->')
  );

  // Delete entire comment leaves untouched lines intact
  const c6 = extractDocumentComments(parseSpecBlocks(replyDeleted))[0];
  const deleted = deleteCommentInMarkdown(replyDeleted, c6.blockId);
  assert.equal(
    deleted,
    ['# Overview', '', 'System MUST respond within 200ms.', '', 'Untouched footer.'].join('\r\n')
  );
});

test('renderBlockHtml formats multi-line and targeted @comments cleanly and escapes XSS', () => {
  const md = serializeCommentMarkdown({
    status: 'resolved',
    text: 'Check <script>alert(1)</script>',
    replies: ['Fixed'],
    target: { kind: 'text', quote: 'payload' },
  });
  const [block] = parseSpecBlocks(md);
  const html = renderBlockHtml(block);
  assert.ok(html.includes('Resolved: Check &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('findActiveVisibleCommentId and computeCommentTargetScrollTop synchronize comment list with viewport', () => {
  assert.equal(findActiveVisibleCommentId([], 100, 800), null);

  const targets = [
    { id: 'c1', top: -200, bottom: -50 },
    { id: 'c2', top: 120, bottom: 260 },
    { id: 'c3', top: 480, bottom: 620 },
  ];
  // c2 spans/is nearest to anchorY=130
  assert.equal(findActiveVisibleCommentId(targets, 130, 800), 'c2');
  // When scrolled past c2 toward c3
  assert.equal(findActiveVisibleCommentId(targets, 490, 800), 'c3');
  // When all targets are above viewport
  assert.equal(
    findActiveVisibleCommentId(
      [
        { id: 'c1', top: -400, bottom: -300 },
        { id: 'c2', top: -200, bottom: -80 },
      ],
      100,
      800
    ),
    'c2'
  );

  // Already comfortably inside scroll container -> null (no jitter)
  assert.equal(computeCommentTargetScrollTop(120, 90, 60, 400), null);
  // Above visible area -> scroll up
  assert.equal(computeCommentTargetScrollTop(40, 90, 120, 400), 16);
  // Below visible area -> scroll down
  assert.equal(computeCommentTargetScrollTop(520, 90, 120, 400), 496);
});

test('a comment on a whole long paragraph keeps the full quote', () => {
  const long = 'word '.repeat(120).trim();
  const md = serializeCommentMarkdown({ status: 'open', text: 'x', replies: [], target: { kind: 'text', quote: long } });
  assert.equal(parseCommentBlockRaw(md)?.target?.quote, long);
});

test('a comment on text across blocks stays anchored while the end is still there', () => {
  const target = { kind: 'text' as const, quote: 'Giving feedback', endQuote: 'second item' };
  const comment = serializeCommentMarkdown({ status: 'open', text: 'x', replies: [], target });
  assert.deepEqual(parseCommentBlockRaw(comment)?.target, target);
  const ok = extractDocumentComments(
    parseSpecBlocks(`${comment}\nGiving feedback now.\n\n- first\n- second item\n`)
  );
  assert.equal(ok[0].orphaned, false);
  const endGone = extractDocumentComments(parseSpecBlocks(`${comment}\nGiving feedback now.\n\n- first\n`));
  assert.equal(endGone[0].orphaned, true);
});

test('a quote spanning several list items is not orphaned by the list markers', () => {
  const comment = serializeCommentMarkdown({
    status: 'open',
    text: 'x',
    replies: [],
    target: { kind: 'text', quote: 'first\nsecond' },
  });
  const items = extractDocumentComments(parseSpecBlocks(`${comment}\n- first\n- second\n`));
  assert.equal(items[0].orphaned, false);
});

test('comment text can hold line breaks', () => {
  const md = serializeCommentMarkdown({ status: 'open', text: 'one\ntwo', replies: [] });
  assert.equal(parseCommentBlockRaw(md)?.text, 'one\ntwo');
});
