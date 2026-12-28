/** Height drag and arrow keys for a pane at the bottom of the file list. */
export const PANE_MIN_HEIGHT = 110;
const KEY_STEP = 24;

/** A list lower than this would show a part of a row only. Below `KEY_STEP`, so the arrow keys can leave. */
const SNAP = 22;

/**
 * The pane and the list above it both keep at least the minimum, or half of a small space. A pane with its
 * own `listMin` leaves only that much to the list.
 */
export function paneLimits(available: number, listMin?: number): { min: number; max: number } {
  const min = Math.min(PANE_MIN_HEIGHT, Math.floor(available / 2));
  return { min, max: Math.max(min, available - (listMin ?? min)) };
}

export const clampPaneHeight = (height: number, available: number, listMin?: number): number => {
  const { min, max } = paneLimits(available, listMin);
  const clamped = Math.round(Math.max(min, Math.min(max, height)));
  return listMin !== undefined && max - clamped < SNAP ? max : clamped;
};

export function attachPaneResize(
  bar: HTMLElement,
  pane: HTMLElement,
  opts: {
    /** Room for the pane and the list above it. */
    available(): number;
    /** The pane's height now. */
    current(): number;
    set(height: number, available: number): void;
    /** A drag or a key press ended: save. */
    done(): void;
    enabled?(): boolean;
    /** The least height of the list above, if not the pane's own minimum. */
    listMin?(): number;
    /** The bar is the lower edge of the pane: down makes it higher. */
    bottomEdge?: boolean;
  }
): void {
  const up = opts.bottomEdge ? -1 : 1;
  let drag: { id: number; startY: number; startH: number; avail: number } | null = null;
  const stop = (pointerId: number) => {
    if (!drag) return;
    drag = null;
    pane.classList.remove('is-resizing');
    try {
      bar.releasePointerCapture(pointerId);
    } catch {
      /* already released */
    }
    opts.done();
  };
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || opts.enabled?.() === false) return;
    const avail = opts.available();
    if (avail <= 0) return;
    e.preventDefault();
    drag = { id: e.pointerId, startY: e.clientY, startH: opts.current(), avail };
    pane.classList.add('is-resizing');
    try {
      bar.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer in tests */
    }
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    opts.set(clampPaneHeight(drag.startH + up * (drag.startY - e.clientY), drag.avail, opts.listMin?.()), drag.avail);
  });
  bar.addEventListener('pointerup', (e) => stop(e.pointerId));
  bar.addEventListener('pointercancel', (e) => stop(e.pointerId));
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (opts.enabled?.() === false) return;
    const avail = opts.available();
    if (avail <= 0) return;
    e.preventDefault();
    opts.set(clampPaneHeight(opts.current() + up * (e.key === 'ArrowUp' ? KEY_STEP : -KEY_STEP), avail, opts.listMin?.()), avail);
    opts.done();
  });
}
