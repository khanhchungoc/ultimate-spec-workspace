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

export async function mountPptxPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const fileInfo = await ctx.getFileInfo().catch(() => undefined);
  const bytes = await loadBinaryPreviewBytes(ctx);
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const zip = await JSZip.loadAsync(arrayBuffer);
  assertSafeZipArchive(zip);
  const budget = { remainingBytes: MAX_ZIP_DECOMPRESSED_BYTES, maxBytes: MAX_ZIP_DECOMPRESSED_BYTES };
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)/)?.[1]) - Number(b.match(/slide(\d+)/)?.[1]));

  const slideTexts: string[] = [];
  for (const slideName of slideNames) {
    slideTexts.push(slideText(await readBoundedZipText(zip, slideName, budget)).join('\n'));
  }

  container.innerHTML = '';
  const root = doc.createElement('div');
  root.className = 'sb-office-preview sb-pptx-preview';
  root.appendChild(createPreviewHeader(doc, {
    badge: 'PPTX',
    title: getFileBasename(ctx.relativePath),
    metaText: `${slideNames.length} ${slideNames.length === 1 ? 'slide' : 'slides'}${fileInfo ? ` · ${formatByteSize(fileInfo.size)}` : ''}`,
    onOpenExternal: ctx.onOpenExternal,
    onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
  }));
  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const banner = doc.createElement('div');
    banner.innerHTML = bloatHtml;
    root.appendChild(banner);
  }
  const slides = doc.createElement('div');
  slides.className = 'sb-pptx-slides';
  for (let index = 0; index < slideNames.length; index++) {
    const slide = doc.createElement('section');
    slide.className = 'sb-pptx-slide';
    const heading = doc.createElement('div');
    heading.className = 'sb-pptx-slide-heading';
    heading.textContent = `Slide ${index + 1}`;
    slide.appendChild(heading);
    const body = doc.createElement('div');
    body.className = 'sb-pptx-slide-body';
    body.textContent = slideTexts[index];
    slide.appendChild(body);
    if (ctx.onQuoteFile) {
      const cite = doc.createElement('button');
      cite.type = 'button';
      cite.className = 'sb-btn sb-office-cite-btn';
      cite.textContent = 'Cite Slide';
      cite.addEventListener('click', () => ctx.onQuoteFile?.(`slide=${index + 1}`));
      slide.appendChild(cite);
    }
    slides.appendChild(slide);
  }
  root.appendChild(slides);
  container.appendChild(root);
  return { destroy: () => { container.innerHTML = ''; } };
}
