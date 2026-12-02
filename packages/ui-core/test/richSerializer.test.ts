import test from 'node:test';
import assert from 'node:assert/strict';
import {
  htmlToMarkdown,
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

test('htmlToMarkdown omits SpecBrowser UI chrome such as left-tab drag handles (⋮⋮)', () => {
  type FakeNode =
    | { nodeType: 3; textContent: string }
    | {
        nodeType: 1;
        tagName: string;
        classList: { contains: (cls: string) => boolean };
        childNodes: FakeNode[];
        getAttribute: (name: string) => string | null;
        querySelector: (sel: string) => FakeNode | null;
      };

  const text = (value: string): FakeNode => ({ nodeType: 3, textContent: value });
  const elem = (tag: string, classes: string[], childNodes: FakeNode[] = []): FakeNode => {
    const classSet = new Set(classes);
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      classList: { contains: (cls) => classSet.has(cls) },
      childNodes,
      getAttribute: () => null,
      querySelector: () => null,
    };
  };

  const blockEl = elem('div', ['sb-block'], [
    elem('p', [], [text('Body paragraph with '), elem('strong', [], [text('bold')]), text(' text.')]),
    elem('button', ['sb-left-tab', 'sb-section-tab'], [
      elem('span', ['sb-left-tab-grip'], [text('⋮⋮')]),
    ]),
    elem('textarea', ['sb-raw-textarea', 'sb-seamless-raw'], []),
  ]);

  const md = htmlToMarkdown(blockEl as unknown as HTMLElement, 'paragraph');
  assert.equal(md, 'Body paragraph with **bold** text.');
  assert.ok(!md.includes('⋮'));
});

test('htmlToMarkdown flattens nested <code> elements without emitting extra backticks', () => {
  type FakeNode =
    | { nodeType: 3; textContent: string }
    | {
        nodeType: 1;
        tagName: string;
        classList: { contains: (cls: string) => boolean };
        childNodes: FakeNode[];
        getAttribute: (name: string) => string | null;
      };

  const text = (value: string): FakeNode => ({ nodeType: 3, textContent: value });
  const elem = (tag: string, childNodes: FakeNode[] = []): FakeNode => ({
    nodeType: 1,
    tagName: tag.toUpperCase(),
    classList: { contains: () => false },
    childNodes,
    getAttribute: () => null,
  });

  const blockEl = elem('div', [
    elem('p', [
      elem('code', [
        elem('code', [text('foo')]),
        text(' bar '),
        elem('code', [text('baz')]),
      ]),
    ]),
  ]);

  const md = htmlToMarkdown(blockEl as unknown as HTMLElement, 'paragraph');
  assert.equal(md, '`foo bar baz`');
});

test('htmlToMarkdown omits diff header UI chrome (Modified/Accept/Reject)', () => {
  type FakeNode =
    | { nodeType: 3; textContent: string }
    | {
        nodeType: 1;
        tagName: string;
        classList: { contains: (cls: string) => boolean };
        childNodes: FakeNode[];
        getAttribute: (name: string) => string | null;
      };

  const text = (value: string): FakeNode => ({ nodeType: 3, textContent: value });
  const elem = (tag: string, classes: string[], childNodes: FakeNode[] = []): FakeNode => {
    const classSet = new Set(classes);
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      classList: { contains: (cls) => classSet.has(cls) },
      childNodes,
      getAttribute: () => null,
    };
  };

  const blockEl = elem('div', ['sb-block', 'sb-diff-block'], [
    elem('div', ['sb-diff-header'], [
      elem('span', ['sb-diff-status'], [text('Modified')]),
      elem('div', ['sb-diff-actions'], [
        elem('button', ['sb-diff-btn', 'sb-diff-accept'], [text('Accept')]),
        elem('button', ['sb-diff-btn', 'sb-diff-reject'], [text('Reject')]),
      ]),
    ]),
    elem('p', ['sb-diff-prose'], [text('Build')]),
  ]);

  const md = htmlToMarkdown(blockEl as unknown as HTMLElement, 'paragraph');
  assert.equal(md, 'Build');
});

test('renderBlockHtml and htmlToMarkdown preserve * bullet points without converting to -', () => {
  const rendered = renderBlockHtml({
    id: 'b-list',
    type: 'list',
    startLine: 0,
    endLine: 1,
    raw: '* First item\n* Second item',
  });
  assert.ok(rendered.includes('<ul data-bullet="*">'));

  type FakeNode =
    | { nodeType: 3; textContent: string }
    | {
        nodeType: 1;
        tagName: string;
        classList: { contains: (cls: string) => boolean };
        childNodes: FakeNode[];
        children: FakeNode[];
        getAttribute: (name: string) => string | null;
        querySelector: (sel: string) => FakeNode | null;
      };

  const text = (value: string): FakeNode => ({ nodeType: 3, textContent: value });
  const elem = (
    tag: string,
    attrs: Record<string, string>,
    childNodes: FakeNode[] = []
  ): FakeNode => ({
    nodeType: 1,
    tagName: tag.toUpperCase(),
    classList: { contains: () => false },
    childNodes,
    children: childNodes.filter((n) => n.nodeType === 1),
    getAttribute: (name) => attrs[name] ?? null,
    querySelector: () => null,
  });

  const ulEl = elem('ul', { 'data-bullet': '*' }, [
    elem('li', {}, [text('First item')]),
    elem('li', {}, [text('Second item')]),
  ]);
  const blockEl = {
    nodeType: 1,
    tagName: 'DIV',
    classList: { contains: () => false },
    childNodes: [ulEl],
    querySelector: (sel: string) => (sel === 'ul, ol' ? ulEl : null),
  };

  const md = htmlToMarkdown(blockEl as unknown as HTMLElement, 'list');
  assert.equal(md, '* First item\n* Second item');
});

test('htmlToMarkdown preserves callout [!NOTE] syntax, omits image captions, and preserves + bullets', () => {
  type FakeNode =
    | { nodeType: 3; textContent: string }
    | {
        nodeType: 1;
        tagName: string;
        classList: { contains: (cls: string) => boolean };
        childNodes: FakeNode[];
        children: FakeNode[];
        getAttribute: (name: string) => string | null;
        querySelector: (sel: string) => FakeNode | null;
      };

  const text = (value: string): FakeNode => ({ nodeType: 3, textContent: value });
  const elem = (
    tag: string,
    classes: string[],
    attrs: Record<string, string>,
    childNodes: FakeNode[] = []
  ): FakeNode => {
    const classSet = new Set(classes);
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      classList: { contains: (cls) => classSet.has(cls) },
      childNodes,
      children: childNodes.filter((n) => n.nodeType === 1),
      getAttribute: (name) => attrs[name] ?? null,
      querySelector: () => null,
    };
  };

  const alertEl = elem(
    'div',
    ['spec-alert', 'spec-alert-note'],
    { 'data-alert-kind': 'NOTE', 'data-alert-style': 'gh' },
    [
      elem('div', ['spec-alert-title'], {}, [text('NOTE')]),
      elem('div', [], {}, [text('Important detail')]),
    ]
  );
  const alertBlock = {
    nodeType: 1,
    tagName: 'DIV',
    classList: { contains: () => false },
    childNodes: [alertEl],
    querySelector: (sel: string) => (sel === '.spec-alert' ? alertEl : null),
  };
  assert.equal(htmlToMarkdown(alertBlock as unknown as HTMLElement, 'blockquote'), '> [!NOTE]\n> Important detail');

  const figureBlock = elem('div', [], {}, [
    elem('figure', ['spec-image-figure'], {}, [
      elem('img', ['spec-inline-img'], { src: './img.png', alt: 'Diagram' }),
      elem('figcaption', ['spec-image-caption'], {}, [text('Diagram')]),
    ]),
  ]);
  assert.equal(htmlToMarkdown(figureBlock as unknown as HTMLElement, 'paragraph'), '![Diagram](./img.png)');

  const plusUl = elem('ul', [], { 'data-bullet': '+' }, [
    elem('li', [], {}, [text('Plus one')]),
  ]);
  const plusBlock = {
    nodeType: 1,
    tagName: 'DIV',
    classList: { contains: () => false },
    childNodes: [plusUl],
    querySelector: (sel: string) => (sel === 'ul, ol' ? plusUl : null),
  };
  assert.equal(htmlToMarkdown(plusBlock as unknown as HTMLElement, 'list'), '+ Plus one');
});
