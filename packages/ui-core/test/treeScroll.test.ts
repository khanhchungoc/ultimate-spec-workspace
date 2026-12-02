import test from 'node:test';
import assert from 'node:assert/strict';
import { computeExpandedFolderScrollLeft } from '../src/ui/treeScroll.ts';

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

test('computeExpandedFolderScrollLeft scrolls right to fit longest file when parent name remains fully visible', () => {
  assert.equal(
    computeExpandedFolderScrollLeft({
      treeClientWidth: 280,
      parentLabelLeft: 64,
      maxChildTextRight: 320,
      maxScrollLeft: 180,
    }),
    56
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
