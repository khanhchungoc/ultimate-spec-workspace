import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBookmark, removeBookmark, renameBookmark, resolveBookmark, clipboardText,
  findBlockIndex, makeTextHint, toAbsPath, normalizePath,
  addFolder, renameFolder, isDescendantFolder, deleteFolder, moveBookmark, moveFolder,
  buildBookmarkTree, touchRecent, pruneRecentBookmarks, findBookmark, collectKnownPaths,
  type Bookmark, type BookmarkFolder,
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

test('folders: add, rename, empty-name no-op, unique ids', () => {
  const empty = addFolder([], '   ', undefined, 100);
  assert.equal(empty.folder, null);
  assert.deepEqual(empty.folders, []);

  const r1 = addFolder([], '  Specs  ', undefined, 100);
  assert.ok(r1.folder);
  assert.equal(r1.folder.name, 'Specs');
  assert.equal(r1.folder.id, `bmf-${(100).toString(36)}-0`);
  assert.equal(r1.folder.parentId, undefined);

  const r2 = addFolder(r1.folders, 'API', r1.folder.id, 100);
  assert.ok(r2.folder);
  assert.equal(r2.folder.parentId, r1.folder.id);
  assert.notEqual(r2.folder.id, r1.folder.id);

  const renamed = renameFolder(r2.folders, r1.folder.id, '  Architecture  ');
  assert.equal(renamed[0].name, 'Architecture');
  assert.equal(renameFolder(renamed, r1.folder.id, '   ')[0].name, 'Architecture');
});

test('isDescendantFolder detects self, nested descendants, and cycles', () => {
  const folders: BookmarkFolder[] = [
    { id: 'f1', name: 'Root', createdAt: 1 },
    { id: 'f2', name: 'Child', parentId: 'f1', createdAt: 2 },
    { id: 'f3', name: 'Grandchild', parentId: 'f2', createdAt: 3 },
    { id: 'other', name: 'Other', createdAt: 4 },
  ];
  assert.equal(isDescendantFolder(folders, 'f1', 'f1'), true);
  assert.equal(isDescendantFolder(folders, 'f3', 'f1'), true);
  assert.equal(isDescendantFolder(folders, 'f1', 'f3'), false);
  assert.equal(isDescendantFolder(folders, 'other', 'f1'), false);

  const cyclic: BookmarkFolder[] = [
    { id: 'a', name: 'A', parentId: 'b', createdAt: 1 },
    { id: 'b', name: 'B', parentId: 'a', createdAt: 2 },
  ];
  assert.equal(isDescendantFolder(cyclic, 'a', 'other'), false);
  assert.equal(isDescendantFolder(cyclic, 'a', 'b'), true);
});

test('deleteFolder: move-up vs delete-all', () => {
  const folders: BookmarkFolder[] = [
    { id: 'root', name: 'Root', createdAt: 1 },
    { id: 'mid', name: 'Mid', parentId: 'root', createdAt: 2 },
    { id: 'leaf', name: 'Leaf', parentId: 'mid', createdAt: 3 },
  ];
  const bookmarks: Bookmark[] = [
    { ...base, id: 'b1', parentId: 'mid', createdAt: 1 },
    { ...base, id: 'b2', absPath: '/w/specs/b.md', parentId: 'leaf', createdAt: 2 },
    { ...base, id: 'b3', absPath: '/w/specs/c.md', createdAt: 3 },
  ];

  const movedUp = deleteFolder(folders, bookmarks, 'mid', 'move-up');
  assert.deepEqual(movedUp.folders.map((f) => f.id), ['root', 'leaf']);
  assert.equal(movedUp.folders.find((f) => f.id === 'leaf')?.parentId, 'root');
  assert.equal(movedUp.bookmarks.find((b) => b.id === 'b1')?.parentId, 'root');
  assert.equal(movedUp.bookmarks.find((b) => b.id === 'b2')?.parentId, 'leaf');

  const movedToRoot = deleteFolder(folders, bookmarks, 'root', 'move-up');
  assert.equal(movedToRoot.folders.find((f) => f.id === 'mid')?.parentId, undefined);

  const deletedAll = deleteFolder(folders, bookmarks, 'mid', 'delete-all');
  assert.deepEqual(deletedAll.folders.map((f) => f.id), ['root']);
  assert.deepEqual(deletedAll.bookmarks.map((b) => b.id), ['b3']);

  const unknown = deleteFolder(folders, bookmarks, 'missing', 'delete-all');
  assert.equal(unknown.folders, folders);
  assert.equal(unknown.bookmarks, bookmarks);
});

test('moveBookmark and moveFolder enforce valid targets and reject cycles', () => {
  const folders: BookmarkFolder[] = [
    { id: 'f1', name: 'F1', createdAt: 1 },
    { id: 'f2', name: 'F2', parentId: 'f1', createdAt: 2 },
    { id: 'f3', name: 'F3', createdAt: 3 },
  ];
  const bookmarks: Bookmark[] = [{ ...base, id: 'b1', createdAt: 1 }];

  const movedBm = moveBookmark(bookmarks, 'b1', 'f1', folders);
  assert.equal(movedBm[0].parentId, 'f1');
  assert.equal(moveBookmark(movedBm, 'b1', 'nonexistent', folders), movedBm);
  assert.equal(moveBookmark(movedBm, 'b1', undefined, folders)[0].parentId, undefined);

  assert.equal(moveFolder(folders, 'f1', 'f1'), folders);
  assert.equal(moveFolder(folders, 'f1', 'f2'), folders);
  assert.equal(moveFolder(folders, 'f1', 'nope'), folders);

  const reparented = moveFolder(folders, 'f1', 'f3');
  assert.equal(reparented.find((f) => f.id === 'f1')?.parentId, 'f3');
  const toRoot = moveFolder(reparented, 'f2');
  assert.equal(toRoot.find((f) => f.id === 'f2')?.parentId, undefined);
});

test('buildBookmarkTree nests folders before bookmarks, rescues orphans and cycles', () => {
  const folders: BookmarkFolder[] = [
    { id: 'f1', name: 'Specs', createdAt: 1 },
    { id: 'f2', name: 'Auth', parentId: 'f1', createdAt: 2 },
    { id: 'orphan', name: 'Orphan', parentId: 'gone', createdAt: 3 },
    { id: 'cyc1', name: 'Cyc1', parentId: 'cyc2', createdAt: 4 },
    { id: 'cyc2', name: 'Cyc2', parentId: 'cyc1', createdAt: 5 },
  ];
  const bookmarks: Bookmark[] = [
    { ...base, id: 'b-root', createdAt: 1 },
    { ...base, id: 'b-auth', absPath: '/w/specs/auth.md', parentId: 'f2', createdAt: 2 },
    { ...base, id: 'b-orphan', absPath: '/w/specs/o.md', parentId: 'gone', createdAt: 3 },
  ];

  const tree = buildBookmarkTree(folders, bookmarks);
  const rootKinds = tree.map((n) => n.kind);
  assert.equal(rootKinds.lastIndexOf('folder') < rootKinds.indexOf('bookmark'), true);

  const specsNode = tree.find((n) => n.kind === 'folder' && n.folder.id === 'f1');
  assert.ok(specsNode && specsNode.kind === 'folder');
  assert.equal(specsNode.children.length, 1);
  assert.equal(specsNode.children[0].kind, 'folder');
  if (specsNode.children[0].kind === 'folder') {
    assert.equal(specsNode.children[0].children[0].kind, 'bookmark');
  }

  assert.ok(tree.some((n) => n.kind === 'folder' && n.folder.id === 'orphan'));
  assert.ok(tree.some((n) => n.kind === 'folder' && n.folder.id === 'cyc1'));
  assert.ok(tree.some((n) => n.kind === 'bookmark' && n.bookmark.id === 'b-orphan'));
});

test('touchRecent, pruneRecentBookmarks, findBookmark, collectKnownPaths', () => {
  assert.deepEqual(touchRecent(undefined, 'a'), ['a']);
  assert.deepEqual(touchRecent(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  assert.deepEqual(touchRecent(['1', '2', '3'], '4', 3), ['4', '1', '2']);

  const list: Bookmark[] = [
    { ...base, id: 'b1', createdAt: 1 },
    { ...base, id: 'b2', anchor: { headingSlug: 'sec' }, createdAt: 2 },
  ];
  assert.deepEqual(pruneRecentBookmarks(['b2', 'deleted', 'b1'], list), ['b2', 'b1']);
  assert.deepEqual(pruneRecentBookmarks(undefined, list), []);

  assert.equal(findBookmark(list, '/w/specs/a.md/')?.id, 'b1');
  assert.equal(findBookmark(list, '/w/specs/a.md', { headingSlug: 'sec' })?.id, 'b2');
  assert.equal(findBookmark(list, '/w/specs/missing.md'), undefined);

  const known = collectKnownPaths([
    {
      path: 'specs',
      kind: 'dir',
      children: [{ path: 'specs/a.md', kind: 'file' }],
    },
    { path: '/README.md', kind: 'file' },
  ]);
  assert.deepEqual([...known].sort(), ['', 'README.md', 'specs', 'specs/a.md']);
});
