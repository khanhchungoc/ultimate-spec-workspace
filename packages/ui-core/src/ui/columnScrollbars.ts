/** Overlay scrollbars of the column browser: one along the bottom of the columns, one in each column. */
import { attachOverlayScrollbar, type OverlayScrollbarHandle } from './overlayScrollbar.ts';

/** The thickness of a bar, as in the CSS. */
const BAR = 10;

export interface ColumnScrollbars {
  /** The columns were drawn again. */
  draw(): void;
  destroy(): void;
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
        if (axis === 'y') scroller.scrollTop += e.deltaY;
        else scroller.scrollLeft += e.deltaX;
      },
      { passive: true }
    );
    return { trackEl, thumbEl };
  }

  const bottom = track('x', cols);
  view.appendChild(bottom.trackEl);
  const across = attachOverlayScrollbar({ scroller: cols, axis: 'x', ...bottom });
  let down: OverlayScrollbarHandle[] = [];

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
      release();
      across.destroy();
    },
  };
}
