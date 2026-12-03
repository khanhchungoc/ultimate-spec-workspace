import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createGitHistory, isValidHash, parseGitLog } from '../src/gitHistory.ts';

const R = '\x1e';
const F = '\x1f';
const H1 = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const H3 = 'c'.repeat(40);

test('parseGitLog reads fields and the path at each commit across a rename', () => {
  const out =
    `${R}${H1}${F}aaaaaaa${F}Ana${F}2026-11-30T10:00:00+07:00${F}docs: rename spec\n\ndocs/new.md\n` +
    `${R}${H2}${F}bbbbbbb${F}Bảo${F}2026-11-01T10:00:00+07:00${F}feat: rules ${F} with odd ✓ chars\n\ndocs/old.md\n`;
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
  assert.equal(entries[1].subject, `feat: rules ${F} with odd ✓ chars`);
  assert.equal(entries[1].pathAtCommit, 'docs/old.md');
});

test('parseGitLog gives merge commits (no file name) the newer path', () => {
  const out =
    `${R}${H1}${F}a${F}A${F}2026-01-02T00:00:00Z${F}Merge branch x\n` +
    `${R}${H2}${F}b${F}A${F}2026-01-01T00:00:00Z${F}edit\n\nspec.md\n` +
    `${R}${H3}${F}c${F}A${F}2025-12-01T00:00:00Z${F}merge 2\n`;
  const entries = parseGitLog(out, 'now.md');
  assert.deepEqual(entries.map((e) => e.pathAtCommit), ['now.md', 'spec.md', 'spec.md']);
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
