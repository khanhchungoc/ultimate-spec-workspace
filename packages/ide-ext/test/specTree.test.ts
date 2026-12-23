import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  expandAncestorPaths,
  externalFileToken,
  isInsideRoot,
  resolveExternalAssetPath,
  resolveExternalFilePath,
  walkSpecTree,
  uniqueFolderPrefixes,
} from '../src/specTree.ts';
import { removableRootIndex } from '../src/specTree.ts';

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

test('walkSpecTree includes in-root and external directory symlinks, prevents cycles, and skips broken links', async (t) => {
  const root = makeTempDir('spec-tree-root-');
  const outside = makeTempDir('spec-tree-outside-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const targetDir = path.join(root, 'target-dir');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'spec.md'), '# Spec\n');
  fs.writeFileSync(path.join(outside, 'shared.md'), '# Outside\n');

  // Directory junction/symlink inside root
  const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
  assert.equal(trySymlink(targetDir, path.join(root, 'linked-dir'), dirLinkType), true);
  // Cycle back to root
  assert.equal(trySymlink(root, path.join(targetDir, 'loop-back'), dirLinkType), true);
  // External directory symlink inside root must appear and resolve children
  assert.equal(trySymlink(outside, path.join(root, 'outside-dir'), dirLinkType), true);
  // Broken symlink must not appear
  trySymlink(path.join(root, 'missing-target'), path.join(root, 'broken-link'), dirLinkType);

  const tree = await walkSpecTree(root, root);
  const names = tree.map((n) => n.name);
  assert.deepEqual(names, ['linked-dir', 'outside-dir', 'target-dir']);

  const linkedDir = tree.find((n) => n.name === 'linked-dir');
  assert.equal(linkedDir?.kind, 'dir');
  assert.deepEqual(
    linkedDir?.children?.map((c) => c.name),
    ['loop-back', 'spec.md']
  );
  const loopBack = linkedDir?.children?.find((c) => c.name === 'loop-back');
  assert.equal(loopBack?.kind, 'dir');
  assert.deepEqual(loopBack?.children, []);

  const outsideDir = tree.find((n) => n.name === 'outside-dir');
  assert.equal(outsideDir?.kind, 'dir');
  assert.deepEqual(
    outsideDir?.children?.map((c) => c.name),
    ['shared.md']
  );

  // External symlink path inside root is allowed, while lexical traversal outside root is blocked.
  assert.equal(isInsideRoot(path.join(root, 'outside-dir', 'shared.md'), root), true);
  assert.equal(isInsideRoot(path.resolve(root, '..', 'outside.md'), root), false);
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

test('walkSpecTree marks OS-hidden entries with hidden: true and leaves dot-files unhidden', async (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows attrib +h test only runs on win32');
    return;
  }
  const root = makeTempDir('spec-tree-hidden-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const dotFile = path.join(root, '.gitignore');
  const hiddenFile = path.join(root, 'secret.md');
  fs.writeFileSync(dotFile, 'node_modules\n');
  fs.writeFileSync(hiddenFile, '# Secret\n');
  execFileSync('attrib', ['+h', hiddenFile], { windowsHide: true });

  const tree = await walkSpecTree(root, root);
  const byName = new Map(tree.map((n) => [n.name, n]));
  assert.equal(byName.get('.gitignore')?.hidden, undefined);
  assert.equal(byName.get('secret.md')?.hidden, true);
});

test('expandAncestorPaths normalizes and includes every ancestor prefix', () => {
  assert.deepEqual(
    [...expandAncestorPaths(['/docs/api/v2/', 'specs\\auth'])].sort(),
    ['docs', 'docs/api', 'docs/api/v2', 'specs', 'specs/auth']
  );
  assert.equal(expandAncestorPaths(['', '/']).size, 0);
});

test('walkSpecTree shallow mode reads only root and expandedDirs (plus ancestors) while marking others lazy', async (t) => {
  const root = makeTempDir('spec-tree-shallow-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  for (const rel of [
    'README.md',
    'docs/api/v1/endpoints.md',
    'docs/guides/intro.md',
    'archive/2025/old.md',
  ]) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '# doc\n');
  }

  const shallow = await walkSpecTree(root, root, '', () => false, Infinity, null, undefined, {
    expandedDirs: new Set(['docs/api/v1']),
    shallow: true,
    includeOsHidden: false,
  });

  const byName = new Map(shallow.map((n) => [n.name, n]));
  // Collapsed top-level folder "archive" is marked lazy and not descended into.
  assert.equal(byName.get('archive')?.lazy, true);
  assert.deepEqual(byName.get('archive')?.children, []);

  // Ancestor "docs" is walked; its collapsed sibling "guides" is lazy while "api/v1" is walked.
  const docsChildren = new Map((byName.get('docs')?.children ?? []).map((n) => [n.name, n]));
  assert.equal(docsChildren.get('guides')?.lazy, true);
  assert.equal(docsChildren.get('api')?.lazy, undefined);

  const apiChildren = new Map((docsChildren.get('api')?.children ?? []).map((n) => [n.name, n]));
  const v1 = apiChildren.get('v1');
  assert.equal(v1?.lazy, undefined);
  assert.deepEqual(v1?.children?.map((c) => c.name), ['endpoints.md']);

  // Full background walk (shallow: false, includeOsHidden: 'expanded') populates all non-lazy dirs.
  const full = await walkSpecTree(root, root, '', () => false, Infinity, null, undefined, {
    expandedDirs: new Set(['docs/api/v1']),
    shallow: false,
    includeOsHidden: 'expanded',
    concurrency: 2,
    yieldEvery: 2,
  });
  const fullByName = new Map(full.map((n) => [n.name, n]));
  assert.equal(fullByName.get('archive')?.lazy, undefined);
  assert.equal(fullByName.get('archive')?.children?.[0]?.name, '2025');
});

test('walkSpecTree marks symlinked directories, child directories, and files with symlink: true', async () => {
  const root = makeTempDir('spec-tree-symlink-root-');
  const targetDir = makeTempDir('spec-tree-symlink-target-');
  const childTargetDir = makeTempDir('spec-tree-symlink-child-');
  try {
    await fs.promises.writeFile(path.join(targetDir, 'linked.md'), '# Linked\n', 'utf8');
    await fs.promises.writeFile(path.join(childTargetDir, 'child.md'), '# Child\n', 'utf8');
    await fs.promises.mkdir(path.join(root, 'regular'), { recursive: true });
    await fs.promises.writeFile(path.join(root, 'regular', 'doc.md'), '# Regular\n', 'utf8');
    if (!trySymlink(targetDir, path.join(root, 'linked-folder'), 'dir')) return;
    if (!trySymlink(childTargetDir, path.join(root, 'regular', 'child-linked-folder'), 'dir')) return;
    const hasFileSymlink = trySymlink(
      path.join(targetDir, 'linked.md'),
      path.join(root, 'regular', 'linked-file.md'),
      'file'
    );

    const tree = await walkSpecTree(root, root);
    const byName = new Map(tree.map((n) => [n.name, n]));
    assert.equal(byName.get('linked-folder')?.symlink, true);
    assert.equal(byName.get('regular')?.symlink, undefined);
    const regularChildren = new Map((byName.get('regular')?.children ?? []).map((n) => [n.name, n]));
    assert.equal(regularChildren.get('child-linked-folder')?.symlink, true);
    if (hasFileSymlink) {
      assert.equal(regularChildren.get('linked-file.md')?.symlink, true);
      assert.equal(regularChildren.get('doc.md')?.symlink, undefined);
    }

    // Also verify depth=1 (lazy dir expansion) preserves symlink on child dirs and files.
    const lazyChildren = await walkSpecTree(path.join(root, 'regular'), root, '', () => false, 1);
    const lazyByName = new Map(lazyChildren.map((n) => [n.name, n]));
    assert.equal(lazyByName.get('child-linked-folder')?.symlink, true);
    if (hasFileSymlink) {
      assert.equal(lazyByName.get('linked-file.md')?.symlink, true);
    }
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true });
    await fs.promises.rm(targetDir, { recursive: true, force: true });
    await fs.promises.rm(childTargetDir, { recursive: true, force: true });
  }
});

test('resolveExternalFilePath resolves only the explicitly opened external file', () => {
  const externalPath = path.join(os.tmpdir(), 'outside-plan', 'plan.md');
  const tok = externalFileToken(externalPath);
  assert.deepEqual(resolveExternalFilePath(tok, externalPath), {
    rootDir: path.dirname(path.resolve(externalPath)),
    resolved: path.resolve(externalPath),
  });
  assert.equal(resolveExternalFilePath('/etc/passwd', externalPath), null);
  assert.equal(resolveExternalFilePath('plan.md', externalPath), null);
});

test('resolveExternalAssetPath resolves relative assets inside external folder and blocks traversal', async () => {
  const dir = makeTempDir('sb-external-asset-');
  try {
    const docPath = path.join(dir, 'plan.md');
    const tok = externalFileToken(docPath);
    assert.deepEqual(resolveExternalAssetPath('./diagram.png', tok, docPath), {
      rootDir: dir,
      resolved: path.join(dir, 'diagram.png'),
    });
    assert.equal(resolveExternalAssetPath('../secret.txt', tok, docPath), null);
    assert.equal(resolveExternalAssetPath('/etc/passwd', tok, docPath), null);
    assert.equal(resolveExternalAssetPath('./diagram.png', 'other.md', docPath), null);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('uniqueFolderPrefixes gives every workspace folder its own prefix', () => {
  assert.deepEqual(uniqueFolderPrefixes(['docs', 'api']), ['docs', 'api']);
  assert.deepEqual(uniqueFolderPrefixes(['docs', 'docs', 'docs']), ['docs', 'docs (2)', 'docs (3)']);
  assert.deepEqual(uniqueFolderPrefixes(['docs', 'docs', 'docs (2)']), ['docs', 'docs (3)', 'docs (2)']);
});

test('only a multi-root workspace folder can be removed by path', () => {
  assert.equal(removableRootIndex(['docs', 'api'], 'api/'), 1);
  assert.equal(removableRootIndex(['docs', 'api'], 'docs/api'), -1);
  // A single-folder workspace: a sub-folder with the workspace's name is just a folder.
  assert.equal(removableRootIndex(['docs'], 'docs'), -1);
});
