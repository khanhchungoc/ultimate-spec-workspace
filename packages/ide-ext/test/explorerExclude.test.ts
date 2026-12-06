import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  GIT_IGNORED_DIRS_ARGS,
  globToRegExp,
  isLazyDirName,
  makeExcludeMatcher,
  makeLazyDirMatcher,
  parseIgnoredDirs,
} from '../src/explorerExclude.ts';

test('VS Code default files.exclude hides .git and OS junk, nothing else', () => {
  const isExcluded = makeExcludeMatcher({
    '**/.git': true,
    '**/.svn': true,
    '**/.hg': true,
    '**/.DS_Store': true,
    '**/Thumbs.db': true,
  });
  assert.equal(isExcluded('.git'), true);
  assert.equal(isExcluded('.git/config'), true);
  assert.equal(isExcluded('src/sub/.DS_Store'), true);
  for (const shown of ['.github', '.vscode', '.gitignore', 'node_modules', 'bin/Debug/a.dll', '.agent-artifacts/x.md']) {
    assert.equal(isExcluded(shown), false, shown);
  }
});

test('user patterns: disabled entries, root-only globs, wildcards and braces', () => {
  const isExcluded = makeExcludeMatcher({
    '**/bin': true,
    'obj': true,
    '**/*.{tmp,log}': true,
    'docs/**': false,
    '**/*.js': { when: '$(basename).ts' },
  });
  assert.equal(isExcluded('src/App/bin/x.dll'), true);
  assert.equal(isExcluded('obj/a'), true);
  assert.equal(isExcluded('src/obj/a'), false, 'pattern without **/ matches from the root only');
  assert.equal(isExcluded('a/b/c.log'), true);
  assert.equal(isExcluded('docs/readme.md'), false, 'false turns a pattern off');
  assert.equal(isExcluded('a.js'), false, 'when-clauses are not applied');
});

test('globToRegExp basics', () => {
  assert.ok(globToRegExp('**/.git').test('.git'));
  assert.ok(globToRegExp('a/**/b').test('a/b'));
  assert.ok(globToRegExp('a/**/b').test('a/x/y/b'));
  assert.ok(!globToRegExp('*.md').test('x/y.md'));
  assert.ok(globToRegExp('**/THUMBS.db', true).test('x/thumbs.db'));
});

const VS_CODE_SEARCH_EXCLUDE = { '**/node_modules': true, '**/bower_components': true, '**/*.code-search': true };

test('Git folder: folders Git ignores are lazy, whatever their name; search.exclude adds node_modules', () => {
  const lazy = makeLazyDirMatcher({
    ignoredDirs: new Set(['bin', 'generated-docs', 'app/obj']),
    isSearchExcluded: makeExcludeMatcher(VS_CODE_SEARCH_EXCLUDE),
  });
  for (const dir of ['bin', 'generated-docs', 'app/obj', 'node_modules', 'pkg/node_modules']) {
    assert.equal(lazy.isLazyDir(dir), true, dir);
  }
  // A committed spec folder named like a build folder is read in full.
  for (const dir of ['build', 'out', 'docs', 'app', 'app/bin']) assert.equal(lazy.isLazyDir(dir), false, dir);
});

test('outside Git: the fallback name list decides', () => {
  const lazy = makeLazyDirMatcher({ ignoredDirs: null, isSearchExcluded: makeExcludeMatcher(VS_CODE_SEARCH_EXCLUDE) });
  for (const dir of ['node_modules', 'build', 'app/bin', 'x/.venv']) assert.equal(lazy.isLazyDir(dir), true, dir);
  for (const dir of ['docs', 'specs', '.github']) assert.equal(lazy.isLazyDir(dir), false, dir);
  assert.equal(isLazyDirName('obj'), true);
});

test('changes inside lazy folders are ignored; the folder itself and files matched by search.exclude are not', () => {
  const lazy = makeLazyDirMatcher({ ignoredDirs: new Set(['dist']), isSearchExcluded: makeExcludeMatcher(VS_CODE_SEARCH_EXCLUDE) });
  assert.equal(lazy.isInsideLazyDir('dist/a.js'), true);
  assert.equal(lazy.isInsideLazyDir('node_modules/react/index.js'), true);
  assert.equal(lazy.isInsideLazyDir('dist'), false);
  assert.equal(lazy.isInsideLazyDir('docs/spec.md'), false);
  assert.equal(lazy.isInsideLazyDir('docs/my.code-search'), false);
});

test('parseIgnoredDirs keeps whole folders only', () => {
  assert.deepEqual([...parseIgnoredDirs('node_modules/\0.env\0packages/app/dist/\0')], ['node_modules', 'packages/app/dist']);
  assert.equal(parseIgnoredDirs('').size, 0);
  assert.equal(parseIgnoredDirs('./\0').size, 0);
});

test('real Git: ignored folders (and folders of only ignored files) are listed; committed and untracked spec folders are not', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lazy-dirs-'));
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    fs.writeFileSync(path.join(root, '.gitignore'), 'bin/\nnode_modules/\n*.log\n');
    for (const f of ['bin/app.dll', 'node_modules/react/README.md', 'build/spec.md', 'new-specs/a.md', 'docs/b.log']) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), 'x');
    }
    git('add', 'build/spec.md', '.gitignore');
    const dirs = parseIgnoredDirs(git(...GIT_IGNORED_DIRS_ARGS));
    // `docs` holds only ignored files, so Git (like VS Code search) skips it as a whole.
    assert.deepEqual([...dirs].sort(), ['bin', 'docs', 'node_modules']);
    // Run from a sub-folder (a workspace folder inside a repository): paths are relative to it.
    fs.mkdirSync(path.join(root, 'sub/bin'), { recursive: true });
    fs.writeFileSync(path.join(root, 'sub/bin/x.dll'), 'x');
    fs.writeFileSync(path.join(root, 'sub/spec.md'), 'x');
    const sub = execFileSync('git', [...GIT_IGNORED_DIRS_ARGS], { cwd: path.join(root, 'sub'), encoding: 'utf8' });
    assert.deepEqual([...parseIgnoredDirs(sub)], ['bin']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
