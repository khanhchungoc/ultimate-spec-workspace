import test from 'node:test';
import assert from 'node:assert/strict';
import { foldSticky, middleTruncate, stickyChain, treeLabelHtml, treeMiddleLabelHtml } from '../src/ui/treeNames.ts';

test('label markup holds the full name, escaped', () => {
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
  assert.equal(
    treeLabelHtml('guide.md', 'docs/guide'),
    '<span class="sb-label-head"><mark class="sb-search-highlight">guide</mark>.md</span>',
  );
  assert.equal(
    treeLabelHtml('guide.md', 'gd'),
    '<span class="sb-label-head"><mark class="sb-search-highlight">g</mark>ui<mark class="sb-search-highlight">d</mark>e.md</span>',
  );
});

test('middleTruncate keeps start and end with ellipsis and handles short names and Unicode safely', () => {
  assert.equal(middleTruncate('short.md', 20), 'short.md');
  assert.equal(
    middleTruncate('03-payment-checkout-flow-edge-cases-v2.md', 21),
    '03-payment…ases-v2.md',
  );
  // Clamps very small limits to at least 3 chars (1 head + ellipsis + 1 tail).
  assert.equal(middleTruncate('abcdef.md', 1), 'a…d');
  // Surrogate pairs (emoji) are not split in half.
  assert.equal(middleTruncate('🚀🎉alpha-beta-gamma🔥✨', 7), '🚀🎉a…a🔥✨');
});

test('treeMiddleLabelHtml escapes HTML and preserves search highlights in visible segments', () => {
  assert.equal(
    treeMiddleLabelHtml('auth-very-long-middle-section-spec.md', 21, 'spec'),
    'auth-very-…on-<mark class="sb-search-highlight">spec</mark>.md',
  );
  assert.equal(
    treeMiddleLabelHtml('<alpha>-middle-part-<beta>.md', 17),
    '&lt;alpha&gt;-…beta&gt;.md',
  );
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
