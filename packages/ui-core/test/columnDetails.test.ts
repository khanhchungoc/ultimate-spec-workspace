import test from 'node:test';
import assert from 'node:assert/strict';
import type { GitCommitInfo, StorageAdapter } from '../src/adapter.ts';
import { createColumnDetails, fileDetailsHtml, readFileDetails, type FileDetails } from '../src/ui/columnDetails.ts';

const DISK = '2026-12-01T10:00:00.000Z';
const commit = { hash: 'abc1234', shortHash: 'abc1234', subject: 's', authorName: 'Mai', authorDate: '2026-05-02T09:30:00.000Z' } as GitCommitInfo;

interface Fake {
  commits?: GitCommitInfo[];
  changed?: boolean;
  status?: string[];
  log?: 'not-repo' | 'throws';
  noGit?: boolean;
  noDisk?: boolean;
}

function read(fake: Fake): Promise<FileDetails> {
  const git = {
    async getLog() {
      if (fake.log === 'throws') throw new Error('git broke');
      if (fake.log) return { status: fake.log };
      return { status: 'ok', commits: fake.commits ?? [commit], changedSinceHead: Boolean(fake.changed), hasMore: false };
    },
    getStatus: async () => (fake.status ?? []).map((path) => ({ path, status: 'modified', staged: false })),
  };
  const adapter = {
    capabilities: { gitHistory: !fake.noGit },
    git: fake.noGit ? undefined : git,
    async getFileInfo() {
      if (fake.noDisk) throw new Error('gone');
      return { name: 'a.txt', size: 1, modifiedAt: DISK };
    },
  };
  return readFileDetails(adapter as unknown as StorageAdapter, 'a.txt');
}

test('a committed file has the date and author of its last commit', async () => {
  assert.deepEqual(await read({ status: ['other.txt'] }), { modified: commit.authorDate, git: { uncommitted: false, commit } });
});

test('a file that Git lists or that differs from the commit is not committed, with the disk date', async () => {
  const expected = { modified: DISK, git: { uncommitted: true, commit } };
  assert.deepEqual(await read({ status: ['a.txt'] }), expected);
  assert.deepEqual(await read({ changed: true }), expected);
});

test('an untracked file has no last commit, and an ignored file is not in Git', async () => {
  assert.deepEqual(await read({ commits: [], status: ['a.txt'] }), { modified: DISK, git: { uncommitted: true, commit: undefined } });
  assert.deepEqual(await read({ commits: [], status: [] }), { modified: DISK, git: null });
});

test('without Git, or with a Git error, only the disk date stays', async () => {
  for (const fake of [{ noGit: true }, { log: 'not-repo' as const }, { log: 'throws' as const }]) {
    assert.deepEqual(await read(fake), { modified: DISK, git: null }, JSON.stringify(fake));
  }
});

test('a disk date that cannot be read is empty, and a committed file keeps its commit', async () => {
  assert.deepEqual(await read({ noDisk: true, noGit: true }), { modified: '', git: null });
  assert.equal((await read({ noDisk: true })).modified, commit.authorDate);
  assert.match(fileDetailsHtml({ modified: '', git: null }), /—/);
});

test('author names and uncertainty notes are escaped', () => {
  const evil = `"><img src=x>`;
  const bad = { ...commit, authorName: evil, authorUncertainty: { reason: 'merge-commit' as const, details: evil } };
  for (const uncommitted of [false, true]) {
    const html = fileDetailsHtml({ modified: DISK, git: { uncommitted, commit: bad } });
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&quot;&gt;&lt;img src=x&gt;/);
  }
});

test('"Last updated by" needs Git, and the last commit line needs a commit', () => {
  assert.doesNotMatch(fileDetailsHtml({ modified: DISK, git: null }), /Last updated by|Last commit/);
  assert.doesNotMatch(fileDetailsHtml(null), /Last updated by/);
  const fresh = fileDetailsHtml({ modified: DISK, git: { uncommitted: true } });
  assert.match(fresh, /Not committed yet/);
  assert.doesNotMatch(fresh, /Last commit/);
  assert.match(fileDetailsHtml({ modified: DISK, git: { uncommitted: true, commit } }), /Last commit: Mai/);
  assert.doesNotMatch(fileDetailsHtml({ modified: DISK, git: { uncommitted: false, commit } }), /Not committed yet|Last commit/);
});

/** Each read waits until the test answers it. */
function controlled() {
  const asked: { path: string; answer(by: string): Promise<void> }[] = [];
  let changes = 0;
  const details = createColumnDetails(
    (path) =>
      new Promise((resolve) => {
        asked.push({
          path,
          async answer(by) {
            resolve({ modified: DISK, git: { uncommitted: false, commit: { ...commit, authorName: by } } });
            await new Promise((done) => setImmediate(done));
          },
        });
      }),
    () => changes++
  );
  return { details, asked, changes: () => changes };
}

test('a late answer for an older file is dropped', async () => {
  const { details, asked, changes } = controlled();
  details.html('a.txt');
  details.html('b.txt');
  await asked[1].answer('Bea');
  await asked[0].answer('Ann');
  assert.match(details.html('b.txt'), /Bea/);
  assert.equal(changes(), 1);
  assert.equal(asked.length, 2);
});

test('the old answer stays during invalidate, and forget reads afresh', async () => {
  const { details, asked } = controlled();
  details.html('a.txt');
  await asked[0].answer('Ann');
  details.invalidate();
  assert.match(details.html('a.txt'), /Ann/);
  await asked[1].answer('Bea');
  assert.match(details.html('a.txt'), /Bea/);
  details.forget();
  details.invalidate();
  assert.equal(asked.length, 2);
  assert.match(details.html('a.txt'), /Loading/);
});
