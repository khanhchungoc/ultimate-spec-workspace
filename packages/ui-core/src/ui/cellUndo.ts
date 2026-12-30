import { createDocumentHistory, historyMetaForInput, type HistoryPushOptions } from './documentHistory.ts';
import { changeEnd, setCaretAtTextOffset } from './textChange.ts';

/** Undo and Redo of the typing in the table cell that is being edited. The same step rules as the document. */
export function createCellUndo() {
  const history = createDocumentHistory();
  return {
    start(cell: HTMLElement) {
      history.reset(cell.innerHTML);
    },
    record(cell: HTMLElement, meta: HistoryPushOptions | Event) {
      history.push(cell.innerHTML, meta instanceof Event ? historyMetaForInput(meta) : meta);
    },
    /** False when the cell has no step left in this direction. */
    step(cell: HTMLElement, direction: 'undo' | 'redo'): boolean {
      const html = direction === 'undo' ? history.undo() : history.redo();
      if (html === null) return false;
      const before = cell.textContent ?? '';
      cell.innerHTML = html;
      setCaretAtTextOffset(cell, changeEnd(before, cell.textContent ?? ''));
      return true;
    },
  };
}
