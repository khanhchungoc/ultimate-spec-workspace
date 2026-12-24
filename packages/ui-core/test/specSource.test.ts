import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, detectSpecsInSteps, underRoots, type SpecCache, type SpecFile } from '../src/specBoard.ts';
import { createSpecSource } from '../src/specSource.ts';

/** A source over files in memory. `reads` holds the paths of each request. */
function sourceOf(files: Record<string, string>) {
  const reads: string[][] = [];
  const parsed: SpecCache = new Map();
  const source = createSpecSource(async (paths) => {
    reads.push(paths);
    return paths.map((path) => ({ path, text: files[path] }));
  }, parsed);
  return { files, reads, parsed, source };
}

const epicAndStory = () => ({
  'a/epics/one.md': '---\nid: E1\n---\n# One',
  'b/stories/two.md': '---\nepic-id: E1\n---\n# Two',
});

test('after one change, only that file is read and parsed again', async () => {
  const { files, reads, parsed, source } = sourceOf(epicAndStory());
  const paths = Object.keys(files);
  await source.load(paths);
  const before = new Map(parsed);
  files['b/stories/two.md'] += '\nmore';
  source.drop(['b/stories/two.md']);
  await source.load(paths);
  assert.deepEqual(reads, [paths, ['b/stories/two.md']]);
  assert.deepEqual(paths.filter((path) => parsed.get(path) !== before.get(path)), ['b/stories/two.md']);

  // Reading everything again parses nothing when the text is the same, and a removed file is forgotten.
  const same = new Map(parsed);
  source.drop();
  await source.load(paths);
  assert.deepEqual(paths.filter((path) => parsed.get(path) !== same.get(path)), []);
  await source.load(['a/epics/one.md']);
  assert.deepEqual([...parsed.keys()], ['a/epics/one.md']);
});

test('picking other folders reads and detects nothing', async () => {
  const { files, reads, source } = sourceOf(epicAndStory());
  const paths = Object.keys(files);
  const all = await source.load(paths);
  const picked = await source.load(paths, { roots: ['b'] });
  assert.deepEqual(picked.map((item) => [item.key, item.parent]), [['b/stories/two.md', null]]);
  assert.equal(await source.load(paths, { roots: ['b'] }), picked);
  assert.equal(await source.load(paths), all);
  assert.equal(reads.length, 1);
});

test('the folder filter does not change the items it gets', () => {
  const items = detectSpecs(Object.entries(epicAndStory()).map(([path, text]) => ({ path, text })));
  const copy = structuredClone(items);
  assert.equal(underRoots(items, []), items);
  assert.equal(underRoots(items, ['b'])[0].parent, null);
  assert.deepEqual(underRoots(items, ['a']), items);
  assert.deepEqual(items, copy);
});

/** The cases that once grew with the square of the file count: shared IDs, equal titles, flat folders. */
function manyFiles(n: number): SpecFile[] {
  return Array.from({ length: n }, (_, i): SpecFile[] => [
    { path: `specs/epics/e${i}.md`, text: `---\nid: E${i}\ntitle: Same\n---\n` },
    { path: `specs/stories/s${i}.md`, text: `---\nid: "${i % 3}"\nepic: Same\ndepends-on: "${(i + 1) % 3}"\n---\n` },
    { path: `docs/features/f${i}/stories/s.md`, text: '---\ntype: story\nid: "1"\n---\n' },
  ]).flat();
}

test('detection can pause on the way, with the same result', () => {
  const files = manyFiles(200);
  const steps = detectSpecsInSteps(files);
  let pauses = 0;
  let step = steps.next();
  for (; !step.done; step = steps.next()) pauses++;
  assert.ok(pauses > 5, `${pauses} pauses`);
  assert.deepEqual(step.value, detectSpecs(files));
});

test('4 times the files take not much more than 4 times as long', () => {
  const best = (files: SpecFile[]): number =>
    Math.min(
      ...Array.from({ length: 5 }, () => {
        const start = performance.now();
        detectSpecs(files);
        return performance.now() - start;
      })
    );
  best(manyFiles(100)); // warm up
  const small = best(manyFiles(250));
  const large = best(manyFiles(1000));
  assert.ok(large < small * 8, `${small.toFixed(1)} ms grew to ${large.toFixed(1)} ms`);
});
