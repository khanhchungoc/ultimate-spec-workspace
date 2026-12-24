import { escapeHtml } from '../markdown/renderer.ts';
import {
  MAX_BINARY_PREVIEW_BYTES,
  PreviewFileTooLargeError,
  classifyPreviewFile,
  createPreviewHeader,
  formatByteSize,
  getFileBasename,
  getFileExtension,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';

export type { LightboxOptions } from './imagePreview.ts';

function renderTooLargePanel(
  doc: Document,
  container: HTMLElement,
  ctx: PreviewContext,
  sizeBytes: number,
  maxBytes: number
): void {
  const ext = getFileExtension(ctx.relativePath).replace(/^\./, '').toUpperCase() || 'FILE';
  container.innerHTML = '';
  const wrap = doc.createElement('div');
  wrap.className = 'sb-preview-error-panel sb-preview-too-large';
  wrap.appendChild(
    createPreviewHeader(doc, {
      badge: ext,
      title: getFileBasename(ctx.relativePath),
      metaText: formatByteSize(sizeBytes),
      onOpenExternal: ctx.onOpenExternal,
      onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
    })
  );
  const errBox = doc.createElement('div');
  errBox.className = 'sb-preview-error';

  const heading = doc.createElement('strong');
  heading.textContent = 'Too large to preview';
  errBox.appendChild(heading);

  const msg = doc.createElement('p');
  msg.textContent = `This file is ${formatByteSize(sizeBytes)}, which exceeds the ${formatByteSize(maxBytes)} in-tab preview limit.`;
  errBox.appendChild(msg);

  if (ctx.onOpenExternal) {
    const openBtn = doc.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'sb-btn primary sb-preview-open-external';
    openBtn.textContent = 'Open in default app';
    openBtn.addEventListener('click', () => ctx.onOpenExternal());
    errBox.appendChild(openBtn);
  }

  wrap.appendChild(errBox);
  container.appendChild(wrap);
}

/**
 * Lazily loads and opens the image pan/zoom lightbox modal.
 */
export async function openImageLightboxLazy(
  doc: Document,
  opts: { src: string; alt?: string; title?: string; host?: HTMLElement; onOpenExternal?: () => void }
): Promise<() => void> {
  const { openImageLightbox } = await import('./imagePreview.ts');
  return openImageLightbox(doc, opts);
}

/**
 * Lazily loads and mounts the appropriate read-only previewer for binary/reference files
 * (images, PDF, Excel/delimited tables, and email metadata cards).
 */
export async function mountBinaryPreview(
  container: HTMLElement,
  ctx: PreviewContext
): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const kind = classifyPreviewFile(ctx.relativePath);
  let innerHandle: PreviewMountHandle | null = null;
  let cancelled = false;

  container.innerHTML = `<div class="sb-preview-loading">Loading preview for ${escapeHtml(getFileBasename(ctx.relativePath))}...</div>`;

  try {
    const maxBytes = ctx.maxPreviewBytes ?? MAX_BINARY_PREVIEW_BYTES;
    if (kind !== 'markdown' && typeof ctx.getFileInfo === 'function') {
      const info = await ctx.getFileInfo().catch(() => undefined);
      if (cancelled) return { destroy: () => {} };
      if (info && typeof info.size === 'number' && info.size > maxBytes) {
        throw new PreviewFileTooLargeError(info.size, maxBytes);
      }
    }

    if (kind === 'image') {
      const { mountImagePreview } = await import('./imagePreview.ts');
      if (cancelled) return { destroy: () => {} };
      innerHandle = await mountImagePreview(container, ctx);
    } else if (kind === 'spreadsheet' || kind === 'delimited') {
      const { mountSpreadsheetPreview } = await import('./spreadsheetPreview.ts');
      if (cancelled) return { destroy: () => {} };
      innerHandle = await mountSpreadsheetPreview(container, ctx);
    } else if (kind === 'email') {
      const { mountEmailMetadataCard } = await import('./emailPreview.ts');
      if (cancelled) return { destroy: () => {} };
      innerHandle = await mountEmailMetadataCard(container, ctx);
    } else if (kind === 'pdf') {
      const { mountPdfPreview } = await import('./pdfPreview.ts');
      if (cancelled) return { destroy: () => {} };
      innerHandle = await mountPdfPreview(container, ctx);
    } else if (kind === 'docx') {
      const { mountDocxPreview } = await import('./docxPreview.ts');
      if (cancelled) return { destroy: () => {} };
      innerHandle = await mountDocxPreview(container, ctx);
    } else if (kind === 'pptx') {
      const { mountPptxPreview } = await import('./pptxPreview.ts');
      if (cancelled) return { destroy: () => {} };
      innerHandle = await mountPptxPreview(container, ctx);
    } else {
      throw new Error(`Unsupported preview format: ${ctx.relativePath}`);
    }
  } catch (err) {
    if (cancelled) return { destroy: () => {} };
    if (err instanceof PreviewFileTooLargeError) {
      renderTooLargePanel(doc, container, ctx, err.sizeBytes, err.maxBytes);
    } else {
      const message = err instanceof Error ? err.message : String(err);
      const ext = getFileExtension(ctx.relativePath).replace(/^\./, '').toUpperCase() || 'FILE';
      container.innerHTML = '';
      const wrap = doc.createElement('div');
      wrap.className = 'sb-preview-error-panel';
      wrap.appendChild(
        createPreviewHeader(doc, {
          badge: ext,
          title: getFileBasename(ctx.relativePath),
          onOpenExternal: ctx.onOpenExternal,
          onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
        })
      );
      const errBox = doc.createElement('div');
      errBox.className = 'sb-preview-error';
      errBox.textContent = `Unable to preview file: ${message}`;
      wrap.appendChild(errBox);
      container.appendChild(wrap);
    }
  }

  return {
    destroy: () => {
      cancelled = true;
      innerHandle?.destroy();
      innerHandle = null;
      container.innerHTML = '';
    },
    setReviewMode: (on: boolean) => {
      innerHandle?.setReviewMode?.(on);
    },
    workbook: innerHandle?.workbook,
  };
}

/**
 * Mounts a preview into `parent` through a holder element of its own, so a slow load that is no
 * longer wanted cannot write over (or later clear) the document that replaced it. Returns null
 * when `isCurrent()` is false by the time the preview is ready.
 */
export async function mountCurrentBinaryPreview(
  parent: HTMLElement,
  ctx: PreviewContext,
  isCurrent: () => boolean
): Promise<PreviewMountHandle | null> {
  const holder = (parent.ownerDocument ?? globalThis.document).createElement('div');
  parent.innerHTML = '';
  parent.appendChild(holder);
  const handle = await mountBinaryPreview(holder, ctx);
  if (!isCurrent()) {
    handle.destroy();
    holder.remove();
    return null;
  }
  // Styles expect the preview to be a direct child of the document element: drop the holder.
  const nodes = Array.from(holder.childNodes);
  holder.replaceWith(...nodes);
  return {
    destroy: () => {
      handle.destroy();
      nodes.forEach((node) => node.remove());
    },
    setReviewMode: handle.setReviewMode,
    workbook: handle.workbook,
  };
}
