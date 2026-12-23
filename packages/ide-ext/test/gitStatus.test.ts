import './gitTestEnv.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  discardGitChanges,
  ensureGitIgnoreEntry,
  getGitWorkingChanges,
  hasGitRemote,
  initGitRepo,
  mapRepoChangesToWorkspaceRoot,
  openRepoScopes,
  parseGitStatusPorcelain,
  resolveGitRepoRoot,
  setGitIdentity,
  stageCommitAndPush,
  suggestCommitMessage,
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

test('resolveGitRepoRoot and getGitWorkingChanges read status without optional locks', async () => {
  let hasGit = true;
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
  } catch {
    hasGit = false;
  }
  if (!hasGit) return;

  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitstatus-'));
  try {
    execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
    await setGitIdentity('git', tmp, 'Test BA', 'ba@local.spec', false);
    await fs.promises.mkdir(path.join(tmp, 'specs'), { recursive: true });
    await fs.promises.writeFile(path.join(tmp, 'specs', 'a.md'), '# A\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });

    await fs.promises.writeFile(path.join(tmp, 'specs', 'a.md'), '# A2\n', 'utf8');
    await fs.promises.writeFile(path.join(tmp, 'specs', 'b.md'), '# B\n', 'utf8');

    const root = await resolveGitRepoRoot('git', path.join(tmp, 'specs'));
    assert.equal(root ? fs.realpathSync.native(root) : null, fs.realpathSync.native(tmp));

    const changes = await getGitWorkingChanges('git', tmp);
    assert.deepEqual(changes, [
      { path: 'specs/a.md', status: 'modified', staged: false },
      { path: 'specs/b.md', status: 'untracked', staged: false },
    ]);
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});

test('discardGitChanges reverts modified/deleted/staged files, removes untracked files, and supports folder/all scope', async () => {
  let hasGit = true;
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
  } catch {
    hasGit = false;
  }
  if (!hasGit) return;

  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitdiscard-'));
  try {
    execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
    await setGitIdentity('git', tmp, 'Test BA', 'ba@local.spec', false);
    await fs.promises.mkdir(path.join(tmp, 'specs'), { recursive: true });
    await fs.promises.mkdir(path.join(tmp, 'docs'), { recursive: true });
    await fs.promises.writeFile(path.join(tmp, 'specs', 'a.md'), '# A\n', 'utf8');
    await fs.promises.writeFile(path.join(tmp, 'specs', 'del.md'), '# Del\n', 'utf8');
    await fs.promises.writeFile(path.join(tmp, 'docs', 'd.md'), '# D\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });

    // Create modified, deleted, staged-new, and untracked changes.
    await fs.promises.writeFile(path.join(tmp, 'specs', 'a.md'), '# A edited\n', 'utf8');
    await fs.promises.unlink(path.join(tmp, 'specs', 'del.md'));
    await fs.promises.writeFile(path.join(tmp, 'specs', 'new-staged.md'), '# Staged\n', 'utf8');
    execFileSync('git', ['add', 'specs/new-staged.md'], { cwd: tmp, stdio: 'ignore' });
    await fs.promises.writeFile(path.join(tmp, 'docs', 'd.md'), '# D edited\n', 'utf8');
    await fs.promises.writeFile(path.join(tmp, 'docs', 'untracked.md'), '# Untracked\n', 'utf8');

    // Discard single staged new file.
    assert.deepEqual(await discardGitChanges('git', tmp, 'specs/new-staged.md'), { discarded: true });
    assert.equal(fs.existsSync(path.join(tmp, 'specs', 'new-staged.md')), false);

    // Discard entire specs folder (reverts specs/a.md and restores specs/del.md, leaves docs/ untouched).
    assert.deepEqual(await discardGitChanges('git', tmp, 'specs'), { discarded: true });
    assert.equal(await fs.promises.readFile(path.join(tmp, 'specs', 'a.md'), 'utf8'), '# A\n');
    assert.equal(await fs.promises.readFile(path.join(tmp, 'specs', 'del.md'), 'utf8'), '# Del\n');
    assert.equal((await getGitWorkingChanges('git', tmp)).length, 2);

    // Discard all remaining changes.
    assert.deepEqual(await discardGitChanges('git', tmp), { discarded: true });
    assert.equal(await fs.promises.readFile(path.join(tmp, 'docs', 'd.md'), 'utf8'), '# D\n');
    assert.equal(fs.existsSync(path.join(tmp, 'docs', 'untracked.md')), false);
    assert.deepEqual(await getGitWorkingChanges('git', tmp), []);
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});

test('stageCommitAndPush commits and sets upstream when pushing a branch with no upstream tracking', async () => {
  let hasGit = true;
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
  } catch {
    hasGit = false;
  }
  if (!hasGit) return;

  const remoteDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitremote-'));
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitwork-'));
  try {
    execFileSync('git', ['init', '--bare'], { cwd: remoteDir, stdio: 'ignore' });
    execFileSync('git', ['init'], { cwd: workDir, stdio: 'ignore' });
    await setGitIdentity('git', workDir, 'Test BA', 'ba@local.spec', false);
    execFileSync('git', ['remote', 'add', 'origin', remoteDir], { cwd: workDir, stdio: 'ignore' });
    await fs.promises.writeFile(path.join(workDir, 'spec.md'), '# Spec\n', 'utf8');

    const res = await stageCommitAndPush('git', workDir, 'Initial spec', { push: true });
    assert.deepEqual(res, { committed: true, pushed: true });

    const remoteLog = execFileSync('git', ['log', '--oneline', '-1'], {
      cwd: remoteDir,
      encoding: 'utf8',
    }).trim();
    assert.match(remoteLog, /Initial spec/);
  } finally {
    await fs.promises.rm(remoteDir, { recursive: true, force: true });
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
});

test('suggestCommitMessage builds concise prefilled messages from working changes', () => {
  assert.equal(suggestCommitMessage([]), 'Update specs');
  assert.equal(
    suggestCommitMessage([{ path: 'specs/auth.md', status: 'modified', staged: false }]),
    'Update auth.md'
  );
  assert.equal(
    suggestCommitMessage([{ path: 'specs/new.md', status: 'untracked', staged: false }]),
    'Add new.md'
  );
  assert.equal(
    suggestCommitMessage([{ path: 'specs/old.md', status: 'deleted', staged: true }]),
    'Remove old.md'
  );
  assert.equal(
    suggestCommitMessage([
      { path: 'specs/a.md', status: 'added', staged: true },
      { path: 'specs/b.md', status: 'untracked', staged: false },
    ]),
    'Add a.md and b.md'
  );
  assert.equal(
    suggestCommitMessage([
      { path: 'specs/a.md', status: 'modified', staged: false },
      { path: 'specs/b.md', status: 'added', staged: true },
      { path: 'specs/c.md', status: 'deleted', staged: false },
    ]),
    'Update a.md, b.md (+1 more)'
  );
});

test('mapRepoChangesToWorkspaceRoot rebases ancestor repo changes and filters outside files', () => {
  const repoRoot = '/tmp/monorepo';
  const workspaceRoot = '/tmp/monorepo/apps/docs';
  const changes = [
    { path: 'apps/docs/guide.md', status: 'modified' as const, staged: false },
    { path: 'apps/docs/nested/api.md', status: 'untracked' as const, staged: false },
    { path: 'apps/web/index.ts', status: 'modified' as const, staged: true },
    { path: 'README.md', status: 'modified' as const, staged: false },
  ];

  // Single-root workspace (no prefix)
  assert.deepEqual(mapRepoChangesToWorkspaceRoot(changes, repoRoot, workspaceRoot), [
    { path: 'guide.md', status: 'modified', staged: false },
    { path: 'nested/api.md', status: 'untracked', staged: false },
  ]);

  // Multi-root workspace (with folder prefix)
  assert.deepEqual(mapRepoChangesToWorkspaceRoot(changes, repoRoot, workspaceRoot, 'docs'), [
    { path: 'docs/guide.md', status: 'modified', staged: false },
    { path: 'docs/nested/api.md', status: 'untracked', staged: false },
  ]);

  // Same root (repoRoot === workspaceRoot)
  assert.deepEqual(mapRepoChangesToWorkspaceRoot(changes, repoRoot, repoRoot, 'mono'), [
    { path: 'mono/apps/docs/guide.md', status: 'modified', staged: false },
    { path: 'mono/apps/docs/nested/api.md', status: 'untracked', staged: false },
    { path: 'mono/apps/web/index.ts', status: 'modified', staged: true },
    { path: 'mono/README.md', status: 'modified', staged: false },
  ]);

  // Disjoint workspace outside repoRoot
  assert.deepEqual(mapRepoChangesToWorkspaceRoot(changes, repoRoot, '/tmp/other-repo'), []);
});

test('mapRepoChangesToWorkspaceRoot handles symlinked workspaceRoot inside repoRoot', async () => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitmap-'));
  try {
    const repoRoot = path.join(tmp, 'repo');
    const subDir = path.join(repoRoot, 'sub');
    const linkDir = path.join(tmp, 'link-sub');
    await fs.promises.mkdir(subDir, { recursive: true });
    await fs.promises.symlink(subDir, linkDir);

    const changes = [
      { path: 'sub/a.md', status: 'modified' as const, staged: false },
      { path: 'other/b.md', status: 'modified' as const, staged: false },
    ];
    assert.deepEqual(mapRepoChangesToWorkspaceRoot(changes, repoRoot, linkDir), [
      { path: 'a.md', status: 'modified', staged: false },
    ]);
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});

test('discard and commit stay inside the opened folder when the repository is larger', async () => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitscope-'));
  const write = (rel: string, text: string) => fs.promises.writeFile(path.join(tmp, rel), text, 'utf8');
  const read = (rel: string) => fs.promises.readFile(path.join(tmp, rel), 'utf8');
  try {
    execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['config', 'core.autocrlf', 'false'], { cwd: tmp });
    await setGitIdentity('git', tmp, 'Test BA', 'ba@local.spec', false);
    await fs.promises.mkdir(path.join(tmp, 'docs'));
    await fs.promises.mkdir(path.join(tmp, 'src'));
    await write('docs/a.md', 'A\n');
    await write('src/code.ts', 'code\n');
    execFileSync('git', ['add', '-A'], { cwd: tmp });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });

    const scopes = openRepoScopes([{ repoRoot: tmp, workspaceRoot: path.join(tmp, 'docs') }], tmp);
    assert.deepEqual(scopes, ['docs']);
    assert.deepEqual(openRepoScopes([{ repoRoot: tmp, workspaceRoot: tmp }], tmp), ['']);

    await write('src/code.ts', 'work in progress\n');
    await write('src/new.ts', 'untracked\n');
    execFileSync('git', ['add', 'src/code.ts'], { cwd: tmp });

    await write('docs/a.md', 'A edited\n');
    const res = await stageCommitAndPush('git', tmp, 'Update docs', { push: false, scopes: [...scopes, 'missing'] });
    assert.equal(res.committed, true, res.error);
    const files = execFileSync('git', ['show', '--name-only', '--format=', 'HEAD'], { cwd: tmp, encoding: 'utf8' });
    assert.equal(files.trim(), 'docs/a.md');

    await write('docs/a.md', 'A again\n');
    assert.deepEqual(await discardGitChanges('git', tmp, scopes[0]), { discarded: true });
    assert.equal(await read('docs/a.md'), 'A edited\n');
    assert.equal(await read('src/code.ts'), 'work in progress\n');
    assert.equal(await read('src/new.ts'), 'untracked\n');
    assert.deepEqual(await getGitWorkingChanges('git', tmp, '', scopes), []);
    assert.equal((await stageCommitAndPush('git', tmp, 'Nothing', { push: false, scopes })).committed, false);
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});

test('discarding one file does not treat its name as a pattern', async () => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-gitliteral-'));
  const file = (rel: string) => path.join(tmp, rel);
  try {
    execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['config', 'core.autocrlf', 'false'], { cwd: tmp });
    await setGitIdentity('git', tmp, 'Test BA', 'ba@local.spec', false);
    for (const f of ['n[1].md', 'n1.md']) await fs.promises.writeFile(file(f), 'old\n');
    execFileSync('git', ['add', '-A'], { cwd: tmp });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });
    for (const f of ['n[1].md', 'n1.md']) await fs.promises.writeFile(file(f), 'edited\n');
    assert.deepEqual(await discardGitChanges('git', tmp, 'n[1].md'), { discarded: true });
    assert.equal(await fs.promises.readFile(file('n[1].md'), 'utf8'), 'old\n');
    assert.equal(await fs.promises.readFile(file('n1.md'), 'utf8'), 'edited\n');
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});
