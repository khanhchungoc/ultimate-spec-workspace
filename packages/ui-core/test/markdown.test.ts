import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deleteBlockLines,
  detectMergeConflict,
  formatQuoteForChat,
  getSectionLineRange,
  getSectionMoveTargets,
  moveBlockLines,
  moveTableRowLines,
  extractMarkdownHeadings,
  parseSpecBlocks,
  replaceFencedBlockContent,
  serializeTableMarkdown,
  spliceBlockLines,
} from '../src/markdown/parser.ts';
import {
  renderBlockHtml,
  renderInlineMarkdown,
  renderMarkdownDocument,
  sanitizeImageSrc,
  sanitizeLinkHref,
} from '../src/markdown/renderer.ts';

test('extractMarkdownHeadings reuses Markdown parsing and skips frontmatter and deep headings', () => {
  const headings = extractMarkdownHeadings('---\ntitle: Hidden\n---\n\n# One *title*\n\n## Two\n\n#### Four', 3);
  assert.deepEqual(headings, [
    { depth: 1, text: 'One *title*' },
    { depth: 2, text: 'Two' },
  ]);
});

test('spliceBlockLines keeps untouched lines byte-for-byte identical (LF & CRLF)', () => {
  const lf = '# Title\n\nLine A MUST work.\n\nLine B stays.\n';
  const nextLf = spliceBlockLines(lf, 3, 3, 'Line A SHOULD work.');
  assert.equal(nextLf, '# Title\n\nLine A SHOULD work.\n\nLine B stays.\n');

  const crlf = '# Title\r\n\r\nLine A MUST work.\r\n\r\nLine B stays.\r\n';
  const nextCrlf = spliceBlockLines(crlf, 3, 3, 'Line A SHOULD work.');
  assert.equal(nextCrlf, '# Title\r\n\r\nLine A SHOULD work.\r\n\r\nLine B stays.\r\n');
});

test('parseSpecBlocks parses table-config freeze=2, comments, alerts, and html diagrams', () => {
  const md = [
    '# Spec',
    '',
    '<!-- @comment[open]: id=c1 Check -->',
    '<!-- table-config: freeze=2 -->',
    '| ID | Name | Rule |',
    '| :--- | :--- | :--- |',
    '| A1 | Foo | MUST |',
    '',
    '![Seq](./diagrams/seq.html)',
    '',
    '> [!IMPORTANT]',
    '> Keep this.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const table = blocks.find((b) => b.type === 'table');
  assert.ok(table?.table);
  assert.equal(table.table.freezeCols, 2);
  assert.deepEqual(table.table.headers, ['ID', 'Name', 'Rule']);

  const diagram = blocks.find((b) => b.type === 'htmlDiagram');
  assert.equal(diagram?.diagramPath, './diagrams/seq.html');

  const comment = blocks.find((b) => b.type === 'htmlComment');
  assert.ok(comment);
});

test('detectMergeConflict detects standard git conflict markers', () => {
  assert.equal(detectMergeConflict('# Normal\nNo conflicts here.'), false);
  assert.equal(
    detectMergeConflict('<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> main'),
    true
  );
});

test('formatQuoteForChat formats prose and table quotes', () => {
  const prose = formatQuoteForChat('docs\\spec.md', 12, 13, 'Line 1\nLine 2');
  assert.equal(prose, '@docs/spec.md:L12-L13\n> Line 1\n> Line 2');

  const table = formatQuoteForChat(
    'docs/spec.md',
    20,
    20,
    '| A1 | Foo |',
    '| ID | Name |\n| :--- | :--- |'
  );
  assert.equal(table, '@docs/spec.md:L20-L20\n| A1 | Foo |');
});

test('serializeTableMarkdown escapes pipes and formats GFM table', () => {
  const md = serializeTableMarkdown(['Col1', 'Col2'], ['left', 'right'], [['a|b', '100']]);
  assert.equal(md, '| Col1 | Col2 |\n| :--- | ---: |\n| a\\|b | 100 |');
});

test('deleteBlockLines removes block cleanly and collapses duplicate blank line', () => {
  const md = '# Title\n\n| A | B |\n| :--- | :--- |\n| 1 | 2 |\n\nAfter.';
  const next = deleteBlockLines(md, 3, 5);
  assert.equal(next, '# Title\n\nAfter.');
});

test('moveBlockLines moves a table upward and downward cleanly', () => {
  const md = '# Title\n\nPara 1\n\n| A | B |\n| :--- | :--- |\n| 1 | 2 |\n\nPara 2';
  const movedUp = moveBlockLines(md, 5, 7, 1);
  assert.ok(movedUp.indexOf('| A | B |') < movedUp.indexOf('Para 1'));

  const movedDown = moveBlockLines(md, 5, 7, 9);
  assert.ok(movedDown.indexOf('Para 2') < movedDown.indexOf('| A | B |'));
});

test('parseSpecBlocks preserves inline markdown, escaped pipes, links, and <br> inside table cells', () => {
  const md = [
    '| **Priority** | Feature | Notes |',
    '| :--- | :--- | :--- |',
    '| **Must** | `Ctrl+S` Save | See [Guide](./guide.md) & `a \\| b` \\| literal<br>- item 1<br>- item 2 |',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const table = blocks.find((b) => b.type === 'table');
  assert.ok(table?.table);
  assert.deepEqual(table.table.headers, ['**Priority**', 'Feature', 'Notes']);
  assert.deepEqual(table.table.rows[0], [
    '**Must**',
    '`Ctrl+S` Save',
    'See [Guide](./guide.md) & `a | b` | literal<br>- item 1<br>- item 2',
  ]);
  const roundTrip = serializeTableMarkdown(
    table.table.headers,
    table.table.alignments,
    table.table.rows
  );
  assert.equal(roundTrip, md);
});

test('moveTableRowLines reorders body rows byte-for-byte in LF and CRLF tables', () => {
  const md = [
    '# Spec',
    '',
    '| ID | Rule |',
    '| :--- | :--- |',
    '| R1 | Keep **bold** |',
    '| R2 | Keep `a \\| b` |',
    '| R3 | Last row |',
  ].join('\n');

  const movedDown = moveTableRowLines(md, 3, 7, 0, 2);
  assert.equal(
    movedDown,
    [
      '# Spec',
      '',
      '| ID | Rule |',
      '| :--- | :--- |',
      '| R2 | Keep `a \\| b` |',
      '| R3 | Last row |',
      '| R1 | Keep **bold** |',
    ].join('\n')
  );

  const crlf = md.replace(/\n/g, '\r\n');
  const movedUpCrlf = moveTableRowLines(crlf, 3, 7, 2, 0);
  assert.equal(
    movedUpCrlf,
    [
      '# Spec',
      '',
      '| ID | Rule |',
      '| :--- | :--- |',
      '| R3 | Last row |',
      '| R1 | Keep **bold** |',
      '| R2 | Keep `a \\| b` |',
    ].join('\r\n')
  );

  assert.equal(moveTableRowLines(md, 3, 7, 1, 1), md);
  assert.equal(moveTableRowLines(md, 3, 7, 0, 9), md);
});

test('getSectionLineRange and getSectionMoveTargets group heading sections and table-config comments', () => {
  const md = [
    '# Title',
    '',
    '## Section 1',
    '',
    'Para 1',
    '',
    '### Sub 1.1',
    '',
    'Sub para',
    '',
    '## Section 2',
    '',
    '<!-- table-config: freeze=2 -->',
    '| A | B |',
    '| :--- | :--- |',
    '| 1 | 2 |',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const sec1Idx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '## Section 1');
  const sec2Idx = blocks.findIndex((b) => b.type === 'heading' && b.raw === '## Section 2');
  const tableIdx = blocks.findIndex((b) => b.type === 'table');

  const sec1Range = getSectionLineRange(blocks, sec1Idx);
  assert.equal(sec1Range.startLine, 3);
  assert.equal(sec1Range.endLine, 9);

  const tableRange = getSectionLineRange(blocks, tableIdx);
  assert.equal(tableRange.startLine, 13);
  assert.equal(tableRange.endLine, 16);

  const sec1Targets = getSectionMoveTargets(blocks, sec1Idx);
  assert.equal(sec1Targets.upAfterLine, 0);
  assert.equal(sec1Targets.downAfterLine, 16);

  const sec2Targets = getSectionMoveTargets(blocks, sec2Idx);
  assert.equal(sec2Targets.upAfterLine, 2);
  assert.equal(sec2Targets.downAfterLine, null);

  const swapped = moveBlockLines(md, 11, 16, sec2Targets.upAfterLine!);
  assert.equal(
    swapped,
    [
      '# Title',
      '',
      '## Section 2',
      '',
      '<!-- table-config: freeze=2 -->',
      '| A | B |',
      '| :--- | :--- |',
      '| 1 | 2 |',
      '',
      '## Section 1',
      '',
      'Para 1',
      '',
      '### Sub 1.1',
      '',
      'Sub para',
    ].join('\n')
  );
});

test('parseSpecBlocks extracts YAML frontmatter and preserves subsequent line numbers', () => {
  const md = [
    '---',
    'title: Payment Gateway Spec',
    'status: Draft',
    'tags: [payments, api]',
    '---',
    '',
    '# Overview',
    '',
    'Body paragraph.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  assert.equal(blocks[0]?.type, 'frontmatter');
  assert.equal(blocks[0]?.startLine, 1);
  assert.equal(blocks[0]?.endLine, 5);
  assert.equal(blocks[0]?.value, 'title: Payment Gateway Spec\nstatus: Draft\ntags: [payments, api]');

  const heading = blocks.find((b) => b.type === 'heading');
  assert.equal(heading?.startLine, 7);
  assert.equal(heading?.endLine, 7);

  const para = blocks.find((b) => b.type === 'paragraph');
  assert.equal(para?.startLine, 9);
});

test('parseSpecBlocks does not misclassify a leading thematicBreak as frontmatter', () => {
  const md = [
    '---',
    '',
    '# Title',
    '',
    '---',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  assert.equal(blocks[0]?.type, 'thematicBreak');
  assert.equal(blocks.some((b) => b.type === 'frontmatter'), false);
});

test('parseSpecBlocks keeps numbered list with 2-space and 3-space bullet children as one list block and preserves line numbers', () => {
  const md = [
    '# Steps',
    '',
    '1. Step one',
    '  - Child bullet A',
    '    - Grandchild bullet',
    '  - Child bullet B',
    '2. Step two',
    '   * Three-space child',
    '',
    'After list.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const lists = blocks.filter((b) => b.type === 'list');
  assert.equal(lists.length, 1);
  assert.equal(lists[0].startLine, 3);
  assert.equal(lists[0].endLine, 8);
  assert.ok(lists[0].raw.includes('  - Child bullet A'));

  const para = blocks.find((b) => b.type === 'paragraph');
  assert.equal(para?.startLine, 10);
});

test('sanitizeLinkHref allows safe schemes and relative paths and blocks dangerous schemes', () => {
  assert.equal(sanitizeLinkHref('https://example.com/path?a=1#top'), 'https://example.com/path?a=1#top');
  assert.equal(sanitizeLinkHref('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(sanitizeLinkHref('mailto:user@example.com'), 'mailto:user@example.com');
  assert.equal(sanitizeLinkHref('tel:+15551234567'), 'tel:+15551234567');
  assert.equal(sanitizeLinkHref('./docs/spec.md#sec-1'), './docs/spec.md#sec-1');
  assert.equal(sanitizeLinkHref('../parent/file:v2.md'), '../parent/file:v2.md');
  assert.equal(sanitizeLinkHref('#heading-anchor'), '#heading-anchor');

  assert.equal(
    sanitizeLinkHref('file:///C:/Users/demo/Spec%20Doc.docx'),
    'file:///C:/Users/demo/Spec%20Doc.docx'
  );
  assert.equal(sanitizeLinkHref('file://localhost/Users/demo/spec.md'), 'file://localhost/Users/demo/spec.md');

  assert.equal(sanitizeLinkHref('javascript:alert(1)'), '#');
  assert.equal(sanitizeLinkHref('  JaVaScRiPt:alert(1)'), '#');
  assert.equal(sanitizeLinkHref('java\tscript:alert(1)'), '#');
  assert.equal(sanitizeLinkHref('vbscript:msgbox(1)'), '#');
  assert.equal(sanitizeLinkHref('data:text/html,<script>alert(1)</script>'), '#');
  assert.equal(sanitizeLinkHref('file://server/share/doc.docx'), '#');
  assert.equal(sanitizeLinkHref('file:////server/share/doc.docx'), '#');
  assert.equal(sanitizeLinkHref('file:///'), '#');
  assert.equal(sanitizeLinkHref(''), '#');
});

test('sanitizeImageSrc allows http(s), relative paths, and safe raster data URIs while blocking scripts and SVG data URIs', () => {
  assert.equal(sanitizeImageSrc('https://example.com/pic.png'), 'https://example.com/pic.png');
  assert.equal(sanitizeImageSrc('./images/flow.png'), './images/flow.png');
  assert.equal(sanitizeImageSrc('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(sanitizeImageSrc('data:image/webp;base64,AAAA'), 'data:image/webp;base64,AAAA');

  assert.equal(sanitizeImageSrc('javascript:alert(1)'), '');
  assert.equal(sanitizeImageSrc('vbscript:msgbox(1)'), '');
  assert.equal(sanitizeImageSrc('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeImageSrc('data:image/svg+xml,<svg onload=alert(1)>'), '');
});

test('renderInlineMarkdown and renderBlockHtml neutralize dangerous link and image schemes', () => {
  const inlineLink = renderInlineMarkdown('[Click](javascript:alert(1)) and [Safe](https://example.com)');
  assert.ok(inlineLink.includes('<a href="#" data-spec-link="true">Click</a>'));
  assert.ok(inlineLink.includes('<a href="https://example.com" data-spec-link="true">Safe</a>'));
  assert.ok(!inlineLink.includes('javascript:'));

  const inlineImg = renderInlineMarkdown('![Evil](data:text/html,<script>alert(1)</script>)');
  assert.ok(!inlineImg.includes('<img'));
  assert.ok(!inlineImg.includes('data:text/html'));

  const paraBlocks = parseSpecBlocks('![Bad](javascript:void)');
  const paraHtml = renderBlockHtml(paraBlocks[0]);
  assert.ok(!paraHtml.includes('<img'));
  assert.ok(!paraHtml.includes('javascript:'));
  assert.equal(paraHtml, '<p>Bad</p>');

  const paraParens = parseSpecBlocks('![Bad](javascript:alert(1))');
  const paraParensHtml = renderBlockHtml(paraParens[0]);
  assert.ok(!paraParensHtml.includes('<img'));
  assert.ok(!paraParensHtml.includes('javascript:'));
});

test('renderInlineMarkdown and renderMarkdownDocument support autolinks and reference-style links', () => {
  const autolinks = renderInlineMarkdown(
    'Visit <https://example.com/spec>, <mailto:qa@example.com>, and literal `<https://ignored.test>`.'
  );
  assert.ok(autolinks.includes('<a href="https://example.com/spec" data-spec-link="true">https://example.com/spec</a>'));
  assert.ok(autolinks.includes('<a href="mailto:qa@example.com" data-spec-link="true">mailto:qa@example.com</a>'));
  assert.ok(autolinks.includes('<code>&lt;https://ignored.test&gt;</code>'));

  const md = [
    'See [Validation Rules (`#rules`)][ref-validation], [Collapsed][], and [shortcut-ref].',
    '',
    '1. [PKCE Flow][ref-pkce]',
    '',
    '[ref-validation]: ./domains/validation.md#rules "Validation"',
    '[collapsed]: https://example.com/collapsed',
    '[shortcut-ref]: ./domains/shortcut.md',
  ].join('\n');

  const html = renderMarkdownDocument(md);
  assert.ok(html.includes('<a href="./domains/validation.md#rules" title="Validation" data-spec-link="true">Validation Rules (<code>#rules</code>)</a>'));
  assert.ok(html.includes('<a href="https://example.com/collapsed" data-spec-link="true">Collapsed</a>'));
  assert.ok(html.includes('<a href="./domains/shortcut.md" data-spec-link="true">shortcut-ref</a>'));
  assert.ok(html.includes('<a href="https://example.com/collapsed" data-spec-link="true">Collapsed</a>'));
  assert.ok(!html.includes('[ref-validation]:'));

  const blocks = parseSpecBlocks(md);
  const listBlock = blocks.find((b) => b.type === 'list');
  assert.ok(listBlock);
  const listHtml = renderBlockHtml(listBlock);
  assert.ok(listHtml.includes('<a href="./domains/pkce.md"') === false);

  const mdWithPkce = `${md}\n[ref-pkce]: ./domains/pkce.md`;
  const pkceHtml = renderMarkdownDocument(mdWithPkce);
  assert.ok(pkceHtml.includes('<a href="./domains/pkce.md" data-spec-link="true">PKCE Flow</a>'));
});

test('test-artifacts Sample badge image path resolves to an existing asset and renders cleanly', () => {
  const testDir = dirname(fileURLToPath(import.meta.url));
  const specPath = resolve(testDir, '../../../test-artifacts/01-master-specification.md');
  const specMd = readFileSync(specPath, 'utf8');
  const match = specMd.match(/!\[Sample badge\]\(([^)]+)\)/);
  assert.ok(match, 'Sample badge image syntax should exist in 01-master-specification.md');
  const imgRelPath = match[1];
  assert.equal(imgRelPath, './assets/sample-badge.png');
  assert.equal(existsSync(resolve(dirname(specPath), imgRelPath)), true);

  const html = renderMarkdownDocument(specMd);
  assert.ok(
    html.includes('<a href="./assets/sample-badge.png" data-spec-link="true"><img src="./assets/sample-badge.png" alt="Sample badge" class="spec-inline-img" /></a>')
  );
  assert.ok(html.includes('<a href="https://example.com/spec" data-spec-link="true">https://example.com/spec</a>'));
  assert.ok(html.includes('<a href="mailto:qa@example.com" data-spec-link="true">mailto:qa@example.com</a>'));
  assert.ok(html.includes('<a href="./domains/payments/checkout/rules/validation-rules.md#validation-rules" data-spec-link="true">Validation Rules</a>'));
});

test('renderMarkdownDocument ignores Object.prototype keys in reference links and images', () => {
  const md = [
    'See [constructor], [toString], [__proto__], [x][constructor], and ![img][__proto__].',
    '',
    '[real]: https://example.com',
  ].join('\n');
  const html = renderMarkdownDocument(md);
  assert.ok(html.includes('[constructor]'));
  assert.ok(html.includes('[toString]'));
  assert.ok(html.includes('[__proto__]'));
  assert.ok(html.includes('![img][__proto__]'));
});

test('renderMarkdownDocument renders GFM tables nested inside list items as HTML tables', () => {
  const md = [
    '- **Service Versioning Matrix (Legacy vs OneAPI)**:',
    '  - **OneAPI**: Obeys [MSD API Design Standards](../.agent-artifacts/msd-api-design-standard/.index.md).',
    '',
    '  | Service | Legacy | OneAPI |',
    '  |---|---|---|',
    '  | Policy (`policy-service`) | `v1` | `v2` |',
    '  | Document (`document-service`) | — | `v2` |',
  ].join('\n');
  const html = renderMarkdownDocument(md);
  assert.ok(html.includes('<ul><li><strong>Service Versioning Matrix (Legacy vs OneAPI)</strong>:'));
  assert.ok(html.includes('<div class="spec-table-wrap"'));
  assert.ok(html.includes('<thead><tr data-line="4"><th class="freeze-col" data-freeze-idx="0">Service</th><th>Legacy</th><th>OneAPI</th></tr></thead>'));
  assert.ok(html.includes('<tbody><tr data-line="6"><td class="freeze-col" data-freeze-idx="0">Policy (<code>policy-service</code>)</td><td><code>v1</code></td><td><code>v2</code></td></tr>'));
  assert.ok(html.includes('<tr data-line="7"><td class="freeze-col" data-freeze-idx="0">Document (<code>document-service</code>)</td><td>—</td><td><code>v2</code></td></tr></tbody>'));
});

test('renderMarkdownDocument renders headings and hides comments/definitions inside list items', () => {
  const md = [
    '- Item one',
    '',
    '  ### Nested Heading',
    '',
    '  <!-- hidden comment -->',
    '',
    '  [ref-link]: https://example.com',
  ].join('\n');
  const html = renderMarkdownDocument(md);
  assert.ok(html.includes('<h3>Nested Heading</h3>'));
  assert.ok(!html.includes('### Nested Heading'));
  assert.ok(!html.includes('hidden comment'));
  assert.ok(!html.includes('[ref-link]:'));
});

test('renderInlineMarkdown preserves local file:/// document links instead of rewriting to #', () => {
  const fileHref =
    'file:///C:/Users/KhanhChuNgoc/OneDrive%20-%20NASHTECH/Shortcuts/Project-Engagement-UK%20-%20OPTIMISING%20PROPERTY%20LENDING%20-%20Implementation/Development/1%20Development%20plans/Baselined%20Documents/Dec2026%20copy%20of%20UTB_LightWeight_SRS%20For%20Optimize%20Property%20Lending_2026Aug.docx';
  const html = renderInlineMarkdown(`[Lightweight SRS (v0.1)](${fileHref})`);
  assert.equal(html, `<a href="${fileHref}" data-spec-link="true">Lightweight SRS (v0.1)</a>`);
});

test('replaceFencedBlockContent preserves fences and handles YAML frontmatter without duplicating lines', () => {
  const md = [
    '# Architecture',
    '',
    '```mermaid',
    '---',
    'title: "Mermaid Diagram"',
    '---',
    'flowchart TB',
    '  A --> B',
    '```',
    '',
    'After paragraph.',
  ].join('\n');

  const blocks = parseSpecBlocks(md);
  const diagramBlock = blocks.find((b) => b.type === 'diagram' && b.diagram?.source === 'fence');
  assert.ok(diagramBlock, 'expected fenced mermaid diagram block');

  const nextMermaid = [
    '---',
    'title: "Mermaid Diagram"',
    '---',
    'flowchart TB',
    '  A --> B',
    '  B --> C',
  ].join('\n');

  const first = replaceFencedBlockContent(md, diagramBlock.startLine, diagramBlock.endLine, nextMermaid);
  assert.equal(
    first.text,
    [
      '# Architecture',
      '',
      '```mermaid',
      '---',
      'title: "Mermaid Diagram"',
      '---',
      'flowchart TB',
      '  A --> B',
      '  B --> C',
      '```',
      '',
      'After paragraph.',
    ].join('\n')
  );
  assert.equal(first.endLine, 10);

  // Consecutive save with updated endLine (shrinking line count) must keep fences intact.
  const secondMermaid = ['flowchart LR', '  X --> Y'].join('\n');
  const second = replaceFencedBlockContent(first.text, diagramBlock.startLine, first.endLine, secondMermaid);
  assert.equal(
    second.text,
    [
      '# Architecture',
      '',
      '```mermaid',
      'flowchart LR',
      '  X --> Y',
      '```',
      '',
      'After paragraph.',
    ].join('\n')
  );
  assert.equal(second.endLine, 6);
});

test('sanitizeLinkHref and sanitizeImageSrc block protocol-relative and UNC paths while keeping root-relative paths', () => {
  assert.equal(sanitizeLinkHref('//evil.com/phish'), '#');
  assert.equal(sanitizeLinkHref('\\\\server\\share\\file.md'), '#');
  assert.equal(sanitizeLinkHref('/docs/spec.md'), '/docs/spec.md');
  assert.equal(sanitizeImageSrc('//evil.com/tracker.png'), '');
  assert.equal(sanitizeImageSrc('\\\\server\\share\\img.png'), '');
  assert.equal(sanitizeImageSrc('/assets/logo.png'), '/assets/logo.png');
});
