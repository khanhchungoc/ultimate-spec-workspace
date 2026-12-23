import DOMPurify from 'dompurify';
import JSZip from 'jszip';
import {
  loadBinaryPreviewBytes,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';
import {
  assertSafeZipArchive,
  MAX_ZIP_DECOMPRESSED_BYTES,
  readBoundedZipText,
} from './xlsxReader.ts';

const XML_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

function slideText(xml: string): string[] {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(parsed.getElementsByTagNameNS(XML_NS, 't'))
    .map((node) => node.textContent?.trim() ?? '')
    .filter(Boolean);
}

function sanitizeSlideSvg(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject'],
    ADD_ATTR: [
      'viewBox',
      'preserveAspectRatio',
      'text-anchor',
      'dominant-baseline',
      'font-family',
      'font-size',
      'font-weight',
      'font-style',
      'letter-spacing',
      'xml:space',
    ],
  });
}

async function renderVisualSlides(bytes: Uint8Array): Promise<string[]> {
  const [{ getSlides, loadPresentation }, { renderSlideToSvg }] = await Promise.all([
    import('@office-kit/pptx'),
    import('@office-kit/pptx-preview'),
  ]);
  const presentation = await loadPresentation(bytes);
  const slides = getSlides(presentation);
  return slides.map((slide) =>
    sanitizeSlideSvg(renderSlideToSvg(presentation, slide, { textLayout: 'svg' }))
  );
}

async function extractFallbackSlideTexts(zip: JSZip): Promise<string[]> {
  const budget = { remainingBytes: MAX_ZIP_DECOMPRESSED_BYTES, maxBytes: MAX_ZIP_DECOMPRESSED_BYTES };
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1]) - Number(b.match(/slide(\d+)/)?.[1]));

  const slideTexts: string[] = [];
  for (const slideName of slideNames) {
    slideTexts.push(slideText(await readBoundedZipText(zip, slideName, budget)).join('\n'));
  }
  return slideTexts;
}

export async function mountPptxPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const fileInfo = await ctx.getFileInfo().catch(() => undefined);
  const bytes = await loadBinaryPreviewBytes(ctx);
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const zip = await JSZip.loadAsync(arrayBuffer);
  assertSafeZipArchive(zip);

  let renderedSvgs: string[] | null = null;
  let fallbackTexts: string[] = [];
  let usedFallback = false;

  try {
    renderedSvgs = await renderVisualSlides(bytes);
  } catch {
    usedFallback = true;
    fallbackTexts = await extractFallbackSlideTexts(zip);
  }

  const slideCount = renderedSvgs ? renderedSvgs.length : fallbackTexts.length;

  container.innerHTML = '';
  const root = doc.createElement('div');
  root.className = 'sb-office-preview sb-pptx-preview';

  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const banner = doc.createElement('div');
    banner.innerHTML = bloatHtml;
    root.appendChild(banner);
  }

  if (usedFallback) {
    const notice = doc.createElement('div');
    notice.className = 'sb-pptx-fallback-notice';
    notice.textContent = 'Showing text-only preview for this presentation. Open in default app for full layout.';
    root.appendChild(notice);
  }

  const slidesEl = doc.createElement('div');
  slidesEl.className = 'sb-pptx-slides';

  if (slideCount === 0) {
    const empty = doc.createElement('div');
    empty.className = 'sb-preview-empty';
    empty.textContent = 'This presentation contains no slides.';
    slidesEl.appendChild(empty);
  } else {
    for (let index = 0; index < slideCount; index++) {
      const slide = doc.createElement('section');
      slide.className = 'sb-pptx-slide';

      const bar = doc.createElement('div');
      bar.className = 'sb-pptx-slide-heading';
      const label = doc.createElement('span');
      label.textContent = `Slide ${index + 1} of ${slideCount}`;
      bar.appendChild(label);
      slide.appendChild(bar);

      if (renderedSvgs) {
        const frame = doc.createElement('div');
        frame.className = 'sb-pptx-slide-frame';
        frame.innerHTML = renderedSvgs[index];
        slide.appendChild(frame);
      } else {
        const body = doc.createElement('div');
        body.className = 'sb-pptx-slide-body';
        body.textContent = fallbackTexts[index];
        slide.appendChild(body);
      }

      slidesEl.appendChild(slide);
    }
  }

  root.appendChild(slidesEl);
  container.appendChild(root);
  return { destroy: () => { container.innerHTML = ''; } };
}
