import type { FileMetadata } from '../adapter.ts';
import {
  REPO_BLOAT_BYTES,
  createPreviewHeader,
  formatByteSize,
  getFileBasename,
  getFileExtension,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';

export interface LightboxOptions {
  src: string;
  alt?: string;
  title?: string;
  onOpenExternal?: () => void;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

function findElementByClass(root: HTMLElement, className: string): HTMLElement | null {
  const tokens = root.className ? root.className.split(/\s+/) : [];
  if (tokens.includes(className)) return root;
  for (const child of Array.from(root.children)) {
    const match = findElementByClass(child as HTMLElement, className);
    if (match) return match;
  }
  return null;
}

function createLightboxButton(
  doc: Document,
  label: string,
  className: string,
  ariaLabel: string,
  onClick: () => void
): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = label;
  btn.setAttribute('aria-label', ariaLabel);
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Opens a modal image lightbox with pan/zoom controls and native `<img>` rendering.
 * Returns an idempotent cleanup function that closes and removes the modal.
 */
export function openImageLightbox(doc: Document, opts: LightboxOptions): () => void {
  if (!doc.body) return () => {};

  let zoom = 1;
  let tx = 0;
  let ty = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let originTx = 0;
  let originTy = 0;
  let closed = false;

  const backdrop = doc.createElement('div');
  backdrop.className = 'sb-lightbox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', opts.title || opts.alt || 'Image preview');

  const bar = doc.createElement('div');
  bar.className = 'sb-lightbox-bar';

  const titleEl = doc.createElement('span');
  titleEl.className = 'sb-lightbox-title';
  titleEl.textContent = opts.title || opts.alt || '';
  bar.appendChild(titleEl);

  const controls = doc.createElement('div');
  controls.className = 'sb-lightbox-controls';

  const zoomLabel = doc.createElement('span');
  zoomLabel.className = 'sb-lightbox-zoom-label';

  const stage = doc.createElement('div');
  stage.className = 'sb-lightbox-stage';

  // Always render via native <img> (including .svg) so embedded SVG scripts cannot execute.
  const img = doc.createElement('img');
  img.className = 'sb-lightbox-img';
  img.src = opts.src;
  img.alt = opts.alt ?? opts.title ?? '';
  img.draggable = false;
  img.setAttribute('draggable', 'false');

  const applyTransform = () => {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  };

  const setZoom = (nextZoom: number) => {
    zoom = clampZoom(nextZoom);
    applyTransform();
  };

  const resetView = () => {
    zoom = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  };

  const zoomOutBtn = createLightboxButton(doc, '-', 'sb-btn sb-lightbox-zoom-out', 'Zoom out', () => {
    setZoom(zoom - ZOOM_STEP);
  });
  const zoomInBtn = createLightboxButton(doc, '+', 'sb-btn sb-lightbox-zoom-in', 'Zoom in', () => {
    setZoom(zoom + ZOOM_STEP);
  });
  const resetBtn = createLightboxButton(doc, 'Reset', 'sb-btn sb-lightbox-zoom-reset', 'Reset zoom', resetView);

  controls.appendChild(zoomOutBtn);
  controls.appendChild(zoomLabel);
  controls.appendChild(zoomInBtn);
  controls.appendChild(resetBtn);

  if (opts.onOpenExternal) {
    const onOpenExternal = opts.onOpenExternal;
    controls.appendChild(
      createLightboxButton(
        doc,
        'Open in Native App',
        'sb-btn primary sb-open-external-btn',
        'Open in Native App',
        () => onOpenExternal()
      )
    );
  }

  const startDrag = (ev: MouseEvent | PointerEvent) => {
    if (typeof ev.button === 'number' && ev.button !== 0) return;
    if (isDragging) return;
    ev.preventDefault?.();
    isDragging = true;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    originTx = tx;
    originTy = ty;
    stage.classList.add('is-dragging');
  };

  const moveDrag = (ev: MouseEvent | PointerEvent) => {
    if (!isDragging) return;
    tx = originTx + (ev.clientX - dragStartX);
    ty = originTy + (ev.clientY - dragStartY);
    applyTransform();
  };

  const endDrag = () => {
    if (!isDragging) return;
    isDragging = false;
    stage.classList.remove('is-dragging');
  };

  const onWheel = (ev: WheelEvent) => {
    ev.preventDefault?.();
    const factor = ev.deltaY < 0 ? 1.25 : 0.8;
    setZoom(zoom * factor);
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') close();
  };

  const onBackdropClick = (ev: MouseEvent) => {
    // Allow synthetic mock clicks (no target) or direct backdrop clicks to dismiss.
    if (!ev || ev.target === undefined || ev.target === backdrop) {
      close();
    }
  };

  function close(): void {
    if (closed) return;
    closed = true;
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('pointermove', moveDrag);
    doc.removeEventListener('mousemove', moveDrag);
    doc.removeEventListener('pointerup', endDrag);
    doc.removeEventListener('mouseup', endDrag);
    doc.removeEventListener('pointercancel', endDrag);
    stage.removeEventListener('wheel', onWheel);
    stage.removeEventListener('pointerdown', startDrag);
    stage.removeEventListener('mousedown', startDrag);
    stage.removeEventListener('pointermove', moveDrag);
    stage.removeEventListener('mousemove', moveDrag);
    stage.removeEventListener('pointerup', endDrag);
    stage.removeEventListener('mouseup', endDrag);
    stage.removeEventListener('pointercancel', endDrag);
    backdrop.removeEventListener('click', onBackdropClick);
    backdrop.remove();
  }

  controls.appendChild(
    createLightboxButton(doc, 'Close', 'sb-btn sb-lightbox-close', 'Close', close)
  );
  bar.appendChild(controls);

  stage.appendChild(img);
  backdrop.appendChild(bar);
  backdrop.appendChild(stage);

  applyTransform();

  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('pointerdown', startDrag);
  stage.addEventListener('mousedown', startDrag);
  stage.addEventListener('pointermove', moveDrag);
  stage.addEventListener('mousemove', moveDrag);
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('mouseup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  doc.addEventListener('pointermove', moveDrag);
  doc.addEventListener('mousemove', moveDrag);
  doc.addEventListener('pointerup', endDrag);
  doc.addEventListener('mouseup', endDrag);
  doc.addEventListener('pointercancel', endDrag);
  doc.addEventListener('keydown', onKeyDown);
  backdrop.addEventListener('click', onBackdropClick);

  doc.body.appendChild(backdrop);
  return close;
}

/**
 * Mounts a read-only image preview card with bloat guardrail, dimensions metadata,
 * native `<img>` rendering, and click-to-lightbox support.
 */
export async function mountImagePreview(
  container: HTMLElement,
  ctx: PreviewContext
): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument;
  let destroyed = false;
  let activeCloseLightbox: (() => void) | null = null;
  let imgEl: HTMLImageElement | null = null;

  const [assetResult, infoResult] = await Promise.allSettled([
    ctx.getAssetUrl(),
    ctx.getFileInfo(),
  ]);

  if (destroyed) {
    return { destroy: () => {} };
  }

  const assetUrl = assetResult.status === 'fulfilled' ? (assetResult.value || '') : '';
  const fileInfo: FileMetadata | undefined =
    infoResult.status === 'fulfilled' ? infoResult.value : undefined;

  const basename = getFileBasename(ctx.relativePath);
  const ext = getFileExtension(ctx.relativePath).replace(/^\./, '').toUpperCase();
  const badge = ext || 'IMAGE';
  const sizeText = fileInfo && typeof fileInfo.size === 'number' ? formatByteSize(fileInfo.size) : '';

  const openLightbox = () => {
    if (!assetUrl || destroyed) return;
    activeCloseLightbox?.();
    activeCloseLightbox = openImageLightbox(doc, {
      src: assetUrl,
      alt: basename,
      title: ctx.relativePath,
      onOpenExternal: ctx.onOpenExternal,
    });
  };

  container.innerHTML = '';

  const root = doc.createElement('div');
  root.className = 'sb-image-preview';

  const header = createPreviewHeader(doc, {
    badge,
    title: basename,
    metaText: sizeText || undefined,
    onOpenExternal: ctx.onOpenExternal,
    onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
    extraButtons: [
      {
        label: 'Lightbox',
        className: 'sb-lightbox-open-btn',
        onClick: openLightbox,
      },
    ],
  });
  root.appendChild(header);

  if (fileInfo && fileInfo.size > REPO_BLOAT_BYTES) {
    const bloatHtml = renderBloatGuardrailHtml(fileInfo.size);
    if (bloatHtml) {
      const bloatWrap = doc.createElement('div');
      bloatWrap.className = 'sb-bloat-banner-wrap';
      bloatWrap.innerHTML = bloatHtml;
      root.appendChild(bloatWrap);
    }
  }

  const card = doc.createElement('div');
  card.className = 'sb-image-preview-card';

  const stage = doc.createElement('div');
  stage.className = 'sb-image-stage';

  let metaEl = findElementByClass(header, 'sb-preview-meta-text');

  const onImgLoad = () => {
    if (destroyed || !imgEl) return;
    const width = imgEl.naturalWidth;
    const height = imgEl.naturalHeight;
    const dims = width > 0 && height > 0 ? `${width} × ${height}` : '';
    const nextMeta = [dims, sizeText].filter(Boolean).join(' • ');
    if (!nextMeta) return;

    if (!metaEl) {
      const headerMeta = findElementByClass(header, 'sb-preview-header-meta');
      if (headerMeta) {
        metaEl = doc.createElement('span');
        metaEl.className = 'sb-preview-meta-text';
        headerMeta.appendChild(metaEl);
      }
    }
    if (metaEl) {
      metaEl.textContent = nextMeta;
    }
  };

  const onImgError = () => {
    if (destroyed) return;
    stage.innerHTML = '';
    const errEl = doc.createElement('div');
    errEl.className = 'sb-preview-error';
    errEl.textContent = 'Unable to load image preview.';
    stage.appendChild(errEl);
  };

  if (assetUrl) {
    const img = doc.createElement('img');
    img.className = 'sb-image-preview-img';
    img.src = assetUrl;
    img.alt = basename;
    img.style.cursor = 'zoom-in';
    img.addEventListener('load', onImgLoad);
    img.addEventListener('error', onImgError);
    img.addEventListener('click', openLightbox);
    imgEl = img;
    stage.appendChild(img);
  } else {
    const errEl = doc.createElement('div');
    errEl.className = 'sb-preview-error';
    errEl.textContent = 'Image preview unavailable.';
    stage.appendChild(errEl);
  }

  card.appendChild(stage);
  root.appendChild(card);
  container.appendChild(root);

  return {
    destroy() {
      destroyed = true;
      activeCloseLightbox?.();
      activeCloseLightbox = null;
      if (imgEl) {
        imgEl.removeEventListener('load', onImgLoad);
        imgEl.removeEventListener('error', onImgError);
        imgEl.removeEventListener('click', openLightbox);
        imgEl = null;
      }
      container.innerHTML = '';
    },
  };
}
