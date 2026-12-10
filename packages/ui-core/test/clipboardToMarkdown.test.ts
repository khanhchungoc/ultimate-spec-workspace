import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBareHttpUrl,
  formatUrlOverSelection,
  convertClipboardToMarkdown,
  extractClipboardImages,
  readClipboardConvertInput,
  type ClipboardImagePayload,
} from '../src/markdown/clipboardToMarkdown.ts';
import { parseTsvClipboard } from '../src/markdown/richSerializer.ts';

const SAMPLE_PNG: ClipboardImagePayload = {
  mime: 'image/png',
  bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  suggestedName: 'chart_snapshot.png',
};

test('empty clipboard returns kind: empty', () => {
  assert.deepEqual(convertClipboardToMarkdown({}), { kind: 'empty' });
  assert.deepEqual(convertClipboardToMarkdown({ html: '', text: '' }), { kind: 'empty' });
});

test('plainTextOnly (Ctrl+Shift+V) bypasses rich HTML and images', () => {
  const res = convertClipboardToMarkdown({
    html: '<h1>Title</h1><p><strong>Bold</strong></p>',
    text: 'Title\r\nBold',
    images: [SAMPLE_PNG],
    plainTextOnly: true,
    selectedText: 'replace me',
  });
  assert.deepEqual(res, {
    kind: 'plain',
    markdown: 'Title\nBold',
    inlineOnly: false,
  });

  const singleLine = convertClipboardToMarkdown({
    html: '<b>hello</b>',
    text: 'hello',
    plainTextOnly: true,
  });
  assert.deepEqual(singleLine, {
    kind: 'plain',
    markdown: 'hello',
    inlineOnly: true,
  });
});

test('isBareHttpUrl and formatUrlOverSelection handle valid and invalid inputs', () => {
  assert.equal(isBareHttpUrl('https://example.com/docs?a=1#top'), true);
  assert.equal(isBareHttpUrl('  http://localhost:3000/test  '), true);
  assert.equal(isBareHttpUrl('javascript:alert(1)'), false);
  assert.equal(isBareHttpUrl('https://example.com extra'), false);
  assert.equal(isBareHttpUrl('https://example.com\nhttps://other.com'), false);
  assert.equal(isBareHttpUrl('not a url'), false);

  assert.equal(
    formatUrlOverSelection('https://example.com', 'API docs'),
    '[API docs](https://example.com)'
  );
  assert.equal(
    formatUrlOverSelection('https://example.com', ' API [v2] '),
    ' [API \\[v2\\]](https://example.com) '
  );
  // Rejects URL-over-URL, multi-line selection, empty selection, or existing Markdown link
  assert.equal(formatUrlOverSelection('https://new.example.com', 'https://old.example.com'), null);
  assert.equal(formatUrlOverSelection('https://example.com', 'line 1\nline 2'), null);
  assert.equal(formatUrlOverSelection('https://example.com', '   '), null);
  assert.equal(formatUrlOverSelection('https://example.com', '[already](https://a.com)'), null);
});

test('convertClipboardToMarkdown auto-links bare URL pasted over selected text', () => {
  const fromText = convertClipboardToMarkdown({
    text: 'https://example.com/spec',
    selectedText: 'Specification',
  });
  assert.deepEqual(fromText, {
    kind: 'markdown',
    markdown: '[Specification](https://example.com/spec)',
    inlineOnly: true,
  });

  const fromHtmlLink = convertClipboardToMarkdown({
    html: '<a href="https://example.com/spec">https://example.com/spec</a>',
    text: 'https://example.com/spec',
    selectedText: 'Specification',
  });
  assert.deepEqual(fromHtmlLink, {
    kind: 'markdown',
    markdown: '[Specification](https://example.com/spec)',
    inlineOnly: true,
  });
});

test('Excel clipboard (HTML table + TSV + PNG snapshot) prefers table over image', () => {
  const excelHtml = `
    <html><body>
    <!--StartFragment-->
    <table>
      <tr><th>Feature</th><th>Notes</th><th>Status</th></tr>
      <tr>
        <td><b>Auth</b> &amp; <i>SSO</i></td>
        <td>Line 1<br>Line 2 | pipe</td>
        <td>&nbsp;</td>
      </tr>
      <tr>
        <td colspan="2"><a href="https://example.com">Docs</a> and <code>token</code></td>
        <td>Done</td>
      </tr>
    </table>
    <!--EndFragment-->
    </body></html>
  `;

  const res = convertClipboardToMarkdown({
    html: excelHtml,
    text: 'Feature\tNotes\tStatus\nAuth & SSO\t"Line 1\nLine 2 | pipe"\t\nDocs and token\t\tDone',
    images: [SAMPLE_PNG],
  });

  assert.equal(res.kind, 'table');
  if (res.kind === 'table') {
    assert.deepEqual(res.grid, [
      ['Feature', 'Notes', 'Status'],
      ['**Auth** & *SSO*', 'Line 1<br>Line 2 \\| pipe', ''],
      ['[Docs](https://example.com) and `token`', '', 'Done'],
    ]);
    assert.equal(
      res.markdown,
      [
        '| Feature | Notes | Status |',
        '| --- | --- | --- |',
        '| **Auth** & *SSO* | Line 1<br>Line 2 \\| pipe |  |',
        '| [Docs](https://example.com) and `token` |  | Done |',
      ].join('\n')
    );
  }
});

test('HTML table pads rowspan and unwraps Word MsoTableGrid paragraphs', () => {
  const wordTableHtml = `
    <table class="MsoTableGrid">
      <tr><th>Group</th><th>Item</th></tr>
      <tr>
        <td rowspan="2"><p>Core</p><p>Services</p></td>
        <td><p>API</p></td>
      </tr>
      <tr>
        <td><p>Worker</p></td>
      </tr>
    </table>
  `;

  const res = convertClipboardToMarkdown({ html: wordTableHtml });
  assert.equal(res.kind, 'table');
  if (res.kind === 'table') {
    assert.deepEqual(res.grid, [
      ['Group', 'Item'],
      ['Core<br>Services', 'API'],
      ['', 'Worker'],
    ]);
  }
});

test('Single image copies (screenshot, browser img, PPTX shape) resolve as kind: image', () => {
  // Pure screenshot (no HTML, no text)
  const screenshot = convertClipboardToMarkdown({ images: [SAMPLE_PNG] });
  assert.equal(screenshot.kind, 'image');
  if (screenshot.kind === 'image') {
    assert.equal(screenshot.alt, 'chart snapshot');
    assert.equal(screenshot.image, SAMPLE_PNG);
  }

  // Browser "Copy image" with <img src="https://..."> and binary PNG
  const browserImg = convertClipboardToMarkdown({
    html: '<img src="https://cdn.example.com/arch.png" alt="Architecture">',
    text: 'https://cdn.example.com/arch.png',
    images: [SAMPLE_PNG],
  });
  assert.equal(browserImg.kind, 'image');
  if (browserImg.kind === 'image') {
    assert.equal(browserImg.alt, 'Architecture');
  }

  // PowerPoint / Word single picture copy with file:// img + PNG
  const pptxShape = convertClipboardToMarkdown({
    html: '<!--StartFragment--><img src="file:///C:/Users/me/AppData/Local/Temp/msohtmlclip1/01/clip_image001.png"><!--EndFragment-->',
    images: [SAMPLE_PNG],
  });
  assert.equal(pptxShape.kind, 'image');
});

test('Word HTML headings, MSO conditional comments, and nested MsoListParagraph lists', () => {
  const wordHtml = `
    <html>
    <head><!--[if gte mso 9]><xml><w:WordDocument></w:WordDocument></xml><![endif]--></head>
    <body>
    <!--StartFragment-->
    <p class="MsoTitle">Project Spec<o:p></o:p></p>
    <p class="MsoHeading2">Requirements</p>
    <p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1">
      <!--[if !supportLists]--><span style="mso-list:Ignore">1.<span>&nbsp;&nbsp;</span></span><!--[endif]-->
      First <b>step</b><o:p></o:p>
    </p>
    <p class="MsoListParagraphCxSpMiddle" style="mso-list:l0 level2 lfo1">
      <!--[if !supportLists]--><span style="mso-list:Ignore">o<span>&nbsp;&nbsp;</span></span><!--[endif]-->
      Sub-bullet detail
    </p>
    <p class="MsoListParagraphCxSpLast" style="mso-list:l0 level1 lfo1">
      <!--[if !supportLists]--><span style="mso-list:Ignore">2.<span>&nbsp;&nbsp;</span></span><!--[endif]-->
      Second step
    </p>
    <!--EndFragment-->
    </body>
    </html>
  `;

  const res = convertClipboardToMarkdown({ html: wordHtml });
  assert.equal(res.kind, 'markdown');
  if (res.kind === 'markdown') {
    assert.equal(res.inlineOnly, false);
    assert.equal(
      res.markdown,
      [
        '# Project Spec',
        '',
        '## Requirements',
        '',
        '1. First **step**',
        '  - Sub-bullet detail',
        '2. Second step',
      ].join('\n')
    );
  }
});

test('Multi-block Word HTML with unreachable file:// image returns markdownWithWarnings', () => {
  const html = `
    <p>Intro paragraph</p>
    <p><img src="file:///C:/Users/me/Temp/clip_image001.png" alt="diagram"></p>
    <p>Closing paragraph</p>
  `;

  const res = convertClipboardToMarkdown({ html });
  assert.equal(res.kind, 'markdownWithWarnings');
  if (res.kind === 'markdownWithWarnings') {
    assert.ok(!res.markdown.includes('file:///'));
    assert.ok(res.markdown.includes('*[Image could not be imported from clipboard]*'));
    assert.ok(res.warnings.length >= 1);
  }
});

test('Google Docs font-weight:normal <b> wrapper and inline CSS formatting', () => {
  const gdocsHtml = `
    <b id="docs-internal-guid-123" style="font-weight:normal;">
      <p>Normal text with <span style="font-weight:700">bold</span>,
      <span style="font-style:italic">italic</span>,
      <span style="text-decoration:line-through">removed</span>, and
      <span style="font-family:'JetBrains Mono', monospace">getUser()</span>.</p>
    </b>
  `;

  const res = convertClipboardToMarkdown({ html: gdocsHtml });
  assert.equal(res.kind, 'markdown');
  if (res.kind === 'markdown') {
    assert.equal(
      res.markdown,
      'Normal text with **bold**, *italic*, ~~removed~~, and `getUser()`.'
    );
    assert.equal(res.inlineOnly, true);
  }
});

test('Standard nested lists, ol start attribute, task lists, pre/code, and blockquote', () => {
  const html = `
    <ol start="3">
      <li>Third item
        <ul>
          <li><input type="checkbox" checked> Done task</li>
          <li><input type="checkbox"> Open task</li>
        </ul>
      </li>
      <li>Fourth item</li>
    </ol>
    <pre><code class="language-ts">const x = 1;\nconsole.log(x);</code></pre>
    <blockquote><p>[!NOTE]</p><p>Remember to check logs.</p></blockquote>
  `;

  const res = convertClipboardToMarkdown({ html });
  assert.equal(res.kind, 'markdown');
  if (res.kind === 'markdown') {
    assert.equal(
      res.markdown,
      [
        '3. Third item',
        '   - [x] Done task',
        '   - [ ] Open task',
        '4. Fourth item',
        '',
        '```ts',
        'const x = 1;',
        'console.log(x);',
        '```',
        '',
        '> [!NOTE]',
        '>',
        '> Remember to check logs.',
      ].join('\n')
    );
  }
});

test('Code-editor monospace HTML wrapper falls back to text/plain', () => {
  const vscodeHtml = `
    <meta charset='utf-8'>
    <div style="color: #d4d4d4; background-color: #1e1e1e; font-family: Consolas, 'Courier New', monospace; font-size: 14px;">
      <div><span style="color: #569cd6;"># Heading</span></div>
      <div><span style="color: #d4d4d4;">- item 1</span></div>
    </div>
  `;

  const res = convertClipboardToMarkdown({
    html: vscodeHtml,
    text: '# Heading\n- item 1',
  });

  assert.deepEqual(res, {
    kind: 'plain',
    markdown: '# Heading\n- item 1',
    inlineOnly: false,
  });
});

test('XSS vectors (script, style, iframe, onerror, javascript:/vbscript: URLs) are stripped', () => {
  const maliciousHtml = `
    <style>body { color: red; }</style>
    <script>alert('xss')</script>
    <p>Safe <a href="javascript:alert(1)">click</a> and <a href="vbscript:msgbox(1)">bad</a></p>
    <img src="javascript:alert(2)" onerror="alert(3)" alt="evil">
    <iframe src="https://evil.example.com">frame content</iframe>
  `;

  const res = convertClipboardToMarkdown({ html: maliciousHtml });
  assert.equal(res.kind, 'markdown');
  if (res.kind === 'markdown') {
    assert.ok(!res.markdown.includes('alert'));
    assert.ok(!res.markdown.includes('javascript:'));
    assert.ok(!res.markdown.includes('vbscript:'));
    assert.ok(!res.markdown.includes('color: red'));
    assert.ok(!res.markdown.includes('frame content'));
    assert.equal(res.markdown, 'Safe click and bad');
  }
});

test('parseTsvClipboard handles RFC-style quoted multi-line cells and escaped quotes', () => {
  assert.deepEqual(
    parseTsvClipboard('Name\tNotes\r\nAlice\t"Line 1\r\nLine ""2"""\r\nBob\tPlain\r\n'),
    [
      ['Name', 'Notes'],
      ['Alice', 'Line 1<br>Line "2"'],
      ['Bob', 'Plain'],
    ]
  );

  // Empty quoted cell and unquoted mid-cell quote
  assert.deepEqual(parseTsvClipboard('""\t5" pipe\n'), [['', '5" pipe']]);
});

test('extractClipboardImages and readClipboardConvertInput read synthetic DataTransfer', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const fakeFile = {
    name: 'snip.png',
    type: 'image/png',
    arrayBuffer: async () => bytes.buffer,
  } as unknown as File;

  const fakeDt = {
    getData: (mime: string) => (mime === 'text/plain' ? 'hello' : mime === 'text/html' ? '<b>hello</b>' : ''),
    items: [
      {
        kind: 'file',
        type: 'image/png',
        getAsFile: () => fakeFile,
      },
    ],
    files: [],
  } as unknown as DataTransfer;

  const imgs = await extractClipboardImages(fakeDt);
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].mime, 'image/png');
  assert.equal(imgs[0].suggestedName, 'snip.png');
  assert.deepEqual(Array.from(imgs[0].bytes), [1, 2, 3, 4]);

  const input = await readClipboardConvertInput(fakeDt, {
    plainTextOnly: false,
    selectedText: 'sel',
  });
  assert.equal(input.html, '<b>hello</b>');
  assert.equal(input.text, 'hello');
  assert.equal(input.selectedText, 'sel');
  assert.equal(input.images?.length, 1);

  assert.deepEqual(await extractClipboardImages(null), []);
});
