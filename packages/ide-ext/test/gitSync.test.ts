import './gitTestEnv.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createReviewedCopyStore } from '../src/reviewedCopies.ts';
import { isLocalCommitReflog, parseNameList, rebaselineAfterGitMove } from '../src/gitSync.ts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();

/** `origin` (a work clone) and `local` (the clone being reviewed), both on one branch. */
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitsync-'));
  const bare = path.join(dir, 'bare.git');
  const other = path.join(dir, 'other');
  const local = path.join(dir, 'local');
  git(dir, 'init', '-q', '--bare', '-b', 'main', bare);
  git(dir, 'clone', '-q', bare, other);
  fs.writeFileSync(path.join(other, 'a.md'), 'A1\n');
  fs.writeFileSync(path.join(other, 'b.md'), 'B1\n');
  fs.writeFileSync(path.join(other, 'c.txt'), 'C1\n');
  git(other, 'add', '.');
  git(other, 'commit', '-q', '-m', 'first');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  git(dir, 'clone', '-q', bare, local);
  const store = createReviewedCopyStore(path.join(dir, 'store'));
  const keyOf = (abs: string) => path.relative(local, abs).split(path.sep).join('/');
  return { dir, other, local, store, keyOf };
}

const move = (s: ReturnType<typeof setup>, oldHead: string) => ({
  gitPath: 'git',
  repoRoot: s.local,
  oldHead,
  newHead: git(s.local, 'rev-parse', 'HEAD'),
  store: s.store,
  keyOf: s.keyOf,
});

test('reflog subjects: commits are local work, pull and checkout are not', () => {
  assert.equal(isLocalCommitReflog('commit: edit'), true);
  assert.equal(isLocalCommitReflog('commit (amend): edit'), true);
  assert.equal(isLocalCommitReflog('commit (merge): fix conflicts'), false);
  assert.equal(isLocalCommitReflog('pull: Fast-forward'), false);
  assert.equal(isLocalCommitReflog('checkout: moving from a to b'), false);
  assert.deepEqual(parseNameList('a.md\0dir/b.md\0'), ['a.md', 'dir/b.md']);
});

test('a pull refreshes the reviewed copies of changed, added and removed Markdown files', async () => {
  const s = setup();
  try {
    await s.store.set('a.md', 'A1\n');
    await s.store.set('b.md', 'B1\n');
    await s.store.flush();
    const oldHead = git(s.local, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(s.other, 'a.md'), 'A2 from remote\n');
    fs.writeFileSync(path.join(s.other, 'd.md'), 'D new\n');
    fs.writeFileSync(path.join(s.other, 'c.txt'), 'C2\n');
    git(s.other, 'rm', '-q', 'b.md');
    git(s.other, 'add', '.');
    git(s.other, 'commit', '-q', '-m', 'remote');
    git(s.other, 'push', '-q', 'origin', 'HEAD:main');
    git(s.local, 'pull', '-q');

    const origSetMany = s.store.setMany;
    const origDeleteMany = s.store.deleteMany;
    let setManyCalls = 0;
    let deleteManyCalls = 0;
    s.store.setMany = async (entries) => {
      setManyCalls++;
      return origSetMany(entries);
    };
    s.store.deleteMany = async (keys) => {
      deleteManyCalls++;
      return origDeleteMany(keys);
    };

    const updated = await rebaselineAfterGitMove(move(s, oldHead));
    assert.deepEqual(updated.sort(), ['a.md', 'b.md', 'd.md']);
    assert.equal(setManyCalls, 1);
    assert.equal(deleteManyCalls, 1);
    assert.equal(await s.store.get('a.md'), 'A2 from remote\n');
    assert.equal(await s.store.get('d.md'), 'D new\n');
    assert.equal(await s.store.get('b.md'), null);
    assert.equal(await s.store.get('c.txt'), null);
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('a file with your own edits on top of the pull shows only your edits', async () => {
  const s = setup();
  try {
    await s.store.set('a.md', 'A1\n');
    const oldHead = git(s.local, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(s.other, 'a.md'), 'A1\nremote line\n');
    git(s.other, 'commit', '-q', '-am', 'remote');
    git(s.other, 'push', '-q', 'origin', 'HEAD:main');
    git(s.local, 'pull', '-q');
    // Edited after the pull (git would refuse to pull over it), before the next look.
    fs.writeFileSync(path.join(s.local, 'a.md'), 'A1\nremote line\nmy edit\n');
    assert.deepEqual(await rebaselineAfterGitMove(move(s, oldHead)), ['a.md']);
    assert.equal(await s.store.get('a.md'), 'A1\nremote line\n');
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('an edited file whose copy was already behind HEAD is left alone', async () => {
  const s = setup();
  try {
    await s.store.set('a.md', 'older\n');
    const oldHead = git(s.local, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(s.other, 'a.md'), 'A1\nremote line\n');
    git(s.other, 'commit', '-q', '-am', 'remote');
    git(s.other, 'push', '-q', 'origin', 'HEAD:main');
    git(s.local, 'pull', '-q');
    fs.writeFileSync(path.join(s.local, 'a.md'), 'A1\nremote line\nmy edit\n');
    assert.deepEqual(await rebaselineAfterGitMove(move(s, oldHead)), []);
    assert.equal(await s.store.get('a.md'), 'older\n');
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('a pull after one of your own commits does nothing (cannot tell them apart)', async () => {
  const s = setup();
  try {
    await s.store.set('a.md', 'A1\n');
    const oldHead = git(s.local, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(s.local, 'a.md'), 'A1\nmine\n');
    git(s.local, 'commit', '-q', '-am', 'mine');
    fs.writeFileSync(path.join(s.other, 'b.md'), 'B2\n');
    git(s.other, 'commit', '-q', '-am', 'remote');
    git(s.other, 'push', '-q', 'origin', 'HEAD:main');
    git(s.local, 'pull', '--no-rebase', '--no-edit', '-q');
    assert.deepEqual(await rebaselineAfterGitMove(move(s, oldHead)), []);
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('a local commit changes nothing: the author still has to review it', async () => {
  const s = setup();
  try {
    await s.store.set('a.md', 'A1\n');
    const oldHead = git(s.local, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(s.local, 'a.md'), 'A1\nmine\n');
    git(s.local, 'commit', '-q', '-am', 'mine');
    assert.deepEqual(await rebaselineAfterGitMove(move(s, oldHead)), []);
    assert.equal(await s.store.get('a.md'), 'A1\n');
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('switching branches refreshes the files that differ', async () => {
  const s = setup();
  try {
    git(s.local, 'checkout', '-q', '-b', 'feature');
    fs.writeFileSync(path.join(s.local, 'a.md'), 'A on feature\n');
    git(s.local, 'commit', '-q', '-am', 'feature');
    await s.store.set('a.md', 'A on feature\n');
    const oldHead = git(s.local, 'rev-parse', 'HEAD');
    git(s.local, 'checkout', '-q', 'main');
    assert.deepEqual(await rebaselineAfterGitMove(move(s, oldHead)), ['a.md']);
    assert.equal(await s.store.get('a.md'), 'A1\n');
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('rejects invalid or option-like oldHead/newHead commit hashes', async () => {
  const s = setup();
  try {
    const validHead = git(s.local, 'rev-parse', 'HEAD');
    for (const bad of ['--exec=calc', '-n', 'HEAD~1', 'abc123', 'zzzzzzzz']) {
      assert.deepEqual(
        await rebaselineAfterGitMove({
          gitPath: 'git',
          repoRoot: s.local,
          oldHead: bad,
          newHead: validHead,
          store: s.store,
          keyOf: s.keyOf,
        }),
        []
      );
      assert.deepEqual(
        await rebaselineAfterGitMove({
          gitPath: 'git',
          repoRoot: s.local,
          oldHead: validHead,
          newHead: bad,
          store: s.store,
          keyOf: s.keyOf,
        }),
        []
      );
    }
  } finally {
    await s.store.flush();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});
