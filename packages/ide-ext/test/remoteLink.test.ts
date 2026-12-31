import './gitTestEnv.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildRemoteFileUrl, getRemoteFileLink, parseRemoteUrl } from '../src/remoteLink.ts';

const link = (remote: string, branch = 'main', file = 'docs/a.md') => {
  const repo = parseRemoteUrl(remote);
  return repo ? buildRemoteFileUrl(repo, branch, file) : null;
};

test('remote addresses of the four hosts, HTTPS and SSH, give their file page', () => {
  const github = 'https://github.com/o/r/blob/main/docs/a.md';
  for (const remote of [
    'https://github.com/o/r.git',
    'https://github.com/o/r/',
    'git@github.com:o/r.git',
    'ssh://git@ssh.github.com:443/o/r.git',
  ]) assert.equal(link(remote), github, remote);
  assert.equal(link('git@gitlab.com:g/sub/r.git'), 'https://gitlab.com/g/sub/r/-/blob/main/docs/a.md');
  assert.equal(link('git@bitbucket.org:w/r.git'), 'https://bitbucket.org/w/r/src/main/docs/a.md');
  const azure = 'https://dev.azure.com/org/My%20Project/_git/r?path=%2Fdocs%2Fa.md&version=GBmain';
  for (const remote of [
    'https://org@dev.azure.com/org/My%20Project/_git/r',
    'git@ssh.dev.azure.com:v3/org/My%20Project/r',
    'https://org.visualstudio.com/DefaultCollection/My%20Project/_git/r',
    'org@vs-ssh.visualstudio.com:v3/org/My%20Project/r',
  ]) assert.equal(link(remote), azure, remote);
});

test('a user name, password or token never reaches the link', () => {
  for (const remote of [
    'https://user:ghp_secret@github.com/o/r.git',
    'https://ghp_secret@github.com/o/r.git',
    'ssh://user:ghp_secret@github.com/o/r.git',
  ]) assert.equal(link(remote), 'https://github.com/o/r/blob/main/docs/a.md', remote);
});

test('spaces, #, ?, unicode and a slash in the branch are encoded', () => {
  assert.equal(
    link('git@github.com:o/r.git', 'feat/x#1', 'my docs/é?#.md'),
    'https://github.com/o/r/blob/feat/x%231/my%20docs/%C3%A9%3F%23.md'
  );
  assert.equal(
    link('https://dev.azure.com/org/p/_git/r', 'feat/x', 'a b&.md'),
    'https://dev.azure.com/org/p/_git/r?path=%2Fa%20b%26.md&version=GBfeat%2Fx'
  );
});

test('other hosts and forms give no link', () => {
  for (const remote of [
    'https://git.example.com/o/r.git',
    'https://github.com.evil.test/o/r.git',
    'git://github.com/o/r.git',
    'file:///tmp/r.git',
    '/tmp/r.git',
    'C:\\repos\\r',
    'https://github.com/only-owner',
    'https://constructor/o/r',
  ]) assert.equal(parseRemoteUrl(remote), null, remote);
});

test('the link follows the repository, the upstream branch and what is pushed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-remote-link-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  const file = path.join(dir, 'a.md');
  const get = () => getRemoteFileLink('git', file);
  try {
    fs.writeFileSync(file, 'a\n');
    assert.equal(await get(), null, 'no Git');
    git('init', '-b', 'main');
    git('config', 'user.name', 't');
    git('config', 'user.email', 't@example.com');
    git('add', 'a.md');
    git('commit', '-m', 'a');
    assert.equal(await get(), null, 'no remote');

    git('remote', 'add', 'origin', 'https://token@github.com/o/r.git');
    assert.deepEqual(await get(), { service: 'GitHub' }, 'branch not pushed');

    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    assert.deepEqual(await get(), { service: 'GitHub', url: 'https://github.com/o/r/blob/main/a.md' });

    const other = path.join(dir, 'new.md');
    fs.writeFileSync(other, 'n\n');
    assert.deepEqual(await getRemoteFileLink('git', other), { service: 'GitHub' }, 'file not pushed');

    git('remote', 'add', 'fork', 'git@gitlab.com:me/r.git');
    git('update-ref', 'refs/remotes/fork/topic/one', 'HEAD');
    git('config', 'branch.main.remote', 'fork');
    git('config', 'branch.main.merge', 'refs/heads/topic/one');
    assert.deepEqual(await get(), { service: 'GitLab', url: 'https://gitlab.com/me/r/-/blob/topic/one/a.md' });

    git('checkout', '--detach');
    assert.equal(await get(), null, 'detached HEAD');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
