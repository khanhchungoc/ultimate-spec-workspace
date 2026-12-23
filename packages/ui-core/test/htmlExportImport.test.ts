import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeJsonForScriptTag,
  EXPORT_GENERATOR_ID,
  formatAuthoredText,
  parseAuthoredText,
} from '../src/export/exportTypes.ts';
import { exportMarkdownToHtml } from '../src/export/htmlExporter.ts';
import {
  applyHtmlCommentImport,
  checkImportSourceMatch,
  extractExportPayloadFromHtml,
  formatImportedCommentsForChat,
  planHtmlCommentImport,
  rebuildHtmlCommentImport,
} from '../src/export/htmlCommentImport.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import { extractDocumentComments } from '../src/markdown/comments.ts';

const SAMPLE_MD = `# Checkout Spec

<!-- @comment[open] id="c-existing-0001" kind="text" quote="30 seconds": Should this timeout be configurable? -->

The payment gateway times out after 30 seconds.

\`\`\`mermaid
flowchart LR
  A[Start] --> B[Pay]
\`\`\`

## Edge Cases

Retrying a failed payment uses the same idempotency key.
`;

test('formatAuthoredText and parseAuthoredText round-trip without double prefixing', () => {
  const stamped = formatAuthoredText('Looks good', 'Alex');
  assert.equal(stamped, '[Alex] Looks good');
  assert.equal(formatAuthoredText(stamped, 'Alex'), '[Alex] Looks good');
  assert.deepEqual(parseAuthoredText(stamped), { author: 'Alex', text: 'Looks good' });
  assert.deepEqual(parseAuthoredText('Plain text'), { text: 'Plain text' });
});

test('exportMarkdownToHtml produces view-only default light-theme HTML with interactive diagrams and existing comments', async () => {
  const result = await exportMarkdownToHtml({
    markdown: SAMPLE_MD,
    sourcePath: 'specs/checkout.md',
    now: new Date('2026-12-10T21:48:00.000Z'),
  });

  assert.equal(result.suggestedFileName, 'checkout.html');
  assert.equal(result.diagramCount, 1);
  assert.equal(result.commentCount, 1);
  assert.match(result.html, /data-theme="light"/);
  assert.match(result.html, /View only/);
  assert.match(result.html, /id="sb-exp-save-dialog"/);
  assert.match(result.html, /<iframe class="sb-exp-diagram-iframe" sandbox="allow-scripts"/);
  assert.doesNotMatch(result.html, /role="dialog"/); // native <dialog> must not set role="dialog"

  const extracted = extractExportPayloadFromHtml(result.html);
  assert.equal(extracted.ok, true);
  if (extracted.ok) {
    assert.equal(extracted.payload.sourcePath, 'specs/checkout.md');
    assert.equal(extracted.payload.sourceFileName, 'checkout');
    assert.equal(extracted.payload.comments.length, 1);
    assert.equal(extracted.payload.comments[0].id, 'c-existing-0001');
    assert.equal(extracted.payload.comments[0].text, 'Should this timeout be configurable?');
  }
});

test('exportMarkdownToHtml supports linked HTML diagrams, standard Mermaid SVG, and drawio fallback', async () => {
  const md = `# Diagrams

![Architecture](./arch.html)

\`\`\`mermaid
pie title Pets
  "Dogs" : 70
  "Cats" : 30
\`\`\`

![Legacy](./legacy.drawio)
`;

  const result = await exportMarkdownToHtml({
    markdown: md,
    sourcePath: 'docs/diagrams.md',
    readLinkedFile: async (rel) => (rel === './arch.html' ? '<html><body><div>Custom HTML Diagram</div></body></html>' : null),
    renderMermaidSvg: async () => '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
  });

  assert.equal(result.diagramCount, 3);
  assert.match(result.html, /Custom HTML Diagram/);
  assert.match(result.html, /sb-exp-diagram-svg-stage/);
  assert.match(result.html, /data-exp-zoom="reset"/);
  assert.match(result.html, /DRAWIO interactive export is not supported/);
});

test('extractExportPayloadFromHtml rejects empty or non-Spec-Browser HTML', () => {
  assert.equal(extractExportPayloadFromHtml('').ok, false);
  assert.equal(extractExportPayloadFromHtml('<html><body><p>Hello</p></body></html>').ok, false);
  assert.equal(
    extractExportPayloadFromHtml('<script id="sb-export-data" type="application/json">{bad json</script>').ok,
    false
  );
});

test('script-tag breakout characters in comments are escaped and round-trip safely', async () => {
  const evilComment = 'Watch out </script><script>alert(1)</script> <!-- x -->';
  const md = `# Security\n\n<!-- @comment[open] id="c-xss-0001": ${evilComment} -->\n\nBody text.\n`;
  const exported = await exportMarkdownToHtml({
    markdown: md,
    sourcePath: 'specs/sec.md',
  });

  // Raw </script> must never appear inside the JSON script block.
  const scriptBlock = exported.html.match(/<script id="sb-export-data"[^>]*>([\s\S]*?)<\/script>/i)?.[1] ?? '';
  assert.equal(scriptBlock.includes('</script>'), false);

  const extracted = extractExportPayloadFromHtml(exported.html);
  assert.equal(extracted.ok, true);
});

test('checkImportSourceMatch detects wrong target file vs matching file', async () => {
  const exported = await exportMarkdownToHtml({
    markdown: SAMPLE_MD,
    sourcePath: 'specs/checkout.md',
  });
  const extracted = extractExportPayloadFromHtml(exported.html);
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;

  const wrong = checkImportSourceMatch(extracted.payload, 'specs/auth.md', '# Auth\n');
  assert.equal(wrong.isSameFile, false);
  assert.equal(wrong.sourcePath, 'specs/checkout.md');
  assert.equal(wrong.currentPath, 'specs/auth.md');

  const same = checkImportSourceMatch(extracted.payload, 'specs/checkout.md', SAMPLE_MD);
  assert.equal(same.isSameFile, true);
  assert.equal(same.isModifiedSinceExport, false);

  const modified = checkImportSourceMatch(extracted.payload, 'specs/checkout.md', `${SAMPLE_MD}\nExtra line.\n`);
  assert.equal(modified.isSameFile, true);
  assert.equal(modified.isModifiedSinceExport, true);
});

test('planHtmlCommentImport and applyHtmlCommentImport merge new comments, replies, status changes, and stay idempotent', async () => {
  const exported = await exportMarkdownToHtml({
    markdown: SAMPLE_MD,
    sourcePath: 'specs/checkout.md',
  });
  const extracted = extractExportPayloadFromHtml(exported.html);
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;

  // Simulate reviewer Alex replying to existing comment, resolving it, and adding a new comment.
  const reviewedPayload = structuredClone(extracted.payload);
  reviewedPayload.comments[0].replies.push({ text: 'Yes, make it 15s default.', author: 'Alex' });
  reviewedPayload.comments[0].status = 'resolved';
  reviewedPayload.comments.push({
    id: 'c-reviewer-0002',
    status: 'open',
    text: 'Specify max retry count here.',
    author: 'Alex',
    replies: [],
    target: { kind: 'text', quote: 'idempotency key' },
    anchorHeading: 'Edge Cases',
    anchorSnippet: 'Retrying a failed payment uses the same idempotency key.',
  });

  const plan1 = planHtmlCommentImport(SAMPLE_MD, reviewedPayload);
  assert.equal(plan1.hasChanges, true);
  assert.equal(plan1.newComments.length, 1);
  assert.equal(plan1.updates.length, 1);
  assert.equal(plan1.unanchoredCount, 0);

  const applied1 = applyHtmlCommentImport(SAMPLE_MD, plan1);
  const commentsAfter = extractDocumentComments(parseSpecBlocks(applied1.markdown));
  assert.equal(commentsAfter.length, 2);

  const updatedExisting = commentsAfter.find((c) => c.id === 'c-existing-0001');
  assert.ok(updatedExisting);
  assert.equal(updatedExisting.status, 'resolved');
  assert.deepEqual(updatedExisting.replies, ['[Alex] Yes, make it 15s default.']);

  const insertedNew = commentsAfter.find((c) => c.id === 'c-reviewer-0002');
  assert.ok(insertedNew);
  assert.equal(insertedNew.text, '[Alex] Specify max retry count here.');

  // Untouched lines remain verbatim.
  assert.equal(applied1.markdown.includes('The payment gateway times out after 30 seconds.'), true);
  assert.equal(applied1.markdown.includes('Retrying a failed payment uses the same idempotency key.'), true);

  // Re-importing the exact same HTML must be a no-op (zero duplicates).
  const plan2 = planHtmlCommentImport(applied1.markdown, reviewedPayload);
  assert.equal(plan2.hasChanges, false);
  assert.equal(plan2.unchangedCount, 2);

  // Chat prompt includes @path:Lxx citations.
  const chatPrompt = formatImportedCommentsForChat('specs/checkout.md', applied1.importedItemsForChat);
  assert.match(chatPrompt, /@specs\/checkout\.md:L\d+/);
  assert.match(chatPrompt, /\[Alex\] Specify max retry count here\./);
});

test('escapeJsonForScriptTag escapes closing tags and HTML comments', () => {
  const escaped = escapeJsonForScriptTag('{"a":"</script><!--"}');
  assert.equal(escaped.includes('</script>'), false);
  assert.equal(escaped.includes('<!--'), false);
});

test('exportMarkdownToHtml includes Inter font, accented headings, locked diagram presentation mode, fullscreen button, and table freeze/comment controls', async () => {
  const md = `# Overview

## Data Matrix

| Col A | Col B | Col C |
| --- | --- | --- |
| Alpha | Beta | Gamma |

\`\`\`mermaid
flowchart LR
  A[Start] --> B[End]
\`\`\`
`;

  const result = await exportMarkdownToHtml({
    markdown: md,
    sourcePath: 'specs/matrix.md',
  });

  // Inter font + accented headings
  assert.match(result.html, /fonts\.googleapis\.com\/css2\?family=Inter/);
  assert.match(result.html, /--sb-h1:\s*color-mix/);
  assert.match(result.html, /\.sb-exp-article h1, \.sb-exp-article \.spec-h1 \{ color: var\(--sb-h1\);/);

  // Diagram presentation lock + fullscreen button
  assert.match(result.html, /#btn-present/);
  assert.match(result.html, /lockPresentation/);
  assert.match(result.html, /data-exp-fullscreen="toggle"/);

  // Table horizontal scroll, freeze controls, and cell/row comment popover
  assert.match(result.html, /class="spec-table-wrap"/);
  assert.match(result.html, /id="sb-exp-table-pop"/);
  assert.match(result.html, /data-exp-table-comment="cell"/);
  assert.match(result.html, /data-exp-table-comment="row"/);
  assert.match(result.html, /applyTableFreeze/);
});

test('exportMarkdownToHtml sandboxes embedded HTML diagram frames while keeping the page Inter font intact', async () => {
  const md = '# Export\n\n![Flow](./flow.html)\n';
  const res = await exportMarkdownToHtml({
    markdown: md,
    sourcePath: 'specs/export.md',
    readLinkedFile: async () => '<html><head><title>Flow</title></head><body><svg/></body></html>',
  });
  assert.match(res.html, /fonts\.googleapis\.com\/css2\?family=Inter/);
  const iframeSrcdoc = res.html.match(/srcdoc="([^"]+)"/)?.[1] ?? '';
  assert.match(iframeSrcdoc, /Content-Security-Policy/);
});

test('extractExportPayloadFromHtml normalizes short IDs and drops invalid targets, and applyHtmlCommentImport avoids nesting replies over new comments', async () => {
  const html = `<html><script id="sb-export-data" type="application/json">${escapeJsonForScriptTag(
    JSON.stringify({
      version: 1,
      generator: 'ultimate-spec-browser',
      sourcePath: 'specs/doc.md',
      comments: [
        { id: 'bad', status: 'open', text: 'Short id item', replies: [], target: 'not-an-object' },
      ],
    })
  )}</script></html>`;
  const extracted = extractExportPayloadFromHtml(html);
  assert.equal(extracted.ok, true);
  if (extracted.ok) {
    assert.match(extracted.payload.comments[0].id, /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,79}$/);
    assert.equal(extracted.payload.comments[0].target, undefined);
  }

  const md = [
    '# Doc',
    '',
    '<!-- @comment[open] id="c-base-100001" kind="text" quote="alpha": First question -->',
    '',
    'Shared paragraph with alpha and beta markers.',
  ].join('\n');
  const exported = await exportMarkdownToHtml({ markdown: md, sourcePath: 'specs/doc.md' });
  const ext2 = extractExportPayloadFromHtml(exported.html);
  assert.equal(ext2.ok, true);
  if (!ext2.ok) return;

  const reviewed = structuredClone(ext2.payload);
  reviewed.comments[0].status = 'resolved';
  reviewed.comments[0].replies.push({ text: 'Line 1 reply', author: 'Alex' });
  reviewed.comments.push({
    id: 'c-new-200002',
    status: 'open',
    text: 'Second note on beta',
    author: 'Alex',
    replies: [],
    target: { kind: 'text', quote: 'beta' },
    anchorHeading: 'Doc',
    anchorSnippet: 'Shared paragraph with alpha and beta markers.',
  });

  const plan1 = planHtmlCommentImport(md, reviewed);
  const applied = applyHtmlCommentImport(md, plan1);
  const importedComments = extractDocumentComments(parseSpecBlocks(applied.markdown));
  assert.equal(importedComments.length, 2);

  const plan2 = planHtmlCommentImport(applied.markdown, reviewed);
  assert.equal(plan2.hasChanges, false);
});

test('rebuildHtmlCommentImport follows moved lines and refuses when the comments no longer match', () => {
  const payload: Parameters<typeof planHtmlCommentImport>[1] = {
    version: 1,
    generator: EXPORT_GENERATOR_ID,
    sourcePath: 'spec.md',
    sourceFileName: 'spec.md',
    docTitle: 'Spec',
    docFingerprint: '',
    exportedAt: '',
    comments: [
      {
        id: 'c-imported-0001',
        status: 'open',
        text: 'Which key?',
        replies: [],
        target: { kind: 'text', quote: 'idempotency key' },
      },
    ],
  };
  const shown = planHtmlCommentImport(SAMPLE_MD, payload);
  const edited = `Added while the dialog was open.\n\n${SAMPLE_MD}`;
  const fresh = rebuildHtmlCommentImport(shown, edited, payload);
  assert.ok(fresh);
  assert.equal(fresh.newComments[0].targetBlockStartLine, shown.newComments[0].targetBlockStartLine + 2);
  const applied = applyHtmlCommentImport(edited, fresh).markdown;
  assert.match(applied, /Which key\?[^\n]*\n+Retrying a failed payment/);
  // Already imported meanwhile, or the quoted text removed.
  assert.equal(rebuildHtmlCommentImport(shown, applied, payload), null);
  assert.equal(rebuildHtmlCommentImport(shown, SAMPLE_MD.replace('idempotency key', 'token'), payload), null);
});

test('exportMarkdownToHtml locks the page with a nonce CSP that covers the viewer and diagram scripts', async () => {
  const res = await exportMarkdownToHtml({
    markdown: '# Doc\n\n![x](![a](#/onerror=document.title=123//))\n\n![Flow](./flow.html)\n',
    sourcePath: 'specs/doc.md',
    readLinkedFile: async () => '<html><body><script>window.tail="</body>"</script></body></html>',
  });
  const csp = res.html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? '';
  const nonce = csp.match(/script-src 'nonce-([^']+)'/)?.[1];
  assert.ok(nonce, 'script nonce');
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp.match(/script-src[^;]*/)![0], /unsafe-inline/);
  assert.ok(res.html.includes(`<script nonce="${nonce}">`), 'viewer script');
  const srcdoc = res.html.match(/srcdoc="([^"]+)"/)![1].replace(/&quot;/g, '"');
  assert.ok(srcdoc.includes('window.tail="</body>"</script>'), 'a </body> inside a script stays intact');
  assert.equal(srcdoc.match(/<script/g)!.length, srcdoc.split(`<script nonce="${nonce}">`).length - 1);
});

test('exportMarkdownToHtml sanitises block HTML, but not diagram frames, where a DOM exists', async () => {
  const { default: DOMPurify } = await import('dompurify');
  const seen: string[] = [];
  const purify = DOMPurify as unknown as { sanitize?: (html: string) => string };
  const original = purify.sanitize;
  purify.sanitize = (html) => {
    seen.push(html);
    return html;
  };
  (globalThis as { window?: unknown }).window = {};
  try {
    await exportMarkdownToHtml({
      markdown: 'Hello\n\n![Flow](./flow.html)\n',
      sourcePath: 'specs/doc.md',
      readLinkedFile: async () => '<p>d</p>',
    });
  } finally {
    purify.sanitize = original;
    delete (globalThis as { window?: unknown }).window;
  }
  assert.equal(seen.length, 1);
  assert.match(seen[0], /Hello/);
});
