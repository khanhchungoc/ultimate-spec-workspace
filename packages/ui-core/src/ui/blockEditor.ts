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
  onDirtyChange?: (dirty: boolean) => void;
  toolbarHost?: HTMLElement;
}

const SVG_ATTRS =
  'width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICON_BREAK = `<svg ${SVG_ATTRS}><path d="M13 4v4a2 2 0 0 1-2 2H4"/><path d="M7 7l-3 3 3 3"/></svg>`;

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
    <button type="button" class="sb-btn primary sb-link-apply">Apply</button>
    <button type="button" class="sb-btn sb-link-cancel">Cancel</button>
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

export function positionFloatingToolbar(bar: HTMLElement, fallbackEl: HTMLElement): void {
  if (!bar.classList.contains('sb-floating-bar')) return;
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

export function createFloatingToolbar(
  buttonsHtml: string,
  mountTarget: HTMLElement = document.body
): HTMLElement {
  document.querySelectorAll('.sb-floating-bar').forEach((el) => el.remove());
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

export function createEditorToolbar(
  buttonsHtml: string,
  blockEl: HTMLElement,
  toolbarHost?: HTMLElement
): HTMLElement {
  if (toolbarHost) {
    document.querySelectorAll('.sb-floating-bar').forEach((el) => el.remove());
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
  return createFloatingToolbar(buttonsHtml, fallbackHost);
}

function cleanupToolbar(toolbar: HTMLElement, toolbarHost?: HTMLElement): void {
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
    const codeTextarea = document.createElement('textarea');
    codeTextarea.className = 'sb-raw-textarea sb-code-edit-textarea';
    codeTextarea.value = initialVal;
    const syncCodeRows = () => {
      codeTextarea.rows = Math.max(1, codeTextarea.value.split(/\r?\n/).length);
    };
    syncCodeRows();

    const rawTextarea = document.createElement('textarea');
    rawTextarea.className = 'sb-raw-textarea sb-seamless-raw';
    rawTextarea.value = block.raw;
    rawTextarea.rows = Math.max(3, block.raw.split(/\r?\n/).length);
    rawTextarea.style.display = 'none';

    blockEl.append(codeTextarea, rawTextarea);

    const toolbar = createEditorToolbar(
      `
      <button type="button" class="sb-btn sb-raw-toggle">Raw MD</button>
      <span class="sb-toolbar-sep"></span>
      <button type="button" class="sb-btn primary sb-edit-done" title="Done (Ctrl+S)">Done</button>
      <button type="button" class="sb-btn sb-edit-cancel" title="Cancel (Esc)">Cancel</button>
      <span class="sb-toolbar-hint"><kbd class="sb-kbd">Esc</kbd></span>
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
          codeTextarea.style.display = 'none';
          rawTextarea.style.display = 'block';
          rawToggleBtn.classList.add('primary');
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
          codeTextarea.style.display = 'block';
          rawToggleBtn.classList.remove('primary');
          codeTextarea.focus();
          positionFloatingToolbar(toolbar, codeTextarea);
        }
        return;
      }
      if (btn.classList.contains('sb-edit-done')) commit();
      else if (btn.classList.contains('sb-edit-cancel')) cancel();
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
      <button type="button" class="sb-btn sb-raw-toggle">Raw MD</button>
      <span class="sb-toolbar-sep"></span>
      <button type="button" class="sb-btn primary sb-edit-done" title="Done (Ctrl+S)">Done</button>
      <button type="button" class="sb-btn sb-edit-cancel" title="Cancel (Esc)">Cancel</button>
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
          rawToggleBtn.classList.add('primary');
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
          rawToggleBtn.classList.remove('primary');
          altInput.focus();
          positionFloatingToolbar(toolbar, imageEditor);
        }
        return;
      }
      if (btn.classList.contains('sb-edit-done')) commit();
      else if (btn.classList.contains('sb-edit-cancel')) cancel();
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

  const breakButtonHtml = isHeading
    ? ''
    : `<button type="button" class="sb-btn sb-btn-compact" data-fmt="br" aria-label="Line Break" title="Line Break">${ICON_BREAK}</button>`;

  const toolbar = createEditorToolbar(
    `
    <button type="button" class="sb-btn sb-btn-compact" data-fmt="bold" aria-label="Bold" title="Bold"><strong>B</strong></button>
    <button type="button" class="sb-btn sb-btn-compact" data-fmt="italic" aria-label="Italic" title="Italic"><em>I</em></button>
    <button type="button" class="sb-btn sb-btn-compact" data-fmt="code" title="Inline Code">Code</button>
    <button type="button" class="sb-btn sb-btn-compact" data-fmt="link" title="Link">Link</button>
    ${breakButtonHtml}
    <span class="sb-toolbar-sep"></span>
    <button type="button" class="sb-btn sb-btn-compact sb-raw-toggle" title="Toggle Raw Markdown">Raw MD</button>
    <button type="button" class="sb-btn sb-btn-compact primary sb-edit-done" title="Done (Ctrl+S)">Done</button>
    <button type="button" class="sb-btn sb-btn-compact sb-edit-cancel" title="Cancel (Esc)">Cancel</button>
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
  requestAnimationFrame(() => positionFloatingToolbar(toolbar, targetEl));

  const updatePos = () => {
    if (!isRawMode) positionFloatingToolbar(toolbar, targetEl);
  };
  targetEl.addEventListener('keyup', updatePos);
  targetEl.addEventListener('mouseup', updatePos);

  const checkVisualDirty = () => {
    notifyDirty(htmlToMarkdown(blockEl, block.type) !== block.raw);
  };

  targetEl.addEventListener('input', checkVisualDirty);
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
      (toolbar.querySelector('.sb-link-popover') ?? toolbar.closest('.sb-root')?.querySelector('.sb-link-popover'))?.remove();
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
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    targetEl.removeEventListener('keyup', updatePos);
    targetEl.removeEventListener('mouseup', updatePos);
    targetEl.removeEventListener('input', checkVisualDirty);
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };

  toolbar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    if (btn === rawToggleBtn) {
      setRawMode(!isRawMode);
      return;
    }
    if (btn.classList.contains('sb-edit-done')) {
      commit();
      return;
    }
    if (btn.classList.contains('sb-edit-cancel')) {
      cancel();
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
  return { commit, cancel };
}
