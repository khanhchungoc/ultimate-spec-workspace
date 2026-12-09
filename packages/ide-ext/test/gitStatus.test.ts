import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ensureGitIgnoreEntry,
  hasGitRemote,
  initGitRepo,
  parseGitStatusPorcelain,
  setGitIdentity,
  stageCommitAndPush,
} from '../src/gitStatus.ts';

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

test('ensureGitIgnoreEntry appends once without duplicates', async () => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitignore-'));
  try {
    await ensureGitIgnoreEntry(tmp, '.spec-review/');
    await ensureGitIgnoreEntry(tmp, '.spec-review/');
    const content = await fs.promises.readFile(path.join(tmp, '.gitignore'), 'utf8');
    assert.equal(content, '.spec-review/\n');
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});

test('initGitRepo, hasGitRemote, and local-only stageCommitAndPush work without a remote', async () => {
  let hasGit = true;
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
  } catch {
    hasGit = false;
  }
  if (!hasGit) return;

  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitinit-'));
  try {
    await fs.promises.writeFile(path.join(tmp, 'spec.md'), '# Spec\n', 'utf8');
    // Pre-init identity locally after git init isn't possible before init, so init first or use temp HOME;
    // here we run git init + local identity + commit via initGitRepo if global identity exists, else skip.
    execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
    await setGitIdentity('git', tmp, 'Test BA', 'ba@local.spec', false);
    const res = await initGitRepo('git', tmp);
    assert.equal(res.ok, true);
    assert.equal(await hasGitRemote('git', tmp), false);

    await fs.promises.writeFile(path.join(tmp, 'spec.md'), '# Spec\n\nUpdated\n', 'utf8');
    const commitRes = await stageCommitAndPush('git', tmp, 'Update spec', { push: false });
    assert.deepEqual(commitRes, { committed: true, pushed: false, noRemote: true });
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});
