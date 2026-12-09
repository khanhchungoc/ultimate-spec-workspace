import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGitStatusPorcelain } from '../src/gitStatus.ts';

test('parseGitStatusPorcelain parses modified, added, deleted, untracked, renamed, and conflicted entries', () => {
  const raw = [
    ' M specs/auth.md',
    'M  specs/staged.md',
    'A  specs/new.md',
    ' D specs/old.md',
    '?? specs/untracked.md',
    'R  specs/renamed-new.md\0specs/renamed-old.md',
    'UU specs/conflict.md',
    '',
  ].join('\0');

  assert.deepEqual(parseGitStatusPorcelain(raw), [
    { path: 'specs/auth.md', status: 'modified', staged: false },
    { path: 'specs/staged.md', status: 'modified', staged: true },
    { path: 'specs/new.md', status: 'added', staged: true },
    { path: 'specs/old.md', status: 'deleted', staged: false },
    { path: 'specs/untracked.md', status: 'untracked', staged: false },
    { path: 'specs/renamed-new.md', status: 'modified', staged: true },
    { path: 'specs/conflict.md', status: 'conflicted', staged: false },
  ]);
});

test('parseGitStatusPorcelain applies pathPrefix for multi-root or nested repo', () => {
  const raw = ' M docs/a.md\0?? b.txt\0';
  assert.deepEqual(parseGitStatusPorcelain(raw, 'repo-one'), [
    { path: 'repo-one/docs/a.md', status: 'modified', staged: false },
    { path: 'repo-one/b.txt', status: 'untracked', staged: false },
  ]);
});
