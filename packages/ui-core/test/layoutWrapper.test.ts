import assert from 'node:assert/strict';
import test from 'node:test';
import { isLayoutWrapperRaw } from '../src/markdown/parser.ts';
import { renderMarkdownDocument } from '../src/markdown/renderer.ts';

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
