import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeMarkerHtml,
  groupNoteSlot,
  noMatchHtml,
  reviewCountPillHtml,
} from '../src/ui/fileBrowserChrome.ts';
import { createFileActivityTracker } from '../src/ui/fileActivity.ts';

test('review count pill: accent pill with a plural-aware label, none for zero', () => {
  assert.equal(reviewCountPillHtml(0), '');
  assert.match(reviewCountPillHtml(1), /class="sb-tree-note-count"[^>]*aria-label="1 review note">1</);
  assert.match(reviewCountPillHtml(3), /aria-label="3 review notes">3</);
});

test('add-note button shares one slot with the count pill', () => {
  const pill = reviewCountPillHtml(3);
  const btn = '<button class="sb-tree-note-btn" type="button" data-add-file-note="a.md">x</button>';
  const marker = '<span class="sb-tree-change" data-kind="changed">M</span>';
  const out = groupNoteSlot(pill + btn + marker);
  assert.equal(out, `<span class="sb-tree-note-slot">${pill}${btn}</span>${marker}`);
  // No button: markup untouched. Button without count: slot holds just the button.
  assert.equal(groupNoteSlot(pill + marker), pill + marker);
  assert.equal(groupNoteSlot(btn), `<span class="sb-tree-note-slot">${btn}</span>`);
});

test('no-match message quotes the escaped query', () => {
  const html = noMatchHtml('  <b>x  ');
  assert.match(html, /No files match/);
  assert.match(html, /&lt;b&gt;x/);
  assert.doesNotMatch(html, /<b>/);
});

test('changed file gets a letter marker; its parent folder only a faint dot', () => {
  const tracker = createFileActivityTracker(() => 0);
  tracker.record('domains/payments/checkout/spec.md', 'other.md', 'changed');
  const file = changeMarkerHtml(false, tracker.stateOf('domains/payments/checkout/spec.md'));
  assert.match(file.cls, /has-change/);
  assert.match(file.html, /data-kind="changed"[^>]*>.*<svg/);
  const dir = changeMarkerHtml(true, tracker.stateUnder('domains/payments'));
  assert.match(dir.cls, /has-change/);
  assert.match(dir.html, /data-kind="folder"/);
  assert.doesNotMatch(dir.html, /<svg/);
  assert.deepEqual(changeMarkerHtml(false, null), { cls: '', html: '' });
});

test('updating files keep the pulse class', () => {
  const m = changeMarkerHtml(false, { kind: 'created', updating: true });
  assert.match(m.cls, /is-updating/);
  assert.match(m.html, /data-kind="created"[^>]*>.*<svg/);
  const d = changeMarkerHtml(false, { kind: 'deleted', updating: false });
  assert.match(d.html, /data-kind="deleted"[^>]*>.*<svg/);
  const c = changeMarkerHtml(false, { kind: 'conflicted', updating: false });
  assert.match(c.html, /data-kind="conflicted"[^>]*>.*<svg/);
});
