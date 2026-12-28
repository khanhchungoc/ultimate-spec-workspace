/** Overlay scrollbars of the column browser: one along the bottom of the columns, one in each column. */
import { attachOverlayScrollbar, type OverlayScrollbarHandle } from './overlayScrollbar.ts';

/** The thickness of a bar, as in the CSS. */
const BAR = 10;

export interface ColumnScrollbars {
  /** The columns were drawn again. */
  draw(): void;
  destroy(): void;
}

/** Converts a wheel delta to CSS pixels for the given viewport span. */
export function wheelDeltaPx(delta: number, deltaMode: number, page: number): number {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * page;
  return delta;
}

export function attachColumnScrollbars(view: HTMLElement, cols: HTMLElement): ColumnScrollbars {
  const doc = view.ownerDocument;

  function track(axis: 'x' | 'y', scroller: HTMLElement): { trackEl: HTMLElement; thumbEl: HTMLElement } {
    const trackEl = doc.createElement('div');
    trackEl.className = `sb-tree-scrollbar sb-overlay-scrollbar sb-colb-bar-${axis}`;
    trackEl.setAttribute('aria-hidden', 'true');
    trackEl.hidden = true;
    const thumbEl = doc.createElement('div');
    thumbEl.className = 'sb-tree-scrollbar-thumb sb-overlay-scrollbar-thumb';
    trackEl.appendChild(thumbEl);
    // A right press must not open the menu of the column.
    trackEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    // The thumb lies beside its scroller, so the wheel over it would not reach it.
    trackEl.addEventListener(
      'wheel',
      (e) => {
        if (axis === 'y') scroller.scrollTop += wheelDeltaPx(e.deltaY, e.deltaMode, scroller.clientHeight);
        else scroller.scrollLeft += wheelDeltaPx(e.deltaX || e.deltaY, e.deltaMode, scroller.clientWidth);
      },
      { passive: true }
    );
    return { trackEl, thumbEl };
  }

  const bottom = track('x', cols);
  view.appendChild(bottom.trackEl);
  const across = attachOverlayScrollbar({ scroller: cols, axis: 'x', ...bottom });
  let down: OverlayScrollbarHandle[] = [];

  // Shift + vertical wheel scrolls the columns horizontally when the browser does not remap deltaY.
  const onColsWheel = (e: WheelEvent): void => {
    if (e.ctrlKey || e.metaKey || !e.shiftKey || e.deltaX !== 0 || e.deltaY === 0) return;
    if (cols.scrollWidth <= cols.clientWidth) return;
    cols.scrollLeft += wheelDeltaPx(e.deltaY, e.deltaMode, cols.clientWidth);
    e.preventDefault();
  };
  cols.addEventListener('wheel', onColsWheel, { passive: false });

  function sync(): void {
    across.sync();
    // A column bar ends above the bottom one.
    view.classList.toggle('has-x', !bottom.trackEl.hidden);
    for (const bar of down) bar.sync();
  }

  // The size of the columns area and the width of each column.
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;

  function release(): void {
    observer?.disconnect();
    for (const bar of down) bar.destroy();
    down = [];
  }

  return {
    draw() {
      release();
      observer?.observe(cols);
      for (const wrap of cols.querySelectorAll<HTMLElement>('.sb-colb-wrap')) {
        const column = wrap.querySelector<HTMLElement>('.sb-colb-col')!;
        const side = track('y', column);
        wrap.appendChild(side.trackEl);
        down.push(
          attachOverlayScrollbar({
            scroller: column,
            ...side,
            trackLength: () => column.clientHeight - (view.classList.contains('has-x') ? BAR : 0),
          })
        );
        observer?.observe(wrap);
      }
      sync();
    },
    destroy() {
      cols.removeEventListener('wheel', onColsWheel);
      release();
      across.destroy();
    },
  };
}
