/** Drag and drop of the column browser. The moves themselves are made by `attachFileManagement`. */
import { DRAG_TYPE, dragScrollStep, type FileManageController } from './fileManage.ts';

/** Where a drag from the columns may go. Everywhere else refuses it, so that no text is inserted. */
const TAKES_DRAG = '.sb-colb, .sb-file-browser, .sb-crumb[data-drill-drop-dir], .sb-crumb-more, .sb-crumb-menu';
/** The folders of the address bar that take a drop. */
const CRUMBS = '.sb-crumb[data-drill-drop-dir], .sb-crumb-stair[data-drill-drop-dir]';

const elementOf = (target: EventTarget | null): Element | null => {
  const node = target as Node | null;
  return node && node.nodeType !== 1 ? node.parentElement : (node as Element | null);
};

/** The folder of a row, else of its column. Null: nothing can be dropped there. */
export function columnDropAt(target: EventTarget | null): { dir: string; el: HTMLElement } | null {
  const element = elementOf(target);
  const row = element?.closest<HTMLElement>('.sb-colb-row[data-toggle-dir]');
  if (row) return { dir: row.dataset.toggleDir!, el: row };
  // The scrollbar of a column lies over it, beside it in the page.
  const column =
    element?.closest<HTMLElement>('[data-dir-children]') ??
    element?.closest('.sb-colb-bar-y')?.parentElement?.querySelector<HTMLElement>('[data-dir-children]');
  return column ? { dir: column.dataset.dirChildren!, el: column } : null;
}

export interface ColumnDrag {
  /** A drag that started here is running. */
  active(): boolean;
  /** Called by file management when a drag of its rows starts or ends. */
  change(dragging: boolean): void;
  destroy(): void;
}

export function attachColumnDrag(
  el: HTMLElement,
  cols: HTMLElement,
  opts: {
    manage(): FileManageController | null;
    /** The element around the address bar, for drops on its folders. */
    zone(): HTMLElement | null;
    ended(): void;
  }
): ColumnDrag {
  const doc = el.ownerDocument;
  let dragging = false;
  let unbind: (() => void) | null = null;

  const guard = (e: DragEvent): void => {
    if (elementOf(e.target)?.closest(TAKES_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  };

  function end(): void {
    if (!dragging) return;
    dragging = false;
    unbind?.();
    unbind = null;
    doc.removeEventListener('dragenter', guard, true);
    doc.removeEventListener('dragover', guard, true);
    doc.removeEventListener('mousemove', end);
    opts.ended();
  }

  // Near an edge the column under the pointer, and the row of columns, scroll.
  el.addEventListener(
    'dragover',
    (e) => {
      const types = Array.from(e.dataTransfer?.types ?? []);
      if (!types.includes(DRAG_TYPE) && !types.includes('Files')) return;
      const column = elementOf(e.target)?.closest<HTMLElement>('.sb-colb-col');
      if (column) column.scrollTop += dragScrollStep(e.clientY, column.getBoundingClientRect());
      const box = cols.getBoundingClientRect();
      cols.scrollLeft += dragScrollStep(e.clientX, { top: box.left, bottom: box.right });
    },
    true
  );

  return {
    active: () => dragging,
    change(next) {
      if (!next) return end();
      if (dragging) return;
      dragging = true;
      const zone = opts.zone();
      if (zone) unbind = opts.manage()?.bindZone(zone, CRUMBS) ?? null;
      doc.addEventListener('dragenter', guard, true);
      doc.addEventListener('dragover', guard, true);
      // No mouse events come during a drag: the first one means that it is over.
      doc.addEventListener('mousemove', end);
    },
    destroy: end,
  };
}
