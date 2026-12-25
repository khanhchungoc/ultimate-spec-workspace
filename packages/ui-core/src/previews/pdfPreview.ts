import type { PDFPageProxy } from 'pdfjs-dist';
import {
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

/** Invisible text over a page drawing, so the page's text can be selected and copied. */
export type PdfTextLayer = {
  div: HTMLElement;
  render: (viewport: unknown) => Promise<void>;
  cancel: () => void;
};

const EAGER_PAGE_COUNT = 2;
const DEFAULT_PDF_SCALE = 1.25;
// shortcut: pages are drawn at most this many pixels wide to limit memory; raise it if wide screens look soft.
const MAX_CANVAS_WIDTH = 2400;
const OBSERVER_ROOT_MARGIN = '400px';

export function mountPdfDocument(
  container: HTMLElement,
  ctx: PreviewContext,
  pdf: PdfDocument,
  fileInfo?: { size?: number },
  createTextLayer?: (page: PdfPage) => PdfTextLayer
): PreviewMountHandle {
  const doc = container.ownerDocument ?? globalThis.document;
  let destroyed = false;
  let pdfDestroyed = false;
  let observer: IntersectionObserver | null = null;
  const startedPages = new Set<number>();
  const activeRenderTasks = new Set<PdfRenderTask>();
  const activePages = new Set<PdfPage>();
  const slotByPage = new Map<number, HTMLElement>();
  const textLayers = new Map<HTMLElement, { layer: PdfTextLayer; pageWidth: number }>();

  // The drawing stretches with the panel, so the text over it needs the same scale.
  const fitTextLayer = (slot: HTMLElement): void => {
    const entry = textLayers.get(slot);
    if (entry && slot.clientWidth) {
      entry.layer.div.style.setProperty('--total-scale-factor', String(slot.clientWidth / entry.pageWidth));
    }
  };
  const ResizeObserverCtor = doc.defaultView?.ResizeObserver;
  const resizeObserver =
    createTextLayer && ResizeObserverCtor
      ? new ResizeObserverCtor(() => {
          for (const slot of textLayers.keys()) fitTextLayer(slot);
        })
      : null;

  const addTextLayer = async (page: PdfPage, slot: HTMLElement, viewport: { width: number }, scale: number) => {
    if (!createTextLayer) return;
    try {
      const layer = createTextLayer(page);
      textLayers.set(slot, { layer, pageWidth: viewport.width / scale });
      fitTextLayer(slot);
      slot.appendChild(layer.div);
      await layer.render(viewport);
    } catch {
      // The page stays readable without selectable text.
    }
  };

  const releasePage = (slot: HTMLElement): void => {
    textLayers.get(slot)?.layer.cancel();
    textLayers.delete(slot);
    slot.innerHTML = '';
  };

  container.innerHTML = '';
  const root = doc.createElement('div');
  root.className = 'sb-pdf-preview';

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
  resizeObserver?.observe(pages);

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

      // Draw at the width the page is shown at, so full-width pages stay sharp.
      const shownWidth = slot.clientWidth * (doc.defaultView?.devicePixelRatio || 1);
      const scale = shownWidth
        ? Math.min(shownWidth, MAX_CANVAS_WIDTH) / page.getViewport({ scale: 1 }).width
        : DEFAULT_PDF_SCALE;
      const viewport = page.getViewport({ scale });
      const canvas = doc.createElement('canvas') as HTMLCanvasElement;
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.className = 'sb-pdf-canvas';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${pageNumber}`);

      slot.innerHTML = '';
      slot.style.minHeight = '';
      // Keeps the page's place when its canvas is released off screen.
      slot.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
      slot.appendChild(canvas);

      const canvasContext = canvas.getContext?.('2d') as CanvasRenderingContext2D;
      renderTask = page.render({ canvasContext, viewport });
      activeRenderTasks.add(renderTask);
      await renderTask.promise;
      if (!destroyed) await addTextLayer(page, slot, viewport, scale);
      if (!destroyed) observer?.observe(slot);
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
          const pageAttr = (entry.target as Element).getAttribute('data-page');
          const pageNumber = Number(pageAttr);
          if (!entry.isIntersecting) {
            // Only drawn pages are observed again: free their canvas until they scroll back.
            // A page inside the selection stays, or the selection would be lost while scrolling.
            if (doc.getSelection?.()?.containsNode(entry.target, true)) continue;
            if (startedPages.delete(pageNumber)) releasePage(entry.target as HTMLElement);
            continue;
          }
          if (startedPages.has(pageNumber)) continue;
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
      resizeObserver?.disconnect();
      for (const { layer } of textLayers.values()) layer.cancel();
      textLayers.clear();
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

// The legacy build: the normal one calls browser functions that older VS Code versions do not have.
const PDF_WORKER_URL = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();

/** The decoders that pdf.js asks for by name: scans (JBIG2, fax) and JPEG 2000 pictures. */
const PDF_DECODER_URLS: Record<string, string> = {
  'jbig2.wasm': new URL('pdfjs-dist/wasm/jbig2.wasm', import.meta.url).toString(),
  'openjpeg.wasm': new URL('pdfjs-dist/wasm/openjpeg.wasm', import.meta.url).toString(),
};

/** Reads the decoders in the page, because a worker in a VS Code webview cannot load extension files. */
class PdfDecoderFiles {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = PDF_DECODER_URLS[filename];
    const res = url ? await fetch(url) : null;
    if (!res?.ok) throw new Error(`Unable to load ${filename}`);
    return new Uint8Array(await res.arrayBuffer());
  }
}

/**
 * Starts the pdf.js worker from code this page fetched. A VS Code webview cannot load extension
 * files from inside a worker, so pdf.js's own start-up can stall there before it falls back.
 * Returns null when the worker cannot start; pdf.js then uses its own start-up.
 */
export async function startPdfWorker(url: string = PDF_WORKER_URL): Promise<Worker | null> {
  let blobUrl = '';
  let worker: Worker | null = null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    blobUrl = URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' }));
    const started = new Worker(blobUrl, { type: 'module' });
    worker = started;
    await new Promise<void>((resolve, reject) => {
      // The worker says "ready" once its code has run.
      started.addEventListener('message', () => resolve(), { once: true });
      started.addEventListener('error', () => reject(new Error('PDF worker failed to start')), { once: true });
    });
    return started;
  } catch {
    worker?.terminate();
    return null;
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

export async function mountPdfPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const workerStart = startPdfWorker();
  try {
    const [fileInfo, bytes, mod, worker] = await Promise.all([
      ctx.getFileInfo().catch(() => undefined),
      loadBinaryPreviewBytes(ctx),
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      workerStart,
    ]);
    const pdfjs = (mod as any).default ?? mod;
    pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
    // Loaded second: this module reads the global that pdfjs-dist sets when it runs.
    const { TextLayerBuilder } = await import('pdfjs-dist/web/pdf_viewer.mjs');
    const loadingTask = pdfjs.getDocument({
      data: bytes,
      BinaryDataFactory: PdfDecoderFiles,
      worker: worker ? new pdfjs.PDFWorker({ port: worker }) : undefined,
    });
    const pdf = (await loadingTask.promise) as PdfDocument;
    return mountPdfDocument(
      container,
      ctx,
      {
        numPages: pdf.numPages,
        getPage: (page) => pdf.getPage(page),
        destroy: async () => {
          try {
            await loadingTask.destroy();
          } finally {
            worker?.terminate();
          }
        },
      },
      fileInfo,
      (page) => {
        const layer = new TextLayerBuilder({ pdfPage: page as unknown as PDFPageProxy });
        return {
          div: layer.div,
          // No `images`: the text layer needs only the text. Its type wrongly requires them.
          render: (viewport) => layer.render({ viewport } as Parameters<typeof layer.render>[0]),
          cancel: () => layer.cancel(),
        };
      }
    );
  } catch (err) {
    void workerStart.then((worker) => worker?.terminate());
    throw err;
  }
}
