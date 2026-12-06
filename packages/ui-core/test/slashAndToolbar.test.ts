import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFloatingToolbarPosition,
  detectSlashQuery,
  isCalloutTrailingLineEmpty,
  stripSlashQueryAtCaret,
} from '../src/ui/blockEditor.ts';
import {
  computeClampedFloatingLeft,
  filterBlockMenuOptions,
  getBlockMenuItems,
  getVisibleBlockMenuSections,
} from '../src/ui/actionBar.ts';

test('computeFloatingToolbarPosition centres toolbar above selection when space allows', () => {
  const pos = computeFloatingToolbarPosition(
    { top: 200, bottom: 224, left: 300, width: 120 },
    { width: 200, height: 34 },
    { width: 1024, height: 768 }
  );
  assert.deepEqual(pos, {
    top: 158, // 200 - 34 - 8
    left: 260, // 300 + 60 - 100
    flipped: false,
  });
});

test('computeFloatingToolbarPosition flips below selection when above < minTop', () => {
  const pos = computeFloatingToolbarPosition(
    { top: 60, bottom: 84, left: 400, width: 100 },
    { width: 200, height: 34 },
    { width: 1024, height: 768 }
  );
  // above = 60 - 34 - 8 = 18 < 48 => flips below (84 + 8 = 92)
  assert.deepEqual(pos, {
    top: 92,
    left: 350,
    flipped: true,
  });

  const customMin = computeFloatingToolbarPosition(
    { top: 60, bottom: 84, left: 400, width: 100 },
    { width: 200, height: 34 },
    { width: 1024, height: 768 },
    10
  );
  assert.deepEqual(customMin, {
    top: 18,
    left: 350,
    flipped: false,
  });
});

test('computeFloatingToolbarPosition clamps left, right, top, and bottom to viewport', () => {
  const leftClamped = computeFloatingToolbarPosition(
    { top: 200, bottom: 224, left: 10, width: 20 },
    { width: 200, height: 34 },
    { width: 1024, height: 768 }
  );
  assert.equal(leftClamped.left, 8);

  const rightClamped = computeFloatingToolbarPosition(
    { top: 200, bottom: 224, left: 980, width: 30 },
    { width: 200, height: 34 },
    { width: 1024, height: 768 }
  );
  assert.equal(rightClamped.left, 816); // 1024 - 200 - 8

  const bottomClamped = computeFloatingToolbarPosition(
    { top: 40, bottom: 750, left: 400, width: 100 },
    { width: 200, height: 34 },
    { width: 1024, height: 768 }
  );
  assert.equal(bottomClamped.flipped, true);
  assert.equal(bottomClamped.top, 726); // 768 - 34 - 8
});

test('detectSlashQuery detects slash at start, after whitespace, and with filter text', () => {
  assert.equal(detectSlashQuery('/'), '');
  assert.equal(detectSlashQuery('/h1'), 'h1');
  assert.equal(detectSlashQuery('hello /'), '');
  assert.equal(detectSlashQuery('hello /tab'), 'tab');
  assert.equal(detectSlashQuery('line one\n/code'), 'code');
});

test('detectSlashQuery ignores mid-word slashes, trailing whitespace, and plain text', () => {
  assert.equal(detectSlashQuery(''), null);
  assert.equal(detectSlashQuery('hello world'), null);
  assert.equal(detectSlashQuery('foo/bar'), null);
  assert.equal(detectSlashQuery('https://example.com'), null);
  assert.equal(detectSlashQuery('/ '), null);
  assert.equal(detectSlashQuery('/h1 '), null);
});

test('Add block menu exposes H1-H6 directly while edit mode keeps compact headings', () => {
  const insert = getVisibleBlockMenuSections('submenu:insert-block', { mode: 'insert', target: 'empty' });
  assert.deepEqual(insert.textAndHeadings.map((o) => o.kind), [
    'paragraph',
    'heading1',
    'heading2',
    'heading3',
    'heading4',
    'heading5',
    'heading6',
  ]);
  assert.equal(insert.showMoreHeadings, false);

  const edit = getVisibleBlockMenuSections('submenu:block-type', { mode: 'selection', target: 'prose' });
  assert.deepEqual(edit.textAndHeadings.map((o) => o.kind), ['paragraph', 'heading1', 'heading2', 'heading3']);
  assert.equal(edit.showMoreHeadings, true);
});

test('filterBlockMenuOptions matches label, description, and keywords case-insensitively', () => {
  const menu = getBlockMenuItems(true);
  const all = [
    ...menu.textAndHeadings,
    ...menu.lists,
    ...menu.blocks,
  ];

  assert.equal(filterBlockMenuOptions(all, '').length, all.length);
  assert.deepEqual(
    filterBlockMenuOptions(all, 'HEADING').map((o) => o.kind),
    ['heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6']
  );
  assert.deepEqual(
    filterBlockMenuOptions(all, 'TODO').map((o) => o.kind),
    ['taskList']
  );
  assert.deepEqual(
    filterBlockMenuOptions(all, 'hr').map((o) => o.kind),
    ['divider']
  );

  const withDesc = [
    { kind: 'code' as const, label: 'Code', description: 'Fenced syntax block' },
    { kind: 'divider' as const, label: 'Line', description: 'Horizontal rule' },
  ];
  assert.deepEqual(
    filterBlockMenuOptions(withDesc, 'SYNTAX').map((o) => o.kind),
    ['code']
  );
  assert.deepEqual(filterBlockMenuOptions(all, 'zzzznotfound'), []);
});

test('computeFloatingToolbarPosition and computeClampedFloatingLeft clamp to document pane bounds', () => {
  const pos = computeFloatingToolbarPosition(
    { top: 200, bottom: 224, left: 290, width: 20 },
    { width: 260, height: 34 },
    { width: 1280, height: 800 },
    48,
    { minLeft: 288, maxRight: 1272 }
  );
  assert.equal(pos.left, 288);

  // Action bar clamping: desiredLeft near 0 is clamped to pane left + 8 (288)
  assert.equal(computeClampedFloatingLeft(40, 260, 1280, { left: 280, right: 1280 }), 288);
  // Right edge also clamps inside pane
  assert.equal(computeClampedFloatingLeft(1100, 260, 1280, { left: 280, right: 1000 }), 732);
});

test('isCalloutTrailingLineEmpty detects empty trailing div or br line and ignores non-empty text', () => {
  const prevWin = (globalThis as { window?: unknown }).window;
  try {
    const brNode = { nodeType: 1, tagName: 'BR', textContent: '' };
    const textNode = { nodeType: 3, textContent: 'Hello', parentElement: null as unknown };
    const emptyDiv = {
      nodeType: 1,
      tagName: 'DIV',
      textContent: '',
      nextElementSibling: null,
      nextSibling: null,
      parentElement: null as unknown,
    };
    const body = {
      nodeType: 1,
      childNodes: [textNode, brNode, emptyDiv] as unknown[],
      contains: (n: unknown) => n === body || n === textNode || n === emptyDiv,
    };
    emptyDiv.parentElement = body;
    textNode.parentElement = body;
    const alertEl = {
      querySelector: (sel: string) => (sel === '.spec-alert-body' ? body : null),
    } as unknown as HTMLElement;

    let range = { startContainer: emptyDiv as unknown, startOffset: 0 };
    (globalThis as { window: unknown }).window = {
      getSelection: () => ({ isCollapsed: true, rangeCount: 1, getRangeAt: () => range }),
    };
    assert.equal(isCalloutTrailingLineEmpty(alertEl), true);

    // Caret directly in body after <br> with empty trailing div
    range = { startContainer: body as unknown, startOffset: 2 };
    assert.equal(isCalloutTrailingLineEmpty(alertEl), true);

    // Caret inside non-empty text node
    range = { startContainer: textNode as unknown, startOffset: 5 };
    assert.equal(isCalloutTrailingLineEmpty(alertEl), false);
  } finally {
    (globalThis as { window?: unknown }).window = prevWin;
  }
});

test('stripSlashQueryAtCaret removes slash query before caret and preserves prefix', () => {
  const prevWin = (globalThis as { window?: unknown }).window;
  try {
    let data = 'Note /tab';
    const textNode = {
      nodeType: 3,
      get data() {
        return data;
      },
      deleteData(start: number, len: number) {
        data = data.slice(0, start) + data.slice(start + len);
      },
    };
    const root = { contains: (n: unknown) => n === textNode } as unknown as HTMLElement;
    const range = {
      startContainer: textNode,
      startOffset: 9,
      setStart(n: unknown, off: number) {
        this.startContainer = n as typeof textNode;
        this.startOffset = off;
      },
      collapse() {},
    };
    (globalThis as { window: unknown }).window = {
      getSelection: () => ({
        isCollapsed: true,
        rangeCount: 1,
        getRangeAt: () => range,
        removeAllRanges() {},
        addRange() {},
      }),
    };
    assert.equal(stripSlashQueryAtCaret(root), true);
    assert.equal(data, 'Note ');
    assert.equal(range.startOffset, 5);
  } finally {
    (globalThis as { window?: unknown }).window = prevWin;
  }
});
