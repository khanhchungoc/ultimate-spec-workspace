import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectSpecs } from '../../ui-core/src/specBoard.ts';
import { isSpecInput } from '../../ui-core/src/specSidecars.ts';
import { buildSpecModel, columnCounts } from '../../ui-core/src/specView.ts';
import { DEMOS } from '../src/demos/list.ts';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => fs.readFileSync(path.resolve(web, file), 'utf8');

/**
 * `levels` counts epics, features and stories. `columns` counts stories per board column.
 * `orphans` counts items without a parent: only epics, or all of the top level of a framework that has no epics.
 */
const EXPECTED: Record<string, { levels: number[]; columns: number[]; orphans: number }> = {
  //                     epic feature story        open progress closed none
  bmad: { levels: [3, 0, 9], columns: [5, 2, 2, 0], orphans: 2 },
  openspec: { levels: [0, 0, 6], columns: [2, 2, 2, 0], orphans: 6 },
  'spec-kit': { levels: [0, 3, 9], columns: [5, 2, 2, 0], orphans: 3 },
  kiro: { levels: [0, 5, 8], columns: [4, 2, 2, 0], orphans: 5 },
  'ai-dlc': { levels: [3, 6, 9], columns: [7, 0, 2, 0], orphans: 3 },
  superpowers: { levels: [0, 0, 5], columns: [5, 0, 0, 0], orphans: 5 },
  gsd: { levels: [0, 4, 8], columns: [3, 0, 5, 0], orphans: 4 },
  'backlog-md': { levels: [2, 1, 8], columns: [4, 2, 2, 0], orphans: 2 },
};

function filesOf(slug: string) {
  const root = path.join(web, 'demo', slug, 'workspace');
  const paths = fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replace(/\\/g, '/'));
  const docs = paths.filter(isSpecInput).map((p) => ({ path: p, text: fs.readFileSync(path.join(root, p), 'utf8') }));
  return { paths, docs };
}

test('every demo in the list has a row here, a page and a README link', () => {
  assert.deepEqual(DEMOS.map((demo) => demo.slug).sort(), Object.keys(EXPECTED).sort());
  const config = read('vite.config.ts');
  assert.match(config, /DEMOS\.map\(\(\{ slug \}\) => `demo\/\$\{slug\}\/index\.html`\)/);
  for (const { slug } of DEMOS) {
    assert.ok(fs.existsSync(path.join(web, 'demo', slug, 'index.html')), slug);
    assert.ok(read(`src/demos/${slug}.ts`).includes(`demo/${slug}/workspace/`), slug);
    for (const readme of ['../../README.md', '../../README.vi.md']) {
      assert.ok(read(readme).includes(`/ultimate-spec-workspace/demo/${slug}/)`), `${readme} ${slug}`);
    }
  }
});

for (const [slug, expected] of Object.entries(EXPECTED)) {
  test(`the ${slug} demo gives its board`, () => {
    const { docs } = filesOf(slug);
    const model = buildSpecModel(detectSpecs(docs));
    const items = [...model.items.values()];
    assert.deepEqual(['epic', 'feature', 'story'].map((level) => items.filter((item) => item.level === level).length), expected.levels);
    const columns = columnCounts(model, model.all.stories);
    assert.deepEqual([columns.open, columns.progress, columns.closed, columns.none], expected.columns);
    assert.equal(items.filter((item) => !item.parent).length, expected.orphans);
    assert.deepEqual(items.filter((item) => item.conflict).map((item) => item.key), []);
    assert.ok(docs.some((doc) => doc.text.includes('```mermaid')), 'a Mermaid diagram');
  });

  test(`links in the ${slug} demo lead to demo files`, () => {
    const { paths, docs } = filesOf(slug);
    assert.ok(docs.find((doc) => doc.path === 'README.md')!.text.split('\n').length < 40, 'a short README');
    const broken: string[] = [];
    for (const { path: from, text } of docs) {
      for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(?:https?:|mailto:|#)/.test(target)) continue;
        const file = path.posix.join(path.posix.dirname(from), decodeURI(target.split('#')[0]));
        if (!paths.includes(file)) broken.push(`${from} -> ${target}`);
      }
    }
    assert.deepEqual(broken, []);
  });
}
