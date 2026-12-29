/** Path guards for workspace config files across several workspace folders. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { resolveInRoots } from '../src/workspacePaths.ts';

const FILE = '.spec-explorer.yaml';

test('a path without a folder prefix is refused', () => {
  const roots = [{ rootPath: '/a', prefix: 'a' }, { rootPath: '/b', prefix: 'b' }];
  assert.equal(resolveInRoots(FILE, roots), null);
  assert.equal(resolveInRoots('a/../x', roots), null);
  assert.equal(resolveInRoots(`b/${FILE}`, roots)?.resolved, path.resolve('/b', FILE));
});
