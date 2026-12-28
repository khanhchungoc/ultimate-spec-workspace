import type {
  RemoteCliErrorCode,
  RemoteCommentItem,
  RemoteTicketRef,
  RemoteTrackerPlatform,
} from './remoteComments.ts';

export const REMOTE_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export interface RemoteImageAttachment {
  /** Stable local token/key for matching inline placeholders (e.g. 'img-0'). */
  token: string;
  /** Original remote URL (ADO attachment URL or Jira image URL), when present. */
  url?: string;
  /** Jira attachment/media ID when present in ADF media nodes. */
  attachmentId?: string;
  /** Alt text or filename for display and fallback links. */
  alt: string;
}

export interface RemotePastedImage {
  name: string;
  mimeType: string;
  /** Base64 payload (without data:... prefix). */
  base64: string;
}

export interface RemoteReplyAuthorTarget {
  name: string;
  accountId?: string;
}

export interface RemoteCommentPostPayload {
  ticket: RemoteTicketRef;
  markdown: string;
  /** Jira threaded reply parent comment ID. */
  parentId?: string;
  /** Target commenter for ADO @mention tagging. */
  replyTo?: RemoteReplyAuthorTarget;
  /** Optional pasted images to upload and embed. */
  images?: RemotePastedImage[];
}

export interface RemoteCommentPostResult {
  ok: boolean;
  comment?: RemoteCommentItem;
  errorCode?: RemoteCliErrorCode;
  errorMessage?: string;
  /** True when the remote platform or CLI blocked image attachment upload. */
  imageUploadBlocked?: boolean;
}

export interface RemoteImageFetchRequest {
  platform: RemoteTrackerPlatform;
  ticket: RemoteTicketRef;
  imageUrl?: string;
  attachmentId?: string;
}

export interface RemoteImageFetchResult {
  ok: boolean;
  dataUrl?: string;
  mimeType?: string;
  errorMessage?: string;
}

export function escapeRemoteHtmlAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function decodeRemoteHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function sanitizeRemoteHref(rawHref: string, allowMailto = true): string | null {
  const decoded = decodeRemoteHtmlEntities(rawHref).trim();
  if (!decoded) return null;
  if (/^https?:\/\/\S+$/i.test(decoded)) return decoded;
  if (allowMailto && /^mailto:[^\s]+$/i.test(decoded)) return decoded;
  return null;
}

export function readRemoteHtmlAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i');
  const match = re.exec(attrs);
  return match ? decodeRemoteHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '') : undefined;
}

export function resolveJiraImageUrl(rawUrl: string, ticketUrl?: string): string | null {
  const direct = sanitizeRemoteHref(rawUrl, false);
  if (direct) return direct;
  const trimmed = decodeRemoteHtmlEntities(rawUrl).trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || !ticketUrl) return null;
  const originMatch = /^(https?:\/\/[^/?#]+)/i.exec(ticketUrl.trim());
  if (!originMatch) return null;
  return sanitizeRemoteHref(`${originMatch[1]}${trimmed}`, false);
}

function inferRemoteImageAlt(url: string, fallback: string): string {
  const fileMatch = /[?&]filename=([^&#]+)/i.exec(url);
  if (fileMatch) {
    try { return decodeURIComponent(fileMatch[1].replace(/\+/g, ' ')).trim() || fallback; }
    catch { return fileMatch[1].trim() || fallback; }
  }
  const pathOnly = url.split(/[?#]/)[0];
  const seg = pathOnly.split('/').filter(Boolean).pop();
  if (seg && /\.[A-Za-z0-9]{2,5}$/.test(seg)) {
    try { return decodeURIComponent(seg).trim() || fallback; }
    catch { return seg.trim() || fallback; }
  }
  return fallback;
}

function formatAdoInlineMarkdown(line: string): string {
  const codeTokens: string[] = [];
  const linkTokens: string[] = [];
  let working = line.replace(/`([^`]+)`/g, (_, code: string) => {
    codeTokens.push(`<code>${escapeRemoteHtmlAttr(code)}</code>`);
    return `\u0000CODE${codeTokens.length - 1}\u0000`;
  });
  working = working.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, labelRaw: string, urlRaw: string) => {
    const safeHref = sanitizeRemoteHref(urlRaw, false);
    if (!safeHref) return full;
    linkTokens.push(`<a href="${escapeRemoteHtmlAttr(safeHref)}">${escapeRemoteHtmlAttr(labelRaw)}</a>`);
    return `\u0000LINK${linkTokens.length - 1}\u0000`;
  });
  return escapeRemoteHtmlAttr(working)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] ?? '')
    .replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)] ?? '');
}

function buildAdoMentionHtml(replyTo: RemoteReplyAuthorTarget): string {
  const cleanName = (replyTo.name ?? '').trim().replace(/^@+/, '');
  if (!cleanName) return '';
  const accountId = (replyTo.accountId ?? '').trim();
  if (accountId && /^[A-Za-z0-9._:{}-]+$/.test(accountId)) {
    return `<a href="#" data-vss-mention="version:2.0,${escapeRemoteHtmlAttr(accountId)}">@${escapeRemoteHtmlAttr(cleanName)}</a>`;
  }
  return `<strong>@${escapeRemoteHtmlAttr(cleanName)}</strong>`;
}

export function markdownToAdoCommentHtml(
  markdown: string,
  opts?: { replyTo?: RemoteReplyAuthorTarget; uploadedImages?: readonly { url: string; alt?: string }[] }
): string {
  const lines = (markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks: { kind: 'p' | 'ul' | 'ol'; html: string }[] = [];

  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      for (; i < lines.length && /^\s*[-*+]\s+/.test(lines[i]); i++) {
        items.push(`<li>${formatAdoInlineMarkdown(lines[i].replace(/^\s*[-*+]\s+/, ''))}</li>`);
      }
      blocks.push({ kind: 'ul', html: `<ul>${items.join('')}</ul>` });
    } else if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      for (; i < lines.length && /^\s*\d+\.\s+/.test(lines[i]); i++) {
        items.push(`<li>${formatAdoInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
      }
      blocks.push({ kind: 'ol', html: `<ol>${items.join('')}</ol>` });
    } else {
      const pLines: string[] = [];
      for (; i < lines.length && lines[i].trim() && !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i]); i++) {
        pLines.push(formatAdoInlineMarkdown(lines[i]));
      }
      blocks.push({ kind: 'p', html: `<p>${pLines.join('<br/>')}</p>` });
    }
  }

  const mentionHtml = opts?.replyTo ? buildAdoMentionHtml(opts.replyTo) : '';
  if (mentionHtml) {
    if (blocks.length === 0) blocks.push({ kind: 'p', html: `<p>${mentionHtml}</p>` });
    else if (blocks[0].kind === 'p') blocks[0].html = blocks[0].html.replace(/^<p>/, `<p>${mentionHtml} `);
    else blocks.unshift({ kind: 'p', html: `<p>${mentionHtml}</p>` });
  }

  for (const img of opts?.uploadedImages ?? []) {
    const safeUrl = sanitizeRemoteHref(img.url ?? '', false);
    if (!safeUrl) continue;
    const alt = (img.alt ?? '').trim() || 'image';
    blocks.push({ kind: 'p', html: `<p><img src="${escapeRemoteHtmlAttr(safeUrl)}" alt="${escapeRemoteHtmlAttr(alt)}" /></p>` });
  }

  return blocks.map((b) => b.html).join('');
}

export function formatJiraReplyMarkdown(
  markdown: string,
  uploadedImages?: readonly { filename: string; url?: string }[]
): string {
  const lines = (markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start += 1;
  let end = lines.length;
  while (end > start && !lines[end - 1].trim()) end -= 1;
  const body = lines.slice(start, end).join('\n');

  const imageLines: string[] = [];
  for (const img of uploadedImages ?? []) {
    const rawName = (img.filename ?? '').trim() || 'image';
    const alt = rawName.replace(/[\[\]\r\n]/g, '') || 'image';
    const safeUrl = img.url ? sanitizeRemoteHref(img.url, false) : null;
    const target = safeUrl ?? rawName.replace(/[()\r\n]/g, '');
    imageLines.push(`![${alt}](${target})`);
  }

  if (body && imageLines.length > 0) return `${body}\n\n${imageLines.join('\n')}`;
  if (imageLines.length > 0) return imageLines.join('\n');
  return body;
}

export function extractAdoImagesFromHtml(rawHtml: string): RemoteImageAttachment[] {
  const raw = (rawHtml ?? '').trim();
  if (!raw || !/<[a-z][\s\S]*>/i.test(raw)) return [];
  const cleaned = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg)\b[^>]*\/?>/gi, '');
  const images: RemoteImageAttachment[] = [];
  for (const match of cleaned.matchAll(/<img\b([^>]*)\/?>/gi)) {
    const attrs = match[1] ?? '';
    const src = readRemoteHtmlAttr(attrs, 'src');
    const safeSrc = src ? sanitizeRemoteHref(src, false) : null;
    if (!safeSrc) continue;
    const rawAlt = readRemoteHtmlAttr(attrs, 'alt')?.trim() ?? '';
    images.push({
      token: `ado-img-${images.length}`,
      url: safeSrc,
      alt: rawAlt || inferRemoteImageAlt(safeSrc, 'image'),
    });
  }
  return images;
}

interface JiraAdfNodeLike {
  type?: unknown;
  attrs?: Record<string, unknown>;
  content?: unknown;
}

function collectJiraAdfImages(node: unknown, ticketUrl: string | undefined, out: RemoteImageAttachment[]): void {
  if (!node || typeof node !== 'object') return;
  const item = node as JiraAdfNodeLike;
  if (item.type === 'media') {
    const attrs = item.attrs && typeof item.attrs === 'object' ? item.attrs : undefined;
    const attachmentId = typeof attrs?.id === 'string' && attrs.id.trim() ? attrs.id.trim() : undefined;
    const rawUrl = typeof attrs?.url === 'string' ? attrs.url : undefined;
    const url = rawUrl ? resolveJiraImageUrl(rawUrl, ticketUrl) ?? undefined : undefined;
    if (attachmentId || url) {
      const rawAlt = typeof attrs?.alt === 'string' ? attrs.alt.trim() : '';
      const rawCollection = typeof attrs?.collection === 'string' ? attrs.collection.trim() : '';
      const alt = rawAlt || rawCollection || (url ? inferRemoteImageAlt(url, 'attachment') : 'attachment');
      out.push({
        token: `jira-img-${out.length}`,
        ...(url ? { url } : {}),
        ...(attachmentId ? { attachmentId } : {}),
        alt,
      });
    }
  }
  if (Array.isArray(item.content)) {
    for (const child of item.content) collectJiraAdfImages(child, ticketUrl, out);
  }
}

function collectJiraMarkdownImages(raw: string, ticketUrl: string | undefined, out: RemoteImageAttachment[]): void {
  const lines = raw.trim().split(/\r?\n/);
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) { inFence = !inFence; continue; }
    if (inFence || !trimmed) continue;
    const strippedLine = /^(#{1,6})\s+(.+)$/.exec(trimmed)?.[2] ?? line.replace(/^\s*(?:>\s?|[-+*]\s+|\d+\.\s+)/, '');
    const withoutCode = strippedLine.replace(/`[^`]+`/g, '');
    for (const match of withoutCode.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)) {
      const url = resolveJiraImageUrl(match[2], ticketUrl);
      if (!url) continue;
      const alt = match[1].trim() || inferRemoteImageAlt(url, 'image');
      out.push({ token: `jira-img-${out.length}`, url, alt });
    }
  }
}

export function extractJiraImagesFromAdfOrMarkdown(rawBody: unknown, ticketUrl?: string): RemoteImageAttachment[] {
  if (rawBody === null || rawBody === undefined) return [];
  const out: RemoteImageAttachment[] = [];
  if (typeof rawBody === 'object') {
    collectJiraAdfImages(rawBody, ticketUrl, out);
    return out;
  }
  collectJiraMarkdownImages(String(rawBody), ticketUrl, out);
  return out;
}
