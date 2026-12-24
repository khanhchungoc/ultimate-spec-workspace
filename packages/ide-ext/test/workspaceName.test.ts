import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { workspaceName } from '../src/workspaceName.ts';

const home = join('/', 'home', 'me');
const name = (folders: string[], repos: string[] = [], workspaceFile?: string) =>
  workspaceName({ workspaceFile, folders, home, exists: (file) => repos.some((repo) => file === join(repo, '.git')) });

test('workspaceName: the saved workspace, then the Git root, then the open folder', () => {
  const shop = join(home, 'code', 'shop');
  const docs = join(shop, 'docs', 'specs');
  assert.equal(name([docs], [shop], join(home, 'Big plan.code-workspace')), 'Big plan');
  assert.equal(name([docs], [shop]), 'shop');
  assert.equal(name([shop], [shop]), 'shop');
  assert.equal(name([docs]), 'specs');
});

test('workspaceName: several folders, a repo in the home folder, and no folder', () => {
  const shop = join(home, 'shop');
  const api = join(home, 'api');
  assert.equal(name([join(shop, 'docs'), join(shop, 'web')], [shop]), 'shop');
  assert.equal(name([shop, api], [shop, api]), 'shop, api');
  assert.equal(name([join(shop, 'docs')], [home]), 'docs');
  assert.equal(name([]), '');
});
