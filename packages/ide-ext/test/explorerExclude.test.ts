import test from 'node:test';
import assert from 'node:assert/strict';
import { globToRegExp, isInsideLazyDir, isLazyDirName, makeExcludeMatcher } from '../src/explorerExclude.ts';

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

test('dependency and build folders are read only when opened', () => {
  for (const name of ['node_modules', 'bin', 'obj', 'dist', '.venv']) assert.equal(isLazyDirName(name), true, name);
  for (const name of ['docs', 'src', '.github', 'specs']) assert.equal(isLazyDirName(name), false, name);
});

test('changes inside lazy folders are ignored; a file of the same name is not', () => {
  assert.equal(isInsideLazyDir('node_modules/react/index.js'), true);
  assert.equal(isInsideLazyDir('app/bin/Debug/a.dll'), true);
  assert.equal(isInsideLazyDir('Repo/packages/x/dist/a.js'), true);
  assert.equal(isInsideLazyDir('docs/spec.md'), false);
  assert.equal(isInsideLazyDir('bin'), false);
  assert.equal(isInsideLazyDir('docs/build'), false);
});
