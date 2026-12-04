import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nameIsClipped,
  splitTreeLabel,
  treeLabelHtml,
  treeSharedLevels,
  treeTooltipParts,
} from '../src/ui/treeNames.ts';

test('short names are not split', () => {
  assert.deepEqual(splitTreeLabel('readme.md'), { head: 'readme.md', tail: '' });
  assert.deepEqual(splitTreeLabel('1234567890123456'), { head: '1234567890123456', tail: '' });
});

test('long names keep their last 12 characters so the file type stays visible', () => {
  const name = 'update-adjustment-proposal-api-specification.md';
  const { head, tail } = splitTreeLabel(name);
  assert.equal(tail, 'fication.md'.padStart(12, 'i'));
  assert.equal(head + tail, name);
  assert.ok(tail.endsWith('.md'));
});

test('label markup holds the full name across its text nodes and escapes it', () => {
  const html = treeLabelHtml('<b>very-long-folder-name-here</b>.md');
  assert.match(html, /^<span class="sb-label-head">/);
  assert.match(html, /<span class="sb-label-tail">[^<]{1,}<\/span>$/);
  assert.doesNotMatch(html, /<b>/);
  assert.equal(
    html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>'),
    '<b>very-long-folder-name-here</b>.md'
  );
  assert.equal(treeLabelHtml('a.md'), '<span class="sb-label-head">a.md</span>');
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
