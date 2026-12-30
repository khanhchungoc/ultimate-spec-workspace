import type { SpecBlock } from '../markdown/parser.ts';
import type { AppSession } from './appSession.ts';
import type { DocumentHistory, DocumentHistoryWindow } from './documentHistory.ts';
import { isMarkdownFile } from './fileBrowser.ts';
import { changedCell, changeEnd, setCaretAtTextOffset } from './textChange.ts';

/** Editors whose typing is in the document history. Other text fields keep the browser's own Undo. */
const EDITOR_SELECTOR = '.sb-seamless-editable, .sb-code-edit-textarea';
const REOPENABLE = new Set<SpecBlock['type']>(['paragraph', 'heading', 'list', 'blockquote', 'code', 'frontmatter', 'tagged', 'table']);

export interface EditorUndoDeps {
  docHistory: DocumentHistory;
  docEl: HTMLElement;
  /** Changes with every file load, so a slow step of an old file stops. */
  loadSeq: () => number;
  /** Reads more history from disk. Null when the host keeps all steps in memory. */
  loadWindow: (path: string, targetIndex: number) => Promise<DocumentHistoryWindow | null> | null;
  setEditingToolbar: (editing: boolean) => void;
  updateSaveUi: () => void;
  /** Makes `text` the document and renders it. */
  showText: (text: string) => void;
  getParsedBlocks: (text: string) => SpecBlock[];
  openEditor: (el: HTMLElement, blocks: SpecBlock[], idx: number, cell?: { row: number; col: number }) => Promise<void>;
}

export function createEditorUndo(session: AppSession, deps: EditorUndoDeps) {
  const { docHistory, docEl } = deps;
  let queue: Promise<void> = Promise.resolve();

  const blockEl = (id: string) => docEl.querySelector(`[data-block-id="${CSS.escape(id)}"]`) as HTMLElement | null;
  const editableIn = (el: HTMLElement | null) =>
    el?.matches(EDITOR_SELECTOR) ? el : ((el?.querySelector(EDITOR_SELECTOR) as HTMLElement | null) ?? null);
  const visibleText = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\u00a0/g, ' ');

  /** Index of the block where the change from `other` to `text` ends. */
  function changedBlock(other: string, text: string): { blocks: SpecBlock[]; idx: number } {
    const line = text.slice(0, changeEnd(other, text)).split('\n').length;
    const blocks = deps.getParsedBlocks(text);
    let idx = -1;
    blocks.forEach((b, i) => {
      if (b.startLine <= line) idx = i;
    });
    // A table's freeze setting is the comment line above it: that change belongs to the table.
    if (blocks[idx]?.type === 'htmlComment' && blocks[idx + 1]?.type === 'table') idx += 1;
    return { blocks, idx };
  }

  /** Shows the new text and, if the user was editing, opens the editor at the place of the change. */
  async function show(text: string, editing: HTMLElement | null) {
    const previous = session.currentText;
    const was = changedBlock(text, previous);
    const oldBlock = was.blocks[was.idx];
    const oldEl = oldBlock ? blockEl(oldBlock.id) : null;
    const oldVisible = visibleText(editableIn(oldEl) ?? oldEl?.firstElementChild);
    deps.showText(text);
    if (!editing) return;
    const { blocks, idx } = changedBlock(previous, text);
    const block = blocks[idx];
    const el = block ? blockEl(block.id) : null;
    if (!block || !el || !REOPENABLE.has(block.type)) return;
    const cell =
      block.type === 'table' && block.table && oldBlock?.table ? changedCell(oldBlock.table, block.table) : null;
    await deps.openEditor(el, blocks, idx, cell ?? undefined);
    requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }));
    if (cell) {
      const cellEl = el.querySelector<HTMLElement>(`.sb-cell-editable[data-row="${cell.row}"][data-col="${cell.col}"]`);
      const textOf = (t: SpecBlock['table']) => (cell.row < 0 ? t!.headers : (t!.rows[cell.row] ?? []))[cell.col] ?? '';
      if (cellEl) setCaretAtTextOffset(cellEl, changeEnd(textOf(oldBlock!.table), textOf(block.table)));
      return;
    }
    const target = editableIn(el);
    if (!target) return;
    if (target instanceof HTMLTextAreaElement) {
      const offset = changeEnd(oldBlock?.value ?? '', target.value);
      target.setSelectionRange(offset, offset);
      return;
    }
    const newVisible = visibleText(target);
    // Only the format changed: the editor's own caret place (the end) stays.
    if (newVisible !== oldVisible) setCaretAtTextOffset(target, changeEnd(oldVisible, newVisible));
  }

  /** Closes the editor without keeping or reverting its text. */
  function closeEditor() {
    const editor = session.activeEditor;
    if (!editor) return;
    session.activeEditor = null;
    session.editingBlockId = null;
    session.activeEditorDirty = false;
    deps.setEditingToolbar(false);
    delete editor.el.dataset.reuseKey;
    const release = editor.handle.detach ?? editor.handle.release ?? editor.handle.cancel;
    release();
  }

  function step(direction: 'undo' | 'redo') {
    queue = queue
      .catch(() => {})
      .then(async () => {
        const path = session.activePath;
        if (!path || !isMarkdownFile(path)) return;
        const editing = session.activeEditor && docEl.contains(session.activeEditor.el) ? session.activeEditor.el : null;
        // A table view without live history (spotlight, Gherkin) keeps its cells: they join the history first.
        if (session.activeEditor?.handle.stepCell && session.activeEditorDirty) {
          if (direction === 'redo') return;
          session.activeEditor.handle.commit();
        }
        const seq = deps.loadSeq();
        const stale = () => seq !== deps.loadSeq() || session.activePath !== path;
        if (!(direction === 'undo' ? docHistory.canUndo() : docHistory.canRedo())) {
          deps.updateSaveUi();
          return;
        }
        closeEditor();
        let text = direction === 'undo' ? docHistory.undo() : docHistory.redo();
        if (text === null) {
          const targetIndex = docHistory.globalIndex() + (direction === 'undo' ? -1 : 1);
          const win = await deps.loadWindow(path, targetIndex);
          if (stale()) return;
          text = docHistory.applyWindow(win) ? docHistory.current() : null;
        }
        if (text === null) {
          deps.updateSaveUi();
          return;
        }
        await show(text, editing);
      });
  }

  function inEditor(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return Boolean(el && session.activeEditor?.el.contains(el) && el.closest?.(`${EDITOR_SELECTOR}, .sb-cell-editable`));
  }

  /** Takes the step when `target` is in the open editor. False leaves the field to the caller. */
  function stepInEditor(target: EventTarget | null, direction: 'undo' | 'redo'): boolean {
    const editor = session.activeEditor;
    const el = target as HTMLElement | null;
    if (editor?.handle.stepCell && el && editor.el.contains(el) && !el.closest('input, textarea')) {
      if (!editor.handle.stepCell(direction)) step(direction);
      return true;
    }
    if (!inEditor(target)) return false;
    step(direction);
    return true;
  }

  // Undo from a menu (not from the keys) arrives as an input event.
  document.addEventListener('beforeinput', (e) => {
    const type = (e as InputEvent).inputType;
    if (type !== 'historyUndo' && type !== 'historyRedo') return;
    if (stepInEditor(e.target, type === 'historyUndo' ? 'undo' : 'redo')) e.preventDefault();
  });

  /** Handles Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y. False for every other key. */
  function handleKey(e: KeyboardEvent): boolean {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !(key === 'z' || (key === 'y' && !e.shiftKey))) return false;
    const direction = key === 'y' || e.shiftKey ? 'redo' : 'undo';
    const isEditingText = Boolean((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]'));
    const cleanEditor = Boolean(
      session.activeEditor &&
        !session.activeEditorDirty &&
        (direction === 'redo' ? docHistory.canRedo() : docHistory.canUndo())
    );
    if (stepInEditor(e.target, direction)) {
      e.preventDefault();
    } else if (!isEditingText || cleanEditor) {
      e.preventDefault();
      step(direction);
    }
    // Elsewhere the field keeps its native undo/redo. Either way VS Code must not take the shortcut.
    e.stopPropagation();
    return true;
  }

  return { step, handleKey };
}
