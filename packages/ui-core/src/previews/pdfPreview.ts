import { createPreviewHeader, formatByteSize, getFileBasename, loadBinaryPreviewBytes, renderBloatGuardrailHtml, type PreviewContext, type PreviewMountHandle } from './previewTypes.ts';

type PdfPage = { getViewport: (opts: { scale: number }) => { width: number; height: number }; render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> } };
type PdfDocument = { numPages: number; getPage: (page: number) => Promise<PdfPage> };

export async function mountPdfPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const fileInfo = await ctx.getFileInfo().catch(() => undefined);
  const bytes = await loadBinaryPreviewBytes(ctx);
  const mod = await import('pdfjs-dist');
  const pdfjs = (mod as any).default ?? mod;
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  const pdf = (await pdfjs.getDocument({ data: bytes }).promise) as PdfDocument;
  const scale = 1.25;
  const renderedPages: HTMLElement[] = [];
  let destroyed = false;

  container.innerHTML = '';
  const root = doc.createElement('div');
  root.className = 'sb-pdf-preview';
  const header = createPreviewHeader(doc, {
    badge: 'PDF',
    title: getFileBasename(ctx.relativePath),
    metaText: `${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}${fileInfo ? ` · ${formatByteSize(fileInfo.size)}` : ''}`,
    onOpenExternal: ctx.onOpenExternal,
    onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
  });
  root.appendChild(header);
  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const bloat = doc.createElement('div');
    bloat.innerHTML = bloatHtml;
    root.appendChild(bloat);
  }
  const pages = doc.createElement('div');
  pages.className = 'sb-pdf-pages';
  root.appendChild(pages);
  container.appendChild(root);

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    if (destroyed) return { destroy: () => {} };
    const viewport = page.getViewport({ scale });
    const wrap = doc.createElement('section');
    wrap.className = 'sb-pdf-page';
    wrap.setAttribute('data-page-number', String(pageNumber));
    const bar = doc.createElement('div');
    bar.className = 'sb-pdf-page-bar';
    const label = doc.createElement('span');
    label.textContent = `Page ${pageNumber}`;
    bar.appendChild(label);
    if (ctx.onQuoteFile) {
      const cite = doc.createElement('button');
      cite.type = 'button';
      cite.className = 'sb-btn sb-pdf-cite-btn';
      cite.textContent = 'Cite Page';
      cite.title = `Copy citation for page ${pageNumber}`;
      cite.addEventListener('click', () => ctx.onQuoteFile?.(`page=${pageNumber}`));
      bar.appendChild(cite);
    }
    wrap.appendChild(bar);
    const canvas = doc.createElement('canvas') as HTMLCanvasElement;
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    canvas.className = 'sb-pdf-canvas';
    wrap.appendChild(canvas);
    pages.appendChild(wrap);
    renderedPages.push(wrap);
    await page.render({ canvasContext: canvas.getContext('2d') as CanvasRenderingContext2D, viewport }).promise;
  }

  return {
    destroy: () => {
      destroyed = true;
      renderedPages.length = 0;
      container.innerHTML = '';
    },
  };
}
