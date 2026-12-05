import { escapeHtml } from '../markdown/renderer.ts';
import {
  classifyPreviewFile,
  createPreviewHeader,
  getFileBasename,
  getFileExtension,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';

export type { LightboxOptions } from './imagePreview.ts';

/**
 * Lazily loads and opens the image pan/zoom lightbox modal.
 */
export async function openImageLightboxLazy(
  doc: Document,
  opts: { src: string; alt?: string; title?: string; onOpenExternal?: () => void }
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

  return {
    destroy: () => {
      cancelled = true;
      innerHandle?.destroy();
      innerHandle = null;
      container.innerHTML = '';
    },
  };
}
