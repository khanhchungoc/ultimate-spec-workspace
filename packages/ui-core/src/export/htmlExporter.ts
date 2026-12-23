import DOMPurify from 'dompurify';
import { parseSpecBlocks, type SpecBlock } from '../markdown/parser.ts';
import {
  escapeHtml,
  parseYamlFrontmatter,
  renderBlockHtml,
  renderFrontmatterGridHtml,
} from '../markdown/renderer.ts';
import { createCommentId, extractDocumentComments, type SpecCommentItem } from '../markdown/comments.ts';
import {
  classifyDiagramEmbed,
  classifyDiagramFence,
  type DiagramDescriptor,
} from '../diagrams/diagramRouter.ts';
import {
  buildUltimateDiagramHtml,
  detectUltimateDiagram,
} from '../diagrams/ultimateDiagram/renderer.ts';
import { injectSandboxCsp, stampScriptNonce } from '../diagrams/htmlPreview.ts';
import { EXPORT_CHROME_CSS } from './exportStyles.ts';
import { buildExportViewerScript } from './exportViewerScript.ts';
import {
  computeDocFingerprint,
  escapeJsonForScriptTag,
  EXPORT_GENERATOR_ID,
  EXPORT_PAYLOAD_SCRIPT_ID,
  EXPORT_PAYLOAD_VERSION,
  extractBaseFileName,
  parseAuthoredText,
  type ExportedComment,
  type ExportedDocumentPayload,
} from './exportTypes.ts';

export interface ExportMarkdownOptions {
  markdown: string;
  /** Workspace-relative path of the Markdown file (e.g. "specs/checkout.md"). */
  sourcePath: string;
  /** Optional live CSS collected from Spec Browser stylesheets. */
  loadedCss?: string;
  /** Optional reader for embedded `.html` / `.mmd` / `.mermaid` diagram files. */
  readLinkedFile?: (relPath: string) => Promise<string | null>;
  /** Optional renderer for standard (non-Ultimate) Mermaid diagrams to sanitized SVG. */
  renderMermaidSvg?: (code: string) => Promise<string | null>;
  /** Optional resolver converting local relative image paths into `data:` URLs for offline viewing. */
  resolveImageDataUrl?: (rawSrc: string) => Promise<string | null>;
  /** Optional clock override for deterministic tests. */
  now?: Date;
}

export interface ExportMarkdownResult {
  html: string;
  suggestedFileName: string;
  payload: ExportedDocumentPayload;
  diagramCount: number;
  commentCount: number;
}

const VIEW_ONLY_IFRAME_CSS = `<style>
/* Hide editing/save controls inside view-only exported diagrams */
[data-sb-edit-only],
.ud-edit-btn,
.ud-save-btn,
#editBtn,
#saveBtn,
#btn-present,
#btn-save,
.toolbar-left,
.toolbar-right,
.dock-area,
#actionbar-layer,
.edge-bar,
button[title*="Edit" i],
button[title*="Save" i] {
  display: none !important;
}
</style>`;

const VIEW_ONLY_IFRAME_SCRIPT = `<script>
(function () {
  function lockPresentation() {
    var b = document.getElementById('btn-present');
    if (b && !document.body.classList.contains('presentation')) {
      try { b.click(); } catch (e) {}
    }
    if (document.body && !document.body.classList.contains('presentation')) {
      document.body.classList.add('presentation');
    }
    var toasts = document.querySelectorAll('.toast');
    for (var i = 0; i < toasts.length; i++) toasts[i].remove();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', lockPresentation);
  } else {
    lockPresentation();
  }
  window.addEventListener('load', lockPresentation);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }, true);
  window.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'sb-diagram-refit') {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', ctrlKey: true, bubbles: true }));
    }
  });
})();
</script>`;

function injectViewOnlyDiagramCss(diagramHtml: string): string {
  let out = diagramHtml;
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${VIEW_ONLY_IFRAME_CSS}</head>`);
  } else {
    out = `${VIEW_ONLY_IFRAME_CSS}${out}`;
  }
  // The last `</body>`: diagram scripts hold that text inside string literals.
  const bodyEnd = out.toLowerCase().lastIndexOf('</body>');
  out = bodyEnd < 0 ? out + VIEW_ONLY_IFRAME_SCRIPT : out.slice(0, bodyEnd) + VIEW_ONLY_IFRAME_SCRIPT + out.slice(bodyEnd);
  return out;
}

function escapeSrcdocAttr(html: string): string {
  return html
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
}

interface ExportScriptPolicy {
  /** Stamped on the viewer script and on every diagram script. */
  nonce: string;
  /** Source text of the diagrams' `onclick="..."`-style handlers; the CSP allows each by hash. */
  handlers: Set<string>;
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));

/** `srcdoc` frames inherit the page CSP, so each diagram script must be allowed by it. */
function allowDiagramScripts(html: string, policy: ExportScriptPolicy): string {
  if (typeof DOMParser !== 'undefined') {
    for (const el of new DOMParser().parseFromString(html, 'text/html').querySelectorAll('*')) {
      for (const attr of el.attributes) if (attr.name.startsWith('on')) policy.handlers.add(attr.value);
    }
  }
  return stampScriptNonce(html, policy.nonce);
}

async function buildExportCsp(policy: ExportScriptPolicy): Promise<string> {
  const hashes = await Promise.all(
    [...policy.handlers].map(async (source) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source.replace(/\r\n?/g, '\n')));
      return `'sha256-${toBase64(new Uint8Array(digest))}'`;
    })
  );
  const handlerSources = hashes.length ? ` 'unsafe-hashes' ${hashes.join(' ')}` : '';
  return [
    "default-src 'none'",
    `script-src 'nonce-${policy.nonce}'${handlerSources}`,
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: file: https: http:",
    "media-src 'self' data: blob: file: https: http:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/** DOMPurify's default address rule, plus `file:` links to this computer (never to a network host). */
const EXPORT_URI_RE =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|file:\/\/(?:localhost)?\/(?!\/)|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

/** Second layer over the renderer's own escaping. Without a DOM (unit tests) the CSP stands alone. */
function sanitizeExportBody(html: string): string {
  if (typeof window === 'undefined' || typeof DOMPurify.sanitize !== 'function') return html;
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['contenteditable', 'loading', 'spellcheck', 'target'],
    ALLOWED_URI_REGEXP: EXPORT_URI_RE,
  });
}

function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractDocumentTitle(blocks: readonly SpecBlock[], fallbackBaseName: string): string {
  for (const block of blocks) {
    if (block.type === 'heading' && block.depth === 1) {
      const text = block.raw.replace(/^#\s+/, '').trim();
      if (text) return text;
    }
    if (block.type === 'frontmatter') {
      const parsed = parseYamlFrontmatter(block.raw);
      const titleEntry = parsed.entries.find((e) => e.key.toLowerCase() === 'title');
      if (titleEntry && typeof titleEntry.text === 'string' && titleEntry.text.trim()) {
        return titleEntry.text.trim();
      }
    }
  }
  return fallbackBaseName;
}

function buildDiagramCardHtml(
  title: string,
  innerHtml: string,
  showSvgControls: boolean,
  showFullscreen = true
): string {
  const svgControls = showSvgControls
    ? `<button type="button" class="sb-exp-btn sb-exp-btn-sm" data-exp-zoom="out" aria-label="Zoom out">-</button>
        <button type="button" class="sb-exp-btn sb-exp-btn-sm" data-exp-zoom="reset" aria-label="Reset zoom">Reset</button>
        <button type="button" class="sb-exp-btn sb-exp-btn-sm" data-exp-zoom="in" aria-label="Zoom in">+</button>`
    : '';
  const fsControl = showFullscreen
    ? `<button type="button" class="sb-exp-btn sb-exp-btn-sm sb-exp-diagram-fs-btn" data-exp-fullscreen="toggle" aria-label="Toggle fullscreen" aria-pressed="false">Fullscreen</button>`
    : '';
  const controls =
    svgControls || fsControl
      ? `<div class="sb-exp-diagram-controls">${svgControls}${fsControl}</div>`
      : '';
  return `<div class="sb-exp-diagram-card">
    <div class="sb-exp-diagram-head">
      <span class="sb-exp-diagram-title">${escapeHtml(title)}</span>
      ${controls}
    </div>
    ${innerHtml}
  </div>`;
}

async function renderExportDiagramBlock(
  descriptor: DiagramDescriptor,
  options: ExportMarkdownOptions,
  policy: ExportScriptPolicy
): Promise<{ html: string; counted: boolean }> {
  if (descriptor.kind === 'drawio' || descriptor.kind === 'bpmn' || descriptor.kind === 'dmn') {
    const label = descriptor.kind.toUpperCase();
    return {
      counted: true,
      html: buildDiagramCardHtml(
        descriptor.title || `${label} diagram`,
        `<div class="sb-exp-diagram-fallback">${escapeHtml(label)} interactive export is not supported in this version. Open the spec in Spec Browser to inspect this diagram.</div>`,
        false
      ),
    };
  }

  if (descriptor.kind === 'html') {
    let rawHtml = descriptor.code ?? '';
    if (!rawHtml && descriptor.path && options.readLinkedFile) {
      rawHtml = (await options.readLinkedFile(descriptor.path)) ?? '';
    }
    if (!rawHtml.trim()) {
      return {
        counted: true,
        html: buildDiagramCardHtml(
          descriptor.title || descriptor.path || 'HTML diagram',
          `<div class="sb-exp-diagram-fallback">Linked HTML diagram could not be loaded: ${escapeHtml(descriptor.path || '')}</div>`,
          false
        ),
      };
    }
    const viewOnlyHtml = allowDiagramScripts(injectViewOnlyDiagramCss(injectSandboxCsp(rawHtml)), policy);
    return {
      counted: true,
      html: buildDiagramCardHtml(
        descriptor.title || 'HTML Diagram',
        `<div class="sb-exp-diagram-viewport">
          <iframe class="sb-exp-diagram-iframe" sandbox="allow-scripts" title="${escapeHtml(descriptor.title || 'HTML Diagram')}" srcdoc="${escapeSrcdocAttr(viewOnlyHtml)}"></iframe>
          <div class="sb-exp-diagram-shield" aria-hidden="true"><span>Click to interact</span></div>
        </div>`,
        false
      ),
    };
  }

  // Mermaid (fence or .mmd/.mermaid embed)
  let mermaidCode = descriptor.code ?? '';
  if (!mermaidCode && descriptor.path && options.readLinkedFile) {
    mermaidCode = (await options.readLinkedFile(descriptor.path)) ?? '';
  }
  if (!mermaidCode.trim()) {
    return {
      counted: true,
      html: buildDiagramCardHtml(
        descriptor.title || 'Mermaid Diagram',
        `<div class="sb-exp-diagram-fallback">Mermaid diagram source could not be loaded.</div>`,
        false
      ),
    };
  }

  const detected = detectUltimateDiagram(mermaidCode);
  if (detected.kind) {
    try {
      const built = await buildUltimateDiagramHtml(detected.kind, mermaidCode, {
        title: descriptor.title,
        theme: 'light',
      });
      const viewOnlyHtml = allowDiagramScripts(injectViewOnlyDiagramCss(injectSandboxCsp(built.html)), policy);
      return {
        counted: true,
        html: buildDiagramCardHtml(
          built.title || descriptor.title || 'Diagram',
          `<div class="sb-exp-diagram-viewport">
            <iframe class="sb-exp-diagram-iframe" sandbox="allow-scripts" title="${escapeHtml(built.title || 'Diagram')}" srcdoc="${escapeSrcdocAttr(viewOnlyHtml)}"></iframe>
            <div class="sb-exp-diagram-shield" aria-hidden="true"><span>Click to interact</span></div>
          </div>`,
          false
        ),
      };
    } catch {
      // Fall through to standard Mermaid SVG rendering below.
    }
  }

  if (options.renderMermaidSvg) {
    try {
      const svg = await options.renderMermaidSvg(mermaidCode);
      if (svg && svg.trim()) {
        return {
          counted: true,
          html: buildDiagramCardHtml(
            descriptor.title || 'Mermaid Diagram',
            `<div class="sb-exp-diagram-viewport">
              <div class="sb-exp-diagram-svg-stage">${svg}</div>
              <div class="sb-exp-diagram-shield" aria-hidden="true"><span>Click to pan &amp; zoom</span></div>
            </div>`,
            true
          ),
        };
      }
    } catch {
      // Fall back to formatted source block if Mermaid render fails.
    }
  }

  return {
    counted: true,
    html: buildDiagramCardHtml(
      descriptor.title || 'Mermaid Diagram',
      `<pre><code>${escapeHtml(mermaidCode)}</code></pre>`,
      false
    ),
  };
}

function rewriteWorkspaceLinks(html: string): string {
  return html.replace(/<a\b([^>]*?)\bhref="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/gi, (full, pre, href, post, inner) => {
    const trimmed = href.trim();
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('mailto:') ||
      trimmed.startsWith('#')
    ) {
      return full;
    }
    return `<span class="sb-exp-workspace-link" title="Workspace link (open in Spec Browser): ${escapeHtml(trimmed)}">${inner}</span>`;
  });
}

async function inlineLocalImages(
  html: string,
  resolveImageDataUrl?: (rawSrc: string) => Promise<string | null>
): Promise<string> {
  if (!resolveImageDataUrl) return html;
  const matches = [...html.matchAll(/<img\b[^>]*?\bsrc="([^"]+)"[^>]*>/gi)];
  if (matches.length === 0) return html;

  const replacements = new Map<string, string>();
  await Promise.all(
    matches.map(async (m) => {
      const rawSrc = m[1];
      if (
        !rawSrc ||
        rawSrc.startsWith('data:') ||
        rawSrc.startsWith('http://') ||
        rawSrc.startsWith('https://')
      ) {
        return;
      }
      if (replacements.has(rawSrc)) return;
      try {
        const dataUrl = await resolveImageDataUrl(rawSrc);
        if (dataUrl) replacements.set(rawSrc, dataUrl);
      } catch {
        // Leave original src if image cannot be resolved.
      }
    })
  );

  if (replacements.size === 0) return html;
  return html.replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/gi, (full, before, src, after) => {
    const next = replacements.get(src);
    return next ? `${before}${escapeHtml(next)}${after}` : full;
  });
}

function mapCommentsForExport(
  comments: readonly SpecCommentItem[],
  blockIdToExportIndex: ReadonlyMap<string, number>,
  blockIdToMeta: ReadonlyMap<string, { heading: string; snippet: string; type: string }>
): ExportedComment[] {
  return comments.map((c) => {
    const parsedBody = parseAuthoredText(c.text);
    const exportIdx = c.targetBlockId ? blockIdToExportIndex.get(c.targetBlockId) : undefined;
    const meta = c.targetBlockId ? blockIdToMeta.get(c.targetBlockId) : undefined;
    return {
      id: c.id || createCommentId(),
      status: c.status,
      text: parsedBody.text,
      author: parsedBody.author,
      replies: c.replies.map((r) => {
        const parsedReply = parseAuthoredText(r);
        return parsedReply.author
          ? { text: parsedReply.text, author: parsedReply.author }
          : { text: parsedReply.text };
      }),
      target: c.target,
      anchorBlockIndex: exportIdx,
      anchorHeading: meta?.heading || undefined,
      anchorSnippet: meta?.snippet || undefined,
      anchorBlockType: meta?.type || c.targetBlockType,
    };
  });
}

/** Collects readable CSS rules from the current browser document for 1:1 light-theme parity. */
export function collectLoadedDocumentCss(doc: Document): string {
  const parts: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        parts.push(rule.cssText);
      }
    } catch {
      // Cross-origin or inaccessible stylesheet; skip safely.
    }
  }
  return parts.join('\n');
}

export async function exportMarkdownToHtml(
  options: ExportMarkdownOptions
): Promise<ExportMarkdownResult> {
  const blocks = parseSpecBlocks(options.markdown);
  const existingComments = extractDocumentComments(blocks);
  const sourceFileName = extractBaseFileName(options.sourcePath);
  const docTitle = extractDocumentTitle(blocks, sourceFileName);

  const blockIdToExportIndex = new Map<string, number>();
  const blockIdToMeta = new Map<string, { heading: string; snippet: string; type: string }>();
  const renderedParts: string[] = [];

  const policy: ExportScriptPolicy = { nonce: toBase64(crypto.getRandomValues(new Uint8Array(16))), handlers: new Set() };
  let exportIdx = 0;
  let currentHeading = '';
  let diagramCount = 0;

  for (const block of blocks) {
    if (block.type === 'htmlComment') continue;
    if (block.type === 'heading') {
      currentHeading = block.raw.replace(/^#{1,6}\s+/, '').trim();
    }

    let innerHtml = '';
    let diagramDescriptor: DiagramDescriptor | null = block.diagram ?? null;
    if (!diagramDescriptor && block.type === 'htmlDiagram' && block.diagramPath) {
      diagramDescriptor = {
        kind: 'html',
        source: 'embed',
        title: block.diagramTitle || block.diagramPath,
        path: block.diagramPath,
      };
    } else if (!diagramDescriptor && block.type === 'code') {
      diagramDescriptor = classifyDiagramFence(block.lang, block.value ?? '');
    } else if (!diagramDescriptor && block.type === 'paragraph') {
      diagramDescriptor = classifyDiagramEmbed(block.raw);
    }

    if (diagramDescriptor) {
      const renderedDiagram = await renderExportDiagramBlock(diagramDescriptor, options, policy);
      innerHtml = renderedDiagram.html;
      if (renderedDiagram.counted) diagramCount += 1;
    } else if (block.type === 'frontmatter') {
      const parsedFm = parseYamlFrontmatter(block.raw);
      innerHtml = parsedFm.entries.length > 0 ? renderFrontmatterGridHtml(parsedFm.entries) : '';
    } else {
      innerHtml = renderBlockHtml(block);
    }

    if (!innerHtml.trim()) continue;
    innerHtml = rewriteWorkspaceLinks(innerHtml);
    innerHtml = await inlineLocalImages(innerHtml, options.resolveImageDataUrl);

    const snippet = stripHtmlTags(innerHtml).slice(0, 90);
    // Diagram cards are left alone: sanitising would remove their sandboxed frames.
    if (!diagramDescriptor) innerHtml = sanitizeExportBody(innerHtml);
    blockIdToExportIndex.set(block.id, exportIdx);
    blockIdToMeta.set(block.id, { heading: currentHeading, snippet, type: block.type });

    renderedParts.push(
      `<div class="sb-block sb-exp-block" data-exp-block-idx="${exportIdx}" data-exp-block-type="${escapeHtml(block.type)}" data-exp-heading="${escapeHtml(currentHeading)}">` +
        `<button type="button" class="sb-exp-block-add-btn" aria-label="Add comment to this block">+ Comment</button>` +
        `${innerHtml}` +
      `</div>`
    );
    exportIdx += 1;
  }

  const exportedComments = mapCommentsForExport(
    existingComments,
    blockIdToExportIndex,
    blockIdToMeta
  );

  const payload: ExportedDocumentPayload = {
    version: EXPORT_PAYLOAD_VERSION,
    generator: EXPORT_GENERATOR_ID,
    sourcePath: options.sourcePath.replace(/\\/g, '/'),
    sourceFileName,
    docTitle,
    docFingerprint: computeDocFingerprint(options.markdown),
    exportedAt: (options.now ?? new Date()).toISOString(),
    comments: exportedComments,
  };

  const payloadJson = escapeJsonForScriptTag(JSON.stringify(payload));
  const viewerScript = buildExportViewerScript();
  const safeLoadedCss = (options.loadedCss ?? '').replace(/<\/style>/gi, '<\\/style>');
  const safeChromeCss = EXPORT_CHROME_CSS.replace(/<\/style>/gi, '<\\/style>');

  const csp = await buildExportCsp(policy);

  const html = `<!doctype html>
<html lang="en" data-theme="light" data-theme-source="user" data-contrast="standard" data-font="inter" data-code-font="open-mono" data-font-size="medium">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(docTitle)} — Spec Review</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" />
  <style>${safeLoadedCss}\n${safeChromeCss}</style>
</head>
<body>
  <header class="sb-exp-topbar">
    <div class="sb-exp-topbar-left">
      <span class="sb-exp-badge">View only</span>
      <h1 class="sb-exp-doc-title">${escapeHtml(docTitle)}</h1>
    </div>
    <div class="sb-exp-topbar-actions">
      <button type="button" class="sb-exp-btn" id="sb-exp-toggle-comments" aria-expanded="true">
        Comments (<span id="sb-exp-comment-count">${exportedComments.filter((c) => c.status !== 'resolved').length}</span>)
      </button>
      <button type="button" class="sb-exp-btn is-primary" id="sb-exp-save-btn">Save</button>
    </div>
  </header>

  <div class="sb-exp-shell" id="sb-exp-shell">
    <main class="sb-exp-main">
      <article class="sb-doc sb-exp-article" id="sb-exp-article">
        ${renderedParts.join('\n        ')}
      </article>
    </main>
    <aside class="sb-exp-sidebar" aria-label="Review comments">
      <div class="sb-exp-sidebar-head">
        <span>Comments</span>
      </div>
      <div class="sb-exp-sidebar-body" id="sb-exp-sidebar-body"></div>
    </aside>
  </div>

  <button type="button" class="sb-exp-selection-pop" id="sb-exp-selection-pop" hidden>Comment</button>

  <div class="sb-exp-table-pop" id="sb-exp-table-pop" role="toolbar" aria-label="Table comment actions" hidden>
    <button type="button" data-exp-table-comment="cell">Comment cell</button>
    <button type="button" data-exp-table-comment="row">Comment row</button>
  </div>

  <dialog class="sb-exp-dialog" id="sb-exp-save-dialog" aria-labelledby="sb-exp-save-title">
    <form method="dialog" class="sb-exp-dialog-body" id="sb-exp-save-form">
      <h1 class="sb-exp-dialog-title" id="sb-exp-save-title">Save review copy</h1>
      <p class="sb-exp-dialog-hint">Enter your name to stamp your comments and download a new HTML file.</p>
      <div class="sb-exp-field">
        <label for="sb-exp-reviewer-name">Your name</label>
        <input id="sb-exp-reviewer-name" type="text" autocomplete="name" placeholder="e.g. Alex" aria-describedby="sb-exp-name-error sb-exp-filename-hint" autofocus />
        <p class="sb-exp-field-error" id="sb-exp-name-error" role="alert"></p>
      </div>
      <p class="sb-exp-dialog-hint" id="sb-exp-filename-hint">File: <code id="sb-exp-filename-preview"></code></p>
      <div class="sb-exp-dialog-actions">
        <button type="submit" value="cancel" class="sb-exp-btn">Cancel</button>
        <button type="submit" value="save" class="sb-exp-btn is-primary">Save HTML</button>
      </div>
    </form>
  </dialog>

  <div class="sb-exp-toast" id="sb-exp-toast" role="status" aria-live="polite" hidden></div>

  <script id="${EXPORT_PAYLOAD_SCRIPT_ID}" type="application/json">${payloadJson}</script>
  <script nonce="${policy.nonce}">${viewerScript}</script>
</body>
</html>`;

  return {
    html,
    suggestedFileName: `${sourceFileName}.html`,
    payload,
    diagramCount,
    commentCount: exportedComments.length,
  };
}
