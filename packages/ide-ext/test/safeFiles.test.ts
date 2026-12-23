import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  createLimiter,
  createWriteApprovals,
  diagramSaveProblem,
  isProtectedConfigPath,
  isReallyInside,
  isTempWriteName,
  listFilesSync,
  moveWithRollback,
  outsideLinkTarget,
  safeWriteFile,
} from '../src/safeFiles.ts';

const tempDir = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-files-test-')));

test('isProtectedConfigPath blocks .git and .vscode at any depth, in any letter case', () => {
  const root = path.resolve('ws');
  for (const rel of ['.git', '.git/config', 'a/.VSCode/settings.json']) {
    assert.equal(isProtectedConfigPath(path.join(root, rel), root), true, rel);
  }
  for (const rel of ['a/.github/x.md', '.gitignore', 'git/notes.md']) {
    assert.equal(isProtectedConfigPath(path.join(root, rel), root), false, rel);
  }
});

test('a link leading out of the workspace is reported, also for a file not yet created', () => {
  const base = tempDir();
  try {
    const root = path.join(base, 'ws');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(root);
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'a.md'), 'x');
    const link = path.join(root, 'link');
    fs.symlinkSync(outside, link, 'junction');

    assert.ok(outsideLinkTarget(path.join(link, 'a.md'), [root]));
    assert.ok(outsideLinkTarget(path.join(link, 'new.md'), [root]));
    assert.equal(outsideLinkTarget(path.join(root, 'plain.md'), [root]), null);
    // A file outside that is not a link (an explicitly opened one) needs no question.
    assert.equal(outsideLinkTarget(path.join(outside, 'a.md'), [root]), null);
    assert.equal(isReallyInside(path.join(link, 'a.md'), [root]), false);
    assert.equal(isReallyInside(path.join(root, 'plain.md'), [root]), true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('write approval is asked once per file; a refusal is asked again', async () => {
  const approve = createWriteApprovals();
  let asked = 0;
  const yes = () => Promise.resolve(++asked > 0);
  assert.deepEqual(await Promise.all([approve('a', yes), approve('a', yes)]), [true, true]);
  assert.equal(await approve('a', yes), true);
  assert.equal(asked, 1);
  const no = () => Promise.resolve(++asked < 0);
  assert.equal(await approve('b', no), false);
  assert.equal(await approve('b', no), false);
  assert.equal(asked, 3);
});

test('safeWriteFile replaces and creates files, writes through links and leaves no temp file', async () => {
  const base = tempDir();
  try {
    const real = path.join(base, 'real');
    fs.mkdirSync(real);
    const file = path.join(real, 'a.md');
    fs.writeFileSync(file, 'old');
    if (process.platform !== 'win32') fs.chmodSync(file, 0o640);
    const link = path.join(base, 'link');
    fs.symlinkSync(real, link, 'junction');

    await safeWriteFile(path.join(link, 'a.md'), 'new');
    await safeWriteFile(path.join(real, 'b.md'), 'created');

    assert.equal(fs.readFileSync(file, 'utf8'), 'new');
    assert.equal(fs.readFileSync(path.join(real, 'b.md'), 'utf8'), 'created');
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o640);
    assert.deepEqual(fs.readdirSync(real).sort(), ['a.md', 'b.md']);
    assert.deepEqual(listFilesSync(real).map((f) => path.basename(f)).sort(), ['a.md', 'b.md']);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('temp write names are recognised so the file lists can leave them out', () => {
  assert.equal(isTempWriteName('specs/.~sb-12-abcdef.tmp'), true);
  assert.equal(isTempWriteName('specs/notes.tmp'), false);
  assert.equal(isTempWriteName('.~sb-12/file.md'), false);
});

test('diagramSaveProblem refuses other file types and files changed since they were sent', () => {
  assert.match(diagramSaveProblem('a.md', undefined, 'x', 'y') ?? '', /not a diagram/);
  assert.match(diagramSaveProblem('a.html', 'sent', 'changed', 'mine') ?? '', /changed on disk/);
  assert.equal(diagramSaveProblem('a.html', 'sent', 'sent', 'mine'), null);
  assert.equal(diagramSaveProblem('a.html', 'sent', null, 'mine'), null);
  assert.equal(diagramSaveProblem('a.html', 'sent', 'mine', 'mine'), null);
  assert.equal(diagramSaveProblem('flow.mmd', undefined, 'x', 'y'), null);
});

test('moveWithRollback undoes finished renames in reverse order after a failure', async () => {
  const moves = [
    { from: 'a', to: 'x/a' },
    { from: 'b', to: 'x/b' },
    { from: 'c', to: 'x/c' },
  ];
  const calls: string[] = [];
  const res = await moveWithRollback(moves, async (from, to) => {
    if (from === 'c') throw new Error('locked');
    calls.push(`${from}>${to}`);
  });
  assert.deepEqual(res.moved, []);
  assert.match(String(res.error), /locked/);
  assert.deepEqual(calls, ['a>x/a', 'b>x/b', 'x/b>b', 'x/a>a']);

  const stuck = await moveWithRollback(moves, async (from) => {
    if (from === 'c' || from === 'x/a') throw new Error('locked');
  });
  assert.deepEqual(stuck.moved, [moves[0]]);

  const all = await moveWithRollback(moves, async () => {});
  assert.deepEqual(all.moved, moves);
  assert.equal(all.error, undefined);
});

test('createLimiter runs no more than the limit at once, also after failures', async () => {
  const limit = createLimiter(3);
  let running = 0;
  let peak = 0;
  const task = (i: number) =>
    limit(async () => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 2));
      running--;
      if (i % 4 === 0) throw new Error('x');
    });
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => task(i)));
  assert.equal(peak, 3);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 3);
});
