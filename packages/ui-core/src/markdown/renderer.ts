import DOMPurify from 'dompurify';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { isRenderableHtmlBlock, normalizeListIndentationForParsing, parseSpecBlocks, parseTableAstNode, type LinkDefinitions, type SpecBlock } from './parser.ts';
import { parseTableConfigComment, renderTableCellHtml } from './tableCells.ts';
import { parseCommentBlockRaw } from './comments.ts';
import { CALLOUT_ICON, iconSvg } from '../ui/icons.ts';
import { highlightCode } from './codeHighlight.ts';
import { gherkinLinesHtml, isGherkinBlock } from './gherkin.ts';
import { slugifyHeading } from './linkSlicer.ts';
import { isYamlBlockScalarHeader, parseDateValue } from './frontmatter.ts';

const listMarkdownParser = unified().use(remarkParse).use(remarkGfm);

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ALLOWED_LINK_SCHEMES = new Set(['https', 'http', 'mailto', 'tel']);
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)(?:;[^,]*)?,/i;

/**
 * True for local `file:///` (or `file://localhost/`) URIs with a non-empty file path.
 * Rejects remote UNC hosts (`file://server/share/...`, `file:////server/share/...`).
 */
export function isSafeLocalFileUrl(url: string): boolean {
  const cleaned = url.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!/^file:\/\//i.test(cleaned)) return false;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'file:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== '' && host !== 'localhost') return false;
    if (parsed.pathname.startsWith('//') || parsed.pathname.length <= 1) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Sanitizes a link href: allows `https:`, `http:`, `mailto:`, `tel:`, safe local
 * `file:///` paths, or relative/fragment paths (no scheme before the first `/`, `?`, or `#`).
 * Rejects protocol-relative URLs (`//...`) and dangerous schemes (`javascript:`, `vbscript:`, `data:`, remote `file://host/...`) with `#`.
 */
export function sanitizeLinkHref(url: string): string {
  const cleaned = url.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!cleaned || /^[/\\]{2}/.test(cleaned)) return '#';
  const beforeSep = cleaned.split(/[/?#]/, 1)[0];
  const colonIdx = beforeSep.indexOf(':');
  if (colonIdx !== -1) {
    const scheme = beforeSep.slice(0, colonIdx).trim().toLowerCase();
    if (scheme === 'file') {
      return isSafeLocalFileUrl(cleaned) ? cleaned : '#';
    }
    if (!ALLOWED_LINK_SCHEMES.has(scheme)) {
      return '#';
    }
  }
  return cleaned;
}

/**
 * Sanitizes an image src: allows `https:`, `http:`, safe raster `data:image/*`
 * (excluding `image/svg+xml`), or relative paths. Rejects protocol-relative URLs and unsafe schemes with `''`.
 */
export function sanitizeImageSrc(url: string): string {
  const cleaned = url.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!cleaned || /^[/\\]{2}/.test(cleaned)) return '';
  const beforeSep = cleaned.split(/[/?#]/, 1)[0];
  const colonIdx = beforeSep.indexOf(':');
  if (colonIdx !== -1) {
    const scheme = beforeSep.slice(0, colonIdx).trim().toLowerCase();
    if (scheme === 'https' || scheme === 'http') {
      return cleaned;
    }
    if (scheme === 'data' && SAFE_DATA_IMAGE_RE.test(cleaned)) {
      return cleaned;
    }
    return '';
  }
  return cleaned;
}

const ALLOWED_RENDERABLE_TAGS = [
  'img', 'picture', 'figure', 'figcaption', 'video', 'audio', 'source',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'hr', 'br', 'kbd', 'sub', 'sup', 'mark', 'del', 'ins', 'a',
  'strong', 'em', 'b', 'i', 'u', 's', 'details', 'summary',
];
const ALLOWED_RENDERABLE_TAG_SET = new Set(ALLOWED_RENDERABLE_TAGS);
const ALLOWED_RENDERABLE_ATTRS = [
  'src', 'href', 'alt', 'title', 'width', 'height', 'colspan', 'rowspan',
  'align', 'start', 'type', 'controls', 'open', 'class',
];
const ALLOWED_RENDERABLE_ATTR_SET = new Set(ALLOWED_RENDERABLE_ATTRS);
const FORBIDDEN_CONTAINER_RE =
  /<(script|style|iframe|object|embed|svg|math|textarea|title|noembed|xmp|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;

function decodeHtmlAttrEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, body: string) => {
    const lower = body.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower === 'colon') return ':';
    if (lower === 'tab') return '\t';
    if (lower === 'newline') return '\n';
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    }
    return m;
  });
}

function sanitizeAllowedTagAttributes(attrSlice: string): string {
  const parts: string[] = [];
  let i = 0;
  const n = attrSlice.length;
  while (i < n) {
    while (i < n && /[\s/]/.test(attrSlice[i])) i++;
    if (i >= n) break;
    const nameStart = i;
    while (i < n && !/[\s=/>]/.test(attrSlice[i])) i++;
    const rawName = attrSlice.slice(nameStart, i);
    const name = rawName.toLowerCase();
    while (i < n && /\s/.test(attrSlice[i])) i++;
    let hasValue = false;
    let rawVal = '';
    if (i < n && attrSlice[i] === '=') {
      hasValue = true;
      i++;
      while (i < n && /\s/.test(attrSlice[i])) i++;
      if (i < n && (attrSlice[i] === '"' || attrSlice[i] === "'")) {
        const q = attrSlice[i++];
        const valStart = i;
        while (i < n && attrSlice[i] !== q) i++;
        rawVal = attrSlice.slice(valStart, i);
        if (i < n && attrSlice[i] === q) i++;
      } else {
        const valStart = i;
        while (i < n && !/[\s>]/.test(attrSlice[i])) i++;
        rawVal = attrSlice.slice(valStart, i);
      }
    }
    if (!name || (!ALLOWED_RENDERABLE_ATTR_SET.has(name) && !/^aria-[a-z-]+$/.test(name))) {
      continue;
    }
    const decoded = decodeHtmlAttrEntities(rawVal);
    if (name === 'href') {
      parts.push(`href="${escapeHtml(sanitizeLinkHref(decoded))}"`);
    } else if (name === 'src') {
      const safeSrc = sanitizeImageSrc(decoded);
      if (safeSrc) parts.push(`src="${escapeHtml(safeSrc)}"`);
    } else if (!hasValue) {
      parts.push(name);
    } else {
      parts.push(`${name}="${escapeHtml(decoded)}"`);
    }
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

function filterAllowlistedHtml(html: string): string {
  let clean = html.replace(/<!--[\s\S]*?-->/g, '');
  let prev = '';
  for (let pass = 0; pass < 6 && clean !== prev; pass++) {
    prev = clean;
    clean = clean.replace(FORBIDDEN_CONTAINER_RE, '');
  }
  return clean.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?=[\s/>])[^<>]*)>/g, (_m, slash: string, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_RENDERABLE_TAG_SET.has(tag)) return '';
    if (slash) return `</${tag}>`;
    const selfClose = /\/\s*$/.test(attrs);
    const attrBody = selfClose ? attrs.replace(/\/\s*$/, '') : attrs;
    const safeAttrs = sanitizeAllowedTagAttributes(attrBody);
    return `<${tag}${safeAttrs}${selfClose ? ' /' : ''}>`;
  });
}

/** Sanitizes renderable HTML snippets while preserving feature tags such as `<u>`, `<br>`, `<img>`, and `<details>`. */
export function sanitizeRenderableHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  let intermediate = rawHtml;
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    intermediate = DOMPurify.sanitize(rawHtml, {
      ALLOWED_TAGS: ALLOWED_RENDERABLE_TAGS,
      ALLOWED_ATTR: ALLOWED_RENDERABLE_ATTRS,
      ALLOW_ARIA_ATTR: true,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: true,
    });
  }
  return filterAllowlistedHtml(intermediate);
}

/** Single source for every fenced/code-file block: `<pre class="spec-code">` with syntax colors when the language is known. */
export function renderCodeBlockHtml(code: string, lang: string | null | undefined): string {
  if (isGherkinBlock(code, lang)) {
    return `<pre class="spec-code spec-gherkin" data-lang="${escapeHtml(lang ?? '')}"><code>${gherkinLinesHtml(code)}</code></pre>`;
  }
  const highlighted = highlightCode(code, lang);
  const langAttr = escapeHtml(lang ?? '');
  const cls = highlighted ? ' class="hljs"' : '';
  return `<pre class="spec-code" data-lang="${langAttr}"><code${cls}>${highlighted ?? escapeHtml(code)}</code></pre>`;
}

export function renderInlineMarkdown(
  text: string,
  allowLineBreakTag = false,
  linkDefinitions?: LinkDefinitions
): string {
  const codeSpans: string[] = [];
  let out = escapeHtml(text);
  // CommonMark code spans: a backtick run closes only on a run of the same length (`` `a` `` keeps inner backticks).
  out = out.replace(/(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks: string, raw: string) => {
    const inner = /^ [\s\S]* $/.test(raw) && raw.trim() ? raw.slice(1, -1) : raw;
    const idx = codeSpans.push(`<code>${inner}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  if (allowLineBreakTag) {
    out = out.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  }
  out = out.replace(/&lt;u&gt;/gi, '<u>').replace(/&lt;\/u&gt;/gi, '</u>');
  // Safe inline <img> tags (e.g. `<img src="diagram-snippets/start-event.png" alt="..." width="560">`)
  // Stored in codeSpans placeholders so *, ~, [] regexes do not mutate URLs or attributes.
  out = out.replace(/&lt;img\s+((?:(?!&lt;|&gt;)[\s\S])+?)\s*\/?&gt;/gi, (full, rawAttrs: string) => {
    const decodeAttr = (v: string) =>
      v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    const getAttr = (name: string): string => {
      const m = new RegExp(
        `(?:^|\\s)${name}\\s*=\\s*(?:&quot;([\\s\\S]*?)&quot;|&#39;([\\s\\S]*?)&#39;|([^\\s&]+))`,
        'i'
      ).exec(rawAttrs);
      if (!m) return '';
      return decodeAttr(m[1] ?? m[2] ?? m[3] ?? '').trim();
    };
    const rawSrc = getAttr('src');
    const safeSrc = sanitizeImageSrc(rawSrc);
    if (!safeSrc) return full;
    const alt = getAttr('alt');
    const title = getAttr('title');
    const rawWidth = getAttr('width');
    const rawHeight = getAttr('height');
    const width = /^\d{1,5}%?$/.test(rawWidth) ? rawWidth : '';
    const height = /^\d{1,5}%?$/.test(rawHeight) ? rawHeight : '';
    const escapedSrc = escapeHtml(safeSrc);
    const attrs = [
      `src="${escapedSrc}"`,
      `alt="${escapeHtml(alt)}"`,
      ...(title ? [`title="${escapeHtml(title)}"`] : []),
      ...(width ? [`width="${width}"`] : []),
      ...(height ? [`height="${height}"`] : []),
      `class="spec-inline-img"`,
      `loading="lazy"`,
      `data-raw-src="${escapedSrc}"`,
      `data-img-html="1"`,
    ];
    const idx = codeSpans.push(`<img ${attrs.join(' ')} />`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  // Autolinks: <https://...>, <http://...>, <mailto:...> (stored as placeholders so *, ~, [] don't mutate URLs)
  out = out.replace(/&lt;((?:https?:\/\/|mailto:)(?:(?!&lt;|&gt;)\S)+)&gt;/gi, (_m, rawHref: string) => {
    const safeHref = escapeHtml(sanitizeLinkHref(rawHref.replace(/&amp;/g, '&')));
    const idx = codeSpans.push(`<a href="${safeHref}" data-spec-link="true">${rawHref}</a>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, rawSrc: string) => {
    const safeSrc = sanitizeImageSrc(rawSrc);
    return safeSrc ? `<img src="${safeSrc}" alt="${alt}" class="spec-inline-img" />` : alt;
  });
  if (linkDefinitions) {
    out = out.replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, (full, alt: string, rawRef: string) => {
      const key = (rawRef || alt).trim().toLowerCase();
      const def = Object.hasOwn(linkDefinitions, key) ? linkDefinitions[key] : undefined;
      if (!def) return full;
      const safeSrc = escapeHtml(sanitizeImageSrc(def.url));
      return safeSrc ? `<img src="${safeSrc}" alt="${alt}" class="spec-inline-img" />` : alt;
    });
  }
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, rawHref: string) => {
    const safeHref = sanitizeLinkHref(rawHref);
    return `<a href="${safeHref}" data-spec-link="true">${label}</a>`;
  });
  if (linkDefinitions) {
    const lookupRef = (rawKey: string) => {
      const stripped = rawKey.replace(/\u0000CODE\d+\u0000/g, '').trim().toLowerCase();
      if (Object.hasOwn(linkDefinitions, stripped)) return linkDefinitions[stripped];
      const raw = rawKey.trim().toLowerCase();
      return Object.hasOwn(linkDefinitions, raw) ? linkDefinitions[raw] : undefined;
    };
    out = out.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (full, label: string, rawRef: string) => {
      const def = lookupRef(rawRef || label);
      if (!def) return full;
      const safeHref = escapeHtml(sanitizeLinkHref(def.url));
      const titleAttr = def.title ? ` title="${escapeHtml(def.title)}"` : '';
      return `<a href="${safeHref}"${titleAttr} data-spec-link="true">${label}</a>`;
    });
    out = out.replace(/\[([^\]]+)\](?![(\[])/g, (full, rawRef: string) => {
      const def = lookupRef(rawRef);
      if (!def) return full;
      const safeHref = escapeHtml(sanitizeLinkHref(def.url));
      const titleAttr = def.title ? ` title="${escapeHtml(def.title)}"` : '';
      return `<a href="${safeHref}"${titleAttr} data-spec-link="true">${rawRef}</a>`;
    });
  }
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx: string) => codeSpans[Number(idx)] ?? '');
  return out;
}

function renderHeading(block: SpecBlock): string {
  const depth = Math.min(6, Math.max(1, block.depth ?? 1));
  const text = block.raw.replace(/^#{1,6}\s+/, '');
  const slug = slugifyHeading(text);
  const collapseBtn = `<button class="sb-collapse-btn" type="button" aria-expanded="true" aria-label="Collapse or expand section" title="Collapse/Expand section">${iconSvg('chevron-down', 14)}</button>`;
  const copyBtn = `<button class="sb-heading-copy-btn" type="button" data-heading-slug="${escapeHtml(slug)}" aria-label="Copy link to section" title="Copy link to section">${iconSvg('link', 13)}</button>`;
  return `<div class="sb-heading-row">${collapseBtn}<h${depth} class="spec-h${depth}">${renderInlineMarkdown(text, false, block.linkDefinitions)}</h${depth}>${copyBtn}</div>`;
}

function renderBlockquote(block: SpecBlock): string {
  const lines = block.raw.split(/\r?\n/).map((l) => l.replace(/^>\s?/, ''));
  const firstLine = lines[0] ?? '';

  let kind: string | null = null;
  let alertStyle: 'gh' | 'inline' = 'gh';
  let bodyLines: string[] = [];

  const ghAlertMatch = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s*<br\s*\/?>\s*(.*))?$/i);
  const inlineAlertMatch = firstLine.match(/^(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\s*<br\s*\/?>\s*(.*)$/i);

  if (ghAlertMatch) {
    kind = ghAlertMatch[1].toUpperCase();
    alertStyle = 'gh';
    const rest = ghAlertMatch[2]?.trim();
    bodyLines = rest ? [rest, ...lines.slice(1)] : lines.slice(1);
  } else if (inlineAlertMatch) {
    kind = inlineAlertMatch[1].toUpperCase();
    alertStyle = 'inline';
    const rest = inlineAlertMatch[2]?.trim();
    bodyLines = rest ? [rest, ...lines.slice(1)] : lines.slice(1);
  }

  if (kind) {
    const body = bodyLines.map((l) => renderInlineMarkdown(l, true, block.linkDefinitions)).join('<br>');
    const icon = CALLOUT_ICON[kind as keyof typeof CALLOUT_ICON] ?? 'info';
    // The title holds the icon; its label stays for screen readers and the serializer fallback.
    return `<div class="spec-alert spec-alert-${kind.toLowerCase()}" data-alert-kind="${kind}" data-alert-style="${alertStyle}"><div class="spec-alert-title" contenteditable="false"><span class="spec-alert-icon" aria-hidden="true">${iconSvg(icon, 18)}</span><span class="spec-alert-label">${kind.charAt(0)}${kind.slice(1).toLowerCase()}</span></div><div class="spec-alert-body">${body}</div></div>`;
  }

  return `<blockquote>${lines.map((l) => renderInlineMarkdown(l, false, block.linkDefinitions)).join('<br>')}</blockquote>`;
}

function renderListParagraphInline(rawSlice: string, linkDefinitions?: LinkDefinitions): string {
  const hardLines = rawSlice.split(/(?: {2,}|\\)\n[ \t]*/);
  return hardLines
    .map((part) => renderInlineMarkdown(part.replace(/\n[ \t]*/g, ' '), false, linkDefinitions))
    .join('<br>');
}

function getAstSlice(source: string, node: any): string {
  const start = node?.position?.start?.offset;
  const end = node?.position?.end?.offset;
  if (typeof start === 'number' && typeof end === 'number' && start >= 0 && end >= start) {
    return source.slice(start, end);
  }
  return '';
}

function renderListNode(
  listNode: any,
  parseSource: string,
  rawLines: string[],
  linkDefinitions?: LinkDefinitions,
  blockStartLine = 1
): string {
  const isOrdered = Boolean(listNode.ordered);
  const tag = isOrdered ? 'ol' : 'ul';
  const startAttr =
    isOrdered && typeof listNode.start === 'number' && listNode.start !== 1
      ? ` start="${listNode.start}"`
      : '';

  const itemBulletAt = (item: any): string | undefined => {
    const lineNum = item?.position?.start?.line;
    if (typeof lineNum !== 'number' || lineNum < 1) return undefined;
    const rawLine = rawLines[lineNum - 1] ?? '';
    return rawLine.match(/^\s*([-*+])\s+/)?.[1];
  };
  const itemDelimiterAt = (item: any): '.' | ')' | undefined => {
    const lineNum = item?.position?.start?.line;
    if (typeof lineNum !== 'number' || lineNum < 1) return undefined;
    const rawLine = rawLines[lineNum - 1] ?? '';
    const d = rawLine.match(/^\s*\d+([.)])\s+/)?.[1];
    return d === ')' ? ')' : d === '.' ? '.' : undefined;
  };

  const listItems = Array.isArray(listNode.children) ? listNode.children : [];
  const firstBullet = !isOrdered && listItems.length > 0 ? itemBulletAt(listItems[0]) : undefined;
  const listBullet = !isOrdered && firstBullet ? firstBullet : '-';
  const firstDelim = isOrdered && listItems.length > 0 ? itemDelimiterAt(listItems[0]) : undefined;
  const olAttr = isOrdered && firstDelim === ')' ? ` data-delimiter=")"` : '';
  const ulAttr = !isOrdered && (listBullet === '*' || listBullet === '+') ? ` data-bullet="${listBullet}"` : olAttr;

  const itemsHtml = listItems
    .map((item: any) => {
      const itemBullet = !isOrdered ? itemBulletAt(item) : undefined;
      const itemAttr =
        !isOrdered && itemBullet && itemBullet !== listBullet ? ` data-bullet="${itemBullet}"` : '';
      const isTask = typeof item.checked === 'boolean';
      // Clickable checkbox: data-task-line is the item's line inside the block (1-based),
      // so a click toggles exactly that `[ ]` / `[x]` in the source.
      const taskLine = item?.position?.start?.line;
      const checkedAttr = `${item.checked ? 'checked ' : ''}class="spec-task-check" aria-label="Done"${
        typeof taskLine === 'number' ? ` data-task-line="${taskLine}"` : ''
      }`;
      const children = Array.isArray(item.children) ? item.children : [];

      let renderedPrimaryInline = false;
      const parts: string[] = [];

      for (const child of children) {
        if (child.type === 'paragraph') {
          let paragraphSlice = getAstSlice(parseSource, child);
          // The checkbox is drawn separately; drop the `[x]` marker when the slice still carries it.
          if (isTask && !renderedPrimaryInline) paragraphSlice = paragraphSlice.replace(/^\[[ xX]\][ \t]*/, '');
          const inlineHtml = renderListParagraphInline(paragraphSlice, linkDefinitions);
          if (!renderedPrimaryInline) {
            renderedPrimaryInline = true;
            if (isTask) {
              parts.push(
                `<span class="spec-task-row"><input type="checkbox" ${checkedAttr} /> <span>${inlineHtml}</span></span>`
              );
            } else {
              parts.push(inlineHtml);
            }
          } else {
            parts.push(`<p>${inlineHtml}</p>`);
          }
        } else if (child.type === 'list') {
          parts.push(renderListNode(child, parseSource, rawLines, linkDefinitions, blockStartLine));
        } else if (child.type === 'table') {
          const parsedTable = parseTableAstNode(child, rawLines);
          const childStartLine = blockStartLine + ((child.position?.start?.line ?? 1) - 1);
          parts.push(
            renderTable({
              id: `list-table-${childStartLine}`,
              type: 'table',
              startLine: childStartLine,
              endLine: childStartLine,
              raw: getAstSlice(parseSource, child),
              table: {
                headers: parsedTable.headers,
                alignments: parsedTable.alignments,
                rows: parsedTable.rows,
                freezeCols: 1,
              },
              linkDefinitions,
            })
          );
        } else if (child.type === 'code') {
          parts.push(renderCodeBlockHtml(child.value ?? '', child.lang));
        } else if (child.type === 'blockquote') {
          const quoteLines = getAstSlice(parseSource, child)
            .split(/\r?\n/)
            .map((l) => l.replace(/^\s*>\s?/, ''));
          parts.push(`<blockquote>${quoteLines.map((l) => renderInlineMarkdown(l, false, linkDefinitions)).join('<br>')}</blockquote>`);
        } else if (child.type === 'thematicBreak') {
          parts.push('<hr />');
        } else if (child.type === 'heading') {
          const depth = Math.min(6, Math.max(1, child.depth ?? 1));
          const headingText = getAstSlice(parseSource, child)
            .replace(/^#{1,6}\s+/, '')
            .replace(/\s+#+\s*$/, '');
          parts.push(`<h${depth}>${renderInlineMarkdown(headingText, false, linkDefinitions)}</h${depth}>`);
        } else if (child.type === 'html') {
          const rawHtml = getAstSlice(parseSource, child);
          if (isRenderableHtmlBlock(rawHtml)) parts.push(sanitizeRenderableHtml(rawHtml));
        } else if (child.type === 'definition') {
          // Link definitions are resolved via linkDefinitions and not rendered as visible text.
        } else {
          const rawChild = getAstSlice(parseSource, child);
          if (rawChild) parts.push(renderInlineMarkdown(rawChild, false, linkDefinitions));
        }
      }

      if (isTask && !renderedPrimaryInline) {
        parts.unshift(
          `<span class="spec-task-row"><input type="checkbox" ${checkedAttr} /> <span></span></span>`
        );
      }

      const clsAttr = isTask ? ' class="spec-task"' : '';
      return `<li${clsAttr}${itemAttr}>${parts.join('')}</li>`;
    })
    .join('');

  return `<${tag}${startAttr}${ulAttr}>${itemsHtml}</${tag}>`;
}

function renderList(block: SpecBlock): string {
  const rawNormalized = block.raw.replace(/\r\n/g, '\n');
  const rawLines = rawNormalized.split('\n');
  const parseSource = normalizeListIndentationForParsing(rawNormalized);
  const tree = listMarkdownParser.parse(parseSource) as any;
  const listNodes = (tree.children ?? []).filter((n: any) => n.type === 'list');
  if (listNodes.length > 0) {
    return listNodes.map((node: any) => renderListNode(node, parseSource, rawLines, block.linkDefinitions, block.startLine)).join('');
  }
  return `<ul><li>${renderInlineMarkdown(block.raw, false, block.linkDefinitions)}</li></ul>`;
}

function renderTable(block: SpecBlock): string {
  const t = block.table;
  if (!t) return '';
  const hasWidths = Boolean(t.colWidths?.length);
  const colgroupHtml = hasWidths
    ? `<colgroup>${t.headers
        .map((_, i) => {
          const w = t.colWidths?.[i];
          return w && w > 0 ? `<col style="width:${w}px;min-width:${w}px;">` : '<col>';
        })
        .join('')}</colgroup>`
    : '';
  const ths = t.headers
    .map((h, i) => {
      const cls = i < t.freezeCols ? ` class="freeze-col" data-freeze-idx="${i}"` : '';
      const w = t.colWidths?.[i];
      const style = w && w > 0 ? ` style="width:${w}px;min-width:${w}px;"` : '';
      return `<th${cls}${style}>${renderTableCellHtml(h, (cell) => renderInlineMarkdown(cell, false, block.linkDefinitions))}</th>`;
    })
    .join('');

  const trs = t.rows
    .map((row, rowIdx) => {
      const lineNum = block.startLine + 2 + rowIdx;
      const tds = t.headers
        .map((_, i) => {
          const cls = i < t.freezeCols ? ` class="freeze-col" data-freeze-idx="${i}"` : '';
          return `<td${cls}>${renderTableCellHtml(row[i] ?? '', (cell) => renderInlineMarkdown(cell, false, block.linkDefinitions))}</td>`;
        })
        .join('');
      return `<tr data-line="${lineNum}">${tds}</tr>`;
    })
    .join('');

  // Clamp at render time only; an out-of-range freeze value in the file is never rewritten.
  const freezeRows = Math.max(1, Math.min(t.freezeRows ?? 1, t.rows.length + 1));
  const freezeColsClamped = Math.max(1, Math.min(t.freezeCols, t.headers.length));
  const totalWidth = hasWidths
    ? t.headers.reduce((sum, _, i) => {
        const w = t.colWidths?.[i];
        return sum + (w && w > 0 ? w : 140);
      }, 0)
    : 0;
  const tableStyle = hasWidths ? ` style="table-layout:fixed;width:${totalWidth}px;"` : '';
  return `<div class="spec-table-wrap" data-freeze-cols="${freezeColsClamped}" data-freeze-rows="${freezeRows}" tabindex="0" role="region" aria-label="Specification table"><table${tableStyle}>${colgroupHtml}<thead><tr data-line="${block.startLine}">${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

function renderParagraph(block: SpecBlock): string {
  if (block.isLinkDefinition) return '';
  const trimmed = block.raw.trim();
  const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)\r\n]+)\)$/);
  if (imgMatch) {
    const alt = imgMatch[1].trim();
    const safeSrc = sanitizeImageSrc(imgMatch[2].trim());
    const escapedAlt = escapeHtml(alt);
    if (!safeSrc) {
      return `<p>${escapedAlt}</p>`;
    }
    const src = escapeHtml(safeSrc);
    const caption = alt ? `<figcaption class="spec-image-caption">${escapedAlt}</figcaption>` : '';
    return `<figure class="spec-image-figure"><img src="${src}" alt="${escapedAlt}" class="spec-inline-img" loading="lazy" />${caption}</figure>`;
  }
  return `<p>${renderInlineMarkdown(block.raw, false, block.linkDefinitions)}</p>`;
}

function formatCommentPillLabel(raw: string): string {
  const tableCfg = parseTableConfigComment(raw);
  if (tableCfg) {
    const parts: string[] = [];
    if (tableCfg.freezeCols !== undefined) parts.push(`freeze=${tableCfg.freezeCols}`);
    if (tableCfg.freezeRows !== undefined) parts.push(`rows=${tableCfg.freezeRows}`);
    if (tableCfg.colWidths?.length) parts.push(`widths=${tableCfg.colWidths.join(',')}`);
    return parts.length > 0 ? `Table config: ${parts.join(' ')}` : 'Table config';
  }
  if (/table-config:/i.test(raw)) {
    return 'Table config';
  }
  const parsedComment = parseCommentBlockRaw(raw);
  if (parsedComment) {
    const status = parsedComment.status === 'resolved' ? 'Resolved' : 'Comment';
    const body = parsedComment.text.replace(/\s+/g, ' ').trim();
    return body ? `${status}: ${body}` : status;
  }
  return /^\s*<!--/.test(raw) ? 'Comment' : 'HTML';
}

export interface FrontmatterEntry {
  key: string;
  items?: string[];
  text?: string;
  multiline?: boolean;
}

export interface ParsedFrontmatter {
  entries: FrontmatterEntry[];
  isPurePairs: boolean;
}

function unquoteYamlScalar(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1);
  }
  return s;
}

/** Splits `a, "b, c", d` at commas that are outside quotes, and removes the quotes. */
export function splitInlineList(inner: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.map((part) => unquoteYamlScalar(part)).filter(Boolean);
}

export function parseYamlFrontmatter(yaml: string): ParsedFrontmatter {
  const lines = yaml.replace(/\r\n/g, '\n').split('\n');
  const entries: FrontmatterEntry[] = [];
  let hasNonPairLine = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;

    const match = line.match(/^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:(?:\s+(.*))?$/);
    if (!match) {
      hasNonPairLine = true;
      continue;
    }

    const key = unquoteYamlScalar(match[1]);
    const rest = (match[2] ?? '').trim();
    const isBlockScalar = isYamlBlockScalarHeader(rest);

    if (rest && !isBlockScalar) {
      if (rest.startsWith('[') && rest.endsWith(']')) {
        entries.push({ key, items: splitInlineList(rest.slice(1, -1)) });
      } else {
        entries.push({ key, text: unquoteYamlScalar(rest) });
      }
      continue;
    }

    const childLines: string[] = [];
    while (i + 1 < lines.length) {
      const next = lines[i + 1];
      if (!next.trim()) {
        childLines.push('');
        i++;
        continue;
      }
      if (/^(?:\s+|-\s+)/.test(next)) {
        childLines.push(next);
        i++;
        continue;
      }
      break;
    }

    const nonEmpty = childLines.filter((l) => l.trim() !== '');
    if (!isBlockScalar && nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*-\s+/.test(l))) {
      const items = nonEmpty.map((l) => unquoteYamlScalar(l.replace(/^\s*-\s+/, '')));
      entries.push({ key, items });
    } else if (nonEmpty.length > 0) {
      const minIndent = Math.min(...nonEmpty.map((l) => l.match(/^(\s*)/)?.[1].length ?? 0));
      const dedented = childLines
        .map((l) => (l.trim() === '' ? '' : l.slice(minIndent)))
        .join('\n')
        .replace(/^\n+|\n+$/g, '');
      entries.push({ key, text: dedented, multiline: true });
    } else {
      entries.push({ key, text: '' });
    }
  }

  const isPurePairs =
    entries.length > 0 && !hasNonPairLine && entries.every((entry) => !entry.multiline);

  return { entries, isPurePairs };
}

const TAG_TONES = 6;

/** Stable colour slot (0–5) per tag text, so the same tag always gets the same colour. */
export function tagTone(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.toLowerCase().charCodeAt(i)) >>> 0;
  return h % TAG_TONES;
}

const STATUS_KEY_RE = /^(status|state|stage)$/i;
const PRIORITY_KEY_RE = /^(priority|moscow)$/i;

export type FrontmatterTone = 'done' | 'active' | 'blocked' | 'waiting' | 'neutral';

/** Lower-case, with spaces, dashes and underscores treated alike: `In-Review` = `in review`. */
function toneKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}

const STATUS_TONES: Record<string, FrontmatterTone> = {
  done: 'done', complete: 'done', completed: 'done', approved: 'done', accepted: 'done', released: 'done', closed: 'done', signed: 'done', 'signed off': 'done',
  ready: 'done', resolved: 'done', fixed: 'done', verified: 'done', passed: 'done', shipped: 'done', deployed: 'done', published: 'done', live: 'done', ga: 'done', merged: 'done', implemented: 'done', final: 'done', finalized: 'done', ratified: 'done', adopted: 'done', launched: 'done', delivered: 'done', certified: 'done', greenlit: 'done',
  blocked: 'blocked', rejected: 'blocked', cancelled: 'blocked', canceled: 'blocked',
  failed: 'blocked', error: 'blocked', broken: 'blocked', declined: 'blocked', stalled: 'blocked', stuck: 'blocked', 'at risk': 'blocked', overdue: 'blocked',
  review: 'active', 'in review': 'active', 'under review': 'active', reviewing: 'active', 'peer review': 'active', 'code review': 'active', 'qa review': 'active', 'design review': 'active',
  progress: 'active', 'in progress': 'active', active: 'active', doing: 'active', wip: 'active', working: 'active',
  open: 'active', started: 'active', developing: 'active', implementing: 'active', 'in dev': 'active', 'in development': 'active',
  test: 'active', 'in test': 'active', testing: 'active', 'in testing': 'active', qa: 'active', 'in qa': 'active', validating: 'active', verifying: 'active', staging: 'active', canary: 'active', 'rolling out': 'active', triaged: 'active', assigned: 'active', reopened: 'active',
  draft: 'waiting', drafting: 'waiting', idea: 'waiting', outline: 'waiting', sketch: 'waiting', discovery: 'waiting', exploring: 'waiting',
  pending: 'waiting', waiting: 'waiting', 'on hold': 'waiting', hold: 'waiting', proposed: 'waiting', rfc: 'waiting',
  todo: 'waiting', 'to do': 'waiting', backlog: 'waiting', planned: 'waiting', scheduled: 'waiting', queued: 'waiting', upcoming: 'waiting',
  paused: 'waiting', snoozed: 'waiting', deferred: 'waiting', postponed: 'waiting', 'on ice': 'waiting', icebox: 'waiting', triage: 'waiting', 'needs triage': 'waiting',
  'ready for review': 'waiting', 'needs review': 'waiting', 'pending review': 'waiting', 'awaiting review': 'waiting', 'awaiting approval': 'waiting', 'needs approval': 'waiting', 'needs info': 'waiting', 'needs changes': 'waiting', 'changes requested': 'waiting',
};

/** Colour for a status value. Only the words listed here are coloured; anything else stays neutral. */
export function statusTone(value: string): FrontmatterTone {
  return STATUS_TONES[toneKey(value)] ?? 'neutral';
}

const PRIORITY_TONES: Record<string, FrontmatterTone> = {
  p0: 'blocked', p1: 'blocked', blocker: 'blocked', critical: 'blocked', highest: 'blocked', urgent: 'blocked', must: 'blocked',
  p2: 'waiting', high: 'waiting', should: 'waiting',
  p3: 'active', medium: 'active', could: 'active',
};

/** Colour for a priority: red (P0, P1, blocker, critical, highest, urgent, Must), amber (P2, high, Should), blue (P3, medium, Could), else neutral (including Won't). */
export function priorityTone(value: string): FrontmatterTone {
  return PRIORITY_TONES[toneKey(value).split(' ')[0]] ?? 'neutral';
}

/** Link for a value (or null); lets the caller decide what counts as a link. `warning` marks a best guess. */
export type FrontmatterLinkResolver = (key: string, text: string) => { href: string; warning?: string } | null;

export function renderFrontmatterValueHtml(entry: FrontmatterEntry, linkFor?: FrontmatterLinkResolver): string {
  const linked = (text: string): string => {
    const link = linkFor?.(entry.key, text);
    if (!link) return escapeHtml(text);
    const anchor = `<a href="${escapeHtml(sanitizeLinkHref(link.href))}" data-spec-link="true">${escapeHtml(text)}</a>`;
    if (!link.warning) return anchor;
    const warning = escapeHtml(link.warning);
    return `${anchor}<span class="spec-frontmatter-link-warn" role="img" title="${warning}" aria-label="${warning}">${iconSvg('alert-warning', 12)}</span>`;
  };
  if (entry.items) {
    return entry.items.length > 0
      ? `<span class="spec-frontmatter-tags">${entry.items
          .map((item) => `<span class="spec-frontmatter-tag" data-tone="${tagTone(item)}">${linked(item)}</span>`)
          .join('')}</span>`
      : '<span class="spec-frontmatter-empty">—</span>';
  }
  if (entry.multiline) {
    return `<pre class="spec-frontmatter-nested">${escapeHtml(entry.text ?? '')}</pre>`;
  }
  if (entry.text && (STATUS_KEY_RE.test(entry.key) || PRIORITY_KEY_RE.test(entry.key))) {
    const tone = PRIORITY_KEY_RE.test(entry.key) ? priorityTone(entry.text) : statusTone(entry.text);
    return `<span class="spec-frontmatter-status" data-status="${tone}">${escapeHtml(entry.text)}</span>`;
  }
  const date = entry.text ? parseDateValue(entry.text) : null;
  if (date) {
    const dayHtml = `<span class="spec-frontmatter-date-day">${escapeHtml(date.datePart)}</span>`;
    const timeText = date.timePart ? date.timePart.replace(/(Z|[+-]\d{2}:?\d{2})$/, ' $1') : '';
    const timeHtml = timeText ? `<span class="spec-frontmatter-date-time">${escapeHtml(timeText)}</span>` : '';
    return `<span class="spec-frontmatter-date">${dayHtml}${timeHtml}</span>`;
  }
  return entry.text ? linked(entry.text) : '<span class="spec-frontmatter-empty">—</span>';
}

export function renderFrontmatterGridHtml(entries: FrontmatterEntry[]): string {
  const rows = entries
    .map(
      (entry) =>
        `<dt class="spec-frontmatter-key">${escapeHtml(entry.key)}</dt><dd class="spec-frontmatter-val">${renderFrontmatterValueHtml(entry)}</dd>`
    )
    .join('');
  return `<dl class="spec-frontmatter-grid">${rows}</dl>`;
}

function renderFrontmatter(block: SpecBlock): string {
  const rawYaml = block.value ?? '';
  const { entries } = parseYamlFrontmatter(rawYaml);

  let bodyHtml: string;
  if (entries.length > 0) {
    bodyHtml = renderFrontmatterGridHtml(entries);
  } else if (rawYaml.trim()) {
    bodyHtml = `<pre class="spec-frontmatter-raw"><code>${escapeHtml(rawYaml)}</code></pre>`;
  } else {
    bodyHtml = '<div class="spec-frontmatter-empty">Empty front matter</div>';
  }

  return `<div class="spec-frontmatter"><div class="spec-frontmatter-body">${bodyHtml}</div></div>`;
}

export function renderBlockHtml(block: SpecBlock): string {
  switch (block.type) {
    case 'frontmatter':
      return renderFrontmatter(block);
    case 'heading':
      return renderHeading(block);
    case 'paragraph':
      return block.isLinkDefinition ? '' : renderParagraph(block);
    case 'blockquote':
      return renderBlockquote(block);
    case 'list':
      return renderList(block);
    case 'code':
      return renderCodeBlockHtml(block.value ?? '', block.lang);
    case 'thematicBreak':
      return '<hr />';
    case 'htmlComment':
      if (block.details === 'open') {
        return `<button type="button" class="spec-details-toggle" aria-expanded="false" title="Double-click to rename">${escapeHtml(block.summary ?? '')}</button>`;
      }
      if (block.details) return '';
      if (!parseCommentBlockRaw(block.raw) && !isRenderableHtmlBlock(block.raw)) return '';
      return `<div class="spec-comment-pill" title="${escapeHtml(block.raw)}">${escapeHtml(formatCommentPillLabel(block.raw))}</div>`;
    case 'table':
      return renderTable(block);
    case 'htmlDiagram':
    case 'diagram':
      return `<div class="spec-diagram-placeholder" data-diagram-path="${escapeHtml(block.diagramPath ?? '')}">${escapeHtml(block.diagramTitle ?? block.diagramPath ?? 'Diagram')}</div>`;
  }
}

/** Read-only HTML for a whole document (link previews); `<details>` accordions become native ones. */
export function renderMarkdownDocument(markdown: string): string {
  let openAccordions = 0;
  const html = parseSpecBlocks(markdown)
    .map((block) => {
      if (block.details === 'open') {
        openAccordions += 1;
        return `<details class="spec-details"${block.startsOpen ? ' open' : ''}><summary class="spec-details-toggle">${escapeHtml(block.summary ?? '')}</summary>`;
      }
      if (block.details === 'close') {
        openAccordions -= 1;
        return '</details>';
      }
      if (block.details === 'summary' || block.isLinkDefinition) return '';
      if (
        block.type === 'htmlComment' &&
        block.details !== 'open' &&
        !parseCommentBlockRaw(block.raw) &&
        !isRenderableHtmlBlock(block.raw)
      ) {
        return '';
      }
      return `<div class="sb-block">${renderBlockHtml(block)}</div>`;
    })
    .join('');
  return html + '</details>'.repeat(Math.max(0, openAccordions));
}
