/**
 * Snip capture for review mode: drag a box over an image or diagram and crop
 * that area to a PNG. Supports <img>, inline SVG (pan/zoom baked in) and
 * sandboxed diagram iframes (rendered by the frame itself via HOST_SCRIPT).
 */

export interface SnipRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface SnipViewportRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}
export type SnipTarget =
  | { kind: 'img'; el: HTMLImageElement }
  | { kind: 'svg'; el: HTMLElement; svg: SVGSVGElement }
  | { kind: 'iframe'; el: HTMLIFrameElement };

const DEFAULT_MIN = 8;
const DEFAULT_TIMEOUT = 5000;

export function findSnipTarget(from: Element): SnipTarget | null {
  const img = from.closest('img');
  if (img && img.closest('.spec-inline-img, .sb-image-preview')) {
    return { kind: 'img', el: img as HTMLImageElement };
  }
  if (from.matches('img.spec-inline-img, .sb-image-preview img')) {
    return { kind: 'img', el: from as HTMLImageElement };
  }
  const viewport = from.closest<HTMLElement>('.sb-diagram-viewport');
  if (viewport) {
    const svg = viewport.querySelector('svg');
    if (svg) return { kind: 'svg', el: viewport, svg: svg as unknown as SVGSVGElement };
  }
  const card = from.closest('.sb-diagram-card');
  const frame = card?.querySelector<HTMLIFrameElement>('iframe.sb-diagram-iframe');
  if (frame) return { kind: 'iframe', el: frame };
  const pageCard = from.closest('.sb-html-page-card');
  const pageFrame = pageCard?.querySelector<HTMLIFrameElement>('iframe.sb-html-page-iframe');
  if (pageFrame) return { kind: 'iframe', el: pageFrame };
  return null;
}

export function clampRegion(
  region: SnipRegion,
  bounds: { width: number; height: number }
): SnipRegion {
  const x1 = Math.min(region.x, region.x + region.width);
  const x2 = Math.max(region.x, region.x + region.width);
  const y1 = Math.min(region.y, region.y + region.height);
  const y2 = Math.max(region.y, region.y + region.height);
  const cx1 = Math.min(Math.max(x1, 0), bounds.width);
  const cx2 = Math.min(Math.max(x2, 0), bounds.width);
  const cy1 = Math.min(Math.max(y1, 0), bounds.height);
  const cy2 = Math.min(Math.max(y2, 0), bounds.height);
  return { x: cx1, y: cy1, width: cx2 - cx1, height: cy2 - cy1 };
}

/** Proportional display -> natural scaling; rounded to whole pixels, kept inside the image. */
export function mapRegionToNatural(
  region: SnipRegion,
  displaySize: { width: number; height: number },
  naturalSize: { width: number; height: number }
): SnipRegion {
  const r = clampRegion(region, displaySize);
  const sx = displaySize.width > 0 ? naturalSize.width / displaySize.width : 1;
  const sy = displaySize.height > 0 ? naturalSize.height / displaySize.height : 1;
  const x = Math.min(Math.round(r.x * sx), Math.max(0, naturalSize.width - 1));
  const y = Math.min(Math.round(r.y * sy), Math.max(0, naturalSize.height - 1));
  const right = Math.min(Math.round((r.x + r.width) * sx), naturalSize.width);
  const bottom = Math.min(Math.round((r.y + r.height) * sy), naturalSize.height);
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

export function startSnipSelection(
  doc: Document,
  host: HTMLElement,
  targetEl: HTMLElement,
  opts: {
    startPoint?: { clientX: number; clientY: number };
    onSelect(sel: { region: SnipRegion; viewportRect: SnipViewportRect }): void;
    onClick(): void;
    onCancel(): void;
    minSize?: number;
  }
): { cancel(): void } {
  const minSize = opts.minSize ?? DEFAULT_MIN;
  const win = doc.defaultView ?? window;
  const rawRect = targetEl.getBoundingClientRect();
  const stageEl = typeof targetEl.closest === 'function' ? targetEl.closest('.sb-image-stage') : null;
  const stageRect = stageEl ? stageEl.getBoundingClientRect() : null;
  const rect = stageRect
    ? {
        left: Math.max(rawRect.left, stageRect.left),
        top: Math.max(rawRect.top, stageRect.top),
        right: Math.min(rawRect.right, stageRect.right),
        bottom: Math.min(rawRect.bottom, stageRect.bottom),
        width: Math.max(0, Math.min(rawRect.right, stageRect.right) - Math.max(rawRect.left, stageRect.left)),
        height: Math.max(0, Math.min(rawRect.bottom, stageRect.bottom) - Math.max(rawRect.top, stageRect.top)),
      }
    : rawRect;
  const regionOffsetX = rect.left - rawRect.left;
  const regionOffsetY = rect.top - rawRect.top;
  const overlay = doc.createElement('div');
  overlay.className = 'sb-snip-overlay';
  overlay.style.left = `${rect.left}px`;
  overlay.style.top = `${rect.top}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  const box = doc.createElement('div');
  box.className = 'sb-snip-box';
  box.hidden = true;
  overlay.appendChild(box);
  host.appendChild(overlay);

  let done = false;
  let start: { x: number; y: number } | null = null;
  let cur = { x: 0, y: 0 };

  const local = (e: { clientX: number; clientY: number }) => ({
    x: Math.min(Math.max(e.clientX - rect.left, 0), rect.width),
    y: Math.min(Math.max(e.clientY - rect.top, 0), rect.height),
  });
  const current = (): SnipRegion =>
    start
      ? clampRegion(
          { x: start.x, y: start.y, width: cur.x - start.x, height: cur.y - start.y },
          rect
        )
      : { x: 0, y: 0, width: 0, height: 0 };

  const draw = () => {
    const r = current();
    box.hidden = false;
    box.style.left = `${r.x}px`;
    box.style.top = `${r.y}px`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
  };

  const finish = () => {
    done = true;
    overlay.removeEventListener('pointerdown', onDown);
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onCancelEvent, true);
    doc.removeEventListener('keydown', onKey, true);
    win.removeEventListener('scroll', onCancelEvent, true);
    win.removeEventListener('resize', onCancelEvent);
    overlay.remove();
  };
  const cancel = () => {
    if (done) return;
    finish();
    opts.onCancel();
  };
  function onCancelEvent() {
    cancel();
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  }
  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    begin(e);
  }
  function onMove(e: PointerEvent) {
    if (!start) return;
    cur = local(e);
    draw();
  }
  function onUp(e: PointerEvent) {
    if (!start || done) return;
    cur = local(e);
    const r = current();
    finish();
    if (r.width >= minSize && r.height >= minSize) {
      opts.onSelect({
        region: {
          x: r.x + regionOffsetX,
          y: r.y + regionOffsetY,
          width: r.width,
          height: r.height,
        },
        viewportRect: {
          left: rect.left + r.x,
          top: rect.top + r.y,
          right: rect.left + r.x + r.width,
          bottom: rect.top + r.y + r.height,
        },
      });
    } else {
      opts.onClick();
    }
  }
  function begin(e: { clientX: number; clientY: number }) {
    start = local(e);
    cur = start;
    draw();
  }

  overlay.addEventListener('pointerdown', onDown);
  doc.addEventListener('pointermove', onMove, true);
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onCancelEvent, true);
  doc.addEventListener('keydown', onKey, true);
  win.addEventListener('scroll', onCancelEvent, true);
  win.addEventListener('resize', onCancelEvent);
  if (opts.startPoint) begin(opts.startPoint);

  return { cancel };
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Could not encode the snip as PNG'))),
        'image/png'
      );
    } catch (err) {
      reject(new Error(`Could not read the image pixels (${(err as Error).message})`));
    }
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not render the image for capture'));
    img.src = src;
  });
}

export function looksLikeSvg(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 1024);
  const nulEnd = Math.min(sample.length, 256);
  for (let i = 0; i < nulEnd; i++) {
    if (sample[i] === 0) return false;
  }
  const head = new TextDecoder().decode(sample).trimStart().toLowerCase();
  if (!head.startsWith('<svg') && !head.startsWith('<?xml') && !head.startsWith('<!--') && !head.startsWith('<!doctype svg')) {
    return false;
  }
  return head.includes('<svg');
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const bin = atob(dataUrl.slice(comma + 1));
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: 'image/png' });
}

async function captureImg(
  img: HTMLImageElement,
  region: SnipRegion,
  imageBytes?: Uint8Array
): Promise<{ blob: Blob; region: SnipRegion }> {
  let source: CanvasImageSource | null = null;
  let natural: { width: number; height: number } | null = null;
  let revoke: string | null = null;
  if (imageBytes && imageBytes.length > 0) {
    if (looksLikeSvg(imageBytes)) {
      let svgText = new TextDecoder().decode(imageBytes);
      if (!/xmlns\s*=/.test(svgText)) {
        svgText = svgText.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
      }
      try {
        const el = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`);
        source = el;
        natural = { width: el.naturalWidth || img.naturalWidth, height: el.naturalHeight || img.naturalHeight };
      } catch {
        revoke = URL.createObjectURL(new Blob([imageBytes as BlobPart], { type: 'image/svg+xml' }));
        try {
          const el = await loadImage(revoke);
          source = el;
          natural = { width: el.naturalWidth || img.naturalWidth, height: el.naturalHeight || img.naturalHeight };
        } catch {
          // Fall back to the already-rendered <img> element below if available.
        }
      }
    } else if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(new Blob([imageBytes as BlobPart]));
        source = bmp;
        natural = { width: bmp.width, height: bmp.height };
      } catch {
        // Fall back to the already-rendered <img> element below if available.
      }
    }
  }
  if (!source || !natural) {
    if (!img.complete || !img.naturalWidth) throw new Error('The image has not loaded yet');
    source = img;
    natural = { width: img.naturalWidth, height: img.naturalHeight };
  }
  try {
    const box = img.getBoundingClientRect();
    const r = mapRegionToNatural(region, { width: box.width, height: box.height }, natural);
    const canvas = document.createElement('canvas');
    canvas.width = r.width;
    canvas.height = r.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(source, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
    return { blob: await canvasToBlob(canvas), region: r };
  } finally {
    if (revoke) URL.revokeObjectURL(revoke);
  }
}

function opaqueBackground(el: Element): string {
  for (let n: Element | null = el; n; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') return c;
  }
  return '#ffffff';
}

async function captureSvg(
  target: Extract<SnipTarget, { kind: 'svg' }>,
  region: SnipRegion
): Promise<{ blob: Blob; region: SnipRegion }> {
  const frame = target.el.getBoundingClientRect();
  const svgBox = target.svg.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const clone = target.svg.cloneNode(true) as SVGSVGElement;
  if (!clone.getAttribute('viewBox')) {
    const w = target.svg.clientWidth || svgBox.width;
    const h = target.svg.clientHeight || svgBox.height;
    clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(svgBox.width));
  clone.setAttribute('height', String(svgBox.height));
  clone.removeAttribute('style');
  const xml = new XMLSerializer().serializeToString(clone);
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`);

  const full = document.createElement('canvas');
  full.width = Math.max(1, Math.round(frame.width * dpr));
  full.height = Math.max(1, Math.round(frame.height * dpr));
  const fctx = full.getContext('2d');
  if (!fctx) throw new Error('Canvas is not available');
  fctx.fillStyle = opaqueBackground(target.el);
  fctx.fillRect(0, 0, full.width, full.height);
  fctx.drawImage(
    img,
    (svgBox.left - frame.left) * dpr,
    (svgBox.top - frame.top) * dpr,
    svgBox.width * dpr,
    svgBox.height * dpr
  );

  const r = clampRegion(region, frame);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(r.width * dpr));
  out.height = Math.max(1, Math.round(r.height * dpr));
  const octx = out.getContext('2d');
  if (!octx) throw new Error('Canvas is not available');
  octx.drawImage(full, r.x * dpr, r.y * dpr, out.width, out.height, 0, 0, out.width, out.height);
  return { blob: await canvasToBlob(out), region: r };
}

function captureIframe(
  target: Extract<SnipTarget, { kind: 'iframe' }>,
  region: SnipRegion,
  timeoutMs: number
): Promise<{ blob: Blob; region: SnipRegion }> {
  const win = target.el.contentWindow;
  if (!win) return Promise.reject(new Error('The diagram frame is not available'));
  const box = target.el.getBoundingClientRect();
  const r = clampRegion(region, box);
  const id = `snip-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const scale = window.devicePixelRatio || 1;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      reject(new Error('The diagram did not respond to the capture request'));
    }, timeoutMs);
    function onMsg(e: MessageEvent) {
      const d = e.data as { type?: string; id?: string; dataUrl?: string | null; error?: string } | null;
      if (e.source !== win || !d || d.type !== 'sb-snip-result' || d.id !== id) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      if (!d.dataUrl) reject(new Error(d.error ? `Diagram capture failed: ${d.error}` : 'Diagram capture failed'));
      else resolve({ blob: dataUrlToBlob(d.dataUrl), region: r });
    }
    window.addEventListener('message', onMsg);
    win.postMessage({ type: 'sb-snip-capture', id, region: r, scale }, '*');
  });
}

/** Reported regions are whole pixels (CSS px can be fractional after pan/zoom or layout). */
function withRoundedRegion(r: { blob: Blob; region: SnipRegion }): { blob: Blob; region: SnipRegion } {
  const { x, y, width, height } = r.region;
  return { blob: r.blob, region: { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) } };
}

export function captureSnip(
  target: SnipTarget,
  region: SnipRegion,
  opts: { imageBytes?: Uint8Array; timeoutMs?: number } = {}
): Promise<{ blob: Blob; region: SnipRegion }> {
  try {
    switch (target.kind) {
      case 'img':
        return captureImg(target.el, region, opts.imageBytes);
      case 'svg':
        return captureSvg(target, region).then(withRoundedRegion);
      case 'iframe':
        return captureIframe(target, region, opts.timeoutMs ?? DEFAULT_TIMEOUT).then(withRoundedRegion);
    }
  } catch (err) {
    return Promise.reject(err);
  }
}
