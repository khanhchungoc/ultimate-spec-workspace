import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFitToWidthColumnWidths,
  parseTableConfigComment,
  serializeTableConfigComment,
  renderTableCellHtml,
  serializeTableCellHtml,
} from '../src/markdown/tableCells.ts';
import { escapeHtml, renderInlineMarkdown } from '../src/markdown/renderer.ts';
import { findNearestTableBorder } from '../src/ui/tableEditor.ts';

interface MockNode {
  nodeType: number;
  textContent?: string;
  tagName?: string;
  childNodes?: MockNode[];
  attrs?: Record<string, string>;
  getAttribute?: (name: string) => string | null;
}

function textNode(text: string): MockNode {
  return { nodeType: 3, textContent: text };
}

function elem(
  tagName: string,
  children: MockNode[] = [],
  attrs: Record<string, string> = {}
): MockNode {
  return {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    childNodes: children,
    attrs,
    getAttribute: (name: string) => (name in attrs ? attrs[name] : null),
  };
}

/**
 * Lightweight JSDOM-free HTML fragment parser for testing cell round-tripping
 * across the tags produced by renderTableCellHtml / contenteditable.
 */
function parseMockCellHtml(html: string): HTMLElement {
  const root = elem('div', []);
  const stack: MockNode[] = [root];
  const tokenRe = /(<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>)|([^<]+)/g;
  const voidTags = new Set(['br', 'img', 'hr', 'input']);

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    const [, tagToken, textToken] = match;
    if (textToken !== undefined) {
      const decoded = textToken
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
      stack[stack.length - 1].childNodes!.push(textNode(decoded));
      continue;
    }

    if (tagToken.startsWith('</')) {
      const closeTag = tagToken.slice(2, -1).trim().toLowerCase();
      while (stack.length > 1) {
        const top = stack.pop()!;
        if (top.tagName?.toLowerCase() === closeTag) break;
      }
      continue;
    }

    const inner = tagToken.slice(1, -1).trim();
    const selfClosing = inner.endsWith('/');
    const cleaned = selfClosing ? inner.slice(0, -1).trim() : inner;
    const spaceIdx = cleaned.search(/\s/);
    const tag = (spaceIdx === -1 ? cleaned : cleaned.slice(0, spaceIdx)).toLowerCase();
    const attrStr = spaceIdx === -1 ? '' : cleaned.slice(spaceIdx + 1);
    const attrs: Record<string, string> = {};
    const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrStr)) !== null) {
      attrs[attrMatch[1]] = attrMatch[2];
    }

    const node = elem(tag, [], attrs);
    stack[stack.length - 1].childNodes!.push(node);
    if (!selfClosing && !voidTags.has(tag)) {
      stack.push(node);
    }
  }

  return root as unknown as HTMLElement;
}

function mockInlineSerializer(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as unknown as MockNode;
  const tag = (el.tagName ?? '').toLowerCase();
  if (tag === 'br') return '<br>';
  const inner = (el.childNodes ?? [])
    .map((c) => mockInlineSerializer(c as unknown as Node))
    .join('');
  switch (tag) {
    case 'strong':
    case 'b':
      return inner ? `**${inner}**` : '';
    case 'em':
    case 'i':
      return inner ? `*${inner}*` : '';
    case 'u':
      return inner ? `<u>${inner}</u>` : '';
    case 'del':
    case 's':
      return inner ? `~~${inner}~~` : '';
    case 'code':
      return inner ? `\`${inner}\`` : '';
    case 'a': {
      const href = el.getAttribute?.('href') ?? '';
      return `[${inner || href}](${href})`;
    }
    default:
      return inner;
  }
}

test('parseTableConfigComment parses freeze and widths in any order and validates bounds', () => {
  assert.deepEqual(
    parseTableConfigComment('<!-- table-config: freeze=2 widths=180,260,320 -->'),
    { freezeCols: 2, colWidths: [180, 260, 320] }
  );

  assert.deepEqual(
    parseTableConfigComment('<!-- table-config: widths=180,260 freeze=3 -->'),
    { freezeCols: 3, colWidths: [180, 260] }
  );

  assert.deepEqual(parseTableConfigComment('<!-- table-config: freeze=2 -->'), {
    freezeCols: 2,
  });

  assert.deepEqual(parseTableConfigComment('<!-- table-config: widths=30,140 -->'), {
    colWidths: [60, 140],
  });

  assert.deepEqual(parseTableConfigComment('<!-- table-config: freeze=0 -->'), {
    freezeCols: 1,
  });

  assert.equal(parseTableConfigComment('<!-- @comment[open]: id=c1 Check -->'), null);
  assert.equal(parseTableConfigComment('<!-- regular comment -->'), null);
  assert.equal(parseTableConfigComment('not a comment'), null);
});

test('serializeTableConfigComment omits default-only configs and formats non-default settings', () => {
  assert.equal(serializeTableConfigComment({}), '');
  assert.equal(serializeTableConfigComment({ freezeCols: 1 }), '');
  assert.equal(serializeTableConfigComment({ freezeCols: 1, colWidths: [] }), '');

  assert.equal(
    serializeTableConfigComment({ freezeCols: 2 }),
    '<!-- table-config: freeze=2 -->'
  );

  // Widths are personal (user settings); the serializer never writes them.
  assert.equal(serializeTableConfigComment({ colWidths: [180.4, 260.6] }), '');
  assert.equal(serializeTableConfigComment({ freezeCols: 1, colWidths: [180, 260] }), '');
  assert.equal(
    serializeTableConfigComment({ freezeCols: 2, freezeRows: 3, colWidths: [180, 260, 320] }),
    '<!-- table-config: freeze=2 rows=3 -->'
  );
  assert.equal(serializeTableConfigComment({ freezeRows: 4 }), '<!-- table-config: rows=4 -->');

  // Legacy files with widths= are still read.
  assert.deepEqual(parseTableConfigComment('<!-- table-config: freeze=2 widths=150,250 -->'), {
    freezeCols: 2,
    colWidths: [150, 250],
  });
});

test('renderTableCellHtml renders bullet lists, numbered lists, mixed prose, and escapes XSS', () => {
  assert.equal(renderTableCellHtml('', renderInlineMarkdown), '');
  assert.equal(
    renderTableCellHtml('Line 1<br/>Line 2\nLine 3', renderInlineMarkdown),
    'Line 1<br>Line 2<br>Line 3'
  );

  assert.equal(
    renderTableCellHtml('- **Alpha**\n* `Beta`', renderInlineMarkdown),
    '<ul><li><strong>Alpha</strong></li><li data-bullet="*"><code>Beta</code></li></ul>'
  );

  assert.equal(
    renderTableCellHtml('1. First<br>2. Second', renderInlineMarkdown),
    '<ol><li>First</li><li>Second</li></ol>'
  );

  assert.equal(
    renderTableCellHtml('Intro:<br>- Item A<br>- Item B<br>Outro', renderInlineMarkdown),
    'Intro:<ul><li>Item A</li><li>Item B</li></ul>Outro'
  );

  assert.equal(
    renderTableCellHtml(
      '<script>alert(1)</script><br>- <img src=x onerror=alert(1)>',
      (t) => escapeHtml(t)
    ),
    '&lt;script&gt;alert(1)&lt;/script&gt;<ul><li>&lt;img src=x onerror=alert(1)&gt;</li></ul>'
  );
});

test('serializeTableCellHtml round-trips renderTableCellHtml output losslessly without raw newlines', () => {
  const cases = [
    'Plain text',
    'Line 1<br>Line 2',
    'Hello **bold** and `code`<br>[spec](https://example.com)',
    '- First<br>- **Second**',
    '* First<br>* **Second**',
    '1. Step one<br>2. Step two',
    'Intro:<br>- Bullet A<br>- Bullet B<br>Outro',
    '- Bullet A<br>- Bullet B<br>1. Num 1<br>2. Num 2',
    '1. Parent step<br>   - Child bullet A<br>     - Grandchild bullet<br>   - Child bullet B<br>2. Next step',
    '- Level 1<br>  - Level 2<br>    - Level 3',
    'Intro:<br><br>- Bullet A',
    '- Bullet A<br><br>Outro',
    '- Bullet A<br><br>- Bullet B',
  ];

  for (const md of cases) {
    const html = renderTableCellHtml(md, renderInlineMarkdown);
    const mockEl = parseMockCellHtml(html);
    const roundTripped = serializeTableCellHtml(mockEl, mockInlineSerializer);
    assert.equal(roundTripped, md);
    assert.equal(roundTripped.includes('\n'), false);
  }

  const twoSpaceInCell = renderTableCellHtml(
    '1. Step<br>  - Sub A<br>    - Sub B<br>2. Done',
    renderInlineMarkdown
  );
  assert.equal(
    twoSpaceInCell,
    '<ol><li>Step<ul><li>Sub A<ul><li>Sub B</li></ul></li></ul></li><li>Done</li></ol>'
  );
});

test('serializeTableCellHtml handles <p>, <div>, sentinel <br> in <li>, and raw newlines cleanly', () => {
  const divCell = elem('div', [
    elem('div', [textNode('Line 1')]),
    elem('div', [elem('br')]),
    elem('div', [elem('strong', [textNode('Line 2')])]),
  ]) as unknown as HTMLElement;
  assert.equal(serializeTableCellHtml(divCell, mockInlineSerializer), 'Line 1<br><br>**Line 2**');

  const pCell = elem('div', [
    elem('p', [textNode('First')]),
    elem('ul', [
      elem('li', [textNode('Alpha'), elem('br')]),
      elem('li', [textNode('Beta')]),
    ]),
  ]) as unknown as HTMLElement;
  assert.equal(serializeTableCellHtml(pCell, mockInlineSerializer), 'First<br>- Alpha<br>- Beta');

  const rawNewlineCell = elem('div', [textNode('Line A\nLine B')]) as unknown as HTMLElement;
  const serialized = serializeTableCellHtml(rawNewlineCell, mockInlineSerializer);
  assert.equal(serialized, 'Line A<br>Line B');
  assert.equal(serialized.includes('\n'), false);
});

test('computeFitToWidthColumnWidths scales columns proportionally to container width', () => {
  assert.deepEqual(computeFitToWidthColumnWidths([], 800), []);
  assert.deepEqual(computeFitToWidthColumnWidths([300, 600, 300], 800), [200, 400, 200]);

  const narrowSum = computeFitToWidthColumnWidths([100, 200], 600);
  assert.equal(narrowSum.reduce((a, b) => a + b, 0), 600);
  assert.deepEqual(narrowSum, [200, 400]);

  const clamped = computeFitToWidthColumnWidths([40, 800, 400], 620, 40);
  assert.equal(clamped[0], 40);
  assert.equal(clamped.reduce((a, b) => a + b, 0), 620);

  const manyCols = computeFitToWidthColumnWidths(new Array(10).fill(150), 300, 40);
  assert.equal(manyCols.length, 10);
  assert.equal(manyCols.reduce((a, b) => a + b, 0), 300);
});

test('findNearestTableBorder detects row and column borders within threshold', () => {
  const rowRects = [
    { top: 100, bottom: 140 },
    { top: 140, bottom: 180 },
  ];
  const colRects = [
    { left: 50, right: 150 },
    { left: 150, right: 250 },
  ];

  // Row borders: top (0), between (1), bottom (2)
  assert.deepEqual(findNearestTableBorder({ x: 100, y: 103 }, rowRects, colRects), {
    axis: 'row',
    index: 0,
    pos: 100,
  });
  assert.deepEqual(findNearestTableBorder({ x: 100, y: 138 }, rowRects, colRects), {
    axis: 'row',
    index: 1,
    pos: 140,
  });
  assert.deepEqual(findNearestTableBorder({ x: 100, y: 185 }, rowRects, colRects), {
    axis: 'row',
    index: 2,
    pos: 180,
  });

  // Column borders: left (0), between (1), right (2)
  assert.deepEqual(findNearestTableBorder({ x: 54, y: 120 }, rowRects, colRects), {
    axis: 'col',
    index: 0,
    pos: 50,
  });
  assert.deepEqual(findNearestTableBorder({ x: 147, y: 120 }, rowRects, colRects), {
    axis: 'col',
    index: 1,
    pos: 150,
  });
  assert.deepEqual(findNearestTableBorder({ x: 256, y: 120 }, rowRects, colRects), {
    axis: 'col',
    index: 2,
    pos: 250,
  });

  // Picks closest axis near an intersection
  assert.deepEqual(findNearestTableBorder({ x: 148, y: 135 }, rowRects, colRects), {
    axis: 'col',
    index: 1,
    pos: 150,
  });

  // Outside threshold returns null
  assert.equal(findNearestTableBorder({ x: 100, y: 120 }, rowRects, colRects), null);
  assert.equal(findNearestTableBorder({ x: 100, y: 111 }, rowRects, colRects, 10), null);
  assert.deepEqual(findNearestTableBorder({ x: 100, y: 110 }, rowRects, colRects, 10), {
    axis: 'row',
    index: 0,
    pos: 100,
  });

  // Empty rects
  assert.equal(findNearestTableBorder({ x: 100, y: 100 }, [], []), null);
});
