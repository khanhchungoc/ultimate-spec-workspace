import { iconSvg, type IconName } from './icons.ts';

export interface ReviewTrayItem {
  id: string;
  location: string;
  preview: string;
  comment: string;
  /** Object URL of the snip PNG. */
  thumbnailUrl?: string;
}

export interface ReviewTrayCallbacks {
  onEditComment(id: string, comment: string): void;
  onRemove(id: string): void;
  onMove(id: string, delta: -1 | 1): void;
  onReveal(id: string): void;
  onCopyImage?(id: string): void;
  onCopyAll(): void;
  onExit(): void;
}

export interface ReviewTrayController {
  el: HTMLElement;
  render(items: readonly ReviewTrayItem[]): void;
  /** Shows a dismissable warning above the notes list; null clears it. */
  showNotice(text: string | null): void;
  destroy(): void;
}

export interface AnchorRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface NoteComposerOptions {
  anchorRect: AnchorRect;
  /** Short quote of the text being commented on (text, table and block notes). */
  quote?: string;
  /** Object URL of the snip image being commented on. */
  imageUrl?: string;
  /** Plain label, e.g. the file name for whole-file notes. */
  label?: string;
  initialComment?: string;
  /** Element to mount into (must sit inside the themed app root). Defaults to doc.body. */
  host?: HTMLElement;
  onSubmit(comment: string): void;
  onCancel(): void;
}

const VIEWPORT_MARGIN = 8;

/** Places a popover below the anchor, flips above when short on room, and clamps to the viewport. */
export function computeComposerPosition(
  anchor: AnchorRect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 8
): { top: number; left: number } {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));
  let top = anchor.bottom + gap;
  if (top + size.height > viewport.height - VIEWPORT_MARGIN) {
    const above = anchor.top - gap - size.height;
    if (above >= VIEWPORT_MARGIN) top = above;
  }
  top = clamp(top, VIEWPORT_MARGIN, viewport.height - VIEWPORT_MARGIN - size.height);
  const left = clamp(anchor.left, VIEWPORT_MARGIN, viewport.width - VIEWPORT_MARGIN - size.width);
  return { top, left };
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconButton(doc: Document, icon: IconName, label: string, onClick: () => void): HTMLButtonElement {
  const b = el(doc, 'button', 'sb-btn sb-btn-icon sb-btn-compact sb-review-icon-btn');
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = iconSvg(icon, 14);
  b.addEventListener('click', onClick);
  return b;
}

/** Enter submits, Esc cancels; Shift+Enter keeps the newline. Skips IME composition. */
function bindTextareaKeys(ta: HTMLTextAreaElement, submit: () => void, cancel: () => void): void {
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  });
}

/** First two non-empty lines of a snippet, each trimmed and the whole ellipsised when long or cut. */
export function formatComposerQuote(snippet: string, maxLines = 2, maxChars = 160): string {
  const lines = snippet.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l !== '');
  let text = lines.slice(0, maxLines).join('\n');
  const cut = lines.length > maxLines;
  if (text.length > maxChars) return `${text.slice(0, maxChars - 1).trimEnd()}…`;
  if (cut) text += '…';
  return text;
}

/** Warning shown when the host opens a file the spec browser cannot quote from. */
export function formatReviewNotice(relPath: string): string {
  const name = relPath.split(/[\\/]/).pop() || relPath;
  return `Can't quote inside ${name}. It opened outside the spec browser. You can add a whole-file note from the file browser.`;
}

export function formatTrayHint(supportsSnips: boolean): string {
  return supportsSnips
    ? 'Select text, click a block, or drag a box on an image.'
    : 'Select text or click a block.';
}

export function createReviewTray(
  doc: Document,
  callbacks: ReviewTrayCallbacks,
  options?: { supportsSnips?: boolean }
): ReviewTrayController {
  const root = el(doc, 'section', 'sb-review-tray');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Review notes');

  const header = el(doc, 'div', 'sb-review-tray-header');
  const title = el(doc, 'span', 'sb-review-tray-title', 'Review mode');
  const badge = el(doc, 'span', 'sb-review-tray-count', '0');
  badge.setAttribute('aria-label', '0 notes');
  const spacer = el(doc, 'span', 'sb-review-tray-spacer');
  // Notes copy on every change, so this is a status; clicking copies again (e.g. after copying something else).
  const copyBtn = el(doc, 'button', 'sb-review-copied', 'Copied');
  copyBtn.type = 'button';
  copyBtn.title = 'All notes are on your clipboard. Click to copy again.';
  const exitBtn = el(doc, 'button', 'sb-btn sb-btn-compact', 'Exit');
  exitBtn.type = 'button';
  exitBtn.title = 'Clear notes and leave review mode';
  copyBtn.addEventListener('click', () => callbacks.onCopyAll());
  exitBtn.addEventListener('click', () => callbacks.onExit());
  header.append(title, badge, spacer, copyBtn, exitBtn);

  const hint = el(
    doc,
    'p',
    'sb-review-tray-hint',
    formatTrayHint(options?.supportsSnips === true)
  );
  const notice = el(doc, 'div', 'sb-review-notice');
  notice.setAttribute('role', 'alert');
  notice.hidden = true;
  const noticeText = el(doc, 'span', 'sb-review-notice-text');
  const noticeClose = iconButton(doc, 'close', 'Dismiss', () => showNotice(null));
  notice.append(noticeText, noticeClose);
  const list = el(doc, 'ol', 'sb-review-list');
  root.append(header, hint, notice, list);

  function showNotice(text: string | null): void {
    noticeText.textContent = text ?? '';
    notice.hidden = !text;
  }

  function renderItem(item: ReviewTrayItem, index: number, total: number): HTMLElement {
    const li = el(doc, 'li', 'sb-review-item');
    li.dataset.id = item.id;

    const top = el(doc, 'div', 'sb-review-item-top');
    const num = el(doc, 'span', 'sb-review-item-num', String(index + 1));
    const loc = el(doc, 'button', 'sb-review-item-loc', item.location);
    loc.type = 'button';
    loc.title = 'Show in document';
    loc.addEventListener('click', () => callbacks.onReveal(item.id));
    const actions = el(doc, 'span', 'sb-review-item-actions');

    const body = el(doc, 'div', 'sb-review-item-body');

    function showComment(): void {
      body.textContent = '';
      const text = el(doc, 'div', 'sb-review-item-comment');
      if (item.comment) text.textContent = item.comment;
      else {
        text.textContent = 'No comment';
        text.classList.add('is-empty');
      }
      text.tabIndex = 0;
      text.setAttribute('role', 'button');
      text.title = 'Edit note';
      text.addEventListener('click', startEdit);
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startEdit();
        }
      });
      body.append(text);
    }

    function startEdit(): void {
      body.textContent = '';
      const ta = el(doc, 'textarea', 'sb-review-textarea');
      ta.value = item.comment;
      ta.rows = 2;
      ta.setAttribute('aria-label', 'Edit note');
      let done = false;
      bindTextareaKeys(
        ta,
        () => {
          if (done) return;
          done = true;
          callbacks.onEditComment(item.id, ta.value.trim());
        },
        () => {
          if (done) return;
          done = true;
          showComment();
        }
      );
      body.append(ta);
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }

    const editBtn = iconButton(doc, 'edit', 'Edit note', startEdit);
    const upBtn = iconButton(doc, 'arrow-up', 'Move note up', () => callbacks.onMove(item.id, -1));
    const downBtn = iconButton(doc, 'arrow-down', 'Move note down', () => callbacks.onMove(item.id, 1));
    upBtn.disabled = index === 0;
    downBtn.disabled = index === total - 1;
    const rmBtn = iconButton(doc, 'trash', 'Remove note', () => callbacks.onRemove(item.id));
    if (item.thumbnailUrl && callbacks.onCopyImage) {
      const copyImg = iconButton(doc, 'copy', 'Copy image', () => callbacks.onCopyImage?.(item.id));
      actions.append(copyImg);
    }
    actions.append(editBtn, upBtn, downBtn, rmBtn);
    top.append(num, loc, actions);

    li.append(top);
    if (item.preview) li.append(el(doc, 'div', 'sb-review-item-preview', item.preview));
    if (item.thumbnailUrl) {
      const img = el(doc, 'img', 'sb-review-item-thumb');
      img.src = item.thumbnailUrl;
      img.alt = 'Snip preview';
      li.append(img);
    }
    showComment();
    li.append(body);
    return li;
  }

  function render(items: readonly ReviewTrayItem[]): void {
    badge.textContent = String(items.length);
    badge.setAttribute('aria-label', `${items.length} ${items.length === 1 ? 'note' : 'notes'}`);
    copyBtn.hidden = items.length === 0;
    list.textContent = '';
    root.classList.toggle('is-empty', items.length === 0);
    if (items.length === 0) {
      const empty = el(doc, 'li', 'sb-review-empty', 'No notes yet.');
      list.append(empty);
      return;
    }
    items.forEach((item, i) => list.append(renderItem(item, i, items.length)));
  }

  render([]);

  return {
    el: root,
    render,
    showNotice,
    destroy() {
      root.remove();
    },
  };
}

let activeComposer: { close(): void } | null = null;

export function openReviewNoteComposer(doc: Document, opts: NoteComposerOptions): { close(): void } {
  activeComposer?.close();

  const view = doc.defaultView;
  const root = el(doc, 'div', 'sb-review-composer');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Add review note');
  if (opts.imageUrl) {
    const img = el(doc, 'img', 'sb-review-composer-image');
    img.src = opts.imageUrl;
    img.alt = 'Snip preview';
    root.append(img);
  } else if (opts.quote) {
    root.append(el(doc, 'blockquote', 'sb-review-composer-quote', opts.quote));
  } else if (opts.label) {
    root.append(el(doc, 'div', 'sb-review-composer-label', opts.label));
  }
  const ta = el(doc, 'textarea', 'sb-review-textarea');
  ta.rows = 3;
  ta.placeholder = 'Add a note for the agent (optional)';
  ta.setAttribute('aria-label', 'Note');
  ta.value = opts.initialComment ?? '';
  const row = el(doc, 'div', 'sb-review-composer-actions');
  const cancelBtn = el(doc, 'button', 'sb-btn sb-btn-compact', 'Cancel');
  cancelBtn.type = 'button';
  const addBtn = el(doc, 'button', 'sb-btn sb-btn-compact primary', 'Add note');
  addBtn.type = 'button';
  row.append(cancelBtn, addBtn);
  root.append(ta, row);

  let closed = false;
  const onPointerDown = (e: Event): void => {
    if (!root.contains(e.target as Node)) cancel();
  };
  const close = (): void => {
    if (closed) return;
    closed = true;
    doc.removeEventListener('pointerdown', onPointerDown, true);
    root.remove();
    if (activeComposer === handle) activeComposer = null;
  };
  const submit = (): void => {
    if (closed) return;
    const value = ta.value.trim();
    close();
    opts.onSubmit(value);
  };
  const cancel = (): void => {
    if (closed) return;
    close();
    opts.onCancel();
  };
  const handle = { close };
  activeComposer = handle;

  bindTextareaKeys(ta, submit, cancel);
  addBtn.addEventListener('click', submit);
  cancelBtn.addEventListener('click', cancel);

  (opts.host ?? doc.body).append(root);
  const rect = root.getBoundingClientRect();
  const pos = computeComposerPosition(
    opts.anchorRect,
    { width: rect.width, height: rect.height },
    { width: view?.innerWidth ?? 1024, height: view?.innerHeight ?? 768 }
  );
  root.style.top = `${pos.top}px`;
  root.style.left = `${pos.left}px`;
  ta.focus();
  // Defer so the click/selection that opened the composer does not cancel it.
  setTimeout(() => {
    if (!closed) doc.addEventListener('pointerdown', onPointerDown, true);
  }, 0);

  return handle;
}
