import DOMPurify from 'dompurify';
import JSZip from 'jszip';
import { placeholderImageUrl, repairDocxImages } from './docxImages.ts';
import {
  applyContextualSpacing,
  inheritHeadersAndFooters,
  markTableRegions,
  markTabs,
  normalizePageBreaks,
  PAGE_COUNT_MARK,
  PAGE_NUMBER_MARK,
  ParagraphStyles,
  parseTabStops,
  readPageSetup,
  replaceSymbolBullets,
  replaceSymbols,
  resolveFields,
  TAB_MARK,
  tabWidth,
} from './docxLayout.ts';
import { normalizeDrawings } from './docxVml.ts';
import {
  loadBinaryPreviewBytes,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';
import { assertSafeZipArchive } from './xlsxReader.ts';

/** The page keeps the look of paper in each theme. The app's own styles do not reach into it. */
const PAGE_CSS = `
:host { all: initial; display: block; }
.docx-wrapper { background: none; padding: 24px 16px 0; align-items: flex-start; width: max-content; min-width: 100%; box-sizing: border-box; }
.docx-wrapper > section.docx { margin: 0 auto 24px; box-shadow: 0 0 0 1px rgb(0 0 0 / 12%), 0 2px 8px rgb(0 0 0 / 16%); contain: layout paint; }
.docx-wrapper div:has(> svg) { display: inline-block; position: relative; vertical-align: top; text-indent: 0; }
.docx-wrapper div:has(> svg[style*="--page"]) { position: static; }
.docx-wrapper div[style*="float: left"] { margin-right: 9pt; }
.docx-wrapper div[style*="float: right"] { margin-left: 9pt; }
.docx-wrapper footer { display: flex; flex-direction: column; justify-content: flex-end; }
.docx-wrapper .docx-tab { display: inline-block; white-space: pre; }
.docx-wrapper .docx-tab[data-leader="dot"], .docx-wrapper .docx-tab[data-leader="middleDot"] { border-bottom: 1px dotted; }
.docx-wrapper .docx-tab[data-leader="hyphen"] { border-bottom: 1px dashed; }
.docx-wrapper .docx-tab:is([data-leader="underscore"], [data-leader="heavy"]) { border-bottom: 1px solid; }
:where(p[style*="--number-font"])::before { font: var(--number-font); color: var(--number-color); }
.docx-wrapper p[style*="--hang"]::before { display: inline-block; box-sizing: border-box; min-width: var(--hang); text-indent: 0; }
::highlight(sb-find) { background-color: var(--sb-find-highlight); }
::highlight(sb-find-current) { background-color: var(--sb-find-match); }
.docx-wrapper foreignObject { box-sizing: border-box; padding: 3.6pt 7.2pt; }
`;

/** The parts with text: the body, headers, footers and notes. */
const TEXT_PART = /^word\/(document|header|footer|footnotes|endnotes)\d*\.xml$/;

async function normalizeDocx(zip: JSZip): Promise<void> {
  const read = async (name: string): Promise<Document | null> => {
    const text = await zip.file(name)?.async('string');
    const xml = text ? new DOMParser().parseFromString(text, 'application/xml') : null;
    return xml && !xml.getElementsByTagName('parsererror').length ? xml : null;
  };
  const write = (name: string, xml: Document) => zip.file(name, new XMLSerializer().serializeToString(xml));

  const body = await read('word/document.xml');
  if (!body) return;
  const page = readPageSetup(body);
  const styles = new ParagraphStyles(await read('word/styles.xml'));
  for (const name of Object.keys(zip.files).filter((path) => TEXT_PART.test(path))) {
    const isBody = name === 'word/document.xml';
    const xml = isBody ? body : await read(name);
    if (!xml) continue;
    if (isBody) {
      inheritHeadersAndFooters(xml);
      normalizePageBreaks(xml, styles);
    }
    resolveFields(xml, /header|footer/.test(name));
    applyContextualSpacing(xml, styles);
    markTabs(xml, styles, page);
    markTableRegions(xml);
    replaceSymbols(xml);
    normalizeDrawings(xml, page);
    write(name, xml);
  }
  const numbering = await read('word/numbering.xml');
  if (numbering) {
    replaceSymbolBullets(numbering);
    write('word/numbering.xml', numbering);
  }
}

function fillPageNumbers(pages: HTMLElement): void {
  const sections = Array.from(pages.querySelectorAll('section.docx'));
  sections.forEach((section, index) => {
    const walker = pages.ownerDocument.createTreeWalker(section, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (!/[\uE010\uE011]/.test(node.data)) continue;
      node.data = node.data
        .replaceAll(PAGE_NUMBER_MARK, String(index + 1))
        .replaceAll(PAGE_COUNT_MARK, String(sections.length));
    }
  });
}

/**
 * Lines up the text of a list item after its number or bullet, as the hanging indent in Word does,
 * and gives the number the font of the paragraph style.
 */
function alignListText(pages: HTMLElement): void {
  const items = Array.from(pages.querySelectorAll<HTMLElement>('p[class*="docx-num-"]'));
  const probes = new Map<string, HTMLElement>();
  for (const item of items) {
    if (probes.has(item.className)) continue;
    const probe = pages.ownerDocument.createElement('span');
    item.appendChild(probe);
    probes.set(item.className, probe);
  }
  const looks = new Map(
    Array.from(probes, ([key, probe]) => {
      const { font, color } = getComputedStyle(probe);
      return [key, { font, color }];
    })
  );
  const indents = items.map((item) => parseFloat(getComputedStyle(item).textIndent));
  probes.forEach((probe) => probe.remove());
  items.forEach((item, i) => {
    const look = looks.get(item.className)!;
    item.style.setProperty('--number-font', look.font);
    item.style.setProperty('--number-color', look.color);
    if (indents[i] < 0) item.style.setProperty('--hang', `${-indents[i]}px`);
  });
}

/** Turns the tab marks into empty boxes. Returns them for each paragraph, in order. */
function createTabs(pages: HTMLElement): HTMLElement[][] {
  const walker = pages.ownerDocument.createTreeWalker(pages, NodeFilter.SHOW_TEXT);
  const marks: Text[] = [];
  while (walker.nextNode()) {
    if (TAB_MARK.test((walker.currentNode as Text).data)) marks.push(walker.currentNode as Text);
  }
  const byParagraph = new Map<Element, HTMLElement[]>();
  for (const mark of marks) {
    const tab = pages.ownerDocument.createElement('span');
    tab.className = 'docx-tab';
    tab.dataset.stops = TAB_MARK.exec(mark.data)![1];
    const paragraph = mark.parentElement?.closest('p');
    mark.replaceWith(tab);
    if (paragraph) byParagraph.set(paragraph, [...(byParagraph.get(paragraph) ?? []), tab]);
  }
  return Array.from(byParagraph.values());
}

/** Sets the width of each tab. Measures all first tabs, then all second tabs: the layout runs few times. */
function layOutTabs(paragraphs: HTMLElement[][]): void {
  const PT = 0.75; // Points in a CSS pixel.
  const rounds = paragraphs.reduce((most, tabs) => Math.max(most, tabs.length), 0);
  for (let round = 0; round < rounds; round++) {
    const widths = paragraphs
      .filter((tabs) => tabs.length > round)
      .map((tabs) => {
        const tab = tabs[round];
        const paragraph = tab.closest('p')!;
        const box = paragraph.getBoundingClientRect();
        const { marginLeft, textIndent } = getComputedStyle(paragraph);
        const indent = parseFloat(marginLeft) || 0;
        const after = paragraph.ownerDocument.createRange();
        after.setStartAfter(tab);
        if (tabs[round + 1]) after.setEndBefore(tabs[round + 1]);
        else after.setEnd(paragraph, paragraph.childNodes.length);
        const stops = parseTabStops(tab.dataset.stops ?? '');
        // A hanging indent is a tab stop too.
        if (parseFloat(textIndent) < 0) stops.push({ align: 'left', position: indent * PT, leader: 'none' });
        stops.sort((a, b) => a.position - b.position);
        const start = tab.getBoundingClientRect().left - box.left + indent;
        const lineEnd = (box.width + indent) * PT - 1;
        return { tab, ...tabWidth(stops, start * PT, after.getBoundingClientRect().width * PT, lineEnd) };
      });
    for (const { tab, width, leader } of widths) {
      tab.style.width = `${width.toFixed(2)}pt`;
      tab.dataset.leader = leader;
    }
  }
}

/** Fonts inside the file: the browser ignores `@font-face` in a shadow root, so they go outside it. */
function takeFontFaces(styles: HTMLStyleElement[]): string {
  return styles
    .filter((style) => style.textContent?.includes('@font-face'))
    .flatMap((style) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(style.textContent ?? '');
      return Array.from(sheet.cssRules).filter((rule) => rule instanceof CSSFontFaceRule);
    })
    .map((rule) => rule.cssText)
    .join('\n');
}

/** Charts and SmartArt come out as an empty box of the right size. */
function markEmptyDrawings(pages: HTMLElement): void {
  for (const box of pages.querySelectorAll<HTMLElement>('div:empty')) {
    if (!(parseFloat(box.style.width) > 0)) continue;
    const img = pages.ownerDocument.createElement('img');
    img.src = placeholderImageUrl('This chart or drawing has no preview.');
    img.alt = 'Chart or drawing without a preview';
    img.style.cssText = 'width:100%;height:100%';
    box.appendChild(img);
  }
}

export async function mountDocxPreview(container: HTMLElement, ctx: PreviewContext): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument ?? globalThis.document;
  const fileInfo = await ctx.getFileInfo().catch(() => undefined);
  const zip = await JSZip.loadAsync(await loadBinaryPreviewBytes(ctx));
  assertSafeZipArchive(zip);
  await normalizeDocx(zip);

  const { renderAsync } = await import('docx-preview');
  const pages = doc.createElement('div');
  const styles = doc.createElement('div');
  await renderAsync(await zip.generateAsync({ type: 'arraybuffer' }), pages, styles, {
    className: 'docx',
    // Word saves where each page ended. Without this, the text runs on in one endless page.
    ignoreLastRenderedPageBreak: false,
    renderAltChunks: false, // Raw HTML inside the file.
    useBase64URL: true,
  });
  DOMPurify.sanitize(pages, {
    IN_PLACE: true,
    ADD_TAGS: ['foreignObject'],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    FORBID_TAGS: ['style', 'iframe', 'form'],
  });
  fillPageNumbers(pages);
  markEmptyDrawings(pages);
  for (const link of pages.querySelectorAll<HTMLAnchorElement>('a[href]:not([href^="#"])')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }

  const root = doc.createElement('div');
  root.className = 'sb-office-preview sb-docx-preview';
  const bloatHtml = renderBloatGuardrailHtml(fileInfo?.size);
  if (bloatHtml) {
    const banner = doc.createElement('div');
    banner.innerHTML = bloatHtml;
    root.appendChild(banner);
  }
  const styleEls = Array.from(styles.querySelectorAll('style'));
  const fonts = doc.createElement('style');
  fonts.textContent = takeFontFaces(styleEls);
  const host = doc.createElement('div');
    root.append(fonts, host);

  const pageCss = doc.createElement('style');
  pageCss.textContent = PAGE_CSS;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(...styleEls, pageCss, pages);

  // A link inside the document, such as in a table of contents. The browser does not look for its
  // target in a shadow root.
  shadow.addEventListener('click', (event) => {
    const href = (event.target as Element).closest('a[href^="#"]')?.getAttribute('href');
    if (!href) return;
    event.preventDefault();
    shadow.getElementById(href.slice(1))?.scrollIntoView({ block: 'start' });
  });

  // Laid out but not shown yet: the tabs need the real sizes. The loading message stays until then.
  root.style.cssText = 'visibility:hidden;height:0;overflow:hidden';
  container.appendChild(root);
  alignListText(pages);
  await Promise.all([repairDocxImages(pages), doc.fonts.ready]);
  layOutTabs(createTabs(pages));
  root.style.cssText = '';
  container.replaceChildren(root);

  // Fit the page to a narrow window, as Word does with "Page width". Never enlarge it.
  const naturalWidth = pages.scrollWidth;
  const fit = () => {
    if (host.clientWidth) pages.style.zoom = String(Math.min(1, host.clientWidth / naturalWidth));
  };
  fit();
  const resize = new ResizeObserver(fit);
  resize.observe(host);

  return {
    destroy: () => {
      resize.disconnect();
      container.innerHTML = '';
    },
  };
}
