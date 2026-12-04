import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nameIsClipped,
  treeLabelHtml,
  treeSharedLevels,
  treeTooltipParts,
} from '../src/ui/treeNames.ts';

test('label markup holds the full name, escaped, in one span (no middle cut)', () => {
  const name = 'update-adjustment-proposal-api-specification.md';
  assert.equal(treeLabelHtml(name), `<span class="sb-label-head">${name}</span>`);
  const html = treeLabelHtml('<b>x</b>.md');
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;\.md/);
});

test('tooltip: full name, then the folder path with a trailing slash', () => {
  assert.deepEqual(treeTooltipParts('PolicyService/apis/update-proposal/spec.md'), {
    name: 'spec.md',
    dir: 'PolicyService/apis/update-proposal/',
  });
  assert.deepEqual(treeTooltipParts('top.md'), { name: 'top.md', dir: '' });
  // a folder row shows the folder's own name and its parents
  assert.deepEqual(treeTooltipParts('a/b'), { name: 'b', dir: 'a/' });
});

test('tooltip shows only for names not fully shown', () => {
  const base = { cut: false, labelLeft: 20, labelRight: 200, viewLeft: 0, viewRight: 330 };
  assert.equal(nameIsClipped(base), false);
  assert.equal(nameIsClipped({ ...base, cut: true }), true);
  assert.equal(nameIsClipped({ ...base, labelLeft: -10 }), true);
  assert.equal(nameIsClipped({ ...base, labelRight: 360 }), true);
});

test('shared levels: folders every visible row sits in, capped by the shallowest row', () => {
  assert.deepEqual(treeSharedLevels([]), { shared: 0, shallowest: 0 });
  assert.deepEqual(treeSharedLevels(['a/b/c/x.md', 'a/b/c/d/y.md', 'a/b/c/d/e']), { shared: 3, shallowest: 3 });
  // a row in another branch ends the shared part
  assert.deepEqual(treeSharedLevels(['a/b/c/x.md', 'a/q/z.md']), { shared: 1, shallowest: 2 });
  // a top-level row shares nothing
  assert.deepEqual(treeSharedLevels(['a/b/c/x.md', 'top.md']), { shared: 0, shallowest: 0 });
});
