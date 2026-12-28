import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecFolderSetup } from '../../shared/src/specs.ts';
import { detectSpecs, underRoots } from '../src/specBoard.ts';
import { createSpecSource } from '../src/specSource.ts';
import { addLinkRows, collectSpecLinks, groupOutsideLinks, resolveSpecLinks, type OutsideLink, type SpecLink, outsideLinkAt, specAlias } from '../src/specLinks.ts';

const linksOf = (links: Record<string, SpecLink>) => new Map(Object.entries(links));
/** `apps/link` leads to `specs`, `specs/loop` back to the root, `out` leaves the workspace. */
const LINKS = linksOf({
  'apps/link': { real: '/ws/specs', inside: 'specs' },
  'specs/loop': { real: '/ws', inside: '' },
  out: { real: '/shared/specs' },
});
const kept = (paths: string[], setup: SpecFolderSetup = {}, links = LINKS) => resolveSpecLinks(paths, links, setup).paths;

test('one path for each file, and the real path wins', () => {
  assert.deepEqual(kept(['apps/link/a.md', 'specs/a.md', 'specs/loop/specs/a.md']), ['specs/a.md']);
  assert.deepEqual(kept(['apps/link/a.md']), ['apps/link/a.md'], 'only the link shows the file');
  assert.deepEqual(kept(['specs/loop/readme.md', 'readme.md']), ['readme.md']);
});

test('without links the same list comes back', () => {
  const paths = ['b.md', 'a.md'];
  assert.equal(resolveSpecLinks(paths, new Map(), {}).paths, paths);
});

test('the link path stands in when the setup leaves the real one out, or a picked link folder asks for it', () => {
  const both = ['apps/link/a.md', 'specs/a.md'];
  assert.deepEqual(kept(both, { levels: { specs: 'ignore' } }), ['apps/link/a.md']);
  assert.deepEqual(kept(both, { roots: ['apps/link'] }), ['apps/link/a.md']);
  const tool = linksOf({ 'docs/skills': { real: '/ws/.claude/skills', inside: '.claude/skills' } });
  assert.deepEqual(kept(['.claude/skills/a.md', 'docs/skills/a.md'], {}, tool), ['docs/skills/a.md']);
});

test('files outside the workspace are not read, and are listed by their link', () => {
  const links = linksOf({
    out: { real: '/shared/specs', top: '/shared' },
    empty: { real: '/shared/code' },
    '.claude/skills/out': { real: '/shared/tools' },
    'one.md': { real: '/shared/notes/one.md' },
  });
  const paths = ['out/a.md', 'out/b.md', 'out/prd.json', 'empty/prd.json', '.claude/skills/out/s.md', 'one.md', 'in.md'];
  const found = resolveSpecLinks(paths, links, {});
  assert.deepEqual(found.paths, ['in.md']);
  assert.deepEqual(found.outside.map(({ link, real, files }) => [link, real, files.length]), [
    ['one.md', '/shared/notes', 1],
    ['out', '/shared/specs', 2],
  ]);
  assert.deepEqual(resolveSpecLinks(paths, links, { levels: { out: 'ignore' } }).outside.map(({ link }) => link), ['one.md']);
});

test('collectSpecLinks takes the links of every depth', () => {
  const links = collectSpecLinks([
    { kind: 'dir', name: 'a', path: 'a', children: [{ kind: 'dir', name: 'b', path: 'a/b', link: { real: '/x' } }] },
    { kind: 'file', name: 'c.md', path: 'c.md', link: { real: '/y', inside: 'y.md' } },
  ]);
  assert.deepEqual([...links.keys()], ['a/b', 'c.md']);
});

/** An outside link to a folder with one file. */
const out = (link: string, real: string, extra: Partial<OutsideLink> = {}): OutsideLink => ({
  link, real, target: real, isFile: false, files: [`${link}/a.md`], ...extra,
});
const groups = (...links: OutsideLink[]) =>
  groupOutsideLinks(links).map(({ real, links, count, broad }) => ({ real, links, count, broad }));

test('links into one repository share their closest folder, other folders stay apart', () => {
  const found = groups(
    out('b', '/repo/platform/billing', { top: '/repo' }),
    out('a', '/repo/platform/auth', { top: '/repo' }),
    out('o', '/other/auth', { top: '/other' })
  );
  assert.deepEqual(found, [
    { real: '/other/auth', links: ['o'], count: 1, broad: false },
    { real: '/repo/platform', links: ['a', 'b'], count: 2, broad: true },
  ]);
});

test('a folder inside the folder of another row joins it, and a shared file counts once', () => {
  const nested = out('outer/again', '/s/specs/sub', { files: ['outer/again/a.md'] });
  const outer = out('outer', '/s/specs', { files: ['outer/sub/a.md', 'outer/b.md'] });
  assert.deepEqual(groups(nested, outer), [{ real: '/s/specs', links: ['outer', 'outer/again'], count: 2, broad: false }]);
  assert.equal(groups(out('one', '/a/b'), out('two', '/a/bc')).length, 2, 'whole segments only');
});

test('Windows paths, drive roots and the POSIX root keep their text', () => {
  const top = (link: string, real: string, root: string) => out(link, real, { top: root });
  assert.equal(groups(top('a', 'C:\\r\\x\\a', 'C:\\r'), top('b', 'C:\\r\\x\\b', 'C:\\r'))[0].real, 'C:\\r\\x');
  assert.equal(groups(top('a', 'D:\\a', 'D:\\'), top('b', 'D:\\b', 'D:\\'))[0].real, 'D:\\');
  assert.equal(groups(top('a', '/a', '/'), top('b', '/b', '/'))[0].real, '/');
});

test('a file link offers its folder, which holds more than the file; a folder around the workspace is left out', () => {
  const file = out('one.md', '/n', { target: '/n/one.md', isFile: true, files: ['one.md'] });
  assert.deepEqual(groups(file), [{ real: '/n', links: ['one.md'], count: 1, broad: true }]);
  const around = out('up', '/repo', { around: true });
  assert.deepEqual(groups(around, out('lib', '/repo/lib')), [{ real: '/repo/lib', links: ['lib'], count: 1, broad: false }]);
});

test('Spec folders also lists outside links, so an ignored one can come back', () => {
  const rows = addLinkRows([], ['out/a.md', 'specs/a.md'], LINKS, { levels: { out: 'ignore' } }, '');
  assert.deepEqual(rows, [{ folder: 'out', files: 1, examples: ['a.md'], guess: null, saved: 'ignore' }]);
  assert.deepEqual(addLinkRows([], ['out/a.md'], LINKS, {}, 'specs'), [], 'not below the picked folder');
});

test('a story that names its epic by ID keeps it when the specs folder also has a link', async () => {
  const files: Record<string, string> = {
    'specs/epics/pay.md': '---\ntype: epic\nid: EP-1\n---\n# Pay\n',
    'specs/stories/card.md': '---\ntype: story\nid: US-1\nepic: EP-1\n---\n# Card\n',
  };
  const read = (path: string) => files[path.replace('apps/link/', 'specs/')];
  const paths = ['apps/link/epics/pay.md', 'apps/link/stories/card.md', ...Object.keys(files)];
  const source = createSpecSource(async (asked) => asked.map((path) => ({ path, text: read(path) })));

  const items = await source.load(resolveSpecLinks(paths, LINKS, {}).paths);
  assert.deepEqual(items.map(({ path }) => path).sort(), Object.keys(files));
  const epic = items.find((item) => item.level === 'epic')!;
  const story = items.find((item) => item.level === 'story')!;
  assert.equal(story.parent, epic.key);
  assert.equal(story.conflict, null);

  const unresolved = detectSpecs(paths.map((path) => ({ path, text: read(path) })));
  assert.equal(unresolved.filter((item) => item.level === 'epic').length, 2, 'without the choice there are two epics');
});

test('files of an allowed link are kept, one for each real file', () => {
  const links = linksOf({
    one: { real: '/shared/specs', allowed: true },
    two: { real: '/shared/specs', allowed: true },
    'deep': { real: '/shared/specs/sub', allowed: true },
    no: { real: '/other' },
  });
  const found = resolveSpecLinks(['one/a.md', 'two/a.md', 'two/b.md', 'deep/c.md', 'one/sub/c.md', 'no/x.md', 'in.md'], links, {});
  assert.deepEqual(found.paths, ['one/a.md', 'two/b.md', 'deep/c.md', 'in.md']);
  assert.deepEqual(found.outside.map(({ link }) => link), ['no']);
  assert.deepEqual(kept(['one/a.md', 'two/a.md'], { roots: ['two'] }, links), ['two/a.md']);
});

test('outsideLinkAt finds the link that a folder is or is inside', () => {
  assert.equal(outsideLinkAt('out/a/b', LINKS)?.link, 'out');
  assert.equal(outsideLinkAt('out', LINKS)?.link, 'out');
  assert.equal(outsideLinkAt('apps/link', LINKS), null);
  assert.equal(outsideLinkAt('', LINKS), null);
});

test('specAlias gives the chosen path of a file, from any of its paths', () => {
  const alias = specAlias(['apps/link/a.md', 'specs/b.md'], LINKS);
  assert.equal(alias('specs/a.md'), 'apps/link/a.md');
  assert.equal(alias('apps/link/b.md'), 'specs/b.md');
  assert.equal(alias('other.md'), 'other.md');
  const allowed = linksOf({ one: { real: '/s', allowed: true }, two: { real: '/s', allowed: true } });
  assert.equal(specAlias(['two/a.md'], allowed)('one/a.md'), 'two/a.md');
});

test('a picked link folder, and a folder that holds one, give the specs of the link', async () => {
  const links = linksOf({ 'docs/link': { real: '/ws/specs', inside: 'specs' } });
  const all = ['docs/link/us-1.us.md', 'specs/us-1.us.md'];
  const source = createSpecSource(async (paths) => paths.map((path) => ({ path, text: '---\nid: US-1\n---\n# One' })));
  const saved = resolveSpecLinks(all, links, {}).paths;
  assert.deepEqual(saved, ['specs/us-1.us.md']);
  await source.load(saved);
  for (const root of ['docs/link', 'docs']) {
    const picked = resolveSpecLinks(all, links, { roots: [root] }).paths;
    const items = await source.preview({}, picked);
    assert.deepEqual(underRoots(items, [root]).map(({ path }) => path), ['docs/link/us-1.us.md'], root);
  }
});
