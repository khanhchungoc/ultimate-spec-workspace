import {
  parseLocalMarkdownLink,
  sliceMarkdownByHeading,
  type ParsedLocalLink,
} from '../markdown/linkSlicer.ts';
import { escapeHtml } from '../markdown/renderer.ts';

export interface LinkPreviewCallbacks {
  readFile: (relPath: string) => Promise<string>;
  renderMarkdown: (md: string) => string;
  onOpenInTab: (relPath: string, headingSlug: string | null) => void;
  onEditInModal?: (relPath: string, headingSlug: string | null) => void;
}

export interface LinkActionController {
  handleLinkClick: (anchor: HTMLAnchorElement, event: MouseEvent) => Promise<boolean>;
  closeAll: () => void;
}

function formatLinkTargetLabel(parsed: ParsedLocalLink): string {
  return parsed.headingSlug ? `${parsed.targetPath}#${parsed.headingSlug}` : parsed.targetPath;
}

async function loadRenderedPreviewHtml(
  parsed: ParsedLocalLink,
  callbacks: LinkPreviewCallbacks
): Promise<string> {
  const rawMd = await callbacks.readFile(parsed.targetPath);
  if (!parsed.headingSlug) {
    return callbacks.renderMarkdown(rawMd);
  }

  const sliced = sliceMarkdownByHeading(rawMd, parsed.headingSlug);
  if (sliced.found) {
    return callbacks.renderMarkdown(sliced.slicedMarkdown);
  }

  const notice = `<div class="sb-link-missing" style="padding:6px 10px;margin-bottom:8px;border:1px solid var(--sb-border,#e5e7eb);border-radius:4px;font-size:12px;color:var(--sb-muted,#6b7280);">Section <code>#${escapeHtml(parsed.headingSlug)}</code> not found. Showing full file.</div>`;
  return `${notice}${callbacks.renderMarkdown(rawMd)}`;
}

/**
 * Create a controller managing local Markdown link popovers, read-only preview modals,
 * and depth-1 inline accordions inside a Spec Browser document container.
 */
export function createLinkActionController(
  docEl: HTMLElement,
  getCurrentPath: () => string,
  callbacks: LinkPreviewCallbacks
): LinkActionController {
  const doc = docEl.ownerDocument ?? document;

  let activePopover: HTMLElement | null = null;
  let activeModalBackdrop: HTMLElement | null = null;
  let popoverCleanup: (() => void) | null = null;
  let modalCleanup: (() => void) | null = null;
  let modalReqId = 0;

  function closePopover(): void {
    popoverCleanup?.();
    popoverCleanup = null;
    activePopover?.remove();
    activePopover = null;
  }

  function closeModal(): void {
    modalReqId++;
    modalCleanup?.();
    modalCleanup = null;
    activeModalBackdrop?.remove();
    activeModalBackdrop = null;
  }

  function closeAll(): void {
    closePopover();
    closeModal();
    docEl.querySelectorAll('.sb-link-accordion').forEach((el) => el.remove());
  }

  async function openModal(parsed: ParsedLocalLink): Promise<void> {
    closeModal();
    const reqId = ++modalReqId;
    const targetLabel = formatLinkTargetLabel(parsed);

    const backdrop = doc.createElement('div');
    backdrop.className = 'sb-link-modal-backdrop';
    backdrop.style.cssText =
      'position:fixed;inset:0;z-index:1100;background:rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;padding:24px;';

    const modal = doc.createElement('div');
    modal.className = 'sb-link-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('data-read-only', 'true');
    modal.style.cssText =
      'width:min(820px,92vw);max-height:84vh;display:flex;flex-direction:column;background:var(--sb-bg,#fff);color:var(--sb-fg,#1f2937);border:1px solid var(--sb-border,#e5e7eb);border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,0.35);overflow:hidden;';

    const editBtnHtml = callbacks.onEditInModal
      ? `<button class="sb-btn" type="button" data-link-act="edit-modal">Edit in Modal</button>`
      : '';

    modal.innerHTML = `
      <div class="sb-link-modal-header" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:var(--sb-surface,#f8fafc);border-bottom:1px solid var(--sb-border,#e5e7eb);">
        <span class="sb-link-modal-title" style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(targetLabel)}</span>
        <button class="sb-btn" type="button" data-link-act="close" aria-label="Close">×</button>
      </div>
      <div class="sb-link-modal-body" style="flex:1;overflow-y:auto;padding:16px 20px;">
        <div style="color:var(--sb-muted,#6b7280);font-size:12px;">Loading preview...</div>
      </div>
      <div class="sb-link-modal-actions" style="display:flex;justify-content:flex-end;gap:8px;padding:10px 14px;background:var(--sb-surface,#f8fafc);border-top:1px solid var(--sb-border,#e5e7eb);">
        ${editBtnHtml}
        <button class="sb-btn primary" type="button" data-link-act="open-tab">Open in Tab</button>
        <button class="sb-btn" type="button" data-link-act="close">Close</button>
      </div>
    `;

    backdrop.appendChild(modal);
    doc.body.appendChild(backdrop);
    activeModalBackdrop = backdrop;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    doc.addEventListener('keydown', onKeyDown);
    modalCleanup = () => doc.removeEventListener('keydown', onKeyDown);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    modal.querySelectorAll('[data-link-act="close"]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal());
    });
    modal.querySelector('[data-link-act="open-tab"]')?.addEventListener('click', () => {
      closeModal();
      callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
    });
    modal.querySelector('[data-link-act="edit-modal"]')?.addEventListener('click', () => {
      closeModal();
      callbacks.onEditInModal?.(parsed.targetPath, parsed.headingSlug);
    });

    const bodyEl = modal.querySelector('.sb-link-modal-body') as HTMLElement;
    bodyEl.addEventListener('click', (e) => {
      const targetAnchor = (e.target as HTMLElement | null)?.closest('a') as HTMLAnchorElement | null;
      if (!targetAnchor) return;
      const nestedHref = targetAnchor.getAttribute('href') ?? '';
      const nestedParsed = parseLocalMarkdownLink(nestedHref, parsed.targetPath);
      if (nestedParsed.isExternal || !nestedParsed.isMarkdown) return;
      e.preventDefault();
      void openModal(nestedParsed);
    });

    try {
      const html = await loadRenderedPreviewHtml(parsed, callbacks);
      if (reqId !== modalReqId) return;
      bodyEl.innerHTML = html;
    } catch (err) {
      if (reqId !== modalReqId) return;
      const msg = err instanceof Error ? err.message : String(err);
      bodyEl.innerHTML = `<div class="sb-link-error" style="color:#dc2626;font-size:13px;">Failed to load preview: ${escapeHtml(msg)}</div>`;
    }
  }

  async function toggleAccordion(anchor: HTMLAnchorElement, parsed: ParsedLocalLink): Promise<void> {
    if (anchor.closest('.sb-link-accordion')) return;

    const hostBlock = (anchor.closest('.sb-block') ?? anchor.parentElement ?? docEl) as HTMLElement;
    const linkKey = formatLinkTargetLabel(parsed);
    const nextEl = hostBlock.nextElementSibling as HTMLElement | null;

    if (nextEl?.classList.contains('sb-link-accordion')) {
      const existingKey = nextEl.getAttribute('data-link-key');
      nextEl.remove();
      if (existingKey === linkKey) {
        return;
      }
    }

    const accordion = doc.createElement('div');
    accordion.className = 'sb-link-accordion';
    accordion.setAttribute('data-link-key', linkKey);
    accordion.setAttribute('data-read-only', 'true');
    accordion.style.cssText =
      'margin:4px 0 10px 16px;border:1px solid var(--sb-border,#e5e7eb);border-left:3px solid var(--sb-accent,#2563eb);border-radius:6px;background:var(--sb-surface,#f8fafc);overflow:hidden;';

    accordion.innerHTML = `
      <div class="sb-link-accordion-bar" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-bottom:1px solid var(--sb-border,#e5e7eb);font-size:12px;">
        <span class="sb-link-accordion-title" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(linkKey)}</span>
        <span style="display:flex;gap:6px;flex-shrink:0;">
          <button class="sb-btn" type="button" data-link-act="open-tab">Open in Tab</button>
          <button class="sb-btn" type="button" data-link-act="collapse">Collapse</button>
        </span>
      </div>
      <div class="sb-link-accordion-body" style="padding:10px 14px;background:var(--sb-bg,#fff);">
        <div style="color:var(--sb-muted,#6b7280);font-size:12px;">Loading preview...</div>
      </div>
    `;

    hostBlock.insertAdjacentElement('afterend', accordion);

    accordion.querySelector('[data-link-act="open-tab"]')?.addEventListener('click', () => {
      callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
    });
    accordion.querySelector('[data-link-act="collapse"]')?.addEventListener('click', () => {
      accordion.remove();
    });

    const bodyEl = accordion.querySelector('.sb-link-accordion-body') as HTMLElement;
    try {
      const html = await loadRenderedPreviewHtml(parsed, callbacks);
      if (!accordion.isConnected) return;
      bodyEl.innerHTML = html;
    } catch (err) {
      if (!accordion.isConnected) return;
      const msg = err instanceof Error ? err.message : String(err);
      bodyEl.innerHTML = `<div class="sb-link-error" style="color:#dc2626;font-size:13px;">Failed to load preview: ${escapeHtml(msg)}</div>`;
    }
  }

  function showActionPopover(
    anchor: HTMLAnchorElement,
    parsed: ParsedLocalLink,
    insideAccordion: boolean
  ): void {
    closePopover();

    const popover = doc.createElement('div');
    popover.className = 'sb-link-action-popover';
    popover.setAttribute('role', 'menu');
    popover.style.cssText =
      'position:fixed;z-index:950;display:flex;align-items:center;gap:6px;padding:6px 8px;background:var(--sb-surface,#f8fafc);border:1px solid var(--sb-border,#e5e7eb);border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,0.24);';

    const openBtn = doc.createElement('button');
    openBtn.className = 'sb-btn primary';
    openBtn.type = 'button';
    openBtn.setAttribute('data-link-act', 'open-tab');
    openBtn.textContent = 'Open in Tab';

    const popupBtn = doc.createElement('button');
    popupBtn.className = 'sb-btn';
    popupBtn.type = 'button';
    popupBtn.setAttribute('data-link-act', 'quick-popup');
    popupBtn.textContent = 'Quick Popup';

    const expandBtn = doc.createElement('button');
    expandBtn.className = 'sb-btn';
    expandBtn.type = 'button';
    expandBtn.setAttribute('data-link-act', 'expand-below');
    expandBtn.textContent = 'Expand Below';
    if (insideAccordion) {
      expandBtn.disabled = true;
      expandBtn.hidden = true;
    }

    popover.append(openBtn, popupBtn, expandBtn);
    doc.body.appendChild(popover);
    activePopover = popover;

    const rect = anchor.getBoundingClientRect();
    const viewW = doc.defaultView?.innerWidth ?? 1024;
    const viewH = doc.defaultView?.innerHeight ?? 768;
    const popRect = popover.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, viewW - (popRect.width || 260) - 8));
    const top = Math.max(8, Math.min(rect.bottom + 4, viewH - (popRect.height || 40) - 8));
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;

    openBtn.addEventListener('click', () => {
      closePopover();
      callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
    });
    popupBtn.addEventListener('click', () => {
      closePopover();
      void openModal(parsed);
    });
    expandBtn.addEventListener('click', () => {
      if (insideAccordion) return;
      closePopover();
      void toggleAccordion(anchor, parsed);
    });

    const onDocPointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (target && (popover.contains(target) || anchor.contains(target))) return;
      closePopover();
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePopover();
    };

    doc.addEventListener('pointerdown', onDocPointerDown);
    doc.addEventListener('keydown', onDocKeyDown);
    popoverCleanup = () => {
      doc.removeEventListener('pointerdown', onDocPointerDown);
      doc.removeEventListener('keydown', onDocKeyDown);
    };
  }

  async function handleLinkClick(anchor: HTMLAnchorElement, event: MouseEvent): Promise<boolean> {
    const rawHref = anchor.getAttribute('href') ?? '';
    const parsed = parseLocalMarkdownLink(rawHref, getCurrentPath());
    if (parsed.isExternal || !parsed.isMarkdown) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();

    const insideAccordion = Boolean(anchor.closest('.sb-link-accordion'));
    showActionPopover(anchor, parsed, insideAccordion);
    return true;
  }

  return {
    handleLinkClick,
    closeAll,
  };
}
