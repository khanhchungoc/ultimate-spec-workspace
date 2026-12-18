import './gitTestEnv.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  createGitHistory,
  detectAuthorUncertainty,
  isValidHash,
  parseGitLog,
  parseSelectionLog,
} from '../src/gitHistory.ts';

const R = '\x1e';
const F = '\x1f';
const H1 = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const H3 = 'c'.repeat(40);

function makeRecord(opts: {
  hash: string;
  shortHash: string;
  authorName: string;
  authorEmail?: string;
  authorDate: string;
  committerName?: string;
  committerEmail?: string;
  parents?: string;
  coAuthors?: string;
  subject: string;
  body?: string;
  rest?: string;
}): string {
  return (
    `${R}${opts.hash}${F}${opts.shortHash}${F}${opts.authorName}${F}${opts.authorEmail ?? 'a@example.com'}${F}` +
    `${opts.authorDate}${F}${opts.committerName ?? opts.authorName}${F}${opts.committerEmail ?? opts.authorEmail ?? 'a@example.com'}${F}` +
    `${opts.parents ?? '0'.repeat(40)}${F}${opts.coAuthors ?? ''}${F}${opts.subject}${F}${opts.body ?? ''}${F}${opts.rest ?? ''}`
  );
}

test('parseGitLog reads fields, multi-line body, and the path at each commit across a rename', () => {
  const out =
    makeRecord({
      hash: H1,
      shortHash: 'aaaaaaa',
      authorName: 'Ana',
      authorDate: '2026-11-30T10:00:00+07:00',
      subject: 'docs: rename spec',
      body: 'Line 1 of body\n\nLine 2 of body',
      rest: '\ndocs/new.md\n',
    }) +
    makeRecord({
      hash: H2,
      shortHash: 'bbbbbbb',
      authorName: 'Bảo',
      authorDate: '2026-11-01T10:00:00+07:00',
      subject: 'feat: rules with odd ✓ chars',
      rest: '\ndocs/old.md\n',
    });
  const entries = parseGitLog(out, 'docs/new.md');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    hash: H1,
    shortHash: 'aaaaaaa',
    authorName: 'Ana',
    authorDate: '2026-11-30T10:00:00+07:00',
    subject: 'docs: rename spec',
    pathAtCommit: 'docs/new.md',
  });
  assert.equal(entries[1].authorName, 'Bảo');
  assert.equal(entries[1].subject, 'feat: rules with odd ✓ chars');
  assert.equal(entries[1].pathAtCommit, 'docs/old.md');
});

test('parseGitLog gives merge commits (no file name) the newer path', () => {
  const out =
    makeRecord({
      hash: H1,
      shortHash: 'a',
      authorName: 'A',
      authorDate: '2026-01-02T00:00:00Z',
      parents: `${H2} ${H3}`,
      subject: 'Merge branch x',
    }) +
    makeRecord({
      hash: H2,
      shortHash: 'b',
      authorName: 'A',
      authorDate: '2026-01-01T00:00:00Z',
      subject: 'edit',
      rest: '\nspec.md\n',
    }) +
    makeRecord({
      hash: H3,
      shortHash: 'c',
      authorName: 'A',
      authorDate: '2025-12-01T00:00:00Z',
      parents: `${H1} ${H2}`,
      subject: 'merge 2',
    });
  const entries = parseGitLog(out, 'now.md');
  assert.deepEqual(entries.map((e) => e.pathAtCommit), ['now.md', 'spec.md', 'spec.md']);
  assert.equal(entries[0].authorUncertainty?.reason, 'merge-commit');
});

test('parseGitLog ignores empty and malformed output', () => {
  assert.deepEqual(parseGitLog('', 'x.md'), []);
  assert.deepEqual(parseGitLog(`${R}not-a-hash${F}a${F}b${F}c${F}d\n`, 'x.md'), []);
});

test('isValidHash accepts only hex commit ids', () => {
  assert.equal(isValidHash(H1), true);
  assert.equal(isValidHash('abc1234'), true);
  assert.equal(isValidHash('HEAD'), false);
  assert.equal(isValidHash('abc123'), false);
  assert.equal(isValidHash(`${H1}:../secret`), false);
  assert.equal(isValidHash('--output=x'), false);
  assert.equal(isValidHash(42), false);
});

function hasGit(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('real repo: log follows a rename, pages, reads old versions, guards input', { skip: !hasGit() }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-git-'));
  try {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
    git('init', '-q');
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs/old.md'), '# Spec\n\nv1 MUST\n');
    git('add', '.');
    git('commit', '-qm', 'first');
    fs.writeFileSync(path.join(dir, 'docs/old.md'), '# Spec\n\nv2 SHOULD\n');
    git('commit', '-qam', 'second');
    git('mv', 'docs/old.md', 'docs/new.md');
    git('commit', '-qm', 'rename');

    const file = path.join(dir, 'docs/new.md');
    const history = createGitHistory(async () => 'git');

    const clean = await history.getLog(file);
    assert.equal(clean.status, 'ok');
    if (clean.status !== 'ok') return;
    assert.deepEqual(clean.commits.map((c) => c.subject), ['rename', 'second', 'first']);
    assert.equal(clean.changedSinceHead, false);
    assert.equal(clean.hasMore, false);
    assert.deepEqual(clean.commits.map((c) => c.remoteSynced), [false, false, false]);

    // Push to a bare remote and add one unpushed local commit
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-bare-'));
    try {
      execFileSync('git', ['init', '--bare', bare], { stdio: 'ignore' });
      git('remote', 'add', 'origin', bare);
      git('push', '-qu', 'origin', 'HEAD');
      fs.writeFileSync(file, '# Spec\n\nv2.5 unpushed\n');
      git('commit', '-qam', 'local-only');
      const withRemote = await history.getLog(file);
      assert.equal(withRemote.status, 'ok');
      if (withRemote.status === 'ok') {
        assert.deepEqual(withRemote.commits.map((c) => c.subject), ['local-only', 'rename', 'second', 'first']);
        assert.deepEqual(withRemote.commits.map((c) => c.remoteSynced), [false, true, true, true]);
      }
      git('reset', '--hard', 'HEAD~1');
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }

    assert.equal(await history.getFileAtCommit(file, clean.commits[2].hash), '# Spec\n\nv1 MUST\n');
    assert.equal(await history.getFileAtCommit(file, clean.commits[1].hash), '# Spec\n\nv2 SHOULD\n');

    const page = await history.getLog(file, 1, 1);
    assert.equal(page.status === 'ok' && page.commits[0].subject, 'second');
    assert.equal(page.status === 'ok' && page.hasMore, true);

    fs.writeFileSync(file, '# Spec\n\nv3 local edit\n');
    const dirty = await history.getLog(file);
    assert.equal(dirty.status === 'ok' && dirty.changedSinceHead, true);

    await assert.rejects(history.getFileAtCommit(file, 'HEAD'), /valid commit/);
    await assert.rejects(history.getFileAtCommit(file, 'd'.repeat(40)), /not in the loaded history/);

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-nogit-'));
    try {
      fs.writeFileSync(path.join(outside, 'a.md'), 'x');
      assert.deepEqual(await history.getLog(path.join(outside, 'a.md')), { status: 'not-repo' });
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }

    const noGit = createGitHistory(async () => path.join(dir, 'no-such-git-binary'));
    assert.deepEqual(await noGit.getLog(file), { status: 'no-git' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real repo: never-committed file has empty history', { skip: !hasGit() }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-git-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'draft.md'), '# Draft\n');
    const result = await createGitHistory(async () => 'git').getLog(path.join(dir, 'draft.md'));
    assert.equal(result.status, 'ok');
    assert.equal(result.status === 'ok' && result.commits.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('detectAuthorUncertainty detects all 4 signals in priority order and ignores normal commits', () => {
  assert.equal(
    detectAuthorUncertainty({
      authorName: 'Ana',
      authorEmail: 'ana@example.com',
      committerName: 'Ana',
      committerEmail: 'ana@example.com',
      parents: [H1],
      coAuthors: ['Ana <ana@example.com>'],
      body: 'Normal commit body',
    }),
    undefined
  );

  // Web UI committer is not flagged as different-committer
  assert.equal(
    detectAuthorUncertainty({
      authorName: 'Ana',
      authorEmail: 'ana@example.com',
      committerName: 'GitHub',
      committerEmail: 'noreply@github.com',
      parents: [H1],
      coAuthors: [],
      body: '',
    }),
    undefined
  );

  // 1. squashed-multi-author (co-authors)
  const coAuthored = detectAuthorUncertainty({
    authorName: 'Ana',
    authorEmail: 'ana@example.com',
    committerName: 'Bob',
    committerEmail: 'bob@example.com',
    parents: [H1, H2],
    coAuthors: ['Bob <bob@example.com>', 'Ana <ana@example.com>'],
    body: '',
  });
  assert.equal(coAuthored?.reason, 'squashed-multi-author');
  assert.match(coAuthored?.details ?? '', /Bob/);

  // 1b. squashed-multi-author (Squashed commit of the following:)
  const squashed = detectAuthorUncertainty({
    authorName: 'Ana',
    authorEmail: 'ana@example.com',
    committerName: 'Ana',
    committerEmail: 'ana@example.com',
    parents: [H1],
    coAuthors: [],
    body: 'feat: big PR\n\nSquashed commit of the following:\ncommit 123',
  });
  assert.equal(squashed?.reason, 'squashed-multi-author');

  // 2. merge-commit
  const merge = detectAuthorUncertainty({
    authorName: 'unknown',
    authorEmail: '',
    committerName: 'Bob',
    committerEmail: 'bob@example.com',
    parents: [H1, H2],
    coAuthors: [],
    body: '',
  });
  assert.equal(merge?.reason, 'merge-commit');

  // 3. unknown-or-bot
  assert.equal(
    detectAuthorUncertainty({
      authorName: 'dependabot[bot]',
      authorEmail: 'bot@example.com',
      committerName: 'Bob',
      committerEmail: 'bob@example.com',
      parents: [H1],
      coAuthors: [],
      body: '',
    })?.reason,
    'unknown-or-bot'
  );
  assert.equal(
    detectAuthorUncertainty({
      authorName: 'Unknown',
      authorEmail: '',
      committerName: 'Unknown',
      committerEmail: '',
      parents: [H1],
      coAuthors: [],
      body: '',
    })?.reason,
    'unknown-or-bot'
  );

  // 4. different-committer
  const diffCommitter = detectAuthorUncertainty({
    authorName: 'Ana',
    authorEmail: 'ana@example.com',
    committerName: 'Bob',
    committerEmail: 'bob@example.com',
    parents: [H1],
    coAuthors: [],
    body: '',
  });
  assert.equal(diffCommitter?.reason, 'different-committer');
  assert.match(diffCommitter?.details ?? '', /Authored by Ana, committed\/merged by Bob/);
});

test('parseSelectionLog reconstructs sliceText from unified diff hunks', () => {
  const out = makeRecord({
    hash: H1,
    shortHash: 'aaaaaaa',
    authorName: 'Ana',
    authorDate: '2026-11-30T10:00:00+07:00',
    subject: 'edit row',
    rest: [
      '',
      'diff --git a/spec.md b/spec.md',
      '--- a/spec.md',
      '+++ b/spec.md',
      '@@ -10,3 +10,3 @@',
      ' | A | B |',
      '-| 1 | old |',
      '+| 1 | new |',
      ' | 2 | keep |',
      '',
    ].join('\n'),
  });
  const entries = parseSelectionLog(out);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].sliceText, '| A | B |\n| 1 | new |\n| 2 | keep |');
});

test('real repo: getSelectionLog tracks line shifts, table row, heading section, rename, and uncommitted block', { skip: !hasGit() }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-sel-git-'));
  try {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
    git('init', '-q');
    const fileOld = path.join(dir, 'spec.md');
    fs.writeFileSync(
      fileOld,
      [
        '# Intro',
        'Intro line',
        '',
        '## Requirements',
        '| ID | Rule |',
        '|---|---|',
        '| R1 | MUST pass |',
        '',
      ].join('\n')
    );
    git('add', '.');
    git('commit', '-qm', 'initial spec');

    // Edit table row R1
    fs.writeFileSync(
      fileOld,
      [
        '# Intro',
        'Intro line',
        '',
        '## Requirements',
        '| ID | Rule |',
        '|---|---|',
        '| R1 | MUST pass fast |',
        '',
      ].join('\n')
    );
    git('commit', '-qam', 'update R1');

    // Shift lines above selection by inserting lines in Intro
    fs.writeFileSync(
      fileOld,
      [
        '# Intro',
        'Intro line',
        'Extra line 1',
        'Extra line 2',
        '',
        '## Requirements',
        '| ID | Rule |',
        '|---|---|',
        '| R1 | MUST pass fast |',
        '',
      ].join('\n')
    );
    git('commit', '-qam', 'expand intro');

    // Rename file
    const fileNew = path.join(dir, 'spec-v2.md');
    git('mv', 'spec.md', 'spec-v2.md');
    git('commit', '-qm', 'rename spec');

    const history = createGitHistory(async () => 'git');

    // Table row R1 is now at line 9
    const rowRes = await history.getSelectionLog(fileNew, 9, 9);
    assert.equal(rowRes.status, 'ok');
    if (rowRes.status !== 'ok') return;
    assert.equal(rowRes.changedSinceHead, false);
    assert.deepEqual(
      rowRes.commits.map((c) => c.subject),
      ['update R1', 'initial spec']
    );
    assert.equal(rowRes.commits[0].sliceText, '| R1 | MUST pass fast |');
    assert.equal(rowRes.commits[1].sliceText, '| R1 | MUST pass |');

    // Heading section lines 6..9
    const secRes = await history.getSelectionLog(fileNew, 6, 9);
    assert.equal(secRes.status, 'ok');
    if (secRes.status !== 'ok') return;
    assert.equal(secRes.commits[0].sliceText, '## Requirements\n| ID | Rule |\n|---|---|\n| R1 | MUST pass fast |');

    // Uncommitted new block at end of file
    fs.appendFileSync(fileNew, '\n## New Uncommitted\nDraft text\n');
    const uncommRes = await history.getSelectionLog(fileNew, 11, 12);
    assert.equal(uncommRes.status, 'ok');
    if (uncommRes.status !== 'ok') return;
    assert.deepEqual(uncommRes.commits, []);
    assert.equal(uncommRes.changedSinceHead, true);
    assert.equal(uncommRes.hasMore, false);

    // Invalid line range throws
    await assert.rejects(history.getSelectionLog(fileNew, 0, 2), /Invalid line range/);
    await assert.rejects(history.getSelectionLog(fileNew, 5, 3), /Invalid line range/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createGitHistory caps pathCache via LRU eviction when maxPathCacheEntries is exceeded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ba-git-lru-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'A',
        GIT_AUTHOR_EMAIL: 'a@example.com',
        GIT_COMMITTER_NAME: 'A',
        GIT_COMMITTER_EMAIL: 'a@example.com',
      },
    });
  try {
    git('init');
    const file = path.join(dir, 'doc.md');
    for (let i = 1; i <= 4; i++) {
      fs.writeFileSync(file, `v${i}\n`);
      git('add', 'doc.md');
      git('commit', '-qm', `v${i}`);
    }

    const history = createGitHistory(async () => 'git', { maxPathCacheEntries: 2 });
    const page = await history.getLog(file, 0, 4);
    assert.equal(page.status, 'ok');
    if (page.status !== 'ok') return;
    assert.equal(page.commits.length, 4);

    // Commits are newest-first; parsing loops newest-first so the last 2 inserted (oldest commits [2] and [3]) stay in a capacity-2 LRU.
    const oldest = page.commits[3].hash;
    const secondOldest = page.commits[2].hash;
    const newest = page.commits[0].hash;

    assert.equal((await history.getFileAtCommit(file, oldest)).trim(), 'v1');
    assert.equal((await history.getFileAtCommit(file, secondOldest)).trim(), 'v2');
    await assert.rejects(history.getFileAtCommit(file, newest), /Reload the History tab/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
