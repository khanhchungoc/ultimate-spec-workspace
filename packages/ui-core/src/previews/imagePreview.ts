import type { FileMetadata } from '../adapter.ts';
import { iconSvg } from '../ui/icons.ts';
import {
  REPO_BLOAT_BYTES,
  formatByteSize,
  getFileBasename,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';

export interface LightboxOptions {
  src: string;
  alt?: string;
  title?: string;
  /** Optional host container (e.g. an open `<dialog>`) so the lightbox renders above top-layer dialogs. */
  host?: HTMLElement;
  onOpenExternal?: () => void;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const ZOOM_STEP = 0.25;
/** How far the pointer may move and still count as a click. */
const CLICK_SLOP_PX = 4;

function clampZoom(value: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

function createControlButton(
  doc: Document,
  label: string,
  className: string,
  ariaLabel: string,
  onClick: () => void,
  title?: string
): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = label;
  btn.setAttribute('aria-label', ariaLabel);
  if (title) btn.title = title;
  btn.addEventListener('click', onClick);
  return btn;
}

interface PanZoomController {
  setZoom: (nextZoom: number, focal?: { clientX?: number; clientY?: number }) => void;
  resetView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  destroy: () => void;
}

function attachPanZoom(
  doc: Document,
  stage: HTMLElement,
  img: HTMLImageElement,
  zoomLabel: HTMLElement,
  isPanDisabled?: () => boolean
): PanZoomController {
  let zoom = 1;
  let tx = 0;
  let ty = 0;
  let spacePressed = false;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let originTx = 0;
  let originTy = 0;

  const isSpaceKey = (ev: KeyboardEvent) => ev.code === 'Space' || ev.key === ' ';
  const isEditableOrControlTarget = (target: EventTarget | null): { editable: boolean; interactive: boolean } => {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return { editable: false, interactive: false };
    const editable = Boolean(el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
    const interactive = Boolean(el.closest('button, a[href]'));
    return { editable, interactive };
  };

  const setSpacePressed = (next: boolean) => {
    if (spacePressed === next) return;
    spacePressed = next;
    if (next) stage.classList.add('is-space-panning');
    else stage.classList.remove('is-space-panning');
  };

  const applyTransform = () => {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  };

  const setZoom = (nextZoom: number, focal?: { clientX?: number; clientY?: number }) => {
    const clamped = clampZoom(nextZoom);
    if (
      focal &&
      typeof focal.clientX === 'number' &&
      typeof focal.clientY === 'number' &&
      typeof stage.getBoundingClientRect === 'function'
    ) {
      const rect = stage.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const px = focal.clientX - (rect.left + rect.width / 2);
        const py = focal.clientY - (rect.top + rect.height / 2);
        const ratio = clamped / zoom;
        tx = Math.round((px - (px - tx) * ratio) * 100) / 100;
        ty = Math.round((py - (py - ty) * ratio) * 100) / 100;
      }
    }
    zoom = clamped;
    applyTransform();
  };

  const resetView = () => {
    zoom = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  };

  const startDrag = (ev: MouseEvent | PointerEvent) => {
    const btn = typeof ev.button === 'number' ? ev.button : 0;
    const isMiddle = btn === 1;
    if (!isMiddle && btn !== 0) return;
    if (!isMiddle && !spacePressed && isPanDisabled?.()) return;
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
    if (ev.ctrlKey || ev.metaKey) {
      if (!ev.deltaY) return;
      const factor = ev.deltaY < 0 ? 1.25 : 0.8;
      setZoom(zoom * factor, { clientX: ev.clientX, clientY: ev.clientY });
      return;
    }
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
    let dx = (ev.deltaX || 0) * unit;
    let dy = (ev.deltaY || 0) * unit;
    if (ev.shiftKey && dx === 0 && dy !== 0) {
      dx = dy;
      dy = 0;
    }
    tx = Math.round((tx - dx) * 100) / 100;
    ty = Math.round((ty - dy) * 100) / 100;
    applyTransform();
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (!isSpaceKey(ev)) return;
    const { editable, interactive } = isEditableOrControlTarget(ev.target);
    if (editable || interactive) return;
    ev.preventDefault?.();
    setSpacePressed(true);
  };

  const onKeyUp = (ev: KeyboardEvent) => {
    if (!isSpaceKey(ev)) return;
    setSpacePressed(false);
  };

  const onBlur = () => {
    setSpacePressed(false);
    endDrag();
  };

  const onDblClick = (ev: MouseEvent) => {
    if (isPanDisabled?.() && !spacePressed) return;
    if (zoom === 1 && tx === 0 && ty === 0) {
      setZoom(2, { clientX: ev.clientX, clientY: ev.clientY });
    } else {
      resetView();
    }
  };

  applyTransform();

  const win = doc.defaultView;
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('dblclick', onDblClick);
  stage.addEventListener('pointerdown', startDrag);
  stage.addEventListener('mousedown', startDrag);
  stage.addEventListener('pointermove', moveDrag);
  stage.addEventListener('mousemove', moveDrag);
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('mouseup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('keyup', onKeyUp);
  doc.addEventListener('pointermove', moveDrag);
  doc.addEventListener('mousemove', moveDrag);
  doc.addEventListener('pointerup', endDrag);
  doc.addEventListener('mouseup', endDrag);
  doc.addEventListener('pointercancel', endDrag);
  win?.addEventListener?.('blur', onBlur);

  return {
    setZoom,
    resetView,
    zoomIn: () => setZoom(zoom + ZOOM_STEP),
    zoomOut: () => setZoom(zoom - ZOOM_STEP),
    destroy: () => {
      setSpacePressed(false);
      endDrag();
      win?.removeEventListener?.('blur', onBlur);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('keyup', onKeyUp);
      doc.removeEventListener('pointermove', moveDrag);
      doc.removeEventListener('mousemove', moveDrag);
      doc.removeEventListener('pointerup', endDrag);
      doc.removeEventListener('mouseup', endDrag);
      doc.removeEventListener('pointercancel', endDrag);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('dblclick', onDblClick);
      stage.removeEventListener('pointerdown', startDrag);
      stage.removeEventListener('mousedown', startDrag);
      stage.removeEventListener('pointermove', moveDrag);
      stage.removeEventListener('mousemove', moveDrag);
      stage.removeEventListener('pointerup', endDrag);
      stage.removeEventListener('mouseup', endDrag);
      stage.removeEventListener('pointercancel', endDrag);
    },
  };
}

/**
 * Opens a modal image lightbox with pan/zoom controls and native `<img>` rendering.
 * Used for inline images inside Markdown documents.
 * Returns an idempotent cleanup function that closes and removes the modal.
 */
export function openImageLightbox(doc: Document, opts: LightboxOptions): () => void {
  if (!doc.body) return () => {};

  let closed = false;

  const backdrop = doc.createElement('div');
  backdrop.className = 'sb-lightbox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', opts.title || opts.alt || 'Image preview');

  const bar = doc.createElement('div');
  bar.className = 'sb-lightbox-bar';

  const titleEl = doc.createElement('span');
  titleEl.className = 'sb-lightbox-title sb-truncate';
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

  const panZoom = attachPanZoom(doc, stage, img, zoomLabel);

  controls.appendChild(createControlButton(doc, '-', 'sb-btn sb-lightbox-zoom-out', 'Zoom out', panZoom.zoomOut));
  controls.appendChild(zoomLabel);
  controls.appendChild(createControlButton(doc, '+', 'sb-btn sb-lightbox-zoom-in', 'Zoom in', panZoom.zoomIn));
  controls.appendChild(createControlButton(doc, 'Reset', 'sb-btn sb-lightbox-zoom-reset', 'Reset zoom', panZoom.resetView));

  if (opts.onOpenExternal) {
    const onOpenExternal = opts.onOpenExternal;
    controls.appendChild(
      createControlButton(
        doc,
        'Open in Native App',
        'sb-btn primary sb-open-external-btn',
        'Open in Native App',
        () => onOpenExternal()
      )
    );
  }

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      close();
    }
  };

  // A pan can start on the image and end on the dark area, which must not close the viewer.
  let press: { target: EventTarget | null; x: number; y: number } | null = null;
  const onPress = (ev: PointerEvent) => {
    press = { target: ev.target, x: ev.clientX, y: ev.clientY };
  };

  const onBackdropClick = (ev: MouseEvent) => {
    const from = press;
    press = null;
    if (from && (from.target === img || Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > CLICK_SLOP_PX)) return;
    // The dark area around the image closes. A click with no target (tests) does too.
    if (!ev || ev.target === undefined || ev.target === backdrop || ev.target === stage || ev.target === bar) {
      close();
    }
  };

  function close(): void {
    if (closed) return;
    closed = true;
    doc.removeEventListener('keydown', onKeyDown);
    backdrop.removeEventListener('pointerdown', onPress, true);
    backdrop.removeEventListener('click', onBackdropClick);
    panZoom.destroy();
    backdrop.remove();
  }

  const closeBtn = createControlButton(doc, '', 'sb-btn sb-lightbox-close', 'Close', close, 'Close (Esc)');
  closeBtn.innerHTML = iconSvg('close', 20);
  controls.appendChild(closeBtn);
  bar.appendChild(controls);

  stage.appendChild(img);
  backdrop.appendChild(bar);
  backdrop.appendChild(stage);

  doc.addEventListener('keydown', onKeyDown);
  backdrop.addEventListener('pointerdown', onPress, true);
  backdrop.addEventListener('click', onBackdropClick);

  (opts.host ?? doc.body).appendChild(backdrop);
  return close;
}

/**
 * Mounts a full-size read-only image viewer with inline zoom/pan controls,
 * native `<img>` rendering, bloat guardrail, and floating open-in-tab action.
 */
export async function mountImagePreview(
  container: HTMLElement,
  ctx: PreviewContext
): Promise<PreviewMountHandle> {
  const doc = container.ownerDocument;
  let destroyed = false;
  let reviewOn = Boolean(ctx.initialReviewMode);
  let imgEl: HTMLImageElement | null = null;
  let panZoom: PanZoomController | null = null;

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
  const sizeText = fileInfo && typeof fileInfo.size === 'number' && fileInfo.size > 0
    ? formatByteSize(fileInfo.size)
    : '';

  container.innerHTML = '';

  const root = doc.createElement('div');
  root.className = 'sb-image-preview';

  if (fileInfo && fileInfo.size > REPO_BLOAT_BYTES) {
    const bloatHtml = renderBloatGuardrailHtml(fileInfo.size);
    if (bloatHtml) {
      const bloatWrap = doc.createElement('div');
      bloatWrap.className = 'sb-bloat-banner-wrap';
      bloatWrap.innerHTML = bloatHtml;
      root.appendChild(bloatWrap);
    }
  }

  const floatingActions = doc.createElement('div');
  floatingActions.className = 'sb-viewer-floating-actions';

  if (ctx.onOpenInDefaultTab) {
    const onOpenInDefaultTab = ctx.onOpenInDefaultTab;
    floatingActions.appendChild(
      createControlButton(
        doc,
        'Open in VS Code',
        'sb-btn sb-viewer-open-tab-btn',
        'Open in VS Code',
        () => onOpenInDefaultTab(),
        'Open in default VS Code tab'
      )
    );
  } else if (ctx.onOpenExternal) {
    const onOpenExternal = ctx.onOpenExternal;
    floatingActions.appendChild(
      createControlButton(
        doc,
        'Open in Native App',
        'sb-btn sb-open-external-btn',
        'Open in Native App',
        () => onOpenExternal(),
        'Open in default app'
      )
    );
  }

  if (floatingActions.children.length > 0) {
    root.appendChild(floatingActions);
  }

  const stage = doc.createElement('div');
  stage.className = 'sb-image-stage';

  const controls = doc.createElement('div');
  controls.className = 'sb-image-controls';

  const zoomLabel = doc.createElement('span');
  zoomLabel.className = 'sb-image-zoom-label';

  const metaEl = doc.createElement('span');
  metaEl.className = 'sb-image-meta';
  if (sizeText) {
    metaEl.textContent = sizeText;
  } else {
    metaEl.hidden = true;
  }

  const onImgLoad = () => {
    if (destroyed || !imgEl) return;
    const width = imgEl.naturalWidth;
    const height = imgEl.naturalHeight;
    const dims = width > 0 && height > 0 ? `${width} × ${height}` : '';
    const nextMeta = [dims, sizeText].filter(Boolean).join(' • ');
    if (!nextMeta) return;
    metaEl.textContent = nextMeta;
    metaEl.hidden = false;
  };

  const onImgError = () => {
    if (destroyed) return;
    panZoom?.destroy();
    panZoom = null;
    controls.hidden = true;
    stage.innerHTML = '';
    const errEl = doc.createElement('div');
    errEl.className = 'sb-preview-error';
    errEl.textContent = 'Unable to load image preview.';
    stage.appendChild(errEl);
  };

  if (assetUrl) {
    // Always render via native <img> (including .svg) so embedded SVG scripts cannot execute.
    const img = doc.createElement('img');
    img.className = 'sb-image-preview-img';
    img.src = assetUrl;
    img.alt = basename;
    img.draggable = false;
    img.setAttribute('draggable', 'false');
    img.addEventListener('load', onImgLoad);
    img.addEventListener('error', onImgError);
    imgEl = img;
    stage.appendChild(img);

    const controller = attachPanZoom(doc, stage, img, zoomLabel, () => reviewOn);
    panZoom = controller;

    controls.appendChild(
      createControlButton(doc, '-', 'sb-btn sb-image-zoom-out', 'Zoom out', controller.zoomOut, 'Zoom out')
    );
    controls.appendChild(zoomLabel);
    controls.appendChild(
      createControlButton(doc, '+', 'sb-btn sb-image-zoom-in', 'Zoom in', controller.zoomIn, 'Zoom in')
    );
    controls.appendChild(
      createControlButton(doc, 'Reset', 'sb-btn sb-image-zoom-reset', 'Reset zoom', controller.resetView, 'Reset zoom (100%)')
    );
    controls.appendChild(metaEl);

    root.appendChild(stage);
    root.appendChild(controls);
  } else {
    const errEl = doc.createElement('div');
    errEl.className = 'sb-preview-error';
    errEl.textContent = 'Image preview unavailable.';
    stage.appendChild(errEl);
    root.appendChild(stage);
  }

  container.appendChild(root);

  return {
    setReviewMode(on: boolean) {
      reviewOn = on;
    },
    destroy() {
      destroyed = true;
      panZoom?.destroy();
      panZoom = null;
      if (imgEl) {
        imgEl.removeEventListener('load', onImgLoad);
        imgEl.removeEventListener('error', onImgError);
        imgEl = null;
      }
      container.innerHTML = '';
    },
  };
}
