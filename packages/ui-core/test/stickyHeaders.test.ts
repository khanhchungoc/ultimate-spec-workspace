import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActiveHeadingTrail,
  computeHeadingJumpOffsets,
  computeStickyTableHeaderOffset,
  computeStickyTableCellOffset,
  shouldShowStickyTableScrollbar,
  computeNearestScrollTop,
  computeSettingsPopoverPosition,
  splitFilePath,
  HEADING_ACTIVE_THRESHOLD,
  HEADING_JUMP_OFFSET,
  headingJumpOffset,
  headingActiveThreshold,
  STICKY_BREADCRUMB_HEIGHT,
  STICKY_TOOLBAR_HEIGHT,
} from '../src/ui/stickyHeaders.ts';

test('computeActiveHeadingTrail returns empty when no heading has scrolled past stickyBottomY', () => {
  const headings = [
    { id: 'h1', depth: 1, text: 'Overview', top: 64 },
    { id: 'h2', depth: 2, text: 'Scope', top: 240 },
  ];
  assert.deepEqual(computeActiveHeadingTrail(headings, 44), []);
  assert.deepEqual(computeActiveHeadingTrail(headings, 64), []);
});

test('computeActiveHeadingTrail builds nested breadcrumb trail and pops on same or higher heading', () => {
  const headings = [
    { id: 'h1', depth: 1, text: 'Overview', top: -400 },
    { id: 'h2-a', depth: 2, text: 'Architecture', top: -220 },
    { id: 'h3-a', depth: 3, text: 'Storage', top: -120 },
    { id: 'h2-b', depth: 2, text: 'API', top: 10 },
    { id: 'h3-b', depth: 3, text: 'Auth', top: 30 },
    { id: 'h3-c', depth: 3, text: 'Errors', top: 200 },
  ];

  assert.deepEqual(computeActiveHeadingTrail(headings, 44), [
    { id: 'h1', depth: 1, text: 'Overview' },
    { id: 'h2-b', depth: 2, text: 'API' },
    { id: 'h3-b', depth: 3, text: 'Auth' },
  ]);
});

test('computeActiveHeadingTrail handles skipped levels and top-level reset', () => {
  const headings = [
    { id: 'h1-a', depth: 1, text: 'Intro', top: -500 },
    { id: 'h3-a', depth: 3, text: 'Details', top: -300 },
    { id: 'h2-a', depth: 2, text: 'Summary', top: -100 },
    { id: 'h1-b', depth: 1, text: 'Appendix', top: 20 },
  ];

  assert.deepEqual(computeActiveHeadingTrail(headings, 44), [
    { id: 'h1-b', depth: 1, text: 'Appendix' },
  ]);
});

test('computeStickyTableHeaderOffset returns 0 when table is below stickyTopY or scrolled past', () => {
  // Table completely below sticky bar
  assert.equal(computeStickyTableHeaderOffset(120, 520, 32, 74), 0);
  // Table exactly at sticky bar
  assert.equal(computeStickyTableHeaderOffset(74, 474, 32, 74), 0);
  // Table completely scrolled past sticky bar
  assert.equal(computeStickyTableHeaderOffset(-400, 74, 32, 74), 0);
  assert.equal(computeStickyTableHeaderOffset(-400, 20, 32, 74), 0);
  // Zero-height thead
  assert.equal(computeStickyTableHeaderOffset(40, 440, 0, 74), 0);
});

test('computeStickyTableHeaderOffset freezes thead at stickyTopY and clamps at table bottom', () => {
  // Scrolling through middle of table: tableTop = 40, stickyTopY = 74 -> offset = 34
  assert.equal(computeStickyTableHeaderOffset(40, 440, 32, 74), 34);

  // Near bottom of table: tableHeight = 400, theadHeight = 32 -> maxOffset = 368
  assert.equal(computeStickyTableHeaderOffset(-310, 90, 32, 74), 368);
});

test('heading threshold: jumped-to heading (at HEADING_JUMP_OFFSET) counts as current', () => {
  assert.ok(HEADING_ACTIVE_THRESHOLD > HEADING_JUMP_OFFSET);
  assert.ok(HEADING_JUMP_OFFSET >= STICKY_TOOLBAR_HEIGHT + STICKY_BREADCRUMB_HEIGHT);
  const headings = [
    { id: 'a', depth: 1, text: 'A', top: -300 },
    { id: 'b', depth: 1, text: 'B', top: HEADING_JUMP_OFFSET },
  ];
  const trail = computeActiveHeadingTrail(headings, HEADING_ACTIVE_THRESHOLD);
  assert.deepEqual(trail.map((t) => t.id), ['b']);
});

test('heading threshold: heading just below the bars is not yet current', () => {
  const below = [{ id: 'a', depth: 1, text: 'A', top: HEADING_ACTIVE_THRESHOLD + 1 }];
  assert.deepEqual(computeActiveHeadingTrail(below, HEADING_ACTIVE_THRESHOLD), []);
});

test('computeNearestScrollTop only scrolls when the item is outside the view', () => {
  assert.equal(computeNearestScrollTop(40, 60, 0, 100), null);
  assert.equal(computeNearestScrollTop(10, 30, 50, 100), 10);
  assert.equal(computeNearestScrollTop(180, 200, 50, 100), 100);
});

test('splitFilePath keeps the file name separate from the directory', () => {
  assert.deepEqual(splitFilePath('docs/specs/01-master-specification.md'), {
    dir: 'docs/specs/',
    name: '01-master-specification.md',
  });
  assert.deepEqual(splitFilePath('README.md'), { dir: '', name: 'README.md' });
  assert.deepEqual(splitFilePath('No file selected'), { dir: '', name: 'No file selected' });
});

test('shouldShowStickyTableScrollbar shows only when table overflows horizontally and bottom is below viewport', () => {
  // No horizontal overflow
  assert.equal(shouldShowStickyTableScrollbar(100, 1200, 600, 600, 800), false);
  // Bottom of table is already visible in viewport
  assert.equal(shouldShowStickyTableScrollbar(100, 780, 1000, 600, 800), false);
  // Table is still below the viewport
  assert.equal(shouldShowStickyTableScrollbar(790, 1500, 1000, 600, 800), false);
  // Table is in view and bottom extends past viewport
  assert.equal(shouldShowStickyTableScrollbar(100, 1200, 1000, 600, 800), true);
  assert.equal(shouldShowStickyTableScrollbar(-300, 1200, 1000, 600, 800), true);
});

test('heading jump offset and threshold drop the breadcrumb bar height when the host hides it', () => {
  assert.equal(headingJumpOffset(true), HEADING_JUMP_OFFSET);
  assert.equal(headingJumpOffset(false), HEADING_JUMP_OFFSET - STICKY_BREADCRUMB_HEIGHT);
  assert.equal(headingActiveThreshold(true), HEADING_ACTIVE_THRESHOLD);
  assert.equal(headingActiveThreshold(false), HEADING_ACTIVE_THRESHOLD - STICKY_BREADCRUMB_HEIGHT);
});

test('computeHeadingJumpOffsets keeps activeThreshold strictly below jumped-to heading even with taller measured bars', () => {
  const taller = computeHeadingJumpOffsets(52, 34, true);
  assert.equal(taller.jumpOffset, 90);
  assert.equal(taller.activeThreshold, 94);
  const trail = computeActiveHeadingTrail(
    [
      { id: 'h1', depth: 1, text: 'First', top: -200 },
      { id: 'h2', depth: 2, text: 'Target', top: taller.jumpOffset },
    ],
    taller.activeThreshold
  );
  assert.deepEqual(trail.map((item) => item.id), ['h1', 'h2']);

  const hiddenBar = computeHeadingJumpOffsets(44, 34, false);
  assert.equal(hiddenBar.jumpOffset, STICKY_TOOLBAR_HEIGHT + 4);
  assert.ok(hiddenBar.activeThreshold > hiddenBar.jumpOffset);
});

test('computeStickyTableCellOffset floats shorter cells in tall rows and clamps before row bottom', () => {
  // Tall cell itself (>= cellHeight - 8): does not float
  assert.equal(computeStickyTableCellOffset(20, 320, 286, 6, 6, 100), 0);
  // Short cell not yet scrolled past stickyTopY
  assert.equal(computeStickyTableCellOffset(110, 410, 24, 6, 6, 100), 0);
  // Short cell scrolled past stickyTopY: contentTop = 20 + 6 = 26 -> offset = 100 - 26 = 74
  assert.equal(computeStickyTableCellOffset(20, 320, 24, 6, 6, 100), 74);
  // Clamps at bottom of cell: maxOffset = 300 - 6 - 6 - 24 = 264
  assert.equal(computeStickyTableCellOffset(-180, 120, 24, 6, 6, 100), 264);
  // Scrolled completely past cell bottom
  assert.equal(computeStickyTableCellOffset(-295, 5, 24, 6, 6, 100), 0);
});

test('computeSettingsPopoverPosition anchors to button viewport rect and flips/clamps within viewport', () => {
  const below = computeSettingsPopoverPosition(
    { top: 8, bottom: 38, left: 1180, right: 1210 },
    { width: 240, height: 280 },
    { width: 1280, height: 800 }
  );
  assert.deepEqual(below, { top: 44, left: 970 });

  // Near bottom of viewport: flips above button
  const flipped = computeSettingsPopoverPosition(
    { top: 740, bottom: 770, left: 1180, right: 1210 },
    { width: 240, height: 280 },
    { width: 1280, height: 800 }
  );
  assert.deepEqual(flipped, { top: 454, left: 970 });
});
