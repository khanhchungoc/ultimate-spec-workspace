import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectSpecs } from '../../ui-core/src/specBoard.ts';
import { buildSpecModel, columnCounts } from '../../ui-core/src/specView.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../demo/workspace');
const paths = fs
  .readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replace(/\\/g, '/'));
const docs = paths.filter((p) => p.endsWith('.md')).map((p) => ({ path: p, text: fs.readFileSync(path.join(root, p), 'utf8') }));

test('the demo board shows every epic with its stories, in every column', () => {
  const model = buildSpecModel(detectSpecs(docs));
  assert.deepEqual(model.all.children.map((n) => [n.title, n.stories.length]), [
    ['Room Booking', 6],
    ['Visitor Check-in', 5],
    ['Approvals and Room Administration', 5],
  ]);
  assert.ok(Object.values(columnCounts(model, model.all.stories)).every((n) => n > 0));
  assert.deepEqual([...model.items.values()].filter((i) => i.conflict).map((i) => i.key), []);
});

test('the demo uses the .agent-artifacts layout, and only epics and stories give cards', () => {
  const out = '.agent-artifacts/requirements/output';
  assert.ok(paths.every((p) => p === 'README.md' || p.startsWith('.agent-artifacts/requirements/')));
  for (const file of [
    '.agent-artifacts/requirements/index.md',
    '.agent-artifacts/requirements/input/index.md',
    `${out}/index.md`,
    `${out}/functional-decomposition.md`,
    `${out}/elicitation/room-booking-discovery.elicitation.md`,
  ]) {
    assert.ok(paths.includes(file), file);
  }
  const cards = detectSpecs(docs).map((item) => item.path ?? item.key);
  assert.deepEqual(cards.filter((p) => !/\.(epic|us)\.md$/.test(p)), []);
  // The page must bundle dot folders, or the web demo is empty.
  const page = fs.readFileSync(path.resolve(root, '../../src/demo.ts'), 'utf8');
  assert.match(page, /exhaustive: true/);
});

test('the demo has Mermaid, text wireframes, HTML wireframes and HTML diagrams', () => {
  assert.ok(docs.filter((d) => d.text.includes('```mermaid')).length >= 6);
  for (const ending of ['.wireframe.md', '.wireframe.html']) assert.ok(paths.some((p) => p.endsWith(ending)), ending);
  assert.ok(paths.filter((p) => /\/diagrams\/[^/]+\.html$/.test(p)).length >= 4);
});

test('links in the demo files lead to demo files', () => {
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
