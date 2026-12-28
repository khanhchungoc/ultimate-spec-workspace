import type { SpecBlock } from '../markdown/parser.ts';
import { escapeHtml, renderInlineMarkdown, sanitizeLinkHref } from '../markdown/renderer.ts';
import { iconSvg } from './icons.ts';
import { caretRangeNearPoint, fixCaretAfterClick, placeCaretNearPoint } from './caretFromPoint.ts';
import type { HistoryPushOptions } from './documentHistory.ts';
import { htmlToMarkdown, replaceInlineImagesWithEditableLinks } from '../markdown/richSerializer.ts';
import {
  convertClipboardToMarkdown,
  extractClipboardImages,
  type ClipboardConvertResult,
  type ClipboardImagePayload,
} from '../markdown/clipboardToMarkdown.ts';
import { extractRangeMarkdownInBlock } from '../markdown/selectionToMarkdown.ts';
import { createGherkinEditor, isGherkinBlock } from '../markdown/gherkin.ts';
import { highlightCode } from '../markdown/codeHighlight.ts';
import { wrapHighlighted } from './highlightedTextarea.ts';
import {
  blockNavDirection,
  convertTypedListMarker,
  convertTypedTaskMarkerInListItem,
  detectLiveMarkdownTrigger,
  findClosestListItem,
  handleEditorFormattingShortcut,
  handleListIndentKeyDown,
  isCaretAtBlockEdge,
  isCaretOnEdgeLine,
  isListItemEmpty,
  outdentListItem,
  placeCaretAtEdge,
  splitTaskListItem,
  type BlockNavDirection,
  type LiveMarkdownTrigger,
} from './richEditHelpers.ts';

export { htmlToMarkdown };

export interface EditorHandle {
  commit: () => void;
  cancel: () => void;
  /** Cleans up an unmodified visual block editor in place without triggering a full re-render. */
  detach?: () => void;
}

export interface BlockEditorCallbacks {
  onSave: (md: string) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** Live content updates while editing (used to record undo/redo snapshots immediately). */
  onContentChange?: (md: string, historyMeta?: HistoryPushOptions) => void;
  toolbarHost?: HTMLElement;
  /** Rich-text blocks only: caret left the block with ArrowUp/ArrowDown on its edge line. */
  onNavigate?: (dir: BlockNavDirection) => boolean;
  /** Rich-text blocks only: Shift+ArrowUp/ArrowDown at edge line extends selection across blocks. */
  onExtendSelection?: (dir: BlockNavDirection) => boolean;
  /** Rich-text blocks only: Backspace at block start or Delete at block end. */
  onEdgeDelete?: (key: 'Backspace' | 'Delete') => boolean;
  /** Rich-text blocks only: where to put the caret on open (default: browser default, start). */
  initialCaret?: 'start' | 'end';
  /** Rich-text blocks only: insert a new block after this block when Enter is pressed at its end. */
  onEnterAtEnd?: () => boolean;
  /** Paragraph/list blocks: split into blocks when Enter or Backspace exits a list item. */
  onSplitParagraph?: (
    beforeMd: string,
    afterMd: string,
    options?: { insertBlankBetween?: boolean }
  ) => boolean;
  /** Paragraph blocks only: live Markdown trigger (`# `, `- `, `1. `, `- [ ] `, `> `, `---`, ```` ``` ````). */
  onLiveBlockConvert?: (markdown: string, trigger: LiveMarkdownTrigger) => boolean;
  /** Rich-text blocks: paste multi-line or block-level Markdown into the document. */
  onPasteMarkdown?: (beforeMd: string, pastedMd: string, afterMd: string) => boolean;
  /** Rich-text blocks: save a pasted image asset and return its Markdown image syntax (e.g. `![alt](assets/...)`). */
  onPasteImage?: (image: ClipboardImagePayload, alt: string) => Promise<string | null>;
  /** Rich-text blocks: surface non-fatal paste warnings (e.g. unreachable `file://` images). */
  onPasteWarning?: (message: string) => void;
  /** Rich-text blocks only: screen point of the opening click; the caret goes to the nearest text position. */
  initialPoint?: { x: number; y: number };
  /** Rich-text blocks only: slash command menu callbacks triggered when typing `/`. */
  onSlashCommand?: {
    onOpen: (query: string, anchorRect: DOMRect | null, close: () => void) => void;
    onFilter: (query: string) => void;
    onKeyDown?: (e: KeyboardEvent) => boolean;
    onClose: () => void;
  };
}

function getClosestCode(node: Node | null, boundary: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== boundary) {
    if (cur.nodeType === 1 && (cur as HTMLElement).tagName.toLowerCase() === 'code') {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

function unwrapElement(el: HTMLElement): Node[] {
  const parent = el.parentNode;
  if (!parent) return [];
  const moved: Node[] = [];
  while (el.firstChild) {
    const child = el.firstChild;
    parent.insertBefore(child, el);
    moved.push(child);
  }
  parent.removeChild(el);
  return moved;
}

function unwrapCodeDescendants(root: DocumentFragment | HTMLElement): void {
  const codes = Array.from(root.querySelectorAll('code'));
  for (const code of codes) {
    unwrapElement(code);
  }
}

function removeEmptyCodeElements(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll('code'))) {
    if (!el.textContent && el.querySelectorAll('img, br').length === 0) {
      el.remove();
    }
  }
}

function mergeAdjacentCodeElements(codeEl: HTMLElement): HTMLElement {
  const prev = codeEl.previousSibling;
  if (prev && prev.nodeType === 1 && (prev as HTMLElement).tagName.toLowerCase() === 'code') {
    while (codeEl.firstChild) {
      prev.appendChild(codeEl.firstChild);
    }
    codeEl.remove();
    codeEl = prev as HTMLElement;
  }
  const next = codeEl.nextSibling;
  if (next && next.nodeType === 1 && (next as HTMLElement).tagName.toLowerCase() === 'code') {
    while (next.firstChild) {
      codeEl.appendChild(next.firstChild);
    }
    (next as HTMLElement).remove();
  }
  return codeEl;
}

function isSelectionAllCode(range: Range, editableEl: HTMLElement): boolean {
  const root = range.commonAncestorContainer;
  const textNodes: Text[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      const t = node as Text;
      if (!t.textContent || t.textContent.length === 0) return;
      if (!range.intersectsNode(t)) return;
      if (t === range.startContainer && range.startOffset === t.length) return;
      if (t === range.endContainer && range.endOffset === 0) return;
      textNodes.push(t);
      return;
    }
    for (const child of Array.from(node.childNodes)) {
      walk(child);
    }
  };
  walk(root);
  return textNodes.length > 0 && textNodes.every((t) => getClosestCode(t, editableEl) !== null);
}

function insertFragmentAndSelect(
  range: Range,
  sel: Selection,
  frag: DocumentFragment,
  insertAfterEl?: HTMLElement | null
): void {
  const nodes = Array.from(frag.childNodes);
  if (nodes.length === 0) return;
  if (insertAfterEl && insertAfterEl.parentNode) {
    const parent = insertAfterEl.parentNode;
    const ref = insertAfterEl.nextSibling;
    for (const n of nodes) {
      parent.insertBefore(n, ref);
    }
  } else {
    range.insertNode(frag);
  }
  const newRange = range.cloneRange();
  newRange.setStartBefore(nodes[0]);
  newRange.setEndAfter(nodes[nodes.length - 1]);
  sel.removeAllRanges();
  sel.addRange(newRange);
}

function toggleCodeFormat(editableEl: HTMLElement, range: Range, sel: Selection): void {
  const doc = editableEl.ownerDocument;

  if (range.collapsed) {
    const existingCode = getClosestCode(range.startContainer, editableEl);
    if (existingCode) {
      const moved = unwrapElement(existingCode);
      if (moved.length > 0) {
        range.setStartBefore(moved[0]);
        range.setEndAfter(moved[moved.length - 1]);
      }
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    const codeEl = doc.createElement('code');
    codeEl.textContent = 'code';
    range.insertNode(codeEl);
    range.selectNodeContents(codeEl);
    sel.removeAllRanges();
    sel.addRange(range);
    return;
  }

  const ancestorCode = getClosestCode(range.commonAncestorContainer, editableEl);
  if (ancestorCode) {
    const afterRange = doc.createRange();
    afterRange.setStart(range.endContainer, range.endOffset);
    afterRange.setEnd(ancestorCode, ancestorCode.childNodes.length);
    const afterFrag = afterRange.extractContents();

    const selectedFrag = range.extractContents();
    unwrapCodeDescendants(selectedFrag);

    if (afterFrag.textContent) {
      const afterCode = doc.createElement('code');
      afterCode.appendChild(afterFrag);
      ancestorCode.parentNode?.insertBefore(afterCode, ancestorCode.nextSibling);
    }

    if (!ancestorCode.textContent) {
      const parent = ancestorCode.parentNode;
      const nodes = Array.from(selectedFrag.childNodes);
      if (parent && nodes.length > 0) {
        for (const n of nodes) {
          parent.insertBefore(n, ancestorCode);
        }
        ancestorCode.remove();
        const newRange = doc.createRange();
        newRange.setStartBefore(nodes[0]);
        newRange.setEndAfter(nodes[nodes.length - 1]);
        sel.removeAllRanges();
        sel.addRange(newRange);
      } else {
        ancestorCode.remove();
      }
    } else {
      insertFragmentAndSelect(range, sel, selectedFrag, ancestorCode);
    }
    return;
  }

  if (isSelectionAllCode(range, editableEl)) {
    const frag = range.extractContents();
    unwrapCodeDescendants(frag);
    removeEmptyCodeElements(editableEl);
    insertFragmentAndSelect(range, sel, frag);
    return;
  }

  const frag = range.extractContents();
  unwrapCodeDescendants(frag);
  removeEmptyCodeElements(editableEl);

  const codeEl = doc.createElement('code');
  codeEl.appendChild(frag);
  range.insertNode(codeEl);
  const merged = mergeAdjacentCodeElements(codeEl);
  range.selectNodeContents(merged);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function applyInlineFormat(
  editableEl: HTMLElement,
  command: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'br'
): void {
  editableEl.focus();
  if (command === 'bold' || command === 'italic' || command === 'underline') {
    document.execCommand(command, false);
    return;
  }
  if (command === 'strikethrough') {
    document.execCommand('strikeThrough', false);
    return;
  }

  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!editableEl.contains(range.commonAncestorContainer)) return;

  if (command === 'br') {
    const br = document.createElement('br');
    range.deleteContents();
    range.insertNode(br);
    range.setStartAfter(br);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    return;
  }

  if (command === 'code') {
    toggleCodeFormat(editableEl, range, sel);
  }
}

export function openLinkPopover(
  anchorBtn: HTMLElement,
  editableEl: HTMLElement,
  toolbarEl: HTMLElement,
  onApply?: () => void
): void {
  const openDialog =
    (toolbarEl.closest('dialog[open]') as HTMLElement | null) ??
    (anchorBtn.closest('dialog[open]') as HTMLElement | null) ??
    (editableEl.closest('dialog[open]') as HTMLElement | null) ??
    (document.querySelector('dialog[open]') as HTMLElement | null);
  const existing =
    toolbarEl.querySelector('.sb-link-popover') ??
    openDialog?.querySelector('.sb-link-popover') ??
    toolbarEl.closest('.sb-root')?.querySelector('.sb-link-popover') ??
    document.querySelector('.sb-link-popover') ??
    null;
  if (existing) {
    existing.remove();
    editableEl.focus();
    return;
  }

  const sel = window.getSelection();
  const savedRange =
    sel && sel.rangeCount > 0 && editableEl.contains(sel.getRangeAt(0).commonAncestorContainer)
      ? sel.getRangeAt(0).cloneRange()
      : null;

  let existingAnchor: HTMLAnchorElement | null = null;
  if (savedRange) {
    const container = savedRange.commonAncestorContainer;
    const el = container.nodeType === Node.ELEMENT_NODE ? (container as HTMLElement) : container.parentElement;
    existingAnchor = el?.closest('a') ?? null;
  }

  const popover = document.createElement('div');
  popover.className = 'sb-link-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Insert or edit link');
  popover.innerHTML = `
    <input type="text" class="sb-link-text" aria-label="Link text" placeholder="Link text" value="${escapeHtml(existingAnchor?.textContent ?? savedRange?.toString() ?? '')}" />
    <input type="url" class="sb-link-url" aria-label="Link URL" placeholder="https://..." value="${escapeHtml(existingAnchor?.getAttribute('href') ?? '')}" />
    <button type="button" class="sb-btn primary sb-link-apply" aria-label="Apply link" title="Apply link">${iconSvg('check', 14)}</button>
    <button type="button" class="sb-btn sb-link-cancel" aria-label="Cancel link edit" title="Cancel link edit">${iconSvg('close', 14)}</button>
  `;

  const mountTarget =
    openDialog ??
    (toolbarEl.closest('.sb-root') as HTMLElement | null) ??
    document.body ??
    toolbarEl;
  mountTarget.appendChild(popover);

  const anchorRect = anchorBtn.getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const popWidth = popRect.width || popover.offsetWidth || 360;
  const popHeight = popRect.height || popover.offsetHeight || 52;
  const maxLeft = Math.max(8, window.innerWidth - popWidth - 8);
  const clampedLeft = Math.max(8, Math.min(maxLeft, anchorRect.left));
  const minTop = getStickyHeaderMinTop(anchorBtn, 8);
  const maxTop = Math.max(8, window.innerHeight - popHeight - 8);
  const belowTop = anchorRect.bottom + 6;
  const aboveTop = anchorRect.top - popHeight - 6;
  const fitsBelow = belowTop <= maxTop;
  const fitsAbove = aboveTop >= minTop;
  const rawTop = !fitsBelow && fitsAbove ? aboveTop : belowTop;
  const clampedTop = Math.max(8, Math.min(maxTop, rawTop));
  popover.style.top = `${Math.round(clampedTop)}px`;
  popover.style.left = `${Math.round(clampedLeft)}px`;

  const closePopover = (restoreFocus: boolean) => {
    document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    popover.remove();
    if (restoreFocus) editableEl.focus();
  };
  const onOutsidePointerDown = (e: Event) => {
    const target = e.target as Node | null;
    if (target && (popover.contains(target) || anchorBtn.contains(target))) return;
    closePopover(false);
  };
  document.addEventListener('pointerdown', onOutsidePointerDown, true);

  const urlInput = popover.querySelector('.sb-link-url') as HTMLInputElement;
  const textInput = popover.querySelector('.sb-link-text') as HTMLInputElement;
  urlInput.focus();

  const apply = () => {
    const rawUrl = urlInput.value.trim();
    const text = textInput.value.trim() || rawUrl;
    closePopover(true);
    if (!rawUrl) return;
    const url = sanitizeLinkHref(rawUrl);

    if (existingAnchor) {
      existingAnchor.setAttribute('href', url);
      existingAnchor.textContent = text;
    } else {
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.textContent = text;

      if (savedRange) {
        const currentSel = window.getSelection();
        savedRange.deleteContents();
        savedRange.insertNode(a);
        savedRange.setStartAfter(a);
        savedRange.collapse(true);
        currentSel?.removeAllRanges();
        currentSel?.addRange(savedRange);
      } else {
        editableEl.appendChild(a);
      }
    }

    editableEl.dispatchEvent(new Event('input', { bubbles: true }));
    onApply?.();
  };

  popover.addEventListener('mousedown', (e) => {
    const target = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null;
    if (target && !target.closest('input, textarea, select')) e.preventDefault();
  });
  popover.querySelector('.sb-link-apply')?.addEventListener('click', apply);
  popover.querySelector('.sb-link-cancel')?.addEventListener('click', () => {
    closePopover(true);
  });
  popover.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      apply();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePopover(true);
    }
  });
}

function isStickyBarVisible(el: HTMLElement): boolean {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (style.opacity !== undefined && style.opacity !== '' && Number.parseFloat(style.opacity) <= 0) {
      return false;
    }
  }
  return true;
}

export function getStickyHeaderMinTop(anchorEl?: HTMLElement | null, fallbackMinTop = 48): number {
  if (typeof document === 'undefined') return fallbackMinTop;
  const dialog = anchorEl?.closest?.('dialog[open]') as HTMLElement | null;
  if (dialog) {
    const dlgHeader = dialog.querySelector('.sb-table-spotlight-header, .sb-toolbar') as HTMLElement | null;
    if (dlgHeader && isStickyBarVisible(dlgHeader)) {
      const r = dlgHeader.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0) return Math.ceil(r.bottom) + 8;
    }
    return 8;
  }
  const root = (anchorEl?.closest?.('.sb-root') as HTMLElement | null) ?? document;
  const toolbar = (root.querySelector('.sb-toolbar') ?? document.querySelector('.sb-toolbar')) as HTMLElement | null;
  const breadcrumbs = (root.querySelector('.sb-spec-path') ??
    document.querySelector('.sb-spec-path')) as HTMLElement | null;
  let maxBottom = 0;
  for (const el of [toolbar, breadcrumbs, root.querySelector<HTMLElement>('.sb-folder-pane')]) {
    if (!el || !isStickyBarVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom > 0) {
      maxBottom = Math.max(maxBottom, r.bottom);
    }
  }
  return maxBottom > 0 ? Math.ceil(maxBottom) + 8 : fallbackMinTop;
}

export function computeFloatingToolbarPosition(
  rect: { top: number; bottom: number; left: number; width: number },
  barSize: { width: number; height: number },
  viewport: { width: number; height: number },
  minTop = 48,
  bounds?: { minLeft?: number; maxRight?: number }
): { top: number; left: number; flipped: boolean } {
  const above = rect.top - barSize.height - 8;
  const flipped = above < minTop;
  const rawTop = flipped ? rect.bottom + 8 : above;
  const maxTop = Math.max(8, viewport.height - barSize.height - 8);
  const floorTop = flipped ? Math.min(minTop, maxTop) : 8;
  const top = Math.max(floorTop, Math.min(maxTop, rawTop));
  const minLeft = Math.max(8, bounds?.minLeft ?? 8);
  const maxRight = Math.min(viewport.width - 8, bounds?.maxRight ?? viewport.width - 8);
  const maxLeft = Math.max(minLeft, maxRight - barSize.width);
  const rawLeft = rect.left + rect.width / 2 - barSize.width / 2;
  const left = Math.max(minLeft, Math.min(maxLeft, rawLeft));
  return { top, left, flipped };
}

export function detectSlashQuery(textBeforeCaret: string): string | null {
  const match = textBeforeCaret.match(/(?:^|\s)\/([^\s]*)$/);
  return match ? match[1] : null;
}

/** Removes the `/query` token immediately before the collapsed caret inside `root`. */
export function stripSlashQueryAtCaret(root: HTMLElement): boolean {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || range.startContainer.nodeType !== 3) return false;
  const textNode = range.startContainer as Text;
  const before = textNode.data.slice(0, range.startOffset);
  const match = before.match(/(^|\s)(\/[^\s]*)$/);
  if (!match) return false;
  const slashStart = before.length - match[2].length;
  textNode.deleteData(slashStart, match[2].length);
  range.setStart(textNode, slashStart);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}

/**
 * Returns true when the collapsed caret sits on an empty trailing line at the
 * end of a callout (`.spec-alert`), so a second Enter can exit the callout.
 */
export function isCalloutTrailingLineEmpty(alertEl: HTMLElement): boolean {
  const body =
    (alertEl.querySelector('.spec-alert-body') as HTMLElement | null) ??
    (alertEl.querySelector('blockquote') as HTMLElement | null) ??
    alertEl;
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!body.contains(range.startContainer)) return false;

  // Case 1: Caret is inside an empty block child (<div><br></div> or <p><br></p>) at the end of body.
  let el: HTMLElement | null =
    range.startContainer.nodeType === 1
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;
  while (el && el !== body) {
    if (el.parentElement === body && (el.tagName === 'DIV' || el.tagName === 'P')) {
      const isLast =
        !el.nextElementSibling &&
        (!el.nextSibling || (el.nextSibling.nodeType === 3 && !el.nextSibling.textContent?.trim()));
      if (isLast && (el.textContent ?? '').replace(/\u00a0/g, '').trim() === '') {
        return true;
      }
    }
    el = el.parentElement;
  }

  // Case 2: Caret is directly in body after a <br> with no trailing non-whitespace text.
  if (range.startContainer === body) {
    const idx = range.startOffset;
    const prev = idx > 0 ? body.childNodes[idx - 1] : null;
    if (prev && prev.nodeType === 1 && (prev as HTMLElement).tagName === 'BR') {
      for (let i = idx; i < body.childNodes.length; i++) {
        const n = body.childNodes[i];
        if (n.nodeType === 3 && (n.textContent ?? '').replace(/\u00a0/g, '').trim() !== '') return false;
        if (n.nodeType === 1 && (n as HTMLElement).tagName !== 'BR' && (n.textContent ?? '').trim() !== '') {
          return false;
        }
      }
      return true;
    }
  }

  return false;
}

function getCollapsedCaretRange(root: HTMLElement): Range | null {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return root.contains(range.startContainer) ? range : null;
}

function getTextBeforeCaret(root: HTMLElement): string | null {
  const range = getCollapsedCaretRange(root);
  if (!range) return null;
  const preRange = document.createRange();
  preRange.selectNodeContents(root);
  preRange.setEnd(range.startContainer, range.startOffset);
  return preRange.toString();
}

function getCaretRect(root: HTMLElement): DOMRect | null {
  const range = getCollapsedCaretRange(root);
  if (!range) return null;
  const caretRect = range.getBoundingClientRect();
  return caretRect && (caretRect.width > 0 || caretRect.height > 0 || caretRect.top > 0 || caretRect.left > 0)
    ? caretRect
    : root.getBoundingClientRect();
}

export function positionFloatingToolbar(bar: HTMLElement, fallbackEl: HTMLElement): void {
  if (!bar.classList.contains('sb-floating-bar')) return;
  let rect = fallbackEl.getBoundingClientRect();
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (fallbackEl.contains(range.commonAncestorContainer)) {
      const selRect = range.getBoundingClientRect();
      if (selRect.width > 0 || selRect.height > 0) {
        rect = selRect;
      }
    }
  }
  const docPane = fallbackEl.closest('.sb-doc, .sb-table-spotlight-body') as HTMLElement | null;
  const paneRect = docPane?.getBoundingClientRect();
  const bounds =
    paneRect && paneRect.width > 0
      ? { minLeft: Math.round(paneRect.left) + 8, maxRight: Math.round(paneRect.right) - 8 }
      : undefined;
  const pos = computeFloatingToolbarPosition(
    rect,
    { width: bar.offsetWidth || 320, height: bar.offsetHeight || 34 },
    { width: window.innerWidth, height: window.innerHeight },
    getStickyHeaderMinTop(fallbackEl, 48),
    bounds
  );
  bar.style.top = `${pos.top}px`;
  bar.style.left = `${pos.left}px`;
}

export function createFloatingToolbar(
  buttonsHtml: string,
  mountTarget: HTMLElement = document.body
): HTMLElement {
  document.querySelectorAll<HTMLElement>('.sb-floating-bar').forEach((el) => {
    untrackFloatingToolbar(el);
    el.remove();
  });
  const bar = document.createElement('div');
  bar.className = 'sb-floating-bar';
  bar.innerHTML = buttonsHtml;
  bar.hidden = !buttonsHtml.trim();
  bar.addEventListener('mousedown', (e) => {
    const target = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null;
    if (target && !target.closest('input, textarea, select')) e.preventDefault();
  });
  mountTarget.appendChild(bar);
  return bar;
}

type FloatingToolbarPositioner = {
  onViewportChange: () => void;
  frame: number | null;
};

const floatingToolbarPositioners = new WeakMap<HTMLElement, FloatingToolbarPositioner>();

function trackFloatingToolbar(toolbar: HTMLElement, anchorEl: HTMLElement): void {
  const state: FloatingToolbarPositioner = { onViewportChange: () => {}, frame: null };
  const position = () => {
    state.frame = null;
    if (toolbar.isConnected) positionFloatingToolbar(toolbar, anchorEl);
  };
  state.onViewportChange = () => {
    if (state.frame === null) state.frame = requestAnimationFrame(position);
  };
  window.addEventListener('scroll', state.onViewportChange, { capture: true, passive: true });
  window.addEventListener('resize', state.onViewportChange, { passive: true });
  floatingToolbarPositioners.set(toolbar, state);
}

export function untrackFloatingToolbar(toolbar: HTMLElement): void {
  const state = floatingToolbarPositioners.get(toolbar);
  if (!state) return;
  window.removeEventListener('scroll', state.onViewportChange, { capture: true });
  window.removeEventListener('resize', state.onViewportChange);
  if (state.frame !== null) cancelAnimationFrame(state.frame);
  floatingToolbarPositioners.delete(toolbar);
}

export function createEditorToolbar(
  buttonsHtml: string,
  blockEl: HTMLElement,
  toolbarHost?: HTMLElement
): HTMLElement {
  if (toolbarHost) {
    document.querySelectorAll<HTMLElement>('.sb-floating-bar').forEach((el) => {
    untrackFloatingToolbar(el);
    el.remove();
  });
    toolbarHost.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'sb-edit-toolbar';
    bar.innerHTML = buttonsHtml;
    bar.hidden = !buttonsHtml.trim();
    bar.addEventListener('mousedown', (e) => {
      const target = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null;
      if (target && !target.closest('input, textarea, select')) e.preventDefault();
    });
    toolbarHost.appendChild(bar);
    return bar;
  }
  const fallbackHost = (blockEl.closest('.sb-root') as HTMLElement | null) ?? document.body;
  const bar = createFloatingToolbar(buttonsHtml, fallbackHost);
  trackFloatingToolbar(bar, blockEl);
  return bar;
}

function cleanupToolbar(toolbar: HTMLElement, toolbarHost?: HTMLElement): void {
  untrackFloatingToolbar(toolbar);
  (
    toolbar.querySelector('.sb-link-popover') ??
    toolbar.closest('dialog[open]')?.querySelector('.sb-link-popover') ??
    toolbar.closest('.sb-root')?.querySelector('.sb-link-popover') ??
    document.querySelector('.sb-link-popover')
  )?.remove();
  toolbar.remove();
  if (toolbarHost) {
    toolbarHost.innerHTML = '';
  }
}

function serializeFragmentAsParagraph(frag: DocumentFragment): string {
  const tmp = document.createElement('div');
  const p = document.createElement('p');
  p.appendChild(frag);
  tmp.appendChild(p);
  return htmlToMarkdown(tmp, 'paragraph');
}

function splitParagraphAtSelection(targetEl: HTMLElement): { beforeMd: string; afterMd: string } | null {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!targetEl.contains(range.startContainer)) return null;
  if (findClosestListItem(range.startContainer, targetEl)) return null;

  const workingRange = range.cloneRange();
  if (!workingRange.collapsed) {
    workingRange.deleteContents();
  }

  const beforeRange = document.createRange();
  beforeRange.selectNodeContents(targetEl);
  beforeRange.setEnd(workingRange.startContainer, workingRange.startOffset);

  const afterRange = document.createRange();
  afterRange.selectNodeContents(targetEl);
  afterRange.setStart(workingRange.startContainer, workingRange.startOffset);

  return {
    beforeMd: serializeFragmentAsParagraph(beforeRange.cloneContents()),
    afterMd: serializeFragmentAsParagraph(afterRange.cloneContents()),
  };
}

function getAfterCaretMarkdown(targetEl: HTMLElement): string {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return '';
  const range = sel.getRangeAt(0);
  if (!targetEl.contains(range.startContainer)) return '';
  const afterRange = document.createRange();
  afterRange.selectNodeContents(targetEl);
  afterRange.setStart(range.startContainer, range.startOffset);
  return serializeFragmentAsParagraph(afterRange.cloneContents());
}

function buildLiveTriggerMarkdown(trigger: LiveMarkdownTrigger, afterMd: string): string {
  switch (trigger.kind) {
    case 'heading':
      return `${'#'.repeat(trigger.depth)} ${afterMd}`;
    case 'bulletList':
      return `- ${afterMd}`;
    case 'orderedList':
      return `${trigger.prefix}${afterMd}`;
    case 'taskList':
      return `- [${trigger.checked ? 'x' : ' '}] ${afterMd}`;
    case 'blockquote':
      return `> ${afterMd}`;
    case 'thematicBreak':
      return afterMd ? `---\n\n${afterMd}` : '---';
    case 'code':
      return `\`\`\`\n${afterMd}\n\`\`\``;
  }
}

function isNativeHistoryInput(e?: Event): boolean {
  const inputType = (e as InputEvent | undefined)?.inputType ?? '';
  return inputType === 'historyUndo' || inputType === 'historyRedo';
}

function historyMetaForInput(e?: Event): HistoryPushOptions {
  const inputType = (e as InputEvent | undefined)?.inputType ?? '';
  if (
    inputType === 'insertFromPaste' ||
    inputType === 'insertFromDrop' ||
    inputType === 'insertParagraph'
  ) {
    return { coalesce: false, kind: 'discrete' };
  }
  if (inputType.startsWith('delete')) {
    return { coalesce: true, kind: 'delete' };
  }
  if (inputType.startsWith('insert') || inputType === '') {
    return { coalesce: true, kind: 'insert' };
  }
  return { coalesce: false, kind: 'discrete' };
}

export function mountVisualBlockEditor(
  blockEl: HTMLElement,
  block: SpecBlock,
  callbacks: BlockEditorCallbacks
): EditorHandle {
  blockEl.classList.add('sb-editing');

  let isCurrentlyDirty = false;
  const notifyDirty = (dirty: boolean) => {
    if (dirty !== isCurrentlyDirty) {
      isCurrentlyDirty = dirty;
      callbacks.onDirtyChange?.(dirty);
    }
  };

  if (block.type === 'code' || block.type === 'frontmatter' || block.type === 'tagged' || (block.type === 'diagram' && block.diagram?.source === 'fence')) {
    const isFrontmatter = block.type === 'frontmatter';
    const isTagged = block.type === 'tagged';
    const lang = block.lang ?? '';
    const wrapValue = (val: string) => (isTagged ? val : isFrontmatter ? `---\n${val}\n---` : `\`\`\`${lang}\n${val}\n\`\`\``);
    const initialVal = block.value ?? '';
    let initialOffset: number | null = null;
    if (callbacks.initialPoint && !isTagged) {
      const codeEl = blockEl.querySelector('.spec-code')?.querySelector('code') as HTMLElement | null;
      if (codeEl && !codeEl.closest('.spec-gherkin')) {
        const hit = caretRangeNearPoint(codeEl, callbacks.initialPoint.x, callbacks.initialPoint.y);
        if (hit) {
          const before = codeEl.ownerDocument.createRange();
          before.selectNodeContents(codeEl);
          before.setEnd(hit.startContainer, hit.startOffset);
          initialOffset = Math.min(initialVal.length, before.toString().length);
        }
      }
    }
    if (initialOffset === null) {
      initialOffset =
        callbacks.initialCaret === 'start' ? 0 : callbacks.initialCaret === 'end' ? initialVal.length : null;
    }
    let cleanedUp = false;

    blockEl.innerHTML = '';
    const isGherkin = !isFrontmatter && !isTagged && isGherkinBlock(initialVal, lang);
    const codeTextarea = isGherkin ? createGherkinEditor(initialVal) : document.createElement('textarea');
    codeTextarea.classList.add('sb-raw-textarea', 'sb-code-edit-textarea');
    codeTextarea.value = initialVal;
    // Live colours: other languages colour a copy behind the textarea (so native undo and caret stay intact).
    let editGutter: HTMLSpanElement | null = null;
    const codeBox: HTMLElement = (() => {
      if (isGherkin) return codeTextarea;
      const wrap = document.createElement('div');
      wrap.className = 'sb-code-edit-with-lines';
      editGutter = document.createElement('span');
      editGutter.className = 'sb-code-gutter';
      editGutter.setAttribute('aria-hidden', 'true');
      const hl = wrapHighlighted(
        codeTextarea,
        (code) => highlightCode(code, isFrontmatter ? 'yaml' : lang),
        /^(md|markdown)$/i.test(lang) ? 'sb-hl-md' : ''
      );
      wrap.append(editGutter, hl);
      return wrap;
    })();
    const syncCodeRows = () => {
      const lineCount = Math.max(1, codeTextarea.value.split(/\r?\n/).length);
      codeTextarea.rows = lineCount;
      if (editGutter && editGutter.childElementCount !== lineCount) {
        editGutter.innerHTML = '';
        for (let ln = 1; ln <= lineCount; ln++) {
          const s = document.createElement('span');
          s.className = 'sb-code-ln';
          s.dataset.line = String(ln);
          editGutter.appendChild(s);
        }
      }
    };
    syncCodeRows();

    blockEl.append(codeBox);

    const toolbar = createEditorToolbar('', blockEl, callbacks.toolbarHost);

    codeTextarea.focus({ preventScroll: true });
    if (isGherkin) {
      if (callbacks.initialPoint) {
        if (!placeCaretNearPoint(codeTextarea, callbacks.initialPoint.x, callbacks.initialPoint.y) && callbacks.initialCaret) {
          placeCaretAtEdge(codeTextarea, callbacks.initialCaret);
        }
      } else if (callbacks.initialCaret) {
        placeCaretAtEdge(codeTextarea, callbacks.initialCaret);
      }
    } else if (initialOffset !== null) {
      codeTextarea.setSelectionRange?.(initialOffset, initialOffset);
    }
    requestAnimationFrame(() => positionFloatingToolbar(toolbar, codeTextarea));

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      cleanupToolbar(toolbar, callbacks.toolbarHost);
      blockEl.classList.remove('sb-editing');
    };

    const commit = () => {
      const val = codeTextarea.value;
      cleanup();
      if (val !== initialVal) {
        callbacks.onSave(wrapValue(val));
      } else {
        callbacks.onCancel();
      }
    };

    const cancel = () => {
      cleanup();
      callbacks.onCancel();
    };

    codeTextarea.addEventListener('input', (e) => {
      syncCodeRows();
      notifyDirty(codeTextarea.value !== initialVal);
      if (isNativeHistoryInput(e)) return;
      callbacks.onContentChange?.(wrapValue(codeTextarea.value), historyMetaForInput(e));
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.stopPropagation();
        return;
      }
      if (
        e.key === 'Tab' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        e.currentTarget === codeTextarea
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof codeTextarea.selectionStart === 'number' && typeof codeTextarea.selectionEnd === 'number') {
          const val = codeTextarea.value;
          const start = codeTextarea.selectionStart;
          const end = codeTextarea.selectionEnd;
          let changed = false;
          if (!e.shiftKey) {
            const hasMultiLineSel = start !== end && val.slice(start, end).includes('\n');
            if (hasMultiLineSel) {
              const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
              const blockSlice = val.slice(lineStart, end);
              const lines = blockSlice.split('\n');
              const indented = lines.map((l) => `  ${l}`).join('\n');
              codeTextarea.value = `${val.slice(0, lineStart)}${indented}${val.slice(end)}`;
              codeTextarea.selectionStart = start + 2;
              codeTextarea.selectionEnd = end + lines.length * 2;
            } else {
              codeTextarea.value = `${val.slice(0, start)}  ${val.slice(end)}`;
              const nextCaret = start + 2;
              codeTextarea.selectionStart = nextCaret;
              codeTextarea.selectionEnd = nextCaret;
            }
            changed = true;
          } else {
            const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
            const blockSlice = val.slice(lineStart, end);
            const lines = blockSlice.split('\n');
            let removedFirst = 0;
            let removedTotal = 0;
            const outdented = lines
              .map((l, idx) => {
                const match = l.match(/^(?: {1,2}|\t)/);
                const cut = match ? match[0].length : 0;
                if (idx === 0) removedFirst = cut;
                removedTotal += cut;
                return l.slice(cut);
              })
              .join('\n');
            if (removedTotal > 0) {
              codeTextarea.value = `${val.slice(0, lineStart)}${outdented}${val.slice(end)}`;
              const nextStart = Math.max(lineStart, start - removedFirst);
              const nextEnd = Math.max(nextStart, end - removedTotal);
              codeTextarea.selectionStart = nextStart;
              codeTextarea.selectionEnd = nextEnd;
              changed = true;
            }
          }
          if (changed) {
            codeTextarea.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } else if (!e.shiftKey && typeof window !== 'undefined') {
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0 && codeTextarea.contains(sel.anchorNode)) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const spaceNode = document.createTextNode('  ');
            range.insertNode(spaceNode);
            range.setStartAfter(spaceNode);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            codeTextarea.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };

    codeTextarea.addEventListener('keydown', onKeyDown);
    toolbar.addEventListener('keydown', onKeyDown);
    codeTextarea.addEventListener('blur', (e) => {
      const nextFocus = e.relatedTarget as Node | null;
      if (nextFocus && (blockEl.contains(nextFocus) || toolbar.contains(nextFocus))) return;
      setTimeout(() => {
        if (!cleanedUp && !blockEl.contains(document.activeElement) && !toolbar.contains(document.activeElement)) {
          commit();
        }
      }, 0);
    });
    return { commit, cancel };
  }

  const standaloneImageMatch =
    block.type === 'paragraph' ? block.raw.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/) : null;

  if (standaloneImageMatch) {
    let cleanedUp = false;
    const initialAlt = standaloneImageMatch[1];
    const initialPath = standaloneImageMatch[2];
    const previewEl = blockEl.querySelector('figure, p') as HTMLElement | null;
    const previewImg = previewEl?.querySelector('img') as HTMLImageElement | null;

    const imageEditor = document.createElement('div');
    imageEditor.className = 'sb-image-editor';
    imageEditor.innerHTML = `
      <label class="sb-image-field">
        <span class="sb-image-field-label">Alt text</span>
        <input type="text" class="sb-img-alt-input" aria-label="Alt text" placeholder="Describe image..." value="${escapeHtml(initialAlt)}" />
      </label>
      <label class="sb-image-field">
        <span class="sb-image-field-label">Image path</span>
        <input type="text" class="sb-img-path-input" aria-label="Image path" placeholder="path/to/image.png" value="${escapeHtml(initialPath)}" />
      </label>
      <div class="sb-image-editor-actions">
        <button type="button" class="sb-btn primary sb-img-apply">Done</button>
        <button type="button" class="sb-btn sb-img-cancel">Cancel</button>
      </div>
    `;

    blockEl.append(imageEditor);

    const altInput = imageEditor.querySelector('.sb-img-alt-input') as HTMLInputElement;
    const pathInput = imageEditor.querySelector('.sb-img-path-input') as HTMLInputElement;

    const toolbar = createEditorToolbar('', blockEl, callbacks.toolbarHost);

    altInput.focus();
    requestAnimationFrame(() => positionFloatingToolbar(toolbar, imageEditor));

    const buildImageMd = () => {
      const alt = altInput.value.replace(/[\r\n\]]/g, '');
      const path = pathInput.value.trim();
      return `![${alt}](${path})`;
    };

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      cleanupToolbar(toolbar, callbacks.toolbarHost);
      imageEditor.remove();
      if (previewEl) previewEl.style.display = '';
      blockEl.classList.remove('sb-editing');
    };

    const commit = () => {
      const md = buildImageMd();
      cleanup();
      if (md !== block.raw) callbacks.onSave(md);
      else callbacks.onCancel();
    };

    const cancel = () => {
      cleanup();
      callbacks.onCancel();
    };

    const onImageInput = () => {
      if (previewImg) previewImg.alt = altInput.value;
      const nextMd = buildImageMd();
      notifyDirty(nextMd !== block.raw);
      callbacks.onContentChange?.(nextMd);
    };

    altInput.addEventListener('input', onImageInput);
    pathInput.addEventListener('input', onImageInput);
    imageEditor.querySelector('.sb-img-apply')?.addEventListener('click', commit);
    imageEditor.querySelector('.sb-img-cancel')?.addEventListener('click', cancel);

    const onInputKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };

    altInput.addEventListener('keydown', onInputKeyDown);
    pathInput.addEventListener('keydown', onInputKeyDown);
    toolbar.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    });

    return { commit, cancel };
  }

  let cleanedUp = false;

  const isHeading = block.type === 'heading';
  const targetEl = isHeading
    ? ((blockEl.querySelector('h1, h2, h3, h4, h5, h6') as HTMLElement | null) ??
      (blockEl.firstElementChild as HTMLElement | null) ??
      blockEl)
    : ((blockEl.firstElementChild as HTMLElement | null) ?? blockEl);

  targetEl.contentEditable = 'true';
  targetEl.classList.add('sb-seamless-editable');
  replaceInlineImagesWithEditableLinks(targetEl);
  const collapseBtns = Array.from(targetEl.querySelectorAll('.sb-collapse-btn')) as HTMLElement[];
  collapseBtns.forEach((btn) => {
    btn.contentEditable = 'false';
  });

  const toolbar = createEditorToolbar('', blockEl, callbacks.toolbarHost);

  targetEl.focus();
  if (callbacks.initialPoint) {
    if (!placeCaretNearPoint(targetEl, callbacks.initialPoint.x, callbacks.initialPoint.y) && callbacks.initialCaret) {
      placeCaretAtEdge(targetEl, callbacks.initialCaret);
    }
  } else if (callbacks.initialCaret) {
    placeCaretAtEdge(targetEl, callbacks.initialCaret);
  }
  requestAnimationFrame(() => positionFloatingToolbar(toolbar, targetEl));

  const updatePos = () => {
    positionFloatingToolbar(toolbar, targetEl);
  };
  targetEl.addEventListener('keyup', updatePos);
  targetEl.addEventListener('mouseup', updatePos);
  // Plain single clicks only: drags, Shift-extends and double-clicks keep the browser's selection.
  const onClickCaret = (e: MouseEvent) => {
    if (e.button !== 0 || e.detail !== 1 || e.shiftKey) return;
    fixCaretAfterClick(targetEl, e.clientX, e.clientY);
  };
  targetEl.addEventListener('click', onClickCaret);

  let slashMenuOpen = false;
  const closeSlashMenu = () => {
    if (!slashMenuOpen) return;
    slashMenuOpen = false;
    callbacks.onSlashCommand?.onClose();
  };

  const checkVisualDirty = (historyMeta?: HistoryPushOptions, skipHistoryPush = false) => {
    const md = htmlToMarkdown(blockEl, block.type);
    notifyDirty(md !== block.raw);
    if (!skipHistoryPush) {
      callbacks.onContentChange?.(md, historyMeta);
    }
  };

  const syncSlashCommandState = () => {
    if (!callbacks.onSlashCommand) return;
    const textBefore = getTextBeforeCaret(targetEl);
    const query = textBefore !== null ? detectSlashQuery(textBefore) : null;
    if (query !== null) {
      if (!slashMenuOpen) {
        slashMenuOpen = true;
        callbacks.onSlashCommand.onOpen(query, getCaretRect(targetEl), closeSlashMenu);
      } else {
        callbacks.onSlashCommand.onFilter(query);
      }
    } else if (slashMenuOpen) {
      closeSlashMenu();
    }
  };

  const onVisualInput = (e?: Event) => {
    if (isNativeHistoryInput(e)) {
      checkVisualDirty(undefined, true);
      syncSlashCommandState();
      return;
    }
    const meta = historyMetaForInput(e);
    if (block.type === 'list' && convertTypedTaskMarkerInListItem(targetEl)) {
      checkVisualDirty({ coalesce: false, kind: 'discrete' });
      return;
    }
    if (block.type === 'paragraph' && callbacks.onLiveBlockConvert) {
      const textBeforeCaret = getTextBeforeCaret(targetEl);
      const beforeText = textBeforeCaret ?? (targetEl.textContent ?? '');
      const trigger = detectLiveMarkdownTrigger(beforeText);
      if (trigger) {
        const afterMd = textBeforeCaret !== null ? getAfterCaretMarkdown(targetEl) : '';
        const convertedMd = buildLiveTriggerMarkdown(trigger, afterMd);
        if (callbacks.onLiveBlockConvert(convertedMd, trigger)) {
          return;
        }
      }
    }
    if (convertTypedListMarker(targetEl)) {
      checkVisualDirty({ coalesce: false, kind: 'discrete' });
      return;
    }
    checkVisualDirty(meta);
    syncSlashCommandState();
  };

  let plainTextPasteUntil = 0;

  const hasClipboardImages = (dt: DataTransfer | null | undefined): boolean => {
    if (!dt) return false;
    if (dt.items) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (item && item.kind === 'file' && item.type.startsWith('image/')) return true;
      }
    }
    if (dt.files) {
      for (let i = 0; i < dt.files.length; i++) {
        const file = dt.files[i];
        if (file && file.type.startsWith('image/')) return true;
      }
    }
    return false;
  };

  const insertInlineResult = (range: Range, sel: Selection, md: string, renderMd: boolean) => {
    range.deleteContents();
    const hasInlineMd = renderMd && /(\*\*|__|~~|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*|_[^_]+_)/.test(md);
    let lastInserted: Node | null = null;
    if (hasInlineMd) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderInlineMarkdown(md, false);
      const frag = document.createDocumentFragment();
      while (tmp.firstChild) {
        lastInserted = tmp.firstChild;
        frag.appendChild(tmp.firstChild);
      }
      if (lastInserted) {
        range.insertNode(frag);
      } else {
        const txt = document.createTextNode(md);
        lastInserted = txt;
        range.insertNode(txt);
      }
    } else {
      const txt = document.createTextNode(md);
      lastInserted = txt;
      range.insertNode(txt);
    }
    if (lastInserted) {
      const afterRange = document.createRange();
      afterRange.setStartAfter(lastInserted);
      afterRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(afterRange);
    }
    checkVisualDirty({ coalesce: false, kind: 'discrete' });
  };

  const splitBlockAtRange = (range: Range): { beforeMd: string; afterMd: string } | null => {
    const marker = '\uE000SB_PASTE\uE000';
    const workingRange = range.cloneRange();
    workingRange.deleteContents();
    const markerNode = document.createTextNode(marker);
    workingRange.insertNode(markerNode);
    const serialized = htmlToMarkdown(blockEl, block.type);
    const markerIdx = serialized.indexOf(marker);
    markerNode.remove();
    if (markerIdx === -1) return null;
    return {
      beforeMd: serialized.slice(0, markerIdx),
      afterMd: serialized.slice(markerIdx + marker.length),
    };
  };

  const applyConvertResult = (result: ClipboardConvertResult, range: Range, sel: Selection): boolean => {
    if (result.kind === 'empty') return false;
    if (result.kind === 'markdownWithWarnings') {
      for (const w of result.warnings) callbacks.onPasteWarning?.(w);
    }
    if (result.kind === 'image') {
      if (!callbacks.onPasteImage) {
        callbacks.onPasteWarning?.('Image paste is not supported in this host.');
        return true;
      }
      const split = splitBlockAtRange(range);
      void callbacks.onPasteImage(result.image, result.alt).then((imgMd) => {
        if (!imgMd || cleanedUp) return;
        if (split && callbacks.onPasteMarkdown) {
          callbacks.onPasteMarkdown(split.beforeMd, imgMd, split.afterMd);
        }
      });
      return true;
    }

    const pastedMd = result.markdown.replace(/\r\n/g, '\n');
    if (!pastedMd) return false;
    const isPlain = result.kind === 'plain';
    const isTable = result.kind === 'table';
    const hasNewline = pastedMd.includes('\n');
    const startsWithBlockMarker =
      !isPlain && /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|```|~~~|---+\s*$|\|.*\|)/.test(pastedMd);
    const treatAsBlock = isTable || (!isPlain && !result.inlineOnly) || hasNewline || startsWithBlockMarker;

    if (treatAsBlock && callbacks.onPasteMarkdown) {
      const marker = '\uE000SB_PASTE\uE000';
      const workingRange = range.cloneRange();
      workingRange.deleteContents();
      const markerNode = document.createTextNode(marker);
      workingRange.insertNode(markerNode);
      const serialized = htmlToMarkdown(blockEl, block.type);
      const markerIdx = serialized.indexOf(marker);
      if (markerIdx !== -1) {
        const beforeMd = serialized.slice(0, markerIdx);
        const afterMd = serialized.slice(markerIdx + marker.length);
        if (isTable || hasNewline || (!isPlain && !result.inlineOnly) || !beforeMd.trim()) {
          if (callbacks.onPasteMarkdown(beforeMd, pastedMd, afterMd)) {
            return true;
          }
        }
      }
      markerNode.remove();
    }

    insertInlineResult(range, sel, pastedMd, !isPlain);
    return true;
  };

  const onCopy = (e: ClipboardEvent) => {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!targetEl.contains(range.commonAncestorContainer)) return;
    const md = extractRangeMarkdownInBlock(blockEl, block, range);
    if (!md) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', md);
  };

  const onCut = (e: ClipboardEvent) => {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!targetEl.contains(range.commonAncestorContainer)) return;
    const md = extractRangeMarkdownInBlock(blockEl, block, range);
    if (!md) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', md);
    range.deleteContents();
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    checkVisualDirty({ coalesce: false, kind: 'discrete' });
  };

  const onPaste = (e: ClipboardEvent) => {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!targetEl.contains(range.commonAncestorContainer)) return;

    const plainTextOnly = Date.now() <= plainTextPasteUntil;
    plainTextPasteUntil = 0;

    const dt = e.clipboardData;
    const html = dt?.getData('text/html') ?? '';
    const text = dt?.getData('text/plain') ?? '';
    const selectedText = range.collapsed ? '' : range.toString();

    if (!plainTextOnly && hasClipboardImages(dt)) {
      e.preventDefault();
      const savedRange = range.cloneRange();
      void extractClipboardImages(dt).then((images) => {
        if (cleanedUp) return;
        const result = convertClipboardToMarkdown({ html, text, images, plainTextOnly, selectedText });
        applyConvertResult(result, savedRange, sel);
      });
      return;
    }

    if (!html && !text) return;
    const result = convertClipboardToMarkdown({ html, text, plainTextOnly, selectedText });
    if (result.kind === 'empty') return;
    e.preventDefault();
    applyConvertResult(result, range, sel);
  };

  targetEl.addEventListener('input', (e) => onVisualInput(e));
  targetEl.addEventListener('copy', onCopy);
  targetEl.addEventListener('cut', onCut);
  targetEl.addEventListener('paste', onPaste);
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    closeSlashMenu();
    targetEl.removeEventListener('keyup', updatePos);
    targetEl.removeEventListener('mouseup', updatePos);
    targetEl.removeEventListener('click', onClickCaret);
    targetEl.removeEventListener('input', onVisualInput);
    targetEl.removeEventListener('copy', onCopy);
    targetEl.removeEventListener('cut', onCut);
    targetEl.removeEventListener('paste', onPaste);
    targetEl.removeEventListener('keydown', onKeyDown);
    cleanupToolbar(toolbar, callbacks.toolbarHost);
    targetEl.style.display = '';
    targetEl.removeAttribute('contenteditable');
    targetEl.classList.remove('sb-seamless-editable');
    collapseBtns.forEach((btn) => {
      btn.removeAttribute('contenteditable');
    });
    blockEl.classList.remove('sb-editing');
  };

  const commit = () => {
    const md = htmlToMarkdown(blockEl, block.type);
    cleanup();
    if (md !== block.raw) callbacks.onSave(md);
    else callbacks.onCancel();
  };

  const cancel = () => {
    cleanup();
    callbacks.onCancel();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
      plainTextPasteUntil = Date.now() + 500;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      commit();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (slashMenuOpen) {
        closeSlashMenu();
        return;
      }
      cancel();
      return;
    }
    if (e.currentTarget === targetEl) {
      if (
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
        callbacks.onExtendSelection
      ) {
        const extendDir: BlockNavDirection = e.key === 'ArrowUp' ? 'prev' : 'next';
        if (isCaretOnEdgeLine(targetEl, extendDir) && callbacks.onExtendSelection(extendDir)) {
          e.preventDefault();
          return;
        }
      }
      if (slashMenuOpen && callbacks.onSlashCommand?.onKeyDown?.(e)) {
        e.preventDefault();
        return;
      }
      if (
        e.key === 'Enter' &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing
      ) {
        e.preventDefault();
        applyInlineFormat(targetEl, 'br');
        checkVisualDirty();
        return;
      }
      if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        !slashMenuOpen &&
        (block.type === 'paragraph' || block.type === 'heading') &&
        callbacks.onSplitParagraph
      ) {
        const split = splitParagraphAtSelection(targetEl);
        if (split) {
          let beforeMd = split.beforeMd;
          if (block.type === 'heading') {
            const match = targetEl.tagName.toLowerCase().match(/^h([1-6])$/);
            const depth = match ? Number(match[1]) : (block.depth ?? 1);
            beforeMd = `${'#'.repeat(depth)} ${split.beforeMd}`;
          }
          if (callbacks.onSplitParagraph(beforeMd, split.afterMd)) {
            e.preventDefault();
            return;
          }
        }
      }
      if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        !slashMenuOpen &&
        block.type === 'list'
      ) {
        const sel = typeof window !== 'undefined' ? window.getSelection() : null;
        const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
        let li = range && range.collapsed ? findClosestListItem(range.startContainer, targetEl) : null;
        if (!li && range && range.collapsed && range.startContainer.nodeType === 1) {
          const containerEl = range.startContainer as HTMLElement;
          const tag = containerEl.tagName.toLowerCase();
          if (tag === 'ul' || tag === 'ol') {
            const candidate =
              containerEl.childNodes[range.startOffset] ??
              containerEl.childNodes[Math.max(0, range.startOffset - 1)];
            if (candidate?.nodeType === 1 && (candidate as HTMLElement).tagName.toLowerCase() === 'li') {
              li = candidate as HTMLElement;
            }
          }
        }
        if (li && range) {
          if (isListItemEmpty(li)) {
            e.preventDefault();
            e.stopPropagation();
            const parentList = li.parentElement;
            const grandTag = parentList?.parentElement?.tagName.toLowerCase();
            if (
              parentList &&
              parentList !== targetEl &&
              (grandTag === 'li' || grandTag === 'ul' || grandTag === 'ol')
            ) {
              if (outdentListItem(li, targetEl, sel, false)) {
                checkVisualDirty();
              }
              return;
            }
            if (parentList && callbacks.onSplitParagraph) {
              const items = Array.from(parentList.children).filter(
                (c): c is HTMLElement => c.tagName.toLowerCase() === 'li'
              );
              const liIdx = items.indexOf(li);
              const beforeCount = liIdx > 0 ? liIdx : 0;
              const afterItems = liIdx >= 0 ? items.slice(liIdx + 1) : [];
              const buildAfterListMd = (trailing: HTMLElement[]): string => {
                const afterList = parentList.cloneNode(false) as HTMLElement;
                const listTag = afterList.tagName.toLowerCase();
                if (listTag === 'ol') {
                  afterList.removeAttribute('start');
                  const curDelim =
                    parentList.getAttribute('data-delimiter') === ')' || /^\s*\d+\)/.test(block.raw)
                      ? ')'
                      : '.';
                  const nextDelim = curDelim === ')' ? '.' : ')';
                  if (nextDelim === ')') afterList.setAttribute('data-delimiter', ')');
                  else afterList.removeAttribute('data-delimiter');
                } else if (listTag === 'ul') {
                  const curBullet = parentList.getAttribute('data-bullet') || '-';
                  const nextBullet = curBullet === '-' ? '*' : '-';
                  afterList.setAttribute('data-bullet', nextBullet);
                }
                for (const afterLi of trailing) {
                  if (listTag === 'ul') afterLi.removeAttribute('data-bullet');
                  afterList.appendChild(afterLi);
                }
                const tempHost = parentList.ownerDocument.createElement('div');
                tempHost.appendChild(afterList);
                return htmlToMarkdown(tempHost, 'list');
              };
              const childLists = Array.from(li.children).filter((c) => {
                const t = c.tagName.toLowerCase();
                return t === 'ul' || t === 'ol';
              });
              const afterParts: string[] = [];
              if (childLists.length > 0) {
                const childHost = parentList.ownerDocument.createElement('div');
                childLists.forEach((cl) => childHost.appendChild(cl));
                const childMd = htmlToMarkdown(childHost, 'list');
                if (childMd) afterParts.push(childMd);
              }
              if (afterItems.length > 0) {
                const afterListMd = buildAfterListMd(afterItems);
                if (afterListMd) afterParts.push(afterListMd);
              }
              li.remove();
              const beforeMd = beforeCount > 0 ? htmlToMarkdown(blockEl, 'list') : '';
              const afterMd = afterParts.join('\n\n');
              if (
                callbacks.onSplitParagraph(beforeMd, afterMd, {
                  insertBlankBetween: afterParts.length > 0,
                })
              ) {
                return;
              }
            }
            if (callbacks.onEnterAtEnd?.()) return;
            return;
          }
          if (li.classList.contains('spec-task-item') || li.querySelector(':scope > .spec-task-row')) {
            if (splitTaskListItem(li, range, sel)) {
              e.preventDefault();
              checkVisualDirty();
              return;
            }
          }
        }
      }
      if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        callbacks.onEnterAtEnd &&
        isCaretOnEdgeLine(targetEl, 'next') &&
        callbacks.onEnterAtEnd()
      ) {
        e.preventDefault();
        return;
      }
      const navDir = callbacks.onNavigate ? blockNavDirection(e) : null;
      if (navDir && isCaretOnEdgeLine(targetEl, navDir) && callbacks.onNavigate?.(navDir)) {
        e.preventDefault();
        return;
      }
      const isTopLevelListBackspace =
        e.key === 'Backspace' &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        block.type === 'list';
      if (
        handleListIndentKeyDown(e, targetEl, checkVisualDirty, {
          allowUnwrapOnBackspace: !isTopLevelListBackspace,
        })
      ) {
        return;
      }
      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        callbacks.onEdgeDelete
      ) {
        const edge: 'start' | 'end' = e.key === 'Backspace' ? 'start' : 'end';
        if (isCaretAtBlockEdge(targetEl, edge) && callbacks.onEdgeDelete(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      if (isTopLevelListBackspace && callbacks.onSplitParagraph) {
        const sel = typeof window !== 'undefined' ? window.getSelection() : null;
        const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
        const li = range && range.collapsed ? findClosestListItem(range.startContainer, targetEl) : null;
        if (li && li.parentElement === targetEl) {
          // Only unwrap to a real paragraph block when the caret is at the very start of `li`.
          const probe = li.ownerDocument.createRange();
          probe.selectNodeContents(li);
          probe.setEnd(range!.startContainer, range!.startOffset);
          const beforeText = probe.toString().replace(/[\u00a0\u200B-\u200D\uFEFF]/g, '').trim();
          const hasLeadingMedia = Boolean(probe.cloneContents().querySelector('img'));
          if (beforeText === '' && !hasLeadingMedia) {
            e.preventDefault();
            e.stopPropagation();
            const parentList = targetEl;
            const items = Array.from(parentList.children).filter(
              (c): c is HTMLElement => c.tagName.toLowerCase() === 'li'
            );
            const liIdx = items.indexOf(li);
            const beforeCount = liIdx > 0 ? liIdx : 0;
            const afterItems = liIdx >= 0 ? items.slice(liIdx + 1) : [];
            const pHost = parentList.ownerDocument.createElement('div');
            const pEl = parentList.ownerDocument.createElement('p');
            const nestedLists: HTMLElement[] = [];
            for (const child of Array.from(li.childNodes)) {
              if (child.nodeType === 1) {
                const el = child as HTMLElement;
                const tag = el.tagName.toLowerCase();
                if (tag === 'ul' || tag === 'ol') {
                  nestedLists.push(el);
                  continue;
                }
                if (el.classList?.contains('spec-task-row')) {
                  const span = el.querySelector('span');
                  if (span) {
                    while (span.firstChild) pEl.appendChild(span.firstChild);
                  }
                  continue;
                }
              }
              pEl.appendChild(child);
            }
            pHost.appendChild(pEl);
            const pMd = htmlToMarkdown(pHost, 'paragraph');
            const trailingParts: string[] = [];
            if (pMd) trailingParts.push(pMd);
            if (nestedLists.length > 0) {
              const nlHost = parentList.ownerDocument.createElement('div');
              nestedLists.forEach((nl) => nlHost.appendChild(nl));
              const nlMd = htmlToMarkdown(nlHost, 'list');
              if (nlMd) trailingParts.push(nlMd);
            }
            if (afterItems.length > 0) {
              const afterList = parentList.cloneNode(false) as HTMLElement;
              if (afterList.tagName.toLowerCase() === 'ol') {
                const startAttr = Number(parentList.getAttribute('start'));
                const baseStart = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;
                afterList.setAttribute('start', String(baseStart + beforeCount));
              }
              afterItems.forEach((item) => afterList.appendChild(item));
              const afterHost = parentList.ownerDocument.createElement('div');
              afterHost.appendChild(afterList);
              const afterListMd = htmlToMarkdown(afterHost, 'list');
              if (afterListMd) trailingParts.push(afterListMd);
            }
            li.remove();
            const beforeMd = beforeCount > 0 ? htmlToMarkdown(blockEl, 'list') : '';
            const afterMd = trailingParts.join('\n\n');
            if (callbacks.onSplitParagraph(beforeMd, afterMd)) return;
          }
        }
      }
      if (isTopLevelListBackspace && handleListIndentKeyDown(e, targetEl, checkVisualDirty)) {
        return;
      }
      handleEditorFormattingShortcut(e, {
        onFormat: (cmd) => {
          if (cmd === 'ul') {
            targetEl.focus();
            document.execCommand('insertUnorderedList', false);
          } else if (cmd === 'ol') {
            targetEl.focus();
            document.execCommand('insertOrderedList', false);
          } else {
            applyInlineFormat(targetEl, cmd);
          }
          checkVisualDirty();
        },
        onLink: () => openLinkPopover(targetEl, targetEl, toolbar, checkVisualDirty),
      });
    }
  };

  toolbar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    const fmt = btn.dataset.fmt as 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'link' | 'br' | undefined;
    if (!fmt) return;
    if (fmt === 'link') {
      openLinkPopover(btn, targetEl, toolbar, checkVisualDirty);
    } else {
      applyInlineFormat(targetEl, fmt);
      checkVisualDirty();
    }
  });

  targetEl.addEventListener('keydown', onKeyDown);
  toolbar.addEventListener('keydown', onKeyDown);
  return { commit, cancel, detach: () => cleanup() };
}
