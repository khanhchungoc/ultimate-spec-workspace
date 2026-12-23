import JSZip from 'jszip';
import {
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
  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const banner = doc.createElement('div');
    banner.innerHTML = bloatHtml;
    root.appendChild(banner);
  }
  const content = doc.createElement('article');
  content.className = 'sb-office-content';
  content.innerHTML = DOMPurify.sanitize(result.value);
  root.appendChild(content);
  container.appendChild(root);
  return { destroy: () => { container.innerHTML = ''; } };
}
