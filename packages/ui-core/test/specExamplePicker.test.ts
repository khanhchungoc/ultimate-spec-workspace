import test from 'node:test';
import assert from 'node:assert/strict';
import { firstOpenFolders, searchRows, treeRows, type ExampleOption } from '../src/ui/specExamplePicker.ts';
import { findDroppedOption } from '../src/ui/specTemplateSlots.ts';

const folder = (path: string): ExampleOption => ({ path, kind: 'folder' });
const file = (path: string): ExampleOption => ({ path, kind: 'file' });
const OPTIONS = [
  folder('Service'),
  folder('Service/specs'),
  folder('Service/specs/v1'),
  folder('Service/specs/v2'),
  file('Service/specs/v1/policy.md'),
  file('Service/specs/v2/policy-list.md'),
  file('Service/specs/index.md'),
];

test('the tree opens a chain of single folders and the folders above the pick', () => {
  const open = firstOpenFolders(OPTIONS);
  assert.deepEqual([...open], ['Service', 'Service/specs']);
  assert.deepEqual(
    treeRows(OPTIONS, open).map((r) => [r.path, r.depth, r.expanded]),
    [
      ['Service', 0, true],
      ['Service/specs', 1, true],
      ['Service/specs/v1', 2, false],
      ['Service/specs/v2', 2, false],
      ['Service/specs/index.md', 2, null],
    ]
  );
  assert.ok(firstOpenFolders([...OPTIONS, file('a.md')], 'Service/specs/v2/policy-list.md').has('Service/specs/v2'));
});

test('a search needs every word, in any order, and puts names first', () => {
  assert.deepEqual(searchRows(OPTIONS, 'policy v2').map((r) => r.path), ['Service/specs/v2/policy-list.md']);
  assert.deepEqual(searchRows(OPTIONS, 'V1').map((r) => r.path), ['Service/specs/v1', 'Service/specs/v1/policy.md']);
  assert.deepEqual(searchRows(OPTIONS, 'specs\\v2').map((r) => r.path), ['Service/specs/v2', 'Service/specs/v2/policy-list.md']);
  assert.deepEqual(searchRows(OPTIONS, 'Service/specs/v2/policy-list.md').map((r) => r.path), ['Service/specs/v2/policy-list.md']);
  assert.deepEqual(searchRows(OPTIONS, 'nothing'), []);
});

test('only a known file or folder can be dropped, also with an absolute path', () => {
  assert.equal(findDroppedOption('Service/specs/v1/', OPTIONS)?.path, 'Service/specs/v1');
  assert.equal(findDroppedOption('C:\\work\\Service\\specs\\v1\\policy.md', OPTIONS)?.kind, 'file');
  assert.equal(findDroppedOption('file:///c%3A/work/Service/specs/v2', OPTIONS)?.path, 'Service/specs/v2');
  assert.equal(findDroppedOption('specs/v1', OPTIONS), null);
  assert.equal(findDroppedOption('some text', OPTIONS), null);
});

test('a search finds titles, and shows files before folders', () => {
  const options = [folder('api'), folder('api/login'), { ...file('api/login/index.md'), title: 'Renewal Sequence Diagram' }, file('login-page.md')];
  assert.deepEqual(searchRows(options, 'sequence renewal').map((r) => r.path), ['api/login/index.md']);
  assert.deepEqual(searchRows(options, 'login').map((r) => r.path), ['login-page.md', 'api/login', 'api/login/index.md']);
});

test('10,000 files in one folder open fast', () => {
  const many = Array.from({ length: 10_000 }, (_, i) => file(`docs/file-${(i * 7919) % 10_000}.md`));
  const from = performance.now();
  assert.equal(treeRows([folder('docs'), ...many], new Set(['docs'])).length, 10_001);
  assert.ok(performance.now() - from < 600);
});
