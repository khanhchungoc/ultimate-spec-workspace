import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  GIT_IGNORED_DIRS_ARGS,
  MAX_IGNORED_SPEC_FILES,
  globToRegExp,
  isLazyDirName,
  makeExcludeMatcher,
  makeLazyDirMatcher,
  parseIgnoredDirs,
} from '../src/explorerExclude.ts';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import { walkSpecTree } from '../src/specTree.ts';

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
    rootPath: os.tmpdir(),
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
  const lazy = makeLazyDirMatcher({ rootPath: os.tmpdir(), ignoredDirs: null, isSearchExcluded: makeExcludeMatcher(VS_CODE_SEARCH_EXCLUDE) });
  for (const dir of ['node_modules', 'build', 'app/bin', 'x/.venv']) assert.equal(lazy.isLazyDir(dir), true, dir);
  for (const dir of ['docs', 'specs', '.github']) assert.equal(lazy.isLazyDir(dir), false, dir);
  assert.equal(isLazyDirName('obj'), true);
});

test('changes inside lazy folders are ignored; the folder itself and files matched by search.exclude are not', () => {
  const lazy = makeLazyDirMatcher({ rootPath: os.tmpdir(), ignoredDirs: new Set(['dist']), isSearchExcluded: makeExcludeMatcher(VS_CODE_SEARCH_EXCLUDE) });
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

/** A real Git folder with the given ignore rules and files, plus the matcher and file list the extension would build. */
async function ignoredRepo(gitignore: string, files: string[], run: (repo: {
  root: string;
  lazy: ReturnType<typeof makeLazyDirMatcher>;
  list: () => Promise<{ read: string[]; lazy: string[] }>;
}) => void | Promise<void>, searchExclude: Record<string, unknown> = VS_CODE_SEARCH_EXCLUDE): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ignored-specs-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    fs.writeFileSync(path.join(root, '.gitignore'), gitignore);
    for (const f of files) write(root, f);
    const stdout = execFileSync('git', [...GIT_IGNORED_DIRS_ARGS], { cwd: root, encoding: 'utf8' });
    const isSearchExcluded = makeExcludeMatcher(searchExclude);
    const lazy = makeLazyDirMatcher({ rootPath: root, ignoredDirs: parseIgnoredDirs(stdout), isSearchExcluded });
    const list = async () => {
      const out = { read: [] as string[], lazy: [] as string[] };
      const visit = (nodes: FileTreeNode[]) => {
        for (const n of nodes) {
          if (n.lazy) out.lazy.push(n.path);
          else if (n.kind === 'file') out.read.push(n.path);
          else visit(n.children ?? []);
        }
      };
      visit(await walkSpecTree(root, root, '', (rel) => rel === '.git' || rel === '.gitignore', Infinity, lazy));
      out.read.sort();
      out.lazy.sort();
      return out;
    };
    await run({ root, lazy, list });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function write(root: string, file: string): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), 'x');
}

test('an ignored .planning folder is read, an ignored dist folder is not', async () => {
  await ignoredRepo('.planning/\ndist/\n', ['.planning/phases/1/1-PLAN.md', 'dist/a.md'], async ({ lazy, list }) => {
    assert.deepEqual(await list(), { read: ['.planning/phases/1/1-PLAN.md'], lazy: ['dist'] });
    assert.equal(lazy.isInsideLazyDir('.planning/phases/1/1-PLAN.md'), false);
    assert.equal(lazy.isInsideLazyDir('dist/a.md'), true);
  });
});

test('ignored .agent-artifacts and .workspace folders are read', async () => {
  const files = ['.agent-artifacts/requirements/output/a.md', '.workspace/stream/specs/epics/b.md'];
  await ignoredRepo('.agent-artifacts/\n.workspace/\n', files, async ({ lazy, list }) => {
    assert.deepEqual(await list(), { read: files, lazy: [] });
    for (const file of files) assert.equal(lazy.isInsideLazyDir(file), false, file);
  });
});

test('with an ignored .claude, only its spec folder and its own files are read', async () => {
  const files = ['.claude/settings.json', '.claude/epics/auth/epic.md', '.claude/skills/x/SKILL.md', '.claude/projects/log.md'];
  await ignoredRepo('.claude/\n', files, async ({ lazy, list }) => {
    assert.deepEqual(await list(), {
      read: ['.claude/epics/auth/epic.md', '.claude/settings.json'],
      lazy: ['.claude/projects', '.claude/skills'],
    });
    // The change watcher agrees with the list.
    assert.equal(lazy.isInsideLazyDir('.claude/epics/auth/epic.md'), false);
    assert.equal(lazy.isInsideLazyDir('.claude\\epics\\auth\\new.md'), false);
    assert.equal(lazy.isInsideLazyDir('.claude/settings.json'), false);
    assert.equal(lazy.isInsideLazyDir('.claude/skills/x/SKILL.md'), true);
    assert.equal(lazy.isInsideLazyDir('.claude/projects/log.md'), true);
  });
});

test('an ignored parent without a spec folder stays closed until one appears', async () => {
  await ignoredRepo('.claude/\n', ['.claude/skills/SKILL.md'], async ({ root, lazy, list }) => {
    assert.deepEqual(await list(), { read: [], lazy: ['.claude'] });
    write(root, '.claude/epics/e.md');
    assert.equal(lazy.isInsideLazyDir('.claude/epics/e.md'), false);
    assert.deepEqual((await list()).read, ['.claude/epics/e.md']);
  });
});

test('an ignored spec folder excluded in search settings stays closed', async () => {
  await ignoredRepo('.planning/\n', ['.planning/a.md'], async ({ lazy, list }) => {
    assert.deepEqual(await list(), { read: [], lazy: ['.planning'] });
    assert.equal(lazy.isInsideLazyDir('.planning/a.md'), true);
  }, { '**/.planning': true });
});

test('dependency folders stay closed inside an ignored spec folder', async () => {
  await ignoredRepo('.planning/\n', ['.planning/a.md', '.planning/tool/node_modules/p/README.md', '.planning/dist/x.md'], async ({ lazy, list }) => {
    assert.deepEqual(await list(), { read: ['.planning/a.md'], lazy: ['.planning/dist', '.planning/tool/node_modules'] });
    assert.equal(lazy.isInsideLazyDir('.planning/dist/x.md'), true);
  }, {});
});

test('a specs folder counts only at the root, not inside an ignored tree', async () => {
  await ignoredRepo('specs/\nnode_modules/\ndist/\n', ['specs/a.md', 'node_modules/x/specs/b.md', 'dist/specs/c.md'], async ({ lazy, list }) => {
    assert.deepEqual(await list(), { read: ['specs/a.md'], lazy: ['dist', 'node_modules'] });
    assert.equal(lazy.isInsideLazyDir('node_modules/x/specs/b.md'), true);
    assert.equal(lazy.isInsideLazyDir('dist/specs/c.md'), true);
  }, {});
});

test('an ignored spec folder over the file limit stays closed', async () => {
  const files = Array.from({ length: MAX_IGNORED_SPEC_FILES }, (_, i) => `.planning/${i % 2}/${i}.md`);
  await ignoredRepo('.planning/\nopenspec/\n', [...files, 'openspec/a.md'], async ({ root, list }) => {
    assert.equal((await list()).read.length, MAX_IGNORED_SPEC_FILES + 1, 'at the limit: read');
  });
  await ignoredRepo('.planning/\nopenspec/\n', [...files, '.planning/one-more.md', 'openspec/a.md'], async ({ lazy, list }) => {
    assert.deepEqual(await list(), { read: ['openspec/a.md'], lazy: ['.planning'] });
    assert.equal(lazy.isInsideLazyDir('.planning/0/0.md'), true);
  });
});
