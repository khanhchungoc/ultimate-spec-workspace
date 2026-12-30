/** Moves the borders between the columns of the list on the spec board, by pointer or by arrow keys. */

/** The least widths: the first column holds the names. */
const MIN_FIRST = 160;
const MIN = 64;
const KEY_STEP = 16;

/**
 * Moves the border left of column `at` by `dx`. The columns on the side that shrinks give their room one after
 * the other, nearest first, so the table keeps its width.
 */
export function moveBorder(widths: readonly number[], at: number, dx: number): number[] {
  const next = [...widths];
  const step = dx > 0 ? 1 : -1;
  const gains = dx > 0 ? at - 1 : at;
  let need = Math.abs(dx);
  for (let i = dx > 0 ? at : at - 1; i >= 0 && i < next.length && need > 0; i += step) {
    const give = Math.min(need, Math.max(0, next[i] - (i === 0 ? MIN_FIRST : MIN)));
    next[i] -= give;
    next[gains] += give;
    need -= give;
  }
  return next;
}

/** `done` gets the widths of all columns after the first, or undefined after a double click. */
export function attachColumnResize(container: HTMLElement, done: (widths: number[] | undefined) => void): { destroy(): void } {
  let drag: { table: HTMLElement; edge: HTMLElement; id: number; x: number; at: number; start: number[]; now: number[] } | null = null;

  const edgeOf = (event: Event): HTMLElement | null => (event.target as Element).closest?.<HTMLElement>('.sb-bp-edge') ?? null;
  const measure = (edge: HTMLElement) => {
    const table = edge.closest('table')!;
    const heads = [...table.querySelectorAll<HTMLElement>('thead th')];
    const at = heads.indexOf(edge.closest('th')!);
    // A hidden column has no width and takes no part.
    return { table, at, start: heads.map((head) => head.offsetWidth).filter((width) => width > 0) };
  };
  const show = (table: HTMLElement, widths: readonly number[]): void => {
    table.classList.add('is-resized');
    widths.slice(1).forEach((width, i) => table.style.setProperty(`--sb-bp-w${i + 1}`, `${Math.round(width)}px`));
  };

  const onDown = (event: PointerEvent): void => {
    const edge = edgeOf(event);
    if (!edge || event.button !== 0) return;
    event.preventDefault();
    const { table, at, start } = measure(edge);
    drag = { table, edge, id: event.pointerId, x: event.clientX, at, start, now: start };
    edge.classList.add('is-dragging');
    edge.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.now = moveBorder(drag.start, drag.at, event.clientX - drag.x);
    show(drag.table, drag.now);
  };
  const onEnd = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.id) return;
    const { edge, start, now } = drag;
    drag = null;
    edge.classList.remove('is-dragging');
    if (now !== start) done(now.slice(1));
  };
  const onDouble = (event: Event): void => {
    if (edgeOf(event)) done(undefined);
  };
  const onKey = (event: KeyboardEvent): void => {
    const edge = edgeOf(event);
    if (!edge || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const name = edge.getAttribute('data-bp-col-edge');
    const { at, start } = measure(edge);
    done(moveBorder(start, at, event.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP).slice(1));
    // The list was drawn again.
    container.querySelector<HTMLElement>(`[data-bp-col-edge="${name}"]`)?.focus();
  };

  container.addEventListener('pointerdown', onDown);
  container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerup', onEnd);
  container.addEventListener('pointercancel', onEnd);
  container.addEventListener('dblclick', onDouble);
  container.addEventListener('keydown', onKey);
  return {
    destroy() {
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onEnd);
      container.removeEventListener('pointercancel', onEnd);
      container.removeEventListener('dblclick', onDouble);
      container.removeEventListener('keydown', onKey);
    },
  };
}
