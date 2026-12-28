import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPasteOpener,
  nearestKnownParent,
  parsePasted,
  resolvePasted,
  type PastedContext,
  type PasteHost,
} from '../src/pastedPath.ts';

const folders = ['docs', 'docs/plans', 'plans'];
const files = [
  'README.md',
  'roadmap.md',
  'docs/a b.md',
  'docs/plans/my-plan.md',
  'docs/plans/roadmap.md',
  'plans/roadmap.md',
];
const ctx: PastedContext = {
  knownPaths: new Set(['', ...folders, ...files]),
  folders: new Set(folders),
  activePath: 'docs/plans/my-plan.md',
  workspaceRoot: '/home/u/acme',
};
const windows = { ...ctx, workspaceRoot: 'C:\\Work\\Acme' };

const resolve = (text: string, context: PastedContext = ctx) => {
  const parsed = parsePasted(text);
  return parsed && resolvePasted(parsed, context);
};
const file = (path: string, headingSlug: string | null = null) => ({ type: 'file', path, headingSlug });
const folder = (path: string) => ({ type: 'folder', path });

test('every accepted form of a path opens the file or folder it names', () => {
  const cases: Array<[string, object, PastedContext?]> = [
    ['README.md', file('README.md')],
    ['docs/plans', folder('docs/plans')],
    ['docs\\plans\\roadmap.md', file('docs/plans/roadmap.md')],
    ['  "docs/plans/roadmap.md"  ', file('docs/plans/roadmap.md')],
    ['`docs/plans/roadmap.md`', file('docs/plans/roadmap.md')],
    ["'docs/plans/roadmap.md'", file('docs/plans/roadmap.md')],
    ['docs/plans/my-plan.md#Next Steps', file('docs/plans/my-plan.md', 'next-steps')],
    ['/home/u/acme/docs/plans/roadmap.md', file('docs/plans/roadmap.md')],
    ['/docs/plans/roadmap.md', file('docs/plans/roadmap.md')],
    ['c:\\work\\acme\\docs\\plans\\roadmap.md', file('docs/plans/roadmap.md'), windows],
    ['file:///C:/Work/Acme/docs/a%20b.md', file('docs/a b.md'), windows],
    ['file:///home/u/acme/docs/a%20b.md', file('docs/a b.md')],
    ['file://localhost/home/u/acme/README.md', file('README.md')],
    ['[Label with spaces](README.md)', file('README.md')],
    ['[Label](docs/plans/roadmap.md "A title")', file('docs/plans/roadmap.md')],
    ['![shot](docs/a%20b.md)', file('docs/a b.md')],
    ['[Label](<docs/a b.md>)', file('docs/a b.md')],
    ['<docs/a b.md>', file('docs/a b.md')],
    ['[Label](docs/plans/my-plan.md#Next%20Steps)', file('docs/plans/my-plan.md', 'next-steps')],
    ['[a [nested] label](README.md)', file('README.md')],
    ['[x](#intro)', { type: 'heading', headingSlug: 'intro' }],
    ['docs > plans > my-plan.md', file('docs/plans/my-plan.md')],
    ['docs>plans', folder('docs/plans')],
    ['docs › plans › my-plan.md', file('docs/plans/my-plan.md')],
    ['docs » plans » my-plan.md', file('docs/plans/my-plan.md')],
    ['docs → plans → my-plan.md', file('docs/plans/my-plan.md')],
    ['docs / plans / my-plan.md', file('docs/plans/my-plan.md')],
    ['acme > docs > plans', folder('docs/plans')],
    ['Acme › docs › plans › my-plan.md', file('docs/plans/my-plan.md')],
    ['docs > plans > my-plan.md > Next Steps', file('docs/plans/my-plan.md')],
  ];
  for (const [text, expected, context] of cases) assert.deepEqual(resolve(text, context), expected, text);
});

test('./ and ../ try next to the open file first, other paths try the workspace root first', () => {
  assert.deepEqual(resolve('roadmap.md'), file('roadmap.md'));
  assert.deepEqual(resolve('./roadmap.md'), file('docs/plans/roadmap.md'));
  assert.deepEqual(resolve('plans/roadmap.md'), file('plans/roadmap.md'));
  assert.deepEqual(resolve('../plans/roadmap.md'), file('docs/plans/roadmap.md'));
  // Only next to the open file.
  assert.deepEqual(resolve('my-plan.md'), file('docs/plans/my-plan.md'));
});

test('".." never resolves above the workspace root', () => {
  for (const text of ['../../../README.md', '[x](../../../README.md)', '/home/u/acme/../README.md']) {
    const found = resolve(text);
    assert.equal(found?.type, 'unknown', text);
    assert.deepEqual(found.type === 'unknown' && found.candidates, [], text);
  }
  assert.equal(resolve('docs > .. > .. > README.md'), null);
});

test('text that is no path of this workspace stays an ordinary search', () => {
  for (const text of ['', '   ', 'authentication flow', 'a > b', 'docs > plans > gone.md', 'x / y']) {
    assert.equal(resolve(text), null, text);
  }
});

test('broken percent codes do not throw', () => {
  for (const text of ['docs/100%.md', '[x](docs/%E0%A4%A.md)', 'file:///home/u/acme/%zz.md', 'README.md#%']) {
    assert.doesNotThrow(() => resolve(text), text);
  }
});

test('a web address is never matched with a file of the workspace', () => {
  for (const text of ['https://example.com/README.md', '[x](http://example.com/README.md)', 'mailto:a@b.co']) {
    const found = resolve(text);
    assert.equal(found?.type, 'unknown', text);
    assert.deepEqual(found.type === 'unknown' && found.candidates, [], text);
  }
});

test('nearestKnownParent finds the closest listed folder, never the root', () => {
  assert.equal(nearestKnownParent('docs/plans/old/x.md', ctx.folders), 'docs/plans');
  assert.equal(nearestKnownParent('docs/gone/x.md', ctx.folders), 'docs');
  assert.equal(nearestKnownParent('gone/x.md', ctx.folders), null);
  assert.equal(nearestKnownParent('x.md', ctx.folders), null);
});

function opener(disk: { files?: string[]; folders?: string[] } = {}) {
  const calls: string[] = [];
  const state = { ...ctx };
  const host: PasteHost = {
    context: () => ({ ...state }),
    openFile: (path, slug) => calls.push(`file ${path} ${slug ?? ''}`.trim()),
    openFolder: (path) => calls.push(`folder ${path}`),
    scrollToHeading: (slug) => calls.push(`heading ${slug}`),
    fileExists: async (path) => Boolean(disk.files?.includes(path)),
    folderExists: async (path) => Boolean(disk.folders?.includes(path)),
    say: (message) => calls.push(message),
  };
  return { calls, state, paste: createPasteOpener(host) };
}
const settle = () => new Promise((done) => setImmediate(done));

test('the opener says no to a search, and scrolls instead of reopening the open file', () => {
  const { calls, paste } = opener();
  assert.equal(paste.open('a > b'), false);
  assert.equal(paste.open('docs/plans/my-plan.md'), true);
  assert.equal(paste.open('docs/plans/my-plan.md#Next'), true);
  assert.deepEqual(calls, ['heading next']);
});

test('a file or folder on disk that is not in the list still opens', async () => {
  const disk = opener({ files: ['docs/lazy/x.md'], folders: ['docs/lazy'] });
  assert.equal(disk.paste.open('docs/lazy/x.md'), true);
  assert.equal(disk.paste.open('docs/lazy/'), true);
  await settle();
  assert.deepEqual(disk.calls.sort(), ['file docs/lazy/x.md', 'folder docs/lazy']);
});

test('a missing file shows its nearest folder and a message, or opens as typed without one', async () => {
  const { calls, paste } = opener();
  paste.open('docs/plans/old.md');
  await settle();
  assert.deepEqual(calls.splice(0), ['folder docs/plans', 'Not found: docs/plans/old.md. Showing docs/plans']);
  paste.open('gone/old.md');
  await settle();
  assert.deepEqual(calls, ['file gone/old.md']);
});

test('nothing happens when the user opened something else while the disk was checked', async () => {
  for (const disk of [{ files: ['docs/lazy/x.md'] }, {}]) {
    const { calls, state, paste } = opener(disk);
    paste.open('docs/lazy/x.md');
    state.activePath = 'README.md';
    await settle();
    assert.deepEqual(calls, []);
  }
});

test('suggestions are asked for the path inside a link or breadcrumb', () => {
  const { paste } = opener();
  assert.equal(paste.query('docs > plans > my-plan.md'), 'docs/plans/my-plan.md');
  assert.equal(paste.query('[x](docs/gone.md)'), 'docs/gone.md');
  assert.equal(paste.query('a > b'), 'a > b');
});
