import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDirectParentDir,
  isTreeDirCollapsed,
  restoreExpandedDirs,
} from '../src/ui/treeScroll.ts';
import { getFileTreeIconName, iconSvg } from '../src/ui/icons.ts';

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


