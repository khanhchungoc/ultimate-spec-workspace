import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMarkdownDocument } from '../src/markdown/renderer.ts';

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
