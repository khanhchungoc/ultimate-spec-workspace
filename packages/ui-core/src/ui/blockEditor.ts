import type { SpecBlock } from '../markdown/parser.ts';
import { iconSvg } from './icons.ts';
import { fixCaretAfterClick, placeCaretNearPoint } from './caretFromPoint.ts';
import { htmlToMarkdown } from '../markdown/richSerializer.ts';
import { createGherkinEditor, isGherkinBlock } from '../markdown/gherkin.ts';
import { highlightCode } from '../markdown/codeHighlight.ts';
import { wrapHighlighted } from './highlightedTextarea.ts';
import {
  blockNavDirection,
  handleEditorFormattingShortcut,
  handleListIndentKeyDown,
  isCaretOnEdgeLine,
  placeCaretAtEdge,
  type BlockNavDirection,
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
  toolbarHost?: HTMLElement;
  /** Rich-text blocks only: caret left the block with ArrowUp/ArrowDown on its edge line. */
  onNavigate?: (dir: BlockNavDirection) => boolean;
  /** Rich-text blocks only: Shift+ArrowUp/ArrowDown at edge line extends selection across blocks. */
  onExtendSelection?: (dir: BlockNavDirection) => boolean;
  /** Rich-text blocks only: where to put the caret on open (default: browser default, start). */
  initialCaret?: 'start' | 'end';
  /** Rich-text blocks only: screen point of the opening click; the caret goes to the nearest text position. */
  initialPoint?: { x: number; y: number };
  /** Rich-text blocks only: slash command menu callbacks triggered when typing `/`. */
  onSlashCommand?: {
    onOpen: (query: string, anchorRect: DOMRect | null, close: () => void) => void;
    onFilter: (query: string) => void;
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
  const existing =
    toolbarEl.querySelector('.sb-link-popover') ??
    toolbarEl.closest('.sb-root')?.querySelector('.sb-link-popover') ??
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
    <input type="text" class="sb-link-text" aria-label="Link text" placeholder="Link text" value="${(existingAnchor?.textContent ?? savedRange?.toString() ?? '').replace(/"/g, '&quot;')}" />
    <input type="url" class="sb-link-url" aria-label="Link URL" placeholder="https://..." value="${(existingAnchor?.getAttribute('href') ?? '').replace(/"/g, '&quot;')}" />
    <button type="button" class="sb-btn primary sb-link-apply" aria-label="Apply link" title="Apply link">${iconSvg('check', 14)}</button>
    <button type="button" class="sb-btn sb-link-cancel" aria-label="Cancel link edit" title="Cancel link edit">${iconSvg('close', 14)}</button>
  `;

  toolbarEl.appendChild(popover);
  const rootHost = (toolbarEl.closest('.sb-root') as HTMLElement | null) ?? toolbarEl;
  if (popover.parentElement !== rootHost) {
    rootHost.appendChild(popover);
  }
  const anchorRect = anchorBtn.getBoundingClientRect();
  const popWidth = popover.offsetWidth || 360;
  const clampedLeft = Math.max(8, Math.min(window.innerWidth - popWidth - 8, anchorRect.left));
  popover.style.top = `${Math.round(anchorRect.bottom + 6)}px`;
  popover.style.left = `${Math.round(clampedLeft)}px`;

  const urlInput = popover.querySelector('.sb-link-url') as HTMLInputElement;
  const textInput = popover.querySelector('.sb-link-text') as HTMLInputElement;
  urlInput.focus();

  const apply = () => {
    const url = urlInput.value.trim();
    const text = textInput.value.trim() || url;
    popover.remove();
    editableEl.focus();
    if (!url) return;

    if (existingAnchor) {
      existingAnchor.setAttribute('href', url);
      existingAnchor.textContent = text;
    } else {
      const a = document.createElement('a');
      a.href = url;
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

  popover.querySelector('.sb-link-apply')?.addEventListener('click', apply);
  popover.querySelector('.sb-link-cancel')?.addEventListener('click', () => {
    popover.remove();
    editableEl.focus();
  });
  popover.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      apply();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      popover.remove();
      editableEl.focus();
    }
  });
  void anchorBtn;
}

export function computeFloatingToolbarPosition(
  rect: { top: number; bottom: number; left: number; width: number },
  barSize: { width: number; height: number },
  viewport: { width: number; height: number },
  minTop = 48
): { top: number; left: number; flipped: boolean } {
  const above = rect.top - barSize.height - 8;
  const flipped = above < minTop;
  const rawTop = flipped ? rect.bottom + 8 : above;
  const top = Math.max(8, Math.min(viewport.height - barSize.height - 8, rawTop));
  const rawLeft = rect.left + rect.width / 2 - barSize.width / 2;
  const left = Math.max(8, Math.min(viewport.width - barSize.width - 8, rawLeft));
  return { top, left, flipped };
}

export function detectSlashQuery(textBeforeCaret: string): string | null {
  const match = textBeforeCaret.match(/(?:^|\s)\/([^\s]*)$/);
  return match ? match[1] : null;
}

function getTextBeforeCaret(root: HTMLElement): { text: string; rect: DOMRect | null } | null {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return null;
  const preRange = document.createRange();
  preRange.selectNodeContents(root);
  preRange.setEnd(range.startContainer, range.startOffset);
  const caretRect = range.getBoundingClientRect();
  const rect =
    caretRect && (caretRect.width > 0 || caretRect.height > 0 || caretRect.top > 0 || caretRect.left > 0)
      ? caretRect
      : root.getBoundingClientRect();
  return { text: preRange.toString(), rect };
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
  const pos = computeFloatingToolbarPosition(
    rect,
    { width: bar.offsetWidth || 320, height: bar.offsetHeight || 34 },
    { width: window.innerWidth, height: window.innerHeight }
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
  bar.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) e.preventDefault();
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
    bar.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('button')) e.preventDefault();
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
  (toolbar.querySelector('.sb-link-popover') ?? toolbar.closest('.sb-root')?.querySelector('.sb-link-popover'))?.remove();
  toolbar.remove();
  if (toolbarHost) {
    toolbarHost.innerHTML = '';
  }
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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

  if (block.type === 'code' || block.type === 'frontmatter') {
    const isFrontmatter = block.type === 'frontmatter';
    const lang = block.lang ?? '';
    const wrapValue = (val: string) => (isFrontmatter ? `---\n${val}\n---` : `\`\`\`${lang}\n${val}\n\`\`\``);
    const initialVal = block.value ?? '';
    let isRawMode = false;
    let cleanedUp = false;

    blockEl.innerHTML = '';
    const isGherkin = !isFrontmatter && isGherkinBlock(initialVal, lang);
    const codeTextarea = isGherkin ? createGherkinEditor(initialVal) : document.createElement('textarea');
    codeTextarea.classList.add('sb-raw-textarea', 'sb-code-edit-textarea');
    codeTextarea.value = initialVal;
    // Live colours: other languages colour a copy behind the textarea (so native undo and caret stay intact).
    const codeBox: HTMLElement = isGherkin
      ? codeTextarea
      : wrapHighlighted(
          codeTextarea,
          (code) => highlightCode(code, isFrontmatter ? 'yaml' : lang),
          /^(md|markdown)$/i.test(lang) ? 'sb-hl-md' : ''
        );
    const syncCodeRows = () => {
      codeTextarea.rows = Math.max(1, codeTextarea.value.split(/\r?\n/).length);
    };
    syncCodeRows();

    const rawTextarea = document.createElement('textarea');
    rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
    rawTextarea.value = block.raw;
    rawTextarea.rows = Math.max(3, block.raw.split(/\r?\n/).length);
    rawTextarea.style.display = 'none';

    blockEl.append(codeBox, rawTextarea);

    const toolbar = createEditorToolbar(
      `
      <button type="button" class="sb-btn sb-raw-toggle" aria-pressed="false" title="Edit this block as raw Markdown">Edit as Markdown</button>
      `,
      blockEl,
      callbacks.toolbarHost
    );

    const rawToggleBtn = toolbar.querySelector('.sb-raw-toggle') as HTMLButtonElement;
    codeTextarea.focus();
    requestAnimationFrame(() => positionFloatingToolbar(toolbar, codeTextarea));

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      cleanupToolbar(toolbar, callbacks.toolbarHost);
      blockEl.classList.remove('sb-editing');
    };

    const commit = () => {
      if (isRawMode) {
        const md = rawTextarea.value;
        cleanup();
        if (md !== block.raw) callbacks.onSave(md);
        else callbacks.onCancel();
        return;
      }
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

    codeTextarea.addEventListener('input', () => {
      syncCodeRows();
      notifyDirty(codeTextarea.value !== initialVal);
    });
    rawTextarea.addEventListener('input', () => {
      rawTextarea.rows = Math.max(3, rawTextarea.value.split(/\r?\n/).length);
      notifyDirty(rawTextarea.value !== block.raw);
    });

    toolbar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      if (btn === rawToggleBtn) {
        isRawMode = !isRawMode;
        if (isRawMode) {
          rawTextarea.value =
            codeTextarea.value === initialVal
              ? block.raw
              : wrapValue(codeTextarea.value);
          rawTextarea.rows = Math.max(3, rawTextarea.value.split(/\r?\n/).length);
          codeBox.style.display = 'none';
          rawTextarea.style.display = 'block';
          rawToggleBtn.setAttribute('aria-pressed', 'true');
          rawTextarea.focus();
          positionFloatingToolbar(toolbar, rawTextarea);
        } else {
          const fenceMatch = isFrontmatter
            ? rawTextarea.value.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*$/)
            : rawTextarea.value.match(/^```[^\n]*\n([\s\S]*?)\n```\s*$/);
          if (fenceMatch) {
            codeTextarea.value = fenceMatch[1];
            syncCodeRows();
          }
          rawTextarea.style.display = 'none';
          codeBox.style.display = '';
          rawToggleBtn.setAttribute('aria-pressed', 'false');
          codeTextarea.focus();
          positionFloatingToolbar(toolbar, codeTextarea);
        }
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };

    codeTextarea.addEventListener('keydown', onKeyDown);
    rawTextarea.addEventListener('keydown', onKeyDown);
    toolbar.addEventListener('keydown', onKeyDown);
    return { commit, cancel };
  }

  const standaloneImageMatch =
    block.type === 'paragraph' ? block.raw.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/) : null;

  if (standaloneImageMatch) {
    let isRawMode = false;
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
        <input type="text" class="sb-img-alt-input" aria-label="Alt text" placeholder="Describe image..." value="${escapeAttr(initialAlt)}" />
      </label>
      <label class="sb-image-field">
        <span class="sb-image-field-label">Image path</span>
        <input type="text" class="sb-img-path-input" aria-label="Image path" placeholder="path/to/image.png" value="${escapeAttr(initialPath)}" />
      </label>
      <div class="sb-image-editor-actions">
        <button type="button" class="sb-btn primary sb-img-apply">Done</button>
        <button type="button" class="sb-btn sb-img-cancel">Cancel</button>
      </div>
    `;

    const rawTextarea = document.createElement('textarea');
    rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
    rawTextarea.value = block.raw;
    rawTextarea.rows = Math.max(3, block.raw.split(/\r?\n/).length);
    rawTextarea.style.display = 'none';

    blockEl.append(imageEditor, rawTextarea);

    const altInput = imageEditor.querySelector('.sb-img-alt-input') as HTMLInputElement;
    const pathInput = imageEditor.querySelector('.sb-img-path-input') as HTMLInputElement;

    const toolbar = createEditorToolbar(
      `
      <button type="button" class="sb-btn sb-raw-toggle" aria-pressed="false" title="Edit this block as raw Markdown">Edit as Markdown</button>
      `,
      blockEl,
      callbacks.toolbarHost
    );

    const rawToggleBtn = toolbar.querySelector('.sb-raw-toggle') as HTMLButtonElement;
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
      rawTextarea.remove();
      if (previewEl) previewEl.style.display = '';
      blockEl.classList.remove('sb-editing');
    };

    const commit = () => {
      const md = isRawMode ? rawTextarea.value : buildImageMd();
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
      notifyDirty(buildImageMd() !== block.raw);
    };

    altInput.addEventListener('input', onImageInput);
    pathInput.addEventListener('input', onImageInput);
    rawTextarea.addEventListener('input', () => {
      notifyDirty(rawTextarea.value !== block.raw);
    });

    imageEditor.querySelector('.sb-img-apply')?.addEventListener('click', commit);
    imageEditor.querySelector('.sb-img-cancel')?.addEventListener('click', cancel);

    toolbar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      if (btn === rawToggleBtn) {
        isRawMode = !isRawMode;
        if (isRawMode) {
          rawTextarea.value = buildImageMd();
          rawTextarea.rows = Math.max(3, rawTextarea.value.split(/\r?\n/).length);
          if (previewEl) previewEl.style.display = 'none';
          imageEditor.style.display = 'none';
          rawTextarea.style.display = 'block';
          rawToggleBtn.setAttribute('aria-pressed', 'true');
          rawTextarea.focus();
          positionFloatingToolbar(toolbar, rawTextarea);
        } else {
          const parsed = rawTextarea.value.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
          if (parsed) {
            altInput.value = parsed[1];
            pathInput.value = parsed[2];
          }
          rawTextarea.style.display = 'none';
          if (previewEl) previewEl.style.display = '';
          imageEditor.style.display = '';
          rawToggleBtn.setAttribute('aria-pressed', 'false');
          altInput.focus();
          positionFloatingToolbar(toolbar, imageEditor);
        }
      }
    });

    const onInputKeyDown = (e: KeyboardEvent) => {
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
    rawTextarea.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    });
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

  let isRawMode = false;
  let currentRaw = block.raw;
  let cleanedUp = false;

  const isHeading = block.type === 'heading';
  const targetEl = isHeading
    ? ((blockEl.querySelector('h1, h2, h3, h4, h5, h6') as HTMLElement | null) ??
      (blockEl.firstElementChild as HTMLElement | null) ??
      blockEl)
    : ((blockEl.firstElementChild as HTMLElement | null) ?? blockEl);

  targetEl.contentEditable = 'true';
  targetEl.classList.add('sb-seamless-editable');
  const collapseBtns = Array.from(targetEl.querySelectorAll('.sb-collapse-btn')) as HTMLElement[];
  collapseBtns.forEach((btn) => {
    btn.contentEditable = 'false';
  });

  const toolbar = createEditorToolbar(
    `
    <button type="button" class="sb-btn sb-btn-compact sb-raw-toggle" aria-pressed="false" title="Edit this block as raw Markdown">Edit as Markdown</button>
    `,
    blockEl,
    callbacks.toolbarHost
  );

  const rawTextarea = document.createElement('textarea');
  rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
  rawTextarea.value = currentRaw;
  rawTextarea.rows = Math.max(3, currentRaw.split(/\r?\n/).length + 1);
  rawTextarea.style.display = 'none';
  blockEl.appendChild(rawTextarea);

  targetEl.focus();
  if (callbacks.initialPoint) placeCaretNearPoint(targetEl, callbacks.initialPoint.x, callbacks.initialPoint.y);
  else if (callbacks.initialCaret) placeCaretAtEdge(targetEl, callbacks.initialCaret);
  requestAnimationFrame(() => positionFloatingToolbar(toolbar, targetEl));

  const updatePos = () => {
    if (!isRawMode) positionFloatingToolbar(toolbar, targetEl);
  };
  targetEl.addEventListener('keyup', updatePos);
  targetEl.addEventListener('mouseup', updatePos);
  // Plain single clicks only: drags, Shift-extends and double-clicks keep the browser's selection.
  const onClickCaret = (e: MouseEvent) => {
    if (e.button !== 0 || e.detail !== 1 || e.shiftKey || isRawMode) return;
    fixCaretAfterClick(targetEl, e.clientX, e.clientY);
  };
  targetEl.addEventListener('click', onClickCaret);

  let slashMenuOpen = false;
  const closeSlashMenu = () => {
    if (!slashMenuOpen) return;
    slashMenuOpen = false;
    callbacks.onSlashCommand?.onClose();
  };

  const checkVisualDirty = () => {
    notifyDirty(htmlToMarkdown(blockEl, block.type) !== block.raw);
  };

  const onVisualInput = () => {
    checkVisualDirty();
    if (!callbacks.onSlashCommand || isRawMode) return;
    const caretInfo = getTextBeforeCaret(targetEl);
    const query = caretInfo ? detectSlashQuery(caretInfo.text) : null;
    if (query !== null) {
      if (!slashMenuOpen) {
        slashMenuOpen = true;
        callbacks.onSlashCommand.onOpen(query, caretInfo?.rect ?? null, closeSlashMenu);
      } else {
        callbacks.onSlashCommand.onFilter(query);
      }
    } else if (slashMenuOpen) {
      closeSlashMenu();
    }
  };

  targetEl.addEventListener('input', onVisualInput);
  rawTextarea.addEventListener('input', () => {
    notifyDirty(rawTextarea.value !== block.raw);
  });

  const rawToggleBtn = toolbar.querySelector('.sb-raw-toggle') as HTMLButtonElement;
  const fmtButtons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('[data-fmt]'));

  const setRawMode = (nextRaw: boolean) => {
    isRawMode = nextRaw;
    fmtButtons.forEach((b) => {
      b.disabled = isRawMode;
    });
    if (isRawMode) {
      closeSlashMenu();
      (toolbar.querySelector('.sb-link-popover') ?? toolbar.closest('.sb-root')?.querySelector('.sb-link-popover'))?.remove();
      currentRaw = htmlToMarkdown(blockEl, block.type);
      rawTextarea.value = currentRaw;
      rawTextarea.rows = Math.max(3, currentRaw.split(/\r?\n/).length + 1);
      targetEl.style.display = 'none';
      rawTextarea.style.display = 'block';
      rawToggleBtn.setAttribute('aria-pressed', 'true');
      rawTextarea.focus();
      positionFloatingToolbar(toolbar, rawTextarea);
    } else {
      currentRaw = rawTextarea.value;
      rawTextarea.style.display = 'none';
      targetEl.style.display = '';
      rawToggleBtn.setAttribute('aria-pressed', 'false');
      targetEl.focus();
      positionFloatingToolbar(toolbar, targetEl);
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    closeSlashMenu();
    targetEl.removeEventListener('keyup', updatePos);
    targetEl.removeEventListener('mouseup', updatePos);
    targetEl.removeEventListener('click', onClickCaret);
    targetEl.removeEventListener('input', onVisualInput);
    targetEl.removeEventListener('keydown', onKeyDown);
    cleanupToolbar(toolbar, callbacks.toolbarHost);
    rawTextarea.remove();
    targetEl.style.display = '';
    targetEl.removeAttribute('contenteditable');
    targetEl.classList.remove('sb-seamless-editable');
    collapseBtns.forEach((btn) => {
      btn.removeAttribute('contenteditable');
    });
    blockEl.classList.remove('sb-editing');
  };

  const commit = () => {
    const md = isRawMode ? rawTextarea.value : htmlToMarkdown(blockEl, block.type);
    cleanup();
    if (md !== block.raw) callbacks.onSave(md);
    else callbacks.onCancel();
  };

  const cancel = () => {
    cleanup();
    callbacks.onCancel();
  };

  const onKeyDown = (e: KeyboardEvent) => {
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
    if (!isRawMode && e.currentTarget === targetEl) {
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
      const navDir = callbacks.onNavigate ? blockNavDirection(e) : null;
      if (navDir && isCaretOnEdgeLine(targetEl, navDir) && callbacks.onNavigate?.(navDir)) {
        e.preventDefault();
        return;
      }
      if (handleListIndentKeyDown(e, targetEl, checkVisualDirty)) {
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
    if (btn === rawToggleBtn) {
      setRawMode(!isRawMode);
      return;
    }

    const fmt = btn.dataset.fmt as 'bold' | 'italic' | 'underline' | 'code' | 'link' | 'br' | undefined;
    if (!fmt || isRawMode) return;
    if (fmt === 'link') {
      openLinkPopover(btn, targetEl, toolbar, checkVisualDirty);
    } else {
      applyInlineFormat(targetEl, fmt);
      checkVisualDirty();
    }
  });

  targetEl.addEventListener('keydown', onKeyDown);
  rawTextarea.addEventListener('keydown', onKeyDown);
  toolbar.addEventListener('keydown', onKeyDown);
  return { commit, cancel, detach: () => { if (!isRawMode) cleanup(); } };
}
