import assert from 'node:assert/strict';
import test from 'node:test';
import { isLayoutWrapperRaw } from '../src/markdown/parser.ts';
import { renderMarkdownDocument, sanitizeRenderableHtml } from '../src/markdown/renderer.ts';

test('lone layout tags are wrappers; comments and content HTML are not', () => {
  assert.equal(isLayoutWrapperRaw('<div align="center">'), true);
  assert.equal(isLayoutWrapperRaw('</div>'), true);
  assert.equal(isLayoutWrapperRaw('<!-- note -->'), false);
  assert.equal(isLayoutWrapperRaw('<div>text</div>'), false);
  assert.equal(isLayoutWrapperRaw('<img src="a.png">'), false);
});

test('README-style div wrapper renders no comment pills', () => {
  const html = renderMarkdownDocument('<div align="center">\n\n# Title\n\n</div>\n');
  assert.ok(html.includes('Title'));
  assert.ok(!html.includes('spec-comment-pill'));
});

test('plain HTML comments, directive markers, and unknown tags render no comment pills', () => {
  const html = renderMarkdownDocument(
    '<!-- CODEGRAPH_START -->\n## CodeGraph\n\nUse CodeGraph.\n<!-- arbitrary note -->\n<custom-tag>\n<!-- CODEGRAPH_END -->\n'
  );
  assert.ok(html.includes('CodeGraph'));
  assert.ok(!html.includes('spec-comment-pill'));
});

test('list items sanitize stored XSS payloads while keeping safe feature tags and hidden unknown tags intact', () => {
  const md = [
    '- Item 1\n\n  <img src="https://example.com/ok.png" onerror="alert(1)" alt="ok">',
    '- Item 2\n\n  <table><tr><td onclick="steal()">Cell</td></tr></table>',
    '- <u>underlined</u>',
    '',
    '<custom-tag>',
    '<!-- plain note -->',
    '',
    '<details><summary>Toggle</summary>',
    '',
    'Inside details.',
    '',
    '</details>',
  ].join('\n');

  const html = renderMarkdownDocument(md);
  assert.equal(/<[^>]*\bonerror\s*=/i.test(html), false);
  assert.equal(/<[^>]*\bonclick\s*=/i.test(html), false);
  assert.equal(/<script\b/i.test(html), false);
  assert.ok(html.includes('<img src="https://example.com/ok.png" alt="ok">'));
  assert.ok(html.includes('<table>'));
  assert.ok(html.includes('<td>Cell</td>'));
  assert.ok(html.includes('<u>underlined</u>'));
  assert.ok(!html.includes('spec-comment-pill'));
  assert.ok(html.includes('<details'));

  const direct = sanitizeRenderableHtml(
    '<a href="javascript:alert(2)" onclick="steal()">bad</a><a href="//evil.com/p">proto</a><u onclick="bad()">underlined</u><br><kbd>Ctrl</kbd><mark>note</mark><script>alert(1)</script>'
  );
  assert.equal(/<[^>]*\bonclick\s*=/i.test(direct), false);
  assert.equal(/<script\b/i.test(direct), false);
  assert.equal(/javascript:/i.test(direct), false);
  assert.equal(/\/\/evil\.com/i.test(direct), false);
  assert.ok(direct.includes('<u>underlined</u><br><kbd>Ctrl</kbd><mark>note</mark>'));

  const slashAttr = sanitizeRenderableHtml('<img/onerror=alert(1) src="https://example.com/ok.png">');
  assert.equal(/onerror\s*=/i.test(slashAttr), false);
  assert.ok(slashAttr.includes('<img src="https://example.com/ok.png">'));
});
