import DOMPurify from 'dompurify';

export interface ClipboardImagePayload {
  mime: string;
  bytes: Uint8Array;
  suggestedName?: string;
}

export interface ClipboardConvertInput {
  html?: string;
  text?: string;
  images?: ClipboardImagePayload[];
  plainTextOnly?: boolean; // Ctrl+Shift+V
  /** Optional highlighted text being replaced (for URL-over-text auto-linking). */
  selectedText?: string;
}

export type ClipboardConvertResult =
  | { kind: 'empty' }
  | { kind: 'plain'; markdown: string; inlineOnly: boolean }
  | { kind: 'markdown'; markdown: string; inlineOnly: boolean }
  | { kind: 'table'; markdown: string; grid: string[][] }
  | { kind: 'image'; alt: string; image: ClipboardImagePayload }
  | { kind: 'markdownWithWarnings'; markdown: string; inlineOnly: boolean; warnings: string[] };

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'div', 'span', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 'del', 's', 'strike',
  'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'input',
  'a', 'img',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col',
  'section', 'article', 'main', 'header', 'footer', 'figure', 'figcaption',
  'font', 'mark', 'sub', 'sup', 'small', 'dl', 'dt', 'dd',
];

const ALLOWED_TAG_SET = new Set(ALLOWED_TAGS);

const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title',
  'colspan', 'rowspan',
  'class', 'style',
  'type', 'checked', 'start',
];

const ALLOWED_ATTR_SET = new Set(ALLOWED_ATTR);

const DROP_WITH_CONTENT_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed',
  'svg', 'math', 'template', 'noscript',
  'title', 'head', 'meta', 'link', 'xml',
]);

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const MONOSPACE_FONT_RE =
  /\b(consolas|courier(\s+new)?|jetbrains\s+mono|menlo|monaco|fira\s+code|sf\s+mono|roboto\s+mono|source\s+code\s+pro|dejavu\s+sans\s+mono|liberation\s+mono|ubuntu\s+mono|cascadia\s+(code|mono)|monospace)\b/i;

const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)(?:[?#].*)?$/i;

const FILE_IMG_WARNING =
  'Some clipboard images referenced local file paths and could not be imported. Copy and paste those images directly.';

interface DomLikeNode {
  readonly nodeType: number;
  readonly textContent: string | null;
}

interface DomLikeElement extends DomLikeNode {
  readonly nodeType: 1;
  readonly tagName: string;
  readonly childNodes: ArrayLike<DomLikeNode>;
  getAttribute(name: string): string | null;
  hasAttribute?(name: string): boolean;
  checked?: boolean;
}

function isElement(node: DomLikeNode): node is DomLikeElement {
  return node.nodeType === 1;
}

function isText(node: DomLikeNode): boolean {
  return node.nodeType === 3;
}

function normalizeNewlines(s: string): string {
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function escapeLinkLabel(label: string): string {
  return label.replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

/**
 * Returns true when `text.trim()` is a single-line `http://` or `https://` URL with no whitespace.
 */
export function isBareHttpUrl(text: string): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Formats a pasted bare HTTP(S) URL over highlighted text as `[selectedText](url)`.
 * Returns `null` if `url` is not a bare HTTP(S) URL or `selectedText` is ineligible
 * (empty, multi-line, already a URL, or already a Markdown link).
 */
export function formatUrlOverSelection(url: string, selectedText: string): string | null {
  if (!isBareHttpUrl(url)) return null;
  if (!selectedText || /[\r\n]/.test(selectedText)) return null;
  const trimmedSelection = selectedText.trim();
  if (!trimmedSelection) return null;
  if (isBareHttpUrl(trimmedSelection)) return null;
  if (/^\[[^\]]*\]\([^)]*\)$/.test(trimmedSelection)) return null;

  const leading = selectedText.match(/^\s*/)?.[0] ?? '';
  const trailing = selectedText.match(/\s*$/)?.[0] ?? '';
  return `${leading}[${escapeLinkLabel(trimmedSelection)}](${url.trim()})${trailing}`;
}

function isSafeUrl(raw: string, allowDataImage = false): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const compact = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (compact.startsWith('javascript:') || compact.startsWith('vbscript:')) {
    return false;
  }
  if (compact.startsWith('data:')) {
    return allowDataImage && /^data:image\/[a-z0-9.+-]+;/i.test(compact);
  }
  if (compact.startsWith('file:')) {
    return false;
  }
  // Allow http:, https:, mailto:, or scheme-less relative/anchor URLs.
  if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) {
    return (
      compact.startsWith('http:') ||
      compact.startsWith('https:') ||
      compact.startsWith('mailto:')
    );
  }
  return true;
}

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    switch (entity) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      case 'nbsp': return '\u00a0';
      case 'ndash': return '–';
      case 'mdash': return '—';
      case 'bull': return '•';
      case 'middot': return '·';
      case 'copy': return '©';
      case 'reg': return '®';
      case 'trade': return '™';
      default: return full;
    }
  });
}

function preprocessClipboardHtml(raw: string): string {
  let html = raw;
  const fragMatch = html.match(/<!--\s*StartFragment\s*-->([\s\S]*?)<!--\s*EndFragment\s*-->/i);
  if (fragMatch) {
    html = fragMatch[1];
  }
  // Remove downlevel-hidden MSO conditional comment blocks (e.g. <!--[if gte mso 9]><xml>...</xml><![endif]-->).
  html = html.replace(/<!--\[if\b[^\]]*\]>(?!--)[\s\S]*?<!\[endif\]-->/gi, '');
  // Remove standard HTML comments (including <!--[if !supportLists]--> and <!--[endif]--> markers, preserving content between them).
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  // Remove bare downlevel-revealed markers (<![if ...]> and <![endif]>).
  html = html.replace(/<!\[(?:if\b[^\]]*|endif)\]>/gi, '');
  return html;
}

class SimpleTextNode implements DomLikeNode {
  readonly nodeType = 3 as const;
  textContent: string;
  constructor(text: string) {
    this.textContent = text;
  }
}

class SimpleElementNode implements DomLikeElement {
  readonly nodeType = 1 as const;
  readonly tagName: string;
  readonly childNodes: DomLikeNode[] = [];
  private readonly attrs: Map<string, string>;

  constructor(tagName: string, attrs: Map<string, string> = new Map()) {
    this.tagName = tagName.toUpperCase();
    this.attrs = attrs;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent ?? '').join('');
  }

  getAttribute(name: string): string | null {
    const val = this.attrs.get(name.toLowerCase());
    return val === undefined ? null : val;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  get checked(): boolean {
    return this.attrs.has('checked');
  }
}

/**
 * Lightweight, security-hardened HTML parser used as a fallback when running in
 * non-DOM environments (such as Node unit tests without jsdom).
 */
function parseHtmlFallback(html: string): DomLikeElement {
  const root = new SimpleElementNode('body');
  const stack: Array<{ tag: string; node: SimpleElementNode | null }> = [{ tag: 'body', node: root }];

  const currentParent = (): SimpleElementNode => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].node) return stack[i].node!;
    }
    return root;
  };

  let i = 0;
  const len = html.length;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      const text = decodeHtmlEntities(html.slice(i));
      if (text) currentParent().childNodes.push(new SimpleTextNode(text));
      break;
    }

    if (lt > i) {
      const text = decodeHtmlEntities(html.slice(i, lt));
      if (text) currentParent().childNodes.push(new SimpleTextNode(text));
    }

    // Comment or DOCTYPE / declaration
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const gt = html.indexOf('>', lt + 2);
      i = gt === -1 ? len : gt + 1;
      continue;
    }

    // Closing tag
    if (html[lt + 1] === '/') {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) break;
      const closeTag = html.slice(lt + 2, gt).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      i = gt + 1;
      continue;
    }

    // Opening tag
    const tagMatch = html.slice(lt + 1).match(/^([a-zA-Z][a-zA-Z0-9:_-]*)/);
    if (!tagMatch) {
      currentParent().childNodes.push(new SimpleTextNode('<'));
      i = lt + 1;
      continue;
    }

    const rawTag = tagMatch[1].toLowerCase();
    let pos = lt + 1 + tagMatch[1].length;
    const attrs = new Map<string, string>();
    let selfClosing = false;

    while (pos < len) {
      while (pos < len && /\s/.test(html[pos])) pos++;
      if (pos >= len) break;
      if (html[pos] === '>') {
        pos++;
        break;
      }
      if (html[pos] === '/' && html[pos + 1] === '>') {
        selfClosing = true;
        pos += 2;
        break;
      }

      const attrMatch = html.slice(pos).match(/^([a-zA-Z_:][a-zA-Z0-9_.:-]*)/);
      if (!attrMatch) {
        pos++;
        continue;
      }
      const attrName = attrMatch[1].toLowerCase();
      pos += attrMatch[1].length;
      while (pos < len && /\s/.test(html[pos])) pos++;

      let attrVal = '';
      if (html[pos] === '=') {
        pos++;
        while (pos < len && /\s/.test(html[pos])) pos++;
        if (html[pos] === '"' || html[pos] === "'") {
          const quote = html[pos++];
          const endQuote = html.indexOf(quote, pos);
          if (endQuote === -1) {
            attrVal = decodeHtmlEntities(html.slice(pos));
            pos = len;
          } else {
            attrVal = decodeHtmlEntities(html.slice(pos, endQuote));
            pos = endQuote + 1;
          }
        } else {
          const start = pos;
          while (pos < len && !/[\s>]/.test(html[pos])) pos++;
          attrVal = decodeHtmlEntities(html.slice(start, pos));
        }
      }

      if (ALLOWED_ATTR_SET.has(attrName)) {
        attrs.set(attrName, attrVal);
      }
    }

    i = pos;

    // Drop dangerous/non-body elements along with their entire content.
    if (DROP_WITH_CONTENT_TAGS.has(rawTag)) {
      if (!selfClosing && !VOID_TAGS.has(rawTag)) {
        const closeRe = new RegExp(`</${rawTag}\\s*>`, 'i');
        const rest = html.slice(i);
        const closeMatch = rest.match(closeRe);
        if (closeMatch && closeMatch.index !== undefined) {
          i += closeMatch.index + closeMatch[0].length;
        } else {
          i = len;
        }
      }
      continue;
    }

    // Handle implicit closing for common HTML5 block/list/table tags.
    const topTag = stack[stack.length - 1]?.tag;
    if (rawTag === 'li' && topTag === 'li') {
      stack.pop();
    } else if (rawTag === 'p' && topTag === 'p') {
      stack.pop();
    } else if ((rawTag === 'td' || rawTag === 'th') && (topTag === 'td' || topTag === 'th')) {
      stack.pop();
    } else if (rawTag === 'tr' && (topTag === 'td' || topTag === 'th')) {
      stack.pop();
      if (stack[stack.length - 1]?.tag === 'tr') stack.pop();
    } else if (rawTag === 'tr' && topTag === 'tr') {
      stack.pop();
    }

    const isVoid = selfClosing || VOID_TAGS.has(rawTag);

    if (rawTag === 'html' || rawTag === 'body') {
      continue;
    }

    if (ALLOWED_TAG_SET.has(rawTag)) {
      const el = new SimpleElementNode(rawTag, attrs);
      currentParent().childNodes.push(el);
      if (!isVoid) {
        stack.push({ tag: rawTag, node: el });
      }
    } else if (!isVoid) {
      // Unwrap unknown tags (e.g. Word <o:p>, <w:sdt>) while keeping their children.
      stack.push({ tag: rawTag, node: null });
    }
  }

  return root;
}

/**
 * Parses and sanitizes clipboard HTML into an inert DOM body element.
 * Never attaches clipboard HTML to the live document.
 */
function parseSanitizedHtml(rawHtml: string): DomLikeElement | null {
  const preprocessed = preprocessClipboardHtml(rawHtml);
  if (!preprocessed.trim()) return null;

  // Prefer native HTML Sanitizer API (Document.parseHTML) when available.
  if (typeof Document !== 'undefined' && 'parseHTML' in Document) {
    const parseHTML = (Document as unknown as {
      parseHTML?: (
        input: string,
        options?: { sanitizer?: { elements?: string[]; attributes?: string[] } }
      ) => Document;
    }).parseHTML;
    if (typeof parseHTML === 'function') {
      try {
        const doc = parseHTML(preprocessed, {
          sanitizer: {
            elements: ['html', 'head', 'body', ...ALLOWED_TAGS],
            attributes: ALLOWED_ATTR,
          },
        });
        if (doc?.body) {
          return doc.body as unknown as DomLikeElement;
        }
      } catch {
        // Fall through to DOMPurify + DOMParser if native parseHTML rejects options.
      }
    }
  }

  // Browser fallback: DOMPurify + inert DOMParser.
  if (typeof DOMParser !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    const sanitized = DOMPurify.sanitize(preprocessed, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: true,
    });
    const doc = new DOMParser().parseFromString(sanitized, 'text/html');
    if (doc?.body) {
      return doc.body as unknown as DomLikeElement;
    }
  }

  // Non-DOM fallback (e.g. Node unit tests).
  return parseHtmlFallback(preprocessed);
}

function parseStyleMap(styleAttr: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!styleAttr) return out;
  for (const part of styleAttr.split(';')) {
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function getElementChildren(el: DomLikeElement): DomLikeElement[] {
  const out: DomLikeElement[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (isElement(child)) out.push(child);
  }
  return out;
}

function findAllByTag(root: DomLikeElement, tag: string): DomLikeElement[] {
  const target = tag.toLowerCase();
  const out: DomLikeElement[] = [];
  const walk = (el: DomLikeElement) => {
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (!isElement(child)) continue;
      if (child.tagName.toLowerCase() === target) {
        out.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return out;
}

function getVisibleText(root: DomLikeElement): string {
  return (root.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function looksLikeImageFilenameOrUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('\n')) return false;
  if (IMAGE_FILE_EXT_RE.test(trimmed)) return true;
  if (/^data:image\//i.test(trimmed)) return true;
  return false;
}

function deriveAltFromFilename(name: string | undefined): string {
  if (!name) return 'image';
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  const clean = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || 'image';
}

function wrapInlineMarker(text: string, marker: string): string {
  if (!text.trim()) return text;
  const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return `${marker}${text}${marker}`;
  const [, lead, core, trail] = match;
  return `${lead}${marker}${core}${marker}${trail}`;
}

function wrapInlineCode(text: string): string {
  if (!text) return '';
  let maxTicks = 0;
  const matches = text.match(/`+/g);
  if (matches) {
    for (const m of matches) {
      if (m.length > maxTicks) maxTicks = m.length;
    }
  }
  const fence = '`'.repeat(maxTicks + 1);
  const needsPad = text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' ') && text.trim().length > 0);
  return needsPad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function isBoldWeight(weight: string | undefined): boolean {
  if (!weight) return false;
  const lower = weight.toLowerCase();
  if (lower === 'bold' || lower === 'bolder') return true;
  const num = Number.parseInt(lower, 10);
  return Number.isFinite(num) && num >= 600;
}

function isNormalWeight(weight: string | undefined): boolean {
  if (!weight) return false;
  const lower = weight.toLowerCase();
  if (lower === 'normal' || lower === 'lighter') return true;
  const num = Number.parseInt(lower, 10);
  return Number.isFinite(num) && num <= 400;
}

function isItalicStyle(style: string | undefined): boolean {
  if (!style) return false;
  const lower = style.toLowerCase();
  return lower === 'italic' || lower === 'oblique';
}

function isNormalFontStyle(style: string | undefined): boolean {
  return (style ?? '').toLowerCase() === 'normal';
}

function hasLineThrough(styles: Record<string, string>): boolean {
  const td = styles['text-decoration'] || styles['text-decoration-line'] || '';
  return /\bline-through\b/i.test(td);
}

function hasMonospaceFont(styles: Record<string, string>): boolean {
  const ff = styles['font-family'] || '';
  return Boolean(ff) && MONOSPACE_FONT_RE.test(ff);
}

function isMsoListIgnore(el: DomLikeElement): boolean {
  const style = el.getAttribute('style') ?? '';
  return /mso-list\s*:\s*ignore/i.test(style);
}

interface ConvertContext {
  inTable: boolean;
  inCode: boolean;
  inPre: boolean;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  warnings: Set<string>;
}

function renderInlineChildren(el: DomLikeElement, ctx: ConvertContext): string {
  let out = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    out += renderInlineNode(el.childNodes[i], ctx);
  }
  return out;
}

function renderInlineNode(node: DomLikeNode, ctx: ConvertContext): string {
  if (isText(node)) {
    const raw = node.textContent ?? '';
    if (ctx.inPre || ctx.inCode) {
      return raw;
    }
    return raw.replace(/\u00a0/g, ' ').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
  }

  if (!isElement(node)) return '';

  const tag = node.tagName.toLowerCase();
  if (isMsoListIgnore(node)) return '';

  if (tag === 'br') {
    return ctx.inTable ? '<br>' : '\n';
  }
  if (tag === 'input' && (node.getAttribute('type') ?? '').toLowerCase() === 'checkbox') {
    return '';
  }

  if (tag === 'img') {
    const src = (node.getAttribute('src') ?? '').trim();
    const alt = (node.getAttribute('alt') ?? '').trim();
    if (/^file:/i.test(src)) {
      ctx.warnings.add(FILE_IMG_WARNING);
      return '*[Image could not be imported from clipboard]*';
    }
    if (!isSafeUrl(src, true)) {
      return '';
    }
    return `![${escapeLinkLabel(alt)}](${src})`;
  }

  if (tag === 'a') {
    const href = (node.getAttribute('href') ?? '').trim();
    const inner = renderInlineChildren(node, ctx).trim();
    if (!isSafeUrl(href)) {
      return inner;
    }
    const label = inner ? escapeLinkLabel(inner) : href;
    return `[${label}](${href})`;
  }

  if (tag === 'code') {
    if (ctx.inPre || ctx.inCode) {
      return renderInlineChildren(node, { ...ctx, inCode: true });
    }
    const rawCode = extractPlainCodeText(node);
    return wrapInlineCode(rawCode);
  }

  const styles = parseStyleMap(node.getAttribute('style'));

  // Determine effective formatting from tag + inline CSS styles.
  const tagBold = (tag === 'strong' || tag === 'b') && !isNormalWeight(styles['font-weight']);
  const cssBold = !tagBold && isBoldWeight(styles['font-weight']);
  const wantBold = !ctx.bold && !ctx.inCode && !ctx.inPre && (tagBold || cssBold);

  const tagItalic = (tag === 'em' || tag === 'i') && !isNormalFontStyle(styles['font-style']);
  const cssItalic = !tagItalic && isItalicStyle(styles['font-style']);
  const wantItalic = !ctx.italic && !ctx.inCode && !ctx.inPre && (tagItalic || cssItalic);

  const tagStrike = tag === 'del' || tag === 's' || tag === 'strike';
  const cssStrike = !tagStrike && hasLineThrough(styles);
  const wantStrike = !ctx.strike && !ctx.inCode && !ctx.inPre && (tagStrike || cssStrike);

  const wantMono =
    !ctx.inCode &&
    !ctx.inPre &&
    (tag === 'span' || tag === 'font') &&
    hasMonospaceFont(styles);

  if (wantMono) {
    const monoText = extractPlainCodeText(node).replace(/\u00a0/g, ' ');
    if (monoText && !monoText.includes('\n')) {
      return wrapInlineCode(monoText);
    }
  }

  const nextCtx: ConvertContext = {
    ...ctx,
    bold: ctx.bold || wantBold,
    italic: ctx.italic || wantItalic,
    strike: ctx.strike || wantStrike,
  };

  let inner = renderInlineChildren(node, nextCtx);
  if (!inner) return '';

  if (wantStrike) inner = wrapInlineMarker(inner, '~~');
  if (wantItalic) inner = wrapInlineMarker(inner, '*');
  if (wantBold) inner = wrapInlineMarker(inner, '**');

  return inner;
}

function extractPlainCodeText(node: DomLikeNode): string {
  if (isText(node)) {
    return (node.textContent ?? '').replace(/\u00a0/g, ' ');
  }
  if (!isElement(node)) return '';
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return '\n';
  let out = '';
  for (let i = 0; i < node.childNodes.length; i++) {
    out += extractPlainCodeText(node.childNodes[i]);
  }
  return out;
}

function detectCodeLanguage(preEl: DomLikeElement): string {
  const candidates: string[] = [];
  const preClass = preEl.getAttribute('class');
  if (preClass) candidates.push(preClass);
  for (const child of getElementChildren(preEl)) {
    if (child.tagName.toLowerCase() === 'code') {
      const codeClass = child.getAttribute('class');
      if (codeClass) candidates.push(codeClass);
    }
  }
  for (const cls of candidates) {
    const match = cls.match(/\b(?:language|lang)-([a-zA-Z0-9_+#.-]+)/i);
    if (match) return match[1].toLowerCase();
  }
  return '';
}

function serializePreBlock(preEl: DomLikeElement): string {
  const lang = detectCodeLanguage(preEl);
  let code = normalizeNewlines(extractPlainCodeText(preEl));
  // Strip single trailing newline common in <pre><code>...\n</code></pre>.
  if (code.endsWith('\n')) {
    code = code.slice(0, -1);
  }
  let fence = '```';
  while (code.includes(fence)) {
    fence += '`';
  }
  return `${fence}${lang}\n${code}\n${fence}`;
}

function getWordHeadingDepth(el: DomLikeElement): number | null {
  const tag = el.tagName.toLowerCase();
  const hMatch = tag.match(/^h([1-6])$/);
  if (hMatch) return Number(hMatch[1]);

  const cls = el.getAttribute('class') ?? '';
  const msoHeading = cls.match(/\bMsoHeading([1-6])\b/i);
  if (msoHeading) return Number(msoHeading[1]);
  if (/\bMsoTitle\b/i.test(cls)) return 1;
  if (/\bMsoSubtitle\b/i.test(cls)) return 2;
  return null;
}

interface MsoListItemInfo {
  level: number;
  ordered: boolean;
  text: string;
}

function parseMsoListParagraph(el: DomLikeElement, ctx: ConvertContext): MsoListItemInfo | null {
  const tag = el.tagName.toLowerCase();
  if (tag !== 'p' && tag !== 'div') return null;
  const cls = el.getAttribute('class') ?? '';
  const style = el.getAttribute('style') ?? '';
  const isMsoList = /\bMsoListParagraph/i.test(cls) || /\bmso-list\s*:/i.test(style);
  if (!isMsoList) return null;

  const levelMatch = style.match(/mso-list\s*:[^;]*\blevel(\d+)/i);
  const level = levelMatch ? Math.max(1, Number.parseInt(levelMatch[1], 10)) : 1;

  // Inspect mso-list:Ignore marker span (if present) to classify ordered vs unordered.
  let markerText = '';
  const findIgnoreMarker = (node: DomLikeElement) => {
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      if (!isElement(child)) continue;
      if (isMsoListIgnore(child)) {
        markerText += (child.textContent ?? '').replace(/\u00a0/g, ' ');
      } else {
        findIgnoreMarker(child);
      }
    }
  };
  findIgnoreMarker(el);

  const trimmedMarker = markerText.trim();
  let ordered = /^(?:\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)]$/.test(trimmedMarker);

  // Render inline content (mso-list:Ignore spans are automatically skipped by renderInlineNode).
  let text = renderInlineChildren(el, ctx).trim();

  // If no mso-list:Ignore span was present, detect & strip leading bullet or number glyph.
  if (!trimmedMarker) {
    const orderedLead = text.match(/^(?:\d+|[a-zA-Z])[.)]\s+([\s\S]*)$/);
    if (orderedLead) {
      ordered = true;
      text = orderedLead[1].trim();
    } else {
      const bulletLead = text.match(/^[·•●○▪▫–—\-*o]\s+([\s\S]*)$/);
      if (bulletLead) {
        ordered = false;
        text = bulletLead[1].trim();
      }
    }
  }

  return { level, ordered, text };
}

function findDirectCheckbox(liEl: DomLikeElement): DomLikeElement | null {
  for (let i = 0; i < liEl.childNodes.length; i++) {
    const child = liEl.childNodes[i];
    if (!isElement(child)) continue;
    const tag = child.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') continue;
    if (tag === 'input' && (child.getAttribute('type') ?? '').toLowerCase() === 'checkbox') {
      return child;
    }
    const nested = findDirectCheckbox(child);
    if (nested) return nested;
  }
  return null;
}

function isCheckboxChecked(inputEl: DomLikeElement): boolean {
  if (typeof inputEl.checked === 'boolean' && inputEl.checked) return true;
  if (typeof inputEl.hasAttribute === 'function' && inputEl.hasAttribute('checked')) return true;
  return inputEl.getAttribute('checked') !== null;
}

function serializeHtmlList(listEl: DomLikeElement, ordered: boolean, ctx: ConvertContext, indent = ''): string {
  const startRaw = ordered ? Number.parseInt(listEl.getAttribute('start') ?? '', 10) : NaN;
  const startNum = Number.isInteger(startRaw) && startRaw > 0 ? startRaw : 1;

  const lines: string[] = [];
  let itemIdx = 0;
  let lastPrefixLen = ordered ? 3 : 2;

  for (const child of getElementChildren(listEl)) {
    const childTag = child.tagName.toLowerCase();
    if (childTag === 'ul' || childTag === 'ol') {
      const sub = serializeHtmlList(child, childTag === 'ol', ctx, `${indent}${' '.repeat(lastPrefixLen)}`);
      if (sub) lines.push(sub);
      continue;
    }
    if (childTag !== 'li') continue;

    const checkbox = findDirectCheckbox(child);
    const inlineParts: string[] = [];
    const nestedLists: Array<{ el: DomLikeElement; ordered: boolean }> = [];

    for (let i = 0; i < child.childNodes.length; i++) {
      const liChild = child.childNodes[i];
      if (isElement(liChild)) {
        const liTag = liChild.tagName.toLowerCase();
        if (liTag === 'ul' || liTag === 'ol') {
          nestedLists.push({ el: liChild, ordered: liTag === 'ol' });
          continue;
        }
        if (liTag === 'p' || liTag === 'div') {
          const paraText = renderInlineChildren(liChild, ctx).trim();
          if (paraText) {
            if (inlineParts.length > 0 && !inlineParts[inlineParts.length - 1].endsWith('\n')) {
              inlineParts.push(' ');
            }
            inlineParts.push(paraText);
          }
          continue;
        }
      }
      inlineParts.push(renderInlineNode(liChild, ctx));
    }

    const text = inlineParts.join('').replace(/\s*\n\s*/g, ' ').trim();
    let prefix: string;
    if (checkbox) {
      prefix = `- [${isCheckboxChecked(checkbox) ? 'x' : ' '}] `;
    } else if (ordered) {
      prefix = `${startNum + itemIdx}. `;
    } else {
      prefix = '- ';
    }

    lastPrefixLen = ordered && !checkbox ? `${startNum + itemIdx}. `.length : 2;
    itemIdx++;

    lines.push(`${indent}${prefix}${text}`.trimEnd());
    const childIndent = `${indent}${' '.repeat(lastPrefixLen)}`;
    for (const nested of nestedLists) {
      const sub = serializeHtmlList(nested.el, nested.ordered, ctx, childIndent);
      if (sub) lines.push(sub);
    }
  }

  return lines.join('\n');
}

function escapeTableCellPipe(text: string): string {
  return text.replace(/(?<!\\)\|/g, '\\|');
}

function serializeTableCell(cellEl: DomLikeElement, baseCtx: ConvertContext): string {
  const cellCtx: ConvertContext = { ...baseCtx, inTable: true };
  const parts: string[] = [];
  let inlineBuf = '';

  const flushInline = () => {
    const trimmed = inlineBuf.replace(/\u00a0/g, ' ').trim();
    if (trimmed) parts.push(trimmed);
    inlineBuf = '';
  };

  for (let i = 0; i < cellEl.childNodes.length; i++) {
    const child = cellEl.childNodes[i];
    if (isElement(child)) {
      const tag = child.tagName.toLowerCase();
      if (tag === 'p' || tag === 'div' || tag === 'li') {
        flushInline();
        const blockText = renderInlineChildren(child, cellCtx).replace(/\u00a0/g, ' ').trim();
        if (blockText) parts.push(blockText);
        continue;
      }
      if (tag === 'ul' || tag === 'ol') {
        flushInline();
        for (const li of getElementChildren(child)) {
          if (li.tagName.toLowerCase() === 'li') {
            const liText = renderInlineChildren(li, cellCtx).replace(/\u00a0/g, ' ').trim();
            if (liText) parts.push(liText);
          }
        }
        continue;
      }
    }
    inlineBuf += renderInlineNode(child, cellCtx);
  }
  flushInline();

  const joined = parts
    .join('<br>')
    .replace(/\u00a0/g, ' ')
    .replace(/\r?\n/g, '<br>')
    .replace(/(?:<br>\s*)+$/i, '')
    .replace(/^(?:\s*<br>)+/i, '')
    .trim();

  return escapeTableCellPipe(joined);
}

function collectDirectTableRows(tableEl: DomLikeElement): DomLikeElement[] {
  const rows: DomLikeElement[] = [];
  for (const child of getElementChildren(tableEl)) {
    const tag = child.tagName.toLowerCase();
    if (tag === 'tr') {
      rows.push(child);
    } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      for (const grand of getElementChildren(child)) {
        if (grand.tagName.toLowerCase() === 'tr') {
          rows.push(grand);
        }
      }
    }
  }
  return rows;
}

function extractTable(tableEl: DomLikeElement, baseCtx: ConvertContext): { markdown: string; grid: string[][] } | null {
  const trList = collectDirectTableRows(tableEl);
  if (trList.length === 0) return null;

  const grid: string[][] = [];
  const occupied: boolean[][] = [];
  let maxCols = 0;

  for (let r = 0; r < trList.length; r++) {
    const tr = trList[r];
    if (!grid[r]) grid[r] = [];
    if (!occupied[r]) occupied[r] = [];

    let col = 0;
    const cells = getElementChildren(tr).filter((c) => {
      const t = c.tagName.toLowerCase();
      return t === 'td' || t === 'th';
    });

    for (const cell of cells) {
      while (occupied[r][col]) {
        if (grid[r][col] === undefined) grid[r][col] = '';
        col++;
      }

      const rawColspan = Number.parseInt(cell.getAttribute('colspan') ?? '1', 10);
      const rawRowspan = Number.parseInt(cell.getAttribute('rowspan') ?? '1', 10);
      const colspan = Number.isInteger(rawColspan) && rawColspan > 1 ? Math.min(rawColspan, 50) : 1;
      const rowspan = Number.isInteger(rawRowspan) && rawRowspan > 1 ? Math.min(rawRowspan, 200) : 1;

      const cellMd = serializeTableCell(cell, baseCtx);
      grid[r][col] = cellMd;

      for (let dc = 1; dc < colspan; dc++) {
        grid[r][col + dc] = '';
      }

      for (let dr = 0; dr < rowspan; dr++) {
        if (!occupied[r + dr]) occupied[r + dr] = [];
        for (let dc = 0; dc < colspan; dc++) {
          occupied[r + dr][col + dc] = true;
        }
      }

      col += colspan;
    }

    // Fill any trailing occupied cells from prior rowspans.
    while (occupied[r][col]) {
      if (grid[r][col] === undefined) grid[r][col] = '';
      col++;
    }

    if (col > maxCols) maxCols = col;
  }

  if (maxCols === 0) return null;

  // Pad all rows to maxCols.
  const normalizedGrid = grid.map((row) => {
    const padded = row.slice();
    for (let c = 0; c < maxCols; c++) {
      if (padded[c] === undefined) padded[c] = '';
    }
    return padded;
  });

  const formatRow = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const headerLine = formatRow(normalizedGrid[0]);
  const sepLine = `| ${Array.from({ length: maxCols }, () => '---').join(' | ')} |`;
  const bodyLines = normalizedGrid.slice(1).map(formatRow);

  return {
    markdown: [headerLine, sepLine, ...bodyLines].join('\n'),
    grid: normalizedGrid,
  };
}

function serializeBlockquote(el: DomLikeElement, ctx: ConvertContext): string {
  const inner = convertBlocksToMarkdown(el, ctx).markdown;
  if (!inner) return '';
  return inner
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n');
}

const CONTAINER_WRAPPER_TAGS = new Set([
  'div', 'section', 'article', 'main', 'header', 'footer', 'figure', 'dl',
]);

function hasBlockChildren(el: DomLikeElement): boolean {
  for (const child of getElementChildren(el)) {
    const tag = child.tagName.toLowerCase();
    if (
      /^h[1-6]$/.test(tag) ||
      tag === 'p' ||
      tag === 'div' ||
      tag === 'ul' ||
      tag === 'ol' ||
      tag === 'table' ||
      tag === 'pre' ||
      tag === 'blockquote' ||
      tag === 'hr' ||
      CONTAINER_WRAPPER_TAGS.has(tag)
    ) {
      return true;
    }
  }
  return false;
}

function convertBlocksToMarkdown(
  container: DomLikeElement,
  ctx: ConvertContext
): { markdown: string; hasBlockStructure: boolean } {
  const blocks: string[] = [];
  let hasBlockStructure = false;
  let inlineBuf = '';
  let msoListLines: string[] = [];
  const msoOrderCounters = new Map<number, number>();

  const flushInline = () => {
    const cleaned = inlineBuf.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim();
    if (cleaned) {
      blocks.push(cleaned);
    }
    inlineBuf = '';
  };

  const flushMsoList = () => {
    if (msoListLines.length > 0) {
      blocks.push(msoListLines.join('\n'));
      msoListLines = [];
      msoOrderCounters.clear();
    }
  };

  for (let i = 0; i < container.childNodes.length; i++) {
    const child = container.childNodes[i];

    if (isText(child)) {
      const text = (child.textContent ?? '').replace(/\u00a0/g, ' ');
      if (!text.trim() && !inlineBuf) continue;
      flushMsoList();
      inlineBuf += renderInlineNode(child, ctx);
      continue;
    }

    if (!isElement(child)) continue;

    const tag = child.tagName.toLowerCase();

    // Word MsoListParagraph grouping
    const msoItem = parseMsoListParagraph(child, ctx);
    if (msoItem) {
      flushInline();
      hasBlockStructure = true;
      // Clear deeper counters when returning to shallower level.
      for (const lvl of Array.from(msoOrderCounters.keys())) {
        if (lvl > msoItem.level) msoOrderCounters.delete(lvl);
      }
      const indent = '  '.repeat(msoItem.level - 1);
      if (msoItem.ordered) {
        const nextNum = (msoOrderCounters.get(msoItem.level) ?? 0) + 1;
        msoOrderCounters.set(msoItem.level, nextNum);
        msoListLines.push(`${indent}${nextNum}. ${msoItem.text}`.trimEnd());
      } else {
        msoOrderCounters.delete(msoItem.level);
        msoListLines.push(`${indent}- ${msoItem.text}`.trimEnd());
      }
      continue;
    }

    flushMsoList();

    // Headings (h1-h6, MsoHeading1-6, MsoTitle, MsoSubtitle)
    const headingDepth = getWordHeadingDepth(child);
    if (headingDepth !== null) {
      flushInline();
      hasBlockStructure = true;
      const text = renderInlineChildren(child, ctx).trim();
      if (text) {
        blocks.push(`${'#'.repeat(headingDepth)} ${text}`);
      }
      continue;
    }

    if (tag === 'hr') {
      flushInline();
      hasBlockStructure = true;
      blocks.push('---');
      continue;
    }

    if (tag === 'pre') {
      flushInline();
      hasBlockStructure = true;
      blocks.push(serializePreBlock(child));
      continue;
    }

    if (tag === 'blockquote') {
      flushInline();
      hasBlockStructure = true;
      const quote = serializeBlockquote(child, ctx);
      if (quote) blocks.push(quote);
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      flushInline();
      hasBlockStructure = true;
      const listMd = serializeHtmlList(child, tag === 'ol', ctx);
      if (listMd) blocks.push(listMd);
      continue;
    }

    if (tag === 'table') {
      flushInline();
      hasBlockStructure = true;
      const tbl = extractTable(child, ctx);
      if (tbl) blocks.push(tbl.markdown);
      continue;
    }

    if (tag === 'p' || tag === 'dt' || tag === 'dd' || tag === 'figcaption') {
      flushInline();
      const text = renderInlineChildren(child, ctx).trim();
      if (text) {
        blocks.push(text);
      }
      continue;
    }

    if (CONTAINER_WRAPPER_TAGS.has(tag)) {
      flushInline();
      if (hasBlockChildren(child)) {
        const sub = convertBlocksToMarkdown(child, ctx);
        if (sub.hasBlockStructure) hasBlockStructure = true;
        if (sub.markdown) blocks.push(sub.markdown);
      } else {
        const text = renderInlineChildren(child, ctx).trim();
        if (text) blocks.push(text);
      }
      continue;
    }

    // Inline element at top level (e.g. Google Docs <b style="font-weight:normal"> wrapping blocks or inline text).
    if ((tag === 'b' || tag === 'strong') && isNormalWeight(parseStyleMap(child.getAttribute('style'))['font-weight']) && hasBlockChildren(child)) {
      flushInline();
      const sub = convertBlocksToMarkdown(child, ctx);
      if (sub.hasBlockStructure) hasBlockStructure = true;
      if (sub.markdown) blocks.push(sub.markdown);
      continue;
    }

    inlineBuf += renderInlineNode(child, ctx);
  }

  flushMsoList();
  flushInline();

  if (blocks.length > 1) {
    hasBlockStructure = true;
  }

  return {
    markdown: blocks.join('\n\n'),
    hasBlockStructure,
  };
}

/**
 * Detects whether the sanitized HTML is merely a syntax-highlighted code-editor
 * monospace wrapper (e.g. VS Code or terminal copy) where `text/plain` is cleaner.
 */
function isCodeEditorHtmlWrapper(body: DomLikeElement): boolean {
  const semanticTags = new Set([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'table', 'blockquote',
    'a', 'img', 'strong', 'b', 'em', 'i', 'del', 's', 'strike',
    'hr', 'code', 'pre',
  ]);

  let sawMonospaceDiv = false;
  let sawSemantic = false;

  const walk = (el: DomLikeElement) => {
    for (const child of getElementChildren(el)) {
      const tag = child.tagName.toLowerCase();
      if (semanticTags.has(tag)) {
        sawSemantic = true;
        return;
      }
      if (tag === 'div') {
        const styles = parseStyleMap(child.getAttribute('style'));
        if (hasMonospaceFont(styles)) {
          sawMonospaceDiv = true;
        }
      }
      walk(child);
      if (sawSemantic) return;
    }
  };

  walk(body);
  return sawMonospaceDiv && !sawSemantic;
}

/**
 * Checks if `body` contains a single primary `<table>` with no substantial
 * non-table content outside it (typical for Excel, Google Sheets, Word table, PPTX table).
 */
function findPrimaryStandaloneTable(body: DomLikeElement): DomLikeElement | null {
  const tables = findAllByTag(body, 'table');
  if (tables.length !== 1) return null;
  const table = tables[0];
  const rows = collectDirectTableRows(table);
  if (rows.length === 0) return null;

  // Verify there is no meaningful text outside the table.
  const outsideText = collectTextOutside(body, table).replace(/\u00a0/g, ' ').trim();
  if (outsideText.length > 0) return null;

  return table;
}

function collectTextOutside(node: DomLikeNode, skipEl: DomLikeElement): string {
  if (node === skipEl) return '';
  if (isText(node)) return node.textContent ?? '';
  if (!isElement(node)) return '';
  let out = '';
  for (let i = 0; i < node.childNodes.length; i++) {
    out += collectTextOutside(node.childNodes[i], skipEl);
  }
  return out;
}

/**
 * Extracts a bare HTTP(S) URL when clipboard content is solely a bare URL
 * (either plain text or a single `<a href="url">url</a>` link).
 */
function extractBareUrlFromClipboard(text: string | undefined, body: DomLikeElement | null): string | null {
  const trimmedText = text?.trim() ?? '';
  if (trimmedText && isBareHttpUrl(trimmedText)) {
    if (!body) return trimmedText;
    // Ensure HTML doesn't have rich multi-block content or a table or a differently-labeled link.
    const tables = findAllByTag(body, 'table');
    if (tables.length > 0) return null;
    const bodyText = getVisibleText(body);
    if (!bodyText || bodyText === trimmedText || bodyText === trimmedText.replace(/\/$/, '')) {
      return trimmedText;
    }
    return null;
  }

  if (!trimmedText && body) {
    const links = findAllByTag(body, 'a');
    if (links.length === 1) {
      const href = (links[0].getAttribute('href') ?? '').trim();
      const bodyText = getVisibleText(body);
      if (isBareHttpUrl(href) && (bodyText === href || bodyText === href.replace(/\/$/, ''))) {
        return href;
      }
    }
  }

  return null;
}

/**
 * Pure classifier + converter that turns clipboard payloads (HTML, plain text, images)
 * into clean Markdown, a structured table grid, or an image asset payload.
 */
export function convertClipboardToMarkdown(input: ClipboardConvertInput): ClipboardConvertResult {
  const rawText = input.text ?? '';
  const normalizedText = normalizeNewlines(rawText);
  const images = input.images ?? [];

  // 1. Plain-text paste (Ctrl+Shift+V) bypasses all rich conversion.
  if (input.plainTextOnly) {
    if (!normalizedText) return { kind: 'empty' };
    return {
      kind: 'plain',
      markdown: normalizedText,
      inlineOnly: !normalizedText.includes('\n'),
    };
  }

  // 2. Parse and sanitize HTML (if present) into an inert DOM.
  const body = input.html ? parseSanitizedHtml(input.html) : null;

  // 3. URL pasted over highlighted text (auto-link) when no image or table takes precedence.
  if (input.selectedText && images.length === 0) {
    const bareUrl = extractBareUrlFromClipboard(normalizedText, body);
    if (bareUrl) {
      const formatted = formatUrlOverSelection(bareUrl, input.selectedText);
      if (formatted) {
        return { kind: 'markdown', markdown: formatted, inlineOnly: true };
      }
    }
  }

  // 4. Inspect HTML for tables, images, and text.
  if (body) {
    const standaloneTable = findPrimaryStandaloneTable(body);
    const allTables = findAllByTag(body, 'table');
    const hasValidTable =
      standaloneTable !== null ||
      allTables.some((t) => collectDirectTableRows(t).length > 0);
    const imgs = findAllByTag(body, 'img');
    const visibleText = getVisibleText(body);

    // 4a. Single-image disambiguation (images present and no table).
    if (images.length > 0 && !hasValidTable) {
      const isOnlyImageHtml = visibleText === '' && imgs.length <= 1;
      const textIsEmptyOrImageRef = !normalizedText.trim() || looksLikeImageFilenameOrUrl(normalizedText);
      const isSingleImgElement = imgs.length === 1 && visibleText === '';

      if ((isOnlyImageHtml && textIsEmptyOrImageRef) || isSingleImgElement) {
        const imgAlt = imgs[0]?.getAttribute('alt')?.trim();
        const alt = imgAlt || deriveAltFromFilename(images[0].suggestedName);
        return { kind: 'image', alt, image: images[0] };
      }
    }

    // 4b. Standalone table (Excel, Google Sheets, Word table, PPTX table) beats image snapshots.
    if (standaloneTable) {
      const warnings = new Set<string>();
      const ctx: ConvertContext = {
        inTable: false,
        inCode: false,
        inPre: false,
        bold: false,
        italic: false,
        strike: false,
        warnings,
      };
      const extracted = extractTable(standaloneTable, ctx);
      if (extracted) {
        return { kind: 'table', markdown: extracted.markdown, grid: extracted.grid };
      }
    }

    // 4c. Code-editor monospace HTML wrapper -> fall back to clean text/plain.
    if (normalizedText && isCodeEditorHtmlWrapper(body)) {
      return {
        kind: 'plain',
        markdown: normalizedText,
        inlineOnly: !normalizedText.includes('\n'),
      };
    }

    // 4d. General rich HTML -> Markdown conversion.
    const warnings = new Set<string>();
    const ctx: ConvertContext = {
      inTable: false,
      inCode: false,
      inPre: false,
      bold: false,
      italic: false,
      strike: false,
      warnings,
    };
    const converted = convertBlocksToMarkdown(body, ctx);
    if (converted.markdown) {
      const inlineOnly = !converted.hasBlockStructure && !converted.markdown.includes('\n');
      if (warnings.size > 0) {
        return {
          kind: 'markdownWithWarnings',
          markdown: converted.markdown,
          inlineOnly,
          warnings: Array.from(warnings),
        };
      }
      return {
        kind: 'markdown',
        markdown: converted.markdown,
        inlineOnly,
      };
    }
  }

  // 5. No usable HTML: check clipboard images (screenshots, copied image files, PPTX slides/shapes).
  if (images.length > 0 && (!normalizedText.trim() || looksLikeImageFilenameOrUrl(normalizedText))) {
    return {
      kind: 'image',
      alt: deriveAltFromFilename(images[0].suggestedName),
      image: images[0],
    };
  }

  // 6. Fallback to plain text.
  if (normalizedText) {
    return {
      kind: 'plain',
      markdown: normalizedText,
      inlineOnly: !normalizedText.includes('\n'),
    };
  }

  // 7. If images exist even with nothing else, return the first image.
  if (images.length > 0) {
    return {
      kind: 'image',
      alt: deriveAltFromFilename(images[0].suggestedName),
      image: images[0],
    };
  }

  return { kind: 'empty' };
}

async function readBlobAsBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  }
  const buf = await new Response(blob).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Extracts image payloads from a browser `DataTransfer` (clipboard items / files).
 */
export async function extractClipboardImages(
  dataTransfer: DataTransfer | null | undefined
): Promise<ClipboardImagePayload[]> {
  if (!dataTransfer) return [];

  const files: File[] = [];

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item.kind === 'file' && item.type && item.type.toLowerCase().startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }

  if (files.length === 0 && dataTransfer.files && dataTransfer.files.length > 0) {
    for (let i = 0; i < dataTransfer.files.length; i++) {
      const file = dataTransfer.files[i];
      if (file && file.type && file.type.toLowerCase().startsWith('image/')) {
        files.push(file);
      }
    }
  }

  const payloads: ClipboardImagePayload[] = [];
  for (const file of files) {
    try {
      const bytes = await readBlobAsBytes(file);
      payloads.push({
        mime: file.type || 'image/png',
        bytes,
        suggestedName: file.name || undefined,
      });
    } catch {
      // Skip unreadable clipboard file entries.
    }
  }

  return payloads;
}

/**
 * Reads `text/html`, `text/plain`, and any image payloads from a `DataTransfer`
 * into a `ClipboardConvertInput` ready for `convertClipboardToMarkdown`.
 */
export async function readClipboardConvertInput(
  dataTransfer: DataTransfer | null | undefined,
  options?: { plainTextOnly?: boolean; selectedText?: string }
): Promise<ClipboardConvertInput> {
  if (!dataTransfer) {
    return {
      plainTextOnly: options?.plainTextOnly,
      selectedText: options?.selectedText,
    };
  }

  const html = dataTransfer.getData?.('text/html') || undefined;
  const text = dataTransfer.getData?.('text/plain') || undefined;
  const images = await extractClipboardImages(dataTransfer);

  return {
    html,
    text,
    images,
    plainTextOnly: options?.plainTextOnly,
    selectedText: options?.selectedText,
  };
}
