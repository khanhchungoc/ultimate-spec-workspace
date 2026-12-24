import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followMovesInBookmarks } from '../src/bookmarkMoves.ts';
import { makeMover } from '../../shared/src/linkRewrite.ts';

const bm = (id: string, absPath: string, extra: Record<string, unknown> = {}) => ({ id, absPath, kind: 'file', label: id, createdAt: 1, ...extra });

test('a bookmark on a moved file follows it and keeps its anchor and folder', () => {
  const list = [
    bm('a', '/w/specs/password-rules.md', { anchor: { headingSlug: 'password-requirements' }, parentId: 'f1' }),
    bm('b', '/w/specs/other.md'),
  ];
  const next = followMovesInBookmarks(list, makeMover([{ from: '/w/specs/password-rules.md', to: '/w/specs/reference/password-rules.md' }]));
  assert.deepEqual(next, [
    bm('a', '/w/specs/reference/password-rules.md', { anchor: { headingSlug: 'password-requirements' }, parentId: 'f1' }),
    list[1],
  ]);
});

test('bookmarks inside a moved or renamed folder, and on the folder itself, follow it', () => {
  const list = [bm('dir', '/w/specs/old', { kind: 'dir' }), bm('in', '/w/specs/old/deep/a.md'), bm('near', '/w/specs/older/a.md')];
  const next = followMovesInBookmarks(list, makeMover([{ from: '/w/specs/old', to: '/w/archive/new' }]));
  assert.deepEqual(
    next?.map((b) => (b as { absPath: string }).absPath),
    ['/w/archive/new', '/w/archive/new/deep/a.md', '/w/specs/older/a.md']
  );
});

test('case-insensitive paths match on Windows-style workspaces', () => {
  const next = followMovesInBookmarks([bm('a', 'C:/W/Specs/A.md')], makeMover([{ from: 'c:/w/specs/a.md', to: 'c:/w/b.md' }], true));
  assert.equal((next?.[0] as { absPath: string }).absPath, 'c:/w/b.md');
});

test('null when nothing points at a moved item, or the stored value is not a list', () => {
  const mover = makeMover([{ from: '/w/x.md', to: '/w/y.md' }]);
  assert.equal(followMovesInBookmarks([bm('a', '/w/a.md')], mover), null);
  assert.equal(followMovesInBookmarks(undefined, mover), null);
  assert.equal(followMovesInBookmarks([null, { label: 'no path' }], mover), null);
});
