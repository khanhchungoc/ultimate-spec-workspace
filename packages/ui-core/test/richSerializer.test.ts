import test from 'node:test';
import assert from 'node:assert/strict';
import {
  htmlToMarkdown,
  parseTsvClipboard,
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
  assert.ok(html.includes('<button class="sb-collapse-btn sb-icon-btn is-lg" type="button" aria-expanded="true" aria-label="Collapse or expand section" title="Collapse/Expand section">'));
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

test('renderBlockHtml renders numbered lists with bullet children, multi-level indentation, start numbers, and nested tasks', () => {
  const md = [
    '1. First **step**',
    '   - Bullet child',
    '     * Grandchild star',
    '       + Great-grandchild plus',
    '     1. Grandchild numbered',
    '2. Second step',
    '   - [x] Done subtask',
    '     - Subtask note',
  ].join('\n');

  const html = renderBlockHtml({
    id: 'b-nested',
    type: 'list',
    startLine: 1,
    endLine: 8,
    raw: md,
  });

  assert.equal(
    html,
    '<ol>' +
      '<li>First <strong>step</strong>' +
      '<ul>' +
      '<li>Bullet child' +
      '<ul data-bullet="*">' +
      '<li>Grandchild star<ul data-bullet="+"><li>Great-grandchild plus</li></ul></li>' +
      '</ul>' +
      '<ol><li>Grandchild numbered</li></ol>' +
      '</li>' +
      '</ul>' +
      '</li>' +
      '<li>Second step' +
      '<ul>' +
      '<li class="spec-task"><span class="spec-task-row"><input type="checkbox" checked class="spec-task-check" aria-label="Done" data-task-line="7" /> <span>Done subtask</span></span>' +
      '<ul><li>Subtask note</li></ul>' +
      '</li>' +
      '</ul>' +
      '</li>' +
      '</ol>'
  );

  const twoSpaceMd = '1. First\n  - Two-space child\n    - Four-space grandchild\n2. Second';
  const twoSpaceHtml = renderBlockHtml({
    id: 'b-2sp',
    type: 'list',
    startLine: 1,
    endLine: 4,
    raw: twoSpaceMd,
  });
  assert.equal(
    twoSpaceHtml,
    '<ol><li>First<ul><li>Two-space child<ul><li>Four-space grandchild</li></ul></li></ul></li><li>Second</li></ol>'
  );

  const startHtml = renderBlockHtml({
    id: 'b-start',
    type: 'list',
    startLine: 1,
    endLine: 2,
    raw: '3. Third\n4. Fourth',
  });
  assert.equal(startHtml, '<ol start="3"><li>Third</li><li>Fourth</li></ol>');
});

test('htmlToMarkdown serializes nested ordered/bullet lists and multi-level indentation cleanly', () => {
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

  const nestedOl = elem('ol', {}, [
    elem('li', {}, [
      text('Step 1'),
      elem('ul', {}, [
        elem('li', {}, [
          text('Child A'),
          elem('ul', {}, [elem('li', {}, [text('Grandchild')])]),
        ]),
        elem('li', {}, [text('Child B')]),
      ]),
    ]),
    elem('li', {}, [text('Step 2')]),
  ]);

  const blockEl = {
    nodeType: 1,
    tagName: 'DIV',
    classList: { contains: () => false },
    childNodes: [nestedOl],
    querySelector: (sel: string) => (sel === 'ul, ol' ? nestedOl : null),
  };

  assert.equal(
    htmlToMarkdown(blockEl as unknown as HTMLElement, 'list'),
    [
      '1. Step 1',
      '   - Child A',
      '     - Grandchild',
      '   - Child B',
      '2. Step 2',
    ].join('\n')
  );
});

test('htmlToMarkdown serializes editable image links from raw link text while preserving alt text', () => {
  type FakeNode =
    | { nodeType: 3; textContent: string }
    | {
        nodeType: 1;
        tagName: string;
        classList: { contains: () => boolean };
        childNodes: FakeNode[];
        getAttribute: (name: string) => string | null;
        querySelector: () => null;
      };

  const text = (value: string): FakeNode => ({ nodeType: 3, textContent: value });
  const link = (attrs: Record<string, string>, label: string): FakeNode => ({
    nodeType: 1,
    tagName: 'A',
    classList: { contains: () => false },
    childNodes: label ? [text(label)] : [],
    getAttribute: (name) => attrs[name] ?? null,
    querySelector: () => null,
  });
  const blockOf = (childNodes: FakeNode[]): HTMLElement =>
    ({
      nodeType: 1,
      tagName: 'DIV',
      classList: { contains: () => false },
      childNodes,
      querySelector: () => null,
    }) as unknown as HTMLElement;

  // Unedited raw link preserves alt
  assert.equal(
    htmlToMarkdown(
      blockOf([
        link(
          { href: './a.png', 'data-img-link': '1', 'data-img-src': './a.png', 'data-img-alt': 'Diagram' },
          './a.png'
        ),
      ]),
      'paragraph'
    ),
    '![Diagram](./a.png)'
  );

  // Direct text edit updates src while keeping alt
  assert.equal(
    htmlToMarkdown(
      blockOf([
        link(
          { href: './a.png', 'data-img-link': '1', 'data-img-src': './a.png', 'data-img-alt': 'Diagram' },
          './b.png'
        ),
      ]),
      'paragraph'
    ),
    '![Diagram](./b.png)'
  );

  // Updating href via link popover while keeping raw link text updates src and preserves alt
  assert.equal(
    htmlToMarkdown(
      blockOf([
        link(
          { href: './b.png', 'data-img-link': '1', 'data-img-src': './a.png', 'data-img-alt': 'Diagram' },
          './a.png'
        ),
      ]),
      'paragraph'
    ),
    '![Diagram](./b.png)'
  );

  // Updating both href and text updates both src and alt
  assert.equal(
    htmlToMarkdown(
      blockOf([
        link(
          {
            href: './b.png',
            'data-img-link': '1',
            'data-img-src': './a.png',
            'data-img-alt': 'Diagram',
            'data-img-html': '1',
            'data-img-width': '480',
          },
          'New Label'
        ),
      ]),
      'paragraph'
    ),
    '<img src="./b.png" alt="New Label" width="480">'
  );
});


