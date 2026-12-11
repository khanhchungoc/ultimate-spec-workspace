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

import { getSelectedBlockSlices } from '../src/ui/crossBlockSelection.ts';

test('getSelectedBlockSlices walks nextElementSibling between endpoint blocks without querySelectorAll and falls back when outside blocks', () => {
  const blocks = parseSpecBlocks('First\n\nHidden\n\nThird');

  interface MiniNode {
    nodeType: number;
    parentNode: MiniEl | null;
    parentElement: MiniEl | null;
    childNodes: MiniNode[];
    ownerDocument: MiniDoc;
    data?: string;
  }
  interface MiniEl extends MiniNode {
    tagName: string;
    classes: Set<string>;
    attrs: Map<string, string>;
    dataset: Record<string, string>;
    nextElementSibling: MiniEl | null;
    getAttribute(name: string): string | null;
    matches(sel: string): boolean;
    closest(sel: string): MiniEl | null;
    querySelector(sel: string): MiniEl | null;
    querySelectorAll(sel: string): MiniEl[];
  }
  interface MiniRange {
    startContainer: MiniNode;
    startOffset: number;
    endContainer: MiniNode;
    endOffset: number;
    setStart(n: MiniNode, off: number): void;
    setEnd(n: MiniNode, off: number): void;
    setStartBefore(n: MiniNode): void;
    setEndAfter(n: MiniNode): void;
    selectNodeContents(n: MiniNode): void;
    compareBoundaryPoints(how: number, other: MiniRange): number;
  }
  interface MiniDoc {
    createRange(): MiniRange;
  }

  const ancestors = (n: MiniNode): MiniNode[] => {
    const out: MiniNode[] = [];
    let cur: MiniNode | null = n;
    while (cur) {
      out.push(cur);
      cur = cur.parentNode;
    }
    return out.reverse();
  };
  const cmpPts = (aN: MiniNode, aO: number, bN: MiniNode, bO: number): number => {
    if (aN === bN) return aO < bO ? -1 : aO > bO ? 1 : 0;
    const aC = ancestors(aN);
    const bC = ancestors(bN);
    let i = 0;
    while (i < aC.length && i < bC.length && aC[i] === bC[i]) i++;
    if (i === aC.length) return aO <= aN.childNodes.indexOf(bC[i]) ? -1 : 1;
    if (i === bC.length) return bN.childNodes.indexOf(aC[i]) < bO ? -1 : 1;
    const common = aC[i - 1];
    return common.childNodes.indexOf(aC[i]) < common.childNodes.indexOf(bC[i]) ? -1 : 1;
  };
  const doc: MiniDoc = {
    createRange(): MiniRange {
      const r: MiniRange = {
        startContainer: null as unknown as MiniNode,
        startOffset: 0,
        endContainer: null as unknown as MiniNode,
        endOffset: 0,
        setStart(n, o) {
          r.startContainer = n;
          r.startOffset = o;
        },
        setEnd(n, o) {
          r.endContainer = n;
          r.endOffset = o;
        },
        setStartBefore(n) {
          r.startContainer = n.parentNode!;
          r.startOffset = n.parentNode!.childNodes.indexOf(n);
        },
        setEndAfter(n) {
          r.endContainer = n.parentNode!;
          r.endOffset = n.parentNode!.childNodes.indexOf(n) + 1;
        },
        selectNodeContents(n) {
          r.setStart(n, 0);
          r.setEnd(n, n.nodeType === 3 ? (n.data?.length ?? 0) : n.childNodes.length);
        },
        compareBoundaryPoints(how, other) {
          if (how === 0) return cmpPts(r.startContainer, r.startOffset, other.startContainer, other.startOffset);
          if (how === 1) return cmpPts(r.endContainer, r.endOffset, other.startContainer, other.startOffset);
          if (how === 2) return cmpPts(r.endContainer, r.endOffset, other.endContainer, other.endOffset);
          return cmpPts(r.startContainer, r.startOffset, other.endContainer, other.endOffset);
        },
      };
      return r;
    },
  };

  let queryAllCalls = 0;
  const makeEl = (tag: string, classes: string[] = [], attrs: Record<string, string> = {}): MiniEl => {
    const el: MiniEl = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      parentNode: null,
      parentElement: null,
      childNodes: [],
      ownerDocument: doc,
      classes: new Set(classes),
      attrs: new Map(Object.entries(attrs)),
      dataset: attrs['data-block-id'] ? { blockId: attrs['data-block-id'] } : {},
      nextElementSibling: null,
      getAttribute: (name) => el.attrs.get(name) ?? null,
      matches(sel) {
        return sel.split(',').some((part) => {
          const s = part.trim();
          if (s === 'p') return el.tagName === 'P';
          if (s === '.sb-block[data-block-id]') {
            return el.classes.has('sb-block') && el.attrs.has('data-block-id');
          }
          if (s === '.sb-block[data-block-id]:not(.sb-section-hidden)') {
            return (
              el.classes.has('sb-block') &&
              el.attrs.has('data-block-id') &&
              !el.classes.has('sb-section-hidden')
            );
          }
          return false;
        });
      },
      closest(sel) {
        let cur: MiniEl | null = el;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) {
        for (const c of el.childNodes) {
          if (c.nodeType === 1 && (c as MiniEl).matches(sel)) return c as MiniEl;
        }
        return null;
      },
      querySelectorAll(sel) {
        queryAllCalls++;
        const out: MiniEl[] = [];
        for (const c of el.childNodes) {
          if (c.nodeType === 1 && (c as MiniEl).matches(sel)) out.push(c as MiniEl);
        }
        return out;
      },
    };
    return el;
  };
  const append = (parent: MiniEl, child: MiniNode) => {
    const prevEl = [...parent.childNodes].reverse().find((c) => c.nodeType === 1) as MiniEl | undefined;
    if (prevEl && child.nodeType === 1) prevEl.nextElementSibling = child as MiniEl;
    child.parentNode = parent;
    child.parentElement = parent;
    parent.childNodes.push(child);
  };
  const makeText = (data: string): MiniNode => ({
    nodeType: 3,
    parentNode: null,
    parentElement: null,
    childNodes: [],
    ownerDocument: doc,
    data,
  });

  const docEl = makeEl('div');
  const b0 = makeEl('div', ['sb-block'], { 'data-block-id': blocks[0].id });
  const p0 = makeEl('p');
  const t0 = makeText('First');
  append(p0, t0);
  append(b0, p0);

  const b1 = makeEl('div', ['sb-block', 'sb-section-hidden'], { 'data-block-id': blocks[1].id });
  const p1 = makeEl('p');
  const t1 = makeText('Hidden');
  append(p1, t1);
  append(b1, p1);

  const spacer = makeEl('div', ['sb-blank-spacer']);

  const b2 = makeEl('div', ['sb-block'], { 'data-block-id': blocks[2].id });
  const p2 = makeEl('p');
  const t2 = makeText('Third');
  append(p2, t2);
  append(b2, p2);

  append(docEl, b0);
  append(docEl, b1);
  append(docEl, spacer);
  append(docEl, b2);

  // Fast path: endpoints inside sibling .sb-block elements avoid querySelectorAll
  const range = doc.createRange();
  range.setStart(t0, 0);
  range.setEnd(t2, 5);
  const slices = getSelectedBlockSlices(
    docEl as unknown as HTMLElement,
    blocks,
    range as unknown as Range
  );
  assert.equal(queryAllCalls, 0);
  assert.deepEqual(
    slices.map((s) => s.blockIdx),
    [0, 2]
  );

  // includeHidden: true still avoids querySelectorAll
  const allSlices = getSelectedBlockSlices(
    docEl as unknown as HTMLElement,
    blocks,
    range as unknown as Range,
    { includeHidden: true }
  );
  assert.equal(queryAllCalls, 0);
  assert.deepEqual(
    allSlices.map((s) => s.blockIdx),
    [0, 1, 2]
  );

  // Fallback path: endpoint outside .sb-block uses querySelectorAll
  const outerRange = doc.createRange();
  outerRange.selectNodeContents(docEl);
  const fallbackSlices = getSelectedBlockSlices(
    docEl as unknown as HTMLElement,
    blocks,
    outerRange as unknown as Range
  );
  assert.equal(queryAllCalls, 1);
  assert.deepEqual(
    fallbackSlices.map((s) => s.blockIdx),
    [0, 2]
  );
});
