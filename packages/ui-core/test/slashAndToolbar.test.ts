import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFloatingToolbarPosition,
  detectSlashQuery,
} from '../src/ui/blockEditor.ts';
import {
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
