import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSpecBlocks, spliceBlockLines, extractMarkdownHeadings } from '../src/markdown/parser.ts';
import { renderBlockHtml, renderMarkdownDocument } from '../src/markdown/renderer.ts';
import { extractDocumentComments } from '../src/markdown/comments.ts';
import { exportMarkdownToHtml } from '../src/export/htmlExporter.ts';

const GSD_PLAN = `---
phase: 03-check-in
---

<objective>
Release rooms without a check-in
</objective>

<tasks>

<task type="auto">
  <name>Task 1: Add the scheduled release job</name>
  <verify>npm test</verify>
  <done>The behavior is covered by a test</done>
</task>

</tasks>
`;

const label = (name: string) => `data-tag="${name}"`;

/** Text a reader sees: no tags and no attributes. */
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('GSD plan: the text of every tag is readable, with the tag name as a label', () => {
  const html = renderMarkdownDocument(GSD_PLAN);
  const text = visible(html);
  for (const part of [
    'Release rooms without a check-in',
    'Task 1: Add the scheduled release job',
    'npm test',
    'The behavior is covered by a test',
  ]) {
    assert.ok(text.includes(part), part);
  }
  for (const name of ['objective', 'tasks', 'task type=&quot;auto&quot;', 'name', 'verify', 'done']) {
    assert.ok(html.includes(label(name)), name);
  }
  assert.ok(!text.includes('&lt;'), 'no raw tags in the text');
});

test('GSD plan: blocks keep their exact lines, and writing a block back does not change the file', () => {
  for (const source of [GSD_PLAN, GSD_PLAN.replace(/\n/g, '\r\n')]) {
    const blocks = parseSpecBlocks(source);
    assert.deepEqual(
      blocks.map((b) => [b.type, b.startLine, b.endLine]),
      [
        ['frontmatter', 1, 3],
        ['tagged', 5, 7],
        ['tagged', 9, 9],
        ['tagged', 11, 15],
        ['htmlComment', 17, 17],
      ]
    );
    for (const b of blocks) assert.equal(spliceBlockLines(source, b.startLine, b.endLine, b.raw), source);
  }
});

test('nested tags keep their nesting, and indented Markdown inside is not read as code', () => {
  const html = renderMarkdownDocument(
    '<task>\n  <action>\n    Use `cron` for **this**:\n    - first\n    - second\n  </action>\n  <verify>\n    <automated>npm test</automated>\n  </verify>\n</task>'
  );
  assert.match(html, /data-tag="verify"><\/span><div class="spec-tag-body"><div class="spec-tag spec-tag-short"><span class="spec-tag-label" data-tag="automated">/);
  assert.ok(html.includes('<code>cron</code>'));
  assert.ok(html.includes('<strong>this</strong>'));
  assert.match(html, /<li>first<\/li><li>second<\/li>/);
  assert.ok(!html.includes('<pre'));
});

test('tags with blank lines inside: every part stays readable', () => {
  const text = visible(renderMarkdownDocument('<context>\nFirst part\n\nSecond part\n\n- item\n\n</context>\n\nAfter'));
  assert.equal(text, 'First part Second part item After');
});

test('a code fence with blank lines inside a tag stays one code block and does not swallow the rest', () => {
  const source =
    '<interfaces>\nFrom src/a.ts:\n```ts\nconst a: Promise<string> = b;\n\n# not a heading\n```\n</interfaces>\n\n## Next\n\nEnd\n';
  const blocks = parseSpecBlocks(source);
  assert.deepEqual(
    blocks.map((b) => [b.type, b.startLine, b.endLine]),
    [
      ['tagged', 1, 1],
      ['paragraph', 2, 2],
      ['code', 3, 7],
      ['htmlComment', 8, 8],
      ['heading', 10, 10],
      ['paragraph', 12, 12],
    ]
  );
  assert.equal(blocks[0].raw, '<interfaces>');
  assert.deepEqual(extractMarkdownHeadings(source).map((h) => h.text), ['Next']);
  for (const b of blocks) assert.equal(spliceBlockLines(source, b.startLine, b.endLine, b.raw), source);
});

test('tag-like text in a sentence, in code or in a fence stays text', () => {
  const html = renderMarkdownDocument(
    '<action>\nRead <file> and return Promise<string>.\n`<name>` is code.\n```html\n<verify>x</verify>\n```\n</action>'
  );
  const text = visible(html);
  assert.ok(text.includes('Read &lt;file&gt; and return Promise&lt;string&gt;.'));
  assert.ok(html.includes('<code>&lt;name&gt;</code>'));
  assert.ok(!html.includes(label('verify')));
  assert.ok(!html.includes(label('file')));
});

test('comments stay hidden, inside and outside custom tags', () => {
  const html = renderMarkdownDocument('<!-- top secret -->\n\n<done>\n<!-- inner\nsecret -->\nShown\n</done>');
  assert.ok(html.includes('Shown'));
  assert.ok(!html.includes('secret'));
  assert.equal(parseSpecBlocks('<!-- top secret -->')[0].type, 'htmlComment');
});

test('forbidden tags stay hidden with their content', () => {
  for (const tag of ['script', 'style', 'iframe', 'object', 'svg', 'template']) {
    assert.equal(renderMarkdownDocument(`<${tag}>\nalert(1)\n</${tag}>`), '', tag);
    for (const inner of [`<${tag} a="b">alert(1)</${tag}>`, `<${tag.toUpperCase()}>\nalert(1)\n</${tag.toUpperCase()}>`, `<${tag}>alert(1)`]) {
      const html = renderMarkdownDocument(`<verify>\nBefore\n${inner}\n</verify>`);
      assert.ok(html.includes('Before'), inner);
      assert.ok(!html.includes('alert(1)'), inner);
      assert.ok(!new RegExp(`<${tag}`, 'i').test(html), inner);
    }
  }
});

test('custom tags cannot carry live HTML into the page', () => {
  for (const source of [
    '<verify onclick="alert(1)" x=\'"><img src=x onerror=alert(1)>\'>\nHi\n</verify>',
    '<done>\n<img src=x onerror=alert(1)>\n</done>',
    '<done>\n<a href="javascript:alert(1)">x</a>\n</done>',
    '<done>\nHi <scr<!-- -->ipt>alert(1)</scr<!-- -->ipt>\n</done>',
    '<done>\n<scr<!-- -->ipt>alert(1)</scr<!-- -->ipt>\n</done>',
    '<done>\n[x](javascript:alert(1)) <b onclick=alert(1)>b</b>\n</done>',
  ]) {
    // Attribute values are dropped first: an escaped `onclick` inside a quoted label is harmless.
    const tags = (renderMarkdownDocument(source).match(/<[^>]*>/g) ?? []).join('');
    assert.ok(!/<script|javascript:/i.test(tags), source);
    assert.ok(!/\son\w+\s*=/i.test(tags.replace(/"[^"]*"/g, '""')), source);
  }
});

test('page-layout HTML and lone closing tags still render nothing', () => {
  assert.equal(renderMarkdownDocument('<div align="center">\ntext\n</div>'), '');
  assert.equal(renderMarkdownDocument('</tasks>'), '');
});

test('a task checkbox inside a tag points at its own line', () => {
  const withTasks = renderBlockHtml(parseSpecBlocks('<done>\n  <name>N</name>\n  <!-- a\n  b -->\n  - [ ] one\n  - [x] two\n</done>')[0]);
  assert.deepEqual([...withTasks.matchAll(/data-task-line="(\d+)"/g)].map((m) => m[1]), ['5', '6']);
});

test('a comment above a tagged block belongs to that block', () => {
  const blocks = parseSpecBlocks('<!-- @comment[open]: Which job? -->\n<objective>\nRelease rooms\n</objective>\n\nOther text\n');
  const [comment] = extractDocumentComments(blocks);
  assert.equal(comment.targetBlockType, 'tagged');
  assert.equal(comment.targetPreview, 'Release rooms');
  assert.equal(comment.orphaned, false);
});

test('HTML export includes the text inside tags', async () => {
  const { html } = await exportMarkdownToHtml({ markdown: GSD_PLAN, sourcePath: 'PLAN.md' } as Parameters<typeof exportMarkdownToHtml>[0]);
  assert.ok(html.includes('Task 1: Add the scheduled release job'));
});

test('thousands of unclosed tags do not break the page', () => {
  assert.ok(visible(renderMarkdownDocument(`<x>${'\n<y>'.repeat(3000)}\nEnd`)).endsWith('End'));
});

test('tag names with an underscore, as GSD uses them, work like other tags', () => {
  const source =
    '<execution_context>\n@templates/summary.md\n</execution_context>\n\n<success_criteria>\n- one\n\n- two\n</success_criteria>\n\nEnd';
  const html = renderMarkdownDocument(source);
  assert.ok(html.includes(label('execution_context')));
  assert.ok(html.includes(label('success_criteria')));
  assert.equal(visible(html), '@templates/summary.md one two End');
  assert.equal(parseSpecBlocks(source)[0].raw, '<execution_context>\n@templates/summary.md\n</execution_context>');
});

test('one-line tags and closing tags after a blank line do not show as raw tags', () => {
  const source = '<task>\n\n<name>Task 1</name>\n\nText\n</task>\n\nUse a List<string> here';
  const html = renderMarkdownDocument(source);
  assert.ok(html.includes(label('name')));
  assert.equal(visible(html), 'Task 1 Text Use a List&lt;string&gt; here');
  for (const b of parseSpecBlocks(source)) {
    assert.equal(spliceBlockLines(source, b.startLine, b.endLine, b.raw), source);
  }
});

test('tags inside a normal code fence are not touched', () => {
  const [block] = parseSpecBlocks('```xml\n<my_tag>\ntext\n</my_tag>\n```');
  assert.equal(block.value, '<my_tag>\ntext\n</my_tag>');
});
