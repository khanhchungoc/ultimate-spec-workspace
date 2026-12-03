import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCodeBlockHtml, renderInlineMarkdown, renderMarkdownDocument } from '../src/markdown/renderer.ts';
import { splitCellLines } from '../src/markdown/tableCells.ts';
import { diagramCanvasStyle, injectDiagramHostScript } from '../src/diagrams/diagramInteraction.ts';

test('code blocks with a known language get syntax spans', () => {
  const html = renderCodeBlockHtml('{"a": 1}', 'json');
  assert.match(html, /<pre class="spec-code" data-lang="json"><code class="hljs">/);
  assert.match(html, /<span class="hljs-attr">&quot;a&quot;<\/span>/);
  assert.match(html, /<span class="hljs-number">1<\/span>/);
});

test('code blocks map file extensions and stay escaped plain text when unknown', () => {
  assert.match(renderCodeBlockHtml('a: 1', 'yml'), /hljs-attr/);
  assert.equal(
    renderCodeBlockHtml('<b>x</b>', 'nope'),
    '<pre class="spec-code" data-lang="nope"><code>&lt;b&gt;x&lt;/b&gt;</code></pre>'
  );
  assert.equal(renderCodeBlockHtml('x', ''), '<pre class="spec-code" data-lang=""><code>x</code></pre>');
});

test('fenced code in the document is highlighted', () => {
  const html = renderMarkdownDocument('```sql\nSELECT 1;\n```');
  assert.match(html, /<span class="hljs-keyword">SELECT<\/span>/);
});

test('double-backtick code spans keep inner backticks', () => {
  assert.equal(renderInlineMarkdown('a `` `x` `` b'), 'a <code>`x`</code> b');
  assert.equal(renderInlineMarkdown('`one` and `two`'), '<code>one</code> and <code>two</code>');
});

test('task list items do not repeat the [x] marker as text', () => {
  const html = renderMarkdownDocument('- [x] `listTree` ok\n- [ ] two');
  assert.doesNotMatch(html, /\[x\]|\[ \]/);
  assert.match(html, /<input type="checkbox" checked [^>]*data-task-line="1" \/> <span><code>listTree<\/code> ok<\/span>/);
  // Clickable (not disabled); line 2 is the second item.
  assert.doesNotMatch(html, /disabled/);
  assert.match(html, /data-task-line="2"/);
});

test('table cells only split on <br> outside code spans', () => {
  assert.deepEqual(splitCellLines('a<br>`<br>` b<br>c'), ['a', '`<br>` b', 'c']);
  assert.deepEqual(splitCellLines('`` a`<br>`b ``<br>z'), ['`` a`<br>`b ``', 'z']);
  assert.deepEqual(splitCellLines('unclosed ` tick<br>x'), ['unclosed ` tick', 'x']);
});

test('diagram canvas style only accepts plain colour values', () => {
  assert.match(diagramCanvasStyle('#1f1f1f'), /--bg-viewport:#1f1f1f!important/);
  assert.match(diagramCanvasStyle(' rgb(31, 31, 31) '), /--bg-page:rgb\(31, 31, 31\)!important/);
  assert.equal(diagramCanvasStyle('red}</style><script>alert(1)</script>'), '');
  assert.equal(diagramCanvasStyle(''), '');
  const out = injectDiagramHostScript('<body></body>', '#fff');
  assert.ok(out.indexOf('data-sb-host-style') < out.indexOf('</body>'));
});

test('gherkin blocks color keywords and hang wrapped lines after the keyword', () => {
  const html = renderCodeBlockHtml('Scenario: A\n  Then it works\n\n# note', 'gherkin');
  assert.match(html, /<span class="gh-kw">Scenario:<\/span> A/);
  assert.match(html, /--gh-indent:7ch">  <span class="gh-kw gh-then">Then<\/span> it works/);
  assert.match(html, /<div class="gh-line" style="--gh-indent:0ch"><br><\/div>/);
  assert.match(html, /<span class="gh-comment"># note<\/span>/);
});

test('gherkin steps take their phase colour; And / But follow the step above; tags get their own', () => {
  const html = renderCodeBlockHtml(
    '@FT @Car\nScenario: A\n  Given x\n  And y\n  When z\n  But w\n  Then ok\n  And done\nScenario: B\n  And loose',
    'gherkin'
  );
  assert.match(html, /<span class="gh-tag">@FT @Car<\/span>/);
  assert.match(html, /<span class="gh-kw gh-given">Given<\/span> x/);
  assert.match(html, /<span class="gh-kw gh-given">And<\/span> y/);
  assert.match(html, /<span class="gh-kw gh-when">But<\/span> w/);
  assert.match(html, /<span class="gh-kw gh-then">And<\/span> done/);
  assert.match(html, /<span class="gh-kw">And<\/span> loose/, 'a new scenario resets the phase');
});

test('gherkin rendering also matches bdd, cucumber, and unlabeled gherkin blocks', () => {
  assert.match(renderCodeBlockHtml('Scenario: A\n  Given x', 'bdd'), /spec-gherkin/);
  assert.match(renderCodeBlockHtml('Scenario: A\n  Given x', 'cucumber'), /spec-gherkin/);
  assert.match(renderCodeBlockHtml('Scenario: A\n  Given x', ''), /spec-gherkin/);
  assert.equal(renderCodeBlockHtml('const x = 1;', ''), '<pre class="spec-code" data-lang=""><code>const x = 1;</code></pre>');
});
