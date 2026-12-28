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
import { iconSvg } from './icons.ts';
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
  const { bodyEl, ticket, comment, cache, fetchImage, openExternalUrl } = opts;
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

    placeholder.classList.add('sb-remote-inline-img-loading');
    void fetchImage({
      platform: ticket.platform,
      ticket,
      ...(img.url ? { imageUrl: img.url } : {}),
      ...(img.attachmentId ? { attachmentId: img.attachmentId } : {}),
    }).then(
      (res) => {
        placeholder.classList.remove('sb-remote-inline-img-loading');
        if (!res.ok || !res.dataUrl) {
          cache.set(key, null);
          return;
        }
        cache.set(key, res.dataUrl);
        if (placeholder.isConnected) {
          mountInlineImageButton(placeholder, res.dataUrl, img, ticket, openExternalUrl);
        }
      },
      () => {
        placeholder.classList.remove('sb-remote-inline-img-loading');
        cache.set(key, null);
      }
    );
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
  fetchImage?: (req: RemoteImageFetchRequest) => Promise<RemoteImageFetchResult>;
  onOpenExternal: (url: string) => void;
  onCiteToAi: (text: string, specPath: string) => void;
  onReply?: () => void;
}

export function buildRemoteCommentRowEl(doc: Document, opts: RemoteCommentRowOpts): HTMLElement {
  const row = doc.createElement(opts.isReply ? 'div' : 'article');
  row.className = opts.isReply ? 'sb-remote-comment-reply' : 'sb-remote-comment-row';

  const meta = doc.createElement('div');
  meta.className = 'sb-remote-comment-meta';
  const author = doc.createElement('span');
  author.className = 'sb-remote-comment-author sb-truncate';
  author.textContent = opts.comment.author || 'Unknown author';

  const right = doc.createElement('div');
  right.className = 'sb-remote-comment-meta-right';
  const when = formatWhen(opts.comment.createdAt, opts.now);
  const time = doc.createElement('time');
  time.className = 'sb-remote-comment-date';
  time.textContent = when.label;
  time.dateTime = opts.comment.createdAt;
  time.title = when.title;
  right.append(time);

  if (opts.onReply) {
    const replyBtn = doc.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'sb-remote-cite-btn';
    replyBtn.textContent = 'Reply';
    replyBtn.setAttribute('aria-label', `Reply to ${opts.comment.author || 'comment'}`);
    replyBtn.addEventListener('click', (e) => { e.stopPropagation(); opts.onReply?.(); });
    right.append(replyBtn);
  }

  const citeLabel = opts.canSendToChat ? 'Cite to AI' : 'Copy for AI';
  const citeBtn = doc.createElement('button');
  citeBtn.type = 'button';
  citeBtn.className = 'sb-remote-cite-btn';
  citeBtn.title = citeLabel;
  citeBtn.setAttribute('aria-label', citeLabel);
  citeBtn.innerHTML = `${iconSvg(opts.canSendToChat ? 'cite' : 'copy', 12)}<span>${escapeHtml(citeLabel)}</span>`;
  citeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onCiteToAi(formatRemoteCommentForChat(opts.specPath, opts.ticket, opts.comment, opts.parentComment), opts.specPath);
  });
  right.append(citeBtn);
  meta.append(author, right);

  const body = doc.createElement('div');
  body.className = 'sb-remote-comment-body';
  body.innerHTML = sanitizeRemoteCommentHtml(opts.comment.bodyHtml, opts.comment.bodyText);
  body.addEventListener('click', (e) => {
    const anchor = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
    const rawHref = anchor?.getAttribute('href') ?? '';
    if (anchor && /^(https?:|mailto:)/i.test(rawHref)) { e.preventDefault(); opts.onOpenExternal(rawHref); }
  });
  hydrateRemoteInlineImages({
    bodyEl: body, ticket: opts.ticket, comment: opts.comment,
    cache: opts.imageCache, fetchImage: opts.fetchImage, openExternalUrl: opts.onOpenExternal,
  });

  row.append(meta, body);
  return row;
}
