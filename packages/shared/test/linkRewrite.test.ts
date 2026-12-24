import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMover, rewriteLinks } from '../src/linkRewrite.ts';

const files = new Set([
  '/w/spec.md',
  '/w/docs/a.md',
  '/w/docs/b.md',
  '/w/diagrams/flow.mmd',
  '/w/my docs/c d.md',
]);
const opts = { root: '/w', exists: (p: string) => files.has(p) };

test('a moved target gets its new relative path', () => {
  const mover = makeMover([{ from: '/w/docs/a.md', to: '/w/archive/a.md' }]);
  const out = rewriteLinks('See [A](./docs/a.md#intro "Title").', '/w/spec.md', '/w/spec.md', mover, opts);
  assert.equal(out, 'See [A](./archive/a.md#intro "Title").');
});

test('a moved file fixes its own links to files that stayed', () => {
  const mover = makeMover([{ from: '/w/docs/b.md', to: '/w/deep/x/b.md' }]);
  const out = rewriteLinks('[s](../spec.md) ![f](../diagrams/flow.mmd)', '/w/docs/b.md', '/w/deep/x/b.md', mover, opts);
  assert.equal(out, '[s](../../spec.md) ![f](../../diagrams/flow.mmd)');
});

test('moving a folder updates links into it, sibling links stay valid', () => {
  const mover = makeMover([{ from: '/w/docs', to: '/w/old/docs' }]);
  assert.equal(rewriteLinks('[a](docs/a.md)', '/w/spec.md', '/w/spec.md', mover, opts), '[a](old/docs/a.md)');
  assert.equal(rewriteLinks('[b](./b.md)', '/w/docs/a.md', '/w/old/docs/a.md', mover, opts), null);
});

test('leaves web links, anchors and missing files alone', () => {
  const mover = makeMover([{ from: '/w/docs/a.md', to: '/w/z/a.md' }]);
  const text = '[x](https://e.com/docs/a.md) [y](#docs) [z](nope.md) <a href="mailto:a@b.c">m</a>';
  assert.equal(rewriteLinks(text, '/w/spec.md', '/w/spec.md', mover, opts), null);
});

test('reference links, HTML attributes and spaces', () => {
  const mover = makeMover([
    { from: '/w/my docs/c d.md', to: '/w/new place/c d.md' },
    { from: '/w/diagrams/flow.mmd', to: '/w/flow.mmd' },
  ]);
  const text = '[c]: my%20docs/c%20d.md\n<img src="diagrams/flow.mmd"> [k](<my docs/c d.md>)';
  assert.equal(
    rewriteLinks(text, '/w/spec.md', '/w/spec.md', mover, opts),
    '[c]: new%20place/c%20d.md\n<img src="flow.mmd"> [k](<new place/c d.md>)'
  );
});

test('root-relative links stay root-relative', () => {
  const mover = makeMover([{ from: '/w/diagrams/flow.mmd', to: '/w/d2/flow.mmd' }]);
  assert.equal(rewriteLinks('[f](diagrams/flow.mmd)', '/w/docs/a.md', '/w/docs/a.md', mover, opts), '[f](d2/flow.mmd)');
});

test('case-insensitive matching for Windows paths', () => {
  const mover = makeMover([{ from: 'C:/W/Docs', to: 'C:/W/Old' }], true);
  assert.equal(mover('c:/w/docs/a.md'), 'C:/W/Old/a.md');
});

test('front matter paths follow a moved file, names and IDs stay', () => {
  const mover = makeMover([{ from: '/w/docs/a.md', to: '/w/archive/a.md' }]);
  const text = [
    '---',
    'title: Docs / notes',
    'epic: docs/a.md#goals',
    'see: "./docs/a.md" # the epic',
    'ref: EP-12',
    'web: https://e.com/docs/a.md',
    '---',
    'docs/a.md in the body is plain text',
  ].join('\n');
  const out = rewriteLinks(text, '/w/spec.md', '/w/spec.md', mover, opts);
  assert.equal(
    out,
    [
      '---',
      'title: Docs / notes',
      'epic: archive/a.md#goals',
      'see: "./archive/a.md" # the epic',
      'ref: EP-12',
      'web: https://e.com/docs/a.md',
      '---',
      'docs/a.md in the body is plain text',
    ].join('\n')
  );
});

test('front matter paths of a moved file are re-based, CRLF kept; no block means no change', () => {
  const mover = makeMover([{ from: '/w/docs/b.md', to: '/w/deep/x/b.md' }]);
  const out = rewriteLinks('---\r\nup: ../spec.md\r\n---\r\n', '/w/docs/b.md', '/w/deep/x/b.md', mover, opts);
  assert.equal(out, '---\r\nup: ../../spec.md\r\n---\r\n');
  assert.equal(rewriteLinks('up: ../spec.md\n', '/w/docs/b.md', '/w/deep/x/b.md', mover, opts), null);
});

test('a link that climbs above the drive stays as it is', () => {
  const mover = makeMover([{ from: 'C:/w/docs/b.md', to: 'C:/w/docs/x.md' }], true);
  const all = { root: 'C:/w', exists: () => true };
  assert.equal(rewriteLinks('[up](../../..)', 'C:/w/docs/a.md', 'C:/w/docs/a.md', mover, all), null);
});

test('a folder link keeps its slash at the end', () => {
  const folders = { root: '/w', exists: (p: string) => p === '/w/docs' };
  const mover = makeMover([{ from: '/w/docs', to: '/w/old/docs' }]);
  assert.equal(rewriteLinks('[d](./docs/)', '/w/spec.md', '/w/spec.md', mover, folders), '[d](./old/docs/)');
  assert.equal(rewriteLinks('[d](docs/)', '/w/a.md', '/w/x/a.md', makeMover([{ from: '/w/a.md', to: '/w/x/a.md' }]), folders), '[d](../docs/)');
});
