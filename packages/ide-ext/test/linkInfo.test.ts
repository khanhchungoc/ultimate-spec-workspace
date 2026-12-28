import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import { createLinkDescriber } from '../src/linkInfo.ts';
import { walkSpecTree } from '../src/specTree.ts';

/** A real temp folder, so that the expected paths are not links themselves (macOS `/tmp`). */
function tempDir(t: TestContext): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'link-info-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function folder(...parts: string[]): string {
  const dir = path.join(...parts);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** False when the OS refuses links (Windows without the right to make them). */
function tryLink(target: string, link: string, type: 'file' | 'dir' = 'dir'): boolean {
  try {
    fs.symlinkSync(target, link, type === 'dir' && process.platform === 'win32' ? 'junction' : type);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EPERM' || code === 'EACCES') return false;
    throw err;
  }
}

test('a link into the workspace gets the workspace path of its target, in the deepest folder', (t) => {
  const base = tempDir(t);
  const root = folder(base, 'ws');
  const specs = folder(root, 'docs', 'specs');
  const single = createLinkDescriber([{ rootPath: root, prefix: '' }]);
  assert.deepEqual(single(specs), { real: specs, inside: 'docs/specs' });
  assert.deepEqual(single(root), { real: root, inside: '' });

  const nested = createLinkDescriber([
    { rootPath: root, prefix: 'ws' },
    { rootPath: path.join(root, 'docs'), prefix: 'docs' },
  ]);
  assert.equal(nested(specs).inside, 'docs/specs', 'the prefix of the deeper folder, then the rest');
  assert.equal(nested(root).inside, 'ws');

  const alias = path.join(base, 'alias');
  if (!tryLink(root, alias)) return;
  assert.equal(createLinkDescriber([{ rootPath: alias, prefix: '' }])(specs).inside, 'docs/specs', 'a workspace opened through a link');
});

test('outside the workspace, top is the highest folder of the repository that holds no workspace folder', (t) => {
  const base = tempDir(t);
  const root = folder(base, 'ws');
  const describe = createLinkDescriber([{ rootPath: root, prefix: '' }]);

  const loose = folder(base, 'loose', 'specs');
  assert.deepEqual(describe(loose), { real: loose });

  const repo = folder(base, 'repo');
  fs.writeFileSync(path.join(repo, '.git'), 'gitdir: elsewhere\n');
  const specs = folder(repo, 'platform', 'billing', 'specs');
  assert.deepEqual(describe(specs), { real: specs, top: repo });
  const file = path.join(specs, 'a.md');
  fs.writeFileSync(file, '# A\n');
  assert.deepEqual(describe(file), { real: file, top: repo });
});

test('a folder around the workspace is never the one to add', (t) => {
  const repo = tempDir(t);
  folder(repo, '.git');
  const root = folder(repo, 'apps', 'web');
  const describe = createLinkDescriber([{ rootPath: root, prefix: '' }]);
  assert.equal(describe(folder(repo, 'libs', 'a', 'specs')).top, path.join(repo, 'libs'));
  assert.equal(describe(folder(repo, 'apps', 'other', 'specs')).top, path.join(repo, 'apps', 'other'));
  assert.deepEqual(describe(path.join(repo, 'apps')), { real: path.join(repo, 'apps'), around: true });
  assert.deepEqual(describe(repo), { real: repo, around: true });
});

test('walkSpecTree fills link on folder, lazy, cyclic and file links', async (t) => {
  const base = tempDir(t);
  const root = folder(base, 'ws');
  const specs = folder(root, 'specs');
  fs.writeFileSync(path.join(specs, 'a.md'), '# A\n');
  const linked =
    tryLink(specs, path.join(root, 'folder-link')) &&
    tryLink(specs, path.join(root, 'lazy-link')) &&
    tryLink(root, path.join(specs, 'loop')) &&
    tryLink(path.join(specs, 'a.md'), path.join(root, 'file-link.md'), 'file');
  if (!linked) return t.skip('this system refuses links');

  const tree = await walkSpecTree(root, root, '', () => false, Infinity, { isLazyDir: (rel) => rel === 'lazy-link' }, undefined, {
    describeLink: createLinkDescriber([{ rootPath: root, prefix: '' }]),
  });
  const byPath = new Map<string, FileTreeNode>();
  const collect = (nodes: FileTreeNode[]) => {
    for (const node of nodes) {
      byPath.set(node.path, node);
      collect(node.children ?? []);
    }
  };
  collect(tree);
  const inside = (at: string) => byPath.get(at)?.link?.inside;
  assert.equal(inside('folder-link'), 'specs');
  assert.equal(inside('lazy-link'), 'specs');
  assert.equal(byPath.get('lazy-link')?.lazy, true);
  assert.equal(inside('specs/loop'), '');
  assert.deepEqual(byPath.get('specs/loop')?.children, []);
  assert.equal(inside('file-link.md'), 'specs/a.md');
  assert.equal(byPath.get('specs/a.md')?.link, undefined);
});
