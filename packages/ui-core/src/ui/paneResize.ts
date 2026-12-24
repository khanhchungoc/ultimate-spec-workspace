/** Height drag and arrow keys for a pane at the bottom of the file list. */
export const PANE_MIN_HEIGHT = 110;
const KEY_STEP = 24;

/** The pane and the list above it both keep at least the minimum, or half of a small space. */
export function paneLimits(available: number): { min: number; max: number } {
  const min = Math.min(PANE_MIN_HEIGHT, Math.floor(available / 2));
  return { min, max: Math.max(min, available - min) };
}

export const clampPaneHeight = (height: number, available: number): number => {
  const { min, max } = paneLimits(available);
  return Math.round(Math.max(min, Math.min(max, height)));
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
  }
): void {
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
    opts.set(clampPaneHeight(drag.startH + (drag.startY - e.clientY), drag.avail), drag.avail);
  });
  bar.addEventListener('pointerup', (e) => stop(e.pointerId));
  bar.addEventListener('pointercancel', (e) => stop(e.pointerId));
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const avail = opts.available();
    if (avail <= 0) return;
    e.preventDefault();
    opts.set(clampPaneHeight(opts.current() + (e.key === 'ArrowUp' ? KEY_STEP : -KEY_STEP), avail), avail);
    opts.done();
  });
}
