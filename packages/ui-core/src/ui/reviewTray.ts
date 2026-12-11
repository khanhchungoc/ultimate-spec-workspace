import { iconSvg, type IconName } from './icons.ts';

/** What the tray shows: the exact text on the clipboard, plus snips that have no saved file. */
export interface ReviewTrayState {
  count: number;
  /** Header line of the copied text. */
  header: string;
  /** Copied text grouped by file path, in first-seen file order. */
  groups?: ReadonlyArray<{ path: string; header: string; items: ReadonlyArray<{ id: string; text: string }> }>;
  /** One block of copied text per note, in order. */
  items: ReadonlyArray<{ id: string; text: string }>;
  /** Snips the host could not save as files (browser mode): click to copy the picture. */
  unsavedSnips: ReadonlyArray<{ id: string; url: string }>;
}

export interface ReviewTrayCallbacks {
  onCopyImage?(id: string): void;
  onCopyAll(): void;
  /** Deletes one note; review mode stays on. */
  onRemove(id: string): void;
  onExit(): void;
}

export interface ReviewTrayController {
  el: HTMLElement;
  render(state: ReviewTrayState): void;
  /** Shows a dismissable warning above the copied text; null clears it. */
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
  root.setAttribute('aria-label', 'Cite for Chat');

  const header = el(doc, 'div', 'sb-review-tray-header');
  const title = el(doc, 'span', 'sb-review-tray-title', 'Cite for Chat');
  const badge = el(doc, 'span', 'sb-review-tray-count', '0');
  badge.setAttribute('aria-label', '0 notes');
  const spacer = el(doc, 'span', 'sb-review-tray-spacer');
  // Notes copy on every change, so this is a status; clicking copies again (e.g. after copying something else).
  const copyBtn = el(doc, 'button', 'sb-review-copied', 'Copied');
  copyBtn.type = 'button';
  copyBtn.title = 'All notes are on your clipboard. Click to copy again.';
  const exitBtn = el(doc, 'button', 'sb-btn sb-btn-compact', 'Exit');
  exitBtn.type = 'button';
  exitBtn.title = 'Clear notes and leave Cite for Chat';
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
  // The exact text on the clipboard, collapsed by default so the tray stays small.
  const details = el(doc, 'details', 'sb-review-copied-text');
  const summary = el(doc, 'summary', '', 'Show copied text');
  const raw = el(doc, 'div', 'sb-review-raw');
  const snipStrip = el(doc, 'div', 'sb-review-snips');
  details.append(summary, raw, snipStrip);
  root.append(header, hint, notice, details);

  function showNotice(text: string | null): void {
    noticeText.textContent = text ?? '';
    notice.hidden = !text;
  }

  function render(state: ReviewTrayState): void {
    badge.textContent = String(state.count);
    badge.setAttribute('aria-label', `${state.count} ${state.count === 1 ? 'note' : 'notes'}`);
    copyBtn.hidden = state.count === 0;
    details.hidden = state.count === 0;
    root.classList.toggle('is-empty', state.count === 0);
    raw.textContent = '';
    if (state.header) raw.append(el(doc, 'pre', 'sb-review-raw-header', state.header));
    const groups = state.groups ?? (state.items.length ? [{ path: '', header: '', items: state.items }] : []);
    for (const group of groups) {
      const section = el(doc, 'div', 'sb-review-group');
      if (group.header) section.append(el(doc, 'pre', 'sb-review-group-header', group.header));
      for (const item of group.items) {
        const row = el(doc, 'div', 'sb-review-item');
        const del = iconButton(doc, 'trash', 'Delete this note', () => callbacks.onRemove(item.id));
        del.classList.add('sb-review-item-delete');
        row.append(el(doc, 'pre', 'sb-review-item-text', item.text), del);
        section.append(row);
      }
      raw.append(section);
    }
    snipStrip.textContent = '';
    snipStrip.hidden = state.unsavedSnips.length === 0;
    for (const snip of state.unsavedSnips) {
      const btn = el(doc, 'button', 'sb-review-snip-btn');
      btn.type = 'button';
      btn.title = 'Copy this picture, then paste it into the chat';
      const img = el(doc, 'img');
      img.src = snip.url;
      img.alt = 'Snip';
      btn.append(img);
      btn.addEventListener('click', () => callbacks.onCopyImage?.(snip.id));
      snipStrip.append(btn);
    }
  }

  render({ count: 0, header: '', items: [], unsavedSnips: [] });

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
  if (opts.label) {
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
  const addBtn = el(doc, 'button', 'sb-btn sb-btn-compact primary', 'Add to Chat');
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
  // Position relative to offsetParent so the composer scrolls with document content.
  const offsetParent = (root.offsetParent as HTMLElement | null) ?? doc.documentElement;
  const parentRect = offsetParent.getBoundingClientRect();
  root.style.top = `${pos.top - parentRect.top + offsetParent.scrollTop}px`;
  root.style.left = `${pos.left - parentRect.left + offsetParent.scrollLeft}px`;
  ta.focus();
  // Defer so the click/selection that opened the composer does not cancel it.
  setTimeout(() => {
    if (!closed) doc.addEventListener('pointerdown', onPointerDown, true);
  }, 0);

  return handle;
}
