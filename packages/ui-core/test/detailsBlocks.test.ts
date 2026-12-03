import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { renderBlockHtml, renderMarkdownDocument } from '../src/markdown/renderer.ts';

const md = [
  '### AC-02',
  '',
  '<details>',
  '<summary>Gherkin <b>Scenarios</b></summary>',
  '',
  '```gherkin',
  'Scenario: A',
  '  Given x',
  '```',
  '',
  '</details>',
  '',
  'After.',
].join('\n');

test('<details> becomes an accordion toggle; its summary and close lines render nothing', () => {
  const blocks = parseSpecBlocks(md);
  const open = blocks.find((b) => b.details === 'open')!;
  assert.equal(open.summary, 'Gherkin Scenarios');
  assert.equal(open.startsOpen, false);
  assert.equal(open.detailsEndLine, 11);
  assert.match(renderBlockHtml(open), /<button type="button" class="spec-details-toggle" aria-expanded="false" title="Double-click to rename">Gherkin Scenarios<\/button>/);
  const close = blocks.find((b) => b.details === 'close')!;
  assert.equal(renderBlockHtml(close), '');
  assert.doesNotMatch(blocks.map(renderBlockHtml).join(''), /spec-comment-pill/);
});

test('<summary> after a blank line, the open attribute, and missing </details>', () => {
  const blocks = parseSpecBlocks('<details open>\n\n<summary>Notes</summary>\n\nText');
  const open = blocks.find((b) => b.details === 'open')!;
  assert.equal(open.summary, 'Notes');
  assert.equal(open.startsOpen, true);
  assert.equal(open.detailsEndLine, Number.POSITIVE_INFINITY);
  assert.ok(blocks.some((b) => b.details === 'summary'));
});

test('other raw HTML stays a plain HTML block', () => {
  const blocks = parseSpecBlocks('<details><div>x</div>\n\n<div>y</div>');
  assert.ok(blocks.every((b) => !b.details));
});

test('the Accordion insert snippet parses as one accordion with editable content', async () => {
  const { buildSyntaxSnippet } = await import('../src/markdown/syntaxTransform.ts');
  const blocks = parseSpecBlocks(buildSyntaxSnippet('accordion'));
  assert.deepEqual(
    blocks.map((b) => b.details ?? b.type),
    ['open', 'paragraph', 'close']
  );
  assert.equal(blocks[0].summary, 'Details');
});

test('read-only previews render <details> as a native accordion around its blocks', () => {
  const html = renderMarkdownDocument(md);
  assert.match(html, /<details class="spec-details"><summary class="spec-details-toggle">Gherkin Scenarios<\/summary><div class="sb-block"><pre class="spec-code spec-gherkin"/);
  assert.match(html, /<\/details><div class="sb-block"><p>After\.<\/p>/);
});
