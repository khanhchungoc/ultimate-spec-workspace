import test from 'node:test';
import assert from 'node:assert/strict';
import { foldSticky, hoverSlidePx, stickyChain, treeLabelHtml } from '../src/ui/treeNames.ts';

test('label markup holds the full name, escaped, cut at the end (no middle cut)', () => {
  const name = 'update-adjustment-proposal-api-specification.md';
  assert.equal(treeLabelHtml(name), `<span class="sb-label-head">${name}</span>`);
  const html = treeLabelHtml('<b>x</b>.md');
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;\.md/);
});

test('treeLabelHtml highlights matched filter text case-insensitively and escapes HTML', () => {
  assert.equal(
    treeLabelHtml('Auth-Spec.md', 'spec'),
    '<span class="sb-label-head">Auth-<mark class="sb-search-highlight">Spec</mark>.md</span>',
  );
  assert.equal(
    treeLabelHtml('<tag>.md', 'tag'),
    '<span class="sb-label-head">&lt;<mark class="sb-search-highlight">tag</mark>&gt;.md</span>',
  );
  assert.equal(treeLabelHtml('README.md', '   '), '<span class="sb-label-head">README.md</span>');
  assert.equal(treeLabelHtml('README.md', 'missing'), '<span class="sb-label-head">README.md</span>');
});

const row = (depth: number, textWidth: number, step = 13) => ({
  depth,
  textWidth,
  iconLeft: 8 + 4 + depth * step + 20,
  room: 300 - (8 + 4 + depth * step + 40),
});

test('hover side scroll: nothing moves while the row fits', () => {
  assert.equal(hoverSlidePx(row(3, 100), 0, 13), 0);
  // Already scrolled and still in view: stays where it is.
  assert.equal(hoverSlidePx(row(6, 120), 39, 13), 39);
});

test('hover side scroll: moves by whole levels, as little as needed', () => {
  // Room at depth 7 is 300 - 143 = 157; a 165px name needs one level (13px).
  assert.equal(hoverSlidePx(row(7, 165), 0, 13), 13);
  assert.equal(hoverSlidePx(row(7, 190), 0, 13), 39);
});

test('hover side scroll: never past the row level, so folders one level up stay in view', () => {
  assert.equal(hoverSlidePx(row(7, 900), 0, 13), 7 * 13);
});

test('hover side scroll: a row whose icon is off the left edge brings the tree back', () => {
  // Depth 1 icon sits at 45px; scrolled by 91px it is hidden, and it fits unscrolled.
  assert.equal(hoverSlidePx(row(1, 80), 91, 13), 0);
});

test('frozen rows: parents whose own row scrolled up behind the frozen rows', () => {
  const parents = [
    { path: 'a', top: -200 },
    { path: 'a/b', top: -100 },
    { path: 'a/b/c', top: 30 },
  ];
  // viewTop 0, 22px rows: a (top -200 < 0), a/b (-100 < 22), a/b/c (30 < 44).
  assert.deepEqual(stickyChain(parents, 0, 22), ['a', 'a/b', 'a/b/c']);
  // A parent still in plain view stops the chain.
  assert.deepEqual(stickyChain([{ path: 'a', top: -200 }, { path: 'a/b', top: 80 }], 0, 22), ['a']);
});

test('frozen rows: folders scrolled off to the left get no frozen row', () => {
  const parents = [
    { path: 'a', top: -200, offLeft: true },
    { path: 'a/b', top: -100 },
  ];
  assert.deepEqual(stickyChain(parents, 0, 22), ['a/b']);
});

test('frozen rows: past the cap, the top stays, the middle folds, the nearest stay', () => {
  const chain = ['a', 'a/b', 'a/b/c', 'a/b/c/d', 'a/b/c/d/e'];
  assert.deepEqual(foldSticky(chain, 5), chain.map((path) => ({ path })));
  assert.deepEqual(foldSticky(chain, 4), [{ path: 'a' }, { more: ['a/b', 'a/b/c'] }, { path: 'a/b/c/d' }, { path: 'a/b/c/d/e' }]);
});
