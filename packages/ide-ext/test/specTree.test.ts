import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { walkSpecTree } from '../src/specTree.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function trySymlink(target: string, linkPath: string, type: 'file' | 'dir' | 'junction'): boolean {
  try {
    fs.symlinkSync(target, linkPath, type);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EPERM' || code === 'EACCES') return false;
    throw err;
  }
}

test('walkSpecTree includes in-root directory symlinks, prevents cycles, and excludes out-of-root symlinks', async (t) => {
  const root = makeTempDir('spec-tree-root-');
  const outside = makeTempDir('spec-tree-outside-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const targetDir = path.join(root, 'target-dir');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'spec.md'), '# Spec\n');
  fs.writeFileSync(path.join(outside, 'secret.md'), '# Outside\n');

  // Directory junction/symlink inside root
  const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
  assert.equal(trySymlink(targetDir, path.join(root, 'linked-dir'), dirLinkType), true);
  // Cycle back to root
  assert.equal(trySymlink(root, path.join(targetDir, 'loop-back'), dirLinkType), true);
  // Out-of-root directory symlink must not appear
  assert.equal(trySymlink(outside, path.join(root, 'outside-dir'), dirLinkType), true);
  // Broken symlink must not appear
  trySymlink(path.join(root, 'missing-target'), path.join(root, 'broken-link'), dirLinkType);

  const tree = await walkSpecTree(root, root);
  const names = tree.map((n) => n.name);
  assert.deepEqual(names, ['linked-dir', 'target-dir']);

  const linkedDir = tree.find((n) => n.name === 'linked-dir');
  assert.equal(linkedDir?.kind, 'dir');
  assert.deepEqual(
    linkedDir?.children?.map((c) => c.name),
    ['loop-back', 'spec.md']
  );
  const loopBack = linkedDir?.children?.find((c) => c.name === 'loop-back');
  assert.equal(loopBack?.kind, 'dir');
  assert.deepEqual(loopBack?.children, []);
});

test('walkSpecTree includes in-root file symlinks when OS permits file symlinks', async (t) => {
  const root = makeTempDir('spec-tree-file-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const targetFile = path.join(root, 'real.md');
  fs.writeFileSync(targetFile, '# Real\n');
  const fileLink = path.join(root, 'alias.md');
  if (!trySymlink(targetFile, fileLink, 'file')) {
    t.skip('OS does not permit unprivileged file symlinks');
    return;
  }

  const tree = await walkSpecTree(root, root);
  assert.deepEqual(
    tree.map((n) => ({ name: n.name, kind: n.kind })),
    [
      { name: 'alias.md', kind: 'file' },
      { name: 'real.md', kind: 'file' },
    ]
  );
});
