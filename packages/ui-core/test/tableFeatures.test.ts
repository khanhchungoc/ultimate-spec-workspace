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
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { inlineNodeToMarkdown } from '../src/markdown/richSerializer.ts';
import { mountTableEditor, pruneBlankTableRows } from '../src/ui/tableEditor.ts';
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

test('renderTableCellHtml renders safe inline <img> tags inside table cells, blocks XSS, and preserves original attributes on round-trip', () => {
  const cellMd =
    'Confirm channels.<br><br><img src="diagram-snippets/start-event.png" alt="Diagram snippet: Start Shop Website" width="560">';
  const rendered = renderTableCellHtml(cellMd, renderInlineMarkdown);
  assert.equal(
    rendered,
    'Confirm channels.<br><br><img src="diagram-snippets/start-event.png" alt="Diagram snippet: Start Shop Website" width="560" class="spec-inline-img" loading="lazy" data-raw-src="diagram-snippets/start-event.png" data-img-html="1" />'
  );

  // Unsafe schemes stay escaped and event handlers are never emitted.
  const xss = renderTableCellHtml(
    '<img src="javascript:alert(1)" onerror="alert(2)">',
    renderInlineMarkdown
  );
  assert.ok(!xss.includes('<img'));
  assert.ok(!xss.includes('onerror="alert'));

  // Inline <img> inside backtick code spans stays literal code.
  const codeSpan = renderTableCellHtml(
    'Use `<img src="a.png">` in HTML',
    renderInlineMarkdown
  );
  assert.equal(codeSpan, 'Use <code>&lt;img src=&quot;a.png&quot;&gt;</code> in HTML');

  // Round-trip via inlineNodeToMarkdown preserves relative data-raw-src even after blob URL hydration.
  const hydratedImg = elem('img', [], {
    src: 'blob:http://localhost/hydrated-123',
    alt: 'Diagram snippet: Start Shop Website',
    width: '560',
    'data-raw-src': 'diagram-snippets/start-event.png',
    'data-img-html': '1',
  });
  assert.equal(
    inlineNodeToMarkdown(hydratedImg as unknown as Node),
    '<img src="diagram-snippets/start-event.png" alt="Diagram snippet: Start Shop Website" width="560">'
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

  // When some medium columns clamp to wrapFloorWidth and total floors fit, wider columns absorb the rest without overflow.
  const floorClamped = computeAutoTableColumnWidths(['A', 'B', 'C', 'D'], [['w', 'x', 'y', 'z']], 600, {
    contentWidths: [160, 160, 160, 900],
  });
  assert.deepEqual(floorClamped, [140, 140, 140, 180]);
  assert.ok(floorClamped.reduce((a, b) => a + b, 0) <= 600);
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
  assert.equal(handle.dialog.getAttribute('closedby'), 'any');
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

test('openTableSpotlightDialog closes on click outside the table and ignores clicks or drags starting inside the table', () => {
  const makeEl = (tag: string): any => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(ev: any) => void>>();
    const children: any[] = [];
    const el: any = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      open: false,
      isConnected: true,
      textContent: '',
      innerHTML: '',
      children,
      parentElement: null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      closest: (selector: string) => {
        const classes = selector.split(',').map((s) => s.trim().replace(/^\./, ''));
        let cur: any = el;
        while (cur) {
          const curClasses = String(cur.className || '').split(/\s+/);
          if (classes.some((c) => curClasses.includes(c))) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      append: (...nodes: any[]) => {
        for (const n of nodes) {
          n.parentElement = el;
          children.push(n);
        }
      },
      appendChild: (node: any) => {
        node.parentElement = el;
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

  const handle = openTableSpotlightDialog(mockDoc, {
    title: 'Matrix',
    meta: '2 rows × 2 cols',
  });

  const tableWrap = makeEl('div');
  tableWrap.className = 'spec-table-wrap';
  const cell = makeEl('td');
  tableWrap.appendChild(cell);
  handle.bodyEl.appendChild(tableWrap);

  // Clicking inside the table keeps spotlight open.
  handle.dialog.dispatchEvent({ type: 'pointerdown', target: cell } as unknown as Event);
  handle.dialog.dispatchEvent({ type: 'click', target: cell } as unknown as Event);
  assert.equal(handle.isOpen(), true);

  // Dragging from inside the table and releasing outside keeps spotlight open.
  handle.dialog.dispatchEvent({ type: 'pointerdown', target: cell } as unknown as Event);
  handle.dialog.dispatchEvent({ type: 'click', target: handle.dialog } as unknown as Event);
  assert.equal(handle.isOpen(), true);

  // Clicking on transparent padding outside the table closes spotlight.
  handle.dialog.dispatchEvent({ type: 'pointerdown', target: handle.bodyEl } as unknown as Event);
  handle.dialog.dispatchEvent({ type: 'click', target: handle.bodyEl } as unknown as Event);
  assert.equal(handle.isOpen(), false);

  // Clicking directly on the dialog backdrop closes spotlight.
  const handle2 = openTableSpotlightDialog(mockDoc, {
    title: 'Matrix 2',
    meta: '2 rows × 2 cols',
  });
  handle2.dialog.dispatchEvent({ type: 'pointerdown', target: handle2.dialog } as unknown as Event);
  handle2.dialog.dispatchEvent({ type: 'click', target: handle2.dialog } as unknown as Event);
  assert.equal(handle2.isOpen(), false);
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

class MiniNode {
  nodeType: number;
  tagName: string;
  textContentValue = '';
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  disabled = false;
  tabIndex = 0;
  type = '';
  title = '';
  checked = false;
  value = '';
  clientWidth = 800;
  offsetWidth = 140;
  offsetHeight = 24;
  contentEditable = 'inherit';
  listeners = new Map<string, Array<{ fn: (e: any) => void; capture: boolean }>>();
  ownerDocument: MiniDoc;
  private classes = new Set<string>();

  constructor(nodeType: number, tagName: string, ownerDocument: MiniDoc) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
  }

  get data(): string {
    return this.textContentValue;
  }

  set data(v: string) {
    this.textContentValue = v;
  }

  get parentElement(): MiniNode | null {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get children(): MiniNode[] {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }

  get firstElementChild(): MiniNode | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): MiniNode | null {
    const ch = this.children;
    return ch[ch.length - 1] ?? null;
  }

  get previousSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
  }

  get nextSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx < this.parentNode.childNodes.length - 1
      ? this.parentNode.childNodes[idx + 1]
      : null;
  }

  get isConnected(): boolean {
    let cur: MiniNode | null = this;
    while (cur) {
      if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }

  classList = {
    add: (...names: string[]) => names.forEach((n) => this.classes.add(n)),
    remove: (...names: string[]) => names.forEach((n) => this.classes.delete(n)),
    toggle: (name: string, force?: boolean) => {
      const next = force ?? !this.classes.has(name);
      if (next) this.classes.add(name);
      else this.classes.delete(name);
      return next;
    },
    contains: (name: string) => this.classes.has(name),
  };

  get textContent(): string {
    if (this.nodeType === 3) return this.textContentValue;
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(v: string) {
    if (this.nodeType === 3) {
      this.textContentValue = String(v ?? '');
      return;
    }
    this.childNodes = [];
    if (v) {
      this.appendChild(this.ownerDocument.createTextNode(v));
    }
  }

  get innerHTML(): string {
    if (this.nodeType === 3) return this.textContentValue;
    const voidTags = new Set(['br', 'img', 'hr', 'input', 'col']);
    return this.childNodes
      .map((c) => {
        if (c.nodeType === 3) return c.textContentValue;
        const tag = c.tagName.toLowerCase();
        if (voidTags.has(tag)) return `<${tag}>`;
        return `<${tag}>${c.innerHTML}</${tag}>`;
      })
      .join('');
  }

  set innerHTML(html: string) {
    this.childNodes = [];
    if (!html) return;
    const stack: MiniNode[] = [this];
    const tokenRe = /(<\/?[a-zA-Z0-9-]+(?:\s+[^>]*)?>)|([^<]+)/g;
    const voidTags = new Set(['br', 'img', 'hr', 'input', 'circle', 'path', 'rect']);
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(html)) !== null) {
      const [, tagToken, textToken] = m;
      const top = stack[stack.length - 1];
      if (textToken !== undefined) {
        const decoded = textToken
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&');
        top.appendChild(this.ownerDocument.createTextNode(decoded));
        continue;
      }
      if (tagToken.startsWith('</')) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const selfClosing = tagToken.endsWith('/>');
      const inner = tagToken.slice(1, selfClosing ? -2 : -1).trim();
      const spaceIdx = inner.search(/\s/);
      const tagName = (spaceIdx === -1 ? inner : inner.slice(0, spaceIdx)).toLowerCase();
      const attrPart = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
      const el = this.ownerDocument.createElement(tagName);
      const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)"|='([^']*)')?/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrPart)) !== null) {
        const key = am[1];
        const val = am[2] ?? am[3] ?? '';
        el.setAttribute(key, val);
      }
      top.appendChild(el);
      if (!selfClosing && !voidTags.has(tagName)) {
        stack.push(el);
      }
    }
  }

  getAttribute(name: string): string | null {
    if (name === 'class') return this.className || null;
    if (name === 'type' && this.type) return this.type;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      if (camel in this.dataset) return this.dataset[camel];
    }
    return name in this.attrs ? this.attrs[name] : null;
  }

  setAttribute(name: string, val: string): void {
    this.attrs[name] = val;
    if (name === 'class') this.className = val;
    if (name === 'type') this.type = val;
    if (name === 'disabled') this.disabled = true;
    if (name === 'contenteditable') this.contentEditable = val;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = val;
    }
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
    if (name === 'disabled') this.disabled = false;
    if (name === 'contenteditable') this.contentEditable = 'inherit';
  }

  append(...nodes: Array<MiniNode | string>): void {
    for (const n of nodes) {
      this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n);
    }
  }

  prepend(...nodes: Array<MiniNode | string>): void {
    const first = this.childNodes[0] ?? null;
    for (const n of nodes) {
      this.insertBefore(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n, first);
    }
  }

  appendChild(child: MiniNode): MiniNode {
    if (child.nodeType === 11) {
      for (const k of [...child.childNodes]) this.appendChild(k);
      return child;
    }
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child: MiniNode, ref: MiniNode | null): MiniNode {
    if (!ref) return this.appendChild(child);
    if (child.nodeType === 11) {
      for (const k of [...child.childNodes]) this.insertBefore(k, ref);
      return child;
    }
    child.parentNode?.removeChild(child);
    const idx = this.childNodes.indexOf(ref);
    child.parentNode = this;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild(child: MiniNode): MiniNode {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  contains(other: MiniNode | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const s = part.trim();
      if (!s) return false;
      if (s.includes(' ')) {
        const parts = s.trim().split(/\s+/);
        if (!this.matches(parts[parts.length - 1])) return false;
        let cur: MiniNode | null = this.parentElement;
        for (let i = parts.length - 2; i >= 0; i--) {
          while (cur && !cur.matches(parts[i])) {
            cur = cur.parentElement;
          }
          if (!cur) return false;
          cur = cur.parentElement;
        }
        return true;
      }
      if (s === 'button:not([type="submit"])') return this.tagName === 'BUTTON' && this.type !== 'submit';
      let rest = s;
      const tagMatch = rest.match(/^([a-zA-Z0-9-]+)/);
      if (tagMatch) {
        if (this.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
        rest = rest.slice(tagMatch[1].length);
      }
      const tokenRe = /(\.[a-zA-Z0-9_-]+|#[a-zA-Z0-9_-]+|\[[a-zA-Z0-9_-]+(?:="[^"]*")?\])/g;
      let tm: RegExpExecArray | null;
      while ((tm = tokenRe.exec(rest)) !== null) {
        const tok = tm[1];
        if (tok.startsWith('.')) {
          if (!this.classes.has(tok.slice(1))) return false;
        } else if (tok.startsWith('#')) {
          if (this.attrs.id !== tok.slice(1)) return false;
        } else {
          const am = tok.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
          if (!am) return false;
          const actual = this.getAttribute(am[1]);
          if (am[2] === undefined ? actual === null : actual !== am[2]) return false;
        }
      }
      return true;
    });
  }

  closest(selector: string): MiniNode | null {
    let cur: MiniNode | null = this;
    while (cur) {
      if (cur.nodeType === 1 && cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): MiniNode[] {
    const out: MiniNode[] = [];
    const walk = (n: MiniNode) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 1) {
          if (c.matches(selector)) out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): MiniNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type: string, fn: (e: any) => void, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture: Boolean(capture) });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (e: any) => void, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item.fn !== fn || item.capture !== Boolean(capture))
    );
  }

  dispatchEvent(ev: any): boolean {
    ev.target ??= this;
    const path: MiniNode[] = [];
    let cur: MiniNode | null = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    for (const node of [...path].reverse()) {
      for (const l of node.listeners.get(ev.type) ?? []) {
        if (l.capture && !ev._stopped) {
          ev.currentTarget = node;
          l.fn(ev);
        }
      }
    }
    for (const node of path) {
      for (const l of node.listeners.get(ev.type) ?? []) {
        if (!l.capture && !ev._stopped) {
          ev.currentTarget = node;
          l.fn(ev);
        }
      }
      if (ev._stopped) break;
    }
    return !ev.defaultPrevented;
  }

  click(): void {
    this.dispatchEvent(makeEvent('click', { button: 0 }));
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  getBoundingClientRect() {
    if (this.tagName === 'THEAD') {
      return { top: 100, bottom: 130, left: 100, right: 520, width: 420, height: 30 };
    }
    if (this.tagName === 'TR') {
      if (this.parentElement?.tagName === 'THEAD') {
        return { top: 100, bottom: 130, left: 100, right: 520, width: 420, height: 30 };
      }
      const r = Number(this.dataset.rowIdx ?? 0);
      const top = 130 + r * 30;
      return { top, bottom: top + 30, left: 100, right: 520, width: 420, height: 30 };
    }
    if (this.tagName === 'TH') {
      const c = Number(this.dataset.colIdx ?? 0);
      const left = 100 + c * 140;
      return { top: 100, bottom: 130, left, right: left + 140, width: 140, height: 30 };
    }
    if (this.tagName === 'TD') {
      const c = Number(this.dataset.colIdx ?? 0);
      const r = Number(this.parentElement?.dataset.rowIdx ?? 0);
      const left = 100 + c * 140;
      const top = 130 + r * 30;
      return { top, bottom: top + 30, left, right: left + 140, width: 140, height: 30 };
    }
    if (this.tagName === 'TABLE') {
      const rows = this.querySelectorAll('tbody tr').length;
      const cols = Math.max(1, this.querySelectorAll('thead th').length);
      const height = 30 + rows * 30;
      const width = cols * 140;
      return { top: 100, bottom: 100 + height, left: 100, right: 100 + width, width, height };
    }
    return { top: 100, bottom: 250, left: 100, right: 520, width: 420, height: 150 };
  }

  scrollIntoView(): void {}
}

class MiniRange {
  startContainer: MiniNode;
  startOffset: number;
  endContainer: MiniNode;
  endOffset: number;

  constructor(doc: MiniDoc) {
    this.startContainer = doc.body;
    this.startOffset = 0;
    this.endContainer = doc.body;
    this.endOffset = 0;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): MiniNode {
    let cur: MiniNode | null = this.startContainer;
    while (cur) {
      if (cur.contains(this.endContainer)) return cur;
      cur = cur.parentNode;
    }
    return this.startContainer;
  }

  setStart(node: MiniNode, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: MiniNode, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartAfter(node: MiniNode): void {
    const p = node.parentNode!;
    this.setStart(p, p.childNodes.indexOf(node) + 1);
  }

  selectNodeContents(node: MiniNode): void {
    this.startContainer = node;
    this.startOffset = 0;
    this.endContainer = node;
    this.endOffset = node.nodeType === 3 ? node.textContent.length : node.childNodes.length;
  }

  collapse(toStart = false): void {
    if (toStart) {
      this.endContainer = this.startContainer;
      this.endOffset = this.startOffset;
    } else {
      this.startContainer = this.endContainer;
      this.startOffset = this.endOffset;
    }
  }

  cloneRange(): MiniRange {
    const r = new MiniRange(this.startContainer.ownerDocument);
    r.startContainer = this.startContainer;
    r.startOffset = this.startOffset;
    r.endContainer = this.endContainer;
    r.endOffset = this.endOffset;
    return r;
  }

  deleteContents(): void {
    if (this.collapsed) return;
    if (this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      const full = this.startContainer.textContent;
      this.startContainer.textContent = full.slice(0, this.startOffset) + full.slice(this.endOffset);
      this.endOffset = this.startOffset;
    } else if (this.startContainer === this.endContainer && this.startContainer.nodeType === 1) {
      const removed = this.startContainer.childNodes.splice(this.startOffset, this.endOffset - this.startOffset);
      for (const n of removed) n.parentNode = null;
      this.endOffset = this.startOffset;
    }
  }

  insertNode(node: MiniNode): void {
    if (this.startContainer.nodeType === 3) {
      const parent = this.startContainer.parentNode!;
      const text = this.startContainer.textContent;
      const before = this.startContainer.ownerDocument.createTextNode(text.slice(0, this.startOffset));
      const after = this.startContainer.ownerDocument.createTextNode(text.slice(this.startOffset));
      parent.insertBefore(before, this.startContainer);
      parent.insertBefore(node, this.startContainer);
      parent.insertBefore(after, this.startContainer);
      parent.removeChild(this.startContainer);
    } else {
      this.startContainer.insertBefore(node, this.startContainer.childNodes[this.startOffset] ?? null);
    }
  }

  toString(): string {
    if (this.collapsed) return '';
    if (this.startContainer === this.endContainer && this.startContainer.nodeType === 3) {
      return this.startContainer.textContent.slice(this.startOffset, this.endOffset);
    }
    return '';
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 120, left: 100, right: 160, width: 60, height: 20 };
  }
}

class MiniDoc {
  documentElement: MiniNode;
  body: MiniNode;
  activeElement: MiniNode | null = null;

  constructor() {
    this.documentElement = new MiniNode(1, 'HTML', this);
    this.body = new MiniNode(1, 'BODY', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MiniNode {
    return new MiniNode(1, tag.toUpperCase(), this);
  }

  createTextNode(text: string): MiniNode {
    const n = new MiniNode(3, '#text', this);
    n.textContentValue = text;
    return n;
  }

  createDocumentFragment(): MiniNode {
    return new MiniNode(11, '#fragment', this);
  }

  createRange(): MiniRange {
    return new MiniRange(this);
  }

  createTreeWalker(root: MiniNode, whatToShow = 4) {
    const nodes: MiniNode[] = [];
    const walk = (n: MiniNode) => {
      for (const c of n.childNodes) {
        if ((whatToShow === 4 && c.nodeType === 3) || (whatToShow === 1 && c.nodeType === 1)) {
          nodes.push(c);
        }
        walk(c);
      }
    };
    walk(root);
    let idx = 0;
    return {
      nextNode: () => (idx < nodes.length ? nodes[idx++] : null),
    };
  }

  querySelectorAll(sel: string): MiniNode[] {
    return this.body.querySelectorAll(sel);
  }

  querySelector(sel: string): MiniNode | null {
    return this.body.querySelector(sel);
  }

  addEventListener(type: string, fn: (e: any) => void, capture = false): void {
    this.documentElement.addEventListener(type, fn, capture);
  }

  removeEventListener(type: string, fn: (e: any) => void, capture = false): void {
    this.documentElement.removeEventListener(type, fn, capture);
  }

  dispatchEvent(ev: any): boolean {
    return this.documentElement.dispatchEvent(ev);
  }
}

function makeEvent(type: string, props: Record<string, any> = {}) {
  const ev: any = {
    type,
    defaultPrevented: false,
    _stopped: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
    stopPropagation() {
      ev._stopped = true;
    },
    ...props,
  };
  return ev;
}

function withMiniDom<T>(fn: (doc: MiniDoc, sel: any) => T): T {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = (globalThis as any).Element;
  const prevNode = (globalThis as any).Node;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevGetComputedStyle = (globalThis as any).getComputedStyle;

  const doc = new MiniDoc();
  const selState: any = {
    range: null as MiniRange | null,
    get rangeCount() {
      return selState.range ? 1 : 0;
    },
    get isCollapsed() {
      return !selState.range || selState.range.collapsed;
    },
    get anchorNode() {
      return selState.range?.startContainer ?? null;
    },
    get anchorOffset() {
      return selState.range?.startOffset ?? 0;
    },
    removeAllRanges() {
      selState.range = null;
    },
    addRange(r: MiniRange) {
      selState.range = r;
    },
    getRangeAt() {
      return selState.range;
    },
  };

  (globalThis as any).document = doc;
  (globalThis as any).Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  (globalThis as any).Element = MiniNode;
  (globalThis as any).window = {
    innerWidth: 1024,
    innerHeight: 768,
    getSelection: () => selState,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  };
  (globalThis as any).cancelAnimationFrame = () => {};
  (globalThis as any).getComputedStyle = () => ({ direction: 'ltr' });

  try {
    return fn(doc, selState);
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).Element = prevElement;
    (globalThis as any).Node = prevNode;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    (globalThis as any).getComputedStyle = prevGetComputedStyle;
  }
}

function mountTestTable(
  doc: MiniDoc,
  md: string,
  options: {
    initialCell?: { row: number; col: number };
    onSave?: (savedMd: string) => void;
    onCancel?: () => void;
    onCopyTsv?: (tsv: string, label: string) => void;
    onDelete?: () => void;
  } = {}
) {
  const blockEl = doc.createElement('div');
  doc.body.appendChild(blockEl);
  const block = parseSpecBlocks(md)[0];
  const handle = mountTableEditor(
    blockEl as any,
    block,
    {
      onSave: options.onSave ?? (() => {}),
      onCancel: options.onCancel ?? (() => {}),
      onCopyTsv: options.onCopyTsv ?? (() => {}),
      ...(options.onDelete ? { onDelete: options.onDelete } : {}),
    },
    options.initialCell
  );
  const gridWrap = blockEl.querySelector('.sb-table-grid-wrap')!;
  const rowHandleBtn = blockEl.querySelector('.sb-row-handle-btn')!;
  const colHandleBtn = blockEl.querySelector('.sb-col-handle-btn')!;
  const ctxMenu = blockEl.querySelector('.sb-table-ctx-menu')!;
  const cellAt = (row: number, col: number) =>
    blockEl.querySelector(`.sb-cell-editable[data-row="${row - 1}"][data-col="${col}"]`)!;
  const readGrid = () => {
    const heads = blockEl
      .querySelectorAll('thead th .sb-cell-editable')
      .map((el) => serializeTableCellHtml(el as any, inlineNodeToMarkdown));
    const body = blockEl.querySelectorAll('tbody tr').map((tr) =>
      tr
        .querySelectorAll('td .sb-cell-editable')
        .map((el) => serializeTableCellHtml(el as any, inlineNodeToMarkdown))
    );
    return { headers: heads, rows: body };
  };
  return { blockEl, gridWrap, rowHandleBtn, colHandleBtn, ctxMenu, cellAt, readGrid, handle };
}

function clickCellToEdit(doc: MiniDoc, cell: MiniNode) {
  cell.dispatchEvent(makeEvent('mousedown', { button: 0, clientX: 170, clientY: 145 }));
  doc.dispatchEvent(makeEvent('mouseup', { button: 0, clientX: 170, clientY: 145 }));
}

function dragSelectCells(doc: MiniDoc, fromCell: MiniNode, toCell: MiniNode) {
  fromCell.dispatchEvent(makeEvent('mousedown', { button: 0, clientX: 170, clientY: 145 }));
  doc.dispatchEvent(makeEvent('mousemove', { target: toCell, clientX: 310, clientY: 175 }));
  doc.dispatchEvent(makeEvent('mouseup', { button: 0, clientX: 310, clientY: 175 }));
}

function hoverCell(cell: MiniNode, row: number, col: number) {
  cell.dispatchEvent(
    makeEvent('mousemove', {
      clientX: 170 + col * 140,
      clientY: 115 + row * 30,
    })
  );
}

function keyEv(key: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}) {
  return makeEvent('keydown', {
    key,
    ctrlKey: Boolean(mods.ctrlKey),
    shiftKey: Boolean(mods.shiftKey),
    altKey: Boolean(mods.altKey),
    metaKey: Boolean(mods.metaKey),
  });
}

test('table controls: header row handle enables at -1, deleting header promotes body row 0, and Insert Above shifts header down', () => {
  withMiniDom((doc) => {
    const saved: string[] = [];
    const t = mountTestTable(doc, '| H1 | H2 |\n| :--- | :--- |\n| R0A | R0B |\n| R1A | R1B |', {
      onSave: (md) => saved.push(md),
    });

    // Hovering header row enables row handle at -1
    hoverCell(t.cellAt(0, 0), 0, 0);
    assert.equal(t.rowHandleBtn.style.display, 'inline-flex');
    assert.equal(t.rowHandleBtn.classList.contains('visible'), true);

    // Clicking row handle selects thead tr and opens menu
    t.rowHandleBtn.click();
    assert.equal(t.blockEl.querySelector('thead tr')!.classList.contains('sb-table-row-selected'), true);

    // Insert Above on header row inserts a blank header and shifts previous header to body row 0
    t.ctxMenu.querySelector('[data-menu-act="row-insert-above"]')!.click();
    assert.deepEqual(t.readGrid(), {
      headers: ['', ''],
      rows: [
        ['H1', 'H2'],
        ['R0A', 'R0B'],
        ['R1A', 'R1B'],
      ],
    });

    // Undo restores original table, then delete header row via row handle
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['R0A', 'R0B'],
        ['R1A', 'R1B'],
      ],
    });

    // Selecting header cell (row = 0) also enables row handle at -1
    hoverCell(t.cellAt(0, 1), 0, 1);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-del"]')!.click();
    assert.deepEqual(t.readGrid(), {
      headers: ['R0A', 'R0B'],
      rows: [['R1A', 'R1B']],
    });

    t.handle.commit();
    assert.equal(saved[0], '| R0A | R0B |\n| :--- | :--- |\n| R1A | R1B |');
  });
});

test('table controls: deleting all rows (including header) calls callbacks.onDelete()', () => {
  withMiniDom((doc) => {
    let deleted = false;
    let saved = false;
    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |', {
      onDelete: () => {
        deleted = true;
      },
      onSave: () => {
        saved = true;
      },
    });

    // Select header row (-1), then Shift+click body row 0 to cover all rows [-1, 0]
    hoverCell(t.cellAt(0, 0), 0, 0);
    t.rowHandleBtn.click();
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.dispatchEvent(makeEvent('click', { button: 0, shiftKey: true }));
    assert.equal(t.blockEl.querySelector('thead tr')!.classList.contains('sb-table-row-selected'), true);
    assert.equal(t.blockEl.querySelector('tbody tr[data-row-idx="0"]')!.classList.contains('sb-table-row-selected'), true);

    t.ctxMenu.querySelector('[data-menu-act="row-del"]')!.click();
    assert.equal(deleted, true);
    assert.equal(saved, false);
  });
});

test('table controls: dragging or Shift+clicking from an active editing cell exits edit mode and selects rectangle', () => {
  withMiniDom((doc) => {
    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |\n| A2 | B2 |');

    // 1. Click cell (row=1, col=0) to enter edit mode, then mousedown inside it + mousemove into (row=2, col=1)
    const c10 = t.cellAt(1, 0);
    const c21 = t.cellAt(2, 1);
    clickCellToEdit(doc, c10);
    assert.equal(c10.contentEditable, 'true');

    c10.dispatchEvent(makeEvent('mousedown', { button: 0, clientX: 170, clientY: 145 }));
    doc.dispatchEvent(makeEvent('mousemove', { target: c21, clientX: 310, clientY: 175 }));
    doc.dispatchEvent(makeEvent('mouseup', { button: 0, clientX: 310, clientY: 175 }));

    assert.equal(c10.contentEditable, 'false');
    assert.equal(c21.contentEditable, 'false');
    assert.equal(t.cellAt(1, 0).parentElement!.classList.contains('sb-cell-active'), true);
    for (const [r, c] of [
      [1, 0],
      [1, 1],
      [2, 0],
      [2, 1],
    ]) {
      assert.equal(
        t.cellAt(r, c).parentElement!.classList.contains('sb-table-cell-selected'),
        true,
        `expected cell (${r},${c}) to be selected`
      );
    }

    // 2. Click cell (row=1, col=0) to enter edit mode again, then Shift+click (row=2, col=1)
    clickCellToEdit(doc, t.cellAt(1, 0));
    assert.equal(t.cellAt(1, 0).contentEditable, 'true');

    t.cellAt(2, 1).dispatchEvent(makeEvent('mousedown', { button: 0, shiftKey: true, clientX: 310, clientY: 175 }));
    doc.dispatchEvent(makeEvent('mouseup', { button: 0, clientX: 310, clientY: 175 }));

    assert.equal(t.cellAt(1, 0).contentEditable, 'false');
    assert.equal(t.blockEl.querySelectorAll('.sb-table-cell-selected').length, 4);

    t.handle.cancel();
  });
});

test('table controls: paste tiles single value across 2x2 selection, expands columns for wider TSV, and keeps multiline plain text in editing cell', () => {
  withMiniDom((doc) => {
    // 1. Tile single value "Yes" across 2x2 selection and keep selection active
    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |\n| A2 | B2 |');
    dragSelectCells(doc, t.cellAt(1, 0), t.cellAt(2, 1));
    const singlePaste = makeEvent('paste', {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? 'Yes' : ''),
      },
    });
    t.gridWrap.dispatchEvent(singlePaste);
    assert.equal(singlePaste.defaultPrevented, true);
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['Yes', 'Yes'],
        ['Yes', 'Yes'],
      ],
    });
    assert.equal(t.blockEl.querySelectorAll('.sb-table-cell-selected').length, 4);

    // 2. Wider TSV matrix expands columns instead of dropping extra columns
    clickCellToEdit(doc, t.cellAt(1, 1));
    t.gridWrap.dispatchEvent(keyEv('Escape')); // keep cell (1,1) selected without edit mode
    const widePaste = makeEvent('paste', {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? 'X\tY\tZ\n1\t2\t3' : ''),
      },
    });
    t.gridWrap.dispatchEvent(widePaste);
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2', '', ''],
      rows: [
        ['Yes', 'X', 'Y', 'Z'],
        ['Yes', '1', '2', '3'],
      ],
    });
    t.handle.cancel();
  });

  // 3. Plain multi-line text while editing a single cell stays inside that cell (<br>) without overwriting row below
  withMiniDom((doc) => {
    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n|  | B1 |\n| A2 | B2 |', {
      initialCell: { row: 0, col: 0 },
    });
    const editing = t.cellAt(1, 0);
    assert.equal(editing.contentEditable, 'true');
    const multilinePaste = makeEvent('paste', {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? 'line 1\nline 2' : ''),
      },
    });
    editing.dispatchEvent(multilinePaste);
    assert.equal(multilinePaste.defaultPrevented, true);
    assert.ok(editing.querySelector('br'));
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['line 1<br>line 2', 'B1'],
        ['A2', 'B2'],
      ],
    });
    t.handle.cancel();
  });
});

test('table controls: cut on selected cell range copies TSV, clears cells, and calls onCopyTsv', () => {
  withMiniDom((doc) => {
    const copied: Array<{ tsv: string; label: string }> = [];
    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |\n| A2 | B2 |', {
      onCopyTsv: (tsv, label) => copied.push({ tsv, label }),
    });

    dragSelectCells(doc, t.cellAt(1, 0), t.cellAt(2, 1));
    const clipboardWritten: Record<string, string> = {};
    const cutEv = makeEvent('cut', {
      clipboardData: {
        setData: (type: string, val: string) => {
          clipboardWritten[type] = val;
        },
      },
    });
    t.gridWrap.dispatchEvent(cutEv);

    assert.equal(cutEv.defaultPrevented, true);
    assert.equal(clipboardWritten['text/plain'], 'A1\tB1\nA2\tB2');
    assert.deepEqual(copied, [{ tsv: 'A1\tB1\nA2\tB2', label: 'Cut 4 cells' }]);
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['', ''],
        ['', ''],
      ],
    });
    t.handle.cancel();
  });
});

test('table controls: Ctrl+Z undoes and Ctrl+Y / Ctrl+Shift+Z redoes structural table edits', () => {
  withMiniDom((doc) => {
    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |\n| A2 | B2 |');

    // Structural edit 1: delete body row 0 via row menu
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-del"]')!.click();
    assert.deepEqual(t.readGrid().rows, [['A2', 'B2']]);

    // Ctrl+Z restores deleted row
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    assert.deepEqual(t.readGrid().rows, [
      ['A1', 'B1'],
      ['A2', 'B2'],
    ]);

    // Ctrl+Y re-applies deletion
    t.gridWrap.dispatchEvent(keyEv('y', { ctrlKey: true }));
    assert.deepEqual(t.readGrid().rows, [['A2', 'B2']]);

    // Ctrl+Z again, then Ctrl+Shift+Z re-applies
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    assert.deepEqual(t.readGrid().rows, [
      ['A1', 'B1'],
      ['A2', 'B2'],
    ]);
    t.gridWrap.dispatchEvent(keyEv('Z', { ctrlKey: true, shiftKey: true }));
    assert.deepEqual(t.readGrid().rows, [['A2', 'B2']]);

    // Structural edit 2: paste across 2x1 selection, then undo/redo
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    dragSelectCells(doc, t.cellAt(1, 0), t.cellAt(2, 0));
    t.gridWrap.dispatchEvent(
      makeEvent('paste', {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'Pasted' : '') },
      })
    );
    assert.deepEqual(t.readGrid().rows, [
      ['Pasted', 'B1'],
      ['Pasted', 'B2'],
    ]);
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    assert.deepEqual(t.readGrid().rows, [
      ['A1', 'B1'],
      ['A2', 'B2'],
    ]);
    t.gridWrap.dispatchEvent(keyEv('Z', { ctrlKey: true, shiftKey: true }));
    assert.deepEqual(t.readGrid().rows, [
      ['Pasted', 'B1'],
      ['Pasted', 'B2'],
    ]);

    t.handle.cancel();
  });
});

test('table controls: row and column Move, Duplicate, Alignment, and Delete key on selected rows', () => {
  withMiniDom((doc) => {
    const saved: string[] = [];
    const t = mountTestTable(doc, '| H1 | H2 |\n| :--- | :--- |\n| A1 | B1 |\n| A2 | B2 |', {
      onSave: (md) => saved.push(md),
    });

    // 1. Row Move Down (menu) moves header into body row 0; Row Move Up moves body row 0 back to header
    hoverCell(t.cellAt(0, 0), 0, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-move-down"]')!.click();
    assert.deepEqual(t.readGrid(), {
      headers: ['A1', 'B1'],
      rows: [
        ['H1', 'H2'],
        ['A2', 'B2'],
      ],
    });

    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-move-up"]')!.click();
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['A1', 'B1'],
        ['A2', 'B2'],
      ],
    });

    // 2. Alt+ArrowDown / Alt+ArrowUp reorder rows (including header <-> body row 0)
    clickCellToEdit(doc, t.cellAt(0, 0));
    t.gridWrap.dispatchEvent(keyEv('Escape')); // exit edit mode, keep header cell selected
    t.gridWrap.dispatchEvent(keyEv('ArrowDown', { altKey: true }));
    assert.deepEqual(t.readGrid(), {
      headers: ['A1', 'B1'],
      rows: [
        ['H1', 'H2'],
        ['A2', 'B2'],
      ],
    });
    t.gridWrap.dispatchEvent(keyEv('ArrowUp', { altKey: true }));
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['A1', 'B1'],
        ['A2', 'B2'],
      ],
    });

    // 3. Column Move Left/Right & alignment buttons are omitted from the menu; Alt+ArrowRight / Alt+ArrowLeft still reorder
    hoverCell(t.cellAt(0, 0), 0, 0);
    t.colHandleBtn.click();
    assert.equal(t.ctxMenu.querySelector('[data-menu-act="col-move-left"]'), null);
    assert.equal(t.ctxMenu.querySelector('[data-menu-act="col-move-right"]'), null);
    assert.equal(t.ctxMenu.querySelector('[data-menu-act="col-align-left"]'), null);
    assert.equal(t.ctxMenu.querySelector('[data-menu-act="col-align-center"]'), null);
    assert.equal(t.ctxMenu.querySelector('[data-menu-act="col-align-right"]'), null);

    clickCellToEdit(doc, t.cellAt(0, 0));
    t.gridWrap.dispatchEvent(keyEv('Escape'));
    t.gridWrap.dispatchEvent(keyEv('ArrowRight', { altKey: true }));
    assert.deepEqual(t.readGrid(), {
      headers: ['H2', 'H1'],
      rows: [
        ['B1', 'A1'],
        ['B2', 'A2'],
      ],
    });
    t.gridWrap.dispatchEvent(keyEv('ArrowLeft', { altKey: true }));
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['A1', 'B1'],
        ['A2', 'B2'],
      ],
    });

    // 4. Duplicate Row(s) and Duplicate Col(s) insert copies right after selection
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    hoverCell(t.cellAt(2, 0), 2, 0);
    t.rowHandleBtn.dispatchEvent(makeEvent('click', { button: 0, shiftKey: true }));
    t.ctxMenu.querySelector('[data-menu-act="row-dup"]')!.click();
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['A1', 'B1'],
        ['A2', 'B2'],
        ['A1', 'B1'],
        ['A2', 'B2'],
      ],
    });

    hoverCell(t.cellAt(0, 0), 0, 0);
    t.colHandleBtn.click();
    hoverCell(t.cellAt(0, 1), 0, 1);
    t.colHandleBtn.dispatchEvent(makeEvent('click', { button: 0, shiftKey: true }));
    t.ctxMenu.querySelector('[data-menu-act="col-dup"]')!.click();
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2', 'H1', 'H2'],
      rows: [
        ['A1', 'B1', 'A1', 'B1'],
        ['A2', 'B2', 'A2', 'B2'],
        ['A1', 'B1', 'A1', 'B1'],
        ['A2', 'B2', 'A2', 'B2'],
      ],
    });

    // 5. Pressing Delete when rows are selected via row handle deletes those selected rows
    hoverCell(t.cellAt(2, 0), 2, 0);
    t.rowHandleBtn.click();
    hoverCell(t.cellAt(3, 0), 3, 0);
    t.rowHandleBtn.dispatchEvent(makeEvent('click', { button: 0, shiftKey: true }));
    t.gridWrap.dispatchEvent(keyEv('Delete'));
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2', 'H1', 'H2'],
      rows: [
        ['A1', 'B1', 'A1', 'B1'],
        ['A2', 'B2', 'A2', 'B2'],
      ],
    });

    // Undo back to 2 columns, duplicate single col
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    t.gridWrap.dispatchEvent(keyEv('z', { ctrlKey: true }));
    assert.deepEqual(t.readGrid(), {
      headers: ['H1', 'H2'],
      rows: [
        ['A1', 'B1'],
        ['A2', 'B2'],
        ['A1', 'B1'],
        ['A2', 'B2'],
      ],
    });

    // Delete duplicated rows (rows 2..3 -> indices 2,3 in body = grid rows 3,4)
    hoverCell(t.cellAt(3, 0), 3, 0);
    t.rowHandleBtn.click();
    hoverCell(t.cellAt(4, 0), 4, 0);
    t.rowHandleBtn.dispatchEvent(makeEvent('click', { button: 0, shiftKey: true }));
    t.gridWrap.dispatchEvent(keyEv('Delete'));

    // Single col duplicate
    hoverCell(t.cellAt(0, 0), 0, 0);
    t.colHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="col-dup"]')!.click();

    t.handle.commit();
    assert.equal(saved[0], '| H1 | H1 | H2 |\n| :--- | :--- | :--- |\n| A1 | A1 | B1 |\n| A2 | A2 | B2 |');
  });
});

test('tableEditor: cell switches serialize only the edited cell without walking untouched rows', () => {
  withMiniDom((doc) => {
    const rows = Array.from({ length: 12 }, (_, i) => `| R${i}A | R${i}B |`).join('\n');
    const md = `| H1 | H2 |\n| --- | --- |\n${rows}`;
    const dirtyCalls: boolean[] = [];
    const saved: string[] = [];
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);
    const block = parseSpecBlocks(md)[0];
    const handle = mountTableEditor(
      blockEl as any,
      block,
      {
        onSave: (nextMd) => saved.push(nextMd),
        onCancel: () => {},
        onCopyTsv: () => {},
        onDirtyChange: (d) => dirtyCalls.push(d),
      },
      { row: 0, col: 0 }
    );

    const cellAt = (row: number, col: number) =>
      blockEl.querySelector(`.sb-cell-editable[data-row="${row - 1}"][data-col="${col}"]`)!;

    // Instrument an untouched cell's text node in row 10 to detect any full-table DOM serialization.
    const untouchedText = cellAt(11, 1).firstChild!;
    const rawText = untouchedText.textContentValue;
    let untouchedReads = 0;
    Object.defineProperty(untouchedText, 'textContent', {
      configurable: true,
      get() {
        untouchedReads++;
        return rawText;
      },
    });

    const cell00 = cellAt(1, 0);
    const cell01 = cellAt(1, 1);
    assert.equal(cell00.contentEditable, 'true');

    // Edit cell (1,0) and Tab to (1,1), then Tab to (2,0).
    cell00.textContent = 'Edited-0';
    cell00.dispatchEvent(keyEv('Tab'));
    assert.equal(cell00.contentEditable, 'false');
    assert.equal(cell01.contentEditable, 'true');
    assert.deepEqual(dirtyCalls, [true]);

    cell01.textContent = 'Edited-1';
    cell01.dispatchEvent(keyEv('Tab'));
    assert.equal(cell01.contentEditable, 'false');
    assert.equal(cellAt(2, 0).contentEditable, 'true');

    // Click another cell to trigger stopEdit + startEdit.
    clickCellToEdit(doc, cellAt(3, 0));
    assert.equal(untouchedReads, 0, 'cell switches must not walk or serialize untouched cells');
    assert.deepEqual(dirtyCalls, [true]);

    // Undo reverts Edited-1 while keeping Edited-0.
    cellAt(3, 0).dispatchEvent(keyEv('Escape'));
    blockEl.querySelector('.sb-table-grid-wrap')!.dispatchEvent(keyEv('z', { ctrlKey: true }));
    handle.commit();
    assert.equal(saved.length, 1);
    assert.match(saved[0], /\| Edited-0 \| R0B \|/);
  });
});

test('tableEditor: mousemove in onWrapMouseMove and startColumnResize coalesces via rAF and cancels pending rAFs', () => {
  withMiniDom((doc) => {
    const queue = new Map<number, FrameRequestCallback>();
    const cancelled: number[] = [];
    let nextRafId = 10;
    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      queue.set(id, cb);
      return id;
    };
    (globalThis as any).cancelAnimationFrame = (id: number) => {
      cancelled.push(id);
      queue.delete(id);
    };
    const flushNext = () => {
      const entries = Array.from(queue.entries());
      queue.clear();
      for (const [, cb] of entries) cb(0);
    };

    const t = mountTestTable(doc, '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |\n| A2 | B2 |');
    flushNext();

    // 1. Multiple hover mousemove events schedule at most 1 rAF per handler (table + wrap) and apply the latest cell coordinates.
    const rafCountBeforeHover = nextRafId;
    hoverCell(t.cellAt(0, 0), 0, 0);
    hoverCell(t.cellAt(1, 0), 1, 0);
    hoverCell(t.cellAt(2, 1), 2, 1);
    assert.equal(nextRafId - rafCountBeforeHover, 2, 'burst of 3 mousemoves must coalesce to 1 table + 1 wrap rAF');
    assert.equal(t.rowHandleBtn.style.display, 'none', 'handle positioning waits until animation frame');

    flushNext();
    assert.equal(t.rowHandleBtn.style.display, 'inline-flex');

    // 2. Column resize mousemove coalesces via rAF and flushes latest width on pointerup.
    const resizeHandle = t.blockEl.querySelector('.sb-col-resize-handle[data-col="0"]')!;
    resizeHandle.dispatchEvent(makeEvent('mousedown', { button: 0, clientX: 240 }));
    const th0 = t.blockEl.querySelector('thead th[data-col-idx="0"]')!;
    const rafCountBeforeResize = nextRafId;
    doc.dispatchEvent(makeEvent('mousemove', { clientX: 260 }));
    doc.dispatchEvent(makeEvent('mousemove', { clientX: 300 }));
    doc.dispatchEvent(makeEvent('mousemove', { clientX: 340 }));
    assert.equal(nextRafId - rafCountBeforeResize, 1, 'burst of resize mousemoves must schedule only 1 rAF');

    // Releasing via pointerup cancels pending resize rAF and applies the final 340px delta.
    const pendingResizeRafId = Array.from(queue.keys())[0];
    doc.dispatchEvent(makeEvent('pointerup', { button: 0 }));
    assert.equal(cancelled.includes(pendingResizeRafId), true);
    assert.equal(th0.style.width, '240px');

    // 3. Pending wrap/table hover rAFs are cancelled on detach().
    hoverCell(t.cellAt(1, 1), 1, 1);
    const pendingHoverRafIds = Array.from(queue.keys());
    assert.ok(pendingHoverRafIds.length > 0);
    t.handle.detach!();
    for (const id of pendingHoverRafIds) {
      assert.equal(cancelled.includes(id), true);
    }
    assert.equal(queue.size, 0);
  });
});

test('tableEditor: detach() tears down editor UI and listeners and restores original blockEl child nodes in place', () => {
  withMiniDom((doc) => {
    const blockEl = doc.createElement('div');
    blockEl.className = 'spec-block spec-table-block';
    const origWrap = doc.createElement('div');
    origWrap.className = 'spec-table-wrap';
    const origBadge = doc.createElement('span');
    origBadge.textContent = 'existing';
    blockEl.append(origWrap, origBadge);
    doc.body.appendChild(blockEl);

    let savedCount = 0;
    let cancelCount = 0;
    const block = parseSpecBlocks('| H1 | H2 |\n| --- | --- |\n| A1 | B1 |')[0];
    const handle = mountTableEditor(
      blockEl as any,
      block,
      {
        onSave: () => {
          savedCount++;
        },
        onCancel: () => {
          cancelCount++;
        },
        onCopyTsv: () => {},
      },
      { row: 0, col: 0 }
    );

    assert.equal(typeof handle.detach, 'function');
    assert.equal(blockEl.classList.contains('sb-editing'), true);
    assert.ok(blockEl.querySelector('.sb-table-editor'));
    assert.equal(blockEl.contains(origWrap), false);

    handle.detach!();

    assert.equal(blockEl.classList.contains('sb-editing'), false);
    assert.equal(blockEl.classList.contains('spec-block'), true);
    assert.equal(blockEl.querySelector('.sb-table-editor'), null);
    assert.equal(blockEl.children.length, 2);
    assert.equal(blockEl.children[0] === origWrap, true);
    assert.equal(blockEl.children[1] === origBadge, true);
    assert.equal(savedCount, 0);
    assert.equal(cancelCount, 0);

    // Document listeners are detached: Esc after detach must not trigger onCancel.
    doc.dispatchEvent(keyEv('Escape'));
    assert.equal(cancelCount, 0);

    // Calling detach() a second time is a safe no-op.
    handle.detach!();
    assert.equal(blockEl.children[0] === origWrap, true);
  });
});

test('tableEditor: removes newly added empty row when clicking elsewhere or outside, but keeps it while editing same row or when filled', () => {
  withMiniDom((doc) => {
    const t = mountTestTable(doc, '| A | B |\n| :--- | :--- |\n| 1 | 2 |\n| 3 | 4 |');

    // Insert empty row below row 0 -> rows: [1,2], ['',''], [3,4]
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-insert-below"]')!.click();
    assert.equal(t.readGrid().rows.length, 3);
    assert.deepEqual(t.readGrid().rows[1], ['', '']);

    // Clicking another cell in the SAME newly added empty row keeps it
    const sameRowCol1 = t.cellAt(2, 1);
    sameRowCol1.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    sameRowCol1.dispatchEvent(makeEvent('mouseup', { button: 0 }));
    assert.equal(t.readGrid().rows.length, 3);

    // Clicking another row (row 2 -> "3 | 4") removes the empty row and selects the clicked row
    const laterRowCell = t.cellAt(3, 0);
    laterRowCell.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    laterRowCell.dispatchEvent(makeEvent('mouseup', { button: 0 }));
    assert.deepEqual(t.readGrid().rows, [
      ['1', '2'],
      ['3', '4'],
    ]);

    // Insert empty row again and click outside the table editor -> removes it
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-insert-below"]')!.click();
    assert.equal(t.readGrid().rows.length, 3);
    doc.body.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    assert.deepEqual(t.readGrid().rows, [
      ['1', '2'],
      ['3', '4'],
    ]);

    // Insert empty row, add data to it, then click another row -> keeps the row
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-insert-below"]')!.click();
    t.cellAt(2, 0).textContent = 'mid';
    const firstRowCell = t.cellAt(1, 0);
    firstRowCell.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    firstRowCell.dispatchEvent(makeEvent('mouseup', { button: 0 }));
    assert.deepEqual(t.readGrid().rows, [
      ['1', '2'],
      ['mid', ''],
      ['3', '4'],
    ]);

    t.handle.cancel();
  });
});

test('tableEditor: removes newly added empty row when moving to another row with Arrow or Tab keys', () => {
  withMiniDom((doc) => {
    const t = mountTestTable(doc, '| A | B |\n| :--- | :--- |\n| 1 | 2 |\n| 3 | 4 |');

    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-insert-below"]')!.click();
    assert.equal(t.readGrid().rows.length, 3);

    // ArrowDown moves to row below -> empty row is removed
    t.gridWrap.dispatchEvent(keyEv('ArrowDown'));
    assert.deepEqual(t.readGrid().rows, [
      ['1', '2'],
      ['3', '4'],
    ]);

    // Insert empty row again and Tab from its last column to next row -> empty row is removed
    hoverCell(t.cellAt(1, 0), 1, 0);
    t.rowHandleBtn.click();
    t.ctxMenu.querySelector('[data-menu-act="row-insert-below"]')!.click();
    const newRowCol1 = t.cellAt(2, 1);
    newRowCol1.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    newRowCol1.dispatchEvent(makeEvent('mouseup', { button: 0 }));
    t.gridWrap.dispatchEvent(keyEv('Tab'));
    assert.deepEqual(t.readGrid().rows, [
      ['1', '2'],
      ['3', '4'],
    ]);

    t.handle.cancel();
  });
});

test('tableEditor: renders inline images as raw-link editable links only in the active editing cell and restores img on leave', () => {
  withMiniDom((doc) => {
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);
    const md =
      '| # | Assumption |\n' +
      '| --- | --- |\n' +
      '| A4 | Intro.<br><br><img src="diagram-snippets/ack.png" alt="Ack" width="560"><br>![Flow](diagram-snippets/flow.png) |\n' +
      '| A5 | ![Other](diagram-snippets/other.png) |';
    const block = parseSpecBlocks(md)[0];

    let savedMd = '';
    const dirtyStates: boolean[] = [];
    const handle = mountTableEditor(
      blockEl as any,
      block,
      {
        onSave: (nextMd) => {
          savedMd = nextMd;
        },
        onCancel: () => {},
        onCopyTsv: () => {},
        onDirtyChange: (d) => dirtyStates.push(d),
      },
      { row: 0, col: 1 }
    );

    const cell01 = blockEl.querySelector('.sb-cell-editable[data-row="0"][data-col="1"]') as any;
    const cell11 = blockEl.querySelector('.sb-cell-editable[data-row="1"][data-col="1"]') as any;
    assert.ok(cell01);
    assert.ok(cell11);

    // Only the active cell (0, 1) turns its images into editable links showing raw links; cell (1, 1) keeps its <img>.
    assert.equal(cell01.querySelectorAll('img').length, 0);
    assert.equal(cell11.querySelectorAll('img').length, 1);
    assert.equal(cell11.querySelectorAll('a[data-img-link="1"]').length, 0);

    const links = Array.from(cell01.querySelectorAll('a[data-img-link="1"]')) as any[];
    assert.equal(links.length, 2);
    assert.equal(links[0].getAttribute('href'), 'diagram-snippets/ack.png');
    assert.equal(links[0].textContent, 'diagram-snippets/ack.png');
    assert.equal(links[0].getAttribute('data-img-alt'), 'Ack');
    assert.equal(links[0].getAttribute('data-img-html'), '1');
    assert.equal(links[0].getAttribute('data-img-width'), '560');
    assert.equal(links[1].getAttribute('href'), 'diagram-snippets/flow.png');
    assert.equal(links[1].textContent, 'diagram-snippets/flow.png');
    assert.equal(links[1].getAttribute('data-img-alt'), 'Flow');

    // Moving to cell (1, 1) without editing restores rendered <img> in (0, 1) without marking dirty.
    cell11.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    cell11.dispatchEvent(makeEvent('mouseup', { button: 0 }));
    assert.equal(dirtyStates.length, 0);
    assert.equal(cell01.querySelectorAll('img').length, 2);
    assert.equal(cell01.querySelectorAll('a[data-img-link="1"]').length, 0);
    assert.equal(cell11.querySelectorAll('img').length, 0);
    const cell11Links = Array.from(cell11.querySelectorAll('a[data-img-link="1"]')) as any[];
    assert.equal(cell11Links.length, 1);
    assert.equal(cell11Links[0].textContent, 'diagram-snippets/other.png');

    // Edit raw link directly by typing into cell (1, 1)'s link text, then move back to (0, 1).
    cell11Links[0].textContent = 'diagram-snippets/other-v2.png';
    cell11.dispatchEvent(makeEvent('input'));
    cell01.dispatchEvent(makeEvent('mousedown', { button: 0 }));
    cell01.dispatchEvent(makeEvent('mouseup', { button: 0 }));

    // Cell (1, 1) renders back as <img> with the updated path, and cell (0, 1) is now editable again.
    const cell11Img = cell11.querySelector('img') as any;
    assert.ok(cell11Img);
    assert.equal(cell11Img.getAttribute('src'), 'diagram-snippets/other-v2.png');
    assert.equal(cell11Img.getAttribute('alt'), 'Other');

    // Edit the first link's label and path (as done via openLinkPopover), then commit.
    const cell01Links = Array.from(cell01.querySelectorAll('a[data-img-link="1"]')) as any[];
    cell01Links[0].textContent = 'Updated Ack';
    cell01Links[0].setAttribute('href', 'diagram-snippets/ack-v2.png');
    cell01.dispatchEvent(makeEvent('input'));

    handle.commit();
    assert.ok(savedMd.includes('<img src="diagram-snippets/ack-v2.png" alt="Updated Ack" width="560">'));
    assert.ok(savedMd.includes('![Flow](diagram-snippets/flow.png)'));
    assert.ok(savedMd.includes('![Other](diagram-snippets/other-v2.png)'));
  });
});

test('tableEditor: auto-computed initialColWidths with hasExplicitWidths=false do not persist on cell edit or zero-delta handle click, but persist after actual resize', () => {
  withMiniDom((doc) => {
    const md = '| ID | Description |\n| --- | --- |\n| F-1 | Short |';

    // 1. Editing a cell without dragging a column border must not freeze auto widths.
    const blockEl1 = doc.createElement('div');
    doc.body.appendChild(blockEl1);
    const widthChanges1: number[][] = [];
    let savedWidths1: number[] | undefined = [999];
    const h1 = mountTableEditor(
      blockEl1 as any,
      parseSpecBlocks(md)[0],
      {
        onSave: (_md, colWidths) => {
          savedWidths1 = colWidths;
        },
        onCancel: () => {},
        onCopyTsv: () => {},
        onWidthsChange: (w) => widthChanges1.push(w),
      },
      { row: 0, col: 1 },
      [110, 420],
      { hasExplicitWidths: false }
    );
    assert.ok(blockEl1.querySelector('colgroup'), 'visual colgroup still matches view mode during edit');
    const editCell = blockEl1.querySelector('.sb-cell-editable[data-row="0"][data-col="1"]') as any;
    editCell.textContent = 'Much longer description text';
    editCell.dispatchEvent(makeEvent('input'));
    h1.commit();
    assert.equal(widthChanges1.length, 0);
    assert.equal(savedWidths1, undefined);

    // 2. Clicking a resize handle without dragging must not freeze auto widths.
    const blockEl2 = doc.createElement('div');
    doc.body.appendChild(blockEl2);
    const widthChanges2: number[][] = [];
    let savedWidths2: number[] | undefined = [999];
    const h2 = mountTableEditor(
      blockEl2 as any,
      parseSpecBlocks(md)[0],
      {
        onSave: (_md, colWidths) => {
          savedWidths2 = colWidths;
        },
        onCancel: () => {},
        onCopyTsv: () => {},
        onWidthsChange: (w) => widthChanges2.push(w),
      },
      { row: 0, col: 0 },
      [110, 420],
      { hasExplicitWidths: false }
    );
    const handle2 = blockEl2.querySelector('.sb-col-resize-handle[data-col="0"]')!;
    handle2.dispatchEvent(makeEvent('mousedown', { button: 0, clientX: 200 }));
    doc.dispatchEvent(makeEvent('mouseup', { button: 0, clientX: 200 }));
    assert.equal(widthChanges2.length, 0);
    const cell2 = blockEl2.querySelector('.sb-cell-editable[data-row="0"][data-col="0"]') as any;
    cell2.textContent = 'F-2';
    cell2.dispatchEvent(makeEvent('input'));
    h2.commit();
    assert.equal(savedWidths2, undefined);

    // 3. Dragging a resize handle to a new width persists custom widths.
    const blockEl3 = doc.createElement('div');
    doc.body.appendChild(blockEl3);
    const widthChanges3: number[][] = [];
    let savedWidths3: number[] | undefined;
    const h3 = mountTableEditor(
      blockEl3 as any,
      parseSpecBlocks(md)[0],
      {
        onSave: (_md, colWidths) => {
          savedWidths3 = colWidths;
        },
        onCancel: () => {},
        onCopyTsv: () => {},
        onWidthsChange: (w) => widthChanges3.push(w),
      },
      { row: 0, col: 0 },
      [110, 420],
      { hasExplicitWidths: false }
    );
    const handle3 = blockEl3.querySelector('.sb-col-resize-handle[data-col="0"]')!;
    handle3.dispatchEvent(makeEvent('mousedown', { button: 0, clientX: 200 }));
    doc.dispatchEvent(makeEvent('mousemove', { clientX: 250 }));
    doc.dispatchEvent(makeEvent('mouseup', { button: 0, clientX: 250 }));
    assert.equal(widthChanges3.length, 1);
    assert.ok(widthChanges3[0][0] > 110);
    const cell3 = blockEl3.querySelector('.sb-cell-editable[data-row="0"][data-col="0"]') as any;
    cell3.textContent = 'F-3';
    cell3.dispatchEvent(makeEvent('input'));
    h3.commit();
    assert.deepEqual(savedWidths3, widthChanges3[0]);
  });
});

test('tableEditor: Reset column widths clears explicit widths, removes colgroup, and saves colWidths=undefined', () => {
  withMiniDom((doc) => {
    const md = '| ID | Description |\n| --- | --- |\n| F-1 | Short |';
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);
    let resetCalls = 0;
    let savedWidths: number[] | undefined = [180, 220];
    const handle = mountTableEditor(
      blockEl as any,
      parseSpecBlocks(md)[0],
      {
        onSave: (_md, colWidths) => {
          savedWidths = colWidths;
        },
        onCancel: () => {},
        onCopyTsv: () => {},
        onResetWidths: () => {
          resetCalls += 1;
        },
      },
      { row: 0, col: 0 },
      [180, 220],
      { hasExplicitWidths: true }
    );

    assert.ok(blockEl.querySelector('colgroup'));
    hoverCell(blockEl.querySelector('.sb-cell-editable[data-row="-1"][data-col="0"]')!, -1, 0);
    const colBtn = blockEl.querySelector('.sb-col-handle-btn')!;
    colBtn.dispatchEvent(makeEvent('click', { button: 0 }));
    const resetBtn = blockEl.querySelector('button[data-menu-act="table-reset-widths"]');
    assert.ok(resetBtn, 'Reset column widths menu item must appear for explicit widths');
    resetBtn!.dispatchEvent(makeEvent('click', { button: 0 }));

    assert.equal(resetCalls, 1);
    assert.equal(blockEl.querySelector('colgroup'), null, 'colgroup removed after reset');

    const editCell = blockEl.querySelector('.sb-cell-editable[data-row="0"][data-col="0"]') as any;
    editCell.textContent = 'F-2';
    editCell.dispatchEvent(makeEvent('input'));
    handle.commit();
    assert.equal(savedWidths, undefined);
  });
});

test('tableEditor: Select table selects all cells and Move table up/down commits and invokes callbacks', () => {
  withMiniDom((doc) => {
    const md = '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |\n| A2 | B2 |';
    const blockEl = doc.createElement('div');
    doc.body.appendChild(blockEl);
    const events: string[] = [];
    let allowUp = false;
    let allowDown = true;

    const handle = mountTableEditor(
      blockEl as any,
      parseSpecBlocks(md)[0],
      {
        onSave: (nextMd) => events.push(`save:${nextMd}`),
        onCancel: () => events.push('cancel'),
        onCopyTsv: () => {},
        canMoveUp: () => allowUp,
        canMoveDown: () => allowDown,
        onMoveUp: () => events.push('move-up'),
        onMoveDown: () => events.push('move-down'),
      },
      { row: 0, col: 0 }
    );

    // 1. Select table from column menu exits cell editing and selects every cell in the table
    const colBtn = blockEl.querySelector('.sb-col-handle-btn')!;
    const ctxMenu = blockEl.querySelector('.sb-table-ctx-menu')!;
    hoverCell(blockEl.querySelector('.sb-cell-editable[data-row="-1"][data-col="0"]')!, -1, 0);
    colBtn.dispatchEvent(makeEvent('click', { button: 0 }));

    const moveUpBtn = ctxMenu.querySelector('[data-menu-act="table-move-up"]')!;
    const moveDownBtn = ctxMenu.querySelector('[data-menu-act="table-move-down"]')!;
    assert.equal(moveUpBtn.disabled, true);
    assert.equal(moveDownBtn.disabled, false);

    ctxMenu.querySelector('[data-menu-act="table-select"]')!.click();
    assert.equal(blockEl.querySelectorAll('.sb-table-cell-selected').length, 6);
    assert.equal(blockEl.querySelector('.sb-cell-editing'), null);

    // 2. Move table down commits pending edits and invokes onMoveDown
    const editCell = blockEl.querySelector('.sb-cell-editable[data-row="0"][data-col="0"]') as any;
    editCell.textContent = 'A1-edited';
    editCell.dispatchEvent(makeEvent('input'));

    hoverCell(blockEl.querySelector('.sb-cell-editable[data-row="0"][data-col="0"]')!, 0, 0);
    const rowBtn = blockEl.querySelector('.sb-row-handle-btn')!;
    rowBtn.dispatchEvent(makeEvent('click', { button: 0 }));
    ctxMenu.querySelector('[data-menu-act="table-move-down"]')!.click();
    assert.equal(events.length, 2);
    assert.ok(events[0].startsWith('save:'));
    assert.ok(events[0].includes('A1-edited'));
    assert.equal(events[1], 'move-down');

    // 3. Remount with canMoveUp=true and trigger Move table up without edits
    const blockEl2 = doc.createElement('div');
    doc.body.appendChild(blockEl2);
    allowUp = true;
    events.length = 0;
    mountTableEditor(
      blockEl2 as any,
      parseSpecBlocks(md)[0],
      {
        onSave: () => events.push('save'),
        onCancel: () => events.push('cancel'),
        onCopyTsv: () => {},
        canMoveUp: () => allowUp,
        canMoveDown: () => allowDown,
        onMoveUp: () => events.push('move-up'),
        onMoveDown: () => events.push('move-down'),
      }
    );
    hoverCell(blockEl2.querySelector('.sb-cell-editable[data-row="-1"][data-col="0"]')!, -1, 0);
    blockEl2.querySelector('.sb-col-handle-btn')!.dispatchEvent(makeEvent('click', { button: 0 }));
    blockEl2.querySelector('[data-menu-act="table-move-up"]')!.click();
    assert.deepEqual(events, ['cancel', 'move-up']);
    handle.cancel();
  });
});

test('tableEditor: preserves .sb-block-gutter across mount and detach', () => {
  withMiniDom((doc) => {
    const md = '| H1 | H2 |\n| --- | --- |\n| A1 | B1 |';
    const blockEl = doc.createElement('div');
    const wrap = doc.createElement('div');
    wrap.className = 'spec-table-wrap';
    const gutter = doc.createElement('div');
    gutter.className = 'sb-block-gutter';
    blockEl.append(wrap, gutter);
    doc.body.appendChild(blockEl);

    const handle = mountTableEditor(blockEl as any, parseSpecBlocks(md)[0], {
      onSave: () => {},
      onCancel: () => {},
      onCopyTsv: () => {},
    });

    assert.equal(gutter.parentNode, blockEl, 'gutter stays mounted during edit mode');
    assert.ok(blockEl.querySelector('.sb-table-editor'));

    handle.detach!();
    assert.equal(gutter.parentNode, blockEl, 'gutter stays mounted after detach');
    assert.equal(wrap.parentNode, blockEl, 'original view table wrap is restored');
    assert.equal(blockEl.querySelector('.sb-table-editor'), null);
  });
});





