import test from 'node:test';
import assert from 'node:assert/strict';
import { highlightMarkdownSource } from '../src/markdown/codeHighlight.ts';

const strip = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

test('markdown source keeps every character and colours fenced blocks by their language', () => {
  const src = '# Title\n\ntext **b**\n\n```json\n{"a": 1}\n```\n\n~~~ts\nconst x = 1;\n~~~\nend\n';
  const html = highlightMarkdownSource(src);
  assert.equal(strip(html), src);
  assert.match(html, /hljs-section/);
  assert.match(html, /hljs-attr/);
  assert.match(html, /hljs-keyword/);
});

test('an unclosed fence runs to the end and stays lossless', () => {
  const src = 'a\n```go\nfunc f() {}\n';
  assert.equal(strip(highlightMarkdownSource(src)), src);
  assert.equal(highlightMarkdownSource(''), '');
});

test('html in prose and code is escaped', () => {
  const html = highlightMarkdownSource('<script>x</script>\n```\n<b>&\n```');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<b>&'));
});
