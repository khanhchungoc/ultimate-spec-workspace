import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import {
  replaceCrossBlockSelection,
  spliceMultipleBlocks,
} from '../src/markdown/crossBlockEdit.ts';

test('replaceCrossBlockSelection deletes whole cross-section blocks cleanly without orphan blank lines', () => {
  const md = [
    '# Section 1',
    '',
    'Intro paragraph.',
    '',
    '## Section 2',
    '',
    '<!-- table-config: freeze=2 -->',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '# Section 3',
    '',
    'Final paragraph.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const sec2HeadingIdx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '## Section 2');
  const sec2TableIdx = blocks.findIndex((b) => b.type === 'table');

  const res = replaceCrossBlockSelection(
    md,
    blocks,
    { blockIdx: sec2HeadingIdx, hasSurvivingContent: false, survivingMarkdown: '' },
    { blockIdx: sec2TableIdx, hasSurvivingContent: false, survivingMarkdown: '' }
  );

  assert.equal(res.openCaret, null);
  assert.equal(
    res.text,
    ['# Section 1', '', 'Intro paragraph.', '', '# Section 3', '', 'Final paragraph.'].join('\n')
  );
});

test('replaceCrossBlockSelection deletes from start or end of document without leading or trailing blank lines', () => {
  const md = ['# Top', '', 'Middle', '', '# Bottom'].join('\n');
  const blocks = parseSpecBlocks(md);

  const fromStart = replaceCrossBlockSelection(
    md,
    blocks,
    { blockIdx: 0, hasSurvivingContent: false, survivingMarkdown: '' },
    { blockIdx: 1, hasSurvivingContent: false, survivingMarkdown: '' }
  );
  assert.equal(fromStart.text, '# Bottom');

  const toEnd = replaceCrossBlockSelection(
    md,
    blocks,
    { blockIdx: 1, hasSurvivingContent: false, survivingMarkdown: '' },
    { blockIdx: 2, hasSurvivingContent: false, survivingMarkdown: '' }
  );
  assert.equal(toEnd.text, '# Top');
});

test('replaceCrossBlockSelection merges partial paragraphs on delete and typing', () => {
  const md = ['First paragraph here.', '', 'Second paragraph ends.'].join('\n');
  const blocks = parseSpecBlocks(md);

  const deleted = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'First ',
      survivingInline: 'First ',
      survivingPrefixTextLen: 6,
    },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: 'ends.',
      survivingInline: 'ends.',
    }
  );
  assert.equal(deleted.text, 'First ends.');
  assert.deepEqual(deleted.openCaret, { blockStartLine: 1, charOffset: 6 });

  const typed = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'First ',
      survivingInline: 'First ',
      survivingPrefixTextLen: 6,
    },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: 'ends.',
      survivingInline: 'ends.',
    },
    'line '
  );
  assert.equal(typed.text, 'First line ends.');
  assert.deepEqual(typed.openCaret, { blockStartLine: 1, charOffset: 11 });
});

test('replaceCrossBlockSelection splits partial paragraphs cleanly on Enter', () => {
  const md = ['First paragraph here.', '', 'Second paragraph ends.'].join('\n');
  const blocks = parseSpecBlocks(md);

  const split = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'First ',
      survivingInline: 'First ',
      survivingPrefixTextLen: 6,
    },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: 'ends.',
      survivingInline: 'ends.',
    },
    '',
    true
  );

  assert.equal(split.text, ['First', '', 'ends.'].join('\n'));
  assert.deepEqual(split.openCaret, { blockStartLine: 3, charOffset: 0 });
});

test('replaceCrossBlockSelection merges partial heading with partial paragraph and preserves heading level', () => {
  const md = ['## Section Alpha', '', 'Body text continues.'].join('\n');
  const blocks = parseSpecBlocks(md);

  const res = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: '## Section ',
      survivingInline: 'Section ',
      survivingBlockPrefix: '## ',
      survivingPrefixTextLen: 8,
    },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: 'continues.',
      survivingInline: 'continues.',
    }
  );

  assert.equal(res.text, '## Section continues.');
  assert.deepEqual(res.openCaret, { blockStartLine: 1, charOffset: 8 });
});

test('replaceCrossBlockSelection merges partial paragraph into partial list and preserves remaining list items', () => {
  const md = ['Intro line here.', '', '- Item one', '- Item two'].join('\n');
  const blocks = parseSpecBlocks(md);

  const res = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'Intro ',
      survivingInline: 'Intro ',
      survivingPrefixTextLen: 6,
    },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: '- one\n- Item two',
      survivingInline: 'one',
      survivingBlockPrefix: '- ',
      extraListMarkdown: '- Item two',
    }
  );

  assert.equal(res.text, ['Intro one', '', '- Item two'].join('\n'));
  assert.deepEqual(res.openCaret, { blockStartLine: 1, charOffset: 6 });
});

test('replaceCrossBlockSelection preserves end block prefix when inserting at start of surviving heading', () => {
  const md = ['Old intro.', '', '### Target Title'].join('\n');
  const blocks = parseSpecBlocks(md);

  const res = replaceCrossBlockSelection(
    md,
    blocks,
    { blockIdx: 0, hasSurvivingContent: false, survivingMarkdown: '' },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: '### Title',
      survivingInline: 'Title',
      survivingBlockPrefix: '### ',
    },
    'New '
  );

  assert.equal(res.text, '### New Title');
  assert.deepEqual(res.openCaret, { blockStartLine: 1, charOffset: 4 });
});

test('replaceCrossBlockSelection preserves CRLF line endings', () => {
  const md = 'One\r\n\r\nTwo\r\n\r\nThree';
  const blocks = parseSpecBlocks(md);

  const res = replaceCrossBlockSelection(
    md,
    blocks,
    { blockIdx: 0, hasSurvivingContent: false, survivingMarkdown: '' },
    { blockIdx: 1, hasSurvivingContent: false, survivingMarkdown: '' }
  );

  assert.equal(res.text, 'Three');

  const kept = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'On',
      survivingInline: 'On',
      survivingPrefixTextLen: 2,
    },
    {
      blockIdx: 1,
      hasSurvivingContent: true,
      survivingMarkdown: 'wo',
      survivingInline: 'wo',
    },
    '',
    true
  );
  assert.equal(kept.text, 'On\r\n\r\nwo\r\n\r\nThree');
});

test('spliceMultipleBlocks applies multiple non-overlapping replacements without shifting line numbers', () => {
  const md = ['# Title', '', 'First para', '', 'Second para'].join('\n');
  const next = spliceMultipleBlocks(md, [
    { startLine: 1, endLine: 1, replacement: '# **Title**' },
    { startLine: 3, endLine: 3, replacement: '**First** para' },
    { startLine: 5, endLine: 5, replacement: '**Second para**' },
  ]);

  assert.equal(next, ['# **Title**', '', '**First** para', '', '**Second para**'].join('\n'));
});

test('replaceCrossBlockSelection splits surrounding block cleanly when insertAsBlocks is true', () => {
  const md = 'Hello world there';
  const blocks = parseSpecBlocks(md);

  const res = replaceCrossBlockSelection(
    md,
    blocks,
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'Hello ',
      survivingInline: 'Hello ',
      survivingPrefixTextLen: 6,
    },
    {
      blockIdx: 0,
      hasSurvivingContent: true,
      survivingMarkdown: 'there',
      survivingInline: ' there',
    },
    '## Inserted\n\n- item 1',
    false,
    true
  );

  assert.equal(res.text, 'Hello\n\n## Inserted\n\n- item 1\n\nthere');
});
