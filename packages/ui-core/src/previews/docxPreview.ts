import JSZip from 'jszip';
import {
  createPreviewHeader,
  formatByteSize,
  getFileBasename,
  loadBinaryPreviewBytes,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';
import { assertSafeZipArchive } from './xlsxReader.ts';
import DOMPurify from 'dompurify';

export async function mountDocxPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const fileInfo = await ctx.getFileInfo().catch(() => undefined);
  const bytes = await loadBinaryPreviewBytes(ctx);
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const zip = await JSZip.loadAsync(arrayBuffer);
  assertSafeZipArchive(zip);
  const mammoth = await import('mammoth');
  const result = await mammoth.convertToHtml({ arrayBuffer });

  container.innerHTML = '';
  const root = doc.createElement('div');
  root.className = 'sb-office-preview sb-docx-preview';
  root.appendChild(createPreviewHeader(doc, {
    badge: 'DOCX',
    title: getFileBasename(ctx.relativePath),
    metaText: fileInfo ? formatByteSize(fileInfo.size) : undefined,
    onOpenExternal: ctx.onOpenExternal,
    onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
  }));
  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const banner = doc.createElement('div');
    banner.innerHTML = bloatHtml;
    root.appendChild(banner);
  }
  const content = doc.createElement('article');
  content.className = 'sb-office-content';
  content.innerHTML = DOMPurify.sanitize(result.value);
  Array.from(content.children).forEach((block, index) => {
    block.classList.add('sb-office-block');
    if (!ctx.onQuoteFile) return;
    const cite = doc.createElement('button');
    cite.type = 'button';
    cite.className = 'sb-btn sb-office-cite-btn';
    cite.textContent = 'Cite';
    cite.title = `Cite section ${index + 1}`;
    cite.addEventListener('click', () => ctx.onQuoteFile?.(`section=${index + 1}`));
    block.appendChild(cite);
  });
  root.appendChild(content);
  container.appendChild(root);
  return { destroy: () => { container.innerHTML = ''; } };
}
