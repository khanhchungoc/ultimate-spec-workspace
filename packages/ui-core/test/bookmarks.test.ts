import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBookmark, removeBookmark, renameBookmark, resolveBookmark, clipboardText,
  findBlockIndex, makeTextHint, toAbsPath, normalizePath, type Bookmark,
} from '../src/bookmarks.ts';

const base = { absPath: '/w/specs/a.md', kind: 'file' as const, label: 'A' };

test('add dedupes same path and anchor, keeps different anchors', () => {
  const r1 = addBookmark([], base, 1);
  const r2 = addBookmark(r1.list, base, 2);
  assert.equal(r2.added, false);
  assert.equal(r2.list.length, 1);
  const r3 = addBookmark(r2.list, { ...base, anchor: { headingSlug: 'x' } }, 3);
  assert.equal(r3.list.length, 2);
  assert.notEqual(r3.list[0].id, r3.list[1].id);
});

test('remove and rename', () => {
  const { list, bookmark } = addBookmark([], base, 1);
  assert.equal(renameBookmark(list, bookmark.id, '  B ')[0].label, 'B');
  assert.equal(renameBookmark(list, bookmark.id, '   ')[0].label, 'A');
  assert.deepEqual(removeBookmark(list, bookmark.id), []);
});

test('paths normalise and join', () => {
  assert.equal(normalizePath('C:\\w\\specs\\'), 'C:/w/specs');
  assert.equal(toAbsPath('/w/', 'specs/a.md'), '/w/specs/a.md');
  assert.equal(toAbsPath('/w', ''), '/w');
});

test('resolve: ok, outside root, and not in tree', () => {
  const b = (absPath: string): Bookmark => ({ ...base, id: 'i', createdAt: 0, absPath });
  const known = new Set(['specs', 'specs/a.md']);
  assert.deepEqual(resolveBookmark(b('/w/specs/a.md'), '/w', known), { status: 'ok', relPath: 'specs/a.md' });
  assert.deepEqual(resolveBookmark(b('/w/specs'), '/w', known), { status: 'ok', relPath: 'specs' });
  assert.equal(resolveBookmark(b('/other/specs/a.md'), '/w', known).status, 'missing');
  assert.equal(resolveBookmark(b('/wx/specs/a.md'), '/w', known).status, 'missing');
  assert.equal(resolveBookmark(b('/w/gone.md'), '/w', known).status, 'missing');
});

test('clipboard text includes heading slug only', () => {
  assert.equal(clipboardText(base), '/w/specs/a.md');
  assert.equal(clipboardText({ ...base, anchor: { headingSlug: 'intro' } }), '/w/specs/a.md#intro');
  assert.equal(clipboardText({ ...base, anchor: { blockIndex: 2 } }), '/w/specs/a.md');
});

test('block lookup: hint beats index, index fallback, else -1', () => {
  const texts = ['Alpha  one', 'Beta two', 'Gamma'];
  assert.equal(findBlockIndex({ textHint: makeTextHint('Beta two'), blockIndex: 0 }, texts), 1);
  assert.equal(findBlockIndex({ textHint: 'gone', blockIndex: 2 }, texts), 2);
  assert.equal(findBlockIndex({ textHint: 'gone', blockIndex: 9 }, texts), -1);
  assert.equal(findBlockIndex({}, texts), -1);
  assert.equal(makeTextHint('x'.repeat(100)).length, 60);
});
