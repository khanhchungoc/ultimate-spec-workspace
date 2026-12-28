import {
  REMOTE_IMAGE_MAX_BYTES,
  type RemotePastedImage,
  type RemoteReplyAuthorTarget,
} from '../../../shared/src/remoteCommentsReply.ts';
import { createDialog, dialogButton } from './dialogShell.ts';
import { iconSvg } from './icons.ts';

export interface RemoteComposerTarget {
  platform: 'ado' | 'jira';
  /** Jira parent comment ID when replying to a thread. */
  parentId?: string;
  /** Author being replied to (shown as 'Replying to <name>' and used for ADO @mention). */
  replyTo?: RemoteReplyAuthorTarget;
}

export interface RemoteComposerState {
  target: RemoteComposerTarget;
  text: string;
  images: RemotePastedImage[];
  busy: boolean;
  errorMessage: string | null;
}

export interface RemoteComposerOptions {
  target: RemoteComposerTarget;
  initialText?: string;
  initialImages?: RemotePastedImage[];
  errorMessage?: string | null;
  busy?: boolean;
  onDraftChange?: (text: string, images: RemotePastedImage[]) => void;
  onClearReplyTarget?: () => void;
  onCancel: () => void;
  onSubmit: (markdown: string, images: RemotePastedImage[]) => void;
}

const MAX_COMPOSER_TEXTAREA_PX = 160;
const MAX_COMPOSER_IMAGES = 4;
const ALLOWED_COMPOSER_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const COMPOSER_EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

function isAllowedRemoteLightboxSrc(rawSrc: string): boolean {
  const trimmed = rawSrc.trim();
  return /^(https?:\/\/|data:image\/(?:png|jpeg|jpg|gif|webp);base64,)/i.test(trimmed);
}

function syncComposerTextareaHeight(textarea: HTMLTextAreaElement): void {
  textarea.style.height = 'auto';
  const nextHeight = Math.min(textarea.scrollHeight, MAX_COMPOSER_TEXTAREA_PX);
  if (nextHeight > 0) textarea.style.height = `${nextHeight}px`;
}

function applyComposerEnterListContinuation(textarea: HTMLTextAreaElement): boolean {
  const value = textarea.value;
  const start = textarea.selectionStart ?? value.length;
  const end = textarea.selectionEnd ?? value.length;
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNewline = value.indexOf('\n', end);
  const lineEnd = nextNewline === -1 ? value.length : nextNewline;
  const fullLine = value.slice(lineStart, lineEnd);
  const lineBeforeCursor = value.slice(lineStart, start);

  const emptyBullet = /^(\s*)(?:[-*]|\d+\.)\s+$/.exec(fullLine);
  if (emptyBullet && start === end) {
    textarea.value = `${value.slice(0, lineStart)}${value.slice(lineEnd)}`;
    textarea.selectionStart = lineStart;
    textarea.selectionEnd = lineStart;
    return true;
  }

  const ulMatch = /^(\s*)([-*])\s+(.*)$/.exec(lineBeforeCursor);
  if (ulMatch) {
    const insertion = `\n${ulMatch[1]}${ulMatch[2]} `;
    textarea.value = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
    const nextPos = start + insertion.length;
    textarea.selectionStart = nextPos;
    textarea.selectionEnd = nextPos;
    return true;
  }

  const olMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(lineBeforeCursor);
  if (olMatch) {
    const nextNum = Number(olMatch[2]) + 1;
    const insertion = `\n${olMatch[1]}${nextNum}. `;
    textarea.value = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
    const nextPos = start + insertion.length;
    textarea.selectionStart = nextPos;
    textarea.selectionEnd = nextPos;
    return true;
  }

  return false;
}

function toggleComposerBulletList(textarea: HTMLTextAreaElement): void {
  const value = textarea.value;
  const selStart = textarea.selectionStart ?? 0;
  const selEnd = textarea.selectionEnd ?? selStart;
  const blockStart = value.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const endSearchFrom = selEnd > selStart && value[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const nextNewline = value.indexOf('\n', endSearchFrom);
  const blockEnd = nextNewline === -1 ? value.length : nextNewline;
  const lines = value.slice(blockStart, blockEnd).split('\n');

  const bulletRe = /^(\s*)([-*])\s+/;
  const targetLines = lines.some((l) => l.trim().length > 0)
    ? lines.filter((l) => l.trim().length > 0)
    : lines;
  const allBulleted = targetLines.every((l) => bulletRe.test(l));

  const updatedLines = lines.map((line) => {
    if (allBulleted) return line.replace(bulletRe, '$1');
    if (lines.length > 1 && line.trim().length === 0) return line;
    if (bulletRe.test(line)) return line;
    const indentMatch = /^(\s*)(.*)$/.exec(line);
    return `${indentMatch?.[1] ?? ''}- ${indentMatch?.[2] ?? line}`;
  });

  const replacement = updatedLines.join('\n');
  textarea.value = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`;
  if (selStart === selEnd && lines.length === 1) {
    const delta = replacement.length - (blockEnd - blockStart);
    const nextPos = Math.max(blockStart, selStart + delta);
    textarea.selectionStart = nextPos;
    textarea.selectionEnd = nextPos;
  } else {
    textarea.selectionStart = blockStart;
    textarea.selectionEnd = blockStart + replacement.length;
  }
}

function buildComposerTargetBar(
  doc: Document,
  target: RemoteComposerTarget,
  busy: boolean,
  onClear?: () => void
): HTMLElement | null {
  if (!target.replyTo) return null;
  const row = doc.createElement('div');
  row.className = 'sb-remote-composer-target';

  const left = doc.createElement('span');
  left.className = 'sb-remote-composer-target-text';
  const rawName = target.replyTo.name.trim() || 'comment';
  const cleanTag = rawName.replace(/^@+/, '');

  const prefix = doc.createElement('span');
  prefix.textContent = 'Replying to ';
  const nameEl = doc.createElement('span');
  nameEl.className = 'sb-remote-composer-target-name';
  nameEl.textContent = rawName;
  const hint = doc.createElement('span');
  hint.className = 'sb-remote-composer-target-hint';
  hint.textContent = target.platform === 'ado' ? `(tags @${cleanTag})` : '(thread)';

  left.append(prefix, nameEl, hint);
  row.appendChild(left);

  if (onClear) {
    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'sb-icon-btn is-sm sb-remote-composer-clear';
    clearBtn.setAttribute('aria-label', 'Clear reply target');
    clearBtn.title = 'Clear reply target';
    clearBtn.disabled = busy;
    clearBtn.innerHTML = iconSvg('close', 12);
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClear();
    });
    row.appendChild(clearBtn);
  }
  return row;
}

function readPastedImageFile(
  file: File,
  mime: string,
  indexHint: number,
  onDone: (img: RemotePastedImage) => void,
  onFail: (message: string) => void
): void {
  const ext = COMPOSER_EXT_BY_MIME[mime] ?? 'png';
  const name = file.name.trim() || `pasted-image-${indexHint}.${ext}`;
  if (file.size > REMOTE_IMAGE_MAX_BYTES) {
    const maxMb = Math.round(REMOTE_IMAGE_MAX_BYTES / (1024 * 1024));
    onFail(`Image "${name}" exceeds the ${maxMb} MB limit.`);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const raw = typeof reader.result === 'string' ? reader.result : '';
    const match = /^data:([^;,]+);base64,(.+)$/i.exec(raw);
    const base64 = match?.[2]?.replace(/\s+/g, '') ?? '';
    if (!match || !base64) {
      onFail('Could not read the pasted image.');
      return;
    }
    const detectedMime = match[1].toLowerCase();
    const mimeType = ALLOWED_COMPOSER_IMAGE_MIMES.has(detectedMime) ? detectedMime : mime;
    onDone({ name, mimeType, base64 });
  };
  reader.onerror = () => {
    onFail('Could not read the pasted image.');
  };
  reader.readAsDataURL(file);
}

function createComposerImageChip(
  doc: Document,
  img: RemotePastedImage,
  busy: boolean,
  onPreview: (dataUrl: string, name: string) => void,
  onRemove: () => void
): HTMLElement {
  const chip = doc.createElement('div');
  chip.className = 'sb-remote-image-chip';
  const dataUrl = `data:${img.mimeType};base64,${img.base64}`;

  const thumbBtn = doc.createElement('button');
  thumbBtn.type = 'button';
  thumbBtn.className = 'sb-remote-image-thumb-btn';
  thumbBtn.setAttribute('aria-label', `Preview ${img.name}`);
  thumbBtn.title = `Preview ${img.name}`;
  const thumb = doc.createElement('img');
  thumb.className = 'sb-remote-image-thumb';
  thumb.src = dataUrl;
  thumb.alt = img.name;
  thumbBtn.appendChild(thumb);
  thumbBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onPreview(dataUrl, img.name);
  });

  const nameEl = doc.createElement('span');
  nameEl.className = 'sb-remote-image-name sb-truncate';
  nameEl.textContent = img.name;
  nameEl.title = img.name;

  const removeBtn = doc.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'sb-icon-btn is-sm sb-remote-image-remove';
  removeBtn.setAttribute('aria-label', `Remove ${img.name}`);
  removeBtn.title = 'Remove image';
  removeBtn.disabled = busy;
  removeBtn.innerHTML = iconSvg('close', 12);
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onRemove();
  });

  chip.append(thumbBtn, nameEl, removeBtn);
  return chip;
}

export function createRemoteCommentsComposer(doc: Document, opts: RemoteComposerOptions): HTMLElement {
  const busy = Boolean(opts.busy);
  const images: RemotePastedImage[] = opts.initialImages ? [...opts.initialImages] : [];
  let localError: string | null = null;

  const root = doc.createElement('div');
  root.className = 'sb-remote-composer';

  const targetBar = buildComposerTargetBar(doc, opts.target, busy, opts.onClearReplyTarget);
  if (targetBar) root.appendChild(targetBar);

  const textarea = doc.createElement('textarea');
  textarea.className = 'sb-remote-composer-textarea';
  textarea.rows = 2;
  textarea.placeholder = 'Write a reply... (Ctrl+Enter to post, paste image)';
  textarea.setAttribute('aria-label', 'Write a reply');
  textarea.value = opts.initialText ?? '';
  textarea.disabled = busy;

  const chipsWrap = doc.createElement('div');
  chipsWrap.className = 'sb-remote-image-chips';

  const errorEl = doc.createElement('div');
  errorEl.className = 'sb-remote-error-note sb-remote-composer-error';
  errorEl.setAttribute('role', 'alert');

  const submitBtn = doc.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'sb-btn sb-btn-compact primary sb-remote-composer-submit';
  submitBtn.textContent = busy
    ? 'Posting...'
    : opts.target.platform === 'ado'
      ? 'Post to Azure DevOps'
      : 'Post to Jira';

  const syncSubmitState = () => {
    submitBtn.disabled = busy || (textarea.value.trim().length === 0 && images.length === 0);
  };

  const renderError = () => {
    const activeError = opts.errorMessage || localError;
    if (activeError) {
      errorEl.textContent = activeError;
      errorEl.hidden = false;
      textarea.classList.add('is-error');
    } else {
      errorEl.textContent = '';
      errorEl.hidden = true;
      textarea.classList.remove('is-error');
    }
  };

  const renderChips = () => {
    chipsWrap.innerHTML = '';
    chipsWrap.hidden = images.length === 0;
    const dialogHost = (): HTMLElement => (root.closest('.sb-root') as HTMLElement | null) ?? doc.body;
    images.forEach((img, idx) => {
      chipsWrap.appendChild(
        createComposerImageChip(
          doc,
          img,
          busy,
          (dataUrl, alt) => openRemoteImageLightbox(dialogHost(), dataUrl, alt),
          () => {
            if (busy) return;
            images.splice(idx, 1);
            localError = null;
            renderChips();
            renderError();
            syncSubmitState();
            opts.onDraftChange?.(textarea.value, [...images]);
          }
        )
      );
    });
  };

  textarea.addEventListener('input', () => {
    if (localError) {
      localError = null;
      renderError();
    }
    syncComposerTextareaHeight(textarea);
    syncSubmitState();
    opts.onDraftChange?.(textarea.value, [...images]);
  });

  textarea.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!busy && (textarea.value.trim().length > 0 || images.length > 0)) {
        opts.onSubmit(textarea.value, [...images]);
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
      if (applyComposerEnterListContinuation(textarea)) {
        e.preventDefault();
        syncComposerTextareaHeight(textarea);
        syncSubmitState();
        opts.onDraftChange?.(textarea.value, [...images]);
      }
    }
  });

  textarea.addEventListener('paste', (e) => {
    e.stopPropagation();
    const dt = e.clipboardData;
    if (!dt) return;
    const plainText = dt.getData('text/plain') ?? '';
    const collectedFiles: File[] = [];
    const seen = new Set<string>();
    const addFile = (file: File | null) => {
      if (!file) return;
      const key = `${file.name}:${file.size}:${file.type}`;
      if (seen.has(key)) return;
      seen.add(key);
      collectedFiles.push(file);
    };
    for (const item of Array.from(dt.items ?? [])) {
      if (item.kind === 'file' || item.type.toLowerCase().startsWith('image/')) {
        addFile(item.getAsFile());
      }
    }
    for (const file of Array.from(dt.files ?? [])) {
      addFile(file);
    }

    const imageFiles = collectedFiles.filter((f) => f.type.toLowerCase().startsWith('image/'));
    if (imageFiles.length === 0) return;
    // When copying rich text/tables (e.g. Word/Excel/web), both text and a bitmap may exist; keep text paste intact.
    if (plainText.trim().length > 0 && (dt.getData('text/html') ?? '').length > 0) return;

    const supported = imageFiles.filter((f) => ALLOWED_COMPOSER_IMAGE_MIMES.has(f.type.toLowerCase()));
    if (supported.length === 0) {
      if (!plainText.trim()) {
        e.preventDefault();
        localError = 'Unsupported image format. Paste a PNG, JPEG, GIF, or WebP image.';
        renderError();
      }
      return;
    }

    if (!plainText.trim()) e.preventDefault();
    if (busy) return;
    if (images.length >= MAX_COMPOSER_IMAGES) {
      localError = `You can attach up to ${MAX_COMPOSER_IMAGES} images per reply.`;
      renderError();
      return;
    }

    localError = null;
    renderError();
    let remainingSlots = MAX_COMPOSER_IMAGES - images.length;
    for (const file of supported) {
      if (remainingSlots <= 0) {
        localError = `You can attach up to ${MAX_COMPOSER_IMAGES} images per reply.`;
        renderError();
        break;
      }
      if (file.size > REMOTE_IMAGE_MAX_BYTES) {
        const maxMb = Math.round(REMOTE_IMAGE_MAX_BYTES / (1024 * 1024));
        localError = `Image "${file.name.trim() || 'pasted image'}" exceeds the ${maxMb} MB limit.`;
        renderError();
        continue;
      }
      remainingSlots -= 1;
      const mime = file.type.toLowerCase() || 'image/png';
      readPastedImageFile(
        file,
        mime,
        images.length + 1,
        (img) => {
          if (images.length >= MAX_COMPOSER_IMAGES) {
            localError = `You can attach up to ${MAX_COMPOSER_IMAGES} images per reply.`;
            renderError();
            return;
          }
          images.push(img);
          renderChips();
          syncSubmitState();
          opts.onDraftChange?.(textarea.value, [...images]);
        },
        (msg) => {
          localError = msg;
          renderError();
        }
      );
    }
  });

  const footer = doc.createElement('div');
  footer.className = 'sb-remote-composer-footer';

  const tools = doc.createElement('div');
  tools.className = 'sb-remote-composer-tools';
  const bulletBtn = doc.createElement('button');
  bulletBtn.type = 'button';
  bulletBtn.className = 'sb-icon-btn is-sm sb-remote-composer-bullet-btn';
  bulletBtn.setAttribute('aria-label', 'Bullet list');
  bulletBtn.title = 'Bullet list';
  bulletBtn.disabled = busy;
  bulletBtn.innerHTML = iconSvg('list-ul', 14);
  bulletBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (busy) return;
    toggleComposerBulletList(textarea);
    syncComposerTextareaHeight(textarea);
    syncSubmitState();
    textarea.focus();
    opts.onDraftChange?.(textarea.value, [...images]);
  });

  const pasteHint = doc.createElement('span');
  pasteHint.className = 'sb-remote-composer-hint';
  pasteHint.textContent = 'Paste image';
  tools.append(bulletBtn, pasteHint);

  const actions = doc.createElement('div');
  actions.className = 'sb-remote-composer-actions';
  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'sb-remote-quiet-btn sb-remote-composer-cancel';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.disabled = busy;
  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!busy) opts.onCancel();
  });

  submitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (busy || (textarea.value.trim().length === 0 && images.length === 0)) return;
    opts.onSubmit(textarea.value, [...images]);
  });

  actions.append(cancelBtn, submitBtn);
  footer.append(tools, actions);

  root.append(textarea, chipsWrap, errorEl, footer);
  renderChips();
  renderError();
  syncSubmitState();
  if (textarea.value) {
    queueMicrotask(() => syncComposerTextareaHeight(textarea));
  }
  return root;
}

export function openRemoteImageLightbox(
  container: HTMLElement,
  src: string,
  alt: string,
  openOriginalUrl?: () => void
): void {
  const cleanAlt = alt.trim();
  const dialog = createDialog<void>(container, {
    kind: 'remote-image-lightbox',
    title: 'Image preview',
    className: 'sb-remote-lightbox',
  });
  const { box, make } = dialog;

  const head = make('div', 'sb-dialog-head sb-remote-lightbox-head');
  head.appendChild(dialog.title);

  const figure = make('figure', 'sb-remote-lightbox-figure');
  if (isAllowedRemoteLightboxSrc(src)) {
    const img = make('img', 'sb-remote-lightbox-img');
    img.src = src.trim();
    img.alt = cleanAlt || 'Comment image';
    figure.appendChild(img);
  } else {
    figure.appendChild(make('p', 'sb-remote-error-note', 'Unable to preview this image.'));
  }
  if (cleanAlt) {
    figure.appendChild(make('figcaption', 'sb-remote-lightbox-caption', cleanAlt));
  }

  const actions = make('div', 'sb-dialog-actions sb-remote-lightbox-actions');
  let openBtn: HTMLButtonElement | null = null;
  if (openOriginalUrl) {
    openBtn = make('button', 'sb-remote-link-btn sb-remote-lightbox-open');
    openBtn.type = 'button';
    openBtn.innerHTML = `${iconSvg('external', 12)}<span>Open in browser</span>`;
    openBtn.addEventListener('click', () => openOriginalUrl());
    actions.appendChild(openBtn);
  }

  const closeBtn = dialogButton(make, 'Close', 'primary', () => dialog.close(null));
  actions.appendChild(closeBtn);
  box.append(head, figure, actions);

  dialog.show({
    focus: closeBtn,
    stops: () => (openBtn ? [openBtn, closeBtn] : [closeBtn]),
    escapeAnywhere: true,
  });
}
