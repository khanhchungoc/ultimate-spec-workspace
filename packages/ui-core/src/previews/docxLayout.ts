/**
 * Rewrites Word layout that `docx-preview` reads in only one form, or not at all, into the form that
 * it does read. Each function changes a parsed part of the file in place.
 */
export const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** Stand-ins for the page number and the page count. The real numbers are known after the render. */
export const PAGE_NUMBER_MARK = '\uE010';
export const PAGE_COUNT_MARK = '\uE011';
/** Stands for a tab, with its tab stops: `\uE012center,216,none;right,432,dot\uE013`. */
export const TAB_MARK = /^\uE012(.*)\uE013$/;

/** Bullets in the fonts Symbol and Wingdings, as characters that each computer has. */
const SYMBOL_BULLETS: Record<number, string> = { 0xb7: '•', 0xa8: '♦', 0xd8: '⇒', 0xde: '⇒' };
const WINGDINGS_BULLETS: Record<number, string> = {
  0x6c: '●', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x75: '◆', 0x76: '❖', 0x77: '◆', 0x9f: '•', 0xa7: '▪', 0xa8: '☐',
  0xd8: '➢', 0xe0: '→', 0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑',
};

export interface PageSetup {
  width: number;
  height: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TabStop {
  align: string;
  /** Points from the left edge of the text area. */
  position: number;
  leader: string;
}

const attr = (el: Element | null | undefined, name: string) => el?.getAttributeNS(WORD_NS, name) ?? null;
const all = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS(WORD_NS, name));
export const child = (el: Element | null | undefined, name: string) =>
  Array.from(el?.children ?? []).find((c) => c.localName === name);
const isOn = (el: Element | undefined) => !!el && !['0', 'false', 'off'].includes(attr(el, 'val') ?? '');

function create(parent: Element, name: string, attrs: Record<string, string> = {}): Element {
  const el = parent.ownerDocument.createElementNS(WORD_NS, `w:${name}`);
  for (const [key, value] of Object.entries(attrs)) el.setAttributeNS(WORD_NS, `w:${key}`, value);
  return el;
}

function ensureFirst(parent: Element, name: string): Element {
  const found = child(parent, name);
  if (found) return found;
  const el = create(parent, name);
  parent.prepend(el);
  return el;
}

function ensureProp(paragraph: Element, name: string): Element {
  const props = ensureFirst(paragraph, 'pPr');
  return child(props, name) ?? props.appendChild(create(props, name));
}

/** Page size and margins of the last section, in points. */
export function readPageSetup(body: Document): PageSetup {
  const section = all(body, 'sectPr').pop();
  const points = (name: string, key: string) => (Number(attr(child(section, name), key)) || 0) / 20;
  return {
    width: points('pgSz', 'w'),
    height: points('pgSz', 'h'),
    top: Math.abs(points('pgMar', 'top')),
    bottom: Math.abs(points('pgMar', 'bottom')),
    left: points('pgMar', 'left'),
    right: points('pgMar', 'right'),
  };
}

/** Finds a paragraph property on the paragraph's style, or on a style that it is based on. */
export class ParagraphStyles {
  private readonly byId = new Map<string, Element>();
  private defaultId = '';

  constructor(styles: Document | null) {
    for (const style of styles ? all(styles, 'style') : []) {
      const id = attr(style, 'styleId');
      if (!id || attr(style, 'type') !== 'paragraph') continue;
      this.byId.set(id, style);
      if (attr(style, 'default') === '1' || attr(style, 'default') === 'true') this.defaultId = id;
    }
  }

  idOf(paragraph: Element): string {
    return attr(child(child(paragraph, 'pPr'), 'pStyle'), 'val') || this.defaultId;
  }

  /** The property on the paragraph and on each style in its chain, nearest first. */
  chain(paragraph: Element, name: string): Element[] {
    const found = [child(child(paragraph, 'pPr'), name)];
    const seen = new Set<string>();
    for (let id = this.idOf(paragraph); id && !seen.has(id); ) {
      seen.add(id);
      const style = this.byId.get(id);
      found.push(child(child(style, 'pPr'), name));
      id = attr(child(style, 'basedOn'), 'val') ?? '';
    }
    return found.filter((el): el is Element => !!el);
  }

  isOn(paragraph: Element, name: string): boolean {
    return isOn(this.chain(paragraph, name)[0]);
  }
}

/** Paragraphs and tables in reading order, also those in a content control such as a table of contents. */
function blocksOf(parent: Element): Element[] {
  return Array.from(parent.children).flatMap((el) => {
    if (el.localName === 'p' || el.localName === 'tbl') return [el];
    return el.localName === 'sdt' || el.localName === 'sdtContent' ? blocksOf(el) : [];
  });
}

const INK = new Set(['t', 'tab', 'sym', 'drawing', 'pict', 'object', 'AlternateContent', 'footnoteReference']);

/** Text, pictures and breaks of a paragraph in order. Does not look inside a text box. */
function inkAndBreaks(paragraph: Element): Element[] {
  const out: Element[] = [];
  const walk = (parent: Element) => {
    for (const el of Array.from(parent.children)) {
      if (el.localName === 'pPr' || el.localName === 'rPr') continue;
      if (INK.has(el.localName) || el.localName === 'br' || el.localName === 'lastRenderedPageBreak') out.push(el);
      else walk(el);
    }
  };
  walk(paragraph);
  return out;
}

const isPageBreak = (el: Element) => el.localName === 'br' && attr(el, 'type') === 'page';

/**
 * Puts each page break before a paragraph. `docx-preview` splits the paragraph at the break, which
 * counts a numbered heading twice, and it draws a blank page when Word saved the same break twice.
 */
export function normalizePageBreaks(xml: Document, styles: ParagraphStyles): void {
  const body = all(xml, 'body')[0];
  if (!body) return;
  const sections = all(body, 'sectPr').filter((el) => !el.parentElement?.closest('sectPrChange'));
  const startsPage = (index: number) =>
    index < sections.length && !['continuous', 'nextColumn'].includes(attr(child(sections[index], 'type'), 'val') ?? '');

  let pending = false; // The next block starts a page.
  let fresh = true; // The page has no text yet.

  for (const block of blocksOf(body)) {
    if (block.localName === 'tbl') {
      const breakEl = all(block, 'lastRenderedPageBreak')[0];
      const firstText = all(block, 't')[0];
      const breakIsFirst =
        !!breakEl && (!firstText || !!(breakEl.compareDocumentPosition(firstText) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (pending || (breakIsFirst && !fresh)) {
        const breaker = create(body, 'p');
        ensureProp(breaker, 'pageBreakBefore');
        for (const [key, value] of Object.entries({ before: '0', after: '0', line: '20', lineRule: 'exact' })) {
          ensureProp(breaker, 'spacing').setAttributeNS(WORD_NS, `w:${key}`, value);
        }
        block.before(breaker);
      }
      pending = false;
      fresh = false;
      continue;
    }

    if (styles.isOn(block, 'pageBreakBefore')) {
      fresh = true;
    } else if (pending) {
      ensureProp(block, 'pageBreakBefore').removeAttributeNS(WORD_NS, 'val');
      fresh = true;
    }
    pending = false;

    let hasInk = false;
    const items = inkAndBreaks(block);
    items.forEach((el, index) => {
      if (el.localName === 'lastRenderedPageBreak') {
        el.remove();
        if (hasInk) {
          pending = true;
        } else if (!fresh) {
          ensureProp(block, 'pageBreakBefore').removeAttributeNS(WORD_NS, 'val');
          // Word drops the space above a paragraph that it moved to a new page.
          ensureProp(block, 'spacing').setAttributeNS(WORD_NS, 'w:before', '0');
          fresh = true;
        }
      } else if (isPageBreak(el)) {
        const textFollows = items.slice(index + 1).some((next) => INK.has(next.localName));
        if (!hasInk && !fresh && textFollows) {
          el.remove();
          ensureProp(block, 'pageBreakBefore').removeAttributeNS(WORD_NS, 'val');
        }
        hasInk = false;
        pending = false;
        fresh = true;
      } else if (INK.has(el.localName)) {
        hasInk = true;
        fresh = false;
      }
    });

    const section = child(child(block, 'pPr'), 'sectPr');
    if (section && startsPage(sections.indexOf(section) + 1)) pending = true;
  }
}

/** "Don't add space between paragraphs of the same style", which Word sets on each list. */
export function applyContextualSpacing(xml: Document, styles: ParagraphStyles): void {
  const setZero = (paragraph: Element, side: 'before' | 'after') => {
    const spacing = ensureProp(paragraph, 'spacing');
    spacing.setAttributeNS(WORD_NS, `w:${side}`, '0');
    spacing.removeAttributeNS(WORD_NS, `${side}Autospacing`);
  };
  for (const paragraph of all(xml, 'p')) {
    const next = paragraph.nextElementSibling;
    if (next?.localName !== 'p' || styles.idOf(paragraph) !== styles.idOf(next)) continue;
    if (styles.isOn(paragraph, 'contextualSpacing')) setZero(paragraph, 'after');
    if (styles.isOn(next, 'contextualSpacing')) setZero(next, 'before');
  }
}

/** A section without its own header or footer shows the one of the section before it. */
export function inheritHeadersAndFooters(xml: Document): void {
  const previous = new Map<string, Element>();
  for (const section of all(xml, 'sectPr')) {
    for (const kind of ['headerReference', 'footerReference']) {
      for (const type of ['default', 'first', 'even']) {
        const key = `${kind} ${type}`;
        const own = Array.from(section.children).find(
          (el) => el.localName === kind && (attr(el, 'type') ?? 'default') === type
        );
        if (own) previous.set(key, own);
        else if (previous.has(key)) section.prepend(previous.get(key)!.cloneNode(true));
      }
    }
  }
}

/** Replaces each tab with a mark that holds the tab stops of its paragraph and of the styles. */
export function markTabs(xml: Document, styles: ParagraphStyles, page: PageSetup): void {
  const textWidth = page.width - page.left - page.right;
  for (const paragraph of all(xml, 'p')) {
    // A paragraph in a text box has its own tab stops.
    const tabs = [...all(paragraph, 'tab'), ...all(paragraph, 'ptab')].filter(
      (el) => el.parentElement?.localName === 'r' && el.closest('p') === paragraph
    );
    if (!tabs.length) continue;

    const stops = new Map<number, TabStop>();
    for (const el of styles.chain(paragraph, 'tabs').flatMap((list) => Array.from(list.children))) {
      const position = (Number(attr(el, 'pos')) || 0) / 20;
      if (stops.has(position)) continue;
      stops.set(position, { align: attr(el, 'val') ?? 'left', position, leader: attr(el, 'leader') ?? 'none' });
    }
    // "Align to the margin" tabs, which Word puts in its ready-made headers.
    for (const el of tabs) {
      const align = el.localName === 'ptab' ? attr(el, 'alignment') : null;
      if (align !== 'center' && align !== 'right') continue;
      const position = align === 'center' ? textWidth / 2 : textWidth;
      stops.set(position, { align, position, leader: attr(el, 'leader') ?? 'none' });
    }
    const list = Array.from(stops.values())
      .filter((stop) => stop.align !== 'clear' && stop.align !== 'bar')
      .sort((a, b) => a.position - b.position)
      .map((stop) => `${stop.align},${stop.position},${stop.leader}`)
      .join(';');
    for (const el of tabs) {
      const text = create(paragraph, 't');
      text.textContent = `\uE012${list}\uE013`;
      el.replaceWith(text);
    }
  }
}

export function parseTabStops(list: string): TabStop[] {
  return list
    .split(';')
    .filter(Boolean)
    .map((stop) => {
      const [align, position, leader] = stop.split(',');
      return { align, position: Number(position), leader };
    });
}

/** Width of a tab in points. `x` is where the tab starts and `textAfter` is the width of the text up to the next tab. */
export function tabWidth(
  stops: TabStop[],
  x: number,
  textAfter: number,
  lineEnd: number,
  defaultStep = 36
): { width: number; leader: string } {
  const stop = stops.find(({ position }) => position > x + 0.5);
  if (!stop) return { width: (Math.floor((x + 0.5) / defaultStep) + 1) * defaultStep - x, leader: 'none' };
  // A stop past the end of the line would push the text to the next line.
  const position = Math.min(stop.position, lineEnd);
  const share = stop.align === 'center' ? 0.5 : ['right', 'end', 'decimal'].includes(stop.align) ? 1 : 0;
  return { width: Math.max(0, position - x - textAfter * share), leader: stop.leader };
}

/** Marks the header row, first column and stripes of a table that has a style but no such marks. */
export function markTableRegions(xml: Document): void {
  for (const table of all(xml, 'tbl')) {
    const props = child(table, 'tblPr');
    if (!child(props, 'tblStyle') || all(table, 'cnfStyle').length) continue;
    const look = child(props, 'tblLook');
    const lookBits = Number.parseInt(attr(look, 'val') ?? '0', 16) || 0;
    const shows = (name: string, bit: number) => {
      const value = attr(look, name);
      return value === null ? !!(lookBits & bit) : value === '1' || value === 'true';
    };
    const hasHeader = shows('firstRow', 0x20);
    const hasTotal = shows('lastRow', 0x40);
    const hasFirstColumn = shows('firstColumn', 0x80);
    const hasLastColumn = shows('lastColumn', 0x100);
    const hasStripes = !shows('noHBand', 0x200);
    const rows = Array.from(table.children).filter((el) => el.localName === 'tr');
    // Bits: first row, last row, first column, last column, odd and even column, odd and even row.
    const mark = (el: Element, propsName: string, bits: boolean[]) => {
      const val = bits.map((bit) => (bit ? '1' : '0')).join('').padEnd(12, '0');
      ensureFirst(el, propsName).prepend(create(el, 'cnfStyle', { val }));
    };
    rows.forEach((row, r) => {
      const stripe = hasHeader ? r - 1 : r;
      const isHeader = hasHeader && r === 0;
      mark(row, 'trPr', [
        isHeader, hasTotal && r === rows.length - 1, false, false, false, false,
        hasStripes && !isHeader && stripe % 2 === 0, hasStripes && !isHeader && stripe % 2 === 1,
      ]);
      const cells = Array.from(row.children).filter((el) => el.localName === 'tc');
      cells.forEach((cell, c) => mark(cell, 'tcPr', [false, false, hasFirstColumn && c === 0, hasLastColumn && c === cells.length - 1]));
    });
  }
}

/** Shows the saved result of simple fields. In a header or footer, marks the page number and count. */
export function resolveFields(xml: Document, isHeaderOrFooter: boolean): void {
  const markFor = (instruction: string) => {
    const name = instruction.trim().split(/\s+/)[0]?.toUpperCase();
    return !isHeaderOrFooter ? '' : name === 'PAGE' ? PAGE_NUMBER_MARK : name === 'NUMPAGES' ? PAGE_COUNT_MARK : '';
  };
  const setResult = (texts: Element[], mark: string) => texts.forEach((el, i) => (el.textContent = i ? '' : mark));

  for (const field of all(xml, 'fldSimple')) {
    const mark = markFor(attr(field, 'instr') ?? '');
    if (mark) setResult(all(field, 't'), mark);
    field.replaceWith(...Array.from(field.childNodes));
  }

  for (const paragraph of all(xml, 'p')) {
    const open: Array<{ instruction: string; texts: Element[]; inResult: boolean }> = [];
    for (const el of Array.from(paragraph.getElementsByTagNameNS(WORD_NS, '*'))) {
      const field = open[open.length - 1];
      if (el.localName === 'fldChar') {
        const type = attr(el, 'fldCharType');
        if (type === 'begin') open.push({ instruction: '', texts: [], inResult: false });
        else if (type === 'separate' && field) field.inResult = true;
        else if (type === 'end' && field) {
          open.pop();
          const mark = markFor(field.instruction);
          if (mark) setResult(field.texts, mark);
        }
      } else if (field && el.localName === 'instrText') {
        field.instruction += el.textContent ?? '';
      } else if (field?.inResult && el.localName === 't') {
        field.texts.push(el);
      }
    }
  }
}

/** Gives a bullet or symbol from Symbol or Wingdings a character that does not need the font. */
export function symbolToText(font: string | null, code: number): string | null {
  const table = font === 'Symbol' ? SYMBOL_BULLETS : font === 'Wingdings' ? WINGDINGS_BULLETS : null;
  return table?.[code & 0xff] ?? null;
}

export function replaceSymbolBullets(numbering: Document): void {
  for (const level of all(numbering, 'lvl')) {
    const text = child(level, 'lvlText');
    const fonts = child(child(level, 'rPr'), 'rFonts');
    const value = attr(text, 'val') ?? '';
    if (!text || value.length !== 1 || value.charCodeAt(0) < 0xf000) continue;
    text.setAttributeNS(WORD_NS, 'w:val', symbolToText(attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi'), value.charCodeAt(0)) ?? '•');
    fonts?.remove();
  }
}

export function replaceSymbols(xml: Document): void {
  for (const symbol of all(xml, 'sym')) {
    const text = symbolToText(attr(symbol, 'font'), Number.parseInt(attr(symbol, 'char') ?? '', 16));
    if (!text) continue;
    const el = create(symbol, 't');
    el.textContent = text;
    symbol.replaceWith(el);
  }
}
