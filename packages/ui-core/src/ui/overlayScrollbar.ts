export interface OverlayThumbGeometry {
  visible: boolean;
  height: number;
  top: number;
}

export interface OverlayScrollbarTrackRect {
  top: number;
  right?: number;
  bottom?: number;
  height?: number;
}

export interface OverlayScrollbarOptions {
  scroller: HTMLElement | Window;
  /** 'x': a horizontal bar of an element. Default 'y'. */
  axis?: 'x' | 'y';
  /** The length of a track that is shorter than the view. */
  trackLength?: () => number;
  trackEl: HTMLElement;
  thumbEl: HTMLElement;
  minThumbPx?: number;
  flashMs?: number;
  topOffsetPx?: () => number;
  trackRect?: () => OverlayScrollbarTrackRect | null;
  observeTargets?: HTMLElement[];
}

export interface OverlayScrollbarHandle {
  sync(): void;
  flash(): void;
  destroy(): void;
}

export function computeOverlayThumb(
  viewH: number,
  contentH: number,
  scrollTop: number,
  trackH?: number,
  minThumbPx = 24
): OverlayThumbGeometry {
  const effectiveTrackH = trackH ?? viewH;
  if (
    !(viewH > 0) ||
    !(effectiveTrackH > 0) ||
    !Number.isFinite(contentH) ||
    contentH <= viewH + 1
  ) {
    return { visible: false, height: 0, top: 0 };
  }
  const height = Math.min(
    effectiveTrackH,
    Math.max(minThumbPx, Math.round((viewH / contentH) * effectiveTrackH))
  );
  const maxScroll = Math.max(1, contentH - viewH);
  const maxTop = Math.max(0, effectiveTrackH - height);
  const clampedScroll = Math.max(0, Math.min(maxScroll, scrollTop));
  const top = Math.round((clampedScroll / maxScroll) * maxTop);
  return { visible: true, height, top };
}

function isWindowScroller(scroller: HTMLElement | Window): scroller is Window {
  if (typeof Window !== 'undefined' && scroller instanceof Window) return true;
  return !('nodeType' in scroller) && !('clientHeight' in scroller);
}

export function attachOverlayScrollbar(options: OverlayScrollbarOptions): OverlayScrollbarHandle {
  const {
    scroller,
    trackEl,
    thumbEl,
    minThumbPx = 24,
    flashMs = 800,
    topOffsetPx,
    trackRect,
    observeTargets,
    trackLength,
  } = options;
  const horizontal = options.axis === 'x';

  const isWin = isWindowScroller(scroller);
  const doc = isWin
    ? (scroller.document ?? trackEl.ownerDocument)
    : (scroller.ownerDocument ?? trackEl.ownerDocument);
  const win: Window | null = isWin
    ? scroller
    : (doc?.defaultView ?? (typeof window !== 'undefined' ? window : null));

  let destroyed = false;
  let scrollHideTimer: ReturnType<typeof setTimeout> | null = null;
  let draggingThumb = false;
  let dragStartPointer = 0;
  let dragStartScrollTop = 0;

  function readMetrics(): { viewH: number; contentH: number; scrollTop: number } {
    if (isWin) {
      const docEl = doc?.documentElement;
      const w = scroller as Window;
      const viewH = docEl?.clientHeight || w.innerHeight || 0;
      const contentH = docEl?.scrollHeight || 0;
      const scrollTop = w.scrollY ?? docEl?.scrollTop ?? 0;
      return { viewH, contentH, scrollTop };
    }
    const el = scroller as HTMLElement;
    if (horizontal) return { viewH: el.clientWidth, contentH: el.scrollWidth, scrollTop: el.scrollLeft };
    return {
      viewH: el.clientHeight,
      contentH: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
  }

  function writeScrollTop(nextScrollTop: number): void {
    if (isWin) {
      const w = scroller as Window;
      w.scrollTo(w.scrollX ?? 0, nextScrollTop);
    } else if (horizontal) {
      (scroller as HTMLElement).scrollLeft = nextScrollTop;
    } else {
      (scroller as HTMLElement).scrollTop = nextScrollTop;
    }
  }

  function resolveTrackHeight(viewH: number): number {
    if (trackRect) {
      const r = trackRect();
      if (r) {
        const top = Math.max(0, Math.round(r.top));
        const trackH =
          r.height !== undefined
            ? Math.max(0, Math.round(r.height))
            : r.bottom !== undefined
              ? Math.max(0, Math.round(r.bottom - top))
              : Math.max(0, viewH);
        trackEl.style.top = `${top}px`;
        trackEl.style.height = `${trackH}px`;
        trackEl.style.bottom = 'auto';
        if (r.right !== undefined) {
          const winW = win?.innerWidth || doc?.documentElement?.clientWidth || 0;
          if (winW > 0) {
            trackEl.style.right = `${Math.max(0, Math.round(winW - r.right))}px`;
          }
        }
        return trackH;
      }
    }
    if (topOffsetPx) {
      const topOffset = Math.max(0, Math.round(topOffsetPx()));
      trackEl.style.top = `${topOffset}px`;
      return Math.max(0, viewH - topOffset);
    }
    return trackLength ? Math.max(0, trackLength()) : viewH;
  }

  function clearFlashTimer(): void {
    if (scrollHideTimer !== null) {
      clearTimeout(scrollHideTimer);
      scrollHideTimer = null;
    }
  }

  function sync(): void {
    if (destroyed) return;
    const { viewH, contentH, scrollTop } = readMetrics();
    const trackH = resolveTrackHeight(viewH);
    const geom = computeOverlayThumb(viewH, contentH, scrollTop, trackH, minThumbPx);
    if (!geom.visible) {
      trackEl.hidden = true;
      clearFlashTimer();
      trackEl.classList.remove('is-scrolling');
      return;
    }
    trackEl.hidden = false;
    thumbEl.style[horizontal ? 'width' : 'height'] = `${geom.height}px`;
    thumbEl.style.transform = `${horizontal ? 'translateX' : 'translateY'}(${geom.top}px)`;
  }

  function flash(): void {
    if (destroyed) return;
    sync();
    if (trackEl.hidden) return;
    trackEl.classList.add('is-scrolling');
    clearFlashTimer();
    scrollHideTimer = setTimeout(() => {
      scrollHideTimer = null;
      if (!destroyed) trackEl.classList.remove('is-scrolling');
    }, flashMs);
  }

  const onPointerDown = (e: PointerEvent) => {
    if (destroyed || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    draggingThumb = true;
    dragStartPointer = horizontal ? e.clientX : e.clientY;
    dragStartScrollTop = readMetrics().scrollTop;
    trackEl.classList.add('is-dragging');
    thumbEl.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (destroyed || !draggingThumb) return;
    const { viewH, contentH } = readMetrics();
    const trackH = resolveTrackHeight(viewH);
    const geom = computeOverlayThumb(viewH, contentH, 0, trackH, minThumbPx);
    if (!geom.visible) return;
    const maxTop = Math.max(1, trackH - geom.height);
    const maxScroll = Math.max(0, contentH - viewH);
    const delta = (horizontal ? e.clientX : e.clientY) - dragStartPointer;
    const nextScrollTop = Math.max(
      0,
      Math.min(maxScroll, dragStartScrollTop + (delta / maxTop) * maxScroll)
    );
    writeScrollTop(nextScrollTop);
    sync();
  };

  const endThumbDrag = (e: PointerEvent) => {
    if (!draggingThumb) return;
    draggingThumb = false;
    trackEl.classList.remove('is-dragging');
    thumbEl.releasePointerCapture?.(e.pointerId);
  };

  const onScroll = () => {
    flash();
  };

  const onResize = () => {
    sync();
  };

  thumbEl.addEventListener('pointerdown', onPointerDown as EventListener);
  thumbEl.addEventListener('pointermove', onPointerMove as EventListener);
  thumbEl.addEventListener('pointerup', endThumbDrag as EventListener);
  thumbEl.addEventListener('pointercancel', endThumbDrag as EventListener);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  win?.addEventListener('resize', onResize, { passive: true });

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    const targets = new Set<HTMLElement>(observeTargets ?? []);
    if (!isWin) targets.add(scroller as HTMLElement);
    if (targets.size > 0) {
      ro = new ResizeObserver(() => sync());
      for (const target of targets) ro.observe(target);
    }
  }

  sync();

  return {
    sync,
    flash,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      draggingThumb = false;
      clearFlashTimer();
      trackEl.classList.remove('is-scrolling', 'is-dragging');
      thumbEl.removeEventListener('pointerdown', onPointerDown as EventListener);
      thumbEl.removeEventListener('pointermove', onPointerMove as EventListener);
      thumbEl.removeEventListener('pointerup', endThumbDrag as EventListener);
      thumbEl.removeEventListener('pointercancel', endThumbDrag as EventListener);
      scroller.removeEventListener('scroll', onScroll);
      win?.removeEventListener('resize', onResize);
      ro?.disconnect();
      ro = null;
    },
  };
}
