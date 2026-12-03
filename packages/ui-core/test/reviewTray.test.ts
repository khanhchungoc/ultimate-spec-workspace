import test from 'node:test';
import assert from 'node:assert/strict';
import { computeComposerPosition, formatComposerQuote, formatReviewNotice, formatTrayHint } from '../src/ui/reviewTray.ts';

const vp = { width: 1000, height: 800 };
const size = { width: 300, height: 200 };

test('places below anchor when it fits', () => {
  const pos = computeComposerPosition({ top: 100, left: 50, bottom: 120, right: 200 }, size, vp);
  assert.deepEqual(pos, { top: 128, left: 50 });
});

test('flips above when below does not fit', () => {
  const pos = computeComposerPosition({ top: 600, left: 50, bottom: 650, right: 200 }, size, vp);
  assert.deepEqual(pos, { top: 392, left: 50 });
});

test('clamps left and right edges', () => {
  const a = { top: 100, left: -40, bottom: 120, right: 10 };
  assert.equal(computeComposerPosition(a, size, vp).left, 8);
  const b = { top: 100, left: 950, bottom: 120, right: 990 };
  assert.equal(computeComposerPosition(b, size, vp).left, 692);
});

test('clamps inside viewport when neither side fits', () => {
  const pos = computeComposerPosition({ top: 150, left: 50, bottom: 350, right: 200 }, size, { width: 1000, height: 500 });
  assert.equal(pos.top, 292);
  const tiny = computeComposerPosition({ top: 50, left: 50, bottom: 80, right: 100 }, size, { width: 1000, height: 150 });
  assert.equal(tiny.top, 8);
});

test('formatTrayHint mentions snips only when supported', () => {
  assert.equal(
    formatTrayHint(false),
    'Notes copy to clipboard automatically. Select text, click a block, or use the note button on a file in Files.'
  );
  assert.match(formatTrayHint(true), /drag a box on an image or diagram/);
});

test('formatTrayHint does not promise Esc exits review mode', () => {
  assert.doesNotMatch(formatTrayHint(true), /Esc/);
});

test('formatComposerQuote keeps first two lines and ellipsises the rest', () => {
  assert.equal(formatComposerQuote('one\n\n  two  \nthree'), 'one\ntwo…');
  assert.equal(formatComposerQuote('one\ntwo'), 'one\ntwo');
  assert.equal(formatComposerQuote('x'.repeat(300)).length, 160);
  assert.ok(formatComposerQuote('x'.repeat(300)).endsWith('…'));
  assert.equal(formatComposerQuote(''), '');
});

test('formatReviewNotice names the file in plain English', () => {
  assert.equal(
    formatReviewNotice('docs/img/diagram.png'),
    "Can't quote inside diagram.png. It opened outside the spec browser. You can add a whole-file note from the file browser."
  );
});
