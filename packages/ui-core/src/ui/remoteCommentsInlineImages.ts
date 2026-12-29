/** Inline image hydration, click-to-zoom, and flat comment row rendering for remote ADO/Jira comments. */
import DOMPurify from 'dompurify';
import {
  formatRemoteCommentForChat,
  type RemoteCommentItem,
  type RemoteTicketRef,
} from '../../../shared/src/remoteComments.ts';
import type {
  RemoteImageAttachment,
  RemoteImageFetchRequest,
  RemoteImageFetchResult,
} from '../../../shared/src/remoteCommentsReply.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { buildCommentLine, buildCommentTool } from './commentRow.ts';
import { openRemoteImageLightbox } from './remoteCommentsComposer.ts';

const ALLOWED_TAGS = [
  'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'code', 'pre',
  'blockquote', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'span', 'del',
];
const ALLOWED_ATTR = ['href', 'title', 'target', 'rel', 'data-remote-img'];

export function sanitizeRemoteCommentHtml(rawHtml: string, fallbackText: string): string {
  const source = rawHtml.trim();
  if (!source) {
    return fallbackText.trim() ? `<p>${escapeHtml(fallbackText.trim()).replace(/\r?\n/g, '<br>')}</p>` : '';
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    return DOMPurify.sanitize(source, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: true,
    });
  }
  return `<p>${escapeHtml(fallbackText.trim() || source)}</p>`;
}

export interface RemoteInlineImageHydrateOpts {
  bodyEl: HTMLElement;
  ticket: RemoteTicketRef;
  comment: RemoteCommentItem;
  cache: Map<string, string | null>;
  inFlight?: Map<string, Promise<string | null>>;
  fetchImage?: (req: RemoteImageFetchRequest) => Promise<RemoteImageFetchResult>;
  openExternalUrl: (url: string) => void;
}

function imageCacheKey(ticket: RemoteTicketRef, img: RemoteImageAttachment): string {
  return `${ticket.platform}:${ticket.id}:${img.attachmentId ?? img.url ?? img.token}`;
}

function mountInlineImageButton(
  placeholder: Element,
  dataUrl: string,
  img: RemoteImageAttachment,
  ticket: RemoteTicketRef,
  openExternalUrl: (url: string) => void
): void {
  const doc = placeholder.ownerDocument;
  const wrap = doc.createElement('div');
  wrap.className = 'sb-remote-inline-img-wrap';

  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'sb-remote-inline-img-btn';
  btn.title = img.alt ? `Zoom image: ${img.alt}` : 'Zoom image';

  const el = doc.createElement('img');
  el.className = 'sb-remote-inline-img';
  el.src = dataUrl;
  el.alt = img.alt || 'Remote comment image';
  el.loading = 'lazy';
  btn.appendChild(el);

  const openOriginal = () => openExternalUrl(img.url || ticket.url);
  btn.addEventListener('click', () => {
    openRemoteImageLightbox(doc.body, dataUrl, img.alt || 'Image', openOriginal);
  });

  wrap.appendChild(btn);
  placeholder.replaceWith(wrap);
}

export function hydrateRemoteInlineImages(opts: RemoteInlineImageHydrateOpts): void {
  const { bodyEl, ticket, comment, cache, inFlight, fetchImage, openExternalUrl } = opts;
  if (!fetchImage || !comment.images?.length) return;

  const byToken = new Map<string, RemoteImageAttachment>();
  for (const img of comment.images) byToken.set(img.token, img);

  const placeholders = bodyEl.querySelectorAll<HTMLElement>('[data-remote-img]');
  placeholders.forEach((placeholder) => {
    const token = placeholder.getAttribute('data-remote-img') ?? '';
    const img = byToken.get(token);
    if (!img || (!img.url && !img.attachmentId)) return;

    const key = imageCacheKey(ticket, img);
    if (cache.has(key)) {
      const cached = cache.get(key);
      if (cached) mountInlineImageButton(placeholder, cached, img, ticket, openExternalUrl);
      return;
    }

    let reqPromise = inFlight?.get(key);
    if (!reqPromise) {
      reqPromise = fetchImage({
        platform: ticket.platform,
        ticket,
        ...(img.url ? { imageUrl: img.url } : {}),
        ...(img.attachmentId ? { attachmentId: img.attachmentId } : {}),
      }).then(
        (res) => {
          const val = res.ok && res.dataUrl ? res.dataUrl : null;
          cache.set(key, val);
          return val;
        },
        () => {
          cache.set(key, null);
          return null;
        }
      ).finally(() => {
        inFlight?.delete(key);
      });
      inFlight?.set(key, reqPromise);
    }

    placeholder.classList.add('sb-remote-inline-img-loading');
    void reqPromise.then((dataUrl) => {
      placeholder.classList.remove('sb-remote-inline-img-loading');
      if (dataUrl && placeholder.isConnected) {
        mountInlineImageButton(placeholder, dataUrl, img, ticket, openExternalUrl);
      }
    });
  });
}

function formatWhen(iso: string, now: number): { label: string; title: string } {
  const parsed = new Date(iso);
  const ts = parsed.getTime();
  if (Number.isNaN(ts)) return { label: iso, title: iso };
  const full = parsed.toLocaleString();
  const mins = Math.round((now - ts) / 60_000);
  if (mins >= 0 && mins < 1) return { label: 'Just now', title: full };
  if (mins >= 1 && mins < 60) return { label: `${mins}m ago`, title: full };
  const hours = Math.round(mins / 60);
  if (hours >= 1 && hours < 24) return { label: `${hours}h ago`, title: full };
  const days = Math.round(hours / 24);
  if (days >= 1 && days < 7) return { label: `${days}d ago`, title: full };
  return { label: parsed.toLocaleDateString(), title: full };
}

export interface RemoteCommentRowOpts {
  comment: RemoteCommentItem;
  parentComment?: RemoteCommentItem;
  ticket: RemoteTicketRef;
  specPath: string;
  canSendToChat: boolean;
  now: number;
  isReply: boolean;
  imageCache: Map<string, string | null>;
  inFlightImages?: Map<string, Promise<string | null>>;
  fetchImage?: (req: RemoteImageFetchRequest) => Promise<RemoteImageFetchResult>;
  onOpenExternal: (url: string) => void;
  onCiteToAi: (text: string, specPath: string) => void;
  onReply?: () => void;
}

export function buildRemoteCommentRowEl(doc: Document, opts: RemoteCommentRowOpts): HTMLElement {
  const row = doc.createElement(opts.isReply ? 'div' : 'article');
  row.className = opts.isReply ? 'sb-remote-comment-reply' : 'sb-comment-thread sb-remote-comment-row';
  const entry = doc.createElement('div');
  entry.className = 'sb-comment-entry';

  const when = formatWhen(opts.comment.createdAt, opts.now);
  const { line, tools } = buildCommentLine(doc, {
    author: opts.comment.author || 'Unknown author',
    neutral: !opts.comment.author,
    date: { ...when, iso: opts.comment.createdAt },
  });
  if (opts.onReply) {
    tools.append(buildCommentTool(doc, 'reply', `Reply to ${opts.comment.author || 'comment'}`, () => opts.onReply?.(), 'sb-remote-reply-btn'));
  }
  tools.append(buildCommentTool(doc, opts.canSendToChat ? 'cite' : 'copy', opts.canSendToChat ? 'Cite to AI' : 'Copy for AI', () => {
    opts.onCiteToAi(formatRemoteCommentForChat(opts.specPath, opts.ticket, opts.comment, opts.parentComment), opts.specPath);
  }, 'sb-remote-cite-btn'));

  const body = doc.createElement('div');
  body.className = 'sb-comment-text sb-remote-comment-body';
  body.innerHTML = sanitizeRemoteCommentHtml(opts.comment.bodyHtml, opts.comment.bodyText);
  body.addEventListener('click', (e) => {
    const anchor = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
    const rawHref = anchor?.getAttribute('href') ?? '';
    if (anchor && /^(https?:|mailto:)/i.test(rawHref)) { e.preventDefault(); opts.onOpenExternal(rawHref); }
  });
  hydrateRemoteInlineImages({
    bodyEl: body, ticket: opts.ticket, comment: opts.comment,
    cache: opts.imageCache, inFlight: opts.inFlightImages, fetchImage: opts.fetchImage, openExternalUrl: opts.onOpenExternal,
  });

  entry.append(line, body);
  row.append(entry);
  return row;
}
