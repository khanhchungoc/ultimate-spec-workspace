import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addBookmark, opensAsSpecs, type Bookmark } from '../src/bookmarks.ts';
import { detectSpecs } from '../src/specBoard.ts';
import { isFolderGone, readFolderTree, summarizeFolders } from '../src/specFolders.ts';
import type { FileTreeNode } from '../src/adapter.ts';

test('summarizeFolders counts the items below every folder', () => {
  const items = detectSpecs([
    { path: 'docs/cart/a.epic.md', text: '---\nid: EP-1\n---\n# A\n' },
    { path: 'docs/cart/s.us.md', text: '---\nid: US-1\nepic-id: EP-1\n---\n# S\n' },
    { path: 'docs/pay/b.epic.md', text: '---\nid: EP-2\n---\n# B\n' },
    { path: 'notes/readme.md', text: '# Notes' },
  ]);
  const summary = summarizeFolders(items);
  assert.deepEqual(summary.get('docs'), { state: 'clear', count: 3 });
  assert.deepEqual(summary.get('docs/cart'), { state: 'clear', count: 2 });
  assert.equal(summary.has('notes'), false);
  assert.equal(summary.has(''), false);
  assert.equal(summarizeFolders([]).size, 0);
});

test('a picked folder inside an unread folder is not treated as gone', () => {
  const known = new Set(['docs', '.plan']);
  assert.equal(isFolderGone('old', known, new Set(['.plan'])), true);
  assert.equal(isFolderGone('docs', known, new Set()), false);
  assert.equal(isFolderGone('.plan/phases', known, new Set(['.plan'])), false);
});

test('readFolderTree reads nested unread folders and skips build folders', async () => {
  const asked: string[] = [];
  const tree = await readFolderTree(async (dir): Promise<FileTreeNode[]> => {
    asked.push(dir);
    return dir === 'x'
      ? [{ kind: 'dir', name: 'y', path: 'x/y', lazy: true }, { kind: 'dir', name: 'node_modules', path: 'x/node_modules', lazy: true }]
      : [{ kind: 'file', name: 'a.md', path: `${dir}/a.md` }];
  }, 'x');
  assert.deepEqual(asked, ['x', 'x/y']);
  assert.equal(tree[0].children?.[0].path, 'x/y/a.md');
});

test('one folder can have a normal and a specs bookmark; old bookmarks stay normal', () => {
  const old: Bookmark = { id: '1', absPath: '/w/a', kind: 'dir', label: 'a', createdAt: 0 };
  const first = addBookmark([old], { absPath: '/w/a', kind: 'dir', label: 'a' });
  assert.equal(first.added, false);
  const specs = addBookmark([old], { absPath: '/w/a', kind: 'dir', label: 'a', specs: true });
  assert.equal(specs.added, true);
  assert.equal(addBookmark(specs.list, { absPath: '/w/a', kind: 'dir', label: 'a', specs: true }).added, false);
  assert.equal(opensAsSpecs(old), false);
  assert.equal(opensAsSpecs(specs.bookmark), true);
  assert.equal(opensAsSpecs({ kind: 'dir', specs: 'yes' as never }), false);
});
