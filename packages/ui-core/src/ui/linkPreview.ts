import {
  parseLocalMarkdownLink,
  sliceMarkdownByHeading,
  type ParsedLocalLink,
} from '../markdown/linkSlicer.ts';
import { wantsNewTab } from './contextMenu.ts';
import { iconSvg } from './icons.ts';
import { isMotionEnabled } from './motion.ts';
import { createSheetTools, type SheetTools } from './sheetTools.ts';
import { escapeHtml, isSafeLocalFileUrl, renderCodeBlockHtml, sanitizeLinkHref } from '../markdown/renderer.ts';
import { getFileExtension, isBinaryOrReferencePreview, isPlainTextFile, isSpecBrowserFile } from '../previews/previewTypes.ts';
import { classifyDiagramEmbed } from '../diagrams/diagramRouter.ts';

export interface LinkPreviewCallbacks {
  readFile: (relPath: string) => Promise<string>;
  renderMarkdown: (md: string) => string;
  onOpenInTab: (relPath: string, headingSlug: string | null) => void;
  /** Opens external http(s)/mailto/local file links via the host's native handler when available. */
  onOpenExternalUrl?: (url: string) => Promise<void> | void;
  /** Surfaces an error when opening an external or file:// link fails. */
  onExternalLinkError?: (message: string) => void;
  /** Opens unsupported local file types in a new tab using the host's default IDE viewer. */
  onOpenUnsupported?: (relPath: string) => Promise<void> | void;
  /** Optional hook to resolve workspace-root links pasted into nested files. */
  resolveLocalLink?: (rawHref: string, parsed: ParsedLocalLink) => ParsedLocalLink;
  onPreviewBinaryInModal?: (bodyEl: HTMLElement, relPath: string) => Promise<(() => void) | void>;
  onPreviewDiagramInModal?: (bodyEl: HTMLElement, relPath: string) => Promise<(() => void) | void>;
  mountDiagrams?: (containerEl: HTMLElement, markdown: string, basePath: string) => (() => void) | void;
  /** Runs after rendered Markdown lands in a preview body (e.g. to size tables and enhance images). */
  afterRender?: (containerEl: HTMLElement, markdown: string, targetPath?: string) => void;
  /** Lets the toolbar's Edit Link button open the host's link editor for this anchor. */
  onEditLink?: (anchor: HTMLAnchorElement) => void;
  /** Copies text (e.g. bottom-sheet file path) to the clipboard. */
  copyToClipboard?: (text: string) => Promise<void> | void;
}

type OpenTarget = (path: string, headingSlug: string | null) => void;

export interface LinkActionController {
  handleLinkClick: (anchor: HTMLAnchorElement, event: MouseEvent) => Promise<boolean>;
  /** Middle click on a local link opens its file in a new tab. Returns true when handled. */
  handleLinkAuxClick: (anchor: HTMLAnchorElement, event: MouseEvent) => boolean;
  /** Hover / right-click toolbar. Local links get all actions; web links only Edit Link. */
  showLinkToolbar: (anchor: HTMLAnchorElement, opts?: { hover?: boolean }) => void;
  /**
   * Opens the sheet for a file, or for some Markdown of it. `findOpener` finds what gets the focus after
   * the sheet closes, if the page was drawn again in the meantime.
   */
  preview: (path: string, excerpt?: string, findOpener?: () => HTMLElement | null) => void;
  /**
   * Opens the sheet for a Markdown file, or for the section of one heading. With `openHere`, the button in the
   * header says "Open" and opens the file in the same tab. Ctrl+click and a middle-click still open a new tab.
   */
  previewSection: (path: string, headingSlug: string | null, findOpener?: () => HTMLElement | null, openHere?: OpenTarget) => void;
  /**
   * Opens the sheet with the visuals of a spec. Each one says where it is from, and has a button that opens its
   * file, or its section in the spec. The buttons open in the same tab, and Ctrl+click opens a new tab.
   */
  previewVisuals: (path: string, excerpt: string, visuals: NonNullable<ParsedLocalLink['visuals']>, findOpener: () => HTMLElement | null, openHere: OpenTarget) => void;
  /** Ctrl+F or replace keys while the sheet is open: find works in the sheet. False when no sheet is open. */
  handleFindKey: (replace: boolean) => boolean;
  /** `restoreFocus`: the user closed it and stays on the page. */
  closeAll: (restoreFocus?: boolean) => void;
}

function formatLinkTargetLabel(parsed: ParsedLocalLink): string {
  return parsed.headingSlug ? `${parsed.targetPath}#${parsed.headingSlug}` : parsed.targetPath;
}

/** A link that only moves within the open file: `#heading` or the file's own path plus `#heading`. */
export function isHeadingJumpLink(parsed: ParsedLocalLink): boolean {
  return parsed.isSameFile && !parsed.isExternal && Boolean(parsed.headingSlug);
}

function isDiagramPreviewPath(relPath: string): boolean {
  return classifyDiagramEmbed(`![diagram](${relPath})`) !== null;
}

async function loadRenderedPreview(
  parsed: ParsedLocalLink,
  callbacks: LinkPreviewCallbacks
): Promise<{ html: string; sourceMarkdown: string }> {
  const rawMd = parsed.excerpt ?? (await callbacks.readFile(parsed.targetPath));
  if (!parsed.headingSlug) {
    return { html: callbacks.renderMarkdown(rawMd), sourceMarkdown: rawMd };
  }

  const sliced = sliceMarkdownByHeading(rawMd, parsed.headingSlug);
  if (sliced.found) {
    return { html: callbacks.renderMarkdown(sliced.slicedMarkdown), sourceMarkdown: sliced.slicedMarkdown };
  }

  const notice = `<div class="sb-link-missing" style="padding:6px 10px;margin-bottom:8px;border:1px solid var(--sb-border);border-radius:4px;font-size:12px;color:var(--sb-muted);background:var(--sb-surface);">Section <code>#${escapeHtml(parsed.headingSlug)}</code> not found. Showing full file.</div>`;
  return { html: `${notice}${callbacks.renderMarkdown(rawMd)}`, sourceMarkdown: rawMd };
}

async function mountLinkPreviewBody(
  bodyEl: HTMLElement,
  parsed: ParsedLocalLink,
  callbacks: LinkPreviewCallbacks,
  isCancelled: () => boolean,
  onSearch?: (open: () => void) => void
): Promise<(() => void) | void> {
  if (parsed.isMarkdown) {
    const { html, sourceMarkdown } = await loadRenderedPreview(parsed, callbacks);
    if (isCancelled()) return;
    bodyEl.innerHTML = html;
    // Previews are read-only: task boxes show state but cannot be toggled.
    bodyEl.querySelectorAll<HTMLInputElement>('input.spec-task-check').forEach((box) => {
      box.disabled = true;
    });
    callbacks.afterRender?.(bodyEl, sourceMarkdown, parsed.targetPath);
    return callbacks.mountDiagrams?.(bodyEl, sourceMarkdown, parsed.targetPath);
  }

  if (isBinaryOrReferencePreview(parsed.targetPath) && callbacks.onPreviewBinaryInModal) {
    return await callbacks.onPreviewBinaryInModal(bodyEl, parsed.targetPath);
  }

  if (isDiagramPreviewPath(parsed.targetPath) && callbacks.onPreviewDiagramInModal) {
    return await callbacks.onPreviewDiagramInModal(bodyEl, parsed.targetPath);
  }

  const rawText = await callbacks.readFile(parsed.targetPath);
  if (isCancelled()) return;
  if (isPlainTextFile(parsed.targetPath)) {
    // Same editor view as the main page (line numbers, fold, colours), read-only here.
    const { mountCodeFileView } = await import('./codeFileView.ts');
    if (isCancelled()) return;
    bodyEl.innerHTML = '';
    const host = bodyEl.ownerDocument.createElement('div');
    host.className = 'sb-code-file';
    bodyEl.appendChild(host);
    const view = mountCodeFileView(host, { text: rawText, ext: getFileExtension(parsed.targetPath), readOnly: true, onChange: () => {} });
    onSearch?.(() => view.openSearch());
    return () => view.destroy();
  }
  const ext = getFileExtension(parsed.targetPath).replace(/^\./, '');
  bodyEl.innerHTML = renderCodeBlockHtml(rawText, ext);
}

/** Title of the sheet: the folder is quiet and gets shorter first, so the file name stays readable. */
function sheetTitleHtml(parsed: ParsedLocalLink): string {
  const copy = `${iconSvg('copy', 14)}<span class="sb-link-modal-copied" role="status"></span>`;
  if (parsed.visuals) return `<span class="sb-link-modal-file sb-truncate">${escapeHtml(parsed.visuals.title)}</span>${copy}`;
  const cut = parsed.targetPath.lastIndexOf('/') + 1;
  const folder = parsed.targetPath.slice(0, cut);
  const file = formatLinkTargetLabel(parsed).slice(cut);
  return `${folder ? `<span class="sb-link-modal-folder sb-truncate">${escapeHtml(folder)}</span>` : ''}<span class="sb-link-modal-file sb-truncate">${escapeHtml(file)}</span>${copy}`;
}

/** Says for each visual whether it is a linked file or a drawing in the spec, next to a button that opens exactly that. */
function addVisualHeads(bodyEl: HTMLElement, parsed: ParsedLocalLink, open: (event: MouseEvent, path: string, heading: string | null) => void): void {
  const { parts, level } = parsed.visuals!;
  const heads = bodyEl.querySelectorAll<HTMLElement>('h3');
  if (heads.length !== parts.length) return;
  heads.forEach((title, i) => {
    const { path, heading } = parts[i];
    const head = bodyEl.ownerDocument.createElement('div');
    head.className = 'sb-visual-head';
    title.replaceWith(head);
    const from = bodyEl.ownerDocument.createElement('span');
    from.className = 'sb-visual-from';
    from.textContent = path ? 'Linked file' : `In this ${level}`;
    head.append(title, from);
    if (!path && !heading) return;
    const button = bodyEl.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'sb-btn';
    button.textContent = path ? 'Open file' : 'Go to section';
    button.title = path ?? `Open the ${level} at this drawing`;
    button.setAttribute('aria-label', `${button.textContent}: ${title.textContent?.trim() ?? ''}`);
    const press = (event: MouseEvent) => open(event, path ?? parsed.targetPath, path ? null : heading!);
    button.addEventListener('click', press);
    button.addEventListener('auxclick', (event) => {
      if (event.button === 1) press(event);
    });
    head.append(button);
  });
}

/** Bottom-sheet markup: title and the open button share the header; the body scrolls. */
function sheetMarkup(parsed: ParsedLocalLink, bodyClass: string, bodyHtml: string, openLabel: string, withNav = false): string {
  const title = formatLinkTargetLabel(parsed);
  const nav = withNav
    ? `<span class="sb-link-modal-nav" role="group" aria-label="Preview history"><button class="sb-btn sb-btn-icon" type="button" data-link-act="back" aria-label="Back" title="Back" disabled>${iconSvg('arrow-left', 16)}</button><button class="sb-btn sb-btn-icon" type="button" data-link-act="forward" aria-label="Forward" title="Forward" disabled>${iconSvg('arrow-right', 16)}</button></span>`
    : '';
  return `
      <div class="sb-link-modal-header">
        ${nav}
        <button class="sb-link-modal-title" type="button" data-link-act="copy-path" title="Copy path: ${escapeHtml(title)}" aria-label="Copy path: ${escapeHtml(title)}">${sheetTitleHtml(parsed)}</button>
        <button class="sb-btn" type="button" data-link-act="open-tab">${openLabel}</button>
        <button class="sb-btn sb-btn-icon sb-link-modal-close" type="button" data-link-act="close" aria-label="Close preview" title="Close">${iconSvg('close', 16)}</button>
      </div>
      <div class="${bodyClass}">${bodyHtml}</div>
    `;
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
  const getOverlayHost = (): HTMLElement =>
    (typeof docEl.closest === 'function' ? (docEl.closest('.sb-root') as HTMLElement | null) : null) ??
    doc.body;

  let activePopover: HTMLElement | null = null;
  let activeModalBackdrop: HTMLElement | null = null;
  let popoverCleanup: (() => void) | null = null;
  let modalCleanup: (() => void) | null = null;
  let popoverPrevFocus: HTMLElement | null = null;
  let modalPrevFocus: HTMLElement | null = null;
  let findModalOpener: (() => HTMLElement | null) | undefined;
  let modalOpenHere: OpenTarget | undefined;
  let modalReqId = 0;
  let currentModalParsed: ParsedLocalLink | null = null;
  let modalBodyCleanup: (() => void) | void;
  let sheetTools: SheetTools | null = null;
  // Links followed inside the sheet, so Back / Forward can retrace them.
  let modalTrail: ParsedLocalLink[] = [];
  let modalPos = -1;
  let modalScrollLocked = false;
  let savedModalScroll: {
    winX: number;
    winY: number;
    elements: Array<{ el: Element; top: number; left: number }>;
  } | null = null;
  const accordionCleanups = new Map<HTMLElement, () => void>();

  function captureModalScroll(): void {
    const win = doc.defaultView;
    const elements: Array<{ el: Element; top: number; left: number }> = [];
    const seen = new Set<Element>();
    const record = (el: Element | null | undefined) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      elements.push({ el, top: el.scrollTop ?? 0, left: el.scrollLeft ?? 0 });
    };
    record(doc.scrollingElement);
    record(doc.documentElement);
    record(doc.body);
    for (let el: Element | null = docEl; el; el = el.parentElement) {
      record(el);
    }
    savedModalScroll = {
      winX: win?.scrollX ?? 0,
      winY: win?.scrollY ?? 0,
      elements,
    };
  }

  function restoreModalScroll(): void {
    const saved = savedModalScroll;
    if (!saved) return;
    savedModalScroll = null;
    for (const { el, top, left } of saved.elements) {
      if (el.scrollTop !== top) el.scrollTop = top;
      if (el.scrollLeft !== left) el.scrollLeft = left;
    }
    const win = doc.defaultView;
    if (win && (win.scrollY !== saved.winY || win.scrollX !== saved.winX)) {
      win.scrollTo?.(saved.winX, saved.winY);
    }
  }

  function setModalScrollLock(locked: boolean): void {
    if (modalScrollLocked === locked) return;
    modalScrollLocked = locked;
    const root = doc.documentElement;
    const body = doc.body;
    if (root?.classList?.toggle) root.classList.toggle('sb-link-modal-open', locked);
    if (body?.classList?.toggle) body.classList.toggle('sb-link-modal-open', locked);
  }

  function removeAccordion(el: HTMLElement): void {
    accordionCleanups.get(el)?.();
    accordionCleanups.delete(el);
    el.remove();
  }

  function restoreFocusTarget(target: HTMLElement | null): void {
    if (!target || target.isConnected === false) return;
    target.focus?.({ preventScroll: true });
  }

  function closePopover(restoreFocus = false): void {
    const prevFocus = popoverPrevFocus;
    popoverPrevFocus = null;
    popoverCleanup?.();
    popoverCleanup = null;
    activePopover?.remove();
    activePopover = null;
    if (restoreFocus) {
      restoreFocusTarget(prevFocus);
    }
  }

  function closeModal(restoreFocus = true, immediate = false): void {
    modalReqId++;
    modalTrail = [];
    modalPos = -1;
    currentModalParsed = null;
    const prevFocus = modalPrevFocus?.isConnected === false ? findModalOpener?.() ?? null : modalPrevFocus;
    findModalOpener = undefined;
    modalOpenHere = undefined;
    if (restoreFocus) {
      modalPrevFocus = null;
    }
    sheetTools?.destroy();
    sheetTools = null;
    modalBodyCleanup?.();
    modalBodyCleanup = undefined;
    modalCleanup?.();
    modalCleanup = null;
    const closing = activeModalBackdrop;
    activeModalBackdrop = null;
    setModalScrollLock(false);
    if (closing) {
      closing.classList?.remove?.('is-open');
      // Until it is removed, only the eye may find it: a new sheet can open during the motion.
      closing.inert = true;
      closing.setAttribute('aria-hidden', 'true'); // Playwright does not read `inert`.
      const win = doc.defaultView;
      const canAnimate = !immediate && isMotionEnabled() && typeof win?.getComputedStyle === 'function';
      if (!canAnimate) {
        closing.remove();
      } else {
        let removed = false;
        const finishRemove = () => {
          if (removed) return;
          removed = true;
          clearTimeout(fallbackTimer);
          closing.removeEventListener('transitionend', onTransitionEnd);
          closing.remove();
        };
        const onTransitionEnd = (e: Event) => {
          if (e.target === closing) finishRemove();
        };
        const fallbackTimer = setTimeout(finishRemove, 400);
        closing.addEventListener('transitionend', onTransitionEnd);
      }
    }
    if (restoreFocus) {
      restoreFocusTarget(prevFocus);
      restoreModalScroll();
    } else {
      savedModalScroll = null;
    }
  }

  function closeAll(restoreFocus = false): void {
    closePopover(restoreFocus);
    if (!restoreFocus) modalPrevFocus = null;
    if (!restoreFocus || activeModalBackdrop) closeModal(restoreFocus, !restoreFocus);
    docEl.querySelectorAll('.sb-link-accordion').forEach((el) => removeAccordion(el as HTMLElement));
  }

  const openLabelHtml = (parsed: ParsedLocalLink): string =>
    parsed.visuals ? `Open ${escapeHtml(parsed.visuals.level)}` : modalOpenHere ? 'Open' : `${iconSvg('external', 14)}Open in Tab`;

  /** Closes the sheet and opens a file: in the same tab if the sheet says so, else in a new tab. */
  function openFromSheet(event: MouseEvent, path: string, heading: string | null): void {
    const open = (!wantsNewTab(event) && modalOpenHere) || callbacks.onOpenInTab;
    modalPrevFocus = null;
    const scroll = savedModalScroll;
    closeModal(false, true);
    // The page saves its scroll position as it closes, for Back. So it must have the one from before the sheet.
    savedModalScroll = scroll;
    restoreModalScroll();
    open(path, heading);
  }

  async function openModal(
    parsed: ParsedLocalLink,
    explicitPrevFocus?: HTMLElement | null,
    fromTrail = false
  ): Promise<void> {
    const isReusingSheet = Boolean(activeModalBackdrop);
    if (!isReusingSheet) {
      modalPrevFocus = explicitPrevFocus ?? (doc.activeElement as HTMLElement | null);
      captureModalScroll();
      modalTrail = [];
      modalPos = -1;
    }
    if (!fromTrail) {
      modalTrail = modalTrail.slice(0, modalPos + 1);
      modalTrail.push(parsed);
      modalPos = modalTrail.length - 1;
    }
    const reqId = ++modalReqId;
    currentModalParsed = parsed;
    const targetLabel = formatLinkTargetLabel(parsed);
    const dialogLabel = parsed.visuals?.title ?? targetLabel;

    let modal: HTMLElement;
    if (!isReusingSheet) {
      const backdrop = doc.createElement('div');
      backdrop.className = 'sb-link-modal-backdrop';

      modal = doc.createElement('div');
      modal.className = 'sb-link-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', dialogLabel);
      modal.setAttribute('data-read-only', 'true');

      modal.innerHTML = sheetMarkup(
        parsed,
        'sb-link-modal-body sb-doc',
        '<div class="sb-link-loading">Loading preview...</div>',
        openLabelHtml(parsed),
        true
      );

      backdrop.appendChild(modal);
      // Scroll events do not bubble, so capture them. The sheet stays tall until it closes, so it cannot jump back and forth.
      modal.addEventListener('scroll', (e) => {
        if ((e.target as HTMLElement).scrollTop > 0) modal.classList.add('is-tall');
      }, true);
      const modalHost =
        (explicitPrevFocus?.closest?.('dialog[open]') as HTMLElement | null) ?? getOverlayHost();
      modalHost.appendChild(backdrop);
      activeModalBackdrop = backdrop;
      sheetTools = createSheetTools(modal);
      setModalScrollLock(true);
      // Force layout before adding .is-open so backdrop opacity and sheet transform transition in.
      void (backdrop as unknown as { offsetHeight?: number }).offsetHeight;
      backdrop.classList?.add?.('is-open');

      const closeBtn = modal.querySelector('[data-link-act="close"]') as HTMLElement | null;
      closeBtn?.focus?.({ preventScroll: true });

      const step = (delta: number) => {
        const next = modalTrail[modalPos + delta];
        if (!next) return;
        modalPos += delta;
        void openModal(next, null, true);
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          if (e.defaultPrevented) return;
          if (doc.querySelector?.('.sb-lightbox-backdrop')) return;
          closeModal(true);
          return;
        }
        if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const target = e.target as HTMLElement | null;
          if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
          if (modalPos > 0) {
            e.preventDefault();
            step(-1);
          }
        }
      };
      const onMouseUp = (e: MouseEvent) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault();
        step(e.button === 3 ? -1 : 1);
      };
      doc.addEventListener('keydown', onKeyDown);
      doc.addEventListener('mouseup', onMouseUp);
      modalCleanup = () => {
        doc.removeEventListener('keydown', onKeyDown);
        doc.removeEventListener('mouseup', onMouseUp);
      };

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(true);
      });

      closeBtn?.addEventListener('click', () => closeModal(true));
      modal.querySelector('[data-link-act="back"]')?.addEventListener('click', () => step(-1));
      modal.querySelector('[data-link-act="forward"]')?.addEventListener('click', () => step(1));
      const openFull = (e: Event) => {
        const active = currentModalParsed;
        if (active) openFromSheet(e as MouseEvent, active.targetPath, active.headingSlug);
      };
      const openFullBtn = modal.querySelector('[data-link-act="open-tab"]');
      openFullBtn?.addEventListener('click', openFull);
      openFullBtn?.addEventListener('auxclick', (e) => {
        if ((e as MouseEvent).button === 1) openFull(e);
      });
      let copyResetTimer: ReturnType<typeof setTimeout> | undefined;
      modal.querySelector('[data-link-act="copy-path"]')?.addEventListener('click', () => {
        const active = currentModalParsed;
        if (!active) return;
        const text = formatLinkTargetLabel(active);
        if (callbacks.copyToClipboard) {
          void callbacks.copyToClipboard(text);
        } else {
          void doc.defaultView?.navigator?.clipboard?.writeText?.(text).catch(() => {});
        }
        const titleBtn = modal.querySelector('[data-link-act="copy-path"]') as HTMLElement | null;
        if (titleBtn) {
          const note = titleBtn.querySelector?.('.sb-link-modal-copied');
          titleBtn.setAttribute('data-copied', 'true');
          titleBtn.title = `Copied: ${text}`;
          if (note) note.textContent = 'Copied';
          clearTimeout(copyResetTimer);
          copyResetTimer = setTimeout(() => {
            if (!titleBtn.isConnected) return;
            titleBtn.removeAttribute('data-copied');
            const latest = currentModalParsed ? formatLinkTargetLabel(currentModalParsed) : text;
            titleBtn.title = `Copy path: ${latest}`;
            const shown = titleBtn.querySelector?.('.sb-link-modal-copied');
            if (shown) shown.textContent = '';
          }, 1500);
        }
      });

      const bodyEl = modal.querySelector('.sb-link-modal-body') as HTMLElement;
      bodyEl.addEventListener('click', (e) => {
        const active = currentModalParsed;
        if (!active) return;
        const targetAnchor = (e.target as HTMLElement | null)?.closest('a') as HTMLAnchorElement | null;
        if (!targetAnchor) return;
        const nestedHref = targetAnchor.getAttribute('href') ?? '';
        const nestedParsed = parseLocalMarkdownLink(nestedHref, active.targetPath);
        if (nestedParsed.isExternal) {
          e.preventDefault();
          openExternalLink(nestedHref);
          return;
        }
        if (!nestedParsed.targetPath) return;
        e.preventDefault();
        if (nestedParsed.isSameFile && !nestedParsed.headingSlug) return;
        void openModal(nestedParsed);
      });
    } else {
      modal = activeModalBackdrop!.querySelector('.sb-link-modal') as HTMLElement;
      modal.setAttribute('aria-label', dialogLabel);
      const titleEl = modal.querySelector('.sb-link-modal-title') as HTMLElement | null;
      if (titleEl) {
        titleEl.innerHTML = sheetTitleHtml(parsed);
        titleEl.title = `Copy path: ${targetLabel}`;
        titleEl.setAttribute('aria-label', `Copy path: ${targetLabel}`);
        titleEl.removeAttribute?.('data-copied');
      }
      const openBtn = modal.querySelector('[data-link-act="open-tab"]');
      if (openBtn) openBtn.innerHTML = openLabelHtml(parsed);
      sheetTools?.reset();
      modalBodyCleanup?.();
      modalBodyCleanup = undefined;
      const bodyEl = modal.querySelector('.sb-link-modal-body') as HTMLElement;
      bodyEl.scrollTop = 0;
      bodyEl.innerHTML = '<div class="sb-link-loading">Loading preview...</div>';
    }

    const backBtn = modal.querySelector('[data-link-act="back"]') as HTMLButtonElement | null;
    const forwardBtn = modal.querySelector('[data-link-act="forward"]') as HTMLButtonElement | null;
    if (backBtn) backBtn.disabled = modalPos <= 0;
    if (forwardBtn) forwardBtn.disabled = modalPos >= modalTrail.length - 1;

    const bodyEl = modal.querySelector('.sb-link-modal-body') as HTMLElement;
    try {
      const cleanup = await mountLinkPreviewBody(bodyEl, parsed, callbacks, () => reqId !== modalReqId, (open) => sheetTools?.setSearch(open));
      if (reqId !== modalReqId) {
        cleanup?.();
        return;
      }
      modalBodyCleanup = cleanup;
      if (parsed.visuals) addVisualHeads(bodyEl, parsed, openFromSheet);
      if (parsed.isMarkdown) sheetTools?.showOutline();
    } catch (err) {
      if (reqId !== modalReqId) return;
      const msg = err instanceof Error ? err.message : String(err);
      bodyEl.innerHTML = `<div class="sb-link-error">Failed to load preview: ${escapeHtml(msg)}</div>`;
    }
  }

  async function toggleAccordion(anchor: HTMLAnchorElement, parsed: ParsedLocalLink): Promise<void> {
    if (anchor.closest('.sb-link-accordion')) return;

    const hostBlock = (anchor.closest('.sb-block') ?? anchor.parentElement ?? docEl) as HTMLElement;
    const linkKey = formatLinkTargetLabel(parsed);
    const nextEl = hostBlock.nextElementSibling as HTMLElement | null;

    if (nextEl?.classList.contains('sb-link-accordion')) {
      const existingKey = nextEl.getAttribute('data-link-key');
      removeAccordion(nextEl);
      if (existingKey === linkKey) {
        return;
      }
    }

    const accordion = doc.createElement('div');
    accordion.className = 'sb-link-accordion';
    accordion.setAttribute('data-link-key', linkKey);
    accordion.setAttribute('data-read-only', 'true');
    accordion.style.cssText = 'border-left:3px solid var(--sb-accent);';

    accordion.innerHTML = `
      <div class="sb-link-accordion-bar" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-bottom:1px solid var(--sb-border);font-size:12px;">
        <span class="sb-link-accordion-title" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(linkKey)}</span>
        <span style="display:flex;gap:6px;flex-shrink:0;">
          <button class="sb-btn" type="button" data-link-act="open-tab">Open in Tab</button>
          <button class="sb-btn" type="button" data-link-act="collapse">Collapse</button>
        </span>
      </div>
      <div class="sb-link-accordion-body" style="padding:10px 14px;background:var(--sb-bg);color:var(--sb-fg);">
        <div class="sb-link-loading" style="color:var(--sb-muted);font-size:12px;">Loading preview...</div>
      </div>
    `;

    hostBlock.insertAdjacentElement('afterend', accordion);

    accordion.querySelector('[data-link-act="open-tab"]')?.addEventListener('click', () => {
      callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
    });
    accordion.querySelector('[data-link-act="collapse"]')?.addEventListener('click', () => {
      removeAccordion(accordion);
    });

    const bodyEl = accordion.querySelector('.sb-link-accordion-body') as HTMLElement;
    try {
      const cleanup = await mountLinkPreviewBody(bodyEl, parsed, callbacks, () => !accordion.isConnected);
      if (!accordion.isConnected) {
        cleanup?.();
        return;
      }
      if (cleanup) {
        accordionCleanups.set(accordion, cleanup);
      }
    } catch (err) {
      if (!accordion.isConnected) return;
      const msg = err instanceof Error ? err.message : String(err);
      bodyEl.innerHTML = `<div class="sb-link-error">Failed to load preview: ${escapeHtml(msg)}</div>`;
    }
  }

  function showActionPopover(
    anchor: HTMLAnchorElement,
    parsed: ParsedLocalLink | null,
    insideAccordion: boolean,
    opts: { hover?: boolean; edit?: boolean } = {}
  ): void {
    const prevFocus = doc.activeElement as HTMLElement | null;
    closePopover(false);
    popoverPrevFocus = prevFocus ?? anchor;

    const popover = doc.createElement('div');
    popover.className = 'sb-actionbar open sb-link-action-popover';
    popover.setAttribute('role', 'menu');

    const openBtn = doc.createElement('button');
    openBtn.className = 'sb-actionbar-btn sb-actionbar-icon-btn';
    openBtn.type = 'button';
    openBtn.setAttribute('data-link-act', 'open-tab');
    openBtn.innerHTML = iconSvg('external', 16);
    openBtn.setAttribute('aria-label', 'Open in Tab');
    openBtn.title = 'Open in Tab';

    const popupBtn = doc.createElement('button');
    popupBtn.className = 'sb-actionbar-btn sb-actionbar-icon-btn';
    popupBtn.type = 'button';
    popupBtn.setAttribute('data-link-act', 'quick-popup');
    popupBtn.innerHTML = iconSvg('maximize', 16);
    popupBtn.setAttribute('aria-label', 'Quick Popup');
    popupBtn.title = 'Quick Popup';

    const expandBtn = doc.createElement('button');
    expandBtn.className = 'sb-actionbar-btn sb-actionbar-icon-btn';
    expandBtn.type = 'button';
    expandBtn.setAttribute('data-link-act', 'expand-below');
    expandBtn.innerHTML = iconSvg('chevron-down', 16);
    expandBtn.setAttribute('aria-label', 'Expand Below');
    expandBtn.title = 'Expand Below';
    if (insideAccordion) {
      expandBtn.disabled = true;
      expandBtn.hidden = true;
    }

    const editBtn = doc.createElement('button');
    editBtn.className = 'sb-actionbar-btn sb-actionbar-icon-btn';
    editBtn.type = 'button';
    editBtn.setAttribute('data-link-act', 'edit-link');
    editBtn.innerHTML = iconSvg('edit', 16);
    editBtn.setAttribute('aria-label', 'Edit Link');
    editBtn.title = 'Edit Link';

    // Web links (parsed === null) only offer Edit Link.
    if (parsed) popover.append(popupBtn, openBtn, expandBtn);
    if (opts.edit && callbacks.onEditLink) popover.append(editBtn);
    getOverlayHost().appendChild(popover);
    activePopover = popover;

    const rect = anchor.getBoundingClientRect();
    const viewW = doc.defaultView?.innerWidth ?? 1024;
    const viewH = doc.defaultView?.innerHeight ?? 768;
    const popRect = popover.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, viewW - (popRect.width || 260) - 8));
    // Sits on top of the link; drops below it only when there is no room above.
    const popH = popRect.height || 40;
    const top =
      rect.top - popH - 4 >= 8 ? rect.top - popH - 4 : Math.min(rect.bottom + 4, viewH - popH - 8);
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;

    // Hover must not steal focus from the document.
    if (!opts.hover) (parsed ? popupBtn : editBtn).focus?.();

    editBtn.addEventListener('click', () => {
      closePopover(false);
      callbacks.onEditLink?.(anchor);
    });
    if (parsed) {
      openBtn.addEventListener('click', () => {
        closePopover(false);
        callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
      });
      popupBtn.addEventListener('click', () => {
        const returnFocusTarget = popoverPrevFocus ?? anchor;
        closePopover(false);
        void openModal(parsed, returnFocusTarget);
      });
      expandBtn.addEventListener('click', () => {
        if (insideAccordion) return;
        closePopover(false);
        void toggleAccordion(anchor, parsed);
      });
    }

    let leaveTimer: ReturnType<typeof setTimeout> | undefined;
    const cancelLeave = () => clearTimeout(leaveTimer);
    const scheduleLeave = () => {
      cancelLeave();
      leaveTimer = setTimeout(() => {
        if (activePopover === popover) closePopover(false);
      }, 250);
    };
    if (opts.hover) {
      anchor.addEventListener('mouseleave', scheduleLeave);
      popover.addEventListener('mouseleave', scheduleLeave);
      popover.addEventListener('mouseenter', cancelLeave);
      anchor.addEventListener('mouseenter', cancelLeave);
    }

    const onDocPointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (target && (popover.contains(target) || anchor.contains(target))) return;
      closePopover(false);
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePopover(true);
    };

    doc.addEventListener('pointerdown', onDocPointerDown);
    doc.addEventListener('keydown', onDocKeyDown);
    popoverCleanup = () => {
      cancelLeave();
      anchor.removeEventListener('mouseleave', scheduleLeave);
      anchor.removeEventListener('mouseenter', cancelLeave);
      doc.removeEventListener('pointerdown', onDocPointerDown);
      doc.removeEventListener('keydown', onDocKeyDown);
    };
  }

  function showLinkToolbar(anchor: HTMLAnchorElement, opts: { hover?: boolean } = {}): void {
    if (opts.hover && activeModalBackdrop) return;
    const parsed = parseLocalMarkdownLink(anchor.getAttribute('href') ?? '', getCurrentPath());
    const local = !parsed.isExternal && Boolean(parsed.targetPath);
    const inline = Boolean(anchor.closest('.sb-link-accordion, .spec-table-wrap, .sb-table-editor'));
    showActionPopover(anchor, local ? parsed : null, inline, { ...opts, edit: true });
  }

  function openExternalLink(rawHref: string): boolean {
    const safeUrl = rawHref.trim();
    const isHttpOrMailto = /^(?:https?:\/\/|mailto:)/i.test(safeUrl);
    const isLocalFile = isSafeLocalFileUrl(safeUrl);
    if (!isHttpOrMailto && !isLocalFile) {
      if (/^file:/i.test(safeUrl)) {
        callbacks.onExternalLinkError?.('Blocked remote or invalid file:// link.');
      }
      return false;
    }
    if (callbacks.onOpenExternalUrl) {
      void Promise.resolve(callbacks.onOpenExternalUrl(safeUrl)).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        callbacks.onExternalLinkError?.(msg || 'Could not open external link.');
      });
    } else if (isHttpOrMailto) {
      doc.defaultView?.open(safeUrl, '_blank', 'noopener,noreferrer');
    } else {
      callbacks.onExternalLinkError?.('Local file:// links can only be opened in the desktop IDE.');
    }
    return true;
  }

  async function handleLinkClick(anchor: HTMLAnchorElement, event: MouseEvent): Promise<boolean> {
    const rawHref = anchor.getAttribute('href') ?? '';
    const trimmedHref = rawHref.trim();
    if (trimmedHref && sanitizeLinkHref(trimmedHref) === '#' && trimmedHref !== '#') {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    const rawParsed = parseLocalMarkdownLink(rawHref, getCurrentPath());
    const parsed = callbacks.resolveLocalLink ? callbacks.resolveLocalLink(rawHref, rawParsed) : rawParsed;
    const insideTable = Boolean(anchor.closest('.spec-table-wrap, .sb-table-editor'));

    if (parsed.isExternal) {
      event.preventDefault();
      event.stopPropagation();
      openExternalLink(rawHref);
      return true;
    }

    if (!parsed.targetPath) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();

    if (parsed.isSameFile && !parsed.headingSlug) {
      return true;
    }

    const insideAccordion = Boolean(anchor.closest('.sb-link-accordion'));
    // `#heading` (or this file + `#heading`): jump straight to the section, no popup.
    if (isHeadingJumpLink(parsed) && !insideAccordion) {
      closePopover(false);
      callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
      return true;
    }
    if (insideAccordion) {
      showActionPopover(anchor, parsed, true);
    } else if (!isSpecBrowserFile(parsed.targetPath) && !isDiagramPreviewPath(parsed.targetPath) && callbacks.onOpenUnsupported) {
      closePopover(false);
      void callbacks.onOpenUnsupported(parsed.targetPath);
    } else {
      // A link in the section being edited: closing the sheet gives the typing back to that section.
      void openModal(parsed, anchor.closest<HTMLElement>('[contenteditable="true"]') ?? anchor);
    }
    return true;
  }

  function handleLinkAuxClick(anchor: HTMLAnchorElement, event: MouseEvent): boolean {
    if (event.button !== 1) return false;
    const parsed = parseLocalMarkdownLink(anchor.getAttribute('href') ?? '', getCurrentPath());
    if (parsed.isExternal || !parsed.targetPath || (parsed.isSameFile && !parsed.headingSlug)) return false;
    event.preventDefault();
    event.stopPropagation();
    closePopover(false);
    callbacks.onOpenInTab(parsed.targetPath, parsed.headingSlug);
    return true;
  }

  return {
    handleLinkClick,
    handleLinkAuxClick,
    showLinkToolbar,
    preview: (path, excerpt, findOpener) => {
      if (excerpt === undefined && !isSpecBrowserFile(path) && !isDiagramPreviewPath(path) && callbacks.onOpenUnsupported) {
        void callbacks.onOpenUnsupported(path);
        return;
      }
      findModalOpener = findOpener;
      void openModal({ rawHref: path, targetPath: path, headingSlug: null, isSameFile: false, isExternal: false, isMarkdown: excerpt !== undefined || /\.(md|markdown)$/i.test(path), excerpt });
    },
    previewSection: (path, headingSlug, findOpener, openHere) => {
      findModalOpener = findOpener;
      modalOpenHere = openHere;
      void openModal({ rawHref: path, targetPath: path, headingSlug, isSameFile: false, isExternal: false, isMarkdown: true });
    },
    previewVisuals: (path, excerpt, visuals, findOpener, openHere) => {
      findModalOpener = findOpener;
      modalOpenHere = openHere;
      void openModal({ rawHref: path, targetPath: path, headingSlug: null, isSameFile: false, isExternal: false, isMarkdown: true, excerpt, visuals });
    },
    closeAll,
    handleFindKey: (replace) => {
      if (!activeModalBackdrop) return false;
      if (!replace) sheetTools?.openFind();
      return true;
    },
  };
}
