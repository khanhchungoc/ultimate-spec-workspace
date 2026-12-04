import test from 'node:test';
import assert from 'node:assert/strict';
import { createChangesTracker } from '../src/ui/changesTracker.ts';
import { UPDATING_WINDOW_MS } from '../src/ui/fileActivity.ts';
import type { FileChangeSummary } from '../src/diff/changeSummary.ts';

const sum = (path: string): FileChangeSummary => ({
  path,
  status: 'changed',
  changeCount: 0,
  linesAdded: 1,
  linesRemoved: 0,
  lines: [],
});

function setup() {
  let t = 1000;
  const tr = createChangesTracker(() => t);
  return { tr, advance: (ms: number) => (t += ms), at: () => t };
}

test('settle timing with injected clock', () => {
  const { tr, advance, at } = setup();
  assert.equal(tr.nextSettleAt(), null);
  tr.noteWrite('a.md');
  assert.equal(tr.isChanging('a.md'), true);
  assert.equal(tr.anyChanging(), true);
  assert.equal(tr.nextSettleAt(), at() + UPDATING_WINDOW_MS);
  advance(UPDATING_WINDOW_MS - 1);
  assert.equal(tr.isChanging('a.md'), true);
  advance(1);
  assert.equal(tr.isChanging('a.md'), false);
  assert.equal(tr.anyChanging(), false);
  assert.equal(tr.nextSettleAt(), null);
});

test('nextSettleAt is the earliest changing file; explicit at is honored', () => {
  const { tr, at } = setup();
  tr.noteWrite('a.md', at() - 3000);
  tr.noteWrite('b.md', at());
  assert.equal(tr.nextSettleAt(), at() - 3000 + UPDATING_WINDOW_MS);
  tr.noteWrite('old.md', at() - 10_000);
  assert.equal(tr.isChanging('old.md'), false);
});

test('write before summary is remembered', () => {
  const { tr } = setup();
  tr.noteWrite('a.md');
  tr.update('a.md', sum('a.md'));
  assert.equal(tr.list([])[0].changing, true);
});

test('list: open first in given order, then folder then name, case-insensitive', () => {
  const { tr } = setup();
  for (const p of ['z.md', 'b/y.md', 'B/a.md', 'a/c.md', 'a/B.md', 'open2.md', 'open1.md']) tr.update(p, sum(p));
  const items = tr.list(['open1.md', 'missing.md', 'open2.md']);
  assert.deepEqual(
    items.map((i) => i.summary.path),
    ['open1.md', 'open2.md', 'z.md', 'a/B.md', 'a/c.md', 'B/a.md', 'b/y.md']
  );
  assert.deepEqual(items.map((i) => i.open), [true, true, false, false, false, false, false]);
  assert.equal(tr.count(), 7);
});

test('update(null) removes', () => {
  const { tr } = setup();
  tr.update('a.md', sum('a.md'));
  tr.update('a.md', null);
  assert.equal(tr.get('a.md'), undefined);
  assert.equal(tr.count(), 0);
});

test('move file and folder prefix, not look-alike prefix', () => {
  const { tr } = setup();
  for (const p of ['f.md', 'a/b/x.md', 'a/bc/y.md']) tr.update(p, sum(p));
  tr.noteWrite('a/b/x.md');
  tr.move('f.md', 'g.md');
  assert.equal(tr.get('f.md'), undefined);
  assert.equal(tr.get('g.md')?.path, 'g.md');
  tr.move('a/b', 'a/z');
  assert.equal(tr.get('a/b/x.md'), undefined);
  assert.equal(tr.get('a/z/x.md')?.path, 'a/z/x.md');
  assert.ok(tr.get('a/bc/y.md'));
  assert.equal(tr.isChanging('a/z/x.md'), true);
  assert.equal(tr.isChanging('a/b/x.md'), false);
});

test('clear', () => {
  const { tr } = setup();
  tr.update('a.md', sum('a.md'));
  tr.noteWrite('a.md');
  tr.clear();
  assert.equal(tr.count(), 0);
  assert.equal(tr.anyChanging(), false);
});
