/**
 * Rewrites the parts of a Word file that `docx-preview` does not draw into forms that it does draw:
 * grouped shapes, shapes with a fill, border and text, embedded objects (Visio, Excel) and
 * pictures that float next to the text or at a fixed place on the page.
 */
import { child, WORD_NS, type PageSetup } from './docxLayout.ts';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const V = 'urn:schemas-microsoft-com:vml';
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PER_POINT = 12700;

const POINTS: Record<string, number> = { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12, px: 0.75 };

/** A VML length in points. A bare number is in pixels outside a group. */
export function vmlLengthToPoints(value: string | undefined): number {
  const match = /^\s*(-?\d*\.?\d+)\s*([a-z]*)/i.exec(value ?? '');
  return match ? Number(match[1]) * (POINTS[match[2].toLowerCase()] ?? POINTS.px) : 0;
}

export function parseVmlStyle(style: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (style ?? '').split(';')) {
    const colon = part.indexOf(':');
    if (colon > 0) out[part.slice(0, colon).trim().toLowerCase()] = part.slice(colon + 1).trim();
  }
  return out;
}

/** Maps the coordinates of a group to points. */
export interface VmlFrame {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

export interface VmlBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function vmlBox(style: Record<string, string>, frame: VmlFrame | null): VmlBox {
  if (!frame) {
    return {
      x: vmlLengthToPoints(style['margin-left']) + vmlLengthToPoints(style.left),
      y: vmlLengthToPoints(style['margin-top']) + vmlLengthToPoints(style.top),
      width: vmlLengthToPoints(style.width),
      height: vmlLengthToPoints(style.height),
    };
  }
  const num = (value: string | undefined) => Number.parseFloat(value ?? '') || 0;
  return {
    x: frame.x + num(style.left) * frame.scaleX,
    y: frame.y + num(style.top) * frame.scaleY,
    width: num(style.width) * frame.scaleX,
    height: num(style.height) * frame.scaleY,
  };
}

export function vmlGroupFrame(box: VmlBox, coordOrigin: string | null, coordSize: string | null): VmlFrame {
  const pair = (value: string | null, fallback: number) => {
    const [a, b] = (value ?? '').split(',').map((n) => Number.parseFloat(n));
    return [Number.isFinite(a) ? a : fallback, Number.isFinite(b) ? b : fallback];
  };
  const [originX, originY] = pair(coordOrigin, 0);
  const [sizeX, sizeY] = pair(coordSize, 1000);
  const scaleX = box.width / (sizeX || 1000);
  const scaleY = box.height / (sizeY || 1000);
  return { x: box.x - originX * scaleX, y: box.y - originY * scaleY, scaleX, scaleY };
}

const isOff = (value: string | null) => value === 'f' || value === 'false';
/** Word adds the theme color after the color, as in `#4472c4 [3204]`. */
const cleanColor = (value: string | null, fallback: string) => value?.trim().split(/\s+/)[0] || fallback;
const pt = (value: number) => `${Number(value.toFixed(2))}pt`;

/**
 * Place of a floating shape along one axis. `relative` is what Word measures from: the page, its
 * margin, or the text. The result counts from the page edge or, for `fromText`, from the text.
 */
export function floatOffset(
  opts: { offset: number; align?: string; relative?: string; size: number },
  page: { size: number; start: number; end: number },
  fromText: boolean
): number {
  const { align = 'absolute', relative = 'text', size } = opts;
  const onPage = relative === 'page';
  const areaStart = onPage ? 0 : page.start;
  const areaSize = onPage ? page.size : page.size - page.start - page.end;
  let offset = opts.offset;
  if (align === 'center') offset = (areaSize - size) / 2;
  else if (align === 'right' || align === 'bottom' || align === 'outside') offset = areaSize - size;
  else if (align !== 'absolute') offset = 0;
  return offset + areaStart - (fromText ? page.start : 0);
}

/** Draws one `w:pict` or `w:object` as a flat list of boxes, pictures and texts at absolute places. */
function flattenPicture(source: Element, page: PageSetup): Element | null {
  const xml = source.ownerDocument;
  const pict = xml.createElementNS(WORD_NS, 'w:pict');
  let extra = '';

  const add = (tag: string, style: string): Element => {
    const el = xml.createElementNS(V, `v:${tag}`);
    el.setAttribute('style', style);
    pict.appendChild(el);
    return el;
  };
  const place = (box: VmlBox) =>
    `position:absolute;left:0;top:0;margin-left:${pt(box.x)};margin-top:${pt(box.y)};width:${pt(box.width)};height:${pt(box.height)}${extra}`;

  const visit = (el: Element, frame: VmlFrame | null): void => {
    if (el.namespaceURI !== V || el.localName === 'shapetype') return;
    const style = parseVmlStyle(el.getAttribute('style'));
    const box = vmlBox(style, frame);
    if (!frame) {
      if (style.position === 'absolute') {
        // Fixed to the page, or moves with the text. `--page` tells the page styles which one.
        const relativeY = style['mso-position-vertical-relative'];
        const onPage = relativeY === 'page' || relativeY === 'margin';
        const relativeX = style['mso-position-horizontal-relative'];
        box.x = floatOffset(
          { offset: box.x, align: style['mso-position-horizontal'], relative: relativeX, size: box.width },
          { size: page.width, start: page.left, end: page.right },
          !onPage
        );
        if (onPage) {
          box.y = floatOffset(
            { offset: box.y, align: style['mso-position-vertical'], relative: relativeY, size: box.height },
            { size: page.height, start: page.top, end: page.bottom },
            false
          );
        }
        extra = `${onPage ? ';--page:1' : ''}${Number(style['z-index']) < 0 ? ';z-index:-1' : ''}`;
      } else {
        // An inline picture takes its space in the line.
        box.x = 0;
        box.y = 0;
        const space = add('rect', `display:block;width:${pt(box.width)};height:${pt(box.height)}`);
        space.setAttribute('fillcolor', 'none');
      }
    }

    if (el.localName === 'group') {
      const inner = vmlGroupFrame(box, el.getAttribute('coordorigin'), el.getAttribute('coordsize'));
      for (const part of Array.from(el.children)) visit(part, inner);
      return;
    }

    const stroke = child(el, 'stroke');
    const stroked = !isOff(el.getAttribute('stroked')) && !isOff(stroke?.getAttribute('on') ?? null);
    const addStroke = (target: Element) => {
      if (!stroked) return;
      const line = xml.createElementNS(V, 'v:stroke');
      line.setAttribute('color', cleanColor(el.getAttribute('strokecolor'), 'black'));
      line.setAttribute('weight', pt(vmlLengthToPoints(el.getAttribute('strokeweight') ?? '.75pt')));
      target.appendChild(line);
    };

    if (el.localName === 'line') {
      const point = (value: string | null) => {
        const [x = '0', y = '0'] = (value ?? '').split(',');
        return frame
          ? `${pt(frame.x + (Number.parseFloat(x) || 0) * frame.scaleX)},${pt(frame.y + (Number.parseFloat(y) || 0) * frame.scaleY)}`
          : `${pt(vmlLengthToPoints(x))},${pt(vmlLengthToPoints(y))}`;
      };
      const line = add('line', `position:absolute;left:0;top:0;overflow:visible${extra}`);
      line.setAttribute('from', point(el.getAttribute('from')));
      line.setAttribute('to', point(el.getAttribute('to')));
      addStroke(line);
      return;
    }

    const image = child(el, 'imagedata');
    if (image) {
      add('shape', place(box)).appendChild(image.cloneNode(true));
      return;
    }

    const text = child(el, 'textbox');
    if (text || ['rect', 'roundrect', 'oval'].includes(el.localName)) {
      const back = add(el.localName === 'oval' ? 'oval' : 'rect', place(box));
      const filled = !isOff(el.getAttribute('filled'));
      back.setAttribute('fillcolor', filled ? cleanColor(el.getAttribute('fillcolor'), 'white') : 'none');
      addStroke(back);
    }
    if (text) add('shape', place(box)).appendChild(text.cloneNode(true));
  };

  for (const part of Array.from(source.children)) visit(part, null);
  return pict.childElementCount ? pict : null;
}

/** A picture at a fixed place on the page, in the older form that `flattenPicture` places. */
function pictureOnPage(anchor: Element, page: PageSetup): Element | null {
  const xml = anchor.ownerDocument;
  const vertical = child(anchor, 'positionV');
  const relativeY = vertical?.getAttribute('relativeFrom');
  const blips = anchor.getElementsByTagNameNS(A, 'blip');
  const id = blips[0]?.getAttributeNS(REL, 'embed');
  if ((relativeY !== 'page' && relativeY !== 'margin') || blips.length !== 1 || !id) return null;
  if (anchor.getElementsByTagNameNS(A, 'srcRect')[0]?.attributes.length) return null;

  const points = (el: Element | undefined, name: string) => (Number(el?.getAttribute(name)) || 0) / EMU_PER_POINT;
  const axis = (position: Element | undefined, name: string, margin: string) => {
    const align = position && child(position, 'align')?.textContent;
    const offset = (Number(position && child(position, 'posOffset')?.textContent) || 0) / EMU_PER_POINT;
    const relative = position?.getAttribute('relativeFrom') ?? 'text';
    return `${margin}:${pt(offset)};mso-position-${name}-relative:${relative};mso-position-${name}:${align || 'absolute'}`;
  };
  const extent = child(anchor, 'extent');
  const pict = xml.createElementNS(WORD_NS, 'w:pict');
  const shape = pict.appendChild(xml.createElementNS(V, 'v:shape'));
  shape.setAttribute(
    'style',
    [
      'position:absolute',
      axis(child(anchor, 'positionH'), 'horizontal', 'margin-left'),
      axis(vertical, 'vertical', 'margin-top'),
      `width:${pt(points(extent, 'cx'))};height:${pt(points(extent, 'cy'))}`,
      `z-index:${anchor.getAttribute('behindDoc') === '1' ? -1 : 1}`,
    ].join(';')
  );
  shape.appendChild(xml.createElementNS(V, 'v:imagedata')).setAttributeNS(REL, 'r:id', id);
  return flattenPicture(pict, page);
}

/**
 * Word places a floating picture from the top of its paragraph. `docx-preview` places it where it
 * stands in the text, and floats it to the left unless it is aligned to the right by name.
 */
function placeFloatingPictures(xml: Document, page: PageSetup): void {
  const textWidth = page.width - page.left - page.right;
  for (const anchor of Array.from(xml.getElementsByTagNameNS(WP, 'anchor')).reverse()) {
    const drawing = anchor.parentElement;
    const run = drawing?.parentElement;
    const paragraph = run?.parentElement;
    if (!drawing || run?.localName !== 'r' || paragraph?.localName !== 'p') continue;
    if (child(anchor, 'wrapTopAndBottom')) continue;

    const inFront = !!child(anchor, 'wrapNone');
    const position = child(anchor, 'positionH');
    const offset = position && child(position, 'posOffset');
    const fixed = inFront ? pictureOnPage(anchor, page) : null;
    if (!fixed && position && offset && textWidth > 0) {
      const fromPage = position.getAttribute('relativeFrom') === 'page' ? page.left : 0;
      const left = (Number(offset.textContent) || 0) / EMU_PER_POINT - fromPage;
      const width = (Number(child(anchor, 'extent')?.getAttribute('cx')) || 0) / EMU_PER_POINT;
      if (inFront) {
        offset.textContent = String(Math.round(left * EMU_PER_POINT));
      } else if (left + width / 2 > textWidth / 2) {
        const align = xml.createElementNS(WP, 'wp:align');
        align.textContent = 'right';
        position.replaceChild(align, offset);
      }
    }

    const ownRun = xml.createElementNS(WORD_NS, 'w:r');
    drawing.remove();
    ownRun.appendChild(fixed ?? drawing);
    const props = child(paragraph, 'pPr');
    if (props) props.after(ownRun);
    else paragraph.prepend(ownRun);
  }
}

export function normalizeDrawings(xml: Document, page: PageSetup): void {
  // Last first: a picture inside a text box is done before the box that holds it is copied.
  const pictures = Array.from(xml.getElementsByTagNameNS(WORD_NS, '*'))
    .filter((el) => el.localName === 'pict' || el.localName === 'object')
    .reverse();
  for (const picture of pictures) {
    const flat = flattenPicture(picture, page);
    if (flat) picture.replaceWith(flat);
  }
  placeFloatingPictures(xml, page);
}
