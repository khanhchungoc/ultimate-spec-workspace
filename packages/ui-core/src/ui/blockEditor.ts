import type { SpecBlock } from '../markdown/parser.ts';
import { htmlToMarkdown } from '../markdown/richSerializer.ts';

export { htmlToMarkdown };

export interface EditorHandle {
  commit: () => void;
  cancel: () => void;
}

export interface BlockEditorCallbacks {
  onSave: (md: string) => void;
  onCancel: () => void;
}

export function applyInlineFormat(
  editableEl: HTMLElement,
  command: 'bold' | 'italic' | 'underline' | 'code' | 'br'
): void {
  editableEl.focus();
  if (command === 'bold' || command === 'italic' || command === 'underline') {
    document.execCommand(command, false);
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
    const codeEl = document.createElement('code');
    if (range.collapsed) {
      codeEl.textContent = 'code';
      range.insertNode(codeEl);
      range.selectNodeContents(codeEl);
    } else {
      codeEl.appendChild(range.extractContents());
      range.insertNode(codeEl);
      range.selectNodeContents(codeEl);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

export function openLinkPopover(
  anchorBtn: HTMLElement,
  editableEl: HTMLElement,
  toolbarEl: HTMLElement
): void {
  const existing = toolbarEl.querySelector('.sb-link-popover');
  if (existing) {
    existing.remove();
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
  popover.innerHTML = `
    <input type="text" class="sb-link-text" placeholder="Link text" value="${(existingAnchor?.textContent ?? savedRange?.toString() ?? '').replace(/"/g, '&quot;')}" />
    <input type="url" class="sb-link-url" placeholder="https://..." value="${(existingAnchor?.getAttribute('href') ?? '').replace(/"/g, '&quot;')}" />
    <button type="button" class="sb-btn primary sb-link-apply">Apply</button>
    <button type="button" class="sb-btn sb-link-cancel">Cancel</button>
  `;

  toolbarEl.appendChild(popover);
  const urlInput = popover.querySelector('.sb-link-url') as HTMLInputElement;
  const textInput = popover.querySelector('.sb-link-text') as HTMLInputElement;
  urlInput.focus();

  const apply = () => {
    const url = urlInput.value.trim();
    const text = textInput.value.trim() || url;
    popover.remove();
    if (!url) return;

    editableEl.focus();
    if (existingAnchor) {
      existingAnchor.setAttribute('href', url);
      existingAnchor.textContent = text;
      return;
    }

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
  };

  popover.querySelector('.sb-link-apply')?.addEventListener('click', apply);
  popover.querySelector('.sb-link-cancel')?.addEventListener('click', () => popover.remove());
  popover.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      apply();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      popover.remove();
    }
  });
  void anchorBtn;
}

export function positionFloatingToolbar(bar: HTMLElement, fallbackEl: HTMLElement): void {
  let rect: DOMRect | null = null;
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && fallbackEl.contains(sel.anchorNode)) {
    const r = sel.getRangeAt(0).getBoundingClientRect();
    if (r.width > 0 || r.height > 0) rect = r;
  }
  if (!rect) rect = fallbackEl.getBoundingClientRect();
  const barH = bar.offsetHeight || 34;
  const top = Math.max(48, rect.top - barH - 8);
  const left = Math.max(8, Math.min(window.innerWidth - (bar.offsetWidth || 320) - 8, rect.left));
  bar.style.top = `${top}px`;
  bar.style.left = `${left}px`;
}

export function createFloatingToolbar(buttonsHtml: string): HTMLElement {
  document.querySelectorAll('.sb-floating-bar').forEach((el) => el.remove());
  const bar = document.createElement('div');
  bar.className = 'sb-floating-bar';
  bar.innerHTML = buttonsHtml;
  bar.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) e.preventDefault();
  });
  document.body.appendChild(bar);
  return bar;
}

export function mountVisualBlockEditor(
  blockEl: HTMLElement,
  block: SpecBlock,
  callbacks: BlockEditorCallbacks
): EditorHandle {
  blockEl.classList.add('sb-editing');

  if (block.type === 'code') {
    blockEl.innerHTML = '';
    const textarea = document.createElement('textarea');
    textarea.className = 'sb-raw-textarea sb-seamless-raw';
    textarea.value = block.raw;
    textarea.rows = Math.max(4, block.raw.split(/\r?\n/).length + 1);
    blockEl.appendChild(textarea);
    textarea.focus();

    const commit = () => {
      if (textarea.value !== block.raw) callbacks.onSave(textarea.value);
      else callbacks.onCancel();
    };
    textarea.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        callbacks.onCancel();
      }
    });
    return { commit, cancel: callbacks.onCancel };
  }

  let isRawMode = false;
  let currentRaw = block.raw;

  const targetEl = (blockEl.firstElementChild as HTMLElement) ?? blockEl;
  targetEl.contentEditable = 'true';
  targetEl.classList.add('sb-seamless-editable');
  targetEl.querySelectorAll('.sb-collapse-btn').forEach((btn) => {
    (btn as HTMLElement).contentEditable = 'false';
  });

  const toolbar = createFloatingToolbar(`
    <button type="button" class="sb-btn" data-fmt="bold" title="Bold"><strong>B</strong></button>
    <button type="button" class="sb-btn" data-fmt="italic" title="Italic"><em>I</em></button>
    <button type="button" class="sb-btn" data-fmt="underline" title="Underline"><u>U</u></button>
    <button type="button" class="sb-btn" data-fmt="code" title="Inline Code">Code</button>
    <button type="button" class="sb-btn" data-fmt="link" title="Link">Link</button>
    <button type="button" class="sb-btn" data-fmt="br" title="Line Break">↵ Break</button>
    <button type="button" class="sb-btn sb-raw-toggle">Raw MD</button>
  `);

  const rawTextarea = document.createElement('textarea');
  rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
  rawTextarea.value = currentRaw;
  rawTextarea.rows = Math.max(3, currentRaw.split(/\r?\n/).length + 1);
  rawTextarea.style.display = 'none';
  blockEl.appendChild(rawTextarea);

  targetEl.focus();
  requestAnimationFrame(() => positionFloatingToolbar(toolbar, targetEl));

  const updatePos = () => {
    if (!isRawMode) positionFloatingToolbar(toolbar, targetEl);
  };
  targetEl.addEventListener('keyup', updatePos);
  targetEl.addEventListener('mouseup', updatePos);

  const rawToggleBtn = toolbar.querySelector('.sb-raw-toggle') as HTMLButtonElement;

  toolbar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    if (btn === rawToggleBtn) {
      isRawMode = !isRawMode;
      if (isRawMode) {
        currentRaw = htmlToMarkdown(blockEl, block.type);
        rawTextarea.value = currentRaw;
        rawTextarea.rows = Math.max(3, currentRaw.split(/\r?\n/).length + 1);
        targetEl.style.display = 'none';
        rawTextarea.style.display = 'block';
        rawToggleBtn.classList.add('primary');
        rawTextarea.focus();
        positionFloatingToolbar(toolbar, rawTextarea);
      } else {
        currentRaw = rawTextarea.value;
        rawTextarea.style.display = 'none';
        targetEl.style.display = '';
        rawToggleBtn.classList.remove('primary');
        targetEl.focus();
        positionFloatingToolbar(toolbar, targetEl);
      }
      return;
    }

    const fmt = btn.dataset.fmt as 'bold' | 'italic' | 'underline' | 'code' | 'link' | 'br' | undefined;
    if (!fmt || isRawMode) return;
    if (fmt === 'link') openLinkPopover(btn, targetEl, toolbar);
    else applyInlineFormat(targetEl, fmt);
  });

  const cleanup = () => {
    toolbar.remove();
    targetEl.contentEditable = 'false';
    targetEl.classList.remove('sb-seamless-editable');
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };

  targetEl.addEventListener('keydown', onKeyDown);
  rawTextarea.addEventListener('keydown', onKeyDown);
  return { commit, cancel };
}
