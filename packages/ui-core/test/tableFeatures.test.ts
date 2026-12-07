import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAutoTableColumnWidths,
  computeFitToWidthColumnWidths,
  parseTableConfigComment,
  serializeTableConfigComment,
  renderTableCellHtml,
  serializeTableCellHtml,
} from '../src/markdown/tableCells.ts';
import { escapeHtml, renderInlineMarkdown } from '../src/markdown/renderer.ts';
import { findNearestTableBorder, pruneBlankTableRows, resolveInsertTarget } from '../src/ui/tableEditor.ts';
import { openTableSpotlightDialog } from '../src/ui/tableSpotlight.ts';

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

test('computeAutoTableColumnWidths keeps short tables compact, preserves 1-row short cols, and wraps long cols', () => {
  assert.deepEqual(computeAutoTableColumnWidths([], [], 800), []);

  // Short table does not stretch to full 800px container width.
  const shortWidths = computeAutoTableColumnWidths(['ID', 'Status'], [['1', 'Open'], ['2', 'Done']], 800);
  assert.equal(shortWidths.length, 2);
  assert.ok(shortWidths[0] + shortWidths[1] < 240, `Expected compact width, got ${shortWidths.join('+')}`);

  // Wide container: long text stays on 1 line, never stretched past its content.
  const longText = 'This is a long specification description that should wrap cleanly inside narrow containers';
  const wideWidths = computeAutoTableColumnWidths(['ID', 'Notes'], [['A1', longText]], 1200);
  const oneLine = Math.ceil(longText.length * 7.8 + 30);
  assert.equal(wideWidths[1], oneLine, 'No 320px cap: column grows to one line');
  assert.ok(wideWidths[0] + wideWidths[1] < 1200, 'No extra white space');

  // Measured widths win over the character estimate.
  assert.deepEqual(computeAutoTableColumnWidths(['A', 'B'], [['x', 'y']], 900, { contentWidths: [120, 410] }), [
    120, 410,
  ]);

  // Too wide: short columns keep 1 line, long columns share the rest by length and fill the container.
  const shared = computeAutoTableColumnWidths(['A', 'B', 'C'], [['x', 'y', 'z']], 800, {
    contentWidths: [100, 900, 450],
  });
  assert.equal(shared[0], 100);
  assert.ok(shared[1] + shared[2] <= 700 && shared[1] + shared[2] >= 698);
  assert.ok(Math.abs(shared[1] / shared[2] - 2) < 0.02, 'Long columns wrap to about the same line count');

  const narrowWidths = computeAutoTableColumnWidths(
    ['ID', 'Owner', 'Description', 'Notes'],
    [['A1', 'Alex', longText, longText]],
    480
  );
  assert.ok(narrowWidths[0] < 90, 'Short ID column stays compact');
  assert.ok(narrowWidths[2] < 220 && narrowWidths[3] < 220, 'Long columns shrink to wrap');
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

test('openTableSpotlightDialog mounts native <dialog>, toggles editing toolbar, and guards cancel when requested', () => {
  const makeEl = (tag: string): any => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(ev: any) => void>>();
    const children: any[] = [];
    const el: any = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      open: false,
      isConnected: true,
      textContent: '',
      innerHTML: '',
      children,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      append: (...nodes: any[]) => {
        children.push(...nodes);
      },
      appendChild: (node: any) => {
        children.push(node);
        return node;
      },
      addEventListener: (ev: string, fn: (ev: any) => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      dispatchEvent: (ev: any) => {
        for (const fn of listeners.get(ev.type) ?? []) fn(ev);
      },
      showModal: () => {
        el.open = true;
      },
      close: () => {
        el.open = false;
      },
      remove: () => {
        el.isConnected = false;
      },
      focus: () => {},
    };
    return el;
  };

  const body = makeEl('body');
  const mockDoc: any = {
    body,
    documentElement: body,
    createElement: (tag: string) => makeEl(tag),
  };

  let allowCancel = false;
  let afterClosed = false;
  const handle = openTableSpotlightDialog(mockDoc, {
    title: 'API Contract',
    meta: '4 rows × 3 cols',
    onBeforeClose: (reason) => (reason === 'cancel' ? allowCancel : true),
    onAfterClose: () => {
      afterClosed = true;
    },
  });

  assert.equal(handle.dialog.tagName, 'DIALOG');
  assert.equal(handle.dialog.getAttribute('aria-labelledby'), 'sb-table-spotlight-title');
  assert.equal(handle.dialog.getAttribute('role'), null);
  assert.equal(handle.isOpen(), true);

  handle.setEditing(true);
  assert.equal(handle.toolbarHostEl.hidden, false);
  handle.setEditing(false);
  assert.equal(handle.toolbarHostEl.hidden, true);

  // Blocked cancel keeps dialog open
  let prevented = false;
  handle.dialog.dispatchEvent({ type: 'cancel', preventDefault: () => { prevented = true; } } as unknown as Event);
  assert.equal(prevented, true);
  assert.equal(handle.isOpen(), true);
  assert.equal(afterClosed, false);

  // Explicit close runs onAfterClose and removes dialog
  handle.close();
  assert.equal(handle.isOpen(), false);
  assert.equal(afterClosed, true);
});

test('resolveInsertTarget: columns only from the header row or above it, rows anywhere along the table', () => {
  const table = { left: 100, right: 400, top: 100, bottom: 200, headerBottom: 130 };
  const rowRects = [
    { top: 130, bottom: 165 },
    { top: 165, bottom: 200 },
  ];
  const colRects = [
    { left: 100, right: 250 },
    { left: 250, right: 400 },
  ];
  assert.deepEqual(resolveInsertTarget({ x: 252, y: 110 }, table, rowRects, colRects), { axis: 'col', index: 1, pos: 250 });
  // Above the table, in the strip where the + lives.
  assert.deepEqual(resolveInsertTarget({ x: 252, y: 88 }, table, rowRects, colRects), { axis: 'col', index: 1, pos: 250 });
  // Body cells keep the column border for resizing.
  assert.equal(resolveInsertTarget({ x: 252, y: 180 }, table, rowRects, colRects), null);
  assert.deepEqual(resolveInsertTarget({ x: 300, y: 166 }, table, rowRects, colRects), { axis: 'row', index: 1, pos: 165 });
  assert.equal(resolveInsertTarget({ x: 300, y: 148 }, table, rowRects, colRects), null);
  assert.equal(resolveInsertTarget({ x: 20, y: 166 }, table, rowRects, colRects), null);
});

test('pruneBlankTableRows removes completely blank rows on commit while keeping at least one row', () => {
  assert.deepEqual(
    pruneBlankTableRows([
      ['A', 'B'],
      ['', ''],
      ['  ', '\u00a0'],
      ['C', ''],
    ]),
    [
      ['A', 'B'],
      ['C', ''],
    ]
  );
  assert.deepEqual(
    pruneBlankTableRows([
      ['', ''],
      ['', ''],
    ]),
    [['', '']]
  );
  assert.deepEqual(pruneBlankTableRows([['', '']]), [['', '']]);
});
