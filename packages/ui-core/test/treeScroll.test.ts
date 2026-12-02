import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collapseMiddleBreadcrumbSegments,
  computeExpandedFolderScrollLeft,
  computeTreeBreadcrumbTrail,
  getDirectParentDir,
  isTreeDirCollapsed,
  restoreExpandedDirs,
} from '../src/ui/treeScroll.ts';
import { getFileTreeIconName, iconSvg } from '../src/ui/icons.ts';

test('computeExpandedFolderScrollLeft stays at 0 when expanded content fits inside panel', () => {
  assert.equal(
    computeExpandedFolderScrollLeft({
      treeClientWidth: 280,
      parentLabelLeft: 40,
      maxChildTextRight: 220,
      maxScrollLeft: 120,
    }),
    0
  );
});

test('computeExpandedFolderScrollLeft aligns to opened folder start when child filename overflows panel width', () => {
  assert.equal(
    computeExpandedFolderScrollLeft({
      treeClientWidth: 280,
      parentLabelLeft: 64,
      maxChildTextRight: 320,
      maxScrollLeft: 180,
    }),
    60
  );
});

test('computeExpandedFolderScrollLeft caps scrollLeft so parent folder full name is never clipped on the left', () => {
  assert.equal(
    computeExpandedFolderScrollLeft({
      treeClientWidth: 280,
      parentLabelLeft: 40,
      maxChildTextRight: 420,
      maxScrollLeft: 200,
    }),
    36
  );
});

test('computeExpandedFolderScrollLeft handles zero widths and clamps to maxScrollLeft', () => {
  assert.equal(
    computeExpandedFolderScrollLeft({
      treeClientWidth: 0,
      parentLabelLeft: 40,
      maxChildTextRight: 300,
      maxScrollLeft: 100,
    }),
    0
  );
  assert.equal(
    computeExpandedFolderScrollLeft({
      treeClientWidth: 280,
      parentLabelLeft: 80,
      maxChildTextRight: 330,
      maxScrollLeft: 45,
    }),
    45
  );
});

test('computeTreeBreadcrumbTrail returns empty at scrollTop 0 or when top visible item is root-level', () => {
  const items = [
    { path: 'docs', bottom: 40 },
    { path: 'docs/specs', bottom: 64 },
    { path: 'docs/specs/01-master.md', bottom: 88 },
  ];
  assert.deepEqual(computeTreeBreadcrumbTrail(items, 100, 0), []);
  assert.deepEqual(computeTreeBreadcrumbTrail([{ path: 'docs', bottom: 120 }], 100, 10), []);
});

test('computeTreeBreadcrumbTrail builds ancestor folder hierarchy for scrolled tree', () => {
  const items = [
    { path: 'docs', bottom: 80 },
    { path: 'docs/specs', bottom: 98 },
    { path: 'docs/specs/01-master.md', bottom: 124 },
    { path: 'docs/specs/02-arch.md', bottom: 148 },
  ];
  assert.deepEqual(computeTreeBreadcrumbTrail(items, 100, 48), [
    { name: 'docs', path: 'docs' },
    { name: 'specs', path: 'docs/specs' },
  ]);
});

test('computeTreeBreadcrumbTrail hides when scrolled to a new top-level folder', () => {
  const items = [
    { path: 'docs/specs/01-master.md', bottom: 90 },
    { path: 'src', bottom: 118 },
    { path: 'src/index.ts', bottom: 142 },
  ];
  assert.deepEqual(computeTreeBreadcrumbTrail(items, 100, 120), []);
});

test('getFileTreeIconName maps folders and file types to crisp icons', () => {
  assert.equal(getFileTreeIconName('docs/spec.md'), 'files');
  assert.equal(getFileTreeIconName('assets/hero.png'), 'image');
  assert.equal(getFileTreeIconName('data/budget.xlsx'), 'table');
  assert.equal(getFileTreeIconName('diagrams/flow.mmd'), 'diagram');
  assert.equal(getFileTreeIconName('mail/thread.eml'), 'mail');
  assert.equal(getFileTreeIconName('src/app.ts'), 'file-code');
  assert.equal(getFileTreeIconName('README'), 'file');
  assert.match(iconSvg('folder', 13), /<svg /);
  assert.match(iconSvg('folder-open', 13), /<svg /);
});

test('getDirectParentDir returns direct parent folder path or empty for root files', () => {
  assert.equal(getDirectParentDir('docs/specs/01-master.md'), 'docs/specs');
  assert.equal(getDirectParentDir('docs\\specs\\01-master.md'), 'docs/specs');
  assert.equal(getDirectParentDir('docs/readme.md'), 'docs');
  assert.equal(getDirectParentDir('README.md'), '');
  assert.equal(getDirectParentDir(''), '');
});

test('collapseMiddleBreadcrumbSegments keeps root and deepest folders while collapsing middle overflow', () => {
  const trail = [
    { name: 'domains', path: 'domains' },
    { name: 'payments', path: 'domains/payments' },
    { name: 'checkout', path: 'domains/payments/checkout' },
    { name: 'v2', path: 'domains/payments/checkout/v2' },
    { name: 'edge-cases', path: 'domains/payments/checkout/v2/edge-cases' },
  ];
  assert.deepEqual(collapseMiddleBreadcrumbSegments(trail, 0), trail);
  assert.deepEqual(collapseMiddleBreadcrumbSegments(trail, 2), [
    { name: 'domains', path: 'domains' },
    { name: '…', path: 'domains/payments/checkout', isEllipsis: true },
    { name: 'v2', path: 'domains/payments/checkout/v2' },
    { name: 'edge-cases', path: 'domains/payments/checkout/v2/edge-cases' },
  ]);
  assert.deepEqual(collapseMiddleBreadcrumbSegments(trail, 10), [
    { name: 'domains', path: 'domains' },
    { name: '…', path: 'domains/payments/checkout/v2', isEllipsis: true },
    { name: 'edge-cases', path: 'domains/payments/checkout/v2/edge-cases' },
  ]);
});

test('isTreeDirCollapsed defaults all folders at all levels to collapsed and restores saved state', () => {
  const initialExpanded = restoreExpandedDirs(undefined);
  assert.equal(initialExpanded.size, 0);
  assert.equal(isTreeDirCollapsed('docs', initialExpanded, ''), true);
  assert.equal(isTreeDirCollapsed('docs/specs/v2', initialExpanded, ''), true);

  const restored = restoreExpandedDirs(['docs', '', 'docs/specs']);
  assert.deepEqual(Array.from(restored), ['docs', 'docs/specs']);
  assert.equal(isTreeDirCollapsed('docs', restored, ''), false);
  assert.equal(isTreeDirCollapsed('docs/specs', restored, ''), false);
  assert.equal(isTreeDirCollapsed('docs/specs/v2', restored, ''), true);

  // Search filter reveals matching collapsed folders without mutating expandedDirs
  assert.equal(isTreeDirCollapsed('docs/specs/v2', restored, 'edge'), false);
  assert.equal(restored.has('docs/specs/v2'), false);
});


