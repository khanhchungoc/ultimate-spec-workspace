import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { forAll, forAllSync, type Rng } from './helpers/propTest.ts';
import {
  extractDocumentComments,
  parseCommentBlockRaw,
  serializeCommentMarkdown,
  type ParsedComment,
} from '../src/markdown/comments.ts';
import { buildCommentMarkdown } from '../src/markdown/syntaxTransform.ts';
import {
  isSafeLocalFileUrl,
  renderMarkdownDocument,
  sanitizeImageSrc,
  sanitizeLinkHref,
} from '../src/markdown/renderer.ts';
import { parseSpecBlocks } from '../src/markdown/parser.ts';
import {
  findBrokenLocalLinkTarget,
  parseLocalMarkdownLink,
} from '../src/markdown/linkSlicer.ts';
import {
  formatAuthoredText,
  parseAuthoredText,
} from '../src/export/exportTypes.ts';
import { exportMarkdownToHtml } from '../src/export/htmlExporter.ts';
import {
  applyHtmlCommentImport,
  extractExportPayloadFromHtml,
  planHtmlCommentImport,
} from '../src/export/htmlCommentImport.ts';

function genSafeCommentBody(rng: Rng): string {
  const lineCount = rng.int(1, 3);
  const lines: string[] = [];
  for (let i = 0; i < lineCount; i++) {
    const injectHtmlCommentMarkers = rng.bool(0.25) ? ' check <!-- a --> end ' : ' ';
    lines.push(`Note ${rng.word(3, 8)}${injectHtmlCommentMarkers}${rng.word(3, 7)}`);
  }
  return lines.join('\n').trim();
}

describe('Property tests: comments, links, export/import, and security (PRs #106, #115, #146, #148, #159, #193, #217, #225)', () => {
  it('round-trips parsed comments through serializeCommentMarkdown and escapes HTML comment markers', () => {
    forAllSync(
      'comment-serialize-parse-roundtrip',
      { seed: 6146, runs: 100 },
      (rng) => {
        const id = `c-${rng.int(100000, 999999)}-${rng.word(2, 5)}`;
        const status = rng.bool(0.3) ? 'resolved' : 'open';
        const text = genSafeCommentBody(rng);
        const replies = rng.array(0, 3, () => `Reply ${rng.word(3, 8)} ${rng.word(2, 6)}`);
        const quote = rng.word(4, 9);
        const comment: ParsedComment = {
          id,
          status,
          text,
          replies,
          target: rng.bool(0.7) ? { kind: 'text', quote, line: rng.int(1, 30) } : { kind: 'block', line: rng.int(1, 30) },
        };
        return { comment, rawBuilt: buildCommentMarkdown(text, comment.target) };
      },
      ({ comment, rawBuilt }) => {
        const serialized = serializeCommentMarkdown(comment);
        const parsed = parseCommentBlockRaw(serialized);
        assert.ok(parsed);
        assert.equal(parsed.id, comment.id);
        assert.equal(parsed.status, comment.status);
        assert.equal(parsed.text, comment.text);
        assert.deepEqual(parsed.replies, comment.replies);
        assert.equal(parsed.target?.kind, comment.target?.kind);

        // Escaped markers must not break the outer HTML comment container.
        const blocks = parseSpecBlocks(serialized);
        assert.equal(blocks.length, 1);
        assert.equal(blocks[0].type, 'htmlComment');

        const builtParsed = parseCommentBlockRaw(rawBuilt);
        assert.ok(builtParsed);
        assert.equal(builtParsed.text, comment.text);
      }
    );
  });

  it('rejects unsafe URL schemes and strips dangerous payloads when rendering Markdown', () => {
    forAllSync(
      'xss-and-url-sanitization',
      { seed: 6115, runs: 100 },
      (rng) => {
        const payload = rng.word(3, 8);
        const ctrl = rng.bool(0.5) ? '\u0001\u0007' : '  ';
        const unsafeHrefs = [
          `${ctrl}javascript:alert(${payload})`,
          `${ctrl}JaVaScRiPt:void(0)`,
          `vbscript:msgbox("${payload}")`,
          `data:text/html,<script>${payload}</script>`,
          `file://evil-host/share/${payload}.pdf`,
          `file:////server/share/${payload}.md`,
        ];
        const safeHrefs = [
          `https://example.com/${payload}?q=1#sec`,
          `http://localhost:8080/${payload}`,
          `mailto:${payload}@example.com`,
          `tel:+155501${rng.int(10, 99)}`,
          `file:///Users/demo/${payload}.pdf`,
          `file://localhost/tmp/${payload}.md`,
          `./docs/${payload}.md#top`,
        ];
        return {
          unsafeHref: rng.pick(unsafeHrefs),
          safeHref: rng.pick(safeHrefs),
          unsafeImg: rng.pick([
            `javascript:alert('${payload}')`,
            `data:image/svg+xml,<svg onload=alert(1)>`,
            `data:text/html,<b>${payload}</b>`,
          ]),
          safeImg: rng.pick([
            `https://cdn.example.com/${payload}.png`,
            `./assets/${payload}.png`,
            `data:image/png;base64,iVBORw0KGgo=`,
          ]),
          payload,
        };
      },
      ({ unsafeHref, safeHref, unsafeImg, safeImg, payload }) => {
        assert.equal(sanitizeLinkHref(unsafeHref), '#');
        assert.notEqual(sanitizeLinkHref(safeHref), '#');
        assert.equal(sanitizeImageSrc(unsafeImg), '');
        assert.notEqual(sanitizeImageSrc(safeImg), '');
        assert.equal(isSafeLocalFileUrl(`file://remote-srv/share/${payload}`), false);
        assert.equal(isSafeLocalFileUrl(`file:///Users/demo/${payload}.md`), true);

        const md = [
          `# Heading <script>alert('${payload}')</script>`,
          '',
          `Paragraph with <img src="x" onerror="alert(1)"> and [bad](javascript:alert(1)).`,
          '',
          `| Col |`,
          `| --- |`,
          `| <script>${payload}</script> |`,
        ].join('\n');
        const html = renderMarkdownDocument(md);
        assert.equal(/<script\b/i.test(html), false);
        assert.equal(/<[^>]*\bonerror\s*=/i.test(html), false);
        assert.equal(/href\s*=\s*["']\s*javascript:/i.test(html), false);
      }
    );
  });

  it('clamps relative link traversal inside workspace bounds and detects broken links consistently', () => {
    forAllSync(
      'local-link-clamp-and-broken-check',
      { seed: 6193, runs: 100 },
      (rng) => {
        const curDir1 = rng.word(3, 6);
        const curDir2 = rng.word(3, 6);
        const currentFilePath = `${curDir1}/${curDir2}/spec.md`;
        const upCount = rng.int(0, 6);
        const file = `${rng.word(3, 7)}.md`;
        const relPrefix = upCount === 0 ? './' : '../'.repeat(upCount);
        const slug = `Section%20${rng.word(3, 6)}`;
        const href = `${relPrefix}${rng.word(3, 6)}/${file}#${slug}`;
        const exists = rng.bool(0.5);
        return { currentFilePath, href, exists };
      },
      ({ currentFilePath, href, exists }) => {
        const parsed = parseLocalMarkdownLink(href, currentFilePath);
        assert.equal(parsed.isExternal, false);
        assert.equal(parsed.isMarkdown, true);
        assert.equal(parsed.targetPath.startsWith('/'), false);
        assert.equal(parsed.targetPath.startsWith('..'), false);
        assert.equal(parsed.targetPath.includes('/../'), false);

        const known = new Set<string>([
          currentFilePath,
          'other/unrelated.md',
          ...(exists ? [parsed.targetPath] : []),
        ]);
        const broken = findBrokenLocalLinkTarget(href, currentFilePath, known);
        if (exists) {
          assert.equal(broken, null);
        } else {
          assert.equal(broken, parsed.targetPath);
        }
      }
    );
  });

  it('keeps author prefixes idempotent and makes HTML comment export/import idempotent', async () => {
    await forAll(
      'html-export-import-idempotent',
      { seed: 6217, runs: 12 },
      (rng) => {
        const author = rng.word(3, 8);
        const topHeading = `Spec ${rng.word(3, 6)}`;
        const anchorWordNew = `tokn${rng.int(1000, 9999)}`;
        const anchorWordBase = `tokb${rng.int(1000, 9999)}`;
        const baseId = `c-base-${rng.int(100000, 999999)}`;
        const newId = `c-new-${rng.int(100000, 999999)}`;
        const replyText = `Please check </script><!-- ${rng.word(3, 7)}`;
        const existingCommentText = `Base question ${rng.word(3, 7)}`;
        const newCommentText = `New note on </script> ${rng.word(3, 7)}`;
        const md = [
          `# ${topHeading}`,
          '',
          `Intro paragraph mentions ${anchorWordNew} validation.`,
          '',
          `## Details`,
          '',
          `<!-- @comment[open] id="${baseId}" kind="text" quote="${anchorWordBase}": ${existingCommentText} -->`,
          '',
          `Details section discusses ${anchorWordBase} edge handling.`,
        ].join('\n');
        return { md, author, topHeading, anchorWordNew, baseId, newId, replyText, newCommentText };
      },
      async ({ md, author, topHeading, anchorWordNew, baseId, newId, replyText, newCommentText }) => {
        // formatAuthoredText is idempotent and reversible.
        const plain = `Message ${author} item`;
        const stamped = formatAuthoredText(plain, author);
        assert.equal(formatAuthoredText(stamped, author), stamped);
        assert.deepEqual(parseAuthoredText(stamped), { author, text: plain });

        const exported = await exportMarkdownToHtml({
          markdown: md,
          sourcePath: 'specs/demo.md',
          now: new Date('2026-12-10T10:00:00.000Z'),
        });
        const extracted = extractExportPayloadFromHtml(exported.html);
        assert.equal(extracted.ok, true);
        if (!extracted.ok) return;

        const payload = structuredClone(extracted.payload);
        assert.equal(payload.comments.length, 1);
        payload.comments[0].status = 'resolved';
        payload.comments[0].replies.push({ text: replyText, author });
        payload.comments.push({
          id: newId,
          status: 'open',
          text: newCommentText,
          author,
          replies: [],
          target: { kind: 'text', quote: anchorWordNew },
          anchorHeading: topHeading,
          anchorSnippet: `Intro paragraph mentions ${anchorWordNew} validation.`,
        });

        const plan1 = planHtmlCommentImport(md, payload);
        assert.equal(plan1.hasChanges, true);
        assert.equal(plan1.newComments.length, 1);
        assert.equal(plan1.updates.length, 1);

        const applied = applyHtmlCommentImport(md, plan1);
        const commentsAfter = extractDocumentComments(parseSpecBlocks(applied.markdown));
        assert.equal(commentsAfter.length, 2);
        assert.equal(commentsAfter.find((c) => c.id === baseId)?.status, 'resolved');
        assert.ok(commentsAfter.find((c) => c.id === newId));

        // Second import of identical reviewed HTML must be a strict no-op.
        const plan2 = planHtmlCommentImport(applied.markdown, payload);
        assert.equal(plan2.hasChanges, false);
        assert.equal(plan2.newComments.length, 0);
        assert.equal(plan2.updates.length, 0);
      }
    );
  });
});
