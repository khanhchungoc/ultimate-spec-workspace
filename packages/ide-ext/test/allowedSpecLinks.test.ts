import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createAllowedSpecLinks } from '../src/allowedSpecLinks.ts';

/** `base/ws` is the workspace, `base/home` the home folder, `base/specs` a folder beside them. */
function setUp(t: TestContext) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'allow-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const at = (rel: string) => path.join(base, rel);
  const write = (rel: string) => {
    fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
    fs.writeFileSync(at(rel), rel);
  };
  for (const file of ['ws/docs/a.md', 'home/h.md', 'specs/s.md', 'specs/sub/t.md', 'specs-private/p.md', 'other/o.md', 'files/one.md', 'files/two.md']) write(file);
  const link = (target: string, rel: string) => fs.symlinkSync(target, at(rel));
  const root = at('ws');
  const map = new Map<string, unknown>();
  const access = createAllowedSpecLinks({
    memento: () => ({ get: <T>(key: string) => map.get(key) as T | undefined, update: async (key, value) => void map.set(key, value) }),
    roots: () => [root],
    // As the host: only a workspace path.
    resolve: (rel) => {
      if (path.isAbsolute(rel)) return null;
      const file = path.resolve(root, rel);
      return file.startsWith(root + path.sep) ? file : null;
    },
    home: at('home'),
  });
  const canRead = (rel: string) => access.reader()(at(rel));
  return { base, at, link, access, canRead };
}

test('only a link of the workspace that leads outside is allowed', async (t) => {
  const { at, link, access, base } = setUp(t);
  link(at('ws/docs'), 'ws/inside');
  link(at('home'), 'ws/to-home');
  link(path.parse(base).root, 'ws/to-root');
  link(base, 'ws/to-parent');
  link(at('specs'), 'beside');
  link(at('specs'), 'ws/specs');
  for (const bad of [undefined, 'specs', [], [1], [null], ['docs'], ['inside'], ['missing'], ['../beside'], [at('ws/specs')], ['to-home'], ['to-root'], ['to-parent']]) {
    await assert.rejects(access.allow(bad), JSON.stringify(bad));
  }
  // One bad entry refuses all of them.
  await assert.rejects(access.allow(['specs', 'docs']));
  assert.deepEqual(access.list(), []);
});

test('an allowed folder can be read, but not a folder whose name only starts the same', async (t) => {
  const { at, link, access, canRead } = setUp(t);
  link(at('specs'), 'ws/specs');
  assert.equal(canRead('ws/docs/a.md'), true);
  assert.equal(canRead('ws/specs/s.md'), false);
  await access.allow(['specs']);
  assert.deepEqual(access.list(), [at('specs')]);
  assert.equal(canRead('ws/specs/s.md'), true);
  assert.equal(canRead('ws/specs/sub/t.md'), true);
  assert.equal(canRead('specs-private/p.md'), false);
  link(at('specs-private'), 'ws/private');
  assert.equal(canRead('ws/private/p.md'), false);
});

test('a link that is changed, or a nested link that leads elsewhere, is not read', async (t) => {
  const { at, link, access, canRead } = setUp(t);
  link(at('specs'), 'ws/specs');
  await access.allow(['specs']);
  link(at('other'), 'specs/nested');
  assert.equal(canRead('ws/specs/nested/o.md'), false);
  fs.rmSync(at('ws/specs'));
  link(at('other'), 'ws/specs');
  assert.equal(canRead('ws/specs/o.md'), false);
});

test('a link to one file allows only that file', async (t) => {
  const { at, link, access, canRead } = setUp(t);
  link(at('files/one.md'), 'ws/one.md');
  link(at('files/two.md'), 'ws/two.md');
  await access.allow(['one.md']);
  assert.equal(canRead('ws/one.md'), true);
  assert.equal(canRead('ws/two.md'), false);
  assert.equal(canRead('files/two.md'), false);
});

test('access can be taken back, for one link or for all', async (t) => {
  const { at, link, access, canRead } = setUp(t);
  link(at('specs'), 'ws/specs');
  link(at('other'), 'ws/other');
  await access.allow(['specs', 'other']);
  await access.disallow(['specs']);
  assert.deepEqual(access.list(), [at('other')]);
  assert.equal(canRead('ws/specs/s.md'), false);
  assert.equal(canRead('ws/other/o.md'), true);
  await assert.rejects(access.disallow(['docs']));
  await access.clear();
  assert.equal(canRead('ws/other/o.md'), false);
});
