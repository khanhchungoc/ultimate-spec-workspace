import test from 'node:test';
import assert from 'node:assert/strict';
import { columnDirs, cutMiddle, movedPath, nearestExisting, typeAheadIndex, rootLabel } from '../src/ui/columnModel.ts';

test('there is a column for the root and for each folder down to the target', () => {
  assert.deepEqual(columnDirs(''), ['']);
  assert.deepEqual(columnDirs('a'), ['', 'a']);
  assert.deepEqual(columnDirs('a/b c/d'), ['', 'a', 'a/b c', 'a/b c/d']);
});

test('a removed folder falls back to the nearest parent that is left', () => {
  const left = new Set(['a', 'a/b', 'x/y']);
  const exists = (p: string) => left.has(p);
  assert.equal(nearestExisting('a/b', exists), 'a/b');
  assert.equal(nearestExisting('a/b/c/d', exists), 'a/b');
  assert.equal(nearestExisting('a/gone/b', exists), 'a');
  // A folder below a missing one does not count.
  assert.equal(nearestExisting('x/y', exists), '');
  assert.equal(nearestExisting('', exists), '');
});

test('a rename moves the folder and what is below it, not a neighbour with the same start', () => {
  assert.equal(movedPath('docs', 'docs', 'specs'), 'specs');
  assert.equal(movedPath('docs/a/b.md', 'docs', 'specs'), 'specs/a/b.md');
  assert.equal(movedPath('docs2/a.md', 'docs', 'specs'), 'docs2/a.md');
  assert.equal(movedPath('other', 'docs', 'specs'), 'other');
  assert.equal(movedPath('', 'docs', 'specs'), '');
});

/** One unit for each character. */
const measure = (text: string) => Array.from(text).length;

test('a name that fits, or an unknown width, stays whole', () => {
  assert.equal(cutMiddle('plan.md', 7, measure), 'plan.md');
  assert.equal(cutMiddle('a-very-long-name.md', 0, measure), 'a-very-long-name.md');
  assert.equal(cutMiddle('a-very-long-name.md', -5, measure), 'a-very-long-name.md');
});

test('a long name is cut in the middle and keeps its end', () => {
  const cut = cutMiddle('quarterly-planning-notes-final.md', 20, measure);
  assert.equal(measure(cut), 20);
  assert.match(cut, /^quarterly…/);
  assert.ok(cut.endsWith('s-final.md'), cut);
});

test('in a narrow column the end gives way, and the start stays', () => {
  const cut = cutMiddle('quarterly-planning-notes-final.md', 8, measure);
  assert.equal(measure(cut), 8);
  assert.match(cut, /^qua.*….+$/);
  assert.equal(cutMiddle('abcdefghij', 1, measure), '…');
});

test('a cut does not split an emoji', () => {
  const cut = cutMiddle('😀'.repeat(30), 9, measure);
  assert.equal(measure(cut), 9);
  assert.match(cut, /^(?:😀)+…(?:😀)*$/u);
});

test('typed letters go to the next name that starts with them, and wrap', () => {
  const names = ['alpha', 'Beta', 'bravo', 'charlie'];
  assert.equal(typeAheadIndex(names, 'b', 0), 1);
  assert.equal(typeAheadIndex(names, 'b', 1), 2);
  assert.equal(typeAheadIndex(names, 'B', 2), 1);
  assert.equal(typeAheadIndex(names, 'a', 3), 0);
  // More letters may stay on the current row.
  assert.equal(typeAheadIndex(names, 'br', 2), 2);
  assert.equal(typeAheadIndex(names, 'a', -1), 0);
  assert.equal(typeAheadIndex(names, 'z', 1), -1);
  assert.equal(typeAheadIndex([], 'a', -1), -1);
});

test('the root is named after the one open folder, and "Workspace" with several or without a name', () => {
  assert.equal(rootLabel(false, 'my-specs', '/home/me/other'), 'my-specs');
  assert.equal(rootLabel(false, '', '/home/me/repo/'), 'repo');
  assert.equal(rootLabel(false, '', 'C:\\Users\\me\\repo'), 'repo');
  assert.equal(rootLabel(true, 'my-specs', '/home/me/repo'), 'Workspace');
  assert.equal(rootLabel(false, '', ''), 'Workspace');
});
