import {
  createPreviewHeader,
  formatByteSize,
  getFileBasename,
  loadBinaryPreviewBytes,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';

export type PdfRenderTask = {
  promise: Promise<void>;
  cancel?: () => void;
};

export type PdfPage = {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => PdfRenderTask;
  cleanup?: () => void;
};

export type PdfDocument = {
  numPages: number;
  getPage: (page: number) => Promise<PdfPage>;
  destroy?: () => Promise<void> | void;
};

const EAGER_PAGE_COUNT = 2;
const DEFAULT_PDF_SCALE = 1.25;
const OBSERVER_ROOT_MARGIN = '400px';

export function mountPdfDocument(
  container: HTMLElement,
  ctx: PreviewContext,
  pdf: PdfDocument,
  fileInfo?: { size?: number }
): PreviewMountHandle {
  const doc = container.ownerDocument ?? globalThis.document;
  const scale = DEFAULT_PDF_SCALE;
  let destroyed = false;
  let pdfDestroyed = false;
  let observer: IntersectionObserver | null = null;
  const startedPages = new Set<number>();
  const activeRenderTasks = new Set<PdfRenderTask>();
  const activePages = new Set<PdfPage>();
  const slotByPage = new Map<number, HTMLElement>();

  container.innerHTML = '';
  const root = doc.createElement('div');
  root.className = 'sb-pdf-preview';
  const header = createPreviewHeader(doc, {
    badge: 'PDF',
    title: getFileBasename(ctx.relativePath),
    metaText: `${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}${fileInfo?.size !== undefined ? ` · ${formatByteSize(fileInfo.size)}` : ''}`,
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
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const slot = doc.createElement('div');
    slot.className = 'sb-pdf-page-slot';
    slot.setAttribute('data-page', String(pageNumber));
    slot.style.minHeight = '400px';
    pages.appendChild(slot);
    slotByPage.set(pageNumber, slot);
  }
  root.appendChild(pages);
  container.appendChild(root);

  const renderPage = async (pageNumber: number): Promise<void> => {
    if (destroyed || startedPages.has(pageNumber)) return;
    const slot = slotByPage.get(pageNumber);
    if (!slot) return;
    startedPages.add(pageNumber);
    observer?.unobserve?.(slot);

    let page: PdfPage | null = null;
    let renderTask: PdfRenderTask | null = null;
    try {
      page = await pdf.getPage(pageNumber);
      activePages.add(page);
      if (destroyed) return;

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

      slot.innerHTML = '';
      slot.style.minHeight = '';
      slot.appendChild(wrap);

      const canvasContext = canvas.getContext?.('2d') as CanvasRenderingContext2D;
      renderTask = page.render({ canvasContext, viewport });
      activeRenderTasks.add(renderTask);
      await renderTask.promise;
    } catch {
      // Swallow cancellation and background render errors on torn-down previews.
    } finally {
      if (renderTask) {
        activeRenderTasks.delete(renderTask);
      }
      if (page && activePages.delete(page)) {
        try {
          page.cleanup?.();
        } catch {
          // Ignore page cleanup errors.
        }
      }
    }
  };

  const IntersectionObserverCtor =
    (doc.defaultView as { IntersectionObserver?: typeof IntersectionObserver } | null)?.IntersectionObserver ??
    globalThis.IntersectionObserver;

  if (typeof IntersectionObserverCtor === 'function') {
    observer = new IntersectionObserverCtor(
      (entries) => {
        if (destroyed) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const pageAttr = (entry.target as Element).getAttribute('data-page');
          const pageNumber = Number(pageAttr);
          if (Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= pdf.numPages) {
            observer?.unobserve?.(entry.target);
            void renderPage(pageNumber);
          }
        }
      },
      { rootMargin: OBSERVER_ROOT_MARGIN }
    );

    for (let pageNumber = EAGER_PAGE_COUNT + 1; pageNumber <= pdf.numPages; pageNumber++) {
      const slot = slotByPage.get(pageNumber);
      if (slot) observer.observe(slot);
    }

    void (async () => {
      const eagerCount = Math.min(EAGER_PAGE_COUNT, pdf.numPages);
      for (let pageNumber = 1; pageNumber <= eagerCount; pageNumber++) {
        if (destroyed) break;
        await renderPage(pageNumber);
      }
    })();
  } else {
    void (async () => {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (destroyed) break;
        await renderPage(pageNumber);
      }
    })();
  }

  return {
    destroy: () => {
      destroyed = true;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      for (const task of activeRenderTasks) {
        try {
          task.cancel?.();
        } catch {
          // Ignore render cancellation errors.
        }
      }
      activeRenderTasks.clear();
      for (const page of activePages) {
        try {
          page.cleanup?.();
        } catch {
          // Ignore page cleanup errors.
        }
      }
      activePages.clear();
      if (!pdfDestroyed) {
        pdfDestroyed = true;
        try {
          const result = pdf.destroy?.();
          if (result && typeof (result as Promise<void>).catch === 'function') {
            void (result as Promise<void>).catch(() => {});
          }
        } catch {
          // Ignore pdf.js document destroy errors.
        }
      }
      container.innerHTML = '';
    },
  };
}

export async function mountPdfPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const fileInfo = await ctx.getFileInfo().catch(() => undefined);
  const bytes = await loadBinaryPreviewBytes(ctx);
  const mod = await import('pdfjs-dist');
  const pdfjs = (mod as any).default ?? mod;
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  const pdf = (await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise) as PdfDocument;
  return mountPdfDocument(container, ctx, pdf, fileInfo);
}
