import type { StorageAdapter } from '../adapter.ts';
import type { DiagramCreationUi } from '../diagrams/diagramEmbed.ts';
import type { DiagramMountHandle } from '../diagrams/diagramRouter.ts';
import {
  insertDiagramFenceAtLine,
  type DiagramCreatorChoice,
} from '../diagrams/diagramStarters.ts';
import { parseSpecBlocks, replaceFencedBlockContent, type SpecBlock } from '../markdown/parser.ts';
import type { AppSession } from './appSession.ts';
import { showConfirmDialog } from './confirmDialog.ts';

export interface DiagramCreatorDeps {
  adapter: StorageAdapter;
  rootEl: HTMLElement;
  docEl: HTMLElement;
  getScrollPos: () => { windowY: number; docTop: number };
  restoreScrollPos: (pos: { windowY: number; docTop: number }) => void;
  closeOrCommitActiveEditor: () => void;
  applyDocumentMutation: (nextText: string) => void;
  guardedSave: (path: string, text: string) => Promise<boolean>;
  recomputeDiffs: () => void;
  updateSaveUi: () => void;
  updateRightPanelMetadata: () => void;
  refreshActiveFileMetadata: (path: string) => Promise<void> | void;
  renderDocument: () => void;
  openBlockEditor: (blockEl: HTMLElement, blocks: SpecBlock[], blockIdx: number) => Promise<void> | void;
  flashStatus: (msg: string) => void;
}

interface ActiveCreationSession {
  filePath: string;
  preInsertText: string;
  scrollPos: { windowY: number; docTop: number };
  startLine: number;
  endLine: number;
  hasSaved: boolean;
  busy: boolean;
  confirming: boolean;
  enteredEdit: boolean;
  block: SpecBlock | null;
  handle: DiagramMountHandle | null;
}

export interface DiagramCreator {
  startAddDiagram: (afterLine: number, choice: DiagramCreatorChoice) => void;
  isCreatingBlock: (block: SpecBlock) => boolean;
  isActiveHandle: (handle: DiagramMountHandle) => boolean;
  takePooledEntry: <T extends { handle: DiagramMountHandle }>(pool: Map<string, T[]>) => T | undefined;
  onBlockMounted: (block: SpecBlock, handle: DiagramMountHandle) => void;
  buildMermaidSaveHandler: (block: SpecBlock) => (nextMermaid: string) => Promise<void> | void;
  reset: () => void;
}

export function createDiagramCreator(session: AppSession, deps: DiagramCreatorDeps): DiagramCreator {
  let active: ActiveCreationSession | null = null;

  const restorePreInsert = (creation: ActiveCreationSession) => {
    const { preInsertText, scrollPos } = creation;
    active = null;
    creation.handle?.exitEdit?.();
    if (session.activePath === creation.filePath) {
      deps.applyDocumentMutation(preInsertText);
      deps.recomputeDiffs();
      deps.updateSaveUi();
      deps.renderDocument();
      deps.restoreScrollPos(scrollPos);
    }
  };

  const finishKeepingDiagram = (creation: ActiveCreationSession) => {
    active = null;
    creation.handle?.exitEdit?.();
    if (session.activePath === creation.filePath) {
      deps.recomputeDiffs();
      deps.updateSaveUi();
      deps.renderDocument();
    }
  };

  const completeCreation = async (creation: ActiveCreationSession) => {
    if (active !== creation || creation.busy || creation.confirming) return;
    const handle = creation.handle;
    if (!handle) {
      finishKeepingDiagram(creation);
      return;
    }
    if (handle.isDirty()) {
      creation.busy = true;
      handle.setCreationBusy?.(true);
      const ok = await handle.requestSave().catch(() => false);
      if (active !== creation) return;
      creation.busy = false;
      handle.setCreationBusy?.(false);
      if (!ok) {
        deps.flashStatus('Could not save diagram');
        return;
      }
      finishKeepingDiagram(creation);
      return;
    }
    if (creation.hasSaved) {
      finishKeepingDiagram(creation);
      return;
    }
    restorePreInsert(creation);
  };

  const cancelCreation = async (creation: ActiveCreationSession, confirmIfDirty: boolean) => {
    if (active !== creation || creation.busy || creation.confirming) return;
    const handle = creation.handle;
    if (confirmIfDirty && handle && (handle.isDirty() || creation.hasSaved)) {
      creation.confirming = true;
      const choice = await showConfirmDialog(deps.rootEl, {
        title: 'Discard diagram?',
        message: 'Your changes to this new diagram will be removed.',
        buttons: [{ id: 'discard', label: 'Discard', primary: true, danger: true }],
      });
      creation.confirming = false;
      if (choice !== 'discard' || active !== creation) return;
    }
    restorePreInsert(creation);
  };

  const buildCreationUi = (creation: ActiveCreationSession): DiagramCreationUi => ({
    onDone: () => completeCreation(creation),
    onCancel: () => cancelCreation(creation, false),
    onEscape: () => cancelCreation(creation, true),
  });

  return {
    startAddDiagram(afterLine: number, choice: DiagramCreatorChoice) {
      if (!session.activePath) return;
      if (deps.adapter.capabilities.readOnly) {
        deps.flashStatus('Read-only mode');
        return;
      }
      const targetPath = session.activePath;
      deps.closeOrCommitActiveEditor();
      const preInsertText = session.currentText;
      const scrollPos = deps.getScrollPos();
      const inserted = insertDiagramFenceAtLine(preInsertText, afterLine, choice);

      if (choice === 'other-mermaid') {
        active = null;
        deps.applyDocumentMutation(inserted.text);
        deps.recomputeDiffs();
        deps.updateSaveUi();
        deps.renderDocument();
        const blocks = parseSpecBlocks(session.currentText);
        const idx = blocks.findIndex(
          (b) => b.type === 'diagram' && b.startLine >= inserted.startLine
        );
        if (idx >= 0) {
          const blockEl = deps.docEl.querySelector(
            `[data-block-id="${CSS.escape(blocks[idx].id)}"]`
          ) as HTMLElement | null;
          if (blockEl) {
            void deps.openBlockEditor(blockEl, blocks, idx);
          }
        }
        return;
      }

      active = {
        filePath: targetPath,
        preInsertText,
        scrollPos,
        startLine: inserted.startLine,
        endLine: inserted.endLine,
        hasSaved: false,
        busy: false,
        confirming: false,
        enteredEdit: false,
        block: null,
        handle: null,
      };
      deps.applyDocumentMutation(inserted.text);
      deps.recomputeDiffs();
      deps.updateSaveUi();
      deps.renderDocument();
    },

    isCreatingBlock(block: SpecBlock): boolean {
      return Boolean(
        active &&
          active.filePath === session.activePath &&
          block.type === 'diagram' &&
          block.diagram?.source === 'fence' &&
          block.startLine === active.startLine &&
          block.endLine === active.endLine
      );
    },

    isActiveHandle(handle: DiagramMountHandle): boolean {
      return Boolean(active && active.handle === handle);
    },

    takePooledEntry<T extends { handle: DiagramMountHandle }>(pool: Map<string, T[]>): T | undefined {
      if (!active?.handle) return undefined;
      for (const list of pool.values()) {
        const idx = list.findIndex((entry) => entry.handle === active?.handle);
        if (idx >= 0) return list.splice(idx, 1)[0];
      }
      return undefined;
    },

    onBlockMounted(block: SpecBlock, handle: DiagramMountHandle) {
      if (!active || active.filePath !== session.activePath || block.startLine !== active.startLine) return;
      active.block = block;
      active.handle = handle;
      if (!active.enteredEdit) {
        active.enteredEdit = true;
        handle.enterEdit?.(buildCreationUi(active));
      }
    },

    buildMermaidSaveHandler(block: SpecBlock) {
      return (nextMermaid: string) => {
        if (block.diagram?.source === 'embed' && block.diagramPath) {
          return deps.adapter.saveHtmlDiagram(session.activePath, block.diagramPath, nextMermaid);
        }
        if (block.diagram?.source === 'fence') {
          const { text: updated, endLine: nextEndLine } = replaceFencedBlockContent(
            session.currentText,
            block.startLine,
            block.endLine,
            nextMermaid
          );
          block.endLine = nextEndLine;
          if (active && active.filePath === session.activePath && active.startLine === block.startLine) {
            active.endLine = nextEndLine;
          }
          deps.applyDocumentMutation(updated);
          deps.updateSaveUi();
          deps.updateRightPanelMetadata();
          const path = session.activePath;
          return deps.guardedSave(path, updated).then((ok) => {
            if (!ok) throw new Error('The spec was not saved');
            if (session.activePath !== path) return;
            if (active && active.filePath === path && active.startLine === block.startLine) {
              active.hasSaved = true;
            }
            session.savedText = updated;
            session.lastReviewedText = updated;
            session.isDirty = session.currentText !== session.savedText;
            deps.updateSaveUi();
            void deps.refreshActiveFileMetadata(path);
          });
        }
      };
    },

    reset() {
      if (!active) return;
      const cur = active;
      active = null;
      cur.handle?.exitEdit?.();
    },
  };
}
