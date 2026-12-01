import type { FileTreeNode, StorageAdapter, UserSettings } from '../adapter.ts';
import { mountDiagramCard, type DiagramMountHandle } from '../diagrams/diagramRouter.ts';
import {
  acceptBlockDiff,
  acceptTableRowDiff,
  computeSpecDiff,
  rejectBlockDiff,
  rejectTableRowDiff,
  type BlockDiffEntry,
  type DiffDisplayMode,
} from '../diff/diffEngine.ts';
import { createJumpPillController, renderDiffBlockHtml } from '../diff/diffUi.ts';
import { parseLocalMarkdownLink, slugifyHeading } from '../markdown/linkSlicer.ts';
import {
  deleteBlockLines,
  detectMergeConflict,
  formatQuoteForChat,
  getSectionLineRange,
  getSectionMoveTargets,
  moveBlockLines,
  moveTableRowLines,
  parseSpecBlocks,
  spliceBlockLines,
  type SpecBlock,
} from '../markdown/parser.ts';
import { escapeHtml, renderBlockHtml, renderInlineMarkdown, renderMarkdownDocument } from '../markdown/renderer.ts';
import { createBlankTableMarkdown } from '../markdown/richSerializer.ts';
import { serializeTableConfigComment } from '../markdown/tableCells.ts';
import { mountBinaryPreview, openImageLightboxLazy } from '../previews/previewRouter.ts';
import {
  getFileBasename,
  isBinaryOrReferencePreview,
  type PreviewMountHandle,
} from '../previews/previewTypes.ts';
import { mountVisualBlockEditor, type EditorHandle } from './blockEditor.ts';
import {
  attachLeftTabInteraction,
  closeActiveMoveMenu,
  createLeftTabButton,
} from './leftMoveTab.ts';
import { createLinkActionController } from './linkPreview.ts';
import { createNavigationHistory } from './navigationHistory.ts';
import { mountTableEditor } from './tableEditor.ts';

export function mountSpecBrowser(container: HTMLElement, adapter: StorageAdapter): void {
  let activePath = '';
  let currentText = '';
  let savedText = '';
  let lastReviewedText = '';
  let diffEntries: BlockDiffEntry[] = [];
  let diffMode: DiffDisplayMode = 'sticky';
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  let htmlDiagrams: Record<string, string> = {};
  let settings: UserSettings = { fontSize: 'medium', theme: 'auto', diffMode: 'sticky' };
  let ideTheme: 'light' | 'dark' = 'light';
  let editingBlockId: string | null = null;
  let activeEditor: { el: HTMLElement; handle: EditorHandle } | null = null;
  let isDirty = false;
  let diagramEntries: Array<{ iframe: HTMLIFrameElement; relativePath: string }> = [];
  let diagramHandles: DiagramMountHandle[] = [];
  let pendingQuoteBlock: SpecBlock | null = null;
  let activePreviewHandle: PreviewMountHandle | null = null;
  let activeLoadSeq = 0;
  let closeInlineLightbox: (() => void) | null = null;
  const collapsedHeadings = new Set<string>();
  const navHistory = createNavigationHistory();

  container.innerHTML = `
    <div class="sb-root" data-font-size="medium">
      <div class="sb-toolbar">
        <button class="sb-btn" id="sb-drawer-btn" type="button" title="Toggle Folder Drawer (Ctrl+B)">Files</button>
        <div class="sb-nav-group" role="group" aria-label="File navigation history">
          <button class="sb-btn sb-nav-btn" id="sb-nav-back" type="button" title="Back (Alt+Left)" aria-label="Back" disabled>←</button>
          <button class="sb-btn sb-nav-btn" id="sb-nav-forward" type="button" title="Forward (Alt+Right)" aria-label="Forward" disabled>→</button>
        </div>
        <span class="sb-filepath" id="sb-filepath">Select a spec...</span>
        <button class="sb-btn" id="sb-save-btn" type="button" title="Save file (Ctrl+S)" disabled>Save</button>
        <button class="sb-btn" id="sb-cancel-btn" type="button" title="Discard all unsaved changes in this file" disabled>Cancel</button>
        <span class="sb-save-status" id="sb-save-status" role="status" aria-live="polite"></span>
        <span class="sb-spacer"></span>
        <button class="sb-btn" id="sb-new-table-btn" type="button" title="Insert a new table at the end">+ New Table</button>
        <span class="sb-drag-chip" id="sb-drag-table-chip" draggable="true" title="Drag and drop between sections">⠿ Drag Table</span>
        <button class="sb-btn" id="sb-quote-file-btn" type="button" title="Copy @file reference to clipboard">Quote File</button>
        <span class="sb-hint">Ctrl+Shift+Q / Right-Click → Quote</span>
        <button class="sb-btn" id="sb-settings-btn" type="button">Settings</button>
      </div>
      <div class="sb-drawer" id="sb-drawer">
        <input class="sb-drawer-search" id="sb-drawer-search" type="text" placeholder="Filter workspace files..." />
        <div class="sb-tree" id="sb-tree"></div>
      </div>
      <div class="sb-settings-pop" id="sb-settings-pop">
        <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Font Size</div>
        <div style="display:flex;gap:6px;margin-bottom:10px;">
          <button class="sb-btn" data-fs="small" type="button">S</button>
          <button class="sb-btn" data-fs="medium" type="button">M</button>
          <button class="sb-btn" data-fs="large" type="button">L</button>
        </div>
        <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Theme</div>
        <div style="display:flex;gap:6px;margin-bottom:10px;">
          <button class="sb-btn" data-theme-opt="auto" type="button">Auto</button>
          <button class="sb-btn" data-theme-opt="light" type="button">Light</button>
          <button class="sb-btn" data-theme-opt="dark" type="button">Dark</button>
        </div>
        <div style="font-weight:600;margin-bottom:6px;font-size:12px;">External Diff Mode</div>
        <div style="display:flex;gap:6px;">
          <button class="sb-btn" data-diff-opt="sticky" type="button">Sticky</button>
          <button class="sb-btn" data-diff-opt="flash" type="button">5s Flash</button>
        </div>
      </div>
      <div id="sb-conflict-host"></div>
      <div class="sb-doc" id="sb-doc"></div>
      <div class="sb-ctx-menu" id="sb-ctx-menu">
        <button class="sb-ctx-item" id="sb-ctx-quote" type="button">
          <span>Quote to Chat</span>
          <span style="opacity:0.7;font-size:11px;">Ctrl+Shift+Q</span>
        </button>
      </div>
    </div>
  `;

  const rootEl = container.querySelector('.sb-root') as HTMLElement;
  const navBackBtnEl = container.querySelector('#sb-nav-back') as HTMLButtonElement;
  const navForwardBtnEl = container.querySelector('#sb-nav-forward') as HTMLButtonElement;
  const filepathEl = container.querySelector('#sb-filepath') as HTMLElement;
  const saveBtnEl = container.querySelector('#sb-save-btn') as HTMLButtonElement;
  const cancelBtnEl = container.querySelector('#sb-cancel-btn') as HTMLButtonElement;
  const saveStatusEl = container.querySelector('#sb-save-status') as HTMLElement;
  const drawerEl = container.querySelector('#sb-drawer') as HTMLElement;
  const drawerSearchEl = container.querySelector('#sb-drawer-search') as HTMLInputElement;
  const treeEl = container.querySelector('#sb-tree') as HTMLElement;
  const settingsPopEl = container.querySelector('#sb-settings-pop') as HTMLElement;
  const conflictHostEl = container.querySelector('#sb-conflict-host') as HTMLElement;
  const docEl = container.querySelector('#sb-doc') as HTMLElement;
  const ctxMenuEl = container.querySelector('#sb-ctx-menu') as HTMLElement;
  const newTableBtnEl = container.querySelector('#sb-new-table-btn') as HTMLElement;
  const dragTableChip = container.querySelector('#sb-drag-table-chip') as HTMLElement;
  const hintEl = container.querySelector('.sb-hint') as HTMLElement | null;

  function setReadOnlyBinaryToolbar(isBinary: boolean) {
    saveBtnEl.hidden = isBinary;
    cancelBtnEl.hidden = isBinary;
    saveStatusEl.hidden = isBinary;
    newTableBtnEl.hidden = isBinary;
    dragTableChip.hidden = isBinary;
    if (hintEl) hintEl.hidden = isBinary;
  }

  function updateNavUi() {
    const backEntry = navHistory.peekBack();
    const forwardEntry = navHistory.peekForward();
    navBackBtnEl.disabled = !backEntry;
    navForwardBtnEl.disabled = !forwardEntry;
    navBackBtnEl.title = backEntry ? `Back to ${backEntry.path} (Alt+Left)` : 'Back (Alt+Left)';
    navForwardBtnEl.title = forwardEntry
      ? `Forward to ${forwardEntry.path} (Alt+Right)`
      : 'Forward (Alt+Right)';
  }

  let cachedTree: FileTreeNode[] = [];

  function resolveEffectiveTheme(): 'light' | 'dark' {
    if (settings.theme === 'light' || settings.theme === 'dark') return settings.theme;
    return settings.ideTheme ?? ideTheme;
  }

  function applySettings(s: UserSettings) {
    settings = {
      fontSize: s.fontSize ?? 'medium',
      theme: s.theme ?? 'auto',
      diffMode: s.diffMode ?? 'sticky',
      ideTheme: s.ideTheme ?? ideTheme,
      tableColWidths: s.tableColWidths ?? settings.tableColWidths,
    };
    if (s.ideTheme) ideTheme = s.ideTheme;
    diffMode = settings.diffMode ?? 'sticky';
    rootEl.setAttribute('data-font-size', settings.fontSize);
    rootEl.setAttribute('data-theme', resolveEffectiveTheme());
    settingsPopEl.querySelectorAll('[data-fs]').forEach((b) =>
      b.classList.toggle('primary', (b as HTMLElement).dataset.fs === settings.fontSize)
    );
    settingsPopEl.querySelectorAll('[data-theme-opt]').forEach((b) =>
      b.classList.toggle('primary', (b as HTMLElement).dataset.themeOpt === (settings.theme ?? 'auto'))
    );
    settingsPopEl.querySelectorAll('[data-diff-opt]').forEach((b) =>
      b.classList.toggle('primary', (b as HTMLElement).dataset.diffOpt === diffMode)
    );
  }

  function clearFlashTimer() {
    if (flashTimer) {
      clearTimeout(flashTimer);
      flashTimer = null;
    }
  }

  const jumpPill = createJumpPillController(rootEl, {
    onJump: (entryId) => {
      const target = docEl.querySelector(`[data-diff-entry="${CSS.escape(entryId)}"]`) as HTMLElement | null;
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    onAcceptAll: () => {
      clearFlashTimer();
      lastReviewedText = currentText;
      diffEntries = [];
      renderDocument();
    },
    onRejectAll: () => {
      clearFlashTimer();
      currentText = lastReviewedText;
      diffEntries = [];
      isDirty = false;
      void adapter.saveFile(activePath, currentText).then(() => {
        savedText = currentText;
        updateSaveUi();
        renderDocument();
      });
    },
    onToggleMode: (nextMode) => {
      diffMode = nextMode;
      applySettings({ ...settings, diffMode });
      void adapter.saveSettings(settings);
      if (diffMode === 'flash' && diffEntries.length > 0) {
        scheduleFlashClear();
      } else {
        clearFlashTimer();
      }
      jumpPill.update(diffEntries, diffMode);
    },
  });

  function scheduleFlashClear() {
    clearFlashTimer();
    if (diffMode !== 'flash' || diffEntries.length === 0) return;
    flashTimer = setTimeout(() => {
      lastReviewedText = currentText;
      diffEntries = [];
      renderDocument();
    }, 5000);
  }

  function recomputeDiffs() {
    diffEntries = lastReviewedText && currentText !== lastReviewedText
      ? computeSpecDiff(lastReviewedText, currentText)
      : [];
    jumpPill.update(diffEntries, diffMode);
    if (diffMode === 'flash' && diffEntries.length > 0) {
      scheduleFlashClear();
    } else if (diffEntries.length === 0) {
      clearFlashTimer();
    }
  }

  function scrollToHeadingSlug(headingSlug: string | null | undefined) {
    if (!headingSlug) return;
    requestAnimationFrame(() => {
      const headings = Array.from(docEl.querySelectorAll('h1, h2, h3, h4, h5, h6')) as HTMLElement[];
      const match = headings.find((h) => {
        const clone = h.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.sb-collapse-btn').forEach((b) => b.remove());
        return slugifyHeading(clone.textContent ?? '') === headingSlug;
      });
      match?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const linkController = createLinkActionController(docEl, () => activePath, {
    readFile: (relPath) =>
      adapter.readTextFile ? adapter.readTextFile(relPath, activePath) : adapter.readFile(relPath),
    renderMarkdown: (md) => renderMarkdownDocument(md),
    onOpenInTab: (relPath, headingSlug) => {
      if (relPath === activePath) {
        scrollToHeadingSlug(headingSlug);
      } else {
        void loadFile(relPath, headingSlug);
      }
    },
    onEditInModal: (relPath, headingSlug) => {
      if (relPath === activePath) {
        scrollToHeadingSlug(headingSlug);
      } else {
        void loadFile(relPath, headingSlug);
      }
    },
  });

  function renderTree(nodes: FileTreeNode[], filter: string, depth = 0): string {
    const q = filter.trim().toLowerCase();
    return nodes
      .map((n) => {
        if (n.kind === 'dir') {
          const childrenHtml = renderTree(n.children ?? [], filter, depth + 1);
          if (!childrenHtml && q) return '';
          return `<div class="sb-tree-item sb-tree-dir" style="padding-left:${8 + depth * 12}px">${escapeHtml(n.name)}</div>${childrenHtml}`;
        }
        if (q && !n.path.toLowerCase().includes(q)) return '';
        return `<div class="sb-tree-item" data-open-path="${escapeHtml(n.path)}" style="padding-left:${8 + depth * 12}px">${escapeHtml(n.name)}</div>`;
      })
      .join('');
  }

  async function toggleDrawer(forceOpen?: boolean) {
    const opening = forceOpen ?? !drawerEl.classList.contains('open');
    drawerEl.classList.toggle('open', opening);
    if (opening) {
      cachedTree = await adapter.listTree();
      treeEl.innerHTML = renderTree(cachedTree, drawerSearchEl.value);
    }
  }

  async function loadFile(
    relPath: string,
    headingSlug?: string | null,
    options?: { recordHistory?: boolean }
  ) {
    const loadSeq = ++activeLoadSeq;
    clearFlashTimer();
    linkController.closeAll();
    document.querySelectorAll('.sb-floating-bar, .sb-move-menu').forEach((el) => el.remove());
    activePreviewHandle?.destroy();
    activePreviewHandle = null;
    closeInlineLightbox?.();
    closeInlineLightbox = null;
    activePath = relPath;
    editingBlockId = null;
    activeEditor = null;
    isDirty = false;
    collapsedHeadings.clear();
    if (!relPath) {
      setReadOnlyBinaryToolbar(false);
      currentText = '';
      savedText = '';
      lastReviewedText = '';
      diffEntries = [];
      htmlDiagrams = {};
      jumpPill.update(diffEntries, diffMode);
      updateSaveUi();
      updateNavUi();
      renderDocument();
      return;
    }

    if (options?.recordHistory !== false) {
      navHistory.push(relPath, headingSlug);
    }
    updateNavUi();

    await adapter.openFile(relPath);
    if (loadSeq !== activeLoadSeq) return;

    if (isBinaryOrReferencePreview(relPath)) {
      setReadOnlyBinaryToolbar(true);
      currentText = '';
      savedText = '';
      lastReviewedText = '';
      diffEntries = [];
      htmlDiagrams = {};
      diagramEntries = [];
      diagramHandles.forEach((h) => h.destroy());
      diagramHandles = [];
      jumpPill.update(diffEntries, diffMode);
      updateSaveUi();
      conflictHostEl.innerHTML = '';
      filepathEl.textContent = relPath;

      const handle = await mountBinaryPreview(docEl, {
        relativePath: relPath,
        readBinary: () =>
          adapter.readBinary
            ? adapter.readBinary(relPath)
            : Promise.reject(new Error('Binary file reading is not supported by this adapter.')),
        readText: () =>
          adapter.readTextFile ? adapter.readTextFile(relPath) : adapter.readFile(relPath),
        getAssetUrl: () =>
          adapter.getAssetUrl ? adapter.getAssetUrl(relPath) : Promise.resolve(''),
        getFileInfo: () =>
          adapter.getFileInfo
            ? adapter.getFileInfo(relPath)
            : Promise.resolve({ name: getFileBasename(relPath), size: 0, modifiedAt: '' }),
        onOpenExternal: () => {
          if (adapter.openExternal) {
            void adapter.openExternal(relPath);
          } else {
            void adapter.openSourceFile?.(relPath);
          }
        },
        onQuoteFile: (suffix) => {
          const ref = suffix ? `@${relPath} (Sheet: ${suffix})` : `@${relPath}`;
          void adapter.copyToClipboard(ref, suffix ? `${relPath} [${suffix}]` : relPath);
        },
        onTableRendered: () => requestAnimationFrame(applyStickyOffsets),
      });
      if (loadSeq !== activeLoadSeq) {
        handle.destroy();
        return;
      }
      activePreviewHandle = handle;
      return;
    }

    setReadOnlyBinaryToolbar(false);
    currentText = await adapter.readFile(relPath);
    if (loadSeq !== activeLoadSeq) return;
    savedText = currentText;
    lastReviewedText = currentText;
    diffEntries = [];
    const blocks = parseSpecBlocks(currentText);
    const diagramPaths = blocks
      .filter((b) => b.type === 'htmlDiagram' && b.diagramPath)
      .map((b) => b.diagramPath as string);
    htmlDiagrams = diagramPaths.length > 0 ? await adapter.readHtmlDiagrams(relPath, diagramPaths) : {};
    if (loadSeq !== activeLoadSeq) return;
    jumpPill.update(diffEntries, diffMode);
    updateSaveUi();
    renderDocument();
    scrollToHeadingSlug(headingSlug);
  }

  function applyStickyOffsets() {
    docEl.querySelectorAll('.spec-table-wrap').forEach((wrap) => {
      const freezeCols = Number(wrap.getAttribute('data-freeze-cols') || '1');
      const headerCells = Array.from(wrap.querySelectorAll('thead th')) as HTMLElement[];
      const offsets: number[] = [];
      let acc = 0;
      for (let i = 0; i < freezeCols && i < headerCells.length; i++) {
        offsets.push(acc);
        acc += headerCells[i].getBoundingClientRect().width;
      }
      wrap.querySelectorAll('tr').forEach((tr) => {
        for (let i = 0; i < freezeCols; i++) {
          const cell = tr.children[i] as HTMLElement | undefined;
          if (cell) {
            cell.classList.add('freeze-col');
            cell.style.left = `${offsets[i] ?? 0}px`;
          }
        }
      });
    });
  }

  function updateSaveUi() {
    const canSaveOrCancel = Boolean(activePath) && (isDirty || activeEditor !== null);
    saveBtnEl.disabled = !canSaveOrCancel;
    saveBtnEl.classList.toggle('primary', canSaveOrCancel);
    cancelBtnEl.disabled = !canSaveOrCancel;
    if (isDirty) {
      saveStatusEl.textContent = 'Unsaved';
      saveStatusEl.classList.add('dirty');
    } else if (saveStatusEl.textContent === 'Unsaved') {
      saveStatusEl.textContent = '';
      saveStatusEl.classList.remove('dirty');
    }
  }

  function flashStatus(text: string) {
    saveStatusEl.classList.remove('dirty');
    saveStatusEl.textContent = text;
    setTimeout(() => {
      if (saveStatusEl.textContent === text) saveStatusEl.textContent = '';
    }, 1500);
  }

  function flashSaved() {
    flashStatus('Saved');
  }

  async function saveToDisk() {
    if (!activePath) return;
    if (activeEditor) {
      activeEditor.handle.commit();
    }
    await adapter.saveFile(activePath, currentText);
    savedText = currentText;
    lastReviewedText = currentText;
    diffEntries = [];
    jumpPill.update(diffEntries, diffMode);
    isDirty = false;
    updateSaveUi();
    flashSaved();
    renderDocument();
  }

  function cancelWholeFile() {
    if (!activePath || (!isDirty && !activeEditor)) return;
    if (activeEditor) {
      const editorToCancel = activeEditor;
      activeEditor = null;
      editingBlockId = null;
      editorToCancel.handle.cancel();
    }
    document.querySelectorAll('.sb-floating-bar, .sb-move-menu').forEach((el) => el.remove());
    currentText = savedText;
    isDirty = false;
    recomputeDiffs();
    updateSaveUi();
    flashStatus('Cancelled');
    renderDocument();
  }

  function saveBlockReplacement(block: SpecBlock, replacement: string) {
    const nextText = spliceBlockLines(currentText, block.startLine, block.endLine, replacement);
    editingBlockId = null;
    activeEditor = null;
    if (nextText !== currentText) {
      currentText = nextText;
      isDirty = true;
    }
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function getTableWidthKey(filePath: string, tableOrdinal: number): string {
    return `${filePath}::${tableOrdinal}`;
  }

  function getTableOrdinal(blocks: SpecBlock[], blockIdx: number): number {
    let count = 0;
    for (let i = 0; i < blockIdx; i++) {
      if (blocks[i]?.type === 'table') count += 1;
    }
    return count;
  }

  function saveTableColumnWidths(filePath: string, tableOrdinal: number, colWidths: number[]) {
    if (!filePath || colWidths.length === 0) return;
    const key = getTableWidthKey(filePath, tableOrdinal);
    const nextWidths = colWidths.map((w) => Math.max(60, Math.round(w)));
    settings = {
      ...settings,
      tableColWidths: {
        ...(settings.tableColWidths ?? {}),
        [key]: nextWidths,
      },
    };
    void adapter.saveSettings(settings);
  }

  function saveTableReplacement(
    blocks: SpecBlock[],
    blockIdx: number,
    md: string
  ) {
    const block = blocks[blockIdx];
    const prev = blockIdx > 0 ? blocks[blockIdx - 1] : null;
    const hasPrevConfig =
      Boolean(prev) &&
      prev!.type === 'htmlComment' &&
      prev!.endLine === block.startLine - 1 &&
      /table-config:/i.test(prev!.raw);

    const freezeCols = block.table?.freezeCols ?? 1;
    const configLine = serializeTableConfigComment({ freezeCols, colWidths: block.table?.colWidths });
    const startLine = hasPrevConfig ? prev!.startLine : block.startLine;
    const replacement = configLine ? `${configLine}\n${md}` : md;

    const nextText = spliceBlockLines(currentText, startLine, block.endLine, replacement);
    editingBlockId = null;
    activeEditor = null;
    if (nextText !== currentText) {
      currentText = nextText;
      isDirty = true;
    }
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function deleteRange(startLine: number, endLine: number) {
    const nextText = deleteBlockLines(currentText, startLine, endLine);
    editingBlockId = null;
    activeEditor = null;
    if (nextText !== currentText) {
      currentText = nextText;
      isDirty = true;
    }
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function moveRangeAfter(startLine: number, endLine: number, targetAfterLine: number) {
    const nextText = moveBlockLines(currentText, startLine, endLine, targetAfterLine);
    if (nextText === currentText) return;
    editingBlockId = null;
    activeEditor = null;
    currentText = nextText;
    isDirty = true;
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function moveTableRowInDoc(block: SpecBlock, fromRowIdx: number, toRowIdx: number) {
    const nextText = moveTableRowLines(currentText, block.startLine, block.endLine, fromRowIdx, toRowIdx);
    if (nextText === currentText) return;
    editingBlockId = null;
    activeEditor = null;
    currentText = nextText;
    isDirty = true;
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function attachSectionLeftTab(wrapper: HTMLElement, blocks: SpecBlock[], blockIdx: number) {
    const block = blocks[blockIdx];
    const sectionRange = getSectionLineRange(blocks, blockIdx);
    const targets = getSectionMoveTargets(blocks, blockIdx);
    const label = block.type === 'heading' ? 'Move section' : block.type === 'table' ? 'Move table' : 'Move block';
    const tabBtn = createLeftTabButton(label, 'sb-section-tab');
    wrapper.appendChild(tabBtn);

    const resolveCandidates = () =>
      Array.from(
        docEl.querySelectorAll('.sb-block:not(.sb-diff-block):not(.sb-section-hidden)')
      ) as HTMLElement[];

    const slotTargetAfterLine = (candidates: HTMLElement[], slotIdx: number): number => {
      if (slotIdx <= 0) return 0;
      const prevEl = candidates[slotIdx - 1];
      const prevIdx = Number(prevEl?.dataset.blockIdx ?? '-1');
      const prevBlock = blocks[prevIdx];
      if (!prevBlock) return 0;
      if (prevBlock.type === 'heading' && collapsedHeadings.has(prevBlock.id)) {
        return getSectionLineRange(blocks, prevIdx).endLine;
      }
      if (slotIdx < candidates.length) {
        const nextIdx = Number(candidates[slotIdx]?.dataset.blockIdx ?? '-1');
        if (nextIdx >= 0) {
          return getSectionLineRange(blocks, nextIdx).startLine - 1;
        }
      }
      return getSectionLineRange(blocks, prevIdx).endLine;
    };

    attachLeftTabInteraction({
      tabEl: tabBtn,
      rootEl,
      canMoveUp: () => targets.upAfterLine !== null,
      canMoveDown: () => targets.downAfterLine !== null,
      onMoveUp: () => {
        if (targets.upAfterLine !== null) {
          moveRangeAfter(sectionRange.startLine, sectionRange.endLine, targets.upAfterLine);
        }
      },
      onMoveDown: () => {
        if (targets.downAfterLine !== null) {
          moveRangeAfter(sectionRange.startLine, sectionRange.endLine, targets.downAfterLine);
        }
      },
      getDragPlan: () => {
        const candidates = resolveCandidates();
        const sourceElements = candidates.filter((el) => {
          const idx = Number(el.dataset.blockIdx ?? '-1');
          return idx >= sectionRange.firstBlockIdx && idx <= sectionRange.lastBlockIdx;
        });
        return {
          candidates,
          sourceElements,
          isValidSlot: (slotIdx) => {
            const afterLine = slotTargetAfterLine(candidates, slotIdx);
            return afterLine < sectionRange.startLine - 1 || afterLine > sectionRange.endLine;
          },
          onDropSlot: (slotIdx) => {
            const afterLine = slotTargetAfterLine(candidates, slotIdx);
            moveRangeAfter(sectionRange.startLine, sectionRange.endLine, afterLine);
          },
        };
      },
    });
  }

  function attachTableRowHoverTab(wrapper: HTMLElement, block: SpecBlock) {
    const rowCount = block.table?.rows.length ?? 0;
    if (rowCount === 0) return;

    const rowTab = createLeftTabButton('Move row', 'sb-row-hover-tab');
    wrapper.appendChild(rowTab);

    let hoveredRowIdx: number | null = null;
    let menuOrDragOpen = false;

    const showRowTab = (tr: HTMLTableRowElement, rowIdx: number) => {
      hoveredRowIdx = rowIdx;
      const wrapRect = wrapper.getBoundingClientRect();
      const trRect = tr.getBoundingClientRect();
      const top = trRect.top - wrapRect.top + Math.max(0, (trRect.height - 24) / 2);
      rowTab.style.top = `${top}px`;
      rowTab.classList.add('is-visible');
      wrapper.classList.add('sb-row-hover-active');
    };

    const hideRowTab = () => {
      if (menuOrDragOpen) return;
      hoveredRowIdx = null;
      rowTab.classList.remove('is-visible');
      wrapper.classList.remove('sb-row-hover-active');
    };

    wrapper.addEventListener('mousemove', (e) => {
      if (activeEditor?.el === wrapper || menuOrDragOpen) return;
      const target = e.target as HTMLElement;
      if (target.closest('.sb-row-hover-tab')) return;
      const tr = target.closest('tbody tr') as HTMLTableRowElement | null;
      if (tr && wrapper.contains(tr)) {
        const rowIdx = Array.from(tr.parentElement?.children ?? []).indexOf(tr);
        if (rowIdx >= 0) showRowTab(tr, rowIdx);
      } else {
        hideRowTab();
      }
    });

    wrapper.addEventListener('mouseleave', () => {
      hideRowTab();
    });

    attachLeftTabInteraction({
      tabEl: rowTab,
      rootEl,
      canMoveUp: () => hoveredRowIdx !== null && hoveredRowIdx > 0,
      canMoveDown: () => hoveredRowIdx !== null && hoveredRowIdx < rowCount - 1,
      onMoveUp: () => {
        if (hoveredRowIdx !== null && hoveredRowIdx > 0) {
          moveTableRowInDoc(block, hoveredRowIdx, hoveredRowIdx - 1);
        }
      },
      onMoveDown: () => {
        if (hoveredRowIdx !== null && hoveredRowIdx < rowCount - 1) {
          moveTableRowInDoc(block, hoveredRowIdx, hoveredRowIdx + 1);
        }
      },
      onMenuOpenChange: (open) => {
        menuOrDragOpen = open;
        if (!open && !wrapper.matches(':hover')) {
          hideRowTab();
        }
      },
      getDragPlan: () => {
        const trs = Array.from(wrapper.querySelectorAll('.spec-table-wrap tbody tr')) as HTMLElement[];
        const src = hoveredRowIdx;
        if (src === null || src < 0 || src >= trs.length) return null;
        return {
          candidates: trs,
          sourceElements: [trs[src]],
          isValidSlot: (slotIdx) => slotIdx !== src && slotIdx !== src + 1,
          onDropSlot: (slotIdx) => {
            const toIdx = slotIdx > src ? slotIdx - 1 : slotIdx;
            moveTableRowInDoc(block, src, toIdx);
          },
        };
      },
    });
  }

  function getTableLineRange(blocks: SpecBlock[], idx: number): { startLine: number; endLine: number } {
    const block = blocks[idx];
    const prev = idx > 0 ? blocks[idx - 1] : null;
    if (
      prev &&
      prev.type === 'htmlComment' &&
      prev.endLine === block.startLine - 1 &&
      /table-config:/i.test(prev.raw)
    ) {
      return { startLine: prev.startLine, endLine: block.endLine };
    }
    return { startLine: block.startLine, endLine: block.endLine };
  }

  function insertTableAfterLine(afterLine: number) {
    if (!activePath) return;
    const eol = currentText.includes('\r\n') ? '\r\n' : '\n';
    const lines = currentText.split(/\r?\n/);
    const blankTable = createBlankTableMarkdown(3, 2).split('\n');
    const idx = Math.min(lines.length, Math.max(0, afterLine));
    const next = [...lines.slice(0, idx), '', ...blankTable, ...lines.slice(idx)];
    currentText = next.join(eol);
    isDirty = true;
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function openBlockEditor(
    blockEl: HTMLElement,
    blocks: SpecBlock[],
    blockIdx: number,
    tableRange?: { startLine: number; endLine: number },
    initialCell?: { row: number; col: number }
  ) {
    const block = blocks[blockIdx];
    if (activeEditor?.el === blockEl) return;
    if (activeEditor) {
      activeEditor.handle.commit();
    }
    editingBlockId = block.id;
    if (block.type === 'table') {
      const tableOrdinal = getTableOrdinal(blocks, blockIdx);
      const widthKey = getTableWidthKey(activePath, tableOrdinal);
      const initialWidths = settings.tableColWidths?.[widthKey] ?? block.table?.colWidths;
      const handle = mountTableEditor(
        blockEl,
        block,
        {
          onSave: (md) => saveTableReplacement(blocks, blockIdx, md),
          onCancel: () => {
            editingBlockId = null;
            activeEditor = null;
            updateSaveUi();
            renderDocument();
          },
          onCopyTsv: (tsv, label) => void adapter.copyToClipboard(tsv, label),
          onDelete: () => {
            const r = tableRange ?? { startLine: block.startLine, endLine: block.endLine };
            void deleteRange(r.startLine, r.endLine);
          },
          onWidthsChange: (nextWidths) => {
            saveTableColumnWidths(activePath, tableOrdinal, nextWidths);
          },
        },
        initialCell,
        initialWidths
      );
      activeEditor = { el: blockEl, handle };
      updateSaveUi();
      return;
    }

    const handle = mountVisualBlockEditor(blockEl, block, {
      onSave: (md) => saveBlockReplacement(block, md),
      onCancel: () => {
        editingBlockId = null;
        activeEditor = null;
        updateSaveUi();
        renderDocument();
      },
    });
    activeEditor = { el: blockEl, handle };
    updateSaveUi();
  }

  function applyHeadingCollapse() {
    const blockEls = Array.from(docEl.querySelectorAll('.sb-block')) as HTMLElement[];
    let hiddenUntilDepth: number | null = null;
    for (const el of blockEls) {
      const type = el.dataset.blockType;
      const depth = Number(el.dataset.headingDepth || '0');
      if (type === 'heading') {
        if (hiddenUntilDepth !== null && depth <= hiddenUntilDepth) {
          hiddenUntilDepth = null;
        }
        if (hiddenUntilDepth !== null) {
          el.classList.add('sb-section-hidden');
        } else {
          el.classList.remove('sb-section-hidden');
          const id = el.dataset.blockId || '';
          if (collapsedHeadings.has(id)) {
            hiddenUntilDepth = depth;
          }
        }
      } else {
        el.classList.toggle('sb-section-hidden', hiddenUntilDepth !== null);
      }
    }
  }

  function wireDiffActions(wrapper: HTMLElement, entry: BlockDiffEntry) {
    wrapper.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const blockAct = btn.dataset.diffAct;
      const rowAct = btn.dataset.diffRowAct;
      if (blockAct === 'accept') {
        e.stopPropagation();
        lastReviewedText = acceptBlockDiff(lastReviewedText, currentText, entry.id);
        recomputeDiffs();
        renderDocument();
      } else if (blockAct === 'reject') {
        e.stopPropagation();
        if (isDirty) {
          // Warn user via status indicator on unsaved local edits before reverting
          saveStatusEl.textContent = 'Reverted';
        }
        currentText = rejectBlockDiff(lastReviewedText, currentText, entry.id);
        recomputeDiffs();
        void adapter.saveFile(activePath, currentText).then(() => {
          savedText = currentText;
          isDirty = false;
          updateSaveUi();
          renderDocument();
        });
      } else if (rowAct === 'accept' || rowAct === 'reject') {
        e.stopPropagation();
        const rowIndex = Number(btn.dataset.diffRow);
        if (rowAct === 'accept') {
          lastReviewedText = acceptTableRowDiff(lastReviewedText, currentText, entry.id, rowIndex);
          recomputeDiffs();
          renderDocument();
        } else {
          currentText = rejectTableRowDiff(lastReviewedText, currentText, entry.id, rowIndex);
          recomputeDiffs();
          void adapter.saveFile(activePath, currentText).then(() => {
            savedText = currentText;
            isDirty = false;
            updateSaveUi();
            renderDocument();
          });
        }
      }
    });
  }

  function renderDocument() {
    filepathEl.textContent = activePath || 'No file selected';
    diagramEntries = [];
    diagramHandles.forEach((h) => h.destroy());
    diagramHandles = [];

    if (!activePath) {
      conflictHostEl.innerHTML = '';
      docEl.innerHTML = `
        <div class="sb-empty-state">
          <h3>BA Spec Browser</h3>
          <p>Select a Markdown specification from the <strong>Files</strong> drawer (<code>Ctrl+B</code>) to view and edit.</p>
        </div>
      `;
      return;
    }

    if (detectMergeConflict(currentText)) {
      conflictHostEl.innerHTML = `
        <div class="sb-conflict-banner">
          <span>Merge conflict markers detected. Resolve conflicts before editing.</span>
          <button class="sb-btn" id="sb-open-merge" type="button">Open in Merge Editor</button>
        </div>
      `;
      conflictHostEl.querySelector('#sb-open-merge')?.addEventListener('click', () => {
        void adapter.openMergeEditor(activePath);
      });
      docEl.innerHTML = `<pre class="spec-code">${escapeHtml(currentText)}</pre>`;
      return;
    }

    closeActiveMoveMenu();
    conflictHostEl.innerHTML = '';
    const blocks = parseSpecBlocks(currentText);
    docEl.innerHTML = '';

    const diffByNewId = new Map<string, BlockDiffEntry>();
    const removedEntries: BlockDiffEntry[] = [];
    for (const entry of diffEntries) {
      if (entry.status === 'removed') {
        removedEntries.push(entry);
      } else if (entry.newBlock) {
        diffByNewId.set(entry.newBlock.id, entry);
      }
    }

    for (const entry of removedEntries) {
      const removedEl = document.createElement('div');
      removedEl.className = 'sb-block sb-diff-block sb-diff-removed';
      removedEl.innerHTML = renderDiffBlockHtml(entry, renderInlineMarkdown);
      wireDiffActions(removedEl, entry);
      docEl.appendChild(removedEl);
    }

    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const wrapper = document.createElement('div');
      wrapper.className = 'sb-block';
      wrapper.setAttribute('data-block-id', block.id);
      wrapper.setAttribute('data-block-idx', String(i));
      wrapper.setAttribute('data-block-type', block.type);
      wrapper.setAttribute('data-start-line', String(block.startLine));
      wrapper.setAttribute('data-end-line', String(block.endLine));
      if (block.depth) wrapper.setAttribute('data-heading-depth', String(block.depth));

      const activeDiff = diffByNewId.get(block.id);
      if (activeDiff && !activeDiff.isDiagram) {
        wrapper.classList.add('sb-diff-block');
        wrapper.innerHTML = renderDiffBlockHtml(activeDiff, renderInlineMarkdown);
        wireDiffActions(wrapper, activeDiff);

        // Safe editing during active diffs: clicking changed block auto-accepts it into edit mode
        if (block.type !== 'thematicBreak') {
          wrapper.addEventListener('click', (e) => {
            const target = e.target as HTMLElement;
            if (target.closest('[data-diff-act], [data-diff-row-act], a[data-spec-link="true"]')) return;
            if (window.getSelection()?.toString().trim()) return;
            lastReviewedText = acceptBlockDiff(lastReviewedText, currentText, activeDiff.id);
            recomputeDiffs();
            renderDocument();
            const refreshedEl = docEl.querySelector(`[data-block-id="${CSS.escape(block.id)}"]`) as HTMLElement | null;
            const refreshedBlocks = parseSpecBlocks(currentText);
            const refreshedIdx = refreshedBlocks.findIndex((b) => b.id === block.id);
            if (refreshedEl && refreshedIdx >= 0) {
              const range =
                refreshedBlocks[refreshedIdx].type === 'table'
                  ? getTableLineRange(refreshedBlocks, refreshedIdx)
                  : undefined;
              openBlockEditor(refreshedEl, refreshedBlocks, refreshedIdx, range);
            }
          });
        }
        docEl.appendChild(wrapper);
        continue;
      }

      if ((block.type === 'htmlDiagram' || block.type === 'diagram') && block.diagram) {
        const initialContent =
          block.diagram.source === 'fence'
            ? block.diagram.code
            : block.diagramPath
              ? htmlDiagrams[block.diagramPath]
              : undefined;
        const handle = mountDiagramCard(wrapper, block.diagram, initialContent, {
          theme: resolveEffectiveTheme(),
          onOpenSource: (relPath) => void adapter.openSourceFile?.(relPath, activePath),
          onSaveHtmlDiagram: (relPath, html) => void adapter.saveHtmlDiagram(activePath, relPath, html),
          onQuoteDiagram: (relPath, title) =>
            void adapter.copyToClipboard(
              title ? `@${relPath} (${title})` : `@${relPath}`,
              relPath
            ),
        });
        diagramHandles.push(handle);
        const iframe = handle.getIframe();
        if (iframe && block.diagramPath) {
          diagramEntries.push({ iframe, relativePath: block.diagramPath });
        }
        if (
          block.type === 'diagram' &&
          block.diagram.source === 'embed' &&
          block.diagramPath &&
          adapter.readTextFile
        ) {
          void adapter
            .readTextFile(block.diagramPath, activePath)
            .then((text) => handle.updateContent(text))
            .catch(() => {
              // Keep metadata fallback card if file cannot be read
            });
        }
        if (activeDiff?.isDiagram) {
          wrapper.classList.add('sb-diff-block', 'sb-diff-diagram-updated');
          const diffBar = document.createElement('div');
          diffBar.className = 'sb-diff-header';
          diffBar.setAttribute('data-diff-entry', activeDiff.id);
          diffBar.innerHTML =
            `<span class="sb-diff-badge">Updated externally</span>` +
            `<button type="button" class="sb-btn sb-diff-accept" data-diff-act="accept">Accept</button>` +
            `<button type="button" class="sb-btn sb-diff-reject" data-diff-act="reject">Reject</button>`;
          wrapper.prepend(diffBar);
          wireDiffActions(wrapper, activeDiff);
        }
      } else {
        let renderBlock = block;
        if (block.type === 'table' && block.table) {
          const tableOrdinal = getTableOrdinal(blocks, i);
          const localWidths = settings.tableColWidths?.[getTableWidthKey(activePath, tableOrdinal)];
          if (localWidths?.length) {
            renderBlock = { ...block, table: { ...block.table, colWidths: localWidths } };
          }
        }
        wrapper.innerHTML = renderBlockHtml(renderBlock);
        if (block.type === 'table') {
          const range = getTableLineRange(blocks, i);
          const prevBlock = i > 0 ? blocks[i - 1] : null;
          const nextBlock = i < blocks.length - 1 ? blocks[i + 1] : null;
          const bar = document.createElement('div');
          bar.className = 'sb-table-bar';
          bar.innerHTML = `
            <span class="sb-drag-chip sb-move-table-chip" draggable="true" title="Drag table to another section">⠿ Move Table</span>
            <button class="sb-btn sb-tbl-up" type="button" title="Move Table Up" ${prevBlock ? '' : 'disabled'}>↑</button>
            <button class="sb-btn sb-tbl-down" type="button" title="Move Table Down" ${nextBlock ? '' : 'disabled'}>↓</button>
            <span class="sb-spacer"></span>
            <button class="sb-btn sb-btn-danger sb-tbl-del" type="button" title="Delete Table">🗑 Delete</button>
          `;
          bar.querySelector('.sb-move-table-chip')?.addEventListener('dragstart', (e) => {
            (e as DragEvent).dataTransfer?.setData('application/x-sb-move-block', JSON.stringify(range));
          });
          bar.querySelector('.sb-tbl-up')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (prevBlock) void moveRangeAfter(range.startLine, range.endLine, prevBlock.startLine - 1);
          });
          bar.querySelector('.sb-tbl-down')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (nextBlock) void moveRangeAfter(range.startLine, range.endLine, nextBlock.endLine);
          });
          bar.querySelector('.sb-tbl-del')?.addEventListener('click', (e) => {
            e.stopPropagation();
            void deleteRange(range.startLine, range.endLine);
          });
          wrapper.prepend(bar);
          wrapper.addEventListener('click', (e) => {
            const target = e.target as HTMLElement;
            if (
              target.closest('.sb-table-bar') ||
              target.closest('.sb-left-tab') ||
              target.closest('a[data-spec-link="true"]') ||
              activeEditor?.el === wrapper
            ) {
              return;
            }
            if (window.getSelection()?.toString().trim()) return;
            const cellEl = target.closest('th, td') as HTMLTableCellElement | null;
            const trEl = cellEl?.closest('tr') as HTMLTableRowElement | null;
            let initialCell: { row: number; col: number } | undefined;
            if (cellEl && trEl) {
              const isHeader = Boolean(trEl.closest('thead'));
              const rowIdx = isHeader ? -1 : Array.from(trEl.parentElement?.children ?? []).indexOf(trEl);
              initialCell = { row: rowIdx, col: cellEl.cellIndex };
            }
            openBlockEditor(wrapper, blocks, i, range, initialCell);
          });
          attachTableRowHoverTab(wrapper, block);
        } else {
          if (block.type === 'heading') {
            const collapseBtn = wrapper.querySelector('.sb-collapse-btn') as HTMLButtonElement | null;
            if (collapseBtn) {
              const isCollapsed = collapsedHeadings.has(block.id);
              collapseBtn.textContent = isCollapsed ? '▸' : '▾';
              collapseBtn.setAttribute('aria-expanded', String(!isCollapsed));
              collapseBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (collapsedHeadings.has(block.id)) collapsedHeadings.delete(block.id);
                else collapsedHeadings.add(block.id);
                const nowCollapsed = collapsedHeadings.has(block.id);
                collapseBtn.textContent = nowCollapsed ? '▸' : '▾';
                collapseBtn.setAttribute('aria-expanded', String(!nowCollapsed));
                applyHeadingCollapse();
              });
            }
          }
          if (block.type !== 'thematicBreak') {
            wrapper.addEventListener('click', (e) => {
              const target = e.target as HTMLElement;
              if (
                target.closest('.sb-collapse-btn') ||
                target.closest('.sb-left-tab') ||
                target.closest('a[data-spec-link="true"]') ||
                activeEditor?.el === wrapper
              ) {
                return;
              }
              if (window.getSelection()?.toString().trim()) return;
              openBlockEditor(wrapper, blocks, i);
            });
          }
        }
      }

      if (!activeDiff) {
        attachSectionLeftTab(wrapper, blocks, i);
      }

      wrapper.addEventListener('dragover', (e) => {
        const types = e.dataTransfer?.types;
        if (types?.includes('application/x-sb-new-table') || types?.includes('application/x-sb-move-block')) {
          e.preventDefault();
          wrapper.classList.add('sb-drop-zone');
        }
      });
      wrapper.addEventListener('dragleave', () => {
        wrapper.classList.remove('sb-drop-zone');
      });
      wrapper.addEventListener('drop', (e) => {
        wrapper.classList.remove('sb-drop-zone');
        if (e.dataTransfer?.getData('application/x-sb-new-table') === '1') {
          e.preventDefault();
          void insertTableAfterLine(block.endLine);
          return;
        }
        const moveRaw = e.dataTransfer?.getData('application/x-sb-move-block');
        if (moveRaw) {
          e.preventDefault();
          try {
            const parsed = JSON.parse(moveRaw) as { startLine: number; endLine: number };
            void moveRangeAfter(parsed.startLine, parsed.endLine, block.endLine);
          } catch {
            // ignore malformed drag payload
          }
        }
      });

      wrapper.addEventListener('contextmenu', () => {
        pendingQuoteBlock = block;
      });

      docEl.appendChild(wrapper);
    }

    applyHeadingCollapse();
    enhanceInlineImages();
    requestAnimationFrame(applyStickyOffsets);
  }

  function enhanceInlineImages() {
    docEl.querySelectorAll('img.spec-inline-img').forEach((node) => {
      const img = node as HTMLImageElement;
      const rawSrc = img.getAttribute('src') ?? '';
      const isRemoteOrData = /^(https?:|data:|blob:|vscode-webview-resource:)/i.test(rawSrc);
      if (rawSrc && !isRemoteOrData && adapter.getAssetUrl && activePath) {
        void adapter
          .getAssetUrl(rawSrc, activePath)
          .then((resolvedUrl) => {
            if (resolvedUrl && img.isConnected) {
              img.src = resolvedUrl;
            }
          })
          .catch(() => {
            // Keep original src if resolution fails
          });
      }
      img.style.cursor = 'zoom-in';
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!img.src) return;
        void openImageLightboxLazy(document, {
          src: img.src,
          alt: img.alt,
          title: rawSrc || img.alt,
          onOpenExternal:
            adapter.openExternal && rawSrc && !isRemoteOrData
              ? () => void adapter.openExternal?.(rawSrc, activePath)
              : undefined,
        }).then((close) => {
          closeInlineLightbox?.();
          closeInlineLightbox = close;
        });
      });
    });
  }

  function performQuote(fallbackBlock: SpecBlock | null) {
    if (!activePath) return;
    const sel = window.getSelection();
    const selectedText = sel ? sel.toString().trim() : '';
    if (selectedText && sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      const anchorEl = sel.anchorNode?.nodeType === 1 ? (sel.anchorNode as Element) : sel.anchorNode?.parentElement;
      const focusEl = sel.focusNode?.nodeType === 1 ? (sel.focusNode as Element) : sel.focusNode?.parentElement;
      const aLineEl = anchorEl?.closest('[data-line],[data-start-line]');
      const bLineEl = focusEl?.closest('[data-line],[data-start-line]');
      const startLine = Number(aLineEl?.getAttribute('data-line') || aLineEl?.getAttribute('data-start-line') || 1);
      const endLine = Number(bLineEl?.getAttribute('data-line') || bLineEl?.getAttribute('data-end-line') || startLine);
      const tableWrap = anchorEl?.closest('.spec-table-wrap');
      let tableHeaderMd: string | undefined;
      let quoteBody = selectedText;
      if (tableWrap) {
        const ths = Array.from(tableWrap.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
        if (ths.length > 0) {
          tableHeaderMd = `| ${ths.join(' | ')} |\n| ${ths.map(() => ':---').join(' | ')} |`;
          const bodyRows = Array.from(tableWrap.querySelectorAll('tbody tr')).filter((tr) =>
            range.intersectsNode(tr)
          );
          if (bodyRows.length > 0) {
            quoteBody = bodyRows
              .map((tr) => {
                const cells = Array.from(tr.querySelectorAll('td')).map((td) =>
                  (td.textContent ?? '').trim().replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
                );
                return `| ${cells.join(' | ')} |`;
              })
              .join('\n');
          }
        }
      }
      const payload = formatQuoteForChat(
        activePath,
        Math.min(startLine, endLine),
        Math.max(startLine, endLine),
        quoteBody,
        tableHeaderMd
      );
      void adapter.copyToClipboard(payload, `${activePath}:L${Math.min(startLine, endLine)}-L${Math.max(startLine, endLine)}`);
      return;
    }

    if (fallbackBlock) {
      const payload = formatQuoteForChat(activePath, fallbackBlock.startLine, fallbackBlock.endLine, fallbackBlock.raw);
      void adapter.copyToClipboard(payload, `${activePath}:L${fallbackBlock.startLine}-L${fallbackBlock.endLine}`);
    }
  }

  function navigateBack() {
    const entry = navHistory.back();
    if (!entry) return;
    updateNavUi();
    void loadFile(entry.path, entry.headingSlug, { recordHistory: false });
  }

  function navigateForward() {
    const entry = navHistory.forward();
    if (!entry) return;
    updateNavUi();
    void loadFile(entry.path, entry.headingSlug, { recordHistory: false });
  }

  saveBtnEl.addEventListener('click', () => void saveToDisk());
  cancelBtnEl.addEventListener('click', () => cancelWholeFile());
  navBackBtnEl.addEventListener('click', () => navigateBack());
  navForwardBtnEl.addEventListener('click', () => navigateForward());
  container.querySelector('#sb-drawer-btn')?.addEventListener('click', () => void toggleDrawer());
  container.querySelector('#sb-quote-file-btn')?.addEventListener('click', () => {
    if (activePath) void adapter.copyToClipboard(`@${activePath}`, activePath);
  });
  container.querySelector('#sb-new-table-btn')?.addEventListener('click', () => {
    const lineCount = currentText ? currentText.split(/\r?\n/).length : 0;
    void insertTableAfterLine(lineCount);
  });
  dragTableChip?.addEventListener('dragstart', (e) => {
    e.dataTransfer?.setData('application/x-sb-new-table', '1');
  });

  drawerSearchEl.addEventListener('input', () => {
    treeEl.innerHTML = renderTree(cachedTree, drawerSearchEl.value);
  });
  treeEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest('[data-open-path]') as HTMLElement | null;
    if (target?.dataset.openPath) {
      drawerEl.classList.remove('open');
      void loadFile(target.dataset.openPath);
    }
  });

  docEl.addEventListener('click', (e) => {
    const anchor = (e.target as HTMLElement | null)?.closest('a[data-spec-link="true"]') as HTMLAnchorElement | null;
    if (!anchor || anchor.closest('.sb-editing')) return;
    const rawHref = anchor.getAttribute('href') ?? '';
    const parsed = parseLocalMarkdownLink(rawHref, activePath);
    if (!parsed.isExternal && parsed.targetPath && isBinaryOrReferencePreview(parsed.targetPath)) {
      e.preventDefault();
      e.stopPropagation();
      void loadFile(parsed.targetPath);
      return;
    }
    void linkController.handleLinkClick(anchor, e);
  });

  container.querySelector('#sb-settings-btn')?.addEventListener('click', () => {
    settingsPopEl.classList.toggle('open');
  });
  settingsPopEl.querySelectorAll('[data-fs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fs = (btn as HTMLElement).dataset.fs as UserSettings['fontSize'];
      applySettings({ ...settings, fontSize: fs });
      void adapter.saveSettings(settings);
      settingsPopEl.classList.remove('open');
    });
  });
  settingsPopEl.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = (btn as HTMLElement).dataset.themeOpt as UserSettings['theme'];
      applySettings({ ...settings, theme });
      void adapter.saveSettings(settings);
      renderDocument();
      settingsPopEl.classList.remove('open');
    });
  });
  settingsPopEl.querySelectorAll('[data-diff-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextDiffMode = (btn as HTMLElement).dataset.diffOpt as DiffDisplayMode;
      applySettings({ ...settings, diffMode: nextDiffMode });
      void adapter.saveSettings(settings);
      jumpPill.update(diffEntries, diffMode);
      settingsPopEl.classList.remove('open');
    });
  });

  docEl.addEventListener('contextmenu', (e) => {
    if (!activePath) return;
    e.preventDefault();
    ctxMenuEl.style.left = `${e.clientX}px`;
    ctxMenuEl.style.top = `${e.clientY}px`;
    ctxMenuEl.style.display = 'block';
  });

  container.querySelector('#sb-ctx-quote')?.addEventListener('click', () => {
    ctxMenuEl.style.display = 'none';
    performQuote(pendingQuoteBlock);
  });

  document.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement;
    if (
      activeEditor &&
      !activeEditor.el.contains(target) &&
      !target.closest('.sb-floating-bar') &&
      !target.closest('.sb-link-popover') &&
      !target.closest('#sb-cancel-btn') &&
      !target.closest('.sb-row-hover-tab') &&
      !target.closest('.sb-move-menu')
    ) {
      activeEditor.handle.commit();
    }
  });

  document.addEventListener('click', (e) => {
    if (!ctxMenuEl.contains(e.target as Node)) ctxMenuEl.style.display = 'none';
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      void saveToDisk();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      void toggleDrawer();
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'q') {
      e.preventDefault();
      performQuote(null);
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const target = e.target as HTMLElement | null;
      const isEditingText = Boolean(
        target?.closest('input, textarea, [contenteditable="true"]')
      );
      if (!isEditingText) {
        e.preventDefault();
        if (e.key === 'ArrowLeft') navigateBack();
        else navigateForward();
      }
    } else if (e.key === 'Escape') {
      ctxMenuEl.style.display = 'none';
      settingsPopEl.classList.remove('open');
      linkController.closeAll();
    }
  }, true);

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg && msg.type === 'save-html-diagram') {
      const entry = diagramEntries.find((d) => d.iframe.contentWindow === event.source);
      if (entry && activePath) {
        void adapter.saveHtmlDiagram(activePath, entry.relativePath, String(msg.html ?? ''));
      }
    }
  });

  adapter.onDiagramSaved?.((relativePath) => {
    const entry = diagramEntries.find((d) => d.relativePath === relativePath);
    entry?.iframe.contentWindow?.postMessage({ type: 'save-confirmed' }, '*');
  });

  adapter.onSwitchFile?.((nextPath) => {
    if (nextPath && nextPath !== activePath) {
      void loadFile(nextPath);
    }
  });

  adapter.onThemeChanged?.((theme) => {
    ideTheme = theme;
    applySettings({ ...settings, ideTheme: theme });
    renderDocument();
  });

  adapter.onExternalChange((evt) => {
    if (evt.path !== activePath) return;
    if (isBinaryOrReferencePreview(activePath)) {
      void loadFile(activePath, undefined, { recordHistory: false });
      return;
    }
    if (!editingBlockId && !isDirty) {
      const scrollY = window.scrollY;
      const docScroll = docEl.scrollTop;
      savedText = evt.content;
      currentText = evt.content;
      if (evt.htmlDiagrams) htmlDiagrams = evt.htmlDiagrams;
      recomputeDiffs();
      renderDocument();
      requestAnimationFrame(() => {
        window.scrollTo(0, scrollY);
        docEl.scrollTop = docScroll;
      });
    }
  });

  void (async () => {
    const loadedSettings = await adapter.getSettings();
    if (adapter.getTheme) {
      ideTheme = await adapter.getTheme();
    }
    applySettings({ ...loadedSettings, ideTheme: loadedSettings.ideTheme ?? ideTheme });
    const initial = await adapter.getActivePath();
    if (!initial) {
      await toggleDrawer(true);
      renderDocument();
    } else {
      await loadFile(initial);
    }
  })();
}
