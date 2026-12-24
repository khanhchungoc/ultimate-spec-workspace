import type { AccessHistoryEntry, ClearHistoryRange } from '../accessHistory.ts';
import {
  clearHistoryByRange,
  deriveRecentPaths,
  HISTORY_VIEW_PATH,
  isSpecialView,
  markVisitEdited,
  recordVisit,
  removeHistoryEntry,
} from '../accessHistory.ts';
import {
  closeHistoryView as closeHistoryViewState,
  mountAccessHistoryPage,
  toggleHistoryView as toggleHistoryViewState,
  type AccessHistoryPageHandle,
  type HistoryViewToggleHost,
} from './accessHistoryPage.ts';
import { createAppSession } from './appSession.ts';
import { attachNavHistoryMenu } from './navHistoryMenu.ts';
import { attachOpenTabsMenu } from './openTabsMenu.ts';
import type {
  AuthorUncertainty,
  ExternalChangeEvent,
  FileMetadata,
  FileTreeNode,
  GitCommitInfo,
  GitSelectionCommitInfo,
  StorageAdapter,
  UserSettings,
  GitSetupState,
  GitWorkingChange,
} from '../adapter.ts';
import {
  addBookmark,
  addFolder,
  clipboardText,
  collectKnownPaths,
  deleteFolder,
  findBlockIndex,
  opensAsSpecs,
  findBookmark,
  makeTextHint,
  moveBookmark,
  moveFolder,
  normalizePath,
  pruneRecentBookmarks,
  removeBookmark,
  renameBookmark,
  renameFolder,
  resolveBookmark,
  toAbsPath,
  touchRecent,
  type Bookmark,
  type BookmarkAnchor,
  type BookmarkFolder,
  type BookmarkResolution,
  type DeleteFolderMode,
} from '../bookmarks.ts';
import {
  extractHeadingsFromMarkdown,
  SEARCH_VIEW_PATH,
  suggest,
  type SearchHeading,
  type SuggestItem,
} from '../search.ts';
import { createAddressBar, formatNavbarPaths } from './addressBar.ts';
import { mountSearchPage, type SearchPageController, type SearchPageState } from './searchPage.ts';
import { findDirNode } from './treeScroll.ts';
import type { ClipboardImagePayload } from '../markdown/clipboardToMarkdown.ts';
import { extractSelectionMarkdown } from '../markdown/selectionToMarkdown.ts';
import { nearestBlockIndex } from './caretFromPoint.ts';
import { LruCache } from './lruCache.ts';
import { mountHomePage, type HomePageData } from './homePage.ts';
import { renderMissingFilePrompt } from './missingFilePrompt.ts';
import {
  classifyDiagramEmbed,
  clearMermaidSvgCache,
  isMermaidFile,
  mountDiagramCard,
  preloadDiagramRuntimes,
  type DiagramMountCallbacks,
  type DiagramMountHandle,
} from '../diagrams/diagramRouter.ts';
import { mountLazyDiagramCard, type LazyDiagramMountHandle } from '../diagrams/lazyDiagram.ts';
import { createDiagramPark, getNavWindowPaths } from '../diagrams/diagramPark.ts';
import { computeBlockRenderKey, reconcileContainerChildren } from './blockReuse.ts';
import { isUltimateDiagramHtml } from '../diagrams/ultimateDiagram/detectHtml.ts';
import {
  clearUltimateLayoutCache,
  detectUltimateDiagram,
  type UltimateDiagramKind,
} from '../diagrams/ultimateDiagram/renderer.ts';
import {
  locateTextLines,
  mountHtmlPage,
  type HtmlReviewMark,
  type HtmlReviewPick,
} from '../diagrams/htmlPreview.ts';
import { embedPageAssets } from '../diagrams/pageAssets.ts';
import { bytesToBase64 } from '../base64.ts';
import type { CodeFileView } from './codeFileView.ts';
import { isGherkinBlock } from '../markdown/gherkin.ts';
import {
  isWireframeCodeBlock,
  renderWireframeSvg,
  resolveWireframePalette,
} from '../markdown/asciiWireframe.ts';
import { parseGherkinToTable, serializeTableToGherkin } from '../markdown/gherkinTable.ts';
import { pulseElement } from './motion.ts';
import { contrastRatio } from './contrast.ts';
import {
  acceptBlockDiff,
  acceptTableRowDiff,
  computeSpecDiff,
  rejectBlockDiff,
  rejectTableRowDiff,
  type BlockDiffEntry,
  type DiffDisplayMode,
} from '../diff/diffEngine.ts';
import { createJumpPillController, diffActionButtonsHtml, pickNextDiffIndex, renderDiffBlockHtml } from '../diff/diffUi.ts';
import { createDiffOverview } from '../diff/diffOverview.ts';
import { diffBaseText, editKeepsReviewInSync } from '../diff/compareSession.ts';
import { showConfirmDialog } from './confirmDialog.ts';
import { showSpecColumns } from './specColumns.ts';
import { createChangesController, type ChangesController } from './changesController.ts';
import type { HistoryPanel } from './historyPanel.ts';
import { findBrokenLocalLinkTarget, parseLocalMarkdownLink, resolveWorkspaceFallbackPath, slugifyHeading } from '../markdown/linkSlicer.ts';
import {
  deleteBlockLines,
  detectMergeConflict,
  formatQuoteForChat,
  getSectionLineRange,
  getSectionMoveTargets,
  isRenderableHtmlBlock,
  moveBlockLines,
  parseSpecBlocks,
  replaceFencedBlockContent,
  serializeTableMarkdown,
  spliceBlockLines,
  type SpecBlock,
} from '../markdown/parser.ts';
import { listItemLineRanges, locateListItem } from '../markdown/listItemLines.ts';
import {
  escapeHtml,
  parseYamlFrontmatter,
  renderBlockHtml,
  renderCodeBlockHtml,
  renderInlineMarkdown,
  renderMarkdownDocument,
} from '../markdown/renderer.ts';
import { createBlankTableMarkdown } from '../markdown/richSerializer.ts';
import {
  buildCommentMarkdown,
  buildMultiBlockConversionEdits,
  buildSyntaxSnippet,
  isBlockMarkerPrefix,
  changeCalloutKind,
  toggleTaskAtLine,
  convertBlockSyntax,
  convertSelectedPartInBlock,
  type ConvertSyntaxKind,
  type InsertSyntaxKind,
  type MultiBlockConvertItem,
  type SelectedBlockConversionInput,
} from '../markdown/syntaxTransform.ts';
import {
  computeAutoTableColumnWidths,
  computeFitToWidthColumnWidths,
  serializeTableConfigComment,
} from '../markdown/tableCells.ts';
import {
  createActionBar,
  type ActionBarContext,
  type ActionBarTarget,
  type InlineFormatCommand,
  type TableQuickAction,
} from './actionBar.ts';
import { mountBinaryPreview, mountCurrentBinaryPreview, openImageLightboxLazy } from '../previews/previewRouter.ts';
import {
  getFileBasename,
  getFileExtension,
  isBinaryOrReferencePreview,
  isSpecBrowserFile,
  isPlainTextFile,
} from '../previews/previewTypes.ts';
import type { EditorHandle } from './blockEditor.ts';
import {
  buildFileMetadataEntries,
  createFileMetadataSection,
  renderFileMetadataRowsHtml,
  type FileMetaLoadState,
} from './fileMetadata.ts';
import { iconSvg } from './icons.ts';
import {
  addReviewNote,
  countReviewNotesByPath,
  createReviewNoteId,
  formatReviewNotesForChat,
  formatReviewNoteParts,
  type ReviewNote,
} from '../markdown/reviewNotes.ts';
import { captureSnip, findSnipTarget, startSnipSelection, type SnipTarget } from './snipCapture.ts';
import {
  createReviewTray,
  openReviewNoteComposer,
  formatReviewNotice,
  type AnchorRect,
  type ReviewTrayController,
} from './reviewTray.ts';
import {
  attachLeftTabInteraction,
  closeActiveMoveMenu,
  createLeftTabButton,
} from './leftMoveTab.ts';
import { createDocumentHistory, type HistoryPushOptions } from './documentHistory.ts';
import { createLinkActionController } from './linkPreview.ts';
import { createNavigationHistory, type NavigationEntry } from './navigationHistory.ts';
import { wantsNewTab } from './contextMenu.ts';
import { OUTLINE_MAX_DEPTH, createOutlineDots, markVisuals, type OutlineHeading } from './outlineDots.ts';
import { createBoardPage, type BoardPageController, type BoardPageState } from './boardPage.ts';
import { mergeStatuses, statusRows, type SpecItem } from '../specBoard.ts';
import { headingSections } from '../specFile.ts';
import { specFacts, specSummary, type SpecFact } from '../specSummary.ts';
import { createSpecSource } from '../specSource.ts';
import { isSpecInput } from '../specSidecars.ts';
import { ALL_SPECS, BOARD_VIEW_PATH, buildSpecModel, findDeletedSpecs, specFilePath, type SpecModel } from '../specView.ts';
import { specFolders, specFiles, type SpecFiles } from './specTree.ts';
import { isFolderGone, isInLazy, readFolderTree } from '../specFolders.ts';
import { collectTreeFilePaths } from './fileActivity.ts';
import {
  computeActiveHeadingTrail,
  computeHeadingJumpOffsets,
  headingJumpOffset,
  STICKY_BREADCRUMB_HEIGHT,
  splitFilePath,
  computeStickyTableHeaderOffset,
  computeStickyTableCellOffset,
  computeSettingsPopoverPosition,
  shouldShowStickyTableScrollbar,
  type HeadingLayoutItem,
} from './stickyHeaders.ts';
import {
  addReplyInMarkdown,
  deleteCommentInMarkdown,
  deleteReplyInMarkdown,
  editCommentInMarkdown,
  editReplyInMarkdown,
  extractDocumentComments,
  setCommentStatusInMarkdown,
  type CommentTarget,
  type SpecCommentItem,
} from '../markdown/comments.ts';
import {
  countTextOccurrenceBeforeRange,
  createCommentsController,
} from './commentsPanel.ts';
import DOMPurify from 'dompurify';
import {
  describeLineChanges,
  describeRemovedNotes,
  findRemovedNotes,
  mergeLineEdits,
  restoreNotes,
  type RemovedNote,
} from '../markdown/outsideChanges.ts';
import {
  computeTableWidthKeys,
  pickTableWidths,
  resolveSavedTableWidths,
  type TableWidthKeys,
} from '../markdown/tableWidthKeys.ts';
import { createFrontmatterTable } from './frontmatterTable.ts';
import { frontmatterCandidatePaths, resolveFrontmatterLink } from '../markdown/frontmatterLinks.ts';
import { parentDir, relativePath as relativeFilePath } from './fileManage.ts';
import {
  computeColHandlePosition,
  computeInsertLayout,
  getRowInsertEdgeSide,
  computeTableMenuPosition,
  createInsertHoverStrips,
  deleteTableCols,
  deleteTableRows,
  duplicateTableCols,
  duplicateTableRows,
  findRowCrossingY,
  makeInsertLineClickable,
  moveTableCols,
  moveTableRows,
  computeRowHandlePosition,
  rangeIndices,
  resolveInsertTargetFast,
  setColumnEdgeHot,
  shiftTableRows,
  selectionToCsv,
  selectionToMarkdown,
  toggleIndex,
  type TableData,
} from './tableSelection.ts';
import {
  captureScrollAnchor,
  computeDiagramCacheKey,
  findRestoreTarget,
  type BlockRect,
} from './scrollAnchor.ts';
import type { TableSpotlightHandle } from './tableSpotlight.ts';
import {
  buildViewState,
  decideDirtyRestore,
  layoutFor,
  parseViewState,
  type ViewState,
} from './viewState.ts';
import { createFileBrowser, isMarkdownFile, type FileBrowserController } from './fileBrowser.ts';
import { attachOverlayScrollbar } from './overlayScrollbar.ts';
import { createFileActivityTracker, UPDATING_WINDOW_MS } from './fileActivity.ts';
import { findSpecVisuals, visualsMarkdown, wireframesMarkdown, type SpecVisual } from '../markdown/specVisuals.ts';
import { fileChangeState, isInGitRepo, type FileChangeState } from './fileTreeFilter.ts';
import { applyRootTheme, resolveEffectiveTheme as resolveRootTheme } from './rootTheme.ts';
import { createFindBar } from './findReplace.ts';
import { createWorkbookSearch, mergeTextHits } from '../workbookSearch.ts';
import { clearSelectionFormatting, detectSelectionFormats, findAdjacentTextBlock } from './richEditHelpers.ts';
import {
  replaceCrossBlockSelection,
  spliceMultipleBlocks,
} from '../markdown/crossBlockEdit.ts';
import {
  buildFormattedBlockEdits,
  detectCrossBlockFormats,
  extractBoundaryEdit,
  getEditableContentRoot,
  getSelectedBlockSlices,
  getTextOffsetInElement,
  isRichTextBlockType,
  resolveTextOffsetPoint,
  selectedTextInBlock,
  setSelectionByTextOffsets,
  UI_CHROME_SELECTOR,
  type SelectedBlockSlice,
} from './crossBlockSelection.ts';

type ClipboardToMarkdownModule = typeof import('../markdown/clipboardToMarkdown.ts');
type BlockEditorModule = typeof import('./blockEditor.ts');
type TableEditorModule = typeof import('./tableEditor.ts');
type TableSpotlightModule = typeof import('./tableSpotlight.ts');
type HistoryPanelModule = typeof import('./historyPanel.ts');

let clipboardToMarkdownPromise: Promise<ClipboardToMarkdownModule> | null = null;
let clipboardToMarkdownMod: ClipboardToMarkdownModule | null = null;
function loadClipboardToMarkdown(): Promise<ClipboardToMarkdownModule> {
  if (!clipboardToMarkdownPromise) {
    clipboardToMarkdownPromise = import('../markdown/clipboardToMarkdown.ts')
      .then((mod) => {
        clipboardToMarkdownMod = mod;
        return mod;
      })
      .catch((err) => {
        clipboardToMarkdownPromise = null;
        throw err;
      });
  }
  return clipboardToMarkdownPromise;
}

let blockEditorPromise: Promise<BlockEditorModule> | null = null;
let blockEditorMod: BlockEditorModule | null = null;
function loadBlockEditor(): Promise<BlockEditorModule> {
  if (!blockEditorPromise) {
    blockEditorPromise = import('./blockEditor.ts')
      .then((mod) => {
        blockEditorMod = mod;
        return mod;
      })
      .catch((err) => {
        blockEditorPromise = null;
        throw err;
      });
  }
  return blockEditorPromise;
}

let tableEditorPromise: Promise<TableEditorModule> | null = null;
let tableEditorMod: TableEditorModule | null = null;
function loadTableEditor(): Promise<TableEditorModule> {
  if (!tableEditorPromise) {
    tableEditorPromise = import('./tableEditor.ts')
      .then((mod) => {
        tableEditorMod = mod;
        return mod;
      })
      .catch((err) => {
        tableEditorPromise = null;
        throw err;
      });
  }
  return tableEditorPromise;
}

let tableSpotlightPromise: Promise<TableSpotlightModule> | null = null;
let tableSpotlightMod: TableSpotlightModule | null = null;
function loadTableSpotlight(): Promise<TableSpotlightModule> {
  if (!tableSpotlightPromise) {
    tableSpotlightPromise = import('./tableSpotlight.ts')
      .then((mod) => {
        tableSpotlightMod = mod;
        return mod;
      })
      .catch((err) => {
        tableSpotlightPromise = null;
        throw err;
      });
  }
  return tableSpotlightPromise;
}

let historyPanelPromise: Promise<HistoryPanelModule> | null = null;
let historyPanelMod: HistoryPanelModule | null = null;
function loadHistoryPanel(): Promise<HistoryPanelModule> {
  if (!historyPanelPromise) {
    historyPanelPromise = import('./historyPanel.ts')
      .then((mod) => {
        historyPanelMod = mod;
        return mod;
      })
      .catch((err) => {
        historyPanelPromise = null;
        throw err;
      });
  }
  return historyPanelPromise;
}

/** Captures clipboard image File objects synchronously before an async module load clears DataTransfer. */
function snapshotClipboardImageFiles(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i++) {
      const item = dt.items[i];
      if (item.kind === 'file' && item.type && item.type.toLowerCase().startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  if (files.length === 0 && dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i++) {
      const file = dt.files[i];
      if (file && file.type && file.type.toLowerCase().startsWith('image/')) {
        files.push(file);
      }
    }
  }
  return files;
}

export interface ToolbarSaveUiState {
  canSave: boolean;
  canDiscard: boolean;
  showHistory: boolean;
  canUndo: boolean;
  canRedo: boolean;
  showSaveDot: boolean;
  dirtyStatusText: string;
}

/**
 * Returns true when Ctrl+B should stay inside an editable block, table, or frontmatter input
 * instead of toggling the left Workspace Files drawer.
 */
export function isEditableCtrlBTarget(target: EventTarget | null): boolean {
  const el =
    target && typeof (target as Node).nodeType === 'number'
      ? ((target as Node).nodeType === 1
          ? (target as Element)
          : (target as Node).parentElement)
      : null;
  if (!el || typeof el.closest !== 'function') return false;
  return Boolean(
    el.closest('input, textarea, select, [contenteditable="true"], .sb-editing, .sb-table-editor, .sb-frontmatter-table')
  );
}

/** True when the active document, inline editor, or any mounted diagram has unsaved edits. */
export function shouldPromptBeforeUnload(state: {
  isDirty: boolean;
  activeEditorDirty: boolean;
  hasDirtyDiagrams: boolean;
}): boolean {
  return state.isDirty || state.activeEditorDirty || state.hasDirtyDiagrams;
}

/** How the open buffer stands once an awaited write of `written` to `savedPath` has finished. */
export function settleSave(
  activePath: string,
  currentText: string,
  savedPath: string,
  written: string
): 'other-file' | 'edited-since' | 'saved' {
  if (activePath !== savedPath) return 'other-file';
  return currentText === written ? 'saved' : 'edited-since';
}

/** The clean report the host needs for a file being left while it was last reported dirty. */
export function leavingDirtyReport(lastReportedDirty: boolean, oldPath: string, nextPath: string) {
  if (!lastReportedDirty || oldPath === nextPath) return null;
  return { dirty: false, path: oldPath, content: null, baseText: null };
}

/** Pure state derivation for the top bar's edit cluster (Undo/Redo, Discard, Save). */
export function computeSaveUiState(input: {
  activePath: string;
  isMarkdown: boolean;
  effectiveDirty: boolean;
  hasActiveEditor: boolean;
  canUndo: boolean;
  canRedo: boolean;
}): ToolbarSaveUiState {
  const dirty = Boolean(input.activePath) && input.effectiveDirty;
  return {
    canSave: dirty,
    canDiscard: dirty,
    showHistory: input.isMarkdown && (input.effectiveDirty || input.hasActiveEditor),
    canUndo: input.isMarkdown && input.canUndo,
    canRedo: input.isMarkdown && input.canRedo,
    showSaveDot: dirty,
    dirtyStatusText: dirty ? 'Unsaved changes' : '',
  };
}

/** Below this width the side panel covers the page; the same width is in spec-browser.css. */
const NARROW_PANEL_QUERY = '(max-width: 960px)';

type RightPanelTab = NonNullable<UserSettings['rightPanelTab']>;

export function mountSpecBrowser(container: HTMLElement, adapter: StorageAdapter): void {
  const session = createAppSession();
  let diffEntries: BlockDiffEntry[] = [];
  let diffMode: DiffDisplayMode = 'sticky';
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  let htmlDiagrams: Record<string, string> = {};
  const isOutsideChangeHighlightsEnabled = () => session.settings.outsideChangeHighlights === true;
  let workspaceRoot = '';
  let workspaceName = '';
  let knownFolders: string[] = [];
  let workspaceTree: FileTreeNode[] = [];
  const lazyDirCache = new Map<string, FileTreeNode[]>();
  let searchWithinPath = '';
  const headingCache = new LruCache<string, SearchHeading[]>(50);
  let selectedBlockAnchor: BookmarkAnchor | null = null;
  let selectedBlockLabel = '';
  let activeHomePage: { update(data: HomePageData): void; destroy(): void } | null = null;
  let activeHistoryPage: AccessHistoryPageHandle | null = null;
  let activeSearchPage: SearchPageController | null = null;
  let savedSearchPageState: Partial<SearchPageState> | undefined = undefined;
  const recentSearchQueries: string[] = [];
  let accessHistory: AccessHistoryEntry[] = [];
  let pendingBlockAnchor: BookmarkAnchor | null = null;
  let dismissDiscardUndo: (() => void) | null = null;
  let ideTheme: 'light' | 'dark' = 'light';
  let lastReportedDirty = false;
  // Outside edits (AI agents, other tools) that arrived while the buffer had unsaved work.
  let pendingExternal: string | null = null;
  let keepMineFor: string | null = null;
  /** The open file vanished from the file list (moved, renamed or deleted elsewhere). */
  let activeFileGone = false;
  let showExternalReview = false;
  let removedNotice: { notes: RemovedNote[]; unplaced: RemovedNote[] } | null = null;
  let suppressNextClickBlockId: string | null = null;
  let lazyDiagramHandles: LazyDiagramMountHandle[] = [];
  let hasDetailsBlocks = false;
  let cachedBlocksText: string | null = null;
  let cachedBlocks: SpecBlock[] = [];
  function getParsedBlocks(text: string = session.currentText): SpecBlock[] {
    if (cachedBlocksText === text) return cachedBlocks;
    cachedBlocks = parseSpecBlocks(text);
    cachedBlocksText = text;
    return cachedBlocks;
  }
  function headingsFromBlocks(path: string, blocks: readonly SpecBlock[]): SearchHeading[] {
    const headings: SearchHeading[] = [];
    for (const block of blocks) {
      if (block.type !== 'heading') continue;
      const raw = block.raw.trim();
      const atx = raw.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
      const text = (atx ? atx[1] : raw.replace(/\r?\n\s*(?:=+|-+)\s*$/, '')).trim();
      if (!text) continue;
      const slug = slugifyHeading(text);
      if (!slug) continue;
      headings.push({ path, text, slug, depth: block.depth ?? 1 });
    }
    return headings;
  }
  let activeCodeView: CodeFileView | null = null;
  // Outside change to a standalone diagram file that arrived while the diagram had unsaved edits.
  let diagramDiskPending: string | null = null;
  interface RenderedDiagramEntry {
    key: string;
    path?: string;
    content?: string;
    card: HTMLElement;
    handle: DiagramMountHandle;
    makeKey?: (content: string | undefined, theme: 'light' | 'dark') => string;
  }
  let renderedDiagrams: RenderedDiagramEntry[] = [];
  let lastRenderedPath = '';
  let renderDocSeq = 0;
  let pendingQuoteBlock: SpecBlock | null = null;
  // Review mode: the notes are in memory only, and cleared on exit.
  let reviewHoverEl: HTMLElement | null = null;
  let reviewNotes: ReviewNote[] = [];
  let reviewTray: ReviewTrayController | null = null;
  let reviewComposer: { close(): void } | null = null;
  // Snip PNGs by note id (tray thumbnail + "Copy image"); object URLs revoked when notes go.
  const reviewSnips = new Map<string, { blob: Blob; url: string }>();
  let reviewSnipSeq = 0;
  let reviewSnipSelection: { cancel(): void } | null = null;
  let activeLoadSeq = 0;
  let closeInlineLightbox: (() => void) | null = null;
  let activeSpotlight: { blockId: string; startLine: number; handle: TableSpotlightHandle } | null = null;
  let activeRawMdView: CodeFileView | null = null;
  let rawMdMountSeq = 0;
  let rawDiffTimer: ReturnType<typeof setTimeout> | null = null;
  const destroyRawMdView = () => {
    rawMdMountSeq++;
    if (rawDiffTimer !== null) {
      clearTimeout(rawDiffTimer);
      rawDiffTimer = null;
    }
    activeRawMdView?.destroy();
    activeRawMdView = null;
  };
  /** Browser layout: the file list is a full-height left panel (`drawerPinned` = panel shown, default open). */
  const dockedPanel = adapter.capabilities.dockedFilePanel === true;
  /** VS Code: the host's own "Spec Files" sidebar replaces the in-viewer drawer entirely. */
  const hostFileList = adapter.capabilities.sidebarFileBrowser === true;
  let drawerPinned = dockedPanel;
  let drawerWidth = 280;
  let contentWidth: 'centered' | 'full' = 'full';
  let rightPanelCollapsed = false;
  // In a narrow window the panel starts closed. Its state there is not saved, so it never changes the wide view.
  const narrowPanelMq = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_PANEL_QUERY) : null;
  let narrowPanelOpen = false;
  const RIGHT_PANEL_MIN_WIDTH = 180;
  let rightPanelWidth = 280;
  let rightPanelTab: RightPanelTab = 'outline';
  const gherkinTableBlocks = new Set<string>();
  const wireframeRawBlocks = new Set<string>();
  let activeSelectionHistory: { startLine: number; endLine: number; label: string } | null = null;
  let compareSeq = 0;
  let historyPanel: HistoryPanel | null = null;
  let historyPanelPath = '';
  let historyPanelHostEl: HTMLElement | null = null;
  /** The file whose folder is not in a Git repository: it gets no History section. */
  let notRepoPath = '';
  /** File whose text `lastReviewedText` currently holds ('' while loading or for non-Markdown). */
  let reviewedCopyPath = '';
  let hasReviewedCopy = false;
  /** Last reviewed copy written to (or read from) the host, per file. */
  const persistedReviewed = new LruCache<string, string>(10);
  let pendingReviewedSave: { path: string; text: string } | null = null;
  let reviewedSaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Floating list of files changed since they were last reviewed (null when the host keeps no copies). */
  let changes: ChangesController | null = null;
  let openCommentsCount = 0;
  /** File metadata starts collapsed by default; History starts expanded. */
  let panelMetaOpen = false;
  let panelHistoryOpen = true;
  let detailsCollapsed = false;
  let rawFrontmatter = false;
  let hasRightPanelContent = false;
  let activeOutlineHostEl: HTMLElement | null = null;
  let activeCommentsHostEl: HTMLElement | null = null;
  let activeFileMeta: FileMetadata | null = null;
  let activeFileMetaPath = '';
  let activeFileMetaState: FileMetaLoadState = 'idle';
  let activeFileMetaSeq = 0;
  let drawerHoverTimer: ReturnType<typeof setTimeout> | null = null;
  const collapsedHeadings = new Set<string>();
  /** `<details>` accordions the reader flipped from their default (closed, or open with the `open` attribute). */
  const toggledDetails = new Set<string>();
  const navHistory = createNavigationHistory();
  const RAM_UNDO_WINDOW_SIZE = 3;
  const usesDiskUndoWindow = Boolean(adapter.loadUndoWindow && adapter.saveUndoWindow);
  const docHistory = createDocumentHistory(50, {
    maxRamEntries: usesDiskUndoWindow ? RAM_UNDO_WINDOW_SIZE : 50,
  });
  let pendingUndoSavePath: string | null = null;
  let undoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let undoSaveInFlight: Promise<unknown> = Promise.resolve();
  let historyStepQueue: Promise<void> = Promise.resolve();
  // Tab state kept by the host so a reloaded page (VS Code unloads hidden tabs) comes back as it was left.
  // Nothing is saved until the first load is done, so a half-built page never overwrites good state.
  let viewStateReady = false;
  let startupSettled = false;
  let viewStateTimer: ReturnType<typeof setTimeout> | null = null;
  let lastViewStateSig = '';
  let pendingHeadingSlug: string | null = null;

  container.innerHTML = `
    <div class="sb-root${adapter.capabilities.hostShowsFilePath ? ' sb-host-shows-path' : ''}${dockedPanel ? ' sb-docked' : ''}" data-font-size="medium">
      <div class="sb-toolbar">
        <button class="sb-btn sb-btn-icon" id="sb-drawer-btn" type="button" aria-expanded="false" aria-controls="sb-drawer" ${dockedPanel ? 'aria-pressed="false" aria-label="Toggle side panel" title="Toggle side panel (Ctrl+B)"' : 'aria-label="Files" title="Files (Ctrl+B)"'}${hostFileList ? ' hidden' : ''}>${iconSvg(dockedPanel ? 'panel-left' : 'files', 16)}</button>
        <div class="sb-nav-group" role="group" aria-label="File navigation history">
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-nav-back" type="button" title="Back (Alt+Left)" aria-label="Back" disabled>${iconSvg('arrow-left', 16)}</button>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-nav-forward" type="button" title="Forward (Alt+Right)" aria-label="Forward" disabled>${iconSvg('arrow-right', 16)}</button>
        </div>
        <div class="sb-history-group" id="sb-history-group" role="group" aria-label="Undo and Redo" hidden>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-undo-btn" type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>${iconSvg('undo', 16)}</button>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-redo-btn" type="button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled>${iconSvg('redo', 16)}</button>
        </div>
        <span class="sb-toolbar-sep sb-filepath-sep" aria-hidden="true"></span>
        <div class="sb-addr-slot" id="sb-addr-slot"></div>
        <button class="sb-btn sb-btn-icon sb-open-tabs-trigger" id="sb-open-tabs-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Open tabs" title="Open tabs" hidden>${iconSvg('chevron-down', 16)}<span class="sb-open-tabs-count" aria-hidden="true" hidden></span></button>
        <span class="sb-filepath" id="sb-filepath" title="Select a spec..." hidden><span class="sb-filepath-name">Select a spec...</span></span>
        <span class="sb-sr-only" id="sb-dirty-status" role="status" aria-live="polite"></span>
        <span class="sb-spacer"></span>
        <div class="sb-toolbar-edit-host" id="sb-toolbar-edit-host" hidden></div>
        <div class="sb-toolbar-edit-cluster" id="sb-toolbar-edit-cluster">
          <button class="sb-btn" id="sb-cancel-btn" type="button" title="Discard all unsaved changes in this file" disabled hidden>Discard</button>
          <button class="sb-btn" id="sb-save-btn" type="button" title="Save file (Ctrl+S)" disabled hidden><span class="sb-save-dot" aria-hidden="true"></span><span>Save</span></button>
        </div>
        <span class="sb-toolbar-sep" id="sb-toolbar-edit-sep" aria-hidden="true" hidden></span>
        <div class="sb-toolbar-view-tools" id="sb-toolbar-view-tools">
          <button class="sb-btn" id="sb-open-source-btn" type="button" title="Open diagram source" hidden>Open Source</button>
          <button class="sb-btn sb-review-cta" id="sb-review-btn" type="button" aria-pressed="false" title="Cite to AI: collect notes to paste into the AI chat (Ctrl+Shift+Q)" hidden>${iconSvg('cite', 16)}<span>Cite to AI</span></button>
        </div>
        <button class="sb-btn sb-btn-icon" id="sb-settings-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="sb-settings-pop" aria-label="More options" title="More options">${iconSvg('more', 16)}</button>
        <button class="sb-btn sb-btn-icon" id="sb-right-panel-btn" type="button" aria-pressed="true" aria-controls="sb-right-panel" aria-label="File info and comments panel" title="Show/hide file info and comments" hidden>${iconSvg('panel-right', 16)}</button>
      </div>
      <div class="sb-toast-stack" id="sb-toast-stack">
        <span class="sb-file-activity sb-toast-pill" id="sb-file-activity" role="status" title="This file is being changed outside the browser" hidden>Updating<span class="sb-file-activity-dots" aria-hidden="true"><span></span><span></span><span></span></span></span>
        ${
          adapter.capabilities.readOnly
            ? `<span class="sb-readonly-badge sb-toast-pill" id="sb-readonly-badge" role="status" title="Workspace is opened in read-only mode">Read-only</span>`
            : ''
        }
        <span class="sb-save-status sb-toast-pill" id="sb-save-status" role="status" aria-live="polite"></span>
      </div>
      <div class="sb-drawer-hover-zone" id="sb-drawer-hover-zone" aria-hidden="true"></div>
      <div class="sb-drawer" id="sb-drawer" aria-label="Workspace files">
        <div class="sb-drawer-resizer" id="sb-drawer-resizer" aria-hidden="true"></div>
      </div>
      <div class="sb-menu sb-settings-pop" id="sb-settings-pop" role="menu" aria-label="More options">
        <div>
          <button class="sb-menu-item" id="sb-nav-reload" type="button" role="menuitem" title="Reload page" aria-label="Reload page">
            ${iconSvg('refresh', 15)}
            <span>Reload</span>
          </button>
          ${
            adapter.capabilities.openInTextEditor && adapter.openSourceFile
              ? `<button class="sb-menu-item" id="sb-open-default-viewer-btn" type="button" role="menuitem" title="Open this file in the default VS Code viewer" aria-label="Open in VS Code default viewer">
            ${iconSvg('external', 15)}
            <span>Open in VS Code default viewer</span>
          </button>`
              : ''
          }
          ${
            adapter.openExternal
              ? `<button class="sb-menu-item" id="sb-open-native-app-btn" type="button" role="menuitem" title="Open this file in your default native app" aria-label="Open in Native App">
            ${iconSvg('external', 15)}
            <span>Open in Native App</span>
          </button>`
              : ''
          }
          <button class="sb-menu-item" id="sb-format-btn" type="button" role="menuitem" title="Re-indent this JSON file (Shift+Alt+F)" hidden>
            ${iconSvg('text', 15)}
            <span>Format JSON</span>
            <span class="sb-more-menu-hint" aria-hidden="true">Shift+Alt+F</span>
          </button>
          <button class="sb-menu-item" id="sb-raw-doc-btn" type="button" role="menuitem" aria-pressed="false" aria-label="View raw" title="Show or hide the raw text source of this file">
            ${iconSvg('code', 15)}
            <span>View raw</span>
          </button>
          <button class="sb-menu-item" id="sb-access-history-btn" type="button" role="menuitem" title="Browsing history (Alt+H)" aria-pressed="false">
            ${iconSvg('history', 15)}
            <span>History</span>
            <span class="sb-more-menu-hint" aria-hidden="true">Alt+H</span>
          </button>
          <button class="sb-menu-item" id="sb-export-html-btn" type="button" role="menuitem" title="Export Markdown as a standalone view-only interactive HTML review file">
            ${iconSvg('external', 15)}
            <span>Export HTML</span>
          </button>
          <button class="sb-menu-item" id="sb-import-html-comments-btn" type="button" role="menuitem" title="Import review comments from a saved HTML review file">
            ${iconSvg('save', 15)}
            <span>Import HTML comments…</span>
          </button>
          <div class="sb-more-menu-item-wrap" id="sb-settings-submenu-wrap">
            <button class="sb-menu-item" id="sb-settings-submenu-btn" type="button" role="menuitem" aria-haspopup="menu" aria-expanded="false" aria-controls="sb-settings-submenu">
              ${iconSvg('settings', 15)}
              <span>Settings</span>
              <span class="sb-more-menu-hint" aria-hidden="true">${iconSvg('chevron-right', 14)}</span>
            </button>
            <div class="sb-menu sb-settings-submenu" id="sb-settings-submenu" role="menu" aria-label="Settings" hidden>
              <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Font Size</div>
              <div style="display:flex;gap:6px;margin-bottom:10px;">
                <button class="sb-btn" data-fs="small" type="button">S</button>
                <button class="sb-btn" data-fs="medium" type="button">M</button>
                <button class="sb-btn" data-fs="large" type="button">L</button>
              </div>
              <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Font</div>
              <div style="display:flex;gap:6px;margin-bottom:10px;">
                <button class="sb-btn" data-font-opt="inter" type="button" title="Inter: clear letter shapes with lighter weights">Inter</button>
                <button class="sb-btn" data-font-opt="geist" type="button" title="Geist: clean Swiss sans-serif similar to Apple SF Pro">Geist</button>
                <button class="sb-btn" data-font-opt="vscode" type="button" title="Use the VS Code UI font">VS Code</button>
              </div>
              <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Code font</div>
              <div style="display:flex;gap:6px;margin-bottom:10px;">
                <button class="sb-btn" data-code-font-opt="open-mono" type="button" title="OpenMono: OpenCode monospace font">OpenMono</button>
                <button class="sb-btn" data-code-font-opt="jetbrains" type="button" title="JetBrains Mono: open-source coding font">JetBrains</button>
                <button class="sb-btn" data-code-font-opt="vscode" type="button" title="Use the VS Code editor monospace font">VS Code</button>
              </div>
              <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Theme</div>
              <div style="display:flex;gap:6px;margin-bottom:10px;">
                <button class="sb-btn" data-theme-opt="auto" type="button">Auto</button>
                <button class="sb-btn" data-theme-opt="light" type="button">Light</button>
                <button class="sb-btn" data-theme-opt="dark" type="button">Dark</button>
              </div>
              <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Content width</div>
              <div style="display:flex;gap:6px;margin-bottom:10px;">
                <button class="sb-btn" data-width-opt="centered" type="button">Centered</button>
                <button class="sb-btn" data-width-opt="full" type="button">Full</button>
              </div>
              <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Outside change highlights <span style="font-weight:400;color:var(--sb-muted);">(Beta)</span></div>
              <div style="display:flex;gap:6px;">
                <button class="sb-btn" data-diff-flag="off" type="button" title="Do not track or highlight outside changes">Off</button>
                <button class="sb-btn" data-diff-flag="on" type="button" title="Track and highlight changes made outside the viewer">On</button>
              </div>
              <div id="sb-diff-mode-row" style="margin-top:8px;" hidden>
                <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Highlight duration</div>
                <div style="display:flex;gap:6px;">
                  <button class="sb-btn" data-diff-opt="sticky" type="button" title="Keep highlights until reviewed">Keep</button>
                  <button class="sb-btn" data-diff-opt="flash" type="button" title="Fade highlights after 5 seconds">Fade</button>
                </div>
              </div>
              <div style="font-weight:600;margin:10px 0 6px;font-size:12px;">Pinned bookmarks <span style="font-weight:400;color:var(--sb-muted);">(Beta)</span></div>
              <div style="display:flex;gap:6px;">
                <button class="sb-btn" data-pinned-bm-flag="off" type="button" title="Keep standard bookmarks behavior">Off</button>
                <button class="sb-btn" data-pinned-bm-flag="on" type="button" title="Browse bookmarked folders in place and drag files onto them to move">On</button>
              </div>
              ${
                adapter.capabilities.hostShowsFilePath
                  ? `<div style="font-weight:600;margin:10px 0 6px;font-size:12px;">VS Code breadcrumbs</div>
              <div style="display:flex;gap:6px;">
                <button class="sb-btn" data-crumb-opt="auto" type="button" title="Hide VS Code's breadcrumb bar while this viewer is open (temporarily changes your VS Code setting)">Auto-hide</button>
                <button class="sb-btn" data-crumb-opt="show" type="button" title="Always show VS Code's breadcrumb bar; never change the VS Code setting">Always show</button>
              </div>`
                  : ''
              }
              ${
                adapter.clearAllLocalData
                  ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--sb-border);">
                <div style="font-weight:600;margin-bottom:6px;font-size:12px;">Local data</div>
                <button class="sb-btn" id="sb-clear-local-data-btn" type="button" style="width:100%;color:var(--sb-danger,#dc2626);" title="Remove locally saved settings, history, and cached copies">Clear All Local Data</button>
              </div>`
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
      <div id="sb-conflict-host"></div>
      <div id="sb-notice-host"></div>
      <nav class="sb-spec-path" id="sb-spec-path" aria-label="Spec path" hidden>
        <div class="sb-spec-path-inner"></div>
      </nav>
      <div class="sb-main-layout" id="sb-main-layout">
        <div class="sb-doc" id="sb-doc"></div>
        <aside class="sb-right-panel" id="sb-right-panel" aria-label="File info and comments" hidden></aside>
      </div>
      <nav id="sb-dots" hidden></nav>
      <div class="sb-main-scrollbar sb-overlay-scrollbar" aria-hidden="true" hidden><div class="sb-main-scrollbar-thumb sb-overlay-scrollbar-thumb"></div></div>
    </div>
  `;

  const rootEl = container.querySelector('.sb-root') as HTMLElement;
  const MAX_HOT_MOUNTED_DIAGRAMS = 8;
  const diagramParkHostEl = document.createElement('div');
  diagramParkHostEl.className = 'sb-diagram-park';
  diagramParkHostEl.setAttribute('aria-hidden', 'true');
  diagramParkHostEl.setAttribute('inert', '');
  rootEl.appendChild(diagramParkHostEl);
  const diagramPark = createDiagramPark({
    parkHost: diagramParkHostEl,
    moveNode: (parent, node, before) => moveElementPreservingState(parent, node, before),
    maxMounted: MAX_HOT_MOUNTED_DIAGRAMS,
  });
  const toolbarEl = container.querySelector('.sb-toolbar') as HTMLElement;
  const navBackBtnEl = container.querySelector('#sb-nav-back') as HTMLButtonElement;
  const navForwardBtnEl = container.querySelector('#sb-nav-forward') as HTMLButtonElement;
  const navReloadBtnEl = container.querySelector('#sb-nav-reload') as HTMLButtonElement;
  const accessHistoryBtnEl = container.querySelector('#sb-access-history-btn') as HTMLButtonElement;
  const exportHtmlBtnEl = container.querySelector('#sb-export-html-btn') as HTMLButtonElement;
  const importHtmlCommentsBtnEl = container.querySelector('#sb-import-html-comments-btn') as HTMLButtonElement;
  const settingsSubmenuWrapEl = container.querySelector('#sb-settings-submenu-wrap') as HTMLElement;
  const settingsSubmenuBtnEl = container.querySelector('#sb-settings-submenu-btn') as HTMLButtonElement;
  const settingsSubmenuEl = container.querySelector('#sb-settings-submenu') as HTMLElement;
  const addrSlotEl = container.querySelector('#sb-addr-slot') as HTMLElement;
  const filepathEl = container.querySelector('#sb-filepath') as HTMLElement;
  const fileActivityEl = container.querySelector('#sb-file-activity') as HTMLElement;
  const drawerBtnEl = container.querySelector('#sb-drawer-btn') as HTMLButtonElement;
  const saveBtnEl = container.querySelector('#sb-save-btn') as HTMLButtonElement;
  const cancelBtnEl = container.querySelector('#sb-cancel-btn') as HTMLButtonElement;
  const historyGroupEl = container.querySelector('#sb-history-group') as HTMLElement;
  // Marks tables scrolled sideways (scroll does not bubble, so listen while it travels down).
  container.addEventListener(
    'scroll',
    (e) => {
      const el = e.target as HTMLElement | null;
      if (el?.classList?.contains('spec-table-wrap') || el?.classList?.contains('sb-table-grid-wrap')) {
        el.classList.toggle('is-scrolled-x', el.scrollLeft > 0);
      }
    },
    true
  );
  const undoBtnEl = container.querySelector('#sb-undo-btn') as HTMLButtonElement;
  const redoBtnEl = container.querySelector('#sb-redo-btn') as HTMLButtonElement;
  const saveStatusEl = container.querySelector('#sb-save-status') as HTMLElement;
  const dirtyStatusEl = container.querySelector('#sb-dirty-status') as HTMLElement;
  const editClusterEl = container.querySelector('#sb-toolbar-edit-cluster') as HTMLElement;
  const editSepEl = container.querySelector('#sb-toolbar-edit-sep') as HTMLElement | null;
  const editHostEl = container.querySelector('#sb-toolbar-edit-host') as HTMLElement;
  const settingsBtnEl = container.querySelector('#sb-settings-btn') as HTMLButtonElement;
  const openTabsBtnEl = container.querySelector('#sb-open-tabs-btn') as HTMLButtonElement;
  let openTabsMenu: ReturnType<typeof attachOpenTabsMenu> | null = null;
  const reviewBtnEl = container.querySelector('#sb-review-btn') as HTMLButtonElement;
  const drawerEl = container.querySelector('#sb-drawer') as HTMLElement;
  const drawerHoverZoneEl = container.querySelector('#sb-drawer-hover-zone') as HTMLElement;
  const drawerResizerEl = container.querySelector('#sb-drawer-resizer') as HTMLElement;
  function collectFilePaths(nodes: readonly FileTreeNode[]): string[] {
    const out: string[] = [];
    const walk = (items: readonly FileTreeNode[]) => {
      for (const n of items) {
        if (n.kind === 'file') out.push(normalizePath(n.path).replace(/^\//, ''));
        else if (n.children?.length) walk(n.children);
      }
    };
    walk(nodes);
    return out;
  }

  /** Redraws the Details table when the file list changes, so its links follow moved or renamed files. */
  let refreshDetailsTable: (() => void) | null = null;

  function updateTreePaths(nodes: FileTreeNode[]) {
    const before = session.knownFiles;
    workspaceTree = nodes;
    lazyDirCache.clear();
    session.knownFiles = collectFilePaths(nodes);
    const folders: string[] = [];
    const lazyDirs: string[] = [];
    const collectFolders = (items: readonly FileTreeNode[]) => {
      for (const node of items) {
        if (node.kind === 'dir') {
          const norm = normalizePath(node.path).replace(/^\//, '');
          folders.push(norm);
          if (node.lazy && !node.children?.length) lazyDirs.push(norm);
          if (node.children) collectFolders(node.children);
        }
      }
    };
    collectFolders(nodes);
    knownFolders = folders;
    session.knownLazyDirs = lazyDirs;
    session.knownPaths = collectKnownPaths(nodes);
    verifiedLocalLinkExists.clear();
    markBrokenLinks();
    refreshBookmarksUi();
    // Stays set until the file is reopened or comes back; a file that was never in the list does not count.
    const gone =
      Boolean(session.activePath) &&
      session.knownFiles.length > 0 &&
      !session.knownFiles.includes(session.activePath) &&
      (activeFileGone || before.includes(session.activePath));
    if (gone !== activeFileGone) {
      activeFileGone = gone;
      renderNotices();
    }
    if (before.length !== session.knownFiles.length || before.some((file, i) => file !== session.knownFiles[i])) {
      refreshDetailsTable?.();
    }
    void refreshSpecs();
  }

  function homeHintText(): string {
    return hostFileList
      ? 'Select a specification from the Spec Files sidebar, or search above.'
      : dockedPanel
        ? 'Select a specification from the file panel (Ctrl+B), or search above.'
        : 'Select a specification from the Files drawer (Ctrl+B), or search above.';
  }

  function getRecentFilePaths(): string[] {
    const fromHistory = deriveRecentPaths(accessHistory, 20);
    return fromHistory.length > 0 ? fromHistory : (session.settings.recentFiles ?? []);
  }

  function getEditedRecentPaths(): ReadonlySet<string> {
    const edited = new Set<string>();
    const seen = new Set<string>();
    for (const entry of accessHistory) {
      if (seen.has(entry.path)) continue;
      seen.add(entry.path);
      if (entry.edited) edited.add(entry.path);
    }
    return edited;
  }

  function buildHomePageData(): HomePageData {
    return {
      bookmarks: session.settings.bookmarks ?? [],
      folders: session.settings.bookmarkFolders ?? [],
      recentFiles: getRecentFilePaths(),
      editedPaths: getEditedRecentPaths(),
      title: workspaceName || getFileBasename(workspaceRoot.replace(/[\\/]+$/, '')),
      workspaceRoot,
      knownPaths: session.knownPaths,
      // No hint while the specs are read: the facts about them take its place.
      hintText: specSource && !boardModel && !boardFailed ? undefined : homeHintText(),
      // The map waits for the times, so that its rows do not change places right after they show.
      map: boardModel && boardTimesReady ? { specs: boardModel, changes: readBoardChanges(), times: boardTimes } : null,
    };
  }

  function getResolvedBookmarksForSuggest() {
    return (session.settings.bookmarks ?? []).map((bookmark) => {
      const res = resolveBookmark(bookmark, workspaceRoot, session.knownPaths);
      return res.status === 'ok'
        ? { bookmark, relPath: res.relPath, missing: false }
        : { bookmark, missing: true };
    });
  }

  function getAllCachedHeadings(): SearchHeading[] {
    const all: SearchHeading[] = [];
    for (const list of headingCache.values()) {
      for (const h of list) all.push(h);
    }
    return all;
  }

  /** Empties what belongs to an open document, before a page such as Search takes its place. */
  function clearDocumentView() {
    docEl.style.minHeight = '';
    lastRenderedPath = '';
    conflictHostEl.innerHTML = '';
    hasRightPanelContent = false;
    activeOutlineHostEl = null;
    activeCommentsHostEl = null;
    openCommentsCount = 0;
    commentsController.clearHighlights();
    rightPanelEl.innerHTML = '';
    applyRightPanelLayout();
    if (activeHomePage) {
      activeHomePage.destroy();
      activeHomePage = null;
    }
  }

  function renderAccessHistoryView() {
    clearDocumentView();
    if (activeHistoryPage) {
      activeHistoryPage.update({ entries: accessHistory, knownPaths: session.knownPaths });
    } else {
      activeHistoryPage = mountAccessHistoryPage(
        docEl,
        { entries: accessHistory, knownPaths: session.knownPaths },
        {
          onOpenEntry: (relPath, headingSlug) => openLinkedPath(relPath, headingSlug ?? null),
          onRemoveEntry: (id) => {
            accessHistory = removeHistoryEntry(accessHistory, id);
            void adapter.saveAccessHistory?.(accessHistory);
            activeHistoryPage?.update({ entries: accessHistory, knownPaths: session.knownPaths });
          },
          onClearHistory: (range: ClearHistoryRange) => {
            accessHistory = clearHistoryByRange(accessHistory, range);
            void adapter.saveAccessHistory?.(accessHistory);
            activeHistoryPage?.update({ entries: accessHistory, knownPaths: session.knownPaths });
          },
          onClose: () => closeHistoryView(),
        }
      );
      activeHistoryPage.focusSearch();
    }
    scheduleStickyUpdate();
  }

  function recordRecentSearchQuery(raw: string) {
    const q = raw.trim();
    if (!q) return;
    const lower = q.toLowerCase();
    const existing = recentSearchQueries.findIndex((item) => item.toLowerCase() === lower);
    if (existing !== -1) recentSearchQueries.splice(existing, 1);
    recentSearchQueries.unshift(q);
    if (recentSearchQueries.length > 5) recentSearchQueries.length = 5;
  }

  function destroySearchPage() {
    if (activeSearchPage) {
      savedSearchPageState = activeSearchPage.getState();
      activeSearchPage.destroy();
      activeSearchPage = null;
    }
  }

  function renderSearchView() {
    addressBar.setBookmarked(false, false);
    addressBar.setPath('');
    filepathEl.textContent = '';
    releaseCurrentDiagramsForNavigation();
    clearDocumentView();
    if (activeHistoryPage) {
      activeHistoryPage.destroy();
      activeHistoryPage = null;
    }
    if (activeSearchPage) {
      activeSearchPage.update({
        recentQueries: recentSearchQueries,
        searchScope: session.settings.searchScope ?? 'spec',
      });
    } else {
      activeSearchPage = mountSearchPage(
        docEl,
        {
          recentQueries: recentSearchQueries,
          searchScope: session.settings.searchScope ?? 'spec',
        },
        savedSearchPageState,
        {
          getSuggestions: (query, opts) =>
            suggest(query, {
              files: session.knownFiles,
              folders: knownFolders,
              withinPath: opts.withinPath,
              scope: opts.scope,
              headings: getAllCachedHeadings(),
              recents: getRecentFilePaths(),
              bookmarks: getResolvedBookmarksForSuggest(),
            }),
          searchText: adapter.searchText
            ? (query, opts) => searchFileText(query, opts)
            : undefined,
          getFolderChildren: (dirPath) => getSearchFolderChildren(dirPath),
          loadFolderChildren: adapter.listDir
            ? (dirPath) => loadSearchFolderChildren(dirPath)
            : undefined,
          onSearchScopeChange: (scope) => {
            session.settings = { ...session.settings, searchScope: scope };
            void adapter.saveSettings(session.settings);
          },
          onSelect: (item) => void handleAddressBarSelect(item),
          onSelectInNewTab: (item) => handleAddressBarSelectInNewTab(item),
          onCopyPath: (path) => {
            void adapter.copyToClipboard(path, path);
            flashStatus('Copied path');
          },
          onRecordQuery: (q) => recordRecentSearchQuery(q),
          onStateChange: (next) => {
            savedSearchPageState = next;
          },
          onClose: () => closeSearchView(),
        }
      );
      activeSearchPage.focusSearch();
    }
    scheduleStickyUpdate();
  }

  const searchWorkbooks =
    adapter.readBinary && adapter.getFileInfo
      ? createWorkbookSearch({
          listFiles: () => session.knownFiles,
          readBinary: (path) => adapter.readBinary!(path),
          getFileInfo: (path) => adapter.getFileInfo!(path),
        })
      : null;

  /** Text search of the host, plus the workbooks, which the hosts skip as binary files. */
  async function searchFileText(
    query: string,
    opts: { limit?: number; scope?: 'spec' | 'full'; withinPath?: string; signal?: AbortSignal } = {}
  ) {
    const limit = opts.limit ?? 50;
    const [text, workbook] = await Promise.all([
      adapter.searchText!(query, opts),
      searchWorkbooks?.(query, { limit, withinPath: opts.withinPath, signal: opts.signal }) ?? [],
    ]);
    return mergeTextHits(text, workbook, limit);
  }

  // ---- Spec board -----------------------------------------------------------------

  /** Shared by the file drawer and the board page. */
  const specSource = adapter.readMarkdownFiles ? createSpecSource((paths) => adapter.readMarkdownFiles!(paths), { saved: adapter.savedSpecs }) : null;
  let activeBoardPage: BoardPageController | null = null;
  let boardScope = ALL_SPECS;
  /** Search, cards shown and scroll position, for Back. */
  let savedBoard: { scope: string; state: BoardPageState } | null = null;
  let boardModel: SpecModel | null = null;
  /** What `boardModel` was made of. */
  let boardItems: SpecItem[] | null = null;
  let boardStatuses = '';
  let boardFailed = false;
  /** The same change marks as in the file list, by path. A new map only if a mark changed. */
  let boardChanges: ReadonlyMap<string, FileChangeState> = new Map();
  let boardVisuals: ReadonlyMap<string, readonly SpecVisual[]> = new Map();
  /** The items that `boardVisuals` was made of. */
  let boardVisualsOf: readonly SpecItem[] | null = null;
  /** Specs changed while this tab was hidden. */
  let specsStale = false;
  /** The files in the folders of stories, and what they were made of. */
  let boardFiles: SpecFiles = new Map();
  let boardFilesOf: readonly unknown[] = [];
  /** When the Markdown files last changed, for Home and for the sort by last update. A new map only if a time changed. */
  let boardTimes: ReadonlyMap<string, number> = new Map();
  let boardTimesLoading = false;
  let boardTimesStale = false;
  /** The times were read once, or cannot be read. */
  let boardTimesReady = false;
  /** Specs that were just deleted. They stay on the board for a moment, crossed out. */
  let boardDeleted: SpecItem[] = [];
  let deletedTimer: ReturnType<typeof setTimeout> | null = null;
  let boardSeq = 0;
  let boardTimer: ReturnType<typeof setTimeout> | null = null;

  const boardLabel = (scope: string): string => {
    const node = boardModel?.nodes.get(scope);
    return node ? `Board: ${node.title}` : 'Board';
  };

  function saveSpecSetting(patch: Partial<UserSettings>) {
    session.settings = { ...session.settings, ...patch };
    void adapter.saveSettings(session.settings);
  }

  /** Marks the item in the file drawer, and in the VS Code sidebar through the saved setting. */
  function setBoardScope(scope: string) {
    boardScope = scope;
    fileBrowser.setBoardScope?.(scope);
    if (session.settings.specScope !== scope) saveSpecSetting({ specScope: scope });
  }

  function openBoardView(scope: string) {
    if (session.activePath === BOARD_VIEW_PATH && boardScope === scope) return;
    void loadFile(BOARD_VIEW_PATH, scope);
  }

  const openBoardInNewTab = adapter.openInNewTab
    ? (scope: string) => void adapter.openInNewTab!(BOARD_VIEW_PATH, scope)
    : undefined;

  function destroyBoardPage() {
    if (!activeBoardPage) return;
    savedBoard = { scope: boardScope, state: activeBoardPage.getState() };
    activeBoardPage.destroy();
    activeBoardPage = null;
    saveSpecSetting({ specScope: '' });
  }

  function readBoardChanges(): typeof boardChanges {
    const next = new Map<string, FileChangeState>();
    const read = (path: string | null) => {
      const change = path ? fileBrowser.changeOf(path) : null;
      if (change) next.set(path!, change);
    };
    for (const { path } of boardItems ?? []) read(path);
    for (const visuals of boardVisuals.values()) for (const { path } of visuals) read(path);
    for (const { path } of boardDeleted) if (path) next.set(path, { kind: 'deleted', updating: false });
    if (JSON.stringify([...next]) !== JSON.stringify([...boardChanges])) boardChanges = next;
    return boardChanges;
  }

  /** The summary and metadata of the item on the board. Null for a group, a folder, a table row, or an item without text. */
  function boardAbout(): { summary: string; facts: SpecFact[] } | null {
    const item = boardModel?.items.get(boardScope);
    if (!item?.path || item.row || boardDeleted.includes(item)) return null;
    const text = specSource?.textOf(item.path) ?? '';
    const own = item.heading === null ? text : headingSections(text).get(item.heading) ?? '';
    // A heading alone says nothing more than the title.
    if (!own.replace(/^\s*#.*/, '').trim()) return null;
    const inside = new Set<string>();
    for (const other of boardModel!.items.values()) {
      if (other.path === item.path && other !== item && other.heading !== null && !other.row) inside.add(other.heading);
    }
    // The fields of a file are about the whole file, not about an item inside it.
    return { summary: specSummary(own, inside), facts: item.heading === null ? specFacts(own) : [] };
  }

  /** Reads the times only while Home or the board uses them. Calls during a read lead to one more read. */
  async function refreshBoardTimes() {
    boardTimesStale = true;
    if (boardTimesLoading) return;
    boardTimesLoading = true;
    try {
      while (boardTimesStale && adapter.getFileMtimes && (!session.activePath || (session.activePath === BOARD_VIEW_PATH && session.settings.specSort === 'updated'))) {
        boardTimesStale = false;
        const found = Object.entries(await adapter.getFileMtimes()).filter(([path, time]) => isMarkdownFile(path) && Number.isFinite(time));
        if (found.length === boardTimes.size && found.every(([path, time]) => boardTimes.get(path) === time)) continue;
        boardTimes = new Map(found);
        if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
        else if (boardTimesReady) activeHomePage?.update(buildHomePageData());
      }
    } catch {
      // The last known times stay. Without any, the board uses the ID order.
    } finally {
      boardTimesLoading = false;
      if (!boardTimesReady) {
        boardTimesReady = true;
        activeHomePage?.update(buildHomePageData());
      }
    }
  }

  function readBoardFiles(): SpecFiles {
    if (boardFilesOf[0] !== boardItems || boardFilesOf[1] !== session.knownFiles) {
      boardFilesOf = [boardItems, session.knownFiles];
      const next = specFiles(boardItems ?? [], session.knownFiles);
      if (JSON.stringify([...next]) !== JSON.stringify([...boardFiles])) boardFiles = next;
    }
    return boardFiles;
  }

  /** Column widths of the list, next to those of the tables. */
  const BOARD_WIDTHS = BOARD_VIEW_PATH;
  function saveBoardWidths(widths: number[] | undefined) {
    const { [BOARD_WIDTHS]: _old, ...others } = session.settings.tableColWidths ?? {};
    saveSpecSetting({ tableColWidths: widths ? { ...others, [BOARD_WIDTHS]: widths } : others });
  }

  /** In the same tab, so that Back returns to the board. */
  const openFromBoard = (path: string, heading: string | null) => void loadFile(path, heading);

  function renderBoardView() {
    addressBar.setBookmarked(false, false);
    addressBar.setPath('');
    filepathEl.textContent = '';
    releaseCurrentDiagramsForNavigation();
    clearDocumentView();
    if (activeHistoryPage) {
      activeHistoryPage.destroy();
      activeHistoryPage = null;
    }
    destroySearchPage();
    const data = { model: boardModel, failed: boardFailed, scope: boardScope, sort: session.settings.specSort ?? 'priority', times: adapter.getFileMtimes ? boardTimes : undefined, view: session.settings.specView ?? 'board', changes: readBoardChanges(), visuals: boardVisuals, files: readBoardFiles(), about: boardAbout(), widths: session.settings.tableColWidths?.[BOARD_WIDTHS] };
    if (activeBoardPage) {
      activeBoardPage.update(data);
    } else {
      activeBoardPage = createBoardPage(
        docEl,
        data,
        {
          openFile: openFromBoard,
          previewFile: (path) => {
            linkController.preview(path, undefined, () => docEl.querySelector(`[data-bp-file="${CSS.escape(path)}"]`));
            fileBrowser.markSeen(path);
          },
          openVisuals: (key) => {
            const visuals = boardVisuals.get(key);
            const item = boardModel?.items.get(key);
            if (!visuals || !item?.path) return;
            linkController.previewVisuals(
              item.path,
              visualsMarkdown(visuals),
              { title: `Visuals in ${item.title}`, level: item.level, parts: visuals },
              () => docEl.querySelector(`[data-bp-visuals="${CSS.escape(key)}"]`),
              openFromBoard
            );
            for (const visual of visuals) if (visual.path) fileBrowser.markSeen(visual.path);
          },
          openPreview: (key) => {
            const item = boardModel?.items.get(key);
            if (item?.path) linkController.previewSection(item.path, item.heading, () => docEl.querySelector(`[data-bp-preview="${CSS.escape(key)}"]`));
          },
          peekSpec: (path, heading, findOpener) => {
            linkController.previewSection(path, heading, findOpener, openFromBoard);
            fileBrowser.markSeen(path);
          },
          openScope: openBoardView,
          openFileInNewTab: adapter.openInNewTab ? (path, heading) => void adapter.openInNewTab!(path, heading) : undefined,
          openScopeInNewTab: openBoardInNewTab,
          copyPath: (path) => {
            void adapter.copyToClipboard(path, path);
            flashStatus('Copied path');
          },
          onSortChange: (specSort) => {
            saveSpecSetting({ specSort });
            void refreshBoardTimes();
          },
          onViewChange: (specView) => saveSpecSetting({ specView }),
          openColumns: () => void openColumns(),
          onWidthsChange: saveBoardWidths,
        },
        savedBoard?.scope === boardScope ? savedBoard.state : { scrollTop: 0 },
        {
          get scrollTop() {
            return isContainerScroller ? container.scrollTop : window.scrollY;
          },
          set scrollTop(top) {
            if (isContainerScroller) container.scrollTop = top;
            else window.scrollTo(0, top);
          },
        }
      );
    }
    renderBoardFolder();
    scheduleStickyUpdate();
  }

  /** Home, the Board and the path of an open spec need the specs. */
  const showsSpecs = () =>
    session.activePath === BOARD_VIEW_PATH || !session.activePath || isMarkdownFile(session.activePath);

  function showCurrentSpecs() {
    if (!specSource) return;
    // A new file list calls `refreshSpecs`.
    if (treeStale || !lastTreeFetchMs) void refreshWorkspaceTree().catch(() => specsFailed());
    else void refreshSpecs();
  }

  function specsFailed() {
    if (boardModel) return;
    boardFailed = true;
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    activeHomePage?.update(buildHomePageData());
  }

  function setBoardModel(items: readonly SpecItem[]) {
    boardModel = buildSpecModel(items, session.settings.specStatuses);
    activeHomePage?.update(buildHomePageData());
  }

  /** What the card of each item can show. It needs the texts of the files. */
  function findBoardVisuals(items: readonly SpecItem[]): Map<string, SpecVisual[]> {
    const visuals = new Map<string, SpecVisual[]>();
    /** Items inside one file share its sections. */
    const sections = new Map<string, Map<string, string>>();
    /** The wireframes of linked Markdown files. Another spec shows its own on its own card. */
    const wireframes = new Map<string, string>(items.map(({ path }) => [path ?? '', '']));
    const linkedWireframes = (path: string): string => {
      let found = wireframes.get(path);
      if (found === undefined) wireframes.set(path, (found = wireframesMarkdown(specSource!.textOf(path) ?? '', path)));
      return found;
    };
    for (const { key, path, heading, row } of items) {
      // A table row has no section of its own.
      if (!path || row) continue;
      let text = specSource!.textOf(path) ?? '';
      if (heading !== null) {
        let found = sections.get(path);
        if (!found) sections.set(path, (found = headingSections(text)));
        text = found.get(heading) ?? '';
      }
      const found = findSpecVisuals(text, path, linkedWireframes);
      if (found.length > 0) visuals.set(key, found);
    }
    return visuals;
  }

  function setBoardVisuals(items: readonly SpecItem[]) {
    boardVisuals = findBoardVisuals(items);
    boardVisualsOf = items;
  }

  async function readBoardTexts(items: readonly SpecItem[], seq: number) {
    if (session.activePath !== BOARD_VIEW_PATH || boardVisualsOf === items) return;
    // Without the texts, the board works as before, only without visuals and summary.
    await specSource!.readTexts().catch(() => undefined);
    if (seq !== boardSeq || !specSource!.hasTexts()) return;
    setBoardVisuals(items);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
  }

  async function refreshSpecs() {
    // Before the first file list, an empty result would look like "the item on the board is gone".
    if (!specSource || treeStale || !lastTreeFetchMs || !showsSpecs()) return;
    void refreshBoardTimes();
    const seq = ++boardSeq;
    let items: SpecItem[];
    try {
      const root = session.settings.specFolders?.roots?.[0];
      if (root && session.knownPaths.size > 0 && isFolderGone(root, session.knownPaths, new Set(session.knownLazyDirs))) {
        saveSpecSetting({ specFolders: { ...session.settings.specFolders, roots: [] } });
        fileBrowser.setSpecState?.(session.settings);
      }
      items = await specSource.load(await boardPaths(), session.settings.specFolders);
    } catch {
      if (seq === boardSeq) specsFailed();
      return;
    }
    if (seq !== boardSeq) return;
    const statuses = JSON.stringify(session.settings.specStatuses ?? null);
    if (items === boardItems && statuses === boardStatuses) {
      // A file that is no spec can still be in the folder of a story.
      if (session.activePath === BOARD_VIEW_PATH && boardFilesOf[1] !== session.knownFiles) renderBoardView();
      void readBoardTexts(items, seq);
      return;
    }
    const known = new Set(session.knownFiles);
    for (const item of items) if (item.path) known.add(item.path);
    const gone = findDeletedSpecs([...(boardItems ?? []), ...boardDeleted], items, known);
    if (gone.some((item) => !boardDeleted.includes(item))) scheduleDeletedOut();
    boardDeleted = gone;
    // Saved specs come without texts: the board shows first, and gets the visuals and summary after that.
    if (items !== boardItems && specSource.hasTexts()) setBoardVisuals(items);
    boardItems = items;
    boardStatuses = statuses;
    setBoardModel([...items, ...boardDeleted]);
    boardFailed = false;
    // The item on the board is outside the picked folder, or gone.
    if (boardScope !== ALL_SPECS && !boardModel?.nodes.has(boardScope)) setBoardScope(ALL_SPECS);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    scheduleStickyUpdate();
    updateNavUi();
    void readBoardTexts(items, seq);
  }

  /** The Markdown files of the workspace, plus those of a picked folder that is not read yet. */
  async function boardPaths(): Promise<string[]> {
    const paths = session.knownFiles.filter(isSpecInput);
    const root = session.settings.specFolders?.roots?.[0];
    if (root && adapter.listDir && isInLazy(root, new Set(session.knownLazyDirs))) {
      const inside = await readFolderTree((dir) => adapter.listDir!(dir), root);
      for (const path of collectTreeFilePaths(inside)) if (isSpecInput(path)) paths.push(path);
    }
    return [...new Set(paths)].sort();
  }

  /** Asks which column each status belongs to. The choice counts for the whole workspace, so a picked folder does not narrow the list. */
  async function openColumns() {
    if (!specSource) return;
    let items: SpecItem[];
    try {
      items = await specSource.load(await boardPaths(), { ...session.settings.specFolders, roots: [] });
    } catch {
      flashStatus('Could not read the specs');
      return;
    }
    const answer = await showSpecColumns(rootEl, statusRows(items, session.settings.specStatuses));
    if (!answer) return;
    saveSpecSetting({ specStatuses: mergeStatuses(session.settings.specStatuses, answer.columns, answer.reset) });
    fileBrowser.setSpecState?.(session.settings);
    await refreshSpecs();
    // The board was drawn again, so the new button takes the focus.
    docEl.querySelector<HTMLElement>('[data-bp-columns]')?.focus();
  }

  /** Narrows the sidebar and the board to this folder ('' for all specs). */
  function pickSpecFolder(dir: string) {
    saveSpecSetting({
      specFolders: { ...session.settings.specFolders, roots: dir ? [dir] : [] },
      ...(dir ? { specsOpen: true } : {}),
    });
    fileBrowser.setSpecState?.(session.settings);
    void refreshSpecs();
  }

  /** Above the board: which folder it shows, and the way back to all specs. */
  function renderBoardFolder() {
    docEl.querySelector('.sb-bp-folder')?.remove();
    const root = session.settings.specFolders?.roots?.[0];
    if (!root) return;
    const bar = document.createElement('div');
    bar.className = 'sb-bp-folder';
    bar.innerHTML = `${iconSvg('folder', 14)}<span></span><button type="button" class="sb-btn sb-btn-compact">Show all specs</button>`;
    const label = bar.querySelector('span');
    if (label) label.textContent = `Folder: ${root}`;
    bar.querySelector('button')?.addEventListener('click', () => {
      pickSpecFolder('');
      if (session.activePath === BOARD_VIEW_PATH) renderBoardFolder();
    });
    docEl.prepend?.(bar);
  }

  /** Fades the deleted cards out, then draws the board without them. */
  function scheduleDeletedOut() {
    const DELETED_MS = 5000;
    const FADE_MS = 400;
    if (deletedTimer) clearTimeout(deletedTimer);
    const fade = (on: boolean) => docEl.querySelector('.sb-bp')?.classList.toggle('is-clearing', on);
    fade(false);
    deletedTimer = setTimeout(() => {
      fade(true);
      deletedTimer = setTimeout(() => {
        deletedTimer = null;
        boardDeleted = [];
        setBoardModel(boardItems ?? []);
        if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
        fade(false);
      }, FADE_MS);
    }, DELETED_MS);
  }

  /** New and deleted files also change the file list, which refreshes the specs by itself. */
  function noteSpecChanges(paths: readonly string[]) {
    const changed = paths.filter(isSpecInput);
    if (!specSource || changed.length === 0) return;
    specSource.drop(changed);
    if (boardTimer) clearTimeout(boardTimer);
    boardTimer = setTimeout(() => {
      boardTimer = null;
      // Many hidden tabs must not all read the files again after one change.
      if (isPageHidden()) specsStale = true;
      else void refreshSpecs();
    }, 300);
  }

  function updateAddressBarBookmark() {
    if (session.activePath === HISTORY_VIEW_PATH) {
      renderAccessHistoryView();
      return;
    }
    if (session.activePath === SEARCH_VIEW_PATH) {
      renderSearchView();
      return;
    }
    if (session.activePath === BOARD_VIEW_PATH) {
      renderBoardView();
      return;
    }

    if (activeHistoryPage) {
      activeHistoryPage.destroy();
      activeHistoryPage = null;
    }
    destroySearchPage();

    if (!session.activePath) {
      addressBar.setBookmarked(false, false);
      return;
    }
    const absPath = toAbsPath(workspaceRoot, session.activePath);
    const existing =
      findBookmark(session.settings.bookmarks ?? [], absPath, selectedBlockAnchor ?? undefined) ??
      findBookmark(session.settings.bookmarks ?? [], absPath, undefined);
    addressBar.setBookmarked(Boolean(existing), true);
  }

  function refreshBookmarksUi() {
    fileBrowser.setBookmarksData({
      bookmarks: session.settings.bookmarks ?? [],
      folders: session.settings.bookmarkFolders ?? [],
      workspaceRoot,
      knownPaths: session.knownPaths,
    });
    updateAddressBarBookmark();
    if (!session.activePath && activeHomePage) {
      activeHomePage.update(buildHomePageData());
    }
  }

  function updateBookmarkSettings(mutator: (current: UserSettings) => UserSettings) {
    const next = mutator(session.settings);
    const prunedRecents = pruneRecentBookmarks(next.recentBookmarks, next.bookmarks ?? []);
    session.settings = { ...next, recentBookmarks: prunedRecents };
    void adapter.saveSettings(session.settings);
    refreshBookmarksUi();
  }

  function recordFileAccess(relPath: string, headingSlug?: string | null) {
    if (!relPath || isSpecialView(relPath)) return;
    accessHistory = recordVisit(accessHistory, { path: relPath, headingSlug: headingSlug ?? null });
    void adapter.saveAccessHistory?.(accessHistory);
    if (!session.activePath && activeHomePage) {
      activeHomePage.update(buildHomePageData());
    }
    if (session.activePath === HISTORY_VIEW_PATH && activeHistoryPage) {
      activeHistoryPage.update({ entries: accessHistory, knownPaths: session.knownPaths });
    }
  }

  function markFileAccessEdited(relPath: string) {
    if (!relPath || isSpecialView(relPath)) return;
    accessHistory = markVisitEdited(accessHistory, relPath);
    void adapter.saveAccessHistory?.(accessHistory);
    if (!session.activePath && activeHomePage) {
      activeHomePage.update(buildHomePageData());
    }
    if (session.activePath === HISTORY_VIEW_PATH && activeHistoryPage) {
      activeHistoryPage.update({ entries: accessHistory, knownPaths: session.knownPaths });
    }
  }

  function openSearchView(opts?: { query?: string; withinPath?: string; recordHistory?: boolean }) {
    if (opts?.query !== undefined || opts?.withinPath !== undefined) {
      savedSearchPageState = {
        query: opts.query ?? savedSearchPageState?.query ?? '',
        withinPath: opts.withinPath ?? '',
        activeTab: 'all',
        expandedGroups: [],
        expandedFolders: [],
        collapsedSections: [],
        collapsedTextFiles: [],
        expandedTextFiles: [],
        withinBackStack: [],
      };
      if (activeSearchPage) {
        activeSearchPage.destroy();
        activeSearchPage = null;
      }
    }
    if (session.activePath === SEARCH_VIEW_PATH) {
      renderSearchView();
      activeSearchPage?.focusSearch();
      return;
    }
    void loadFile(SEARCH_VIEW_PATH, null, { recordHistory: opts?.recordHistory });
  }

  function closeSearchView() {
    if (session.activePath !== SEARCH_VIEW_PATH) return;
    if (navHistory.canGoBack()) {
      navigateBack();
    } else {
      void loadFile('', null);
    }
  }

  function openHistoryView(options?: { recordHistory?: boolean }) {
    if (session.activePath === HISTORY_VIEW_PATH) {
      activeHistoryPage?.focusSearch();
      return;
    }
    void loadFile(HISTORY_VIEW_PATH, null, options);
  }

  const historyToggleHost: HistoryViewToggleHost = {
    getActivePath: () => session.activePath,
    canGoBack: () => navHistory.canGoBack(),
    goBack: () => navigateBack(),
    openHome: () => void loadFile('', null),
    openHistory: () => openHistoryView(),
  };

  function closeHistoryView() {
    closeHistoryViewState(historyToggleHost);
  }

  function toggleHistoryView() {
    toggleHistoryViewState(historyToggleHost);
  }

  function recordRecentFile(relPath: string) {
    if (!relPath) return;
    const nextRecents = touchRecent(session.settings.recentFiles, relPath, 20);
    if (
      session.settings.recentFiles?.length === nextRecents.length &&
      session.settings.recentFiles.every((v, i) => v === nextRecents[i])
    ) {
      return;
    }
    session.settings = { ...session.settings, recentFiles: nextRecents };
    void adapter.saveSettings(session.settings);
    if (!session.activePath && activeHomePage) {
      activeHomePage.update(buildHomePageData());
    }
  }

  function recordRecentBookmark(id: string) {
    if (!id) return;
    const nextRecents = touchRecent(session.settings.recentBookmarks, id, 10);
    if (
      session.settings.recentBookmarks?.length === nextRecents.length &&
      session.settings.recentBookmarks.every((v, i) => v === nextRecents[i])
    ) {
      return;
    }
    session.settings = { ...session.settings, recentBookmarks: nextRecents };
    void adapter.saveSettings(session.settings);
    if (!session.activePath && activeHomePage) {
      activeHomePage.update(buildHomePageData());
    }
  }

  function showBookmarkRemovedUndo(removed: Bookmark) {
    showUndoStatus('Bookmark removed', 5000, () => {
      updateBookmarkSettings((cur) => {
        const list = cur.bookmarks ?? [];
        if (list.some((b) => b.id === removed.id)) return cur;
        return { ...cur, bookmarks: [...list, removed] };
      });
      flashStatus('Bookmark restored');
    });
  }

  /** Shows a short message with an Undo button. Returns a function that removes this message early. */
  function showUndoStatus(message: string, durationMs: number, onUndo: () => void): () => void {
    const text = document.createElement('span');
    text.textContent = message;
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'sb-btn sb-btn-compact';
    undoBtn.textContent = 'Undo';
    const dismiss = () => {
      clearTimeout(timer);
      // A newer message may have replaced this one already.
      if (saveStatusEl.contains(undoBtn)) saveStatusEl.textContent = '';
    };
    const timer = setTimeout(dismiss, durationMs);
    undoBtn.addEventListener('click', () => {
      dismiss();
      onUndo();
    });
    saveStatusEl.classList.remove('dirty');
    saveStatusEl.replaceChildren(text, undoBtn);
    pulseElement(saveStatusEl);
    return dismiss;
  }

  /** Open the full-screen Search page limited to a folder. */
  function searchInFolder(relPath: string) {
    openSearchView({ query: '', withinPath: relPath });
  }

  function revealFolderPath(relPath: string) {
    if (adapter.capabilities.sidebarFileBrowser && adapter.revealFolder) {
      void adapter.revealFolder(relPath);
      return;
    }
    const doReveal = () => {
      fileBrowser.revealFolder(relPath);
    };
    if (!dockedPanel && !drawerEl.classList.contains('open')) {
      void toggleDrawer(true).then(doReveal);
    } else if (dockedPanel && !drawerPinned) {
      void toggleDrawer(true).then(doReveal);
    } else {
      doReveal();
    }
  }

  /** A bookmark that opens a folder as specs. */
  function showFolderSpecs(relPath: string) {
    if (adapter.capabilities.sidebarFileBrowser) {
      // The VS Code sidebar is another page: it follows the saved setting.
      pickSpecFolder(relPath);
      void adapter.revealFolder?.(relPath);
      return;
    }
    const open = () => {
      fileBrowser.openAsSpecs?.(relPath);
    };
    if (!drawerEl.classList.contains('open') || (dockedPanel && !drawerPinned)) void toggleDrawer(true).then(open);
    else open();
  }

  function scrollToBlockAnchor(anchor: BookmarkAnchor | null | undefined) {
    if (!anchor) return;
    if (anchor.headingSlug) {
      scrollToHeadingSlug(anchor.headingSlug);
      return;
    }
    requestAnimationFrame(() => {
      const blocks = Array.from(docEl.querySelectorAll<HTMLElement>('.sb-block[data-block-idx]'));
      if (blocks.length === 0) return;
      const texts = blocks.map((el) => el.textContent ?? '');
      const idx = findBlockIndex(anchor, texts);
      if (idx < 0 || !blocks[idx]) return;
      const target = blocks[idx];
      revealIfSectionHidden(target);
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      pulseElement(target);
    });
  }

  function openBookmark(bookmark: Bookmark, resolution: BookmarkResolution) {
    if (resolution.status === 'missing') {
      flashStatus(`Not in this workspace: ${bookmark.label}`);
      return;
    }
    recordRecentBookmark(bookmark.id);
    if (opensAsSpecs(bookmark)) {
      showFolderSpecs(resolution.relPath);
      return;
    }
    if (bookmark.kind === 'dir') {
      revealFolderPath(resolution.relPath);
      return;
    }
    const slug = bookmark.anchor?.headingSlug ?? null;
    const hasBlockTarget = Boolean(!slug && (bookmark.anchor?.blockIndex !== undefined || bookmark.anchor?.textHint));
    if (resolution.relPath === session.activePath) {
      if (slug) scrollToHeadingSlug(slug);
      else if (hasBlockTarget) scrollToBlockAnchor(bookmark.anchor);
      return;
    }
    pendingBlockAnchor = hasBlockTarget ? bookmark.anchor ?? null : null;
    openLinkedPath(resolution.relPath, slug);
  }

  function addBookmarkFromTree(relPath: string, kind: 'file' | 'dir', specs?: boolean) {
    const absPath = toAbsPath(workspaceRoot, relPath);
    const label = getFileBasename(relPath) || relPath || workspaceRoot || 'Workspace';
    let created: Bookmark | null = null;
    updateBookmarkSettings((cur) => {
      const res = addBookmark(cur.bookmarks ?? [], { absPath, kind, label, ...(specs ? { specs } : {}) });
      created = res.bookmark;
      return { ...cur, bookmarks: res.list };
    });
    if (created) {
      void adapter.copyToClipboard(clipboardText(created), label);
      flashStatus('Bookmarked and copied path');
    }
  }

  function toggleCurrentPageBookmark() {
    if (!session.activePath) return;
    const absPath = toAbsPath(workspaceRoot, session.activePath);
    const anchor = selectedBlockAnchor ?? undefined;
    const existing =
      findBookmark(session.settings.bookmarks ?? [], absPath, anchor) ??
      findBookmark(session.settings.bookmarks ?? [], absPath, undefined);
    if (existing) {
      updateBookmarkSettings((cur) => ({
        ...cur,
        bookmarks: removeBookmark(cur.bookmarks ?? [], existing.id),
      }));
      showBookmarkRemovedUndo(existing);
      return;
    }
    const label =
      selectedBlockLabel ||
      anchor?.textHint ||
      anchor?.headingSlug ||
      getFileBasename(session.activePath) ||
      session.activePath;
    let created: Bookmark | null = null;
    updateBookmarkSettings((cur) => {
      const res = addBookmark(cur.bookmarks ?? [], {
        absPath,
        kind: 'file',
        anchor,
        label,
      });
      created = res.bookmark;
      return { ...cur, bookmarks: res.list };
    });
    if (created) {
      void adapter.copyToClipboard(clipboardText(created), label);
      flashStatus('Bookmarked and copied path');
    }
  }

  function openTypedPath(typedPath: string) {
    let raw = typedPath.trim();
    if (!raw) return;
    const mdMatch = raw.match(/^!?\[[^\]]*\]\(([^)]+)\)$/);
    if (mdMatch) raw = mdMatch[1].trim();
    if (raw.startsWith('<') && raw.endsWith('>')) raw = raw.slice(1, -1).trim();
    const titleMatch = raw.match(/^(.*?)\s+(?:"[^"]*"|'[^']*')$/);
    if (titleMatch) raw = titleMatch[1].trim();
    const hashIdx = raw.indexOf('#');
    const pathPart = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
    const headingSlug = hashIdx >= 0 ? raw.slice(hashIdx + 1).trim() || null : null;
    const clean = normalizePath(pathPart).replace(/^\.\//, '').replace(/^\//, '');
    if (!clean) {
      if (headingSlug) scrollToHeadingSlug(headingSlug);
      return;
    }
    if (clean === session.activePath) {
      if (headingSlug) scrollToHeadingSlug(headingSlug);
      return;
    }
    void loadFile(clean, headingSlug);
  }

  /**
   * A search result on the board. Items above a story open
   * their board. Stories and places in a file open in this tab, so Back returns to the board.
   * False: the result opens as anywhere else.
   */
  async function openSearchResultInSpecs(item: SuggestItem): Promise<boolean> {
    if (!specSource || session.activePath !== BOARD_VIEW_PATH) return false;
    const bm = item.group === 'bookmarks' ? (session.settings.bookmarks ?? []).find((b) => b.id === item.bookmarkId) : undefined;
    const resolved = bm && resolveBookmark(bm, workspaceRoot, session.knownPaths);
    if (resolved?.status === 'missing' || (bm && opensAsSpecs(bm))) return false;
    const path = resolved?.relPath ?? item.path;
    const isDir = (bm?.kind ?? item.kind) === 'dir';
    if (!isDir && !isSpecBrowserFile(path)) return false;
    const slug = bm?.anchor?.headingSlug ?? item.headingSlug ?? null;
    const inFile = !isDir && Boolean(slug || item.line || bm?.anchor);
    // The open file: only scroll, as anywhere else.
    if (inFile && path === session.activePath && !item.line) return false;
    if (!inFile) {
      const from = activeLoadSeq;
      const items = await specSource
        .load(session.knownFiles.filter(isSpecInput).sort(), session.settings.specFolders)
        .catch((): SpecItem[] => []);
      // The user opened something else in the meantime.
      if (from !== activeLoadSeq) return true;
      const spec = isDir ? specFolders(items).get(path) : items.find((found) => found.key === path);
      if (!spec || (spec.level === 'story' && !spec.path)) return false;
      if (bm) recordRecentBookmark(bm.id);
      if (spec.level !== 'story') openBoardView(spec.key);
      else if (spec.path !== session.activePath) void loadFile(spec.path!);
      return true;
    }
    if (bm) {
      recordRecentBookmark(bm.id);
      pendingBlockAnchor = slug ? null : (bm.anchor ?? null);
    }
    void loadFile(path, slug, item.line ? { line: item.line } : undefined);
    return true;
  }

  async function handleAddressBarSelect(item: SuggestItem) {
    if (await openSearchResultInSpecs(item)) return;
    if (item.group === 'bookmarks') {
      const bm = (session.settings.bookmarks ?? []).find((b) => b.id === item.bookmarkId);
      if (bm) {
        const res = resolveBookmark(bm, workspaceRoot, session.knownPaths);
        openBookmark(bm, res);
        return;
      }
    }
    if (item.kind === 'dir') {
      revealFolderPath(item.path);
      return;
    }
    if (!isSpecBrowserFile(item.path) && adapter.openInNewTab) {
      void adapter.openInNewTab(item.path, item.headingSlug ?? null, session.activePath);
      return;
    }
    if (session.activePath === SEARCH_VIEW_PATH) {
      void loadFile(item.path, item.headingSlug ?? null, item.line ? { line: item.line } : undefined);
      return;
    }
    openLinkedPath(item.path, item.headingSlug ?? null);
  }

  function handleAddressBarSelectInNewTab(item: SuggestItem) {
    if (item.kind === 'dir') {
      revealFolderPath(item.path);
      return;
    }
    let relPath = item.path;
    let headingSlug: string | null = item.headingSlug ?? null;
    if (item.group === 'bookmarks') {
      const bm = (session.settings.bookmarks ?? []).find((b) => b.id === item.bookmarkId);
      if (bm) {
        const res = resolveBookmark(bm, workspaceRoot, session.knownPaths);
        if (res.status === 'missing') {
          flashStatus(`Not in this workspace: ${bm.label}`);
          return;
        }
        recordRecentBookmark(bm.id);
        if (bm.kind === 'dir') {
          revealFolderPath(res.relPath);
          return;
        }
        relPath = res.relPath;
        headingSlug = bm.anchor?.headingSlug ?? null;
      }
    }
    if (adapter.openInNewTab) {
      void adapter.openInNewTab(relPath, headingSlug, session.activePath);
      return;
    }
    openLinkedPath(relPath, headingSlug);
  }

  function getSearchFolderChildren(dirPath: string) {
    const norm = normalizePath(dirPath).replace(/^\//, '');
    const cached = lazyDirCache.get(norm);
    if (cached) return cached;
    const node = findDirNode(workspaceTree, norm);
    if (!node) return [];
    if (node.lazy && !node.children?.length) return undefined;
    return node.children ?? [];
  }

  async function loadSearchFolderChildren(dirPath: string) {
    const norm = normalizePath(dirPath).replace(/^\//, '');
    const children = await adapter.listDir!(norm);
    lazyDirCache.set(norm, children);
    const node = findDirNode(workspaceTree, norm);
    if (node) {
      node.children = children;
      node.lazy = false;
    }
    return children;
  }

  const addressBar = createAddressBar(document, {
    getSuggestions: (query) =>
      suggest(query, {
        files: session.knownFiles,
        folders: knownFolders,
        withinPath: searchWithinPath || undefined,
        scope: session.settings.searchScope ?? 'spec',
        headings: getAllCachedHeadings(),
        recents: getRecentFilePaths(),
        bookmarks: getResolvedBookmarksForSuggest(),
      }),
    getSearchScope: () => session.settings.searchScope ?? 'spec',
    onSearchScopeChange: (scope) => {
      session.settings = { ...session.settings, searchScope: scope };
      void adapter.saveSettings(session.settings);
    },
    getSearchWithin: () => searchWithinPath,
    onSearchWithinChange: (path) => {
      searchWithinPath = path;
    },
    getFolderChildren: (dirPath) => getSearchFolderChildren(dirPath),
    loadFolderChildren: adapter.listDir ? (dirPath) => loadSearchFolderChildren(dirPath) : undefined,
    searchText: adapter.searchText
      ? async (query, opts) => {
          const textHits = await searchFileText(query, {
            signal: opts?.signal,
            limit: 50,
            scope: session.settings.searchScope ?? 'spec',
            withinPath: searchWithinPath || undefined,
          });
          return suggest(query, {
            files: session.knownFiles,
            textHits,
            withinPath: searchWithinPath || undefined,
            scope: session.settings.searchScope ?? 'spec',
          }).filter((g) => g.kind === 'text');
        }
      : undefined,
    onSelect: (item) => void handleAddressBarSelect(item),
    onSelectInNewTab: (item) => handleAddressBarSelectInNewTab(item),
    onOpenPath: (typedPath) => openTypedPath(typedPath),
    onFullSearch: (query, withinPath) => {
      if (query.trim()) recordRecentSearchQuery(query);
      openSearchView({ query, withinPath });
    },
    onToggleBookmark: () => toggleCurrentPageBookmark(),
    onCopyPath: (path) => {
      void adapter.copyToClipboard(path, path);
      flashStatus('Copied address');
    },
    onGoHome: adapter.capabilities.hostShowsFilePath
      ? undefined
      : () => {
          void loadFile('');
        },
  });
  addrSlotEl.appendChild(addressBar.el);

  async function confirmDeleteBookmarkFolder(
    folder: BookmarkFolder,
    hasChildren: boolean
  ): Promise<DeleteFolderMode | null> {
    if (!hasChildren) return 'move-up';
    const choice = await showConfirmDialog(rootEl, {
      title: `Delete folder "${folder.name}"?`,
      message: 'This bookmark folder contains items. Choose what to do with its contents.',
      buttons: [
        { id: 'move-up', label: 'Move contents up', primary: true },
        { id: 'delete-all', label: 'Delete all', danger: true },
      ],
    });
    if (choice === 'move-up' || choice === 'delete-all') return choice;
    return null;
  }

  let treeStale = false;
  let lastTreeFetchMs = 0;
  /** Set by hosts that hide the tab without hiding the document (VS Code). */
  let tabHiddenByHost = false;
  const isPageHidden = () => tabHiddenByHost || document.visibilityState === 'hidden';
  const refreshWorkspaceTree = async () => {
    const nodes = await adapter.listTree();
    lastTreeFetchMs = Date.now();
    treeStale = false;
    updateTreePaths(nodes);
    return nodes;
  };

  type AppFileBrowser = Omit<FileBrowserController, 'el' | 'headerActionsEl' | 'searchEl' | 'runMenuAction'>;

  // The file browser is the shared component (also the VS Code sidebar view).
  // When the host renders its own sidebar file list, skip mounting the hidden DOM tree,
  // outline/bookmarks panes, ResizeObserver, and heading cache; keep only lightweight
  // activity tracking for the toolbar pulse indicator and single-call tree refresh.
  let drawerSearchEl: HTMLInputElement | null = null;
  let fileBrowser: AppFileBrowser;
  if (hostFileList) {
    const activity = createFileActivityTracker();
    const activityTimers = new Map<string, ReturnType<typeof setTimeout>>();
    let treeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleTreeRefresh = () => {
      treeStale = true;
      if (isPageHidden()) return;
      if (treeRefreshTimer) clearTimeout(treeRefreshTimer);
      treeRefreshTimer = setTimeout(() => {
        treeRefreshTimer = null;
        if (isPageHidden()) return;
        void refreshWorkspaceTree().catch(() => {});
      }, 300);
    };
    const scheduleActivityClear = (path: string, delayMs: number) => {
      clearTimeout(activityTimers.get(path));
      activityTimers.set(
        path,
        setTimeout(() => {
          activityTimers.delete(path);
          updateFileActivityUi();
        }, delayMs)
      );
    };
    const noop = () => {};
    // The host's sidebar has its own copy. This one is for the marks on the board.
    let gitChanges = new Map<string, GitWorkingChange>();
    let gitSetup: GitSetupState | null = null;
    const applyGitChanges = (changes: readonly GitWorkingChange[]) => {
      gitChanges = new Map(changes.map((c) => [c.path, c]));
      updateFileActivityUi();
    };
    let gitAsked = false;
    const askGit = () => {
      if (gitAsked) return;
      gitAsked = true;
      adapter.git?.onStatusChanged?.(applyGitChanges);
      void adapter.git?.getSetupState?.().then((state) => {
        gitSetup = state;
        updateFileActivityUi();
      }).catch(noop);
      void adapter.git?.getStatus?.().then(applyGitChanges).catch(noop);
    };
    fileBrowser = {
      async reload() {
        if (isPageHidden()) {
          treeStale = true;
          return;
        }
        await refreshWorkspaceTree().catch(() => {});
      },
      render: noop,
      setActivePath(path) {
        if (path) activity.markSeen(path);
        updateFileActivityUi();
      },
      setBookmarksData: noop,
      setBookmarksState: noop,
      revealFolder: noop,
      setExpandedDirs: () => false,
      recordActivity(path, kind = 'changed', ageMs = 0) {
        activity.record(path, session.activePath, kind, Date.now() - ageMs);
        updateFileActivityUi();
        if (kind === 'created' || kind === 'deleted') scheduleTreeRefresh();
        if (ageMs < UPDATING_WINDOW_MS) {
          scheduleActivityClear(path, UPDATING_WINDOW_MS + 50 - ageMs);
        }
      },
      recordActivityBatch(events) {
        const now = Date.now();
        let treeMutated = false;
        for (const ev of events) {
          activity.record(ev.path, session.activePath, ev.kind, now);
          scheduleActivityClear(ev.path, UPDATING_WINDOW_MS + 50);
          if (ev.kind === 'created' || ev.kind === 'deleted') treeMutated = true;
        }
        if (treeMutated) scheduleTreeRefresh();
        if (events.length > 0) updateFileActivityUi();
      },
      isUpdating: (path) => activity.isUpdating(path),
      changeOf(path) {
        askGit(); // Only the board and Home ask, so other pages do not run Git.
        return fileChangeState(activity.stateOf(path), gitChanges.get(path), isInGitRepo(parentDir(path), gitSetup));
      },
      markSeen(path) {
        activity.markSeen(path);
        updateFileActivityUi();
      },
      setReviewState: noop,
    };
  } else {
    // Drawer-only extras: pin and close buttons, the resizer, hover/overlay behaviour.
    const mountedBrowser = createFileBrowser(document, {
      getWorkspaceRoot: () => workspaceRoot,
      searchFolder: searchInFolder,
      listTree: refreshWorkspaceTree,
      listDir: adapter.listDir ? (path) => adapter.listDir!(path) : undefined,
      open: (path, headingSlug, opts) => {
        if (!dockedPanel && !drawerPinned) void toggleDrawer(false);
        // Files the spec browser cannot show open in the editor's own viewer (the host decides how).
        if (!isSpecBrowserFile(path) && adapter.openInNewTab) void adapter.openInNewTab(path);
        else if (opts?.compareHead && isMarkdownFile(path)) void openFileWithCompareHead(path, headingSlug);
        else void loadFile(path, headingSlug);
      },
      openInNewTab: adapter.openInNewTab
        ? (path, headingSlug) => void adapter.openInNewTab!(path, headingSlug, session.activePath)
        : undefined,
      openNativeDiff: adapter.openNativeDiff ? (path) => adapter.openNativeDiff!(path) : undefined,
      getGitStatus: adapter.git?.getStatus ? () => adapter.git!.getStatus!() : undefined,
      getGitSetupState: adapter.git?.getSetupState ? () => adapter.git!.getSetupState!() : undefined,
      initGitFolders: adapter.git?.initFolders ? (paths, dontAsk) => adapter.git!.initFolders!(paths, dontAsk) : undefined,
      setGitSetupDontAsk: adapter.git?.setSetupDontAsk ? (v) => adapter.git!.setSetupDontAsk!(v) : undefined,
      onGitStatusChanged: adapter.git?.onStatusChanged ? (cb) => adapter.git!.onStatusChanged!(cb) : undefined,
      suggestCommitMessage: adapter.git?.suggestCommitMessage
        ? (repoRoot) => adapter.git!.suggestCommitMessage!(repoRoot)
        : undefined,
      commitAndPush: adapter.git?.commitAndPush ? (opts) => adapter.git!.commitAndPush!(opts) : undefined,
      discardChanges: adapter.git?.discardChanges ? (path, repoRoot) => adapter.git!.discardChanges!(path, repoRoot) : undefined,
      getFileMtimes: adapter.getFileMtimes ? () => adapter.getFileMtimes!() : undefined,
      saveFileSort: (fileSort) => {
        session.settings = { ...session.settings, fileSort };
        void adapter.saveSettings(session.settings);
      },
      saveHiddenPaths: (hiddenPaths) => {
        session.settings = { ...session.settings, hiddenPaths };
        void adapter.saveSettings(session.settings);
      },
      showNotice: (msg) => flashStatus(msg),
      saveExpandedDirs: (dirs) => {
        session.settings = { ...session.settings, expandedDirs: dirs };
        void adapter.saveSettings(session.settings);
      },
      saveBrowseState: (state) => {
        session.settings = { ...session.settings, ...state };
        void adapter.saveSettings(session.settings);
      },
      bookmarks: {
        openBookmark,
        addBookmarkFromTree,
        createFolder: (name, parentId) => {
          updateBookmarkSettings((cur) => ({
            ...cur,
            bookmarkFolders: addFolder(cur.bookmarkFolders ?? [], name, parentId).folders,
          }));
        },
        renameBookmark: (id, name) => {
          updateBookmarkSettings((cur) => ({
            ...cur,
            bookmarks: renameBookmark(cur.bookmarks ?? [], id, name),
          }));
        },
        removeBookmark: (id) => {
          updateBookmarkSettings((cur) => ({
            ...cur,
            bookmarks: removeBookmark(cur.bookmarks ?? [], id),
          }));
        },
        renameFolder: (id, name) => {
          updateBookmarkSettings((cur) => ({
            ...cur,
            bookmarkFolders: renameFolder(cur.bookmarkFolders ?? [], id, name),
          }));
        },
        deleteFolder: (id, mode) => {
          updateBookmarkSettings((cur) => {
            const res = deleteFolder(cur.bookmarkFolders ?? [], cur.bookmarks ?? [], id, mode);
            return { ...cur, bookmarkFolders: res.folders, bookmarks: res.bookmarks };
          });
        },
        moveBookmark: (id, targetFolderId) => {
          updateBookmarkSettings((cur) => ({
            ...cur,
            bookmarks: moveBookmark(cur.bookmarks ?? [], id, targetFolderId, cur.bookmarkFolders ?? []),
          }));
        },
        moveFolder: (id, targetFolderId) => {
          updateBookmarkSettings((cur) => ({
            ...cur,
            bookmarkFolders: moveFolder(cur.bookmarkFolders ?? [], id, targetFolderId),
          }));
        },
        saveState: (state) => {
          session.settings = {
            ...session.settings,
            bookmarksOpen: state.open,
            bookmarksHeight: state.height,
            collapsedBookmarkFolders: state.collapsedFolderIds,
          };
          void adapter.saveSettings(session.settings);
        },
        confirmDeleteFolder: confirmDeleteBookmarkFolder,
      },
      onActivityChange: () => updateFileActivityUi(),
      onAddFileNote: (path, anchor) =>
        openReviewComposerFor({ path, kind: 'file', snippet: '' }, anchor),
      specs: specSource
        ? {
            source: specSource,
            openBoard: (scope) => {
              if (!dockedPanel && !drawerPinned) void toggleDrawer(false);
              openBoardView(scope);
            },
            save: (patch) => {
              saveSpecSetting(patch);
              if (patch.specFolders) void refreshSpecs();
            },
          }
        : undefined,
      fileOp: adapter.fileOp ? (op) => adapter.fileOp!(op) : undefined,
      canReveal: !dockedPanel,
      addWorkspaceFolder: adapter.addWorkspaceFolder,
      removeWorkspaceFolder: adapter.removeWorkspaceFolder,
    });
    drawerEl.appendChild(mountedBrowser.el);
    // Docked panel: no pin or close, the toolbar button is the only toggle.
    if (!dockedPanel) mountedBrowser.headerActionsEl.insertAdjacentHTML(
      'beforeend',
      `<button class="sb-btn sb-btn-compact" id="sb-drawer-pin" type="button" aria-pressed="false" aria-label="Pin files drawer" title="Pin / Unpin Drawer">${iconSvg('pin', 14)}</button>
       <button class="sb-btn sb-btn-compact" id="sb-drawer-close" type="button" aria-label="Close files drawer" title="Close (Esc)">${iconSvg('close', 14)}</button>`
    );
    drawerSearchEl = mountedBrowser.searchEl;
    fileBrowser = mountedBrowser;
  }
  const drawerPinBtnEl = container.querySelector('#sb-drawer-pin') as HTMLButtonElement | null;
  const settingsPopEl = container.querySelector('#sb-settings-pop') as HTMLElement;
  const conflictHostEl = container.querySelector('#sb-conflict-host') as HTMLElement;
  const noticeHostEl = container.querySelector('#sb-notice-host') as HTMLElement;
  const breadcrumbsEl = container.querySelector('#sb-spec-path') as HTMLElement;
  const breadcrumbsInnerEl = breadcrumbsEl.querySelector('.sb-spec-path-inner') as HTMLElement;
  const mainLayoutEl = container.querySelector('#sb-main-layout') as HTMLElement;
  const docEl = container.querySelector('#sb-doc') as HTMLElement;
  const outlineDots = createOutlineDots(container.querySelector('#sb-dots') as HTMLElement, (blockId) => {
    const target = docEl.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`);
    if (!target) return;
    revealIfSectionHidden(target);
    scrollHeadingIntoView(target);
  });
  const mainScrollbarEl = rootEl.querySelector('.sb-main-scrollbar') as HTMLElement;
  const mainScrollbarThumbEl = rootEl.querySelector('.sb-main-scrollbar-thumb') as HTMLElement;
  const containerCs = typeof getComputedStyle === 'function' ? getComputedStyle(container) : null;
  const isContainerScroller = Boolean(
    containerCs &&
      (containerCs.overflowY === 'auto' || containerCs.overflowY === 'scroll') &&
      container !== document.body &&
      container !== document.documentElement
  );
  if (isContainerScroller) {
    container.classList.add('sb-has-overlay-scrollbar');
  }
  const mainScrollbar = attachOverlayScrollbar({
    scroller: isContainerScroller ? container : window,
    trackEl: mainScrollbarEl,
    thumbEl: mainScrollbarThumbEl,
    topOffsetPx: () => {
      const tbRect = toolbarEl.getBoundingClientRect();
      return Math.max(0, Math.round(tbRect.height > 0 ? tbRect.bottom : toolbarEl.offsetHeight || 0));
    },
    ...(isContainerScroller
      ? {
          trackRect: () => {
            const rect = container.getBoundingClientRect();
            const tbRect = toolbarEl.getBoundingClientRect();
            if (rect.height <= 0 && container.clientHeight > 0) {
              const top = Math.max(0, Math.round(toolbarEl.offsetHeight || 0));
              return { top, height: Math.max(0, container.clientHeight - top) };
            }
            const top = Math.max(
              rect.top,
              tbRect.height > 0 ? tbRect.bottom : rect.top + (toolbarEl.offsetHeight || 0)
            );
            const innerRight =
              container.clientWidth > 0
                ? rect.left + (container.clientLeft || 0) + container.clientWidth
                : rect.right;
            return {
              top,
              right: innerRight,
              bottom: rect.bottom,
              height: Math.max(0, rect.bottom - top),
            };
          },
        }
      : {}),
    observeTargets: [docEl, mainLayoutEl],
  });
  const rightPanelEl = container.querySelector('#sb-right-panel') as HTMLElement;
  const rightPanelBtnEl = container.querySelector('#sb-right-panel-btn') as HTMLButtonElement;
  const rawDocBtnEl = container.querySelector('#sb-raw-doc-btn') as HTMLButtonElement;
  const formatBtnEl = container.querySelector('#sb-format-btn') as HTMLButtonElement;
  const openSourceBtnEl = container.querySelector('#sb-open-source-btn') as HTMLButtonElement;

  function mutateCommentsMarkdown(transform: (md: string) => string) {
    if (!session.activePath) return;
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    const nextText = transform(session.currentText);
    if (nextText === session.currentText) return;
    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  const findBar = createFindBar(document, {
    docEl,
    rawTextarea: () => (session.isRawDocMode ? (docEl.querySelector('.sb-raw-doc-textarea') as HTMLTextAreaElement | null) : null),
    rawCodeView: () => (session.isRawDocMode ? activeRawMdView : null),
    workbook: () => session.activePreviewHandle?.workbook ?? null,
    canReplace: () => Boolean(session.activePath) && isMarkdownFile(session.activePath) && !detectMergeConflict(session.currentText),
    prepareReplace: () => {
      if (session.activeEditor) session.activeEditor.handle.commit();
      return session.currentText;
    },
    applySource: (next) => mutateCommentsMarkdown(() => next),
  });
  toolbarEl.after(findBar.el);

  const commentsController = createCommentsController(docEl, {
    onEditComment: (commentBlockId, nextText) =>
      mutateCommentsMarkdown((md) => editCommentInMarkdown(md, commentBlockId, nextText)),
    onAddReply: (commentBlockId, replyText) =>
      mutateCommentsMarkdown((md) => addReplyInMarkdown(md, commentBlockId, replyText)),
    onEditReply: (commentBlockId, replyIdx, nextText) =>
      mutateCommentsMarkdown((md) => editReplyInMarkdown(md, commentBlockId, replyIdx, nextText)),
    onDeleteReply: (commentBlockId, replyIdx) =>
      mutateCommentsMarkdown((md) => deleteReplyInMarkdown(md, commentBlockId, replyIdx)),
    onSetStatus: (commentBlockId, nextStatus) =>
      mutateCommentsMarkdown((md) => setCommentStatusInMarkdown(md, commentBlockId, nextStatus)),
    onDeleteComment: (commentBlockId) =>
      mutateCommentsMarkdown((md) => deleteCommentInMarkdown(md, commentBlockId)),
    onJumpToTarget: (comment, resolved) => {
      let targetEl = resolved.primaryEl ?? resolved.blockEl;
      revealIfSectionHidden(resolved.blockEl);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetEl.classList.remove('sb-comment-flash');
        void targetEl.offsetWidth;
        targetEl.classList.add('sb-comment-flash');
        setTimeout(() => {
          targetEl?.classList.remove('sb-comment-flash');
        }, 1200);
      }
      commentsController.setHoveredComment(comment.blockId);
    },
    onOpenCommentsTab: (commentBlockId) => {
      setRightPanelTab('comments', true);
      commentsController.focusComment(commentBlockId);
    },
  });

  function syncEditSep() {
    const clusterVisible = !historyGroupEl.hidden || !cancelBtnEl.hidden || !saveBtnEl.hidden;
    editClusterEl.hidden = !clusterVisible;
    if (editSepEl) editSepEl.hidden = editHostEl.hidden && !clusterVisible;
  }

  function setEditingToolbar(editing: boolean) {
    if (activeSpotlight?.handle.isOpen()) {
      activeSpotlight.handle.setEditing(editing);
      toolbarEl.classList.remove('is-editing');
      editHostEl.hidden = true;
      editHostEl.innerHTML = '';
      syncEditSep();
      return;
    }
    toolbarEl.classList.toggle('is-editing', editing);
    editHostEl.hidden = !editing;
    if (!editing) {
      editHostEl.innerHTML = '';
    }
    syncEditSep();
  }

  function setReadOnlyBinaryToolbar(isBinary: boolean) {
    saveBtnEl.hidden = isBinary;
    cancelBtnEl.hidden = isBinary;
    historyGroupEl.hidden = true;
    saveStatusEl.hidden = isBinary;
    dirtyStatusEl.hidden = isBinary;
    rawDocBtnEl.hidden = isBinary;
    syncEditSep();
    if (isBinary) {
      setEditingToolbar(false);
      hasRightPanelContent = false;
      activeOutlineHostEl = null;
      activeCommentsHostEl = null;
      openCommentsCount = 0;
      commentsController.clearHighlights();
      rightPanelEl.innerHTML = '';
      applyRightPanelLayout();
    }
  }

  /**
   * Shows the path with the directory part truncating first so the file name
   * always reads left-to-right and stays visible; full path goes in the tooltip.
   */
  /** Header "Updating" badge for the open file (markers live in the file browser). */
  function updateFileActivityUi() {
    fileActivityEl.hidden = !session.activePath || !fileBrowser.isUpdating(session.activePath);
    if (activeBoardPage && session.activePath === BOARD_VIEW_PATH && boardChanges !== readBoardChanges()) renderBoardView();
    if (boardModel) activeHomePage?.update(buildHomePageData());
  }

  function setFilepath(path: string) {
    const { displayPath, fullPath } = formatNavbarPaths(session.activePath, workspaceRoot);
    addressBar.setPath(displayPath, fullPath);
    updateAddressBarBookmark();
    filepathEl.textContent = '';
    filepathEl.title = path;
    const { dir, name } = splitFilePath(path);
    if (dir) {
      const dirEl = document.createElement('span');
      dirEl.className = 'sb-filepath-dir';
      dirEl.textContent = dir;
      filepathEl.appendChild(dirEl);
    }
    const nameEl = document.createElement('span');
    nameEl.className = 'sb-filepath-name';
    nameEl.textContent = name;
    filepathEl.appendChild(nameEl);
  }

  function updateNavUi() {
    const labelForNav = ({ path: p, headingSlug }: NavigationEntry) =>
      p === HISTORY_VIEW_PATH
        ? 'Browsing History'
        : p === SEARCH_VIEW_PATH
          ? 'Search'
          : p === BOARD_VIEW_PATH
            ? boardLabel(headingSlug ?? '')
            : p || 'Home';
    const backEntry = navHistory.peekBack();
    const forwardEntry = navHistory.peekForward();
    navBackBtnEl.disabled = !backEntry;
    navForwardBtnEl.disabled = !forwardEntry;
    navBackBtnEl.title = backEntry ? `Back to ${labelForNav(backEntry)} (Alt+Left)` : 'Back (Alt+Left)';
    navForwardBtnEl.title = forwardEntry
      ? `Forward to ${labelForNav(forwardEntry)} (Alt+Right)`
      : 'Forward (Alt+Right)';
    accessHistoryBtnEl.setAttribute('aria-pressed', session.activePath === HISTORY_VIEW_PATH ? 'true' : 'false');
  }


  function resolveEffectiveTheme(): 'light' | 'dark' {
    return resolveRootTheme(session.settings, ideTheme);
  }

  function applyDrawerLayout() {
    const clampedWidth = Math.max(200, Math.min(600, Math.round(drawerWidth)));
    drawerWidth = clampedWidth;
    rootEl.style.setProperty('--sb-drawer-width', `${clampedWidth}px`);
    if (hostFileList) {
      drawerPinned = false;
      rootEl.classList.remove('sb-drawer-pinned');
      drawerEl.classList.remove('open');
      drawerPinBtnEl?.setAttribute('aria-pressed', 'false');
      syncBottomLeftBars();
      return;
    }
    if (dockedPanel) {
      const wasOpen = drawerEl.classList.contains('open');
      drawerEl.classList.toggle('open', drawerPinned);
      rootEl.classList.toggle('sb-docked-open', drawerPinned);
      drawerBtnEl.classList.toggle('active', drawerPinned);
      drawerBtnEl.setAttribute('aria-expanded', String(drawerPinned));
      drawerBtnEl.setAttribute('aria-pressed', String(drawerPinned));
      if (drawerPinned && !wasOpen) void fileBrowser.reload();
      return;
    }
    rootEl.classList.toggle('sb-drawer-pinned', drawerPinned);
    drawerPinBtnEl?.setAttribute('aria-pressed', String(drawerPinned));
    if (drawerPinned && !drawerEl.classList.contains('open')) {
      void toggleDrawer(true);
    }
    syncBottomLeftBars();
  }

  function applyContentWidthLayout() {
    const isFull = contentWidth === 'full';
    rootEl.classList.toggle('sb-content-full', isFull);
    settingsPopEl.querySelectorAll('[data-width-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.widthOpt === contentWidth))
    );
  }

  function isRightPanelOpen(): boolean {
    return narrowPanelMq?.matches ? narrowPanelOpen : !rightPanelCollapsed;
  }

  /** Changes the state only; the caller applies the layout and saves the settings. */
  function markRightPanelOpen(open: boolean) {
    if (narrowPanelMq?.matches) narrowPanelOpen = open;
    else rightPanelCollapsed = !open;
  }

  function applyRightPanelLayout() {
    const clampedWidth = Math.max(RIGHT_PANEL_MIN_WIDTH, Math.min(600, Math.round(rightPanelWidth)));
    rightPanelWidth = clampedWidth;
    rootEl.style.setProperty('--sb-right-panel-width', `${clampedWidth}px`);
    const visible = hasRightPanelContent && isRightPanelOpen();
    rightPanelEl.hidden = !visible;
    rightPanelBtnEl.hidden = !hasRightPanelContent;
    rightPanelBtnEl.setAttribute('aria-pressed', String(visible));

    if (activeOutlineHostEl) {
      activeOutlineHostEl.hidden = rightPanelTab !== 'outline';
    }
    if (activeCommentsHostEl) {
      activeCommentsHostEl.hidden = rightPanelTab !== 'comments';
    }
    const tab = shownRightPanelTab();
    if (activeOutlineHostEl && tab !== rightPanelTab) {
      activeOutlineHostEl.hidden = false;
    }
    if (visible && tab === 'outline' && panelHistoryOpen && historyAvailable()) {
      void ensureHistoryPanelForActiveFile(true);
    }
    rightPanelEl.querySelectorAll<HTMLElement>('[data-rp-tab]').forEach((tabBtn) => {
      const isSelected = tabBtn.dataset.rpTab === tab;
      tabBtn.setAttribute('aria-selected', String(isSelected));
      tabBtn.classList.toggle('is-active', isSelected);
      tabBtn.tabIndex = isSelected ? 0 : -1;
    });
    // The outline dots stand at the edge of this panel.
    scheduleStickyUpdate();
  }

  function setRightPanelOpen(open: boolean) {
    markRightPanelOpen(open);
    session.settings = { ...session.settings, rightPanelCollapsed };
    applyRightPanelLayout();
    void adapter.saveSettings(session.settings);
  }

  function historyAvailable(): boolean {
    return Boolean(
      adapter.capabilities.gitHistory && adapter.git && session.activePath && isMarkdownFile(session.activePath) && notRepoPath !== session.activePath
    );
  }

  function shownRightPanelTab(): RightPanelTab {
    return rightPanelTab;
  }

  function setRightPanelTab(tab: RightPanelTab, ensureOpen = true) {
    // Re-read the list when File info is shown again (a commit may have happened meanwhile).
    if (tab === 'outline' && rightPanelTab !== 'outline') historyPanel?.reload();
    rightPanelTab = tab;
    if (ensureOpen) {
      markRightPanelOpen(true);
    }
    session.settings = { ...session.settings, rightPanelTab, rightPanelCollapsed };
    applyRightPanelLayout();
    void adapter.saveSettings(session.settings);
  }

  function setDetailsCollapsed(collapsed: boolean) {
    detailsCollapsed = collapsed;
    session.settings = { ...session.settings, detailsCollapsed };
    void adapter.saveSettings(session.settings);
  }

  function setRawFrontmatter(raw: boolean) {
    rawFrontmatter = raw;
    session.settings = { ...session.settings, rawFrontmatter };
    void adapter.saveSettings(session.settings);
  }

  function resetActiveFileMetadata() {
    ++activeFileMetaSeq;
    activeFileMeta = null;
    activeFileMetaPath = '';
    activeFileMetaState = 'idle';
  }

  function updateRightPanelMetadata() {
    if (!session.activePath || !isMarkdownFile(session.activePath)) return;
    const grids = container.querySelectorAll<HTMLElement>('.sb-file-meta-grid');
    if (grids.length === 0) return;
    const metaForActive = activeFileMetaPath === session.activePath ? activeFileMeta : null;
    const entries = buildFileMetadataEntries({
      relativePath: session.activePath,
      text: session.currentText,
      fileMeta: metaForActive,
      loadState: activeFileMetaState,
    });
    const html = renderFileMetadataRowsHtml(entries);
    grids.forEach((grid) => {
      grid.innerHTML = html;
    });
  }

  async function refreshActiveFileMetadata(relPath: string) {
    const seq = ++activeFileMetaSeq;
    if (!relPath || !adapter.getFileInfo) {
      activeFileMeta = null;
      activeFileMetaPath = relPath;
      activeFileMetaState = 'idle';
      updateRightPanelMetadata();
      return;
    }
    if (activeFileMetaPath !== relPath) {
      activeFileMeta = null;
      activeFileMetaPath = relPath;
    }
    activeFileMetaState = 'loading';
    updateRightPanelMetadata();
    try {
      const info = await adapter.getFileInfo(relPath);
      if (seq !== activeFileMetaSeq || relPath !== session.activePath) return;
      activeFileMeta = info;
      activeFileMetaPath = relPath;
      activeFileMetaState = 'ready';
      updateRightPanelMetadata();
    } catch {
      if (seq !== activeFileMetaSeq || relPath !== session.activePath) return;
      activeFileMeta = null;
      activeFileMetaPath = relPath;
      activeFileMetaState = 'error';
      updateRightPanelMetadata();
    }
  }

  function applySettings(s: UserSettings) {
    session.settings = {
      fontSize: s.fontSize ?? 'medium',
      fontFamily: s.fontFamily ?? session.settings.fontFamily ?? 'inter',
      codeFontFamily: s.codeFontFamily ?? session.settings.codeFontFamily ?? 'open-mono',
      theme: s.theme ?? 'auto',
      diffMode: s.diffMode ?? 'sticky',
      outsideChangeHighlights: s.outsideChangeHighlights ?? session.settings.outsideChangeHighlights ?? false,
      pinnedBookmarks: s.pinnedBookmarks ?? session.settings.pinnedBookmarks ?? false,
      fileSort: s.fileSort ?? session.settings.fileSort,
      hiddenPaths: s.hiddenPaths ?? session.settings.hiddenPaths,
      autoHideBreadcrumbs: s.autoHideBreadcrumbs ?? session.settings.autoHideBreadcrumbs,
      ideTheme: s.ideTheme ?? ideTheme,
      tableColWidths: s.tableColWidths ?? session.settings.tableColWidths,
      drawerPinned: s.drawerPinned ?? session.settings.drawerPinned,
      drawerWidth: s.drawerWidth ?? session.settings.drawerWidth,
      contentWidth: s.contentWidth ?? session.settings.contentWidth,
      rightPanelCollapsed: s.rightPanelCollapsed ?? session.settings.rightPanelCollapsed,
      rightPanelWidth: s.rightPanelWidth ?? session.settings.rightPanelWidth,
      rightPanelTab: s.rightPanelTab ?? session.settings.rightPanelTab,
      detailsCollapsed: s.detailsCollapsed ?? session.settings.detailsCollapsed,
      rawFrontmatter: s.rawFrontmatter ?? session.settings.rawFrontmatter,
      expandedDirs: s.expandedDirs ?? session.settings.expandedDirs,
      bookmarks: s.bookmarks ?? session.settings.bookmarks,
      bookmarkFolders: s.bookmarkFolders ?? session.settings.bookmarkFolders,
      recentBookmarks: s.recentBookmarks ?? session.settings.recentBookmarks,
      recentFiles: s.recentFiles ?? session.settings.recentFiles,
      bookmarksOpen: s.bookmarksOpen ?? session.settings.bookmarksOpen,
      bookmarksHeight: s.bookmarksHeight ?? session.settings.bookmarksHeight,
      collapsedBookmarkFolders: s.collapsedBookmarkFolders ?? session.settings.collapsedBookmarkFolders,
      specsOpen: s.specsOpen ?? session.settings.specsOpen,
      specsHeight: s.specsHeight ?? session.settings.specsHeight,
      specFolders: s.specFolders ?? session.settings.specFolders,
      specStatuses: s.specStatuses ?? session.settings.specStatuses,
      specSort: s.specSort ?? session.settings.specSort,
      specView: s.specView ?? session.settings.specView,
      specScope: s.specScope ?? session.settings.specScope,
    };
    fileBrowser.setSpecState?.(session.settings);
    if (Array.isArray(s.expandedDirs)) fileBrowser.setExpandedDirs(s.expandedDirs);
    if (session.settings.fileSort) fileBrowser.setFileSort?.(session.settings.fileSort);
    fileBrowser.setHiddenPaths?.(session.settings.hiddenPaths);
    fileBrowser.setBrowseState?.({
      browseDir: session.settings.browseDir,
      splitBrowseDir: session.settings.splitBrowseDir,
      splitRatio: session.settings.splitRatio,
      splitCollapsed: session.settings.splitCollapsed,
    });
    fileBrowser.setBookmarksState({
      open: session.settings.bookmarksOpen,
      height: session.settings.bookmarksHeight,
      collapsedFolderIds: session.settings.collapsedBookmarkFolders,
    });
    fileBrowser.setPinnedBookmarksMode?.(Boolean(session.settings.pinnedBookmarks));
    refreshBookmarksUi();
    if (typeof session.settings.drawerPinned === 'boolean') drawerPinned = hostFileList ? false : session.settings.drawerPinned;
    if (typeof session.settings.drawerWidth === 'number' && Number.isFinite(session.settings.drawerWidth)) {
      drawerWidth = session.settings.drawerWidth;
    }
    if (session.settings.contentWidth === 'full' || session.settings.contentWidth === 'centered') {
      contentWidth = session.settings.contentWidth;
    }
    if (typeof session.settings.rightPanelCollapsed === 'boolean') {
      rightPanelCollapsed = session.settings.rightPanelCollapsed;
    }
    if (typeof session.settings.rightPanelWidth === 'number' && Number.isFinite(session.settings.rightPanelWidth)) {
      rightPanelWidth = session.settings.rightPanelWidth;
    }
    if (session.settings.rightPanelTab === 'outline' || session.settings.rightPanelTab === 'comments') {
      rightPanelTab = session.settings.rightPanelTab;
    }
    if (typeof session.settings.detailsCollapsed === 'boolean') {
      detailsCollapsed = session.settings.detailsCollapsed;
    }
    if (typeof session.settings.rawFrontmatter === 'boolean') {
      rawFrontmatter = session.settings.rawFrontmatter;
    }
    applyDrawerLayout();
    applyContentWidthLayout();
    applyRightPanelLayout();
    if (s.ideTheme) ideTheme = s.ideTheme;
    diffMode = session.settings.diffMode ?? 'sticky';
    applyRootTheme(rootEl, session.settings, ideTheme);
    syncSaveContrast();
    settingsPopEl.querySelectorAll('[data-fs]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.fs === session.settings.fontSize))
    );
    settingsPopEl.querySelectorAll('[data-font-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.fontOpt === (session.settings.fontFamily ?? 'inter')))
    );
    settingsPopEl.querySelectorAll('[data-code-font-opt]').forEach((b) =>
      b.setAttribute(
        'aria-pressed',
        String((b as HTMLElement).dataset.codeFontOpt === (session.settings.codeFontFamily ?? 'open-mono'))
      )
    );
    settingsPopEl.querySelectorAll('[data-theme-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.themeOpt === (session.settings.theme ?? 'auto')))
    );
    const diffEnabled = isOutsideChangeHighlightsEnabled();
    settingsPopEl.querySelectorAll('[data-diff-flag]').forEach((b) =>
      b.setAttribute('aria-pressed', String(((b as HTMLElement).dataset.diffFlag === 'on') === diffEnabled))
    );
    const diffModeRowEl = settingsPopEl.querySelector('#sb-diff-mode-row') as HTMLElement | null;
    if (diffModeRowEl) diffModeRowEl.hidden = !diffEnabled;
    settingsPopEl.querySelectorAll('[data-diff-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.diffOpt === diffMode))
    );
    const pinnedBmEnabled = Boolean(session.settings.pinnedBookmarks);
    settingsPopEl.querySelectorAll('[data-pinned-bm-flag]').forEach((b) =>
      b.setAttribute('aria-pressed', String(((b as HTMLElement).dataset.pinnedBmFlag === 'on') === pinnedBmEnabled))
    );
    changes?.setEnabled(diffEnabled);
    settingsPopEl.querySelectorAll('[data-crumb-opt]').forEach((b) =>
      b.setAttribute(
        'aria-pressed',
        String(((b as HTMLElement).dataset.crumbOpt === 'auto') === (session.settings.autoHideBreadcrumbs !== false))
      )
    );
  }

  function clearFlashTimer() {
    if (flashTimer) {
      clearTimeout(flashTimer);
      flashTimer = null;
    }
  }

  // Change marks beside the scrollbar; the page itself scrolls.
  const diffOverview = createDiffOverview({
    scrollEl: (document.scrollingElement as HTMLElement | null) ?? document.documentElement,
    contentEl: docEl,
    onJump: (el) => {
      const entryHolder = el.closest('[data-diff-entry]') as HTMLElement | null;
      const entryId = entryHolder?.getAttribute('data-diff-entry');
      if (entryId) jumpPill.setActiveEntry(entryId);
      scrollDiffTargetIntoView(el);
    },
  });

  const jumpPill = createJumpPillController(rootEl, {
    onJump: (entryId) => {
      const target = docEl.querySelector(`[data-diff-entry="${CSS.escape(entryId)}"]`) as HTMLElement | null;
      scrollDiffTargetIntoView(target);
    },
    resolveJumpIndex: (delta, entries, currentIndex) => {
      const rects = entries.map((entry) => {
        const raw = docEl.querySelector(`[data-diff-entry="${CSS.escape(entry.id)}"]`) as HTMLElement | null;
        if (!raw) return null;
        const el = raw.classList.contains('sb-diff-header')
          ? ((raw.closest('.sb-block.sb-diff-block') as HTMLElement | null) ?? raw)
          : raw;
        const r = el.getBoundingClientRect();
        return r.height > 0 || r.width > 0 ? { top: r.top, bottom: r.bottom } : null;
      });
      return pickNextDiffIndex(delta, rects, window.innerHeight || 800, currentIndex);
    },
    onAcceptAll: () => {
      if (session.compareSession) session.compareSession.baseText = session.currentText;
      else session.lastReviewedText = session.currentText;
      recomputeDiffs(); // also hides the review bar and stops the fade timer
      renderDocument();
    },
    onRejectAll: () => {
      if (session.compareSession) {
        void restoreWholeOldVersion();
        return;
      }
      rejectAllToReviewed();
    },
    onExitCompare: () => exitCompare(),
  });

  function bottomLeftOffset(): number {
    return !dockedPanel && !hostFileList && drawerEl.classList.contains('open')
      ? Math.round(drawerEl.getBoundingClientRect().right)
      : 0;
  }

  function syncBottomLeftBars() {
    const offset = bottomLeftOffset();
    changes?.layout();
    jumpPill.setLeftOffset(offset);
  }

  function flushUndoHistorySave(): Promise<void> {
    if (undoSaveTimer) {
      clearTimeout(undoSaveTimer);
      undoSaveTimer = null;
    }
    const path = pendingUndoSavePath;
    pendingUndoSavePath = null;
    if (!path || path !== session.activePath || !isMarkdownFile(path)) return undoSaveInFlight.then(() => {});
    if (usesDiskUndoWindow && adapter.saveUndoWindow) {
      const win = docHistory.exportWindow();
      if (win.entries.length === 0) return undoSaveInFlight.then(() => {});
      const sentTotal = win.total;
      const sentIndex = win.index;
      const p = undoSaveInFlight
        .catch(() => {})
        .then(() =>
          adapter.saveUndoWindow!(path, win).then((res) => {
            if (
              res &&
              path === session.activePath &&
              docHistory.total() === sentTotal &&
              docHistory.globalIndex() === sentIndex
            ) {
              docHistory.reconcileDiskBounds(res.total, res.index);
              updateSaveUi();
            }
          })
        )
        .catch(() => {});
      undoSaveInFlight = p;
      return p;
    }
    if (!adapter.saveUndoHistory) return Promise.resolve();
    const snap = docHistory.exportSnapshot();
    if (snap.entries.length === 0) return Promise.resolve();
    const p = adapter.saveUndoHistory(path, snap).catch(() => {});
    undoSaveInFlight = p;
    return p;
  }

  function scheduleSaveUndoHistory() {
    if ((!usesDiskUndoWindow && !adapter.saveUndoHistory) || !session.activePath || !isMarkdownFile(session.activePath)) return;
    pendingUndoSavePath = session.activePath;
    if (undoSaveTimer) clearTimeout(undoSaveTimer);
    undoSaveTimer = setTimeout(() => {
      void flushUndoHistorySave();
    }, 250);
  }

  /** Put the whole open file back to its last reviewed copy and save it. */
  function rejectAllToReviewed() {
    clearFlashTimer();
    session.currentText = session.lastReviewedText;
    if (docHistory.push(session.currentText)) scheduleSaveUndoHistory();
    recomputeDiffs();
    session.isDirty = true;
    saveRevertedText();
  }

  /** Writes the buffer after changes were rejected. Edits made while it is written stay unsaved. */
  function saveRevertedText() {
    const path = session.activePath;
    const text = session.currentText;
    void guardedSave(path, text).then((ok) => {
      const state = settleSave(session.activePath, session.currentText, path, text);
      if (state === 'other-file') {
        if (!ok) flashStatus(`${getFileBasename(path)} was not saved`);
        return;
      }
      if (!ok) {
        session.isDirty = true;
        updateSaveUi();
        return;
      }
      session.savedText = text;
      session.isDirty = state === 'edited-since';
      updateSaveUi();
      if (!session.activeEditor) renderDocument();
      void refreshActiveFileMetadata(path);
    });
  }

  function scheduleFlashClear() {
    clearFlashTimer();
    if (diffMode !== 'flash' || diffEntries.length === 0) return;
    flashTimer = setTimeout(() => {
      session.lastReviewedText = session.currentText;
      recomputeDiffs();
      renderDocument();
    }, 5000);
  }

  function syncFocusModeClasses() {
    const isMarkdownDoc = Boolean(session.activePath) && isMarkdownFile(session.activePath);
    docEl.classList.toggle('sb-doc-markdown', isMarkdownDoc);
    rootEl.classList.toggle('sb-diff-focus-mode', isMarkdownDoc && diffEntries.length > 0);
    docEl.classList.toggle(
      'sb-diff-new-file',
      isMarkdownDoc && Boolean(session.compareSession && session.compareSession.baseText === '' && diffEntries.length > 0)
    );
  }

  function recomputeDiffs() {
    pendingLiveDiffSync = false;
    if (activeCodeView) return; // text files show their own Git diff inside the editor
    if (!session.compareSession && !isOutsideChangeHighlightsEnabled()) {
      diffEntries = [];
      syncFocusModeClasses();
      jumpPill.update([]);
      clearFlashTimer();
      return;
    }
    const docText = session.compareSession?.targetText ?? session.currentText;
    const base = diffBaseText(session.compareSession, session.lastReviewedText);
    diffEntries = (base || session.compareSession) && docText !== base
      ? computeSpecDiff(base, docText)
      : [];
    syncFocusModeClasses();
    // Change review uses the Changes panel; keep the floating jump pill only for Version History compare.
    jumpPill.update(session.compareSession ? diffEntries : []);
    scheduleReviewedCopySave();
    changes?.activeChanged();
    if (diffMode === 'flash' && diffEntries.length > 0 && !session.compareSession) {
      scheduleFlashClear();
    } else if (diffEntries.length === 0) {
      clearFlashTimer();
    }
  }

  let pendingHeadingJump: {
    target: HTMLElement;
    offset: number;
    align: 'start' | 'center';
    expiresAt: number;
  } | null = null;
  const clearPendingHeadingJump = () => {
    pendingHeadingJump = null;
  };
  window.addEventListener('wheel', clearPendingHeadingJump, { passive: true });
  window.addEventListener('touchstart', clearPendingHeadingJump, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'PageUp' ||
      e.key === 'PageDown' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === ' '
    ) {
      clearPendingHeadingJump();
    }
  }, { passive: true });

  function currentJumpOffset(): number {
    const toolbarH = toolbarEl.getBoundingClientRect().height;
    const barH = breadcrumbsEl.getBoundingClientRect().height || STICKY_BREADCRUMB_HEIGHT;
    return computeHeadingJumpOffsets(toolbarH, barH, !breadcrumbsEl.hidden).jumpOffset;
  }

  function computeJumpTargetTop(
    rectHeight: number,
    offset: number,
    align: 'start' | 'center',
    viewportHeight: number
  ): number {
    if (align === 'start') return offset;
    if (rectHeight > viewportHeight * 0.65) return offset;
    return Math.max(offset, (viewportHeight - rectHeight) / 2);
  }

  function scrollHeadingIntoView(target: HTMLElement) {
    const jumpOffset = currentJumpOffset();
    pendingHeadingJump = {
      target,
      offset: jumpOffset,
      align: 'start',
      expiresAt: Date.now() + 1500,
    };
    // The scroll padding of the page counts too, so only the rest goes on the heading.
    const pagePadding = isContainerScroller ? 0 : headingJumpOffset(!breadcrumbsEl.hidden);
    target.style.scrollMarginTop = `${Math.max(0, jumpOffset - pagePadding)}px`;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    scheduleStickyUpdate();
  }

  function scrollDiffTargetIntoView(rawTarget: HTMLElement | null) {
    if (!rawTarget) return;
    const target = rawTarget.classList.contains('sb-diff-header')
      ? ((rawTarget.closest('.sb-block.sb-diff-block') as HTMLElement | null) ?? rawTarget)
      : rawTarget;
    revealIfSectionHidden(target.closest('.sb-block') as HTMLElement | null);
    const jumpOffset = currentJumpOffset();
    pendingHeadingJump = {
      target,
      offset: jumpOffset,
      align: 'center',
      expiresAt: Date.now() + 1500,
    };
    const rect = target.getBoundingClientRect();
    const desiredTop = computeJumpTargetTop(rect.height, jumpOffset, 'center', window.innerHeight || 800);
    const nextY = Math.max(0, Math.round(window.scrollY + rect.top - desiredTop));
    window.scrollTo({ top: nextY, behavior: 'smooth' });
    scheduleStickyUpdate();
  }

  function scrollToHeadingSlug(headingSlug: string | null | undefined) {
    if (!headingSlug) return;
    if (session.activePreviewHandle?.workbook) {
      session.activePreviewHandle.workbook.revealCell(headingSlug);
      return;
    }
    requestAnimationFrame(() => {
      const headings = Array.from(docEl.querySelectorAll('h1, h2, h3, h4, h5, h6')) as HTMLElement[];
      const match = headings.find((h) => {
        const clone = h.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.sb-collapse-btn').forEach((b) => b.remove());
        return slugifyHeading(clone.textContent ?? '') === headingSlug;
      });
      if (!match) return;
      revealIfSectionHidden(match.closest('.sb-block') as HTMLElement | null);
      scrollHeadingIntoView(match);
    });
  }

  function scrollToLine(line: number, fallbackSlug?: string | null) {
    if (!Number.isInteger(line) || line < 1) {
      if (fallbackSlug) scrollToHeadingSlug(fallbackSlug);
      return;
    }
    requestAnimationFrame(() => {
      const blocks = Array.from(docEl.querySelectorAll<HTMLElement>('.sb-block[data-start-line]'));
      const exact = blocks.find((el) => {
        const start = Number(el.dataset.startLine || '0');
        const end = Number(el.dataset.endLine || String(start));
        return start > 0 && line >= start && line <= end;
      });
      const target =
        exact ?? blocks.find((el) => Number(el.dataset.startLine || '0') >= line) ?? null;
      if (!target) {
        if (fallbackSlug) scrollToHeadingSlug(fallbackSlug);
        return;
      }
      revealIfSectionHidden(target);
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      pulseElement(target);
    });
  }

  /** A target inside a collapsed section is not scrollable: expand everything first. */
  function revealIfSectionHidden(target: HTMLElement | null) {
    if (target?.classList.contains('sb-section-hidden')) revealBlock(target);
  }

  const linkController = createLinkActionController(docEl, () => session.activePath, {
    readFile: (relPath) =>
      adapter.readTextFile ? adapter.readTextFile(relPath, session.activePath) : adapter.readFile(relPath),
    renderMarkdown: (md) => renderMarkdownDocument(md),
    afterRender: (bodyEl, markdown, targetPath) => {
      sizePreviewTables(bodyEl, markdown);
      enhanceInlineImages(bodyEl, targetPath);
      enhancePreviewCodeBlocks(bodyEl, markdown, targetPath);
    },
    onOpenInTab: (relPath, headingSlug) => openLinkedPath(relPath, headingSlug),
    onOpenExternalUrl: adapter.openExternalUrl
      ? (url) => adapter.openExternalUrl!(url)
      : undefined,
    onExternalLinkError: (message) => flashStatus(message),
    onOpenUnsupported: (relPath) => {
      if (adapter.openSourceFile) void adapter.openSourceFile(relPath, session.activePath);
      else openLinkedPath(relPath, null);
    },
    resolveLocalLink: (rawHref, parsed) => {
      if (parsed.isExternal || !parsed.targetPath || parsed.isSameFile) return parsed;
      const targetPath = resolveWorkspaceFallbackPath(rawHref, parsed.targetPath, session.knownPaths);
      if (targetPath === parsed.targetPath) return parsed;
      return {
        ...parsed,
        targetPath,
        isMarkdown: /\.(md|markdown)$/i.test(targetPath),
      };
    },
    onEditLink: (anchor) => editLinkInPlace(anchor),
    copyToClipboard: (text) => adapter.copyToClipboard(text),
    onPreviewBinaryInModal: async (bodyEl, relPath) => {
      const handle = await mountBinaryPreview(bodyEl, {
        relativePath: relPath,
        readBinary: () =>
          adapter.readBinary
            ? adapter.readBinary(relPath, session.activePath)
            : Promise.reject(new Error('Binary file reading is not supported by this adapter.')),
        readText: () =>
          adapter.readTextFile
            ? adapter.readTextFile(relPath, session.activePath)
            : adapter.readFile(relPath),
        getAssetUrl: () =>
          adapter.getAssetUrl ? adapter.getAssetUrl(relPath, session.activePath) : Promise.resolve(''),
        getFileInfo: () =>
          adapter.getFileInfo
            ? adapter.getFileInfo(relPath, session.activePath)
            : Promise.resolve({ name: getFileBasename(relPath), size: 0, modifiedAt: '' }),
        onOpenExternal: () => {
          if (adapter.openExternal) void adapter.openExternal(relPath, session.activePath);
          else void adapter.openSourceFile?.(relPath, session.activePath);
        },
        onQuoteFile: (suffix) => {
          const isAnchor = suffix?.startsWith('page=') || suffix?.startsWith('section=') || suffix?.startsWith('slide=');
          const ref = isAnchor ? `@${relPath}#${suffix}` : suffix ? `@${relPath} (Sheet: ${suffix})` : `@${relPath}`;
          void adapter.copyToClipboard(ref, isAnchor ? `${relPath} [${suffix}]` : suffix ? `${relPath} [${suffix}]` : relPath);
        },
        onTableRendered: () => requestAnimationFrame(() => applyStickyOffsetsIn(bodyEl)),
      });
      return () => handle.destroy();
    },
    onPreviewDiagramInModal: async (bodyEl, relPath) => {
      const descriptor = classifyDiagramEmbed(`![${getFileBasename(relPath)}](${relPath})`);
      if (!descriptor) return;
      const text = adapter.readTextFile
        ? await adapter.readTextFile(relPath, session.activePath)
        : await adapter.readFile(relPath);
      const embedAssets = embedAssetsFor(relPath);
      const handle = mountDiagramCard(bodyEl, descriptor, text, {
        theme: resolveEffectiveTheme(),
        embedAssets: embedAssets && ((html) => embedAssets(html)),
        onOpenSource: (p) => void adapter.openSourceFile?.(p, session.activePath),
        onDownloadFile: adapter.saveExportedFile
          ? (filename, dataUrl) => adapter.saveExportedFile!(filename, dataUrl)
          : undefined,
        onCopyText: (t) => adapter.copyToClipboard(t),
      });
      return () => handle.destroy();
    },
    mountDiagrams: (containerEl, markdown, basePath) => {
      const placeholders = Array.from(containerEl.querySelectorAll('.spec-diagram-placeholder')) as HTMLElement[];
      if (placeholders.length === 0) return;
      const diagramBlocks = parseSpecBlocks(markdown).filter(
        (b) => (b.type === 'htmlDiagram' || b.type === 'diagram') && b.diagram
      );
      const handles: DiagramMountHandle[] = [];
      let disposed = false;
      const count = Math.min(placeholders.length, diagramBlocks.length);
      for (let idx = 0; idx < count; idx++) {
        const block = diagramBlocks[idx];
        const descriptor = block.diagram!;
        const initialContent = descriptor.source === 'fence' ? descriptor.code : undefined;
        const handle = mountDiagramCard(placeholders[idx], descriptor, initialContent, {
          theme: resolveEffectiveTheme(),
          embedAssets: embedAssetsFor(basePath),
          onOpenSource: (p) => void adapter.openSourceFile?.(p, basePath),
          onDownloadFile: adapter.saveExportedFile
            ? (filename, dataUrl) => adapter.saveExportedFile!(filename, dataUrl)
            : undefined,
          onCopyText: (t) => adapter.copyToClipboard(t),
        });
        handles.push(handle);
        if (descriptor.source === 'embed' && block.diagramPath && adapter.readTextFile) {
          void adapter
            .readTextFile(block.diagramPath, basePath)
            .then((text) => {
              if (!disposed) handle.updateContent(text);
            })
            .catch(() => {
              // Keep offline fallback if external diagram file cannot be read.
            });
        }
      }
      return () => {
        disposed = true;
        handles.forEach((h) => h.destroy());
      };
    },
  });











  function positionSettingsSubmenu() {
    if (settingsSubmenuEl.hidden) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const popRect = settingsPopEl.getBoundingClientRect();
    const triggerRect = settingsSubmenuBtnEl.getBoundingClientRect();
    const minLeft =
      !hostFileList && drawerEl.classList.contains('open')
        ? Math.max(8, Math.round(drawerEl.getBoundingClientRect().right) + 8)
        : 8;
    const subWidth = Math.max(220, settingsSubmenuEl.offsetWidth || 240);
    const fitsLeft = popRect.left - 4 - subWidth >= minLeft;
    const fitsRight = popRect.right + 4 + subWidth <= vw - 8;
    if (vw < 520 || (!fitsLeft && !fitsRight)) {
      settingsSubmenuEl.classList.add('is-inline');
      settingsSubmenuEl.style.top = '';
      settingsSubmenuEl.style.left = '';
      return;
    }
    settingsSubmenuEl.classList.remove('is-inline');
    const subHeight = settingsSubmenuEl.offsetHeight || 320;
    const left = fitsLeft
      ? Math.max(minLeft, popRect.left - subWidth - 4)
      : Math.min(vw - subWidth - 8, popRect.right + 4);
    const top = Math.max(8, Math.min(vh - subHeight - 8, triggerRect.top - 4));
    settingsSubmenuEl.style.top = `${Math.round(top)}px`;
    settingsSubmenuEl.style.left = `${Math.round(left)}px`;
  }

  function setSettingsSubmenuOpen(open: boolean) {
    settingsSubmenuEl.hidden = !open;
    settingsSubmenuBtnEl.setAttribute('aria-expanded', String(open));
    if (open) {
      positionSettingsSubmenu();
    } else {
      settingsSubmenuEl.classList.remove('is-inline');
    }
  }

  function positionSettingsPopover() {
    const btnRect = settingsBtnEl.getBoundingClientRect();
    if (btnRect.width === 0 && btnRect.height === 0) return;
    const pos = computeSettingsPopoverPosition(
      btnRect,
      { width: settingsPopEl.offsetWidth || 192, height: settingsPopEl.offsetHeight || 80 },
      { width: window.innerWidth || 1280, height: window.innerHeight || 720 }
    );
    settingsPopEl.style.top = `${pos.top}px`;
    settingsPopEl.style.left = `${pos.left}px`;
    settingsPopEl.style.right = 'auto';
    positionSettingsSubmenu();
  }

  function setSettingsOpen(open: boolean) {
    settingsPopEl.classList.toggle('open', open);
    settingsBtnEl.classList.toggle('active', open);
    settingsBtnEl.setAttribute('aria-expanded', String(open));
    if (open) {
      setSettingsSubmenuOpen(false);
      positionSettingsPopover();
    } else {
      setSettingsSubmenuOpen(false);
    }
    if (open && !dockedPanel && !drawerPinned && drawerEl.classList.contains('open')) {
      void toggleDrawer(false);
    }
  }

  async function toggleDrawer(forceOpen?: boolean) {
    if (hostFileList) return;
    const opening = forceOpen ?? !drawerEl.classList.contains('open');
    if (dockedPanel) {
      drawerPinned = opening;
      session.settings = { ...session.settings, drawerPinned };
      void adapter.saveSettings(session.settings);
      applyDrawerLayout();
      return;
    }
    if (!opening && drawerPinned && forceOpen !== false) return;
    drawerEl.classList.toggle('open', opening);
    drawerBtnEl.classList.toggle('active', opening);
    drawerBtnEl.setAttribute('aria-expanded', String(opening));
    if (opening) {
      setSettingsOpen(false);
      await fileBrowser.reload();
    }
    syncBottomLeftBars();
  }

  /** Diagrams on screen (standalone or inside a spec) with unsaved edits. */
  function dirtyDiagramHandles(): DiagramMountHandle[] {
    return session.diagramHandles.filter((h) => h.isDirty());
  }

  function destroyAllDiagrams() {
    session.diagramHandles.forEach((h) => h.destroy());
    session.diagramHandles = [];
    lazyDiagramHandles = [];
    renderedDiagrams = [];
  }

  function releaseCurrentDiagramsForNavigation() {
    const windowPaths = getNavWindowPaths(
      navHistory.getBackList(),
      navHistory.current(),
      navHistory.getForwardList(),
      1
    );
    if (
      lastRenderedPath &&
      lastRenderedPath !== session.activePath &&
      isMarkdownFile(lastRenderedPath) &&
      renderedDiagrams.length > 0 &&
      windowPaths.has(lastRenderedPath)
    ) {
      const parkedSet = new Set<DiagramMountHandle>();
      for (const entry of renderedDiagrams) parkedSet.add(entry.handle);
      diagramPark.park(
        lastRenderedPath,
        renderedDiagrams,
        htmlDiagrams,
        (h) => !('isMounted' in h) || (h as LazyDiagramMountHandle).isMounted()
      );
      for (const h of session.diagramHandles) {
        if (!parkedSet.has(h)) h.destroy();
      }
      session.diagramHandles = [];
      lazyDiagramHandles = [];
      renderedDiagrams = [];
    } else {
      destroyAllDiagrams();
    }
    diagramPark.prune(windowPaths);
  }

  function updateDiagramEntryContent(entry: RenderedDiagramEntry, nextContent: string) {
    if (entry.content === nextContent) return;
    entry.content = nextContent;
    if (entry.makeKey) {
      entry.key = entry.makeKey(nextContent, resolveEffectiveTheme());
    }
    entry.handle.updateContent(nextContent);
  }

  /** Before leaving a file: Save / Discard / Cancel when a diagram has unsaved edits. Resolves true to go on. */
  async function confirmLeaveDirtyDiagrams(): Promise<boolean> {
    const dirty = dirtyDiagramHandles();
    if (dirty.length === 0) return true;
    const choice = await showConfirmDialog(rootEl, {
      title: 'Unsaved diagram changes',
      message: `Save your diagram changes in ${getFileBasename(session.activePath)} before leaving?`,
      buttons: [
        { id: 'discard', label: 'Discard', danger: true },
        { id: 'save', label: 'Save', primary: true },
      ],
    });
    if (choice === null) return false;
    if (choice === 'discard') return true;
    return saveDirtyDiagrams();
  }

  let leavePrompt: Promise<boolean> | null = null;

  /** Before leaving a file: Save / Discard / Cancel for any unsaved edit. Resolves true to go on. */
  function confirmLeaveUnsavedEdits(): Promise<boolean> {
    leavePrompt ??= askLeaveUnsavedEdits().finally(() => {
      leavePrompt = null;
    });
    return leavePrompt;
  }

  async function askLeaveUnsavedEdits(): Promise<boolean> {
    if (!session.isDirty && !session.activeEditorDirty) return confirmLeaveDirtyDiagrams();
    const choice = await showConfirmDialog(rootEl, {
      title: 'Unsaved changes',
      message: `Save your changes in ${getFileBasename(session.activePath)} before leaving?`,
      buttons: [
        { id: 'discard', label: 'Discard', danger: true },
        { id: 'save', label: 'Save', primary: true },
      ],
    });
    if (choice === null) return false;
    if (choice === 'discard') {
      cancelWholeFile();
      return true;
    }
    await saveToDisk();
    // Still dirty: the save was refused (read-only, or the file changed on disk), so stay here.
    if (session.isDirty || session.activeEditorDirty) return false;
    return dirtyDiagramHandles().length === 0 || saveDirtyDiagrams();
  }

  /** Asks every dirty diagram to save itself; true when all saves were written. */
  async function saveDirtyDiagrams(): Promise<boolean> {
    const results = await Promise.all(dirtyDiagramHandles().map((h) => h.requestSave()));
    const ok = results.every(Boolean);
    if (ok && session.activePath && !isSpecialView(session.activePath)) {
      markFileAccessEdited(session.activePath);
    }
    flashStatus(ok ? 'Saved' : 'Diagram not saved');
    updateSaveUi();
    return ok;
  }

  /** Writes a standalone diagram file (HTML diagram or Mermaid) the diagram handed back. */
  async function saveStandaloneDiagram(relPath: string, text: string): Promise<void> {
    if (adapter.capabilities.readOnly) {
      flashStatus('Read-only mode');
      throw new Error('Workspace is opened in read-only mode');
    }
    if (relPath !== session.activePath) throw new Error('This file is no longer open');
    await adapter.saveFile(relPath, text);
    if (relPath !== session.activePath) {
      markFileAccessEdited(relPath);
      return;
    }
    session.currentText = text;
    session.savedText = text;
    session.lastReviewedText = text;
    diagramDiskPending = null;
    renderNotices();
    markFileAccessEdited(relPath);
    flashStatus('Saved');
  }

  /** Puts a newer disk version into the open standalone diagram or HTML page. */
  function applyStandaloneDiskVersion(text: string) {
    diagramDiskPending = null;
    session.savedText = text;
    session.currentText = text;
    session.lastReviewedText = text;
    renderNotices();
    if (session.activeHtmlPage) {
      void session.activeHtmlPage.updateContent(text);
      return;
    }
    session.diagramHandles.forEach((h) => h.updateContent(text));
  }

  /**
   * Opens a link clicked in a spec or an HTML page: same file scrolls, other files open in the browser.
   * From the Home page the file opens in place, so Back returns to Home.
   */
  function openLinkedPath(relPath: string, headingSlug: string | null) {
    if (relPath === session.activePath) {
      scrollToHeadingSlug(headingSlug);
    } else if (session.activePath && adapter.openInNewTab) {
      void adapter.openInNewTab(relPath, headingSlug, session.activePath).catch(() => {
        void loadFile(relPath, headingSlug);
      });
    } else {
      void loadFile(relPath, headingSlug);
    }
  }

  /** Cite to AI on a plain HTML page: turns a pick inside the page into a review note draft. */
  function addReviewNoteFromHtmlPick(pick: HtmlReviewPick) {
    if (!session.reviewMode || !session.activePath) return;
    let { startLine, endLine } = pick;
    if (startLine === undefined && pick.text.trim()) {
      const hit = locateTextLines(session.currentText, pick.text);
      if (hit) ({ startLine, endLine } = hit);
    }
    const lines = startLine !== undefined ? { startLine, endLine: endLine ?? startLine } : {};
    const draft: Omit<ReviewNote, 'id' | 'comment'> =
      pick.kind === 'table' && pick.tableRow
        ? {
            path: session.activePath,
            kind: 'table',
            ...lines,
            snippet: `| ${pick.tableRow.join(' | ')} |`,
            ...(pick.tableHeader?.length
              ? {
                  tableHeaderMd: `| ${pick.tableHeader.join(' | ')} |\n| ${pick.tableHeader.map(() => ':---').join(' | ')} |`,
                }
              : {}),
          }
        : { path: session.activePath, kind: pick.kind === 'text' ? 'text' : 'block', ...lines, snippet: pick.text };
    openReviewComposerFor(draft, pick.rect);
  }

  /** Cite to AI on a text file: a selection of lines becomes a review note draft. */
  function addReviewNoteFromCodeSelection(sel: { startLine: number; endLine: number; text: string; rect: AnchorRect }) {
    if (!session.reviewMode || !session.activePath) return;
    openReviewComposerFor(
      { path: session.activePath, kind: 'text', startLine: sel.startLine, endLine: sel.endLine, snippet: sel.text },
      sel.rect
    );
  }

  // Who created each comment, resolved from its stable marker ID in Git.
  const commentAuthorCache = new Map<string, { label: string; uncertainty?: AuthorUncertainty }>();
  let commentAuthorSeq = 0;
  async function refreshCommentAuthors(docComments: SpecCommentItem[]) {
    const git = adapter.capabilities.gitHistory ? adapter.gitComments : undefined;
    const path = session.activePath;
    if (!git || !path) return;
    const seq = ++commentAuthorSeq;
    const keyOf = (comment: SpecCommentItem) => `${path}\n${comment.id ?? comment.blockId}`;
    const publish = () => {
      const out = new Map<string, { label: string; uncertainty?: AuthorUncertainty }>();
      for (const c of docComments) {
        const entry = commentAuthorCache.get(keyOf(c));
        if (entry) out.set(c.id ?? c.blockId, entry);
      }
      commentsController.setAuthors(out);
    };
    publish();
    const pending = docComments.filter((c) => !commentAuthorCache.has(keyOf(c)));
    if (pending.length === 0) return;
    try {
      for (const comment of pending) {
        const origin = await git.getOrigin(path, comment.id ?? comment.blockId);
        if (origin.status === 'unavailable') continue;
        const when = origin.status === 'committed' ? new Date(origin.authorDate) : null;
        const date = when && !Number.isNaN(when.getTime())
          ? ` · ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
          : '';
        const name = origin.authorName ?? 'Draft';
        const suffix = origin.status === 'draft' ? ' · Draft' : origin.verified ? ' · Verified' : '';
        commentAuthorCache.set(keyOf(comment), {
          label: `${name}${date}${suffix}`,
          uncertainty: origin.status === 'committed' ? origin.authorUncertainty : undefined,
        });
      }
    } catch {
      return;
    }
    if (seq === commentAuthorSeq && path === session.activePath) publish();
  }

  /** Shows the file as it was at the last Git commit, as an inline diff (nothing when unchanged or not in Git). */
  async function refreshCodeBaseline(relPath: string) {
    const git = adapter.capabilities.gitHistory ? adapter.git : undefined;
    let baseline: string | null = null;
    try {
      const log = git ? await git.getLog(relPath, { limit: 1 }) : null;
      if (git && log?.status === 'ok' && log.changedSinceHead && log.commits[0]) {
        baseline = await git.getFileAtCommit(relPath, log.commits[0].hash);
      }
    } catch {
      baseline = null;
    }
    if (session.activePath === relPath) activeCodeView?.setBaseline(baseline);
  }

  async function mountCodeFile(relPath: string, loadSeq: number) {
    const host = document.createElement('div');
    host.className = 'sb-code-file';
    formatBtnEl.hidden = getFileExtension(relPath) !== '.json';
    docEl.appendChild(host);
    const { mountCodeFileView } = await import('./codeFileView.ts');
    if (loadSeq !== activeLoadSeq || session.activePath !== relPath || !host.isConnected) return;
    activeCodeView = mountCodeFileView(host, {
      text: session.currentText,
      ext: getFileExtension(relPath),
      onChange: (text) => {
        session.currentText = text;
        session.isDirty = text !== session.savedText;
        updateSaveUi();
      },
      onSelect: (sel) => addReviewNoteFromCodeSelection(sel),
    });
    void refreshCodeBaseline(relPath);
  }

  /** Puts the local files of an HTML page into its preview copy. `docPath`: the page, or the document that shows it. */
  function embedAssetsFor(docPath: string): ((html: string, pagePath?: string) => Promise<string>) | undefined {
    if (!adapter.readBinary || !adapter.getFileInfo) return undefined;
    const reader = {
      size: async (rel: string) => (await adapter.getFileInfo!(rel, docPath)).size,
      read: (rel: string) => adapter.readBinary!(rel, docPath),
    };
    return (html, pagePath) => embedPageAssets(html, reader, pagePath);
  }

  function mountStandaloneHtmlPage(relPath: string) {
    const host = document.createElement('div');
    host.className = 'sb-standalone-html-host';
    docEl.appendChild(host);
    const inline = !adapter.capabilities.openInTextEditor;
    session.activeHtmlPage = mountHtmlPage(host, {
      path: relPath,
      html: session.currentText,
      embedAssets: embedAssetsFor(relPath),
      openInTextEditorLabel: inline ? 'View source' : 'Open in VS Code',
      sourceMode: inline ? 'inline' : 'external',
      renderSourceHtml: (text) => renderCodeBlockHtml(text, 'html'),
      onOpenInTextEditor: () => void adapter.openSourceFile?.(relPath, relPath),
      // The page gives links as written; resolve them against the page's own folder.
      onOpenLocalLink: (href, hash) => {
        const parsed = parseLocalMarkdownLink(hash ? `${href}#${hash}` : href, relPath);
        if (!parsed.isExternal && parsed.targetPath) openLinkedPath(parsed.targetPath, parsed.headingSlug);
      },
      onOpenExternalLink: (url) => {
        const trimmed = url.trim();
        if (!/^(?:https?:\/\/|mailto:)/i.test(trimmed)) return;
        if (adapter.openExternalUrl) {
          void adapter.openExternalUrl(trimmed);
        } else {
          window.open(trimmed, '_blank', 'noopener,noreferrer');
        }
      },
      onReviewPick: (pick) => addReviewNoteFromHtmlPick(pick),
    });
    if (session.reviewMode) session.activeHtmlPage.setReviewMode(true);
  }

  function renderNonMarkdownFile(relPath: string) {
    releaseCurrentDiagramsForNavigation();
    session.activeHtmlPage?.destroy();
    session.activeHtmlPage = null;
    docEl.innerHTML = '';
    const ext = getFileExtension(relPath).replace(/^\./, '');
    const isHtmlFile = getFileExtension(relPath) === '.html';
    const diagramDesc =
      isHtmlFile && !isUltimateDiagramHtml(session.currentText)
        ? null
        : classifyDiagramEmbed(`![${getFileBasename(relPath)}](${relPath})`);
    const hasPreview = (isHtmlFile && !diagramDesc) || Boolean(diagramDesc);
    rawDocBtnEl.hidden = !hasPreview;
    if (!hasPreview || session.isRawDocMode) {
      docEl.innerHTML = renderCodeBlockHtml(session.currentText, ext);
      return;
    }
    if (isHtmlFile && !diagramDesc) {
      mountStandaloneHtmlPage(relPath);
      return;
    }
    if (diagramDesc) {
      const host = document.createElement('div');
      host.className = 'sb-standalone-diagram-host';
      docEl.appendChild(host);
      const handle = mountDiagramCard(host, diagramDesc, session.currentText, {
        theme: resolveEffectiveTheme(),
        standalone: true,
        onOpenSource: (p) => void adapter.openSourceFile?.(p, relPath),
        onDownloadFile: adapter.saveExportedFile
          ? (filename, dataUrl) => adapter.saveExportedFile!(filename, dataUrl)
          : undefined,
        onCopyText: (t) => adapter.copyToClipboard(t),
        onDirtyChange: () => updateSaveUi(),
        ...(diagramDesc.kind === 'html'
          ? { onSaveHtmlDiagram: (_p: string, html: string) => saveStandaloneDiagram(relPath, html) }
          : {}),
      });
      session.diagramHandles.push(handle);
      if (diagramDesc.kind === 'html' || diagramDesc.kind === 'mermaid') {
        saveStatusEl.hidden = false;
        dirtyStatusEl.hidden = false;
        openSourceBtnEl.hidden = !adapter.openSourceFile;
      }
    }
  }

  async function loadFile(
    relPath: string,
    headingSlug?: string | null,
    options?: {
      recordHistory?: boolean;
      restore?: ViewState | null;
      restoreMovedFile?: boolean;
      line?: number;
      preloaded?: { text?: string; reviewedCopy?: string | null; skipOpenFile?: boolean };
      /** `restore` already carries the unsaved text (the open file was renamed or moved). */
      keepsUnsavedText?: boolean;
      /** The user chose to stay on the current file. */
      onCancel?: () => void;
    }
  ) {
    if (relPath !== session.activePath) {
      const leave = await (options?.keepsUnsavedText ? confirmLeaveDirtyDiagrams() : confirmLeaveUnsavedEdits());
      if (!leave) {
        fileBrowser.setActivePath(session.activePath);
        options?.onCancel?.();
        return;
      }
    }
    if (session.activePath) {
      flushPendingLiveSync();
    } else {
      clearPendingLiveSync();
    }
    // After a failed restore the first user navigation starts saving state again.
    if (startupSettled) viewStateReady = true;
    pendingHeadingSlug = headingSlug || null;
    const loadSeq = ++activeLoadSeq;
    clearFlashTimer();
    endCompareState();
    flushReviewedCopySave();
    flushUndoHistorySave();
    reviewedCopyPath = '';
    hasReviewedCopy = false;
    linkController.closeAll();
    document.querySelectorAll('.sb-floating-bar, .sb-move-menu').forEach((el) => el.remove());
    session.activePreviewHandle?.destroy();
    session.activePreviewHandle = null;
    session.activeHtmlPage?.destroy();
    session.activeHtmlPage = null;
    activeCodeView?.destroy();
    activeCodeView = null;
    diagramDiskPending = null;
    closeInlineLightbox?.();
    closeInlineLightbox = null;
    if (activeSpotlight?.handle.isOpen()) {
      activeSpotlight.handle.close();
    }
    activeSpotlight = null;
    activeHomePage?.destroy();
    activeHomePage = null;
    activeHistoryPage?.destroy();
    activeHistoryPage = null;
    destroySearchPage();
    selectedBlockAnchor = null;
    selectedBlockLabel = '';
    const leaving = leavingDirtyReport(lastReportedDirty, session.activePath, relPath);
    if (leaving) {
      lastReportedDirty = false;
      adapter.dirtyStateChanged?.(leaving);
    }
    const fromBoard = session.activePath === BOARD_VIEW_PATH ? boardScope : undefined;
    session.activePath = relPath;
    // The home page has nothing to cite. A review that is already on keeps its Exit button in the notes panel.
    reviewBtnEl.hidden = !relPath;
    // After the path changed: saving a setting draws the board again while it is the open page.
    if (relPath !== BOARD_VIEW_PATH) destroyBoardPage();
    // Now, so that the bar does not move the page after its scroll place is set.
    renderSpecPath();
    fileBrowser.setActivePath(relPath);
    if (isMarkdownFile(relPath)) showCurrentSpecs();
    session.editingBlockId = null;
    session.activeEditor = null;
    session.activeEditorDirty = false;
    setEditingToolbar(false);
    session.isRawDocMode = false;
    destroyRawMdView();
    rawDocBtnEl.setAttribute('aria-pressed', 'false');
    formatBtnEl.hidden = true;
    dismissDiscardUndo?.();
    dismissDiscardUndo = null;
    openSourceBtnEl.hidden = true;
    session.isDirty = false;
    pendingExternal = null;
    keepMineFor = null;
    activeFileGone = false;
    showExternalReview = false;
    removedNotice = null;
    renderNotices();
    collapsedHeadings.clear();
    if (!relPath || isSpecialView(relPath)) {
      const isBoard = relPath === BOARD_VIEW_PATH;
      if (isBoard) {
        pendingHeadingSlug = null;
        setBoardScope(headingSlug || boardScope);
      }
      if (options?.recordHistory !== false) navHistory.push(relPath, isBoard ? boardScope : undefined);
      pendingBlockAnchor = null;
      resetActiveFileMetadata();
      setReadOnlyBinaryToolbar(false);
      if (relPath) rawDocBtnEl.hidden = true;
      session.currentText = '';
      session.savedText = '';
      session.lastReviewedText = '';
      diffEntries = [];
      syncFocusModeClasses();
      htmlDiagrams = {};
      docHistory.reset('');
      jumpPill.update(diffEntries);
      updateSaveUi();
      updateNavUi();
      renderDocument();
      if (relPath === SEARCH_VIEW_PATH) {
        docEl.scrollTop = 0;
        for (let el: Element | null = docEl.parentElement; el; el = el.parentElement) {
          if (el.scrollTop > 0) el.scrollTop = 0;
        }
        window.scrollTo(0, 0);
      }
      // No file is open now: the host forgets the last one, so a click on it opens it again.
      if (!relPath || isBoard) void adapter.openFile('', isBoard ? { boardScope } : undefined).catch(() => {});
      if (!relPath || isBoard) showCurrentSpecs();
      return;
    }

    if (options?.recordHistory !== false) {
      navHistory.push(relPath, headingSlug);
    }
    updateNavUi();
    recordRecentFile(relPath);
    recordFileAccess(relPath, headingSlug);

    if (!options?.preloaded?.skipOpenFile) {
      await adapter.openFile(relPath, { headingSlug, line: options?.line, boardScope: fromBoard });
      if (loadSeq !== activeLoadSeq) return;
    }

    if (isBinaryOrReferencePreview(relPath)) {
      resetActiveFileMetadata();
      setReadOnlyBinaryToolbar(true);
      session.currentText = '';
      session.savedText = '';
      session.lastReviewedText = '';
      diffEntries = [];
      syncFocusModeClasses();
      htmlDiagrams = {};
      releaseCurrentDiagramsForNavigation();
      lastRenderedPath = '';
      jumpPill.update(diffEntries);
      updateSaveUi();
      conflictHostEl.innerHTML = '';
      setFilepath(relPath);

      const handle = await mountCurrentBinaryPreview(docEl, {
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
        onOpenInDefaultTab: adapter.openSourceFile
          ? () => void adapter.openSourceFile!(relPath, relPath)
          : undefined,
        initialReviewMode: session.reviewMode,
        onQuoteFile: (suffix) => {
          const isAnchor = suffix?.startsWith('page=') || suffix?.startsWith('section=') || suffix?.startsWith('slide=');
          const ref = isAnchor ? `@${relPath}#${suffix}` : suffix ? `@${relPath} (Sheet: ${suffix})` : `@${relPath}`;
          void adapter.copyToClipboard(ref, isAnchor ? `${relPath} [${suffix}]` : suffix ? `${relPath} [${suffix}]` : relPath);
        },
        onTableRendered: () =>
          requestAnimationFrame(() => {
            applyStickyOffsets();
            updateStickyHeaders();
          }),
      }, () => loadSeq === activeLoadSeq);
      if (!handle) return;
      session.activePreviewHandle = handle;
      if (headingSlug) handle.workbook?.revealCell(headingSlug);
      scheduleStickyUpdate();
      return;
    }

    if (isMermaidFile(relPath)) {
      resetActiveFileMetadata();
      setReadOnlyBinaryToolbar(true);
      try {
        session.currentText = await adapter.readFile(relPath);
      } catch {
        if (loadSeq !== activeLoadSeq) return;
        showMissingFile(relPath);
        return;
      }
      if (loadSeq !== activeLoadSeq) return;
      session.savedText = session.currentText;
      session.lastReviewedText = session.currentText;
      diffEntries = [];
      syncFocusModeClasses();
      htmlDiagrams = {};
      releaseCurrentDiagramsForNavigation();
      lastRenderedPath = '';
      jumpPill.update(diffEntries);
      updateSaveUi();
      conflictHostEl.innerHTML = '';
      setFilepath(relPath);

      docEl.innerHTML = '';
      const host = document.createElement('div');
      host.className = 'sb-standalone-diagram-host';
      docEl.appendChild(host);

      const handle = mountDiagramCard(
        host,
        {
          kind: 'mermaid',
          source: 'embed',
          title: getFileBasename(relPath),
          path: relPath,
        },
        session.currentText,
        {
          theme: resolveEffectiveTheme(),
          standalone: true,
          onOpenSource: (p) => void adapter.openSourceFile?.(p, relPath),
          onDownloadFile: adapter.saveExportedFile
            ? (filename, dataUrl) => adapter.saveExportedFile!(filename, dataUrl)
            : undefined,
          onCopyText: (t) => adapter.copyToClipboard(t),
          onDirtyChange: () => updateSaveUi(),
          onSaveMermaidDiagram: (nextMermaid) => saveStandaloneDiagram(relPath, nextMermaid),
        }
      );
      session.diagramHandles.push(handle);
      saveStatusEl.hidden = false;
      dirtyStatusEl.hidden = false;
      openSourceBtnEl.hidden = !adapter.openSourceFile;
      scheduleStickyUpdate();
      return;
    }

    setReadOnlyBinaryToolbar(false);
    if (isMarkdownFile(relPath)) {
      void refreshActiveFileMetadata(relPath);
    } else {
      resetActiveFileMetadata();
    }
    let diskText: string;
    let reviewedCopy: string | null;
    try {
      [diskText, reviewedCopy] = await Promise.all([
        options?.preloaded?.text !== undefined ? Promise.resolve(options.preloaded.text) : adapter.readFile(relPath),
        options?.preloaded?.reviewedCopy !== undefined && isOutsideChangeHighlightsEnabled()
          ? Promise.resolve(options.preloaded.reviewedCopy)
          : isMarkdownFile(relPath) && isOutsideChangeHighlightsEnabled()
            ? loadReviewedCopy(relPath)
            : Promise.resolve(null),
      ]);
    } catch {
      if (loadSeq !== activeLoadSeq) return;
      showMissingFile(relPath);
      return;
    }
    if (loadSeq !== activeLoadSeq) return;
    session.currentText = diskText;
    session.savedText = session.currentText;
    // Highlight everything changed since the user last reviewed this file (even while it was closed).
    hasReviewedCopy = reviewedCopy !== null;
    session.lastReviewedText = reviewedCopy ?? session.currentText;
    // Unsaved edits from before the tab was unloaded come back as the buffer; if the file changed
    // meanwhile, that is handled like an outside change that arrived while the buffer was dirty.
    const dirtyRestore = decideDirtyRestore(options?.restore ?? null, relPath, diskText, options?.restoreMovedFile);
    if (dirtyRestore.kind === 'reapply') {
      session.currentText = dirtyRestore.text;
      session.isDirty = true;
      if (
        dirtyRestore.reviewInSync === true ||
        (dirtyRestore.reviewInSync === undefined && (reviewedCopy === null || reviewedCopy === diskText))
      ) {
        session.lastReviewedText = dirtyRestore.text;
      } else if (dirtyRestore.reviewedText !== undefined) {
        session.lastReviewedText = dirtyRestore.reviewedText;
      }
    } else if (dirtyRestore.kind === 'conflict') {
      session.currentText = dirtyRestore.text;
      session.savedText = dirtyRestore.baseText;
      session.isDirty = true;
      if (dirtyRestore.reviewInSync === true) {
        session.lastReviewedText = dirtyRestore.text;
      } else if (dirtyRestore.reviewedText !== undefined) {
        session.lastReviewedText = dirtyRestore.reviewedText;
      }
      pendingExternal = dirtyRestore.diskText;
      renderNotices();
    }
    fileBrowser.setActivePath(relPath);
    diffEntries = [];
    syncFocusModeClasses();
    if (isMarkdownFile(relPath)) reviewedCopyPath = relPath;

    if (isPlainTextFile(relPath)) {
      htmlDiagrams = {};
      releaseCurrentDiagramsForNavigation();
      lastRenderedPath = '';
      jumpPill.update([]);
      conflictHostEl.innerHTML = '';
      setFilepath(relPath);
      docEl.innerHTML = '';
      rawDocBtnEl.hidden = true;
      await mountCodeFile(relPath, loadSeq);
      if (loadSeq !== activeLoadSeq) return;
      updateSaveUi();
      scheduleStickyUpdate();
      return;
    }

    if (!isMarkdownFile(relPath)) {
      setReadOnlyBinaryToolbar(true);
      htmlDiagrams = {};
      lastRenderedPath = '';
      jumpPill.update(diffEntries);
      updateSaveUi();
      conflictHostEl.innerHTML = '';
      setFilepath(relPath);
      renderNonMarkdownFile(relPath);
      scheduleStickyUpdate();
      return;
    }

    const blocks = getParsedBlocks(session.currentText);
    headingCache.set(relPath, headingsFromBlocks(relPath, blocks));
    const diagramPaths = blocks
      .filter((b) => b.type === 'htmlDiagram' && b.diagramPath)
      .map((b) => b.diagramPath as string);
    const embedDiagramPaths = Array.from(
      new Set(
        blocks
          .filter(
            (b) =>
              b.type === 'diagram' &&
              b.diagram?.source === 'embed' &&
              b.diagram.kind !== 'mermaid' &&
              Boolean(b.diagramPath)
          )
          .map((b) => b.diagramPath as string)
      )
    );
    htmlDiagrams = diagramPark.peekHtmlDiagrams(relPath) ?? {};
    if (diagramPaths.length > 0) {
      void adapter
        .readHtmlDiagrams(relPath, diagramPaths)
        .then((loaded) => {
          if (loadSeq !== activeLoadSeq || session.activePath !== relPath) return;
          Object.assign(htmlDiagrams, loaded);
          for (const [diagPath, html] of Object.entries(loaded)) {
            for (const entry of renderedDiagrams) {
              if (entry.path === diagPath) {
                updateDiagramEntryContent(entry, html);
              }
            }
          }
        })
        .catch(() => {});
    }
    if (embedDiagramPaths.length > 0 && adapter.readTextFile) {
      void Promise.all(
        embedDiagramPaths.map((diagPath) =>
          adapter
            .readTextFile!(diagPath, relPath)
            .then((text) => ({ diagPath, text }))
            .catch(() => null)
        )
      ).then((results) => {
        if (loadSeq !== activeLoadSeq || session.activePath !== relPath) return;
        for (const item of results) {
          if (!item) continue;
          htmlDiagrams[item.diagPath] = item.text;
          for (const entry of renderedDiagrams) {
            if (entry.path === item.diagPath) {
              updateDiagramEntryContent(entry, item.text);
            }
          }
        }
      });
    }
    docHistory.reset(session.currentText);
    if (usesDiskUndoWindow && adapter.loadUndoWindow) {
      void adapter
        .loadUndoWindow(relPath, {
          expectedCurrentText: session.currentText,
          windowSize: RAM_UNDO_WINDOW_SIZE,
        })
        .then((win) => {
          if (loadSeq !== activeLoadSeq || session.activePath !== relPath) return;
          if (docHistory.canUndo() || docHistory.canRedo()) return;
          if (docHistory.applyWindow(win, session.currentText)) {
            updateSaveUi();
          }
        })
        .catch(() => {});
    } else if (adapter.loadUndoHistory) {
      void adapter
        .loadUndoHistory(relPath)
        .then((snap) => {
          if (loadSeq !== activeLoadSeq || session.activePath !== relPath) return;
          if (docHistory.canUndo() || docHistory.canRedo()) return;
          if (docHistory.restoreSnapshot(snap, session.currentText)) {
            updateSaveUi();
          }
        })
        .catch(() => {});
    }
    recomputeDiffs();
    updateSaveUi();
    const savedLayout = layoutFor(options?.restore ?? null, relPath, session.currentText);
    if (savedLayout) {
      savedLayout.collapsed.forEach((id) => collapsedHeadings.add(id));
      savedLayout.details.forEach((id) => toggledDetails.add(id));
      session.isRawDocMode = savedLayout.raw;
      rawDocBtnEl.setAttribute('aria-pressed', String(session.isRawDocMode));
    }
    renderDocument();
    if (options?.line && options.line > 0) {
      pendingBlockAnchor = null;
      scrollToLine(options.line, headingSlug);
    } else if (savedLayout?.scroll) {
      restoreScrollPosition(savedLayout.scroll, relPath, loadSeq);
    } else if (headingSlug) {
      pendingBlockAnchor = null;
      scrollToHeadingSlug(headingSlug);
    } else if (pendingBlockAnchor) {
      const targetAnchor = pendingBlockAnchor;
      pendingBlockAnchor = null;
      scrollToBlockAnchor(targetAnchor);
    } else {
      docEl.scrollTop = 0;
      for (let el: Element | null = docEl.parentElement; el; el = el.parentElement) {
        if (el.scrollTop > 0) el.scrollTop = 0;
      }
      window.scrollTo(0, 0);
    }
  }

  function showMissingFile(relPath: string) {
    setReadOnlyBinaryToolbar(true);
    session.currentText = '';
    session.savedText = '';
    session.lastReviewedText = '';
    diffEntries = [];
    syncFocusModeClasses();
    htmlDiagrams = {};
    session.diagramHandles.forEach((h) => h.destroy());
    session.diagramHandles = [];
    renderedDiagrams = [];
    lastRenderedPath = '';
    jumpPill.update(diffEntries);
    updateSaveUi();
    conflictHostEl.innerHTML = '';
    hasRightPanelContent = false;
    activeOutlineHostEl = null;
    activeCommentsHostEl = null;
    openCommentsCount = 0;
    commentsController.clearHighlights();
    rightPanelEl.innerHTML = '';
    applyRightPanelLayout();
    setFilepath(relPath);
    renderMissingFilePrompt(docEl, {
      path: relPath,
      canCreate: !adapter.capabilities.readOnly,
      onCreate: async () => {
        const slash = relPath.lastIndexOf('/');
        const dir = slash > 0 ? relPath.slice(0, slash) : '';
        const name = slash >= 0 ? relPath.slice(slash + 1) : relPath;
        let targetPath = relPath;
        if (adapter.fileOp) {
          const res = await adapter.fileOp({ op: 'newFile', dir, name });
          if (res.paths[0]) targetPath = res.paths[0];
        } else {
          const ext = getFileExtension(name).toLowerCase();
          const title = ext ? name.slice(0, -ext.length) : name;
          await adapter.saveFile(relPath, ext === '.md' || !ext ? `# ${title}\n` : '');
        }
        await fileBrowser.reload();
        await loadFile(targetPath, null);
      },
      onGoHome: () => {
        void loadFile('');
      },
    });
    scheduleStickyUpdate();
  }

  function applyStickyOffsetsForWrap(wrap: Element) {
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
    // A found cell must not stop under the frozen columns.
    if (wrap.classList.contains('sb-sheet-table-wrap')) (wrap as HTMLElement).style.scrollPaddingInlineStart = `${acc}px`;
  }

  function applyStickyOffsetsIn(container: HTMLElement) {
    container.querySelectorAll('.spec-table-wrap').forEach((wrap) => {
      applyStickyOffsetsForWrap(wrap);
    });
  }

  function applyStickyOffsets() {
    applyStickyOffsetsIn(docEl);
  }

  const activeFloatingRowByTable = new WeakMap<HTMLTableElement, HTMLTableRowElement>();
  const clearFloatingRow = (tr: HTMLTableRowElement | undefined) => {
    if (!tr) return;
    tr.querySelectorAll<HTMLElement>('.sb-cell-sticky-inner').forEach((inner) => {
      if (inner.style.transform) inner.style.transform = '';
    });
  };

  let stickyRafId: number | null = null;
  /** What the path bar was drawn for. */
  let specPathFor: { model: SpecModel | null; path: string } | null = null;

  function syncStickyTableScrollbar(wrapEl: HTMLElement, hiddenBySection: boolean, viewportBottom = window.innerHeight) {
    let bar = wrapEl.nextElementSibling as HTMLElement | null;
    if (!bar || !bar.classList.contains('sb-table-sticky-scroll')) {
      if (hiddenBySection || wrapEl.scrollWidth <= wrapEl.clientWidth + 1) return;
      bar = document.createElement('div');
      bar.className = 'sb-table-sticky-scroll';
      bar.setAttribute('aria-hidden', 'true');
      const inner = document.createElement('div');
      inner.className = 'sb-table-sticky-scroll-inner';
      bar.appendChild(inner);
      wrapEl.after(bar);
      wrapEl.addEventListener(
        'scroll',
        () => {
          if (Math.abs(bar!.scrollLeft - wrapEl.scrollLeft) > 0.5) {
            bar!.scrollLeft = wrapEl.scrollLeft;
          }
        },
        { passive: true }
      );
      bar.addEventListener(
        'scroll',
        () => {
          if (Math.abs(wrapEl.scrollLeft - bar!.scrollLeft) > 0.5) {
            wrapEl.scrollLeft = bar!.scrollLeft;
          }
        },
        { passive: true }
      );
    }

    if (hiddenBySection) {
      bar.hidden = true;
      return;
    }

    const wrapRect = wrapEl.getBoundingClientRect();
    const show = shouldShowStickyTableScrollbar(
      wrapRect.top,
      wrapRect.bottom,
      wrapEl.scrollWidth,
      wrapEl.clientWidth,
      viewportBottom
    );
    bar.hidden = !show;
    if (show) {
      const inner = bar.firstElementChild as HTMLElement | null;
      if (inner) inner.style.width = `${wrapEl.scrollWidth}px`;
      if (Math.abs(bar.scrollLeft - wrapEl.scrollLeft) > 0.5) {
        bar.scrollLeft = wrapEl.scrollLeft;
      }
    }
  }

  function updateTableStickyIn(container: HTMLElement, stickyTopY: number, viewportBottom: number) {
    // Spreadsheet previews scroll inside their own box and keep their header with CSS alone.
    container.querySelectorAll('.spec-table-wrap:not(.sb-sheet-table-wrap)').forEach((wrap) => {
      const tableEl = wrap.querySelector('table');
      const theadEl = tableEl?.querySelector('thead') as HTMLElement | null;
      if (!tableEl || !theadEl) return;

      const wrapEl = wrap as HTMLElement;
      const isHidden = Boolean(wrapEl.closest('.sb-section-hidden'));
      const freezeRows = Math.max(1, Number(wrap.getAttribute('data-freeze-rows') || '1'));
      if (isHidden) {
        theadEl.style.transform = '';
        theadEl.classList.remove('is-stuck');
        if (freezeRows > 1) {
          Array.from(tableEl.querySelectorAll('tbody tr')).slice(0, freezeRows - 1).forEach((tr) => {
            (tr as HTMLElement).style.transform = '';
            tr.classList.remove('is-stuck');
          });
        }
        tableEl.querySelectorAll<HTMLElement>('.sb-cell-sticky-inner').forEach((inner) => {
          inner.style.transform = '';
        });
        syncStickyTableScrollbar(wrapEl, true, viewportBottom);
        return;
      }

      const wrapRect = wrapEl.getBoundingClientRect();
      const isStuck = theadEl.classList.contains('is-stuck') || activeFloatingRowByTable.has(tableEl);
      if (viewportBottom > 0 && wrapRect.top > viewportBottom + 200 && !isStuck) {
        const bar = wrapEl.nextElementSibling as HTMLElement | null;
        if (bar && bar.classList.contains('sb-table-sticky-scroll')) {
          bar.hidden = true;
        }
        return;
      }

      const extraBodyRows =
        freezeRows > 1
          ? (Array.from(tableEl.querySelectorAll('tbody tr')).slice(0, freezeRows - 1) as HTMLElement[])
          : [];

      syncStickyTableScrollbar(wrapEl, false, viewportBottom);

      const tableRect = tableEl.getBoundingClientRect();
      const theadHeight = theadEl.getBoundingClientRect().height;
      const extraHeight = extraBodyRows.reduce((acc, tr) => acc + tr.getBoundingClientRect().height, 0);
      const offset = computeStickyTableHeaderOffset(
        tableRect.top,
        tableRect.bottom,
        theadHeight + extraHeight,
        stickyTopY
      );

      if (offset > 0) {
        theadEl.style.transform = `translateY(${offset}px)`;
        theadEl.classList.add('is-stuck');
        extraBodyRows.forEach((tr) => {
          tr.style.transform = `translateY(${offset}px)`;
          tr.classList.add('is-stuck');
        });
      } else {
        theadEl.style.transform = '';
        theadEl.classList.remove('is-stuck');
        extraBodyRows.forEach((tr) => {
          tr.style.transform = '';
          tr.classList.remove('is-stuck');
        });
      }

      const rowStickyTopY = stickyTopY + theadHeight + extraHeight;
      const isTableEditing = Boolean((wrap as HTMLElement).closest('.sb-editing'));
      const prevFloatingRow = activeFloatingRowByTable.get(tableEl);
      if (isTableEditing || tableRect.bottom <= rowStickyTopY || tableRect.top >= viewportBottom) {
        if (prevFloatingRow) {
          clearFloatingRow(prevFloatingRow);
          activeFloatingRowByTable.delete(tableEl);
        }
        return;
      }

      const tbody = tableEl.tBodies[0];
      const bodyRows = tbody?.rows;
      const crossing = bodyRows
        ? findRowCrossingY(
            bodyRows.length,
            (idx) => {
              const r = bodyRows[idx]?.getBoundingClientRect();
              return r ? { top: r.top, bottom: r.bottom } : null;
            },
            rowStickyTopY
          )
        : null;
      const frozenSet = new Set(extraBodyRows);
      const nextFloatingRow =
        crossing &&
        bodyRows &&
        !frozenSet.has(bodyRows[crossing.index]) &&
        crossing.rect.bottom - crossing.rect.top >= 120
          ? bodyRows[crossing.index]
          : undefined;

      if (prevFloatingRow && prevFloatingRow !== nextFloatingRow) {
        clearFloatingRow(prevFloatingRow);
      }
      if (!nextFloatingRow) {
        activeFloatingRowByTable.delete(tableEl);
        return;
      }
      activeFloatingRowByTable.set(tableEl, nextFloatingRow);
      nextFloatingRow.querySelectorAll<HTMLTableCellElement>(':scope > td').forEach((td) => {
        let inner = td.querySelector<HTMLElement>(':scope > .sb-cell-sticky-inner');
        if (!inner) {
          inner = document.createElement('div');
          inner.className = 'sb-cell-sticky-inner';
          while (td.firstChild) inner.appendChild(td.firstChild);
          td.appendChild(inner);
        }
        const cs = getComputedStyle(td);
        const padTop = parseFloat(cs.paddingTop) || 0;
        const padBottom = parseFloat(cs.paddingBottom) || 0;
        const tdRect = td.getBoundingClientRect();
        const contentHeight = inner.getBoundingClientRect().height;
        const cellOffset = computeStickyTableCellOffset(
          tdRect.top,
          tdRect.bottom,
          contentHeight,
          padTop,
          padBottom,
          rowStickyTopY
        );
        inner.style.transform = cellOffset > 0 ? `translateY(${cellOffset}px)` : '';
      });
    });
  }

  function updateStickyHeaders() {
    stickyRafId = null;
    const toolbarBottom = toolbarEl.getBoundingClientRect().bottom || 44;
    renderSpecPath();
    const barBox = breadcrumbsEl.getBoundingClientRect();
    const stickyBottom = breadcrumbsEl.hidden ? toolbarBottom : barBox.bottom || toolbarBottom;
    // In a narrow window the open side panel covers the page, so the dots would stand on the text.
    const panelCoversPage = Boolean(narrowPanelMq?.matches) && !rightPanelEl.hidden;
    const showDots =
      !panelCoversPage && isMarkdownFile(session.activePath) && !session.isRawDocMode && !session.activePreviewHandle && !detectMergeConflict(session.currentText);
    outlineDots.setEnabled(showDots);
    if (showDots) {
      const { activeThreshold } = computeHeadingJumpOffsets(
        toolbarEl.getBoundingClientRect().height || toolbarBottom,
        barBox.height || STICKY_BREADCRUMB_HEIGHT,
        !breadcrumbsEl.hidden
      );
      const paneBottom = window.innerHeight || document.documentElement.clientHeight || 0;
      const headingItems: HeadingLayoutItem[] = [];
      const visibleIds = new Set<string>();
      for (const blockEl of docEl.querySelectorAll<HTMLElement>('.sb-block[data-block-type="heading"]')) {
        if (blockEl.classList.contains('sb-section-hidden')) continue;
        const rect = blockEl.getBoundingClientRect();
        if (rect.top >= paneBottom) break;
        const id = blockEl.dataset.blockId;
        const depth = Number(blockEl.dataset.headingDepth || '1');
        if (!id || depth > OUTLINE_MAX_DEPTH) continue;
        headingItems.push({ id, depth, text: '', top: rect.top });
        if (rect.bottom > stickyBottom) visibleIds.add(id);
      }
      const current = computeActiveHeadingTrail(headingItems, activeThreshold).at(-1) ?? headingItems[0];
      const layoutTop = Math.max(stickyBottom, 0);
      outlineDots.layout({
        top: layoutTop,
        right: rightPanelEl.hidden ? mainLayoutEl.getBoundingClientRect().right : rightPanelEl.getBoundingClientRect().left,
        height: Math.max(0, (isContainerScroller ? container.getBoundingClientRect().bottom : paneBottom) - layoutTop),
      });
      outlineDots.setPlace({ currentId: current?.id ?? '', visibleIds });
    }

    const stickyTopY = breadcrumbsEl.hidden
      ? toolbarBottom
      : breadcrumbsEl.getBoundingClientRect().bottom || toolbarBottom;

    updateTableStickyIn(docEl, stickyTopY, window.innerHeight);

    if (activeSpotlight?.handle.isOpen()) {
      const bodyRect = activeSpotlight.handle.bodyEl.getBoundingClientRect();
      updateTableStickyIn(activeSpotlight.handle.bodyEl, bodyRect.top, bodyRect.bottom);
    }

    if (hasRightPanelContent && isRightPanelOpen() && rightPanelTab === 'comments' && activeCommentsHostEl) {
      // The comments pane is the scroll container (the panel itself no longer scrolls).
      commentsController.syncScrollWithPage(activeCommentsHostEl, stickyTopY);
    }
  }

  function scheduleStickyUpdate() {
    if (stickyRafId !== null) return;
    stickyRafId = requestAnimationFrame(updateStickyHeaders);
  }

  /** Shows for each open spec, also while the Specs section is folded. Only a change of the page or the specs changes the path, not a scroll. */
  function renderSpecPath() {
    if (specPathFor?.model === boardModel && specPathFor.path === session.activePath) return;
    specPathFor = { model: boardModel, path: session.activePath };
    const path = boardModel && isMarkdownFile(session.activePath) ? specFilePath(boardModel, session.activePath) : [];
    breadcrumbsEl.hidden = path.length === 0;
    document.documentElement.style.scrollPaddingTop = `${headingJumpOffset(path.length > 0)}px`;
    breadcrumbsInnerEl.innerHTML = path
      .map(({ scope, title, level }, idx, all) => {
        const isLast = idx === all.length - 1;
        const sep = idx > 0 ? `<span class="sb-breadcrumb-sep" aria-hidden="true">${iconSvg('chevron-right', 12)}</span>` : '';
        const cls = `sb-breadcrumb-item${isLast ? ' is-current' : ''}`;
        const current = isLast ? ' aria-current="page"' : '';
        const name = level ? level[0].toUpperCase() + level.slice(1) : '';
        const icon = level
          ? `<span class="sb-breadcrumb-level" data-spec-tone="${level}" title="${name}">${iconSvg(`spec-${level}`, 14)}<span class="sb-sr-only">${name}: </span></span>`
          : '';
        const label = `${icon}<span class="sb-breadcrumb-label">${escapeHtml(title)}</span>`;
        return sep + (scope === null
          ? `<span class="${cls}" title="${escapeHtml(title)}"${current}>${label}</span>`
          : `<button type="button" class="${cls}" data-spec-scope="${escapeHtml(scope)}" title="Open the board of ${escapeHtml(title)}"${current}>${label}</button>`);
      })
      .join('');
  }

  const onSpecPathClick = (e: MouseEvent) => {
    const scope = (e.target as HTMLElement).closest<HTMLElement>('[data-spec-scope]')?.dataset.specScope;
    if (!scope || e.button > 1) return;
    if (openBoardInNewTab && wantsNewTab(e)) openBoardInNewTab(scope);
    else if (e.button === 0) openBoardView(scope);
  };
  breadcrumbsInnerEl.addEventListener('click', onSpecPathClick);
  breadcrumbsInnerEl.addEventListener('auxclick', onSpecPathClick);
  // Without this, a middle press starts the scroll mode of the browser.
  breadcrumbsInnerEl.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });

  let liveSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingLiveDiffSync = false;
  let pendingLiveSaveUiSync = false;

  function clearPendingLiveSync() {
    if (liveSyncTimer !== null) {
      clearTimeout(liveSyncTimer);
      liveSyncTimer = null;
    }
    pendingLiveDiffSync = false;
    pendingLiveSaveUiSync = false;
  }

  function flushPendingLiveSync() {
    if (liveSyncTimer !== null) {
      clearTimeout(liveSyncTimer);
      liveSyncTimer = null;
    }
    const needsDiff = pendingLiveDiffSync;
    const needsSaveUi = pendingLiveSaveUiSync;
    pendingLiveDiffSync = false;
    pendingLiveSaveUiSync = false;
    if (needsDiff) {
      recomputeDiffs();
    }
    if (needsSaveUi) {
      updateSaveUi();
    }
  }

  /** Some themes give buttons nearly the same color as the bar; Save then uses the text color as its fill. */
  function syncSaveContrast() {
    const accent = getComputedStyle(rootEl).getPropertyValue('--sb-accent');
    const ratio = contrastRatio(accent, getComputedStyle(toolbarEl).backgroundColor);
    saveBtnEl.classList.toggle('is-weak-accent', ratio !== null && ratio < 1.5);
  }

  function updateSaveUi(opts?: { deferHostSync?: boolean }) {
    const state = computeSaveUiState({
      activePath: session.activePath,
      isMarkdown: Boolean(session.activePath) && isMarkdownFile(session.activePath),
      effectiveDirty: session.isDirty || session.activeEditorDirty,
      hasActiveEditor: session.activeEditor !== null,
      canUndo: docHistory.canUndo(),
      canRedo: docHistory.canRedo(),
    });
    if (saveBtnEl.hidden) syncSaveContrast();
    // Save/Discard only appear when something actually changed; Esc exits a clean editor.
    saveBtnEl.hidden = !state.canSave;
    saveBtnEl.disabled = !state.canSave;
    saveBtnEl.classList.toggle('primary', state.canSave);
    saveBtnEl.classList.toggle('is-dirty', state.showSaveDot);
    cancelBtnEl.hidden = !state.canDiscard;
    cancelBtnEl.disabled = !state.canDiscard;
    historyGroupEl.hidden = true;
    undoBtnEl.disabled = !state.canUndo;
    redoBtnEl.disabled = !state.canRedo;
    dirtyStatusEl.textContent = state.dirtyStatusText;
    // A diagram with unsaved edits (it saves itself): show Save, no Discard.
    if (!state.canSave && session.activePath && dirtyDiagramHandles().length > 0) {
      saveBtnEl.hidden = false;
      saveBtnEl.disabled = false;
      saveBtnEl.classList.add('primary', 'is-dirty');
      dirtyStatusEl.textContent = 'Unsaved diagram changes';
    }
    if (adapter.dirtyStateChanged) {
      const dirty = Boolean(session.activePath) && hasUnsavedEdits();
      const dirtyFlipped = dirty !== lastReportedDirty;
      if (dirtyFlipped || (!opts?.deferHostSync && (dirty || lastReportedDirty))) {
        lastReportedDirty = dirty;
        const content =
          dirty && (session.isDirty || session.activeEditorDirty) && dirtyDiagramHandles().length === 0
            ? session.currentText
            : null;
        const baseText = content === null ? null : (keepMineFor ?? session.savedText);
        adapter.dirtyStateChanged({ dirty, path: session.activePath, content, baseText });
      }
    }
    syncEditSep();
    if (!opts?.deferHostSync) {
      pendingLiveSaveUiSync = false;
      if (!pendingLiveDiffSync && liveSyncTimer !== null) {
        clearTimeout(liveSyncTimer);
        liveSyncTimer = null;
      }
      scheduleReviewedCopySave();
      scheduleViewStateSave();
    }
  }

  function applyDocumentMutation(nextText: string, historyMeta?: HistoryPushOptions) {
    if (nextText !== session.currentText) {
      if (editKeepsReviewInSync(session.compareSession, session.lastReviewedText, session.currentText, diffEntries.length)) {
        session.lastReviewedText = nextText;
      }
      session.currentText = nextText;
      if (docHistory.push(nextText, historyMeta)) scheduleSaveUndoHistory();
      session.isDirty = nextText !== session.savedText;
    }
  }

  function commitHistoryTarget(targetText: string) {
    clearPendingLiveSync();
    scheduleSaveUndoHistory();
    const prevScrollTop = docEl.scrollTop;
    document.querySelectorAll('.sb-floating-bar, .sb-move-menu').forEach((el) => el.remove());
    if (editKeepsReviewInSync(session.compareSession, session.lastReviewedText, session.currentText, diffEntries.length)) {
      session.lastReviewedText = targetText;
    }
    session.currentText = targetText;
    session.isDirty = session.currentText !== session.savedText;
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
    requestAnimationFrame(() => {
      docEl.scrollTop = prevScrollTop;
    });
  }

  function applyHistoryStep(direction: 'undo' | 'redo') {
    historyStepQueue = historyStepQueue
      .catch(() => {})
      .then(async () => {
        if (!session.activePath || !isMarkdownFile(session.activePath)) return;
        const stepPath = session.activePath;
        const stepLoadSeq = activeLoadSeq;
        if (session.activeEditor) {
          const editorToClose = session.activeEditor;
          session.activeEditor = null;
          session.editingBlockId = null;
          session.activeEditorDirty = false;
          setEditingToolbar(false);
          if (editorToClose.handle.detach) {
            editorToClose.handle.detach();
          } else {
            editorToClose.handle.cancel();
          }
        }
        const canStep = direction === 'undo' ? docHistory.canUndo() : docHistory.canRedo();
        if (!canStep) {
          updateSaveUi();
          return;
        }
        const immediateText = direction === 'undo' ? docHistory.undo() : docHistory.redo();
        if (immediateText !== null) {
          commitHistoryTarget(immediateText);
          return;
        }
        if (!usesDiskUndoWindow || !adapter.loadUndoWindow) {
          updateSaveUi();
          return;
        }
        await flushUndoHistorySave();
        if (stepLoadSeq !== activeLoadSeq || session.activePath !== stepPath) return;
        const targetIndex = docHistory.globalIndex() + (direction === 'undo' ? -1 : 1);
        const win = await adapter
          .loadUndoWindow(stepPath, { targetIndex, windowSize: RAM_UNDO_WINDOW_SIZE })
          .catch(() => null);
        if (stepLoadSeq !== activeLoadSeq || session.activePath !== stepPath) return;
        if (!docHistory.applyWindow(win)) {
          updateSaveUi();
          return;
        }
        const pagedText = docHistory.current();
        if (pagedText === null) {
          updateSaveUi();
          return;
        }
        commitHistoryTarget(pagedText);
      });
  }

  function performUndo() {
    applyHistoryStep('undo');
  }

  function performRedo() {
    applyHistoryStep('redo');
  }

  function flashStatus(text: string) {
    saveStatusEl.classList.remove('dirty');
    saveStatusEl.textContent = text;
    pulseElement(saveStatusEl);
    setTimeout(() => {
      if (saveStatusEl.textContent === text) saveStatusEl.textContent = '';
    }, 1500);
  }

  function flashSaved() {
    flashStatus('Saved');
  }

  /**
   * Last line of defense before any write of the active Markdown file: if the file on disk
   * is no longer what we last loaded or saved, do not overwrite it. Returns true when the
   * write happened. "Keep mine" for that exact outside version lets the write through.
   */
  async function guardedSave(path: string, text: string): Promise<boolean> {
    if (adapter.capabilities.readOnly) {
      flashStatus('Read-only mode');
      return false;
    }
    if (!isMarkdownFile(path) && !isPlainTextFile(path)) {
      await adapter.saveFile(path, text);
      return true;
    }
    // These belong to `path` only while it stays open; keep them in case another file is opened.
    const baseAtStart = session.savedText;
    const keepAtStart = keepMineFor;
    let disk: string | null = pendingExternal;
    if (disk === null) {
      try {
        disk = await adapter.readFile(path);
      } catch {
        disk = null; // unreadable or missing: nothing to protect
      }
    }
    const base = session.activePath === path ? session.savedText : baseAtStart;
    const keep = session.activePath === path ? keepMineFor : keepAtStart;
    if (disk !== null && disk !== base && disk !== text && disk !== keep) {
      if (session.activePath === path) {
        pendingExternal = disk;
        renderNotices();
      }
      return false;
    }
    await adapter.saveFile(path, text);
    if (session.activePath !== path) return true;
    pendingExternal = null;
    keepMineFor = null;
    showExternalReview = false;
    renderNotices();
    return true;
  }

  /** Loads `text` as the new on-disk version (clean change, "Use theirs", or after a merge). */
  function applyDiskVersion(text: string, diagrams?: Record<string, string>, nextBuffer = text) {
    const removed = findRemovedNotes(session.savedText, text);
    if (session.activeEditor) {
      const editorToCancel = session.activeEditor;
      session.activeEditor = null;
      editorToCancel.handle.cancel();
    }
    session.editingBlockId = null;
    session.activeEditorDirty = false;
    setEditingToolbar(false);
    document.querySelectorAll('.sb-floating-bar, .sb-move-menu').forEach((el) => el.remove());
    session.savedText = text;
    session.currentText = nextBuffer;
    session.isDirty = session.currentText !== session.savedText;
    docHistory.reset(session.currentText);
    pendingExternal = null;
    keepMineFor = null;
    showExternalReview = false;
    if (diagrams) htmlDiagrams = diagrams;
    if (removed.length > 0) {
      const known = new Set((removedNotice?.notes ?? []).map((n) => n.raw));
      removedNotice = {
        notes: [...(removedNotice?.notes ?? []), ...removed.filter((n) => !known.has(n.raw))],
        unplaced: [],
      };
    }
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
    renderNotices();
    void refreshActiveFileMetadata(session.activePath);
  }

  function restoreRemovedNotes() {
    if (!removedNotice) return;
    const result = restoreNotes(session.currentText, removedNotice.notes);
    if (result.restored.length > 0) {
      applyDocumentMutation(result.text);
      recomputeDiffs();
    }
    // Notes without a safe target are never forced into the file; list them instead.
    removedNotice = result.orphaned.length > 0 ? { notes: [], unplaced: result.orphaned } : null;
    updateSaveUi();
    renderDocument();
    renderNotices();
  }

  function noticeButton(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'sb-btn primary' : 'sb-btn';
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function appendLineChanges(host: HTMLElement, title: string, base: string, next: string) {
    const section = document.createElement('div');
    const heading = document.createElement('strong');
    heading.textContent = title;
    section.appendChild(heading);
    const changes = describeLineChanges(base, next);
    if (!changes) {
      const p = document.createElement('p');
      p.textContent = 'Too large to list line by line.';
      section.appendChild(p);
    } else if (changes.length === 0) {
      const p = document.createElement('p');
      p.textContent = 'No changes.';
      section.appendChild(p);
    } else {
      const pre = document.createElement('pre');
      pre.className = 'spec-code';
      pre.textContent = changes
        .map((c) =>
          [
            `@@ line ${c.line} @@`,
            ...c.removed.map((l) => `- ${l}`),
            ...c.added.map((l) => `+ ${l}`),
          ].join('\n')
        )
        .join('\n');
      section.appendChild(pre);
    }
    host.appendChild(section);
  }

  function renderNotices() {
    noticeHostEl.innerHTML = '';
    if (activeFileGone) {
      const banner = document.createElement('div');
      banner.className = 'sb-conflict-banner sb-notice-banner';
      banner.setAttribute('role', 'status');
      const msg = document.createElement('span');
      msg.className = 'sb-notice-text';
      msg.textContent =
        'This file was moved, renamed or deleted outside the editor. Relative links on this page may not work until you reopen it from the file list.';
      banner.appendChild(msg);
      noticeHostEl.appendChild(banner);
    }
    if (session.activePath && diagramDiskPending !== null && !isMarkdownFile(session.activePath)) {
      const theirs = diagramDiskPending;
      const banner = document.createElement('div');
      banner.className = 'sb-conflict-banner sb-notice-banner';
      banner.setAttribute('role', 'status');
      const msg = document.createElement('span');
      msg.className = 'sb-notice-text';
      msg.textContent = 'This file changed on disk.';
      const actions = document.createElement('div');
      actions.className = 'sb-notice-actions';
      actions.append(
        noticeButton('Reload', () => applyStandaloneDiskVersion(theirs), true),
        noticeButton('Keep mine', () => {
          diagramDiskPending = null;
          renderNotices();
        })
      );
      banner.append(msg, actions);
      noticeHostEl.appendChild(banner);
      return;
    }
    if (!session.activePath || (!isMarkdownFile(session.activePath) && !isPlainTextFile(session.activePath))) return;

    if (pendingExternal !== null && pendingExternal !== keepMineFor) {
      const theirs = pendingExternal;
      const banner = document.createElement('div');
      banner.className = 'sb-conflict-banner sb-notice-banner';
      banner.setAttribute('role', 'alert');
      const msg = document.createElement('span');
      msg.className = 'sb-notice-text';
      msg.textContent =
        'This file was changed outside the editor. Saving is paused so those changes are not overwritten.';
      const actions = document.createElement('div');
      actions.className = 'sb-notice-actions';
      const review = noticeButton(showExternalReview ? 'Hide changes' : 'Review changes', () => {
        showExternalReview = !showExternalReview;
        renderNotices();
      });
      review.setAttribute('aria-expanded', String(showExternalReview));
      actions.appendChild(review);
      const merged = mergeLineEdits(session.savedText, session.currentText, theirs);
      if (merged !== null) {
        actions.appendChild(
          noticeButton(
            'Merge both',
            () => {
              if (session.activeEditor) session.activeEditor.handle.commit();
              const again = mergeLineEdits(session.savedText, session.currentText, theirs);
              if (again === null) {
                renderNotices();
                return;
              }
              applyDiskVersion(theirs, undefined, again);
            },
            true
          )
        );
      }
      actions.appendChild(
        noticeButton('Keep mine', () => {
          keepMineFor = theirs;
          showExternalReview = false;
          renderNotices();
          flashStatus('Next save overwrites');
        })
      );
      actions.appendChild(noticeButton('Use theirs', () => applyDiskVersion(theirs)));
      banner.append(msg, actions);
      if (showExternalReview) {
        const details = document.createElement('div');
        details.className = 'sb-notice-details';
        appendLineChanges(details, 'Changed outside the editor', session.savedText, theirs);
        appendLineChanges(details, 'Your unsaved changes', session.savedText, session.currentText);
        banner.appendChild(details);
      }
      noticeHostEl.appendChild(banner);
    }

    if (removedNotice && isMarkdownFile(session.activePath)) {
      const banner = document.createElement('div');
      banner.className = 'sb-conflict-banner sb-notice-banner';
      banner.setAttribute('role', 'status');
      const msg = document.createElement('span');
      msg.className = 'sb-notice-text';
      const actions = document.createElement('div');
      actions.className = 'sb-notice-actions';
      if (removedNotice.notes.length > 0) {
        const { comments, tables } = describeRemovedNotes(removedNotice.notes);
        const parts = [
          comments > 0 ? `${comments} comment${comments === 1 ? '' : 's'}` : '',
          tables > 0 ? `${tables} table setting${tables === 1 ? '' : 's'}` : '',
        ].filter(Boolean);
        msg.textContent = `An outside edit removed ${parts.join(' and ')}.`;
        actions.appendChild(noticeButton('Restore', restoreRemovedNotes, true));
      } else {
        const n = removedNotice.unplaced.length;
        msg.textContent = `${n} removed note${n === 1 ? '' : 's'} could not be placed back because the text they pointed to is gone. The file was not changed.`;
      }
      actions.appendChild(
        noticeButton('Dismiss', () => {
          removedNotice = null;
          renderNotices();
        })
      );
      banner.append(msg, actions);
      if (removedNotice.unplaced.length > 0) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'Show notes that could not be placed';
        const pre = document.createElement('pre');
        pre.className = 'spec-code';
        pre.textContent = removedNotice.unplaced.map((n) => n.raw).join('\n\n');
        details.append(summary, pre);
        banner.appendChild(details);
      }
      noticeHostEl.appendChild(banner);
    }
  }

  async function saveToDisk() {
    if (!session.activePath) return;
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    flushPendingLiveSync();
    // The file and text as written: the user can type or open another file while the write runs.
    const path = session.activePath;
    const text = session.currentText;
    const ok = await guardedSave(path, text);
    const state = settleSave(session.activePath, session.currentText, path, text);
    if (!ok) {
      if (state === 'other-file') flashStatus(`${getFileBasename(path)} was not saved`);
      updateSaveUi();
      return;
    }
    if (state === 'other-file') {
      markFileAccessEdited(path);
      if (isOutsideChangeHighlightsEnabled() && isMarkdownFile(path)) {
        flushReviewedCopySave();
        pendingReviewedSave = { path, text };
        flushReviewedCopySave();
      }
      flashSaved();
      return;
    }
    session.savedText = text;
    session.lastReviewedText = text;
    hasReviewedCopy = isOutsideChangeHighlightsEnabled();
    if (state === 'edited-since' || session.activeEditor) {
      // Newer edits (or an editor opened meanwhile) stay as they are, still unsaved.
      session.isDirty = session.currentText !== session.savedText;
      recomputeDiffs();
      updateSaveUi();
      markFileAccessEdited(path);
      flashSaved();
      if (!session.activeEditor) renderDocument();
      return;
    }
    diffEntries = [];
    syncFocusModeClasses();
    jumpPill.update(diffEntries);
    if (session.compareSession) recomputeDiffs();
    session.isDirty = false;
    session.activeEditorDirty = false;
    setEditingToolbar(false);
    updateSaveUi();
    markFileAccessEdited(session.activePath);
    flashSaved();
    renderDocument();
    if (activeCodeView) void refreshCodeBaseline(session.activePath);
    void refreshActiveFileMetadata(session.activePath);
  }

  function cancelWholeFile() {
    if (!session.activePath || (!session.isDirty && !session.activeEditor && !session.activeEditorDirty)) return;
    // Text still open in an editor joins the document first, so Undo can bring it back too.
    if (session.activeEditor && session.activeEditorDirty) session.activeEditor.handle.commit();
    const before = { text: session.currentText, savedText: session.savedText, pendingExternal, removedNotice };
    clearPendingLiveSync();
    if (session.activeEditor) {
      const editorToCancel = session.activeEditor;
      session.activeEditor = null;
      session.editingBlockId = null;
      if (editorToCancel.handle.detach) editorToCancel.handle.detach();
      else editorToCancel.handle.cancel();
    }
    session.activeEditorDirty = false;
    setEditingToolbar(false);
    document.querySelectorAll('.sb-floating-bar, .sb-move-menu').forEach((el) => el.remove());
    applyDocumentMutation(session.savedText);
    session.isDirty = false;
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
    // Nothing local is left to protect, so show the outside version that was waiting.
    if (pendingExternal !== null) applyDiskVersion(pendingExternal);
    if (before.text === before.savedText) {
      flashStatus('Changes discarded');
      return;
    }
    dismissDiscardUndo = showUndoStatus('Changes discarded', 8000, () => restoreDiscarded(before));
  }

  function restoreDiscarded(before: {
    text: string;
    savedText: string;
    pendingExternal: string | null;
    removedNotice: typeof removedNotice;
  }) {
    if (session.activeEditor) closeOrCommitActiveEditor();
    clearPendingLiveSync();
    // Discard also loaded a waiting outside version: ask about it again instead of overwriting it on Save.
    if (before.pendingExternal !== null && session.savedText === before.pendingExternal) {
      session.savedText = before.savedText;
      pendingExternal = before.pendingExternal;
      removedNotice = before.removedNotice;
    }
    applyDocumentMutation(before.text);
    session.isDirty = session.currentText !== session.savedText;
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
    renderNotices();
    flashStatus('Changes restored');
  }

  function saveBlockReplacement(block: SpecBlock, replacement: string) {
    clearPendingLiveSync();
    const nextText = spliceBlockLines(session.currentText, block.startLine, block.endLine, replacement);
    session.editingBlockId = null;
    session.activeEditor = null;
    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  // Personal widths are keyed by table header row (see tableWidthKeys.ts), never by position.
  function getTableWidthKeys(blocks: SpecBlock[], blockIdx: number): TableWidthKeys {
    return (
      computeTableWidthKeys(session.activePath, blocks).get(blockIdx) ?? {
        key: `${session.activePath}::`,
        legacyKey: `${session.activePath}::0`,
      }
    );
  }

  /** Personal widths for a table; migrates an old position-based key to the header key once. */
  function getPersonalTableWidths(blocks: SpecBlock[], blockIdx: number): number[] | undefined {
    const keys = getTableWidthKeys(blocks, blockIdx);
    const resolved = resolveSavedTableWidths(session.settings.tableColWidths, keys);
    if (resolved.migrate && resolved.widths) {
      const next = { ...(session.settings.tableColWidths ?? {}), [keys.key]: resolved.widths };
      delete next[keys.legacyKey];
      session.settings = { ...session.settings, tableColWidths: next };
      void adapter.saveSettings(session.settings);
    }
    return resolved.widths;
  }

  function getHostInnerWidth(el: HTMLElement): number {
    if (el.clientWidth <= 0) return 0;
    if (typeof getComputedStyle !== 'function') return el.clientWidth;
    const style = getComputedStyle(el);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    return Math.max(0, Math.floor(el.clientWidth - padX));
  }

  /** Table output inputs that are not part of `raw`: saved widths and the container width used for auto widths. */
  function tableRenderExtraKey(blocks: SpecBlock[], blockIdx: number): string {
    const keys = getTableWidthKeys(blocks, blockIdx);
    const saved = session.settings.tableColWidths ?? {};
    return JSON.stringify([keys.key, saved[keys.key] ?? null, saved[keys.legacyKey] ?? null, getHostInnerWidth(docEl)]);
  }

  function saveTableColumnWidths(blocks: SpecBlock[], blockIdx: number, colWidths: number[]) {
    if (!session.activePath || colWidths.length === 0) return;
    const key = getTableWidthKeys(blocks, blockIdx).key;
    const nextWidths = colWidths.map((w) => Math.max(24, Math.round(w)));
    session.settings = {
      ...session.settings,
      tableColWidths: {
        ...(session.settings.tableColWidths ?? {}),
        [key]: nextWidths,
      },
    };
    void adapter.saveSettings(session.settings);
  }

  function hasExplicitTableWidths(blocks: SpecBlock[], blockIdx: number): boolean {
    return Boolean(pickTableWidths(getPersonalTableWidths(blocks, blockIdx), blocks[blockIdx]?.table?.colWidths)?.length);
  }

  function clearTableColumnWidths(blocks: SpecBlock[], blockIdx: number) {
    if (!session.activePath) return;
    const keys = getTableWidthKeys(blocks, blockIdx);
    const existing = session.settings.tableColWidths;
    if (!existing || (!(keys.key in existing) && !(keys.legacyKey in existing))) return;
    const next = { ...existing };
    delete next[keys.key];
    delete next[keys.legacyKey];
    session.settings = {
      ...session.settings,
      tableColWidths: Object.keys(next).length > 0 ? next : undefined,
    };
    void adapter.saveSettings(session.settings);
  }

  function stripLegacyTableWidthsConfig(blocks: SpecBlock[], blockIdx: number): boolean {
    const block = blocks[blockIdx];
    if (!block?.table?.colWidths?.length) return false;
    const prev = blockIdx > 0 ? blocks[blockIdx - 1] : null;
    const hasPrevConfig =
      Boolean(prev) &&
      prev!.type === 'htmlComment' &&
      prev!.endLine === block.startLine - 1 &&
      /table-config:/i.test(prev!.raw);
    if (!hasPrevConfig || !prev) return false;
    const curCols = Math.max(1, Math.min(block.table.freezeCols ?? 1, block.table.headers.length));
    const curRows = Math.max(1, Math.min(block.table.freezeRows ?? 1, block.table.rows.length + 1));
    const configLine = serializeTableConfigComment({ freezeCols: curCols, freezeRows: curRows });
    const replacement = configLine ? `${configLine}\n${block.raw}` : block.raw;
    const nextText = spliceBlockLines(session.currentText, prev.startLine, block.endLine, replacement);
    if (nextText === session.currentText) return false;
    applyDocumentMutation(nextText);
    return true;
  }

  function resetTableToAutoWidth(blocks: SpecBlock[], blockIdx: number) {
    clearTableColumnWidths(blocks, blockIdx);
    const stripped = stripLegacyTableWidthsConfig(blocks, blockIdx);
    if (stripped) {
      recomputeDiffs();
      updateSaveUi();
    }
    renderDocument();
    if (activeSpotlight?.handle.isOpen()) {
      refreshActiveSpotlight();
    }
  }

  function saveTableReplacement(
    blocks: SpecBlock[],
    blockIdx: number,
    md: string,
    freezeConfig?: { freezeCols: number; freezeRows: number },
    nextColWidths?: number[]
  ) {
    clearPendingLiveSync();
    const block = blocks[blockIdx];
    const prev = blockIdx > 0 ? blocks[blockIdx - 1] : null;
    const hasPrevConfig =
      Boolean(prev) &&
      prev!.type === 'htmlComment' &&
      prev!.endLine === block.startLine - 1 &&
      /table-config:/i.test(prev!.raw);

    // The config line is only touched when freeze changed; widths are personal and never written.
    const curCols = Math.max(1, Math.min(block.table?.freezeCols ?? 1, block.table?.headers.length ?? 1));
    const curRows = Math.max(1, Math.min(block.table?.freezeRows ?? 1, (block.table?.rows.length ?? 0) + 1));
    const freezeChanged =
      Boolean(freezeConfig) &&
      (freezeConfig!.freezeCols !== curCols || freezeConfig!.freezeRows !== curRows);
    let startLine = block.startLine;
    let replacement = md;
    if (freezeChanged) {
      const configLine = serializeTableConfigComment({
        freezeCols: freezeConfig!.freezeCols,
        freezeRows: freezeConfig!.freezeRows,
      });
      startLine = hasPrevConfig ? prev!.startLine : block.startLine;
      replacement = configLine ? `${configLine}\n${md}` : md;
    }

    const nextText = spliceBlockLines(session.currentText, startLine, block.endLine, replacement);
    session.editingBlockId = null;
    session.activeEditor = null;
    applyDocumentMutation(nextText);
    if (nextColWidths && nextColWidths.length > 0 && session.activePath) {
      const tableOrdinal = blocks.slice(0, blockIdx).filter((b) => b.type === 'table').length;
      const nextBlocks = getParsedBlocks(session.currentText);
      let seen = 0;
      const nextBlockIdx = nextBlocks.findIndex((b) => {
        if (b.type !== 'table') return false;
        if (seen === tableOrdinal) return true;
        seen += 1;
        return false;
      });
      if (nextBlockIdx >= 0) {
        saveTableColumnWidths(nextBlocks, nextBlockIdx, nextColWidths);
      }
    }
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function deleteRange(startLine: number, endLine: number) {
    clearPendingLiveSync();
    const nextText = deleteBlockLines(session.currentText, startLine, endLine);
    session.editingBlockId = null;
    session.activeEditor = null;
    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function moveRangeAfter(startLine: number, endLine: number, targetAfterLine: number) {
    clearPendingLiveSync();
    const nextText = moveBlockLines(session.currentText, startLine, endLine, targetAfterLine);
    if (nextText === session.currentText) return;
    session.editingBlockId = null;
    session.activeEditor = null;
    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function attachSectionLeftTab(wrapper: HTMLElement, blocks: SpecBlock[], blockIdx: number) {
    const initialBlock = blocks[blockIdx];
    const blockId = initialBlock.id;
    const resolveLiveState = () => {
      const liveBlocks = session.compareSession?.targetText
        ? (session.renderedBlocks.length > 0 ? session.renderedBlocks : blocks)
        : getParsedBlocks(session.currentText);
      const liveBlockId = wrapper.dataset.blockId || blockId;
      const idxAttr = Number(wrapper.dataset.blockIdx ?? '-1');
      let liveIdx =
        idxAttr >= 0 && idxAttr < liveBlocks.length && liveBlocks[idxAttr].id === liveBlockId
          ? idxAttr
          : liveBlocks.findIndex((b) => b.id === liveBlockId);
      if (liveIdx < 0) {
        liveIdx = Math.min(blockIdx, Math.max(0, liveBlocks.length - 1));
      }
      const liveBlock = liveBlocks[liveIdx] ?? initialBlock;
      const liveSectionRange = getSectionLineRange(liveBlocks, liveIdx);
      const liveTargets = getSectionMoveTargets(liveBlocks, liveIdx);
      return { liveBlocks, liveIdx, liveBlock, liveSectionRange, liveTargets };
    };
    const gutterEl = document.createElement('div');
    gutterEl.className = 'sb-block-gutter';

    const label =
      initialBlock.type === 'heading' ? 'Move section' : initialBlock.type === 'table' ? 'Move table' : 'Move block';
    const tabBtn = createLeftTabButton(label, 'sb-section-tab');

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'sb-section-add-btn';
    addBtn.setAttribute('aria-label', 'Add new content below');
    addBtn.title = 'Add new content below';
    addBtn.innerHTML = iconSvg('plus', 13);
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeOrCommitActiveEditor();
      const { liveBlock, liveSectionRange } = resolveLiveState();
      const afterLine =
        liveBlock.type === 'heading' && collapsedHeadings.has(liveBlock.id)
          ? liveSectionRange.endLine
          : liveBlock.endLine;
      const refreshedWrapper =
        (docEl.querySelector(`[data-block-id="${CSS.escape(liveBlock.id)}"]`) as HTMLElement | null) ?? wrapper;
      openInsertDraft(afterLine, refreshedWrapper, { openMenu: true });
    });

    // Clicking the drag handle opens the block menu (Notion-style); dragging it moves the block.
    const openBlockActions = (anchorEl: HTMLElement) => {
      if (session.activeEditor) {
        if (!closeActiveEditorInPlaceIfClean()) {
          session.activeEditor.handle.commit();
        }
      }
      const { liveBlock, liveSectionRange } = resolveLiveState();
      const afterLine =
        liveBlock.type === 'heading' && collapsedHeadings.has(liveBlock.id)
          ? liveSectionRange.endLine
          : liveBlock.endLine;
      const target: CommentTarget =
        liveBlock.type === 'heading'
          ? {
              kind: 'section',
              quote: liveBlock.raw.replace(/^#{1,6}\s+/, '').trim(),
              line: liveBlock.startLine,
            }
          : liveBlock.type === 'table'
            ? {
                kind: 'table',
                quote: liveBlock.table?.headers.filter(Boolean).join(' | '),
                line: liveBlock.startLine,
              }
            : { kind: 'block', line: liveBlock.startLine };
      actionBarAnchor = { blockId: liveBlock.id, afterLine, target };
      const refreshedBtn =
        (docEl.querySelector(
          `[data-block-id="${CSS.escape(liveBlock.id)}"] .sb-section-tab`
        ) as HTMLElement | null) ?? anchorEl;
      actionBar.openAtElement(refreshedBtn, buildBlockActionContext(liveBlock, 'block'));
    };

    gutterEl.append(tabBtn, addBtn);
    wrapper.appendChild(gutterEl);

    const resolveCandidates = () =>
      Array.from(
        docEl.querySelectorAll('.sb-block:not(.sb-diff-block):not(.sb-section-hidden)')
      ) as HTMLElement[];

    const slotTargetAfterLine = (liveBlocks: SpecBlock[], candidates: HTMLElement[], slotIdx: number): number => {
      if (slotIdx <= 0) return 0;
      const prevEl = candidates[slotIdx - 1];
      const prevIdx = Number(prevEl?.dataset.blockIdx ?? '-1');
      const prevBlock = liveBlocks[prevIdx];
      if (!prevBlock) return 0;
      if (prevBlock.type === 'heading' && collapsedHeadings.has(prevBlock.id)) {
        return getSectionLineRange(liveBlocks, prevIdx).endLine;
      }
      if (slotIdx < candidates.length) {
        const nextIdx = Number(candidates[slotIdx]?.dataset.blockIdx ?? '-1');
        if (nextIdx >= 0 && nextIdx < liveBlocks.length) {
          return getSectionLineRange(liveBlocks, nextIdx).startLine - 1;
        }
      }
      return getSectionLineRange(liveBlocks, prevIdx).endLine;
    };

    attachLeftTabInteraction({
      tabEl: tabBtn,
      rootEl,
      onClickMenu: (el) => openBlockActions(el),
      canMoveUp: () => resolveLiveState().liveTargets.upAfterLine !== null,
      canMoveDown: () => resolveLiveState().liveTargets.downAfterLine !== null,
      onMoveUp: () => {
        closeOrCommitActiveEditor();
        const { liveSectionRange, liveTargets } = resolveLiveState();
        if (liveTargets.upAfterLine !== null) {
          moveRangeAfter(liveSectionRange.startLine, liveSectionRange.endLine, liveTargets.upAfterLine);
        }
      },
      onMoveDown: () => {
        closeOrCommitActiveEditor();
        const { liveSectionRange, liveTargets } = resolveLiveState();
        if (liveTargets.downAfterLine !== null) {
          moveRangeAfter(liveSectionRange.startLine, liveSectionRange.endLine, liveTargets.downAfterLine);
        }
      },
      getDragPlan: () => {
        const { liveBlocks, liveSectionRange } = resolveLiveState();
        const candidates = resolveCandidates();
        const sourceElements = candidates.filter((el) => {
          const idx = Number(el.dataset.blockIdx ?? '-1');
          return idx >= liveSectionRange.firstBlockIdx && idx <= liveSectionRange.lastBlockIdx;
        });
        return {
          candidates,
          sourceElements,
          isValidSlot: (slotIdx) => {
            const afterLine = slotTargetAfterLine(liveBlocks, candidates, slotIdx);
            return afterLine < liveSectionRange.startLine - 1 || afterLine > liveSectionRange.endLine;
          },
          onDropSlot: (slotIdx) => {
            const targetId = slotIdx < candidates.length ? candidates[slotIdx]?.dataset.blockId : null;
            const prevId = slotIdx > 0 ? candidates[slotIdx - 1]?.dataset.blockId : null;
            closeOrCommitActiveEditor();
            const { liveBlocks: nextBlocks, liveSectionRange: nextRange } = resolveLiveState();
            const nextCandidates = resolveCandidates();
            let resolvedSlot = Math.min(slotIdx, nextCandidates.length);
            if (targetId) {
              const foundIdx = nextCandidates.findIndex((el) => el.dataset.blockId === targetId);
              if (foundIdx >= 0) resolvedSlot = foundIdx;
            } else if (prevId) {
              const foundIdx = nextCandidates.findIndex((el) => el.dataset.blockId === prevId);
              if (foundIdx >= 0) resolvedSlot = foundIdx + 1;
            }
            const afterLine = slotTargetAfterLine(nextBlocks, nextCandidates, resolvedSlot);
            if (afterLine < nextRange.startLine - 1 || afterLine > nextRange.endLine) {
              moveRangeAfter(nextRange.startLine, nextRange.endLine, afterLine);
            }
          },
        };
      },
    });
  }

  let closeActiveTableViewMenu: (() => void) | null = null;

  /**
   * Lays the table out once off-screen with no wrapping, inside `host` so it
   * picks up the same fonts, to read each column's one-line width and the
   * width a table has there.
   */
  function sampleTableRowsForMeasurement(headers: string[], rows: string[][]): string[][] {
    if (rows.length <= 60) return rows;
    const picked = new Set<number>();
    const headCount = Math.min(20, rows.length);
    for (let i = 0; i < headCount; i++) picked.add(i);
    for (let c = 0; c < headers.length; c++) {
      // Track top 3 longest cell strings per column so natural column width stays accurate.
      const top: Array<{ idx: number; len: number }> = [];
      for (let r = 0; r < rows.length; r++) {
        const len = (rows[r]?.[c] ?? '').length;
        if (top.length < 3 || len > top[top.length - 1].len) {
          top.push({ idx: r, len });
          top.sort((a, b) => b.len - a.len);
          if (top.length > 3) top.pop();
        }
      }
      for (const item of top) picked.add(item.idx);
    }
    return [...picked].sort((a, b) => a - b).map((idx) => rows[idx]);
  }

  function measureTableLayout(block: SpecBlock, host: HTMLElement): { natural: number[]; available: number } | null {
    if (!block.table || !host.isConnected || host.clientWidth <= 0) return null;
    const sampledRows = sampleTableRowsForMeasurement(block.table.headers, block.table.rows);
    const probe = document.createElement('div');
    probe.className = 'sb-block';
    probe.setAttribute('data-block-type', 'table');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'height:0;margin:0;overflow:hidden;visibility:hidden;contain:layout paint;';
    probe.innerHTML = renderBlockHtml({
      ...block,
      table: { ...block.table, rows: sampledRows, colWidths: undefined },
    });
    const wrapEl = probe.querySelector('.spec-table-wrap') as HTMLElement | null;
    const tableEl = wrapEl?.querySelector('table') as HTMLTableElement | null;
    if (!wrapEl || !tableEl) return null;
    // Span 100% of probe's content box (wrapEl defaults to fit-content) so we read the exact inner width.
    wrapEl.style.width = '100%';
    tableEl.style.width = 'max-content';
    tableEl.querySelectorAll('th, td').forEach((cell) => {
      (cell as HTMLElement).style.whiteSpace = 'nowrap';
    });
    host.appendChild(probe);
    if (host === docEl) tablesSizedForWidth = getHostInnerWidth(docEl);
    try {
      const wrapStyle = typeof getComputedStyle === 'function' ? getComputedStyle(wrapEl) : null;
      const wrapBorderX = wrapStyle
        ? (parseFloat(wrapStyle.borderLeftWidth) || 0) + (parseFloat(wrapStyle.borderRightWidth) || 0)
        : 2;
      const wrapPadX = wrapStyle
        ? (parseFloat(wrapStyle.paddingLeft) || 0) + (parseFloat(wrapStyle.paddingRight) || 0)
        : 0;
      const wrapRectW = wrapEl.getBoundingClientRect().width;
      let available: number;
      if (wrapRectW > 0) {
        available = Math.floor(wrapRectW - wrapBorderX - wrapPadX);
      } else {
        const probeStyle = typeof getComputedStyle === 'function' ? getComputedStyle(probe) : null;
        const probePadX = probeStyle
          ? (parseFloat(probeStyle.paddingLeft) || 0) + (parseFloat(probeStyle.paddingRight) || 0)
          : 0;
        available = Math.floor(probe.clientWidth - probePadX - (wrapBorderX || 2) - wrapPadX);
      }
      if (available <= 0) return null;
      const natural = Array.from(tableEl.querySelectorAll('thead th')).map(
        (th) => Math.ceil(th.getBoundingClientRect().width) + 2
      );
      return { natural, available };
    } finally {
      probe.remove();
    }
  }

  /** Auto column widths for a diffed table (reserving room for the trailing row-actions column). */
  function resolveDiffTableWidths(
    entry: BlockDiffEntry,
    blocks?: SpecBlock[],
    blockIdx?: number
  ): number[] | undefined {
    const td = entry.tableDiff;
    if (!td) return undefined;
    const headers = td.columns ? td.columns.map((c) => c.header) : td.headers;
    const colCount = headers.length;
    if (colCount === 0) return undefined;
    const available = Math.max(260, Math.floor((docEl.clientWidth || 760) - 100 - 64));
    // Reuse explicit/auto widths from the live table block when column count matches.
    if (blocks && blockIdx !== undefined && blocks[blockIdx]?.table?.headers.length === colCount) {
      const widths = resolveTableDisplayWidths(blocks, blockIdx, available);
      if (widths.length === colCount) return widths;
    }
    const rows = td.rows.map((r) =>
      headers.map((_, colIdx) => {
        const a = r.newRow?.[colIdx] ?? '';
        const b = r.oldRow?.[colIdx] ?? '';
        return a.length >= b.length ? a : b;
      })
    );
    return computeAutoTableColumnWidths(headers, rows, available);
  }

  /** Re-sizes auto-width tables in place when the document column changes width. */
  function refitAutoTables() {
    const innerWidth = getHostInnerWidth(docEl);
    if (innerWidth <= 0) return;
    tablesSizedForWidth = innerWidth;
    const wrappers = docEl.querySelectorAll<HTMLElement>(
      '.sb-block[data-block-type="table"]:not(.sb-editing)'
    );
    if (wrappers.length === 0) return;
    const blocks = getParsedBlocks(session.currentText);
    wrappers.forEach((wrapper) => {
      const idx = Number(wrapper.dataset.blockIdx);
      const block = blocks[idx];
      const tableEl = wrapper.querySelector('.spec-table-wrap > table') as HTMLTableElement | null;
      if (!block?.table || !tableEl || String(block.startLine) !== wrapper.dataset.startLine) return;
      const isDiffTable = Boolean(wrapper.querySelector('.sb-diff-table-wrap'));
      const widths = resolveTableDisplayWidths(
        blocks,
        idx,
        isDiffTable ? Math.max(260, Math.floor((docEl.clientWidth || 760) - 100 - 64)) : undefined,
        wrapper.parentElement ?? docEl
      );
      const cols = tableEl.querySelectorAll('colgroup > col');
      const ths = tableEl.querySelectorAll('thead th');
      const expectedCols = isDiffTable ? widths.length + 1 : widths.length;
      if (expectedCols !== ths.length || cols.length !== ths.length) return;
      widths.forEach((w, i) => {
        for (const el of [cols[i], ths[i]] as HTMLElement[]) {
          el.style.width = `${w}px`;
          el.style.minWidth = `${w}px`;
        }
      });
      const total = widths.reduce((a, b) => a + b, 0) + (isDiffTable ? 64 : 0);
      tableEl.style.width = `${total}px`;
    });
    // Frozen columns sit at offsets measured from the old widths.
    applyStickyOffsets();
    scheduleStickyUpdate();
  }

  // Document width/height changes after initial render (panels, lazy-rendered diagrams, images).
  let tablesSizedForWidth = 0;
  let hasDocTablesToFit = false;
  let lastObservedDocHeight = 0;
  let refitTimer: ReturnType<typeof setTimeout> | null = null;
  new ResizeObserver(() => {
    const curHeight = docEl.scrollHeight;
    if (curHeight !== lastObservedDocHeight) {
      lastObservedDocHeight = curHeight;
      if (pendingHeadingJump) {
        if (Date.now() < pendingHeadingJump.expiresAt && pendingHeadingJump.target.isConnected) {
          const rect = pendingHeadingJump.target.getBoundingClientRect();
          const desiredTop = computeJumpTargetTop(
            rect.height,
            pendingHeadingJump.offset,
            pendingHeadingJump.align,
            window.innerHeight || 800
          );
          const delta = rect.top - desiredTop;
          if (Math.abs(delta) > 1) {
            window.scrollTo(0, Math.max(0, window.scrollY + delta));
          }
        } else {
          pendingHeadingJump = null;
        }
      }
      scheduleStickyUpdate();
    }
    const curDocInnerWidth = getHostInnerWidth(docEl);
    if (!hasDocTablesToFit || curDocInnerWidth <= 0 || curDocInnerWidth === tablesSizedForWidth) return;
    if (refitTimer) clearTimeout(refitTimer);
    refitTimer = setTimeout(refitAutoTables, 80);
  }).observe(docEl);
  if (typeof document.fonts?.ready?.then === 'function') {
    void document.fonts.ready.then(() => {
      if (hasDocTablesToFit && rootEl.isConnected) {
        refitAutoTables();
      }
    });
  }

  function resolveTableDisplayWidths(
    blocks: SpecBlock[],
    blockIdx: number,
    containerWidth?: number,
    host: HTMLElement = docEl
  ): number[] {
    const block = blocks[blockIdx];
    const explicit = pickTableWidths(getPersonalTableWidths(blocks, blockIdx), block.table?.colWidths);
    if (explicit?.length) return explicit;
    if (!block.table) return [];
    return computeAutoWidthsFor(block, host, containerWidth);
  }

  /** Auto column widths for a table block, measured inside `host` so fonts match. */
  function computeAutoWidthsFor(block: SpecBlock, host: HTMLElement, containerWidth?: number): number[] {
    if (!block.table) return [];
    const measured = measureTableLayout(block, host);
    const available =
      containerWidth ??
      (measured && measured.available > 0
        ? measured.available
        : Math.max(320, Math.floor((docEl.clientWidth || 760) - 100)));
    return computeAutoTableColumnWidths(block.table.headers, block.table.rows, available, {
      contentWidths: measured?.natural,
    });
  }

  /** Sizes the tables of a read-only preview like the main view sizes auto-width tables. */
  function sizePreviewTables(bodyEl: HTMLElement, markdown: string) {
    const blocks = parseSpecBlocks(markdown).filter((b) => b.type === 'table' && b.table);
    const tables = Array.from(bodyEl.querySelectorAll<HTMLTableElement>('.spec-table-wrap > table'));
    tables.forEach((tableEl, i) => {
      const block = blocks[i];
      if (!block?.table) return;
      const explicit = block.table.colWidths;
      const widths = explicit?.length ? explicit : computeAutoWidthsFor(block, bodyEl);
      const ths = tableEl.querySelectorAll<HTMLElement>('thead th');
      if (widths.length !== ths.length) return;
      widths.forEach((w, c) => {
        ths[c].style.width = `${w}px`;
        ths[c].style.minWidth = `${w}px`;
      });
      tableEl.style.width = `${widths.reduce((a, b) => a + b, 0)}px`;
    });
  }

  function enhancePreviewCodeBlocks(bodyEl: HTMLElement, markdown: string, targetPath?: string) {
    const codeBlocks = parseSpecBlocks(markdown).filter((b) => b.type === 'code');
    const pres = Array.from(bodyEl.querySelectorAll<HTMLElement>('pre.spec-code'));
    pres.forEach((pre, i) => {
      const block = codeBlocks[i];
      const wrapper = pre.closest('.sb-block') as HTMLElement | null;
      if (!block || !wrapper) return;
      const rawCode = block.value ?? '';

      if (isGherkinBlock(rawCode, block.lang)) {
        const parsedGh = parseGherkinToTable(rawCode);
        let isTableMode = false;

        const buildActionsBar = () => {
          const bar = document.createElement('div');
          bar.className = 'sb-gherkin-actions';
          if (parsedGh.scenarios.length > 0) {
            const modeBtn = document.createElement('button');
            modeBtn.type = 'button';
            modeBtn.className = 'sb-btn sb-btn-compact sb-gherkin-mode-btn';
            modeBtn.textContent = isTableMode ? 'Gherkin' : 'Table';
            modeBtn.title = isTableMode ? 'Switch to Gherkin steps view' : 'Switch to AC | Given | When | Then table';
            modeBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              isTableMode = !isTableMode;
              renderPreviewGherkin();
            });
            bar.appendChild(modeBtn);
          }
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'sb-btn sb-btn-compact sb-btn-icon sb-gherkin-copy-btn';
          copyBtn.title = 'Copy Gherkin';
          copyBtn.setAttribute('aria-label', 'Copy Gherkin');
          copyBtn.innerHTML = iconSvg('copy', 13);
          copyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (adapter.copyToClipboard) void adapter.copyToClipboard(rawCode, 'Gherkin copied');
            else void navigator.clipboard?.writeText(rawCode);
            flashStatus('Copied Gherkin');
          });
          bar.appendChild(copyBtn);
          return bar;
        };

        const renderPreviewGherkin = () => {
          if (isTableMode && parsedGh.scenarios.length > 0) {
            const tableBlock: SpecBlock = {
              id: block.id,
              type: 'table',
              startLine: block.startLine,
              endLine: block.endLine,
              raw: block.raw,
              table: parsedGh.table,
            };
            wrapper.classList.add('sb-gherkin-table-wrap');
            wrapper.innerHTML = renderBlockHtml(tableBlock);
            wrapper.appendChild(buildActionsBar());
            enhanceInlineImages(wrapper, targetPath);
            wrapper.querySelectorAll<HTMLAnchorElement>('a[href^="#gh-table:"]').forEach((link) => {
              link.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
              });
            });
          } else {
            wrapper.classList.remove('sb-gherkin-table-wrap');
            wrapper.innerHTML = renderBlockHtml(block);
            const ghPre = wrapper.querySelector('pre.spec-code.spec-gherkin') as HTMLElement | null;
            if (ghPre) ghPre.appendChild(buildActionsBar());
          }
        };

        renderPreviewGherkin();
      } else if (isWireframeCodeBlock(rawCode, block.lang)) {
        let isRawMode = false;

        const buildWireframeActionsBar = () => {
          const bar = document.createElement('div');
          bar.className = 'sb-wireframe-actions';
          const modeBtn = document.createElement('button');
          modeBtn.type = 'button';
          modeBtn.className = 'sb-btn sb-btn-compact sb-wireframe-mode-btn';
          modeBtn.textContent = isRawMode ? 'Preview' : 'ASCII';
          modeBtn.title = isRawMode ? 'Switch to wireframe preview' : 'Switch to raw ASCII view';
          modeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            isRawMode = !isRawMode;
            renderPreviewWireframe();
          });
          bar.appendChild(modeBtn);

          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'sb-btn sb-btn-compact sb-btn-icon sb-wireframe-copy-btn';
          copyBtn.title = 'Copy SVG';
          copyBtn.setAttribute('aria-label', 'Copy SVG');
          copyBtn.innerHTML = iconSvg('copy', 13);
          copyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const palette = resolveWireframePalette(resolveEffectiveTheme(), getComputedStyle(wrapper));
            const { svg } = renderWireframeSvg(rawCode, { palette });
            if (!svg) return;
            if (adapter.copyToClipboard) void adapter.copyToClipboard(svg, 'SVG copied');
            else void navigator.clipboard?.writeText(svg);
            flashStatus('Copied SVG');
          });
          bar.appendChild(copyBtn);
          return bar;
        };

        const renderPreviewWireframe = () => {
          if (isRawMode) {
            wrapper.classList.remove('sb-wireframe-wrap');
            wrapper.innerHTML = renderBlockHtml(block);
            const rawPre = wrapper.querySelector('pre.spec-code') as HTMLElement | null;
            if (rawPre) {
              rawPre.classList.add('sb-wireframe-raw');
              rawPre.appendChild(buildWireframeActionsBar());
            }
          } else {
            let svg = '';
            try {
              svg = renderWireframeSvg(rawCode, { theme: resolveEffectiveTheme() }).svg;
            } catch {
              svg = '';
            }
            if (svg) {
              wrapper.classList.add('sb-wireframe-wrap');
              const preview = document.createElement('div');
              preview.className = 'sb-wireframe-preview';
              const svgHost = document.createElement('div');
              svgHost.innerHTML = svg;
              const svgEl = svgHost.firstElementChild;
              if (svgEl) preview.appendChild(svgEl);
              wrapper.replaceChildren(preview, buildWireframeActionsBar());
            } else {
              wrapper.classList.remove('sb-wireframe-wrap');
              wrapper.innerHTML = renderBlockHtml(block);
            }
          }
        };

        renderPreviewWireframe();
      }
    });
  }

  function findTableSpotlightTitle(blocks: SpecBlock[], blockIdx: number): string {
    for (let i = blockIdx - 1; i >= 0; i--) {
      const b = blocks[i];
      if (b.type === 'heading') {
        const cleaned = b.raw.replace(/^#{1,6}\s+/, '').trim();
        if (cleaned) return cleaned;
      }
    }
    return 'Table';
  }

  function refreshActiveSpotlight() {
    if (!activeSpotlight?.handle.isOpen()) return;
    const blocks = getParsedBlocks(session.currentText);
    let idx = blocks.findIndex((b) => b.type === 'table' && b.id === activeSpotlight!.blockId);
    if (idx < 0) {
      idx = blocks.findIndex((b) => b.type === 'table' && b.startLine === activeSpotlight!.startLine);
    }
    if (idx < 0) {
      activeSpotlight.handle.close();
      return;
    }
    const block = blocks[idx];
    activeSpotlight.blockId = block.id;
    activeSpotlight.startLine = block.startLine;
    const table = block.table;
    if (table) {
      activeSpotlight.handle.setMeta(`${table.rows.length} rows \u00d7 ${table.headers.length} cols`);
    }
    const bodyEl = activeSpotlight.handle.bodyEl;
    bodyEl.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.className = 'sb-block sb-spotlight-table-block';
    wrapper.setAttribute('data-block-id', block.id);
    wrapper.setAttribute('data-block-idx', String(idx));
    wrapper.setAttribute('data-block-type', block.type);
    wrapper.setAttribute('data-start-line', String(block.startLine));
    wrapper.setAttribute('data-end-line', String(block.endLine));
    bodyEl.appendChild(wrapper);
    const spotlightWidth = Math.max(
      480,
      Math.floor((bodyEl.clientWidth || window.innerWidth * 0.96) - 64)
    );
    mountInteractiveTable(wrapper, block, blocks, idx, {
      isSpotlight: true,
      containerWidth: spotlightWidth,
      toolbarHost: activeSpotlight.handle.toolbarHostEl,
    });
    enhanceInlineImages(bodyEl);
    applyStickyOffsetsIn(bodyEl);
    scheduleStickyUpdate();
  }

  async function openTableSpotlight(blocks: SpecBlock[], blockIdx: number) {
    const block = blocks[blockIdx];
    if (!block?.table) return;
    const loadSeq = activeLoadSeq;
    const { openTableSpotlightDialog } = tableSpotlightMod ?? (await loadTableSpotlight());
    if (loadSeq !== activeLoadSeq) return;
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    if (activeSpotlight?.handle.isOpen()) {
      activeSpotlight.handle.close();
    }
    const title = findTableSpotlightTitle(blocks, blockIdx);
    const meta = `${block.table.rows.length} rows \u00d7 ${block.table.headers.length} cols`;
    const handle = openTableSpotlightDialog(document, {
      title,
      meta,
      host: rootEl,
      onBeforeClose: (reason) => {
        if (reason === 'cancel') {
          const dlg = activeSpotlight?.handle.dialog;
          if (dlg?.querySelector('.sb-lightbox-backdrop')) {
            closeInlineLightbox?.();
            closeInlineLightbox = null;
            return false;
          }
          if (dlg?.querySelector('.sb-link-modal-backdrop')) {
            linkController.closeAll(true);
            return false;
          }
          const openPopover = dlg?.querySelector('.sb-link-popover') as HTMLElement | null;
          if (openPopover) {
            openPopover.remove();
            return false;
          }
          const openMenu = (dlg?.querySelector('.sb-table-ctx-menu') ??
            document.querySelector('.sb-table-ctx-menu')) as HTMLElement | null;
          if (openMenu) {
            openMenu.remove();
            return false;
          }
          if (dlg?.querySelector('.sb-cell-editing, .sb-raw-textarea:focus')) {
            return false;
          }
        }
        if (session.activeEditor && activeSpotlight?.handle.dialog.contains(session.activeEditor.el)) {
          if (session.activeEditorDirty) {
            session.activeEditor.handle.commit();
          } else {
            const ed = session.activeEditor;
            session.activeEditor = null;
            session.editingBlockId = null;
            session.activeEditorDirty = false;
            setEditingToolbar(false);
            ed.handle.cancel();
          }
        }
      },
      onAfterClose: () => {
        activeSpotlight = null;
        setEditingToolbar(false);
      },
    });
    activeSpotlight = { blockId: block.id, startLine: block.startLine, handle };
    handle.bodyEl.addEventListener('scroll', scheduleStickyUpdate, { passive: true });
    handle.bodyEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[data-spec-link="true"], .spec-table-wrap a, .sb-table-editor a') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute('data-img-link') && anchor.closest('.sb-editing')) {
        e.preventDefault();
        return;
      }
      linkController.handleLinkClick(anchor, e);
    });
    handle.bodyEl.addEventListener('auxclick', (e) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[data-spec-link="true"], .spec-table-wrap a') as HTMLAnchorElement | null;
      if (!anchor) return;
      linkController.handleLinkAuxClick(anchor, e);
    });
    refreshActiveSpotlight();
  }

  function resolveLiveTableTarget(
    wrapper: HTMLElement,
    fallbackBlocks: SpecBlock[],
    fallbackIdx: number,
    fallbackBlock: SpecBlock,
    isSpotlight = false
  ): { liveBlocks: SpecBlock[]; liveIdx: number; liveBlock: SpecBlock } {
    const liveBlocks = isSpotlight ? fallbackBlocks : getParsedBlocks(session.currentText);
    const id = wrapper.dataset.blockId || fallbackBlock.id;
    const idxAttr = Number(wrapper.dataset.blockIdx ?? '-1');
    let liveIdx =
      idxAttr >= 0 && idxAttr < liveBlocks.length && liveBlocks[idxAttr]?.id === id
        ? idxAttr
        : liveBlocks.findIndex((b) => b.id === id);
    if (liveIdx < 0) {
      const startLineAttr = Number(wrapper.dataset.startLine ?? '0');
      if (startLineAttr > 0) {
        liveIdx = liveBlocks.findIndex((b) => b.type === 'table' && b.startLine === startLineAttr);
      }
    }
    if (liveIdx < 0) liveIdx = fallbackIdx;
    const liveBlock = liveBlocks[liveIdx] ?? fallbackBlock;
    return { liveBlocks, liveIdx, liveBlock };
  }

  function mountInteractiveTable(
    wrapper: HTMLElement,
    block: SpecBlock,
    blocks: SpecBlock[],
    blockIdx: number,
    opts: { isSpotlight?: boolean; containerWidth?: number; toolbarHost?: HTMLElement } = {}
  ) {
    if (!block.table) return;
    void loadTableEditor();
    if (!opts.isSpotlight) {
      hasDocTablesToFit = true;
      tablesSizedForWidth = getHostInnerWidth(docEl);
    }
    const pageWidths = resolveTableDisplayWidths(
      blocks,
      blockIdx,
      opts.containerWidth,
      wrapper.parentElement ?? docEl
    );
    // Spotlight uses the whole window: the page's (narrower) widths are stretched in proportion to fill it.
    const displayWidths =
      opts.isSpotlight && opts.containerWidth && pageWidths.length > 0
        ? computeFitToWidthColumnWidths(pageWidths, opts.containerWidth)
        : pageWidths;
    const renderBlock =
      displayWidths.length > 0
        ? { ...block, table: { ...block.table, colWidths: displayWidths } }
        : block;
    wrapper.innerHTML = renderBlockHtml(renderBlock);

    if (!opts.isSpotlight) {
      const spotlightBtn = document.createElement('button');
      spotlightBtn.type = 'button';
      spotlightBtn.className = 'sb-btn sb-btn-icon sb-table-spotlight-btn';
      spotlightBtn.setAttribute('aria-label', 'Open table in Spotlight');
      spotlightBtn.title = 'Open table in Spotlight';
      spotlightBtn.innerHTML = iconSvg('maximize', 13);
      spotlightBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      spotlightBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      spotlightBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const { liveBlocks, liveIdx } = resolveLiveTableTarget(
          wrapper,
          blocks,
          blockIdx,
          block,
          Boolean(opts.isSpotlight)
        );
        openTableSpotlight(liveBlocks, liveIdx);
      });
      wrapper.appendChild(spotlightBtn);
    }

    wrapper.addEventListener('click', (e) => {
      const liveBlockId = wrapper.dataset.blockId || block.id;
      if (suppressNextClickBlockId === liveBlockId) {
        suppressNextClickBlockId = null;
        return;
      }
      const target = e.target as HTMLElement;
      if (
        target.closest('.sb-left-tab') ||
        target.closest('.sb-col-handle-btn') ||
        target.closest('.sb-row-handle-btn') ||
        target.closest('.sb-col-resize-handle') ||
        target.closest('.sb-table-insert-marker') ||
        target.closest('.sb-table-ctx-menu') ||
        target.closest('.sb-table-spotlight-btn') ||
        target.closest('.sb-comment-body-badge') ||
        target.closest('a') ||
        target.closest('img.spec-inline-img') ||
        session.activeEditor?.el === wrapper
      ) {
        return;
      }
      if (window.getSelection()?.toString().trim()) return;
      const cellEl = target.closest('th, td') as HTMLTableCellElement | null;
      const trEl = cellEl?.closest('tr') as HTMLTableRowElement | null;
      let initialCell: { row: number; col: number; x: number; y: number } | undefined;
      if (cellEl && trEl) {
        const isHeader = Boolean(trEl.closest('thead'));
        const rowIdx = isHeader ? -1 : trEl.sectionRowIndex;
        initialCell = { row: rowIdx, col: cellEl.cellIndex, x: e.clientX, y: e.clientY };
      }
      const { liveBlocks, liveIdx } = resolveLiveTableTarget(
        wrapper,
        blocks,
        blockIdx,
        block,
        Boolean(opts.isSpotlight)
      );
      const range = getTableLineRange(liveBlocks, liveIdx);
      openBlockEditor(
        wrapper,
        liveBlocks,
        liveIdx,
        range,
        initialCell,
        undefined,
        opts.toolbarHost,
        Boolean(opts.isSpotlight)
      );
    });
    attachTableViewHeaderHandles(wrapper, block, blocks, blockIdx, Boolean(opts.isSpotlight));
  }

  function attachTableViewHeaderHandles(
    wrapper: HTMLElement,
    block: SpecBlock,
    blocks: SpecBlock[],
    blockIdx: number,
    isSpotlight = false
  ) {
    if (!block.table) return;
    const resolveLiveTable = () => resolveLiveTableTarget(wrapper, blocks, blockIdx, block, isSpotlight);
    const wrapEl = wrapper.querySelector('.spec-table-wrap') as HTMLElement | null;
    const tableEl = wrapEl?.querySelector('table') as HTMLTableElement | null;
    if (!wrapEl || !tableEl) return;

    const { headers, alignments, rows } = block.table;
    const freezeCols = Math.max(1, block.table.freezeCols ?? 1);
    const freezeRows = Math.max(1, block.table.freezeRows ?? 1);

    const colHandleBtn = document.createElement('button');
    colHandleBtn.type = 'button';
    colHandleBtn.className = 'sb-col-handle-btn';
    colHandleBtn.setAttribute('aria-label', 'Column actions');
    colHandleBtn.setAttribute('aria-expanded', 'false');
    colHandleBtn.title = 'Column actions';
    colHandleBtn.innerHTML = iconSvg('more', 14);
    colHandleBtn.style.display = 'none';

    const rowHandleBtn = document.createElement('button');
    rowHandleBtn.type = 'button';
    rowHandleBtn.className = 'sb-row-handle-btn';
    rowHandleBtn.setAttribute('aria-label', 'Row actions');
    rowHandleBtn.setAttribute('aria-expanded', 'false');
    rowHandleBtn.title = 'Row actions';
    rowHandleBtn.innerHTML = iconSvg('more', 14).replace(
      /<circle cx="12" cy="12" r="1"\/>.*$/,
      '<circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none"/></svg>'
    );
    rowHandleBtn.style.display = 'none';

    const ctxMenu = document.createElement('div');
    ctxMenu.className = 'sb-menu sb-table-ctx-menu';
    ctxMenu.setAttribute('role', 'menu');
    ctxMenu.style.display = 'none';

    const insertMarkerBtn = document.createElement('button');
    insertMarkerBtn.type = 'button';
    insertMarkerBtn.className = 'sb-table-insert-marker';
    insertMarkerBtn.setAttribute('aria-label', 'Insert row or column');
    insertMarkerBtn.title = 'Insert';
    insertMarkerBtn.innerHTML = iconSvg('plus', 12);
    insertMarkerBtn.style.position = 'absolute';
    insertMarkerBtn.style.display = 'none';
    insertMarkerBtn.style.transform = 'translate(-50%, -50%)';

    const insertLineEl = document.createElement('div');
    insertLineEl.className = 'sb-table-insert-line';
    insertLineEl.setAttribute('aria-hidden', 'true');
    insertLineEl.style.display = 'none';

    wrapper.append(...createInsertHoverStrips(true), rowHandleBtn, colHandleBtn, insertLineEl, insertMarkerBtn, ctxMenu);
    makeInsertLineClickable(insertLineEl, insertMarkerBtn);

    let colWidths = [...(block.table.colWidths ?? [])];
    let colgroup = tableEl.querySelector('colgroup') as HTMLTableColElement | null;
    const thEls = Array.from(tableEl.querySelectorAll('thead th')) as HTMLElement[];
    let resizingColIdx: number | null = null;

    const startColumnResize = (th: HTMLElement, colIdx: number, startX: number) => {
      resizingColIdx = colIdx;
      suppressNextClickBlockId = wrapper.dataset.blockId || block.id;
      const startWidth =
        th.getBoundingClientRect().width || th.offsetWidth || colWidths[colIdx] || 140;
      if (colWidths.length < headers.length) {
        colWidths = headers.map(
          (_, i) =>
            colWidths[i] ||
            Math.max(
              72,
              Math.round(thEls[i]?.getBoundingClientRect().width || thEls[i]?.offsetWidth || 140)
            )
        );
      }
      tableEl.style.tableLayout = 'fixed';
      if (!colgroup) {
        colgroup = document.createElement('colgroup');
        colWidths.forEach((w) => {
          const col = document.createElement('col');
          col.style.width = `${w}px`;
          col.style.minWidth = `${w}px`;
          colgroup!.appendChild(col);
        });
        tableEl.prepend(colgroup);
      }

      let didResize = false;
      const onMouseMove = (moveEv: MouseEvent) => {
        const nextWidth = Math.max(40, Math.round(startWidth + (moveEv.clientX - startX)));
        if (nextWidth !== colWidths[colIdx]) didResize = true;
        colWidths[colIdx] = nextWidth;
        th.style.width = `${nextWidth}px`;
        th.style.minWidth = `${nextWidth}px`;
        const colEl = colgroup?.children[colIdx] as HTMLElement | undefined;
        if (colEl) {
          colEl.style.width = `${nextWidth}px`;
          colEl.style.minWidth = `${nextWidth}px`;
        }
        const totalWidth = colWidths.reduce((sum, w) => sum + (w > 0 ? w : 140), 0);
        tableEl.style.width = `${totalWidth}px`;
        if (colIdx < freezeCols - 1) applyStickyOffsetsForWrap(wrapEl);
        setColumnEdgeHot(tableEl, colIdx, true);
        if (activeColIdx === colIdx) positionColHandle(colIdx);
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        resizingColIdx = null;
        setColumnEdgeHot(tableEl, colIdx, false);
        if (didResize) {
          const { liveBlocks, liveIdx } = resolveLiveTable();
          saveTableColumnWidths(liveBlocks, liveIdx, [...colWidths]);
        }
        scheduleStickyUpdate();
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    };

    thEls.forEach((th, colIdx) => {
      const resizeHandle = document.createElement('span');
      resizeHandle.className = 'sb-col-resize-handle';
      resizeHandle.dataset.col = String(colIdx);
      resizeHandle.title = 'Drag to resize column';
      resizeHandle.addEventListener('mouseenter', () => setColumnEdgeHot(tableEl, colIdx, true));
      resizeHandle.addEventListener('mouseleave', () => {
        if (resizingColIdx !== colIdx) setColumnEdgeHot(tableEl, colIdx, false);
      });
      resizeHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startColumnResize(th, colIdx, e.clientX);
      });
      th.appendChild(resizeHandle);
    });

    // Delegated right-edge column resize on body cells without per-cell handle nodes.
    let hoveredBodyEdgeCol: number | null = null;
    const findBodyEdgeCol = (e: MouseEvent): number | null => {
      const td = (e.target as HTMLElement).closest('tbody td') as HTMLTableCellElement | null;
      if (!td || !tableEl.contains(td)) return null;
      const rect = td.getBoundingClientRect();
      return Math.abs(e.clientX - rect.right) <= 5 ? td.cellIndex : null;
    };
    tableEl.addEventListener('mousemove', (e) => {
      if (resizingColIdx !== null) return;
      const col = findBodyEdgeCol(e);
      if (col !== hoveredBodyEdgeCol) {
        if (hoveredBodyEdgeCol !== null) setColumnEdgeHot(tableEl, hoveredBodyEdgeCol, false);
        hoveredBodyEdgeCol = col;
        if (col !== null) {
          setColumnEdgeHot(tableEl, col, true);
          tableEl.style.cursor = 'col-resize';
        } else {
          tableEl.style.cursor = '';
        }
      }
    });
    tableEl.addEventListener('mouseleave', () => {
      if (hoveredBodyEdgeCol !== null && resizingColIdx === null) {
        setColumnEdgeHot(tableEl, hoveredBodyEdgeCol, false);
        hoveredBodyEdgeCol = null;
        tableEl.style.cursor = '';
      }
    });
    tableEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const col = findBodyEdgeCol(e);
      if (col === null || !thEls[col]) return;
      e.preventDefault();
      e.stopPropagation();
      startColumnResize(thEls[col], col, e.clientX);
    });

    const fitTable = () => {
      const thEls = Array.from(tableEl.querySelectorAll('thead th')) as HTMLElement[];
      const { liveBlocks, liveIdx, liveBlock } = resolveLiveTable();
      const savedWidths = getPersonalTableWidths(liveBlocks, liveIdx);
      const measured = Array.from({ length: headers.length }, (_, colIdx) => {
        const domW = thEls[colIdx]?.getBoundingClientRect().width || thEls[colIdx]?.offsetWidth || 0;
        return domW > 0 ? domW : savedWidths?.[colIdx] || liveBlock.table?.colWidths?.[colIdx] || 140;
      });
      const wrapStyle = typeof getComputedStyle === 'function' ? getComputedStyle(wrapEl) : null;
      const wrapBorderX = wrapStyle
        ? (parseFloat(wrapStyle.borderLeftWidth) || 0) + (parseFloat(wrapStyle.borderRightWidth) || 0)
        : 2;
      const wrapPadX = wrapStyle
        ? (parseFloat(wrapStyle.paddingLeft) || 0) + (parseFloat(wrapStyle.paddingRight) || 0)
        : 0;
      const wrapperInner = getHostInnerWidth(wrapper);
      const containerWidth = Math.max(
        120,
        wrapperInner > 0
          ? Math.floor(wrapperInner - wrapBorderX - wrapPadX)
          : Math.floor((wrapEl.clientWidth || wrapper.clientWidth) - 2)
      );
      saveTableColumnWidths(liveBlocks, liveIdx, computeFitToWidthColumnWidths(measured, containerWidth));
      renderDocument();
    };

    let activeRowIdx: number | null = null;
    let activeColIdx: number | null = null;
    let menuState: { kind: 'row' | 'col'; sel: number[] } | null = null;
    let handleAnchor: { kind: 'row' | 'col'; idx: number } | null = null;
    let activeInsertMarker: { axis: 'row' | 'col'; index: number; pos: number } | null = null;
    let hideHandlesTimer: ReturnType<typeof setTimeout> | null = null;
    let draggingReorder = false;
    let suppressRowHandleClick = false;
    let suppressColHandleClick = false;

    const currentTableData = (): TableData => ({
      headers: [...headers],
      alignments: [...alignments],
      rows: rows.map((r) => [...r]),
    });

    const getEffectiveWidths = (): number[] | undefined => {
      const { liveBlocks, liveIdx } = resolveLiveTable();
      const saved = getPersonalTableWidths(liveBlocks, liveIdx);
      const base = saved?.length ? saved : colWidths.length ? colWidths : undefined;
      if (!base || base.length === 0) return undefined;
      return Array.from({ length: headers.length }, (_, i) => (base[i] && base[i] > 0 ? Math.round(base[i]) : 140));
    };

    const headersChanged = (nextHeaders: string[]) =>
      nextHeaders.length !== headers.length || nextHeaders.some((h, i) => h !== headers[i]);

    /** Expand sits right beside the table's top-right corner (or inside its top-right corner when full-width). */
    const placeSpotlightButton = (btn: HTMLElement) => {
      const wrapperRect = wrapper.getBoundingClientRect();
      const t = tableEl.getBoundingClientRect();
      const w = btn.offsetWidth || 24;
      const beside = t.right - wrapperRect.left + 8;
      const fits = beside + w <= wrapperRect.width;
      btn.style.left = `${Math.round(fits ? beside : Math.max(0, t.right - wrapperRect.left - w - 6))}px`;
      btn.style.top = `${Math.max(4, Math.round(t.top - wrapperRect.top + (fits ? 0 : 6)))}px`;
      btn.style.right = 'auto';
    };
    const initialSpotlightBtn = wrapper.querySelector('.sb-table-spotlight-btn') as HTMLElement | null;
    if (initialSpotlightBtn) {
      requestAnimationFrame(() => placeSpotlightButton(initialSpotlightBtn));
    }

    const hideInsertMarker = () => {
      activeInsertMarker = null;
      insertMarkerBtn.style.display = 'none';
      insertLineEl.style.display = 'none';
    };

    const cancelHideHandles = () => {
      if (hideHandlesTimer !== null) {
        clearTimeout(hideHandlesTimer);
        hideHandlesTimer = null;
      }
    };

    const clearHighlights = () => {
      tableEl
        .querySelectorAll('.sb-table-col-selected, .sb-table-row-selected')
        .forEach((el) => el.classList.remove('sb-table-col-selected', 'sb-table-row-selected'));
    };

    const performRowDelete = (sel: number[]) => {
      const next = deleteTableRows(currentTableData(), sel);
      closeMenu();
      const { liveBlocks, liveIdx } = resolveLiveTable();
      if (!next) {
        const range = getTableLineRange(liveBlocks, liveIdx);
        void deleteRange(range.startLine, range.endLine);
        return;
      }
      const clampedFreezeRows = Math.max(1, Math.min(freezeRows, next.rows.length + 1));
      const nextWidths = headersChanged(next.headers) ? getEffectiveWidths() : undefined;
      saveTableReplacement(
        liveBlocks,
        liveIdx,
        serializeTableMarkdown(next.headers, next.alignments, next.rows),
        { freezeCols, freezeRows: clampedFreezeRows },
        nextWidths
      );
    };

    const performColDelete = (sel: number[]) => {
      const baseWidths = getEffectiveWidths();
      const next = deleteTableCols(
        { ...currentTableData(), ...(baseWidths ? { colWidths: baseWidths } : {}) },
        sel
      );
      closeMenu();
      const { liveBlocks, liveIdx } = resolveLiveTable();
      if (!next) {
        const range = getTableLineRange(liveBlocks, liveIdx);
        void deleteRange(range.startLine, range.endLine);
        return;
      }
      const clampedFreezeCols = Math.max(1, Math.min(freezeCols, next.headers.length));
      saveTableReplacement(
        liveBlocks,
        liveIdx,
        serializeTableMarkdown(next.headers, next.alignments, next.rows),
        { freezeCols: clampedFreezeCols, freezeRows },
        next.colWidths
      );
    };

    const onMenuKeyDown = (e: KeyboardEvent) => {
      if (!menuState || !wrapper.isConnected) {
        closeMenu();
        return;
      }
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const returnTo = menuState.kind === 'row' ? rowHandleBtn : colHandleBtn;
        const shouldRefocus = ctxMenu.contains(document.activeElement);
        closeMenu();
        if (shouldRefocus && returnTo.isConnected) returnTo.focus();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        const { kind, sel } = menuState;
        if (kind === 'row') {
          performRowDelete(sel);
        } else if (headers.length - sel.length >= 1) {
          performColDelete(sel);
        }
      }
    };

    const closeMenu = () => {
      menuState = null;
      document.removeEventListener('keydown', onMenuKeyDown, true);
      ctxMenu.style.display = 'none';
      ctxMenu.innerHTML = '';
      rowHandleBtn.setAttribute('aria-expanded', 'false');
      colHandleBtn.setAttribute('aria-expanded', 'false');
      clearHighlights();
      if (closeActiveTableViewMenu === closeMenu) {
        closeActiveTableViewMenu = null;
      }
    };

    const hideHandles = () => {
      cancelHideHandles();
      hideInsertMarker();
      if (menuState || draggingReorder) return;
      rowHandleBtn.classList.remove('visible');
      colHandleBtn.classList.remove('visible');
      rowHandleBtn.style.display = 'none';
      colHandleBtn.style.display = 'none';
    };

    const scheduleHideHandles = () => {
      if (menuState || draggingReorder) return;
      cancelHideHandles();
      hideHandlesTimer = setTimeout(() => {
        hideHandlesTimer = null;
        hideHandles();
      }, 180);
    };

    const positionColHandle = (colIdx: number) => {
      const th = tableEl.querySelectorAll('thead th')[colIdx] as HTMLElement | undefined;
      if (!th) return;
      const wrapperRect = wrapper.getBoundingClientRect();
      const thRect = th.getBoundingClientRect();
      const wrapRect = wrapEl.getBoundingClientRect();
      const pos = computeColHandlePosition({
        thLeft: thRect.left,
        thRight: thRect.right,
        thTop: thRect.top,
        thBottom: thRect.bottom,
        containerLeft: wrapRect.left,
        containerRight: wrapRect.right,
        wrapLeft: wrapperRect.left,
        wrapTop: wrapperRect.top,
      });
      if (!pos) {
        colHandleBtn.classList.remove('visible');
        colHandleBtn.style.display = 'none';
        return;
      }
      colHandleBtn.style.display = 'inline-flex';
      colHandleBtn.classList.add('visible');
      colHandleBtn.style.top = `${pos.top}px`;
      colHandleBtn.style.left = `${pos.left}px`;
    };

    const positionRowHandle = (rowIdx: number) => {
      const tr = (
        rowIdx === -1
          ? (tableEl.tHead?.rows[0] ?? tableEl.querySelector('thead tr'))
          : tableEl.tBodies[0]?.rows[rowIdx]
      ) as HTMLElement | undefined | null;
      if (!tr) return;
      const wrapperRect = wrapper.getBoundingClientRect();
      const trRect = tr.getBoundingClientRect();
      const wrapRect = wrapEl.getBoundingClientRect();
      const pos = computeRowHandlePosition({
        trTop: trRect.top,
        trHeight: trRect.height,
        gridLeft: wrapRect.left,
        wrapLeft: wrapperRect.left,
        wrapTop: wrapperRect.top,
      });
      rowHandleBtn.style.display = 'inline-flex';
      rowHandleBtn.classList.add('visible');
      rowHandleBtn.style.top = `${pos.top}px`;
      rowHandleBtn.style.left = `${pos.left}px`;
    };

    const openMenu = (kind: 'row' | 'col', sel: number[], anchorBtn: HTMLElement, forceReopen = false) => {
      const sortedSel = [...sel].sort((a, b) => a - b);
      if (sortedSel.length === 0) {
        closeMenu();
        return;
      }
      if (
        !forceReopen &&
        menuState &&
        menuState.kind === kind &&
        menuState.sel.length === 1 &&
        sortedSel.length === 1 &&
        menuState.sel[0] === sortedSel[0]
      ) {
        closeMenu();
        return;
      }
      closeActiveTableViewMenu?.();
      clearHighlights();
      menuState = { kind, sel: sortedSel };
      closeActiveTableViewMenu = closeMenu;
      document.addEventListener('keydown', onMenuKeyDown, true);
      const lo = sortedSel[0];
      const hi = sortedSel[sortedSel.length - 1];
      const n = sortedSel.length;

      const { liveBlocks: menuLiveBlocks, liveIdx: menuLiveIdx } = resolveLiveTable();
      const moveTargets = !isSpotlight ? getSectionMoveTargets(menuLiveBlocks, menuLiveIdx) : null;
      const moveTableHtml = !isSpotlight
        ? `<button type="button" class="sb-menu-item" data-menu-act="table-move-up" ${moveTargets?.upAfterLine === null ? 'disabled' : ''}>${iconSvg('arrow-up', 14)}<span>Move table up</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="table-move-down" ${moveTargets?.downAfterLine === null ? 'disabled' : ''}>${iconSvg('arrow-down', 14)}<span>Move table down</span></button>`
        : '';
      const tableSectionHtml = `
        <div class="sb-menu-sep" role="separator"></div>
        <button type="button" class="sb-menu-item" data-menu-act="table-select">${iconSvg('table', 14)}<span>Select table</span></button>
        ${moveTableHtml}
        <button type="button" class="sb-menu-item is-danger" data-menu-act="table-del">${iconSvg('trash', 14)}<span>Delete table</span></button>
      `;

      if (kind === 'row') {
        rowHandleBtn.setAttribute('aria-expanded', 'true');
        colHandleBtn.setAttribute('aria-expanded', 'false');
        const bodyRows = tableEl.querySelectorAll('tbody tr');
        const headTr = tableEl.querySelector('thead tr');
        sortedSel.forEach((i) => {
          if (i === -1) headTr?.classList.add('sb-table-row-selected');
          else bodyRows[i]?.classList.add('sb-table-row-selected');
        });
        const targetFreezeRows = Math.max(1, hi + 2);
        const freezeHtml =
          hi >= 0 && freezeRows !== targetFreezeRows
            ? `<button type="button" class="sb-menu-item" data-menu-act="row-freeze">${iconSvg('pin', 14)}<span>Freeze up to row ${hi + 1}</span></button>`
            : '';
        const unfreezeHtml =
          freezeRows > 1
            ? `<button type="button" class="sb-menu-item" data-menu-act="row-unfreeze">${iconSvg('pin', 14)}<span>Unfreeze rows</span></button>`
            : '';
        ctxMenu.innerHTML = `
          <button type="button" class="sb-menu-item" data-menu-act="row-comment">${iconSvg('comment', 14)}<span>Add Comment</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="row-insert-above">${iconSvg('plus', 14)}<span>Insert Above</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="row-insert-below">${iconSvg('plus', 14)}<span>Insert Below</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="row-move-up" ${lo <= -1 ? 'disabled' : ''}>${iconSvg('arrow-up', 14)}<span>Move Up</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="row-move-down" ${hi >= rows.length - 1 ? 'disabled' : ''}>${iconSvg('arrow-down', 14)}<span>Move Down</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="row-dup">${iconSvg('copy', 14)}<span>${n > 1 ? `Duplicate ${n} Rows` : 'Duplicate Row'}</span></button>
          ${freezeHtml}
          ${unfreezeHtml}
          <button type="button" class="sb-menu-item" data-menu-act="copy-csv">${iconSvg('copy', 14)}<span>Copy as CSV</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="copy-md">${iconSvg('copy', 14)}<span>Copy as Markdown</span></button>
          <button type="button" class="sb-menu-item is-danger" data-menu-act="row-del">${iconSvg('trash', 14)}<span>${n > 1 ? `Delete ${n} Rows` : 'Delete Row'}</span></button>
          ${tableSectionHtml}
        `;
      } else {
        colHandleBtn.setAttribute('aria-expanded', 'true');
        rowHandleBtn.setAttribute('aria-expanded', 'false');
        tableEl.querySelectorAll('thead tr, tbody tr').forEach((tr) => {
          sortedSel.forEach((i) => {
            (tr.children[i] as HTMLElement | undefined)?.classList.add('sb-table-col-selected');
          });
        });
        const targetFreezeCols = hi + 1;
        const freezeHtml =
          freezeCols !== targetFreezeCols
            ? `<button type="button" class="sb-menu-item" data-menu-act="col-freeze">${iconSvg('pin', 14)}<span>Freeze up to col ${targetFreezeCols}</span></button>`
            : '';
        const unfreezeHtml =
          freezeCols > 1
            ? `<button type="button" class="sb-menu-item" data-menu-act="col-unfreeze">${iconSvg('pin', 14)}<span>Unfreeze columns</span></button>`
            : '';
        const resetWidthsHtml = hasExplicitTableWidths(menuLiveBlocks, menuLiveIdx)
          ? `<button type="button" class="sb-menu-item" data-menu-act="table-reset-widths">${iconSvg('refresh', 14)}<span>Reset column widths</span></button>`
          : '';
        ctxMenu.innerHTML = `
          <button type="button" class="sb-menu-item" data-menu-act="col-insert-left">${iconSvg('plus', 14)}<span>Insert Left</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="col-insert-right">${iconSvg('plus', 14)}<span>Insert Right</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="col-dup">${iconSvg('copy', 14)}<span>${n > 1 ? `Duplicate ${n} Cols` : 'Duplicate Col'}</span></button>
          ${freezeHtml}
          ${unfreezeHtml}
          <button type="button" class="sb-menu-item" data-menu-act="copy-csv">${iconSvg('copy', 14)}<span>Copy as CSV</span></button>
          <button type="button" class="sb-menu-item" data-menu-act="copy-md">${iconSvg('copy', 14)}<span>Copy as Markdown</span></button>
          ${!isSpotlight ? `<button type="button" class="sb-menu-item" data-menu-act="table-spotlight">${iconSvg('maximize', 14)}<span>Open in Spotlight</span></button>` : ''}
          <button type="button" class="sb-menu-item" data-menu-act="table-fit">${iconSvg('fit-width', 14)}<span>Fit table to width</span></button>
          ${resetWidthsHtml}
          <button type="button" class="sb-menu-item is-danger" data-menu-act="col-del" ${headers.length - n < 1 ? 'disabled' : ''}>${iconSvg('trash', 14)}<span>${n > 1 ? `Delete ${n} Cols` : 'Delete Col'}</span></button>
          ${tableSectionHtml}
        `;
      }

      ctxMenu.style.display = 'block';
      const wrapperRect = wrapper.getBoundingClientRect();
      const btnRect = anchorBtn.getBoundingClientRect();
      const pos = computeTableMenuPosition(
        btnRect,
        { top: wrapperRect.top, left: wrapperRect.left, width: wrapEl.clientWidth || wrapper.clientWidth },
        { width: ctxMenu.offsetWidth || 180, height: ctxMenu.offsetHeight || 200 },
        window.innerHeight || 720
      );
      ctxMenu.classList.toggle('is-open-up', pos.flipped);
      ctxMenu.style.top = `${pos.top}px`;
      ctxMenu.style.left = `${pos.left}px`;
    };

    rowHandleBtn.addEventListener('mouseenter', cancelHideHandles);
    colHandleBtn.addEventListener('mouseenter', cancelHideHandles);

    let hoverMoveRafId: number | null = null;
    let lastHoverMoveEvent: { target: HTMLElement | null; clientX: number; clientY: number } | null = null;

    const processHoverMove = (target: HTMLElement | null, clientX: number, clientY: number) => {
      if (!target || !wrapper.isConnected || session.activeEditor?.el === wrapper || draggingReorder) {
        hideInsertMarker();
        return;
      }
      if (target.closest('.sb-table-insert-marker')) {
        cancelHideHandles();
        return;
      }
      if (target.closest('.sb-col-resize-handle')) {
        hideInsertMarker();
        return;
      }
      if (target.closest('.sb-col-handle-btn, .sb-row-handle-btn, .sb-table-ctx-menu, .sb-block-gutter')) {
        cancelHideHandles();
        hideInsertMarker();
        return;
      }
      const bodyTr = target.closest('tbody tr') as HTMLTableRowElement | null;
      const headTr = target.closest('thead tr') as HTMLTableRowElement | null;
      const cellEl = target.closest('thead th') as HTMLTableCellElement | null;
      let hoveredRowIdx: number | null = null;
      if (bodyTr && tableEl.contains(bodyTr)) {
        cancelHideHandles();
        const rIdx = bodyTr.sectionRowIndex;
        if (rIdx >= 0) {
          hoveredRowIdx = rIdx;
          activeRowIdx = rIdx;
          positionRowHandle(rIdx);
        }
        if (menuState?.kind !== 'col') {
          colHandleBtn.classList.remove('visible');
          colHandleBtn.style.display = 'none';
        }
      } else if (headTr && tableEl.contains(headTr)) {
        cancelHideHandles();
        activeRowIdx = -1;
        positionRowHandle(-1);
        if (cellEl && tableEl.contains(cellEl)) {
          activeColIdx = cellEl.cellIndex;
          positionColHandle(activeColIdx);
        } else if (menuState?.kind !== 'col') {
          colHandleBtn.classList.remove('visible');
          colHandleBtn.style.display = 'none';
        }
      } else if (cellEl && tableEl.contains(cellEl)) {
        cancelHideHandles();
        activeColIdx = cellEl.cellIndex;
        positionColHandle(activeColIdx);
        if (!menuState) {
          rowHandleBtn.classList.remove('visible');
          rowHandleBtn.style.display = 'none';
        }
      } else if (!menuState) {
        scheduleHideHandles();
      }

      if (menuState) {
        hideInsertMarker();
        return;
      }

      const spotlightBtnEl = wrapper.querySelector('.sb-table-spotlight-btn') as HTMLElement | null;
      if (spotlightBtnEl) placeSpotlightButton(spotlightBtnEl);
      const tableRect = tableEl.getBoundingClientRect();
      const wrapRect = wrapEl.getBoundingClientRect();
      const gridLeft = wrapRect.left;
      const gridRight = Math.min(tableRect.right, wrapRect.right);
      const headerBottom = tableEl.tHead?.getBoundingClientRect().bottom ?? tableRect.top;
      const bodyRows = tableEl.tBodies[0]?.rows;
      const hit = resolveInsertTargetFast(
        { x: clientX, y: clientY },
        { left: gridLeft, right: gridRight, top: tableRect.top, bottom: tableRect.bottom, headerBottom },
        bodyRows ? bodyRows.length : 0,
        (idx) => {
          const rowEl = bodyRows?.[idx];
          if (!rowEl) return null;
          const r = rowEl.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        },
        hoveredRowIdx,
        () =>
          Array.from(tableEl.tHead?.rows[0]?.cells ?? []).map((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right };
          })
      );
      if (!hit || (hit.axis === 'col' && (hit.pos < wrapRect.left - 4 || hit.pos > wrapRect.right + 4))) {
        hideInsertMarker();
        return;
      }
      const wrapperRect = wrapper.getBoundingClientRect();
      const side = hit.axis === 'row' ? (getRowInsertEdgeSide(clientX, gridLeft, gridRight) ?? 'left') : undefined;
      const layout = computeInsertLayout({
        axis: hit.axis,
        pos: hit.pos,
        tableTop: tableRect.top,
        tableBottom: tableRect.bottom,
        gridLeft,
        gridRight,
        wrapLeft: wrapperRect.left,
        wrapTop: wrapperRect.top,
        side,
      });
      activeInsertMarker = hit;
      insertMarkerBtn.dataset.axis = hit.axis;
      insertLineEl.dataset.axis = hit.axis;
      insertMarkerBtn.setAttribute('aria-label', hit.axis === 'row' ? 'Insert row' : 'Insert column');
      insertMarkerBtn.title = hit.axis === 'row' ? 'Insert row' : 'Insert column';
      insertMarkerBtn.style.display = 'inline-flex';
      insertMarkerBtn.style.left = `${layout.marker.left}px`;
      insertMarkerBtn.style.top = `${layout.marker.top}px`;
      Object.assign(insertLineEl.style, {
        display: 'block',
        left: `${layout.line.left}px`,
        top: `${layout.line.top}px`,
        width: `${layout.line.width}px`,
        height: `${layout.line.height}px`,
      });
      // The row ⋯ and the row + share the left strip: only one shows at a time.
      if (hit.axis === 'row') {
        rowHandleBtn.classList.remove('visible');
        rowHandleBtn.style.display = 'none';
      }
    };

    wrapper.addEventListener('mousemove', (e) => {
      lastHoverMoveEvent = {
        target: e.target as HTMLElement | null,
        clientX: e.clientX,
        clientY: e.clientY,
      };
      if (hoverMoveRafId !== null) return;
      hoverMoveRafId = requestAnimationFrame(() => {
        hoverMoveRafId = null;
        const ev = lastHoverMoveEvent;
        lastHoverMoveEvent = null;
        if (!ev) return;
        processHoverMove(ev.target, ev.clientX, ev.clientY);
      });
    });

    wrapper.addEventListener('mouseleave', () => {
      if (hoverMoveRafId !== null) {
        cancelAnimationFrame(hoverMoveRafId);
        hoverMoveRafId = null;
      }
      lastHoverMoveEvent = null;
      scheduleHideHandles();
    });

    insertMarkerBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    insertMarkerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!activeInsertMarker) return;
      const { axis, index } = activeInsertMarker;
      const nextHeaders = [...headers];
      const nextAlignments = [...alignments];
      const nextRows = rows.map((r) => [...r]);
      hideInsertMarker();
      let nextWidths: number[] | undefined;
      if (axis === 'row') {
        nextRows.splice(index, 0, nextHeaders.map(() => ''));
      } else {
        nextHeaders.splice(index, 0, `Col ${nextHeaders.length + 1}`);
        nextAlignments.splice(index, 0, 'left');
        nextRows.forEach((r) => r.splice(index, 0, ''));
        nextWidths = getEffectiveWidths();
        if (nextWidths) nextWidths.splice(index, 0, 140);
      }
      const { liveBlocks, liveIdx } = resolveLiveTable();
      saveTableReplacement(
        liveBlocks,
        liveIdx,
        serializeTableMarkdown(nextHeaders, nextAlignments, nextRows),
        undefined,
        nextWidths
      );
    });

    const attachHandleDrag = (
      kind: 'row' | 'col',
      btn: HTMLElement,
      getActiveIdx: () => number | null,
      setSuppressClick: (suppress: boolean) => void
    ) => {
      btn.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const idx = getActiveIdx();
        const valid =
          idx !== null &&
          (kind === 'row' ? idx >= -1 && idx < rows.length : idx >= 0 && idx < headers.length);
        if (!valid) return;

        const dragSel =
          menuState?.kind === kind && menuState.sel.includes(idx) ? [...menuState.sel] : [idx];
        const startX = e.clientX;
        const startY = e.clientY;
        let dragging = false;
        let dropTarget: number | null = null;
        let dropLineEl: HTMLElement | null = null;

        const setDraggingClasses = (on: boolean) => {
          if (kind === 'row') {
            const bodyTrs = tableEl.querySelectorAll('tbody tr');
            const headTr = tableEl.querySelector('thead tr');
            dragSel.forEach((i) => {
              const rowEl = i === -1 ? headTr : bodyTrs[i];
              rowEl?.classList.toggle('sb-table-row-dragging', on);
            });
          } else {
            tableEl.querySelectorAll('thead tr, tbody tr').forEach((tr) => {
              dragSel.forEach((i) => {
                (tr.children[i] as HTMLElement | undefined)?.classList.toggle('sb-table-col-dragging', on);
              });
            });
          }
        };

        const cleanupDrag = () => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          document.removeEventListener('keydown', onDragKeyDown, true);
          draggingReorder = false;
          setDraggingClasses(false);
          dropLineEl?.remove();
          dropLineEl = null;
        };

        const updateDropPosition = (clientX: number, clientY: number) => {
          if (!dropLineEl) {
            dropLineEl = document.createElement('div');
            dropLineEl.className = 'sb-table-drop-line';
            dropLineEl.dataset.axis = kind;
            dropLineEl.setAttribute('aria-hidden', 'true');
            wrapper.appendChild(dropLineEl);
          }
          const wrapperRect = wrapper.getBoundingClientRect();
          const tableRect = tableEl.getBoundingClientRect();
          const wrapRect = wrapEl.getBoundingClientRect();

          if (kind === 'row') {
            const rowEntries: Array<{ idx: number; rect: DOMRect }> = [];
            const headTr = tableEl.querySelector('thead tr') as HTMLElement | null;
            if (headTr) rowEntries.push({ idx: -1, rect: headTr.getBoundingClientRect() });
            tableEl.querySelectorAll('tbody tr').forEach((el, i) => {
              rowEntries.push({ idx: i, rect: el.getBoundingClientRect() });
            });
            if (rowEntries.length === 0) return;

            let targetBefore = rows.length;
            let lineY = rowEntries[rowEntries.length - 1].rect.bottom;
            for (const entry of rowEntries) {
              const midY = entry.rect.top + entry.rect.height / 2;
              if (clientY < midY) {
                targetBefore = entry.idx;
                lineY = entry.rect.top;
                break;
              }
            }
            dropTarget = targetBefore;
            const lineLeft = Math.max(wrapRect.left, tableRect.left) - wrapperRect.left;
            const lineRight = Math.min(wrapRect.right, tableRect.right) - wrapperRect.left;
            dropLineEl.style.left = `${Math.round(lineLeft)}px`;
            dropLineEl.style.width = `${Math.max(20, Math.round(lineRight - lineLeft))}px`;
            dropLineEl.style.top = `${Math.round(lineY - wrapperRect.top - 1.5)}px`;
          } else {
            const colEntries = Array.from(tableEl.querySelectorAll('thead th')).map((el, i) => ({
              idx: i,
              rect: el.getBoundingClientRect(),
            }));
            if (colEntries.length === 0) return;

            let targetBefore = headers.length;
            let lineX = colEntries[colEntries.length - 1].rect.right;
            for (const entry of colEntries) {
              const midX = entry.rect.left + entry.rect.width / 2;
              if (clientX < midX) {
                targetBefore = entry.idx;
                lineX = entry.rect.left;
                break;
              }
            }
            dropTarget = targetBefore;
            const clampedX = Math.max(wrapRect.left, Math.min(wrapRect.right, lineX));
            dropLineEl.style.left = `${Math.round(clampedX - wrapperRect.left - 1.5)}px`;
            dropLineEl.style.top = `${Math.round(tableRect.top - wrapperRect.top)}px`;
            dropLineEl.style.height = `${Math.max(20, Math.round(tableRect.height))}px`;
          }
        };

        const clearDragClickSuppression = () => {
          const liveId = wrapper.dataset.blockId || block.id;
          setTimeout(() => {
            setSuppressClick(false);
            if (suppressNextClickBlockId === liveId) suppressNextClickBlockId = null;
          }, 0);
        };

        const onDragKeyDown = (keyEv: KeyboardEvent) => {
          if (keyEv.key === 'Escape') {
            keyEv.preventDefault();
            keyEv.stopPropagation();
            cleanupDrag();
            clearDragClickSuppression();
          }
        };

        const onMouseMove = (moveEv: MouseEvent) => {
          if (!wrapper.isConnected || !tableEl.isConnected) {
            cleanupDrag();
            return;
          }
          if (!dragging) {
            if (Math.hypot(moveEv.clientX - startX, moveEv.clientY - startY) <= 5) return;
            dragging = true;
            draggingReorder = true;
            setSuppressClick(true);
            suppressNextClickBlockId = wrapper.dataset.blockId || block.id;
            closeMenu();
            hideInsertMarker();
            setDraggingClasses(true);
          }
          updateDropPosition(moveEv.clientX, moveEv.clientY);
        };

        const onMouseUp = () => {
          const didDrag = dragging;
          const target = dropTarget;
          cleanupDrag();
          if (didDrag) {
            clearDragClickSuppression();
          }
          if (!didDrag || target === null || !wrapper.isConnected) return;

          const prevMd = serializeTableMarkdown(headers, alignments, rows);
          if (kind === 'row') {
            const moved = moveTableRows(currentTableData(), dragSel, target);
            const nextMd = serializeTableMarkdown(moved.data.headers, moved.data.alignments, moved.data.rows);
            if (nextMd !== prevMd) {
              const nextWidths = headersChanged(moved.data.headers) ? getEffectiveWidths() : undefined;
              const { liveBlocks, liveIdx } = resolveLiveTable();
              saveTableReplacement(liveBlocks, liveIdx, nextMd, undefined, nextWidths);
            }
          } else {
            const baseWidths = getEffectiveWidths();
            const moved = moveTableCols(
              { ...currentTableData(), ...(baseWidths ? { colWidths: baseWidths } : {}) },
              dragSel,
              target
            );
            const nextMd = serializeTableMarkdown(moved.data.headers, moved.data.alignments, moved.data.rows);
            if (nextMd !== prevMd) {
              const { liveBlocks, liveIdx } = resolveLiveTable();
              saveTableReplacement(liveBlocks, liveIdx, nextMd, undefined, moved.data.colWidths);
            }
          }
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
        document.addEventListener('keydown', onDragKeyDown, true);
      });
    };

    attachHandleDrag('col', colHandleBtn, () => activeColIdx, (v) => {
      suppressColHandleClick = v;
    });
    attachHandleDrag('row', rowHandleBtn, () => activeRowIdx, (v) => {
      suppressRowHandleClick = v;
    });
    ctxMenu.addEventListener('mousedown', (e) => e.stopPropagation());

    const onHandleClick = (kind: 'row' | 'col', idx: number, btn: HTMLElement, e: MouseEvent) => {
      const prev = menuState?.kind === kind ? menuState.sel : [];
      if (e.shiftKey) {
        const from = handleAnchor?.kind === kind ? handleAnchor.idx : (prev[0] ?? idx);
        handleAnchor = { kind, idx: from };
        openMenu(kind, rangeIndices(from, idx), btn, true);
      } else if (e.ctrlKey || e.metaKey) {
        const next = toggleIndex(prev, idx);
        handleAnchor = { kind, idx };
        if (next.length === 0) closeMenu();
        else openMenu(kind, next, btn, true);
      } else {
        handleAnchor = { kind, idx };
        openMenu(kind, [idx], btn);
      }
    };

    colHandleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressColHandleClick) {
        suppressColHandleClick = false;
        return;
      }
      if (activeColIdx !== null && activeColIdx >= 0 && activeColIdx < headers.length) {
        onHandleClick('col', activeColIdx, colHandleBtn, e);
      }
    });
    rowHandleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressRowHandleClick) {
        suppressRowHandleClick = false;
        return;
      }
      if (activeRowIdx !== null && activeRowIdx >= -1 && activeRowIdx < rows.length) {
        onHandleClick('row', activeRowIdx, rowHandleBtn, e);
      }
    });

    ctxMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = (e.target as HTMLElement).closest('button[data-menu-act]') as HTMLButtonElement | null;
      if (!btn || btn.disabled || !menuState) return;
      const act = btn.dataset.menuAct;
      const sel = menuState.sel;
      const lo = sel[0];
      const hi = sel[sel.length - 1];
      const n = sel.length;
      const nextHeaders = [...headers];
      const nextAlignments = [...alignments];
      const nextRows = rows.map((r) => [...r]);

      if (act === 'row-comment') {
        const { liveBlock } = resolveLiveTable();
        const isHeaderRow = lo === -1;
        const rowLine = isHeaderRow ? liveBlock.startLine : liveBlock.startLine + 2 + lo;
        const rowSummary = (isHeaderRow ? nextHeaders : (nextRows[lo] ?? [])).filter(Boolean).join(' · ').slice(0, 120);
        const trEl = (
          isHeaderRow
            ? tableEl.querySelector('thead tr')
            : tableEl.querySelectorAll('tbody tr')[lo]
        ) as HTMLElement | undefined | null;
        closeMenu();
        actionBarAnchor = {
          blockId: liveBlock.id,
          afterLine: liveBlock.endLine,
          target: {
            kind: 'tableRow',
            line: rowLine,
            row: lo,
            ...(rowSummary ? { quote: rowSummary } : {}),
          },
        };
        actionBar.openCommentAtElement(trEl ?? rowHandleBtn, buildBlockActionContext(liveBlock, 'block'));
      } else if (act === 'copy-csv' || act === 'copy-md') {
        const kind = menuState.kind;
        const text =
          act === 'copy-csv'
            ? selectionToCsv(kind, sel, nextHeaders, nextRows)
            : selectionToMarkdown(kind, sel, nextHeaders, nextAlignments, nextRows);
        const what =
          kind === 'row'
            ? n > 1
              ? `${n} rows`
              : lo === -1
                ? 'Header row'
                : `Row ${lo + 1}`
            : n > 1
              ? `${n} columns`
              : `Column ${nextHeaders[lo] || lo + 1}`;
        void adapter.copyToClipboard(text, `${what} as ${act === 'copy-csv' ? 'CSV' : 'Markdown'}`);
        closeMenu();
      } else if (act === 'row-insert-above') {
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        if (lo === -1) {
          const blankHeaders = nextHeaders.map(() => '');
          const shiftedRows = [nextHeaders, ...nextRows];
          saveTableReplacement(
            liveBlocks,
            liveIdx,
            serializeTableMarkdown(blankHeaders, nextAlignments, shiftedRows),
            undefined,
            getEffectiveWidths()
          );
        } else {
          nextRows.splice(lo, 0, nextHeaders.map(() => ''));
          saveTableReplacement(liveBlocks, liveIdx, serializeTableMarkdown(nextHeaders, nextAlignments, nextRows));
        }
      } else if (act === 'row-insert-below') {
        nextRows.splice(hi + 1, 0, nextHeaders.map(() => ''));
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        saveTableReplacement(liveBlocks, liveIdx, serializeTableMarkdown(nextHeaders, nextAlignments, nextRows));
      } else if (act === 'row-move-up' || act === 'row-move-down') {
        const shifted = shiftTableRows(currentTableData(), sel, act === 'row-move-up' ? -1 : 1);
        closeMenu();
        if (shifted) {
          const nextWidths = headersChanged(shifted.data.headers) ? getEffectiveWidths() : undefined;
          const { liveBlocks, liveIdx } = resolveLiveTable();
          saveTableReplacement(
            liveBlocks,
            liveIdx,
            serializeTableMarkdown(shifted.data.headers, shifted.data.alignments, shifted.data.rows),
            undefined,
            nextWidths
          );
        }
      } else if (act === 'row-dup') {
        const duped = duplicateTableRows(currentTableData(), sel);
        closeMenu();
        const nextWidths = headersChanged(duped.data.headers) ? getEffectiveWidths() : undefined;
        const { liveBlocks, liveIdx } = resolveLiveTable();
        saveTableReplacement(
          liveBlocks,
          liveIdx,
          serializeTableMarkdown(duped.data.headers, duped.data.alignments, duped.data.rows),
          undefined,
          nextWidths
        );
      } else if (act === 'row-freeze') {
        closeMenu();
        const { liveBlock } = resolveLiveTable();
        freezeTableById(liveBlock.id, freezeCols, Math.max(1, hi + 2));
      } else if (act === 'row-unfreeze') {
        closeMenu();
        const { liveBlock } = resolveLiveTable();
        freezeTableById(liveBlock.id, freezeCols, 1);
      } else if (act === 'row-del') {
        performRowDelete(sel);
      } else if (act === 'col-insert-left') {
        nextHeaders.splice(lo, 0, `Col ${nextHeaders.length + 1}`);
        nextAlignments.splice(lo, 0, 'left');
        nextRows.forEach((r) => r.splice(lo, 0, ''));
        const nextWidths = getEffectiveWidths();
        if (nextWidths) nextWidths.splice(lo, 0, 140);
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        saveTableReplacement(
          liveBlocks,
          liveIdx,
          serializeTableMarkdown(nextHeaders, nextAlignments, nextRows),
          undefined,
          nextWidths
        );
      } else if (act === 'col-insert-right') {
        nextHeaders.splice(hi + 1, 0, `Col ${nextHeaders.length + 1}`);
        nextAlignments.splice(hi + 1, 0, 'left');
        nextRows.forEach((r) => r.splice(hi + 1, 0, ''));
        const nextWidths = getEffectiveWidths();
        if (nextWidths) nextWidths.splice(hi + 1, 0, 140);
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        saveTableReplacement(
          liveBlocks,
          liveIdx,
          serializeTableMarkdown(nextHeaders, nextAlignments, nextRows),
          undefined,
          nextWidths
        );
      } else if (act === 'col-dup') {
        const baseWidths = getEffectiveWidths();
        const duped = duplicateTableCols(
          { ...currentTableData(), ...(baseWidths ? { colWidths: baseWidths } : {}) },
          sel
        );
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        saveTableReplacement(
          liveBlocks,
          liveIdx,
          serializeTableMarkdown(duped.data.headers, duped.data.alignments, duped.data.rows),
          undefined,
          duped.data.colWidths
        );
      } else if (act === 'col-freeze') {
        closeMenu();
        const { liveBlock } = resolveLiveTable();
        freezeTableById(liveBlock.id, hi + 1, freezeRows);
      } else if (act === 'col-unfreeze') {
        closeMenu();
        const { liveBlock } = resolveLiveTable();
        freezeTableById(liveBlock.id, 1, freezeRows);
      } else if (act === 'table-spotlight') {
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        openTableSpotlight(liveBlocks, liveIdx);
      } else if (act === 'table-fit') {
        closeMenu();
        fitTable();
      } else if (act === 'table-reset-widths') {
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        resetTableToAutoWidth(liveBlocks, liveIdx);
      } else if (act === 'table-select') {
        closeMenu();
        const { liveBlock } = resolveLiveTable();
        const selObj = window.getSelection();
        if (selObj) {
          const range = document.createRange();
          range.selectNodeContents(tableEl);
          selObj.removeAllRanges();
          selObj.addRange(range);
        }
        if (!isSpotlight) {
          if (selObj && selObj.toString().trim()) {
            updateSelectionBar();
          } else {
            actionBarAnchor = {
              blockId: liveBlock.id,
              afterLine: liveBlock.endLine,
              target: {
                kind: 'table',
                quote: liveBlock.table?.headers.filter(Boolean).join(' | '),
                line: liveBlock.startLine,
              },
            };
            actionBar.openAtElement(wrapEl, buildBlockActionContext(liveBlock, 'block'));
          }
        }
      } else if (act === 'table-move-up' || act === 'table-move-down') {
        closeMenu();
        if (!isSpotlight) {
          const { liveBlocks, liveIdx } = resolveLiveTable();
          const range = getSectionLineRange(liveBlocks, liveIdx);
          const targets = getSectionMoveTargets(liveBlocks, liveIdx);
          const afterLine = act === 'table-move-up' ? targets.upAfterLine : targets.downAfterLine;
          if (afterLine !== null) {
            moveRangeAfter(range.startLine, range.endLine, afterLine);
          }
        }
      } else if (act === 'table-del') {
        closeMenu();
        const { liveBlocks, liveIdx } = resolveLiveTable();
        const range = getTableLineRange(liveBlocks, liveIdx);
        void deleteRange(range.startLine, range.endLine);
      } else if (act === 'col-del' && nextHeaders.length - n >= 1) {
        performColDelete(sel);
      }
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
    if (!session.activePath) return;
    const eol = session.currentText.includes('\r\n') ? '\r\n' : '\n';
    const lines = session.currentText.split(/\r?\n/);
    const blankTable = createBlankTableMarkdown(3, 2).split('\n');
    const idx = Math.min(lines.length, Math.max(0, afterLine));
    const next = [...lines.slice(0, idx), '', ...blankTable, ...lines.slice(idx)];
    applyDocumentMutation(next.join(eol));
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  function insertSyntaxBelow(afterLine: number, kind: InsertSyntaxKind) {
    insertMarkdownBelow(afterLine, buildSyntaxSnippet(kind));
  }

  // New blank line (from "Add content here"): the user types into it or picks a block type
  // from the dropdown under it. Nothing is written to the document until one of those happens.
  let insertDraft: { el: HTMLElement; input: HTMLElement; afterLine: number; hiddenEl: HTMLElement | null } | null =
    null;

  function discardInsertDraft() {
    const draft = insertDraft;
    if (!draft) return;
    insertDraft = null;
    draft.el.remove();
    if (draft.hiddenEl) draft.hiddenEl.hidden = false;
    if (actionBar.getMode() === 'insert') actionBar.close();
  }

  const MAX_PASTED_IMAGE_BYTES = 50 * 1024 * 1024;
  const WARN_PASTED_IMAGE_BYTES = 10 * 1024 * 1024;

  function formatPastedImageFileName(image: ClipboardImagePayload): string {
    const extByMime: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/svg+xml': 'svg',
      'image/bmp': 'png',
    };
    const ext = extByMime[image.mime.toLowerCase()] ?? 'png';
    if (image.suggestedName) {
      const cleaned = image.suggestedName
        .replace(/^.*[/\\]/, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (cleaned && cleaned !== '.' && cleaned !== '..') {
        return /\.[a-zA-Z0-9]+$/.test(cleaned) ? cleaned : `${cleaned}.${ext}`;
      }
    }
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `pasted-${stamp}.${ext}`;
  }

  async function savePastedImageToMarkdown(
    image: ClipboardImagePayload,
    alt: string
  ): Promise<string | null> {
    if (!session.activePath) return null;
    if (!adapter.savePastedAsset) {
      flashStatus('Image paste is not supported in this host.');
      return null;
    }
    if (image.bytes.byteLength > MAX_PASTED_IMAGE_BYTES) {
      flashStatus('Pasted image is too large (max 50 MB).');
      return null;
    }
    if (image.bytes.byteLength > WARN_PASTED_IMAGE_BYTES) {
      flashStatus('Large image (>10 MB) saved to assets/.');
    }
    const fileName = formatPastedImageFileName(image);
    try {
      const relPath = await adapter.savePastedAsset(session.activePath, fileName, bytesToBase64(image.bytes));
      const safeAlt = (alt || 'image').replace(/[\[\]]/g, '').trim() || 'image';
      return `![${safeAlt}](${relPath})`;
    } catch (err) {
      flashStatus(`Could not save pasted image: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  function hasClipboardImages(dt: DataTransfer | null | undefined): boolean {
    if (!dt) return false;
    if (dt.items) {
      for (let i = 0; i < dt.items.length; i++) {
        const it = dt.items[i];
        if (it && it.kind === 'file' && it.type.startsWith('image/')) return true;
      }
    }
    if (dt.files) {
      for (let i = 0; i < dt.files.length; i++) {
        const f = dt.files[i];
        if (f && f.type.startsWith('image/')) return true;
      }
    }
    return false;
  }

  function openInsertDraft(
    afterLine: number,
    afterEl: HTMLElement | null,
    options?: { openMenu?: boolean }
  ) {
    if (!session.activePath) return;
    discardInsertDraft();
    actionBar.close();
    actionBarAnchor = { afterLine };

    const el = document.createElement('div');
    el.className = 'sb-insert-draft';
    const gutter = document.createElement('div');
    gutter.className = 'sb-block-gutter';
    const plusBtn = document.createElement('button');
    plusBtn.type = 'button';
    plusBtn.className = 'sb-section-add-btn';
    plusBtn.setAttribute('aria-label', 'Insert block');
    plusBtn.title = 'Insert block';
    plusBtn.innerHTML = iconSvg('plus', 13);
    gutter.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    plusBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      input.focus();
      if (actionBar.isMenuOpen()) actionBar.close();
      else actionBar.openInsertMenu(input);
    });
    gutter.appendChild(plusBtn);

    const input = document.createElement('p');
    input.className = 'sb-insert-draft-input';
    input.contentEditable = 'true';
    input.spellcheck = true;
    input.setAttribute('role', 'textbox');
    input.setAttribute('aria-label', 'New line: type text, or press / for commands');
    input.setAttribute('aria-haspopup', 'menu');
    input.dataset.placeholder = "Type text, or press '/' for commands";
    el.append(gutter, input);

    const emptyWrap = afterEl?.classList.contains('sb-empty-add-wrap') ? afterEl : null;
    if (afterEl?.isConnected) afterEl.after(el);
    else docEl.appendChild(el);
    if (emptyWrap) emptyWrap.hidden = true;
    insertDraft = { el, input, afterLine, hiddenEl: emptyWrap };

    let draftPlainPasteUntil = 0;

    const commitText = (text: string) => {
      discardInsertDraft();
      insertMarkdownBelow(afterLine, text, 'end');
    };
    const sync = () => {
      if (insertDraft?.input !== input) return;
      // Editable text turns a typed trailing space into a no-break space; read it as a space.
      const text = (input.textContent ?? '').replace(/\u00a0/g, ' ');
      // "/query": open and filter the block menu. Clearing back to empty closes it again.
      if (text.startsWith('/')) {
        if (!actionBar.isMenuOpen()) actionBar.openInsertMenu(input);
        actionBar.setMenuFilter(text.slice(1));
        return;
      }
      if (text === '') {
        if (actionBar.getMode() === 'insert') actionBar.close();
        return;
      }
      // A lone "-", "#", "1." waits for the next key: "- " starts a list, "# " a heading.
      if (!isBlockMarkerPrefix(text)) commitText(text);
    };
    input.addEventListener('input', (e) => {
      if (!(e as InputEvent).isComposing) sync();
    });
    input.addEventListener('compositionend', sync);
    input.addEventListener('paste', (e) => {
      const plainTextOnly = Date.now() <= draftPlainPasteUntil;
      draftPlainPasteUntil = 0;
      const dt = e.clipboardData;
      const html = dt?.getData('text/html') ?? '';
      const text = dt?.getData('text/plain') ?? '';
      const applyDraftResult = (result: ReturnType<ClipboardToMarkdownModule['convertClipboardToMarkdown']>) => {
        if (result.kind === 'empty') return;
        if (result.kind === 'markdownWithWarnings') {
          for (const w of result.warnings) flashStatus(w);
        }
        if (result.kind === 'image') {
          void savePastedImageToMarkdown(result.image, result.alt).then((imgMd) => {
            if (!imgMd) return;
            discardInsertDraft();
            insertMarkdownBelow(afterLine, imgMd);
          });
          return;
        }
        if (result.markdown) {
          discardInsertDraft();
          insertMarkdownBelow(afterLine, result.markdown);
        }
      };
      if (!plainTextOnly && hasClipboardImages(dt)) {
        e.preventDefault();
        const imageFiles = snapshotClipboardImageFiles(dt);
        void loadClipboardToMarkdown().then(async ({ convertClipboardToMarkdown, extractClipboardImages }) => {
          const images = await extractClipboardImages({ files: imageFiles } as unknown as DataTransfer);
          applyDraftResult(convertClipboardToMarkdown({ html, text, images, plainTextOnly }));
        });
        return;
      }
      if (!html && !text) return;
      if (clipboardToMarkdownMod) {
        const result = clipboardToMarkdownMod.convertClipboardToMarkdown({ html, text, plainTextOnly });
        if (result.kind === 'empty') return;
        e.preventDefault();
        applyDraftResult(result);
        return;
      }
      e.preventDefault();
      void loadClipboardToMarkdown().then(({ convertClipboardToMarkdown }) => {
        const result = convertClipboardToMarkdown({ html, text, plainTextOnly });
        if (result.kind === 'empty') return;
        applyDraftResult(result);
      });
    });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
        draftPlainPasteUntil = Date.now() + 500;
      }
      const text = input.textContent ?? '';
      if (e.key === 'Escape' || (e.key === 'Backspace' && text === '')) {
        e.preventDefault();
        e.stopPropagation();
        discardInsertDraft();
      } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
        if (actionBar.focusMenu()) e.preventDefault();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (text.startsWith('/') && actionBar.pickFirstMenuItem()) return;
        commitText(text);
      }
    });

    input.focus();
    if (options?.openMenu) {
      actionBar.openInsertMenu(input);
    }
  }

  function insertMarkdownBelow(afterLine: number, snippet: string, initialCaret?: 'start' | 'end') {
    if (!session.activePath) return;
    closeOrCommitActiveEditor();
    const eol = session.currentText.includes('\r\n') ? '\r\n' : '\n';
    const lines = session.currentText.split(/\r?\n/);
    const idx = Math.min(lines.length, Math.max(0, afterLine));
    if (snippet.trim() === '') {
      const next = [...lines.slice(0, idx), '', ...lines.slice(idx)];
      applyDocumentMutation(next.join(eol));
      recomputeDiffs();
      updateSaveUi();
      renderDocument();
      const refreshedBlocks = getParsedBlocks(session.currentText);
      const prevIdx = refreshedBlocks.reduce(
        (best, b, bIdx) => (b.endLine <= idx ? bIdx : best),
        -1
      );
      const prevBlock = prevIdx >= 0 ? refreshedBlocks[prevIdx] : null;
      const prevEl = prevBlock
        ? (docEl.querySelector(`[data-block-id="${CSS.escape(prevBlock.id)}"]`) as HTMLElement | null)
        : null;
      openInsertDraft(idx + 1, prevEl);
      return;
    }
    const snippetLines = snippet.split('\n');
    const prefix = idx > 0 && lines[idx - 1].trim() !== '' ? [''] : [];
    // Keep a blank line after the new block so it never merges into the next one.
    const suffix = idx < lines.length && lines[idx].trim() !== '' ? [''] : [];
    const next = [...lines.slice(0, idx), ...prefix, ...snippetLines, ...suffix, ...lines.slice(idx)];
    applyDocumentMutation(next.join(eol));
    recomputeDiffs();
    updateSaveUi();
    renderDocument();

    const targetStartLine = idx + prefix.length + 1;
    const refreshedBlocks = getParsedBlocks(session.currentText);
    let targetIdx = refreshedBlocks.findIndex((b) => b.startLine >= targetStartLine);
    // A new accordion opens, and editing starts in its content.
    if (refreshedBlocks[targetIdx]?.details === 'open') {
      toggledDetails.add(refreshedBlocks[targetIdx].id);
      applyHeadingCollapse();
      do targetIdx += 1;
      while (refreshedBlocks[targetIdx]?.details === 'summary');
    }
    if (targetIdx >= 0 && targetIdx < refreshedBlocks.length) {
      const targetBlock = refreshedBlocks[targetIdx];
      const targetEl = docEl.querySelector(
        `[data-block-id="${CSS.escape(targetBlock.id)}"]`
      ) as HTMLElement | null;
      if (
        targetEl &&
        targetBlock.type !== 'thematicBreak' &&
        targetBlock.type !== 'htmlComment' &&
        targetBlock.type !== 'htmlDiagram' &&
        targetBlock.type !== 'diagram'
      ) {
        const range = targetBlock.type === 'table' ? getTableLineRange(refreshedBlocks, targetIdx) : undefined;
        openBlockEditor(targetEl, refreshedBlocks, targetIdx, range, undefined, initialCaret);
      }
    }
  }

  let suppressRender = false;

  function convertBlockById(
    blockId: string,
    kind: ConvertSyntaxKind,
    selectionInput?: SelectedBlockConversionInput
  ) {
    if (!session.activePath) return;
    if (session.activeEditor) {
      suppressRender = true;
      if (session.activeEditorDirty) {
        session.activeEditor.handle.commit();
      } else {
        const editorToCancel = session.activeEditor;
        session.activeEditor = null;
        session.editingBlockId = null;
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        editorToCancel.handle.cancel();
      }
      suppressRender = false;
    }
    const blocks = getParsedBlocks(session.currentText);
    const block = blocks.find((b) => b.id === blockId);
    if (!block) return;
    // Callout → another callout type: swap only the type keyword, keep the body as is.
    const calloutSwap = block.type === 'blockquote' ? changeCalloutKind(block.raw, kind) : null;
    const replacement =
      calloutSwap ??
      (selectionInput
        ? convertSelectedPartInBlock(block, kind, selectionInput)
        : convertBlockSyntax(block, kind));
    saveBlockReplacement(block, replacement);
  }

  function freezeTableById(blockId: string, freezeCols: number, freezeRows: number) {
    if (!session.activePath) return;
    closeOrCommitActiveEditor();
    const blocks = getParsedBlocks(session.currentText);
    const idx = blocks.findIndex((b) => b.id === blockId);
    const block = idx >= 0 ? blocks[idx] : null;
    if (!block || block.type !== 'table' || !block.table) return;
    const range = getTableLineRange(blocks, idx);
    // Unchanged freeze leaves the config line (and any legacy widths=) untouched.
    const curCols = Math.max(1, Math.min(block.table.freezeCols ?? 1, block.table.headers.length));
    const curRows = Math.max(1, Math.min(block.table.freezeRows ?? 1, block.table.rows.length + 1));
    if (freezeCols === curCols && freezeRows === curRows) return;
    const configLine = serializeTableConfigComment({ freezeCols, freezeRows });
    const replacement = configLine ? `${configLine}\n${block.raw}` : block.raw;
    const nextText = spliceBlockLines(session.currentText, range.startLine, range.endLine, replacement);
    if (nextText !== session.currentText) {
      applyDocumentMutation(nextText);
      recomputeDiffs();
      updateSaveUi();
      renderDocument();
    }
  }

  function quickTableActionById(blockId: string, action: TableQuickAction) {
    if (!session.activePath) return;
    const preBlocks = getParsedBlocks(session.currentText);
    const preBlock = preBlocks.find((b) => b.id === blockId);
    const preStartLine = preBlock?.startLine;
    closeOrCommitActiveEditor();
    const blocks = getParsedBlocks(session.currentText);
    let idx = blocks.findIndex((b) => b.id === blockId);
    if (idx < 0 && preStartLine !== undefined) {
      idx = blocks.findIndex((b) => b.type === 'table' && b.startLine === preStartLine);
    }
    const block = idx >= 0 ? blocks[idx] : null;
    if (!block || block.type !== 'table' || !block.table) return;
    const headers = [...block.table.headers];
    const alignments = [...block.table.alignments];
    const rows = block.table.rows.map((r) => [...r]);
    if (action === 'copy-markdown') {
      const md = block.raw.trim() || serializeTableMarkdown(headers, alignments, rows);
      if (session.activePath) {
        void adapter.copyToClipboard(md, session.activePath);
      } else {
        void navigator.clipboard?.writeText(md);
      }
      flashStatus('Copied table as Markdown');
      return;
    }
    if (action === 'add-row-below') {
      rows.push(headers.map(() => ''));
    } else if (action === 'add-col-right') {
      headers.push(`Col ${headers.length + 1}`);
      alignments.push('left');
      rows.forEach((r) => r.push(''));
    }
    const md = serializeTableMarkdown(headers, alignments, rows);
    saveTableReplacement(blocks, idx, md);
  }

  function addCommentAtContext(
    blockId: string | undefined,
    afterLine: number | undefined,
    text: string,
    target?: CommentTarget
  ) {
    if (!session.activePath) return;
    closeOrCommitActiveEditor();
    const commentLine = buildCommentMarkdown(text, target);
    const eol = session.currentText.includes('\r\n') ? '\r\n' : '\n';
    const lines = session.currentText.split(/\r?\n/);
    let insertIdx = lines.length;
    if (blockId) {
      const blocks = getParsedBlocks(session.currentText);
      const idx = blocks.findIndex((b) => b.id === blockId);
      if (idx >= 0) {
        const range = blocks[idx].type === 'table' ? getTableLineRange(blocks, idx) : blocks[idx];
        insertIdx = Math.max(0, range.startLine - 1);
      }
    } else if (afterLine !== undefined) {
      insertIdx = Math.min(lines.length, Math.max(0, afterLine));
    }
    const commentLines = commentLine.split(/\r?\n/);
    const newStartLine = insertIdx + 1;
    const newEndLine = insertIdx + commentLines.length;
    const newCommentId = `block-${newStartLine}-${newEndLine}`;
    const next = [...lines.slice(0, insertIdx), ...commentLines, ...lines.slice(insertIdx)];
    applyDocumentMutation(next.join(eol));
    recomputeDiffs();
    updateSaveUi();
    rightPanelTab = 'comments';
    markRightPanelOpen(true);
    session.settings = { ...session.settings, rightPanelTab, rightPanelCollapsed };
    void adapter.saveSettings(session.settings);
    renderDocument();
    commentsController.focusComment(newCommentId);
  }

  let armedDeleteBlock: {
    blockId: string;
    startLine: number;
    endLine: number;
    kind: 'table' | 'code';
    ownerBlockStartLine: number;
  } | null = null;

  function clearArmedDelete() {
    if (!armedDeleteBlock) return;
    armedDeleteBlock = null;
    docEl.querySelectorAll('.sb-block-delete-armed').forEach((el) => el.classList.remove('sb-block-delete-armed'));
    docEl.querySelectorAll('.sb-delete-arm-pill').forEach((el) => el.remove());
  }

  function armDeleteLabel(targetBlock: SpecBlock, targetEl: HTMLElement): string {
    if (targetBlock.type === 'table') return 'table';
    if (targetBlock.type === 'code') return 'code block';
    if (targetBlock.type === 'blockquote' && targetEl.querySelector('.spec-alert')) return 'callout';
    if (targetBlock.type === 'paragraph' && targetEl.querySelector('figure.spec-image-figure')) return 'image';
    return 'block';
  }

  function isArmableDeleteBlock(blockEl: HTMLElement | null, block: SpecBlock | undefined): boolean {
    if (!blockEl || !block) return false;
    if (block.type === 'table' || block.type === 'code' || block.type === 'htmlDiagram' || block.type === 'diagram') return true;
    if (block.type === 'blockquote' && blockEl.querySelector('.spec-alert')) return true;
    if (block.type === 'paragraph' && blockEl.querySelector('figure.spec-image-figure')) return true;
    return false;
  }

  function armDeleteBlock(
    targetBlock: SpecBlock,
    blocks: SpecBlock[],
    targetIdx: number,
    ownerBlockStartLine: number
  ): boolean {
    const targetEl = docEl.querySelector(`[data-block-id="${CSS.escape(targetBlock.id)}"]`) as HTMLElement | null;
    if (!targetEl) return false;
    const range =
      targetBlock.type === 'table'
        ? getTableLineRange(blocks, targetIdx)
        : { startLine: targetBlock.startLine, endLine: targetBlock.endLine };
    const label = armDeleteLabel(targetBlock, targetEl);
    clearArmedDelete();
    targetEl.classList.add('sb-block-delete-armed');
    const pill = document.createElement('span');
    pill.className = 'sb-delete-arm-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.textContent = `Press Delete again to delete ${label}`;
    targetEl.appendChild(pill);
    armedDeleteBlock = {
      blockId: targetBlock.id,
      startLine: range.startLine,
      endLine: range.endLine,
      kind: targetBlock.type === 'table' ? 'table' : 'code',
      ownerBlockStartLine,
    };
    dirtyStatusEl.textContent = `${label.charAt(0).toUpperCase()}${label.slice(1)} highlighted. Press Delete again to delete.`;
    targetEl.scrollIntoView?.({ block: 'nearest' });
    return true;
  }

  function executeArmedDelete() {
    const armed = armedDeleteBlock;
    clearArmedDelete();
    if (!armed) return;
    if (session.activeEditor) {
      const editorToClose = session.activeEditor;
      session.activeEditor = null;
      session.editingBlockId = null;
      session.activeEditorDirty = false;
      setEditingToolbar(false);
      if (editorToClose.handle.detach) editorToClose.handle.detach();
      else editorToClose.handle.cancel();
    }
    deleteRange(armed.startLine, armed.endLine);
    const refreshedBlocks = getParsedBlocks(session.currentText);
    const ownerIdx = refreshedBlocks.findIndex((b) => b.startLine === armed.ownerBlockStartLine);
    const ownerBlock = ownerIdx >= 0 ? refreshedBlocks[ownerIdx] : null;
    const ownerEl = ownerBlock
      ? (docEl.querySelector(`[data-block-id="${CSS.escape(ownerBlock.id)}"]`) as HTMLElement | null)
      : null;
    if (ownerBlock && ownerEl && isRichTextBlockType(ownerBlock.type)) {
      openBlockEditor(ownerEl, refreshedBlocks, ownerIdx, undefined, undefined, 'end');
    }
  }

  function isEditableBlockEmpty(blockEl: HTMLElement): boolean {
    const editable = (blockEl.querySelector('.sb-seamless-editable') as HTMLElement | null) ?? blockEl;
    const clone = editable.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.sb-collapse-btn, [contenteditable="false"]').forEach((el) => el.remove());
    return (clone.textContent ?? '').replace(/\u00a0/g, '').trim() === '' && !clone.querySelector('img');
  }

  function isMergeableTextBlockEl(blockEl: HTMLElement | null, block: SpecBlock | undefined): boolean {
    if (!blockEl || !block || !isRichTextBlockType(block.type)) return false;
    if (block.type === 'blockquote' && blockEl.querySelector('.spec-alert')) return false;
    if (block.type === 'paragraph' && blockEl.querySelector('figure.spec-image-figure')) return false;
    return true;
  }

  function handleEdgeDelete(
    blockEl: HTMLElement,
    liveStartLine: number,
    liveEndLine: number,
    key: 'Backspace' | 'Delete'
  ): boolean {
    const blocks = getParsedBlocks(session.currentText);
    const curIdx = blocks.findIndex((b) => b.startLine === liveStartLine);
    const isEmpty = isEditableBlockEmpty(blockEl);

    if (isEmpty) {
      const nextBlockIdx =
        curIdx >= 0 ? curIdx + 1 : blocks.findIndex((b) => b.startLine > liveEndLine);
      const nextBlock = nextBlockIdx >= 0 ? blocks[nextBlockIdx] : undefined;
      const nextBlockEl = nextBlock
        ? (docEl.querySelector(`[data-block-id="${CSS.escape(nextBlock.id)}"]`) as HTMLElement | null)
        : null;
      if (key === 'Delete' && nextBlock && isArmableDeleteBlock(nextBlockEl, nextBlock)) {
        return armDeleteBlock(nextBlock, blocks, nextBlockIdx, liveStartLine);
      }

      let prevBlock: SpecBlock | undefined;
      if (key === 'Backspace') {
        if (curIdx > 0) prevBlock = blocks[curIdx - 1];
        else {
          for (let j = blocks.length - 1; j >= 0; j--) {
            if (blocks[j].endLine < liveStartLine) {
              prevBlock = blocks[j];
              break;
            }
          }
        }
      }
      const targetNeighbor = key === 'Delete' ? nextBlock : prevBlock;
      if (!targetNeighbor) return false;

      if (session.activeEditor) {
        const editorToClose = session.activeEditor;
        session.activeEditor = null;
        session.editingBlockId = null;
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        if (editorToClose.handle.detach) editorToClose.handle.detach();
        else editorToClose.handle.cancel();
      }
      clearPendingLiveSync();
      const nextText = deleteBlockLines(session.currentText, liveStartLine, liveEndLine);
      applyDocumentMutation(nextText);
      recomputeDiffs();
      updateSaveUi();
      renderDocument();

      const refreshedBlocks = getParsedBlocks(session.currentText);
      const targetIdx =
        key === 'Backspace'
          ? refreshedBlocks.findIndex((b) => b.startLine === targetNeighbor.startLine)
          : refreshedBlocks.findIndex((b) => b.startLine >= liveStartLine);
      const refreshedTarget = targetIdx >= 0 ? refreshedBlocks[targetIdx] : null;
      const refreshedEl = refreshedTarget
        ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshedTarget.id)}"]`) as HTMLElement | null)
        : null;
      if (refreshedTarget && refreshedEl && isRichTextBlockType(refreshedTarget.type)) {
        openBlockEditor(
          refreshedEl,
          refreshedBlocks,
          targetIdx,
          undefined,
          undefined,
          key === 'Delete' ? 'start' : 'end'
        );
      }
      return true;
    }

    if (curIdx < 0) return false;
    const step = key === 'Delete' ? 1 : -1;
    let neighborIdx = curIdx + step;
    while (neighborIdx >= 0 && neighborIdx < blocks.length) {
      const candidate = blocks[neighborIdx];
      if (candidate.type !== 'htmlComment') break;
      const candidateEl = docEl.querySelector(`[data-block-id="${CSS.escape(candidate.id)}"]`) as HTMLElement | null;
      if (candidateEl) break;
      neighborIdx += step;
    }
    const neighbor = blocks[neighborIdx];
    if (!neighbor) return false;

    const neighborEl = docEl.querySelector(`[data-block-id="${CSS.escape(neighbor.id)}"]`) as HTMLElement | null;
    if (neighborEl?.classList.contains('sb-section-hidden')) {
      return false;
    }
    if (key === 'Delete' && neighbor.type === 'thematicBreak') {
      if (session.activeEditor) {
        session.activeEditor.handle.commit();
      }
      const freshBlocks = getParsedBlocks(session.currentText);
      const freshOwnerIdx = freshBlocks.findIndex((b) => b.startLine === liveStartLine);
      const freshHr = freshOwnerIdx >= 0 ? freshBlocks[freshOwnerIdx + 1] : undefined;
      if (!freshHr || freshHr.type !== 'thematicBreak') return false;
      deleteRange(freshHr.startLine, freshHr.endLine);
      const refreshedBlocks = getParsedBlocks(session.currentText);
      const ownerIdx = refreshedBlocks.findIndex((b) => b.startLine === liveStartLine);
      const ownerBlock = ownerIdx >= 0 ? refreshedBlocks[ownerIdx] : null;
      const ownerEl = ownerBlock
        ? (docEl.querySelector(`[data-block-id="${CSS.escape(ownerBlock.id)}"]`) as HTMLElement | null)
        : null;
      if (ownerBlock && ownerEl && isRichTextBlockType(ownerBlock.type)) {
        openBlockEditor(ownerEl, refreshedBlocks, ownerIdx, undefined, undefined, 'end');
      }
      return true;
    }

    if (key === 'Delete' && isArmableDeleteBlock(neighborEl, neighbor)) {
      return armDeleteBlock(neighbor, blocks, neighborIdx, liveStartLine);
    }

    const firstIdx = key === 'Delete' ? curIdx : neighborIdx;
    const secondIdx = key === 'Delete' ? neighborIdx : curIdx;
    const firstBlock = blocks[firstIdx];
    const secondBlock = blocks[secondIdx];
    const preFirstEl = docEl.querySelector(`[data-block-id="${CSS.escape(firstBlock.id)}"]`) as HTMLElement | null;
    const preSecondEl = docEl.querySelector(`[data-block-id="${CSS.escape(secondBlock.id)}"]`) as HTMLElement | null;
    if (!isMergeableTextBlockEl(preFirstEl, firstBlock) || !isMergeableTextBlockEl(preSecondEl, secondBlock)) {
      return false;
    }

    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }

    const freshBlocks = getParsedBlocks(session.currentText);
    const freshFirstIdx = freshBlocks.findIndex((b) => b.startLine === firstBlock.startLine);
    const freshSecondIdx = freshFirstIdx >= 0 ? freshFirstIdx + 1 : -1;
    const freshFirst = freshFirstIdx >= 0 ? freshBlocks[freshFirstIdx] : undefined;
    const freshSecond = freshSecondIdx >= 0 ? freshBlocks[freshSecondIdx] : undefined;
    if (!freshFirst || !freshSecond) return false;

    const firstEl = docEl.querySelector(`[data-block-id="${CSS.escape(freshFirst.id)}"]`) as HTMLElement | null;
    const secondEl = docEl.querySelector(`[data-block-id="${CSS.escape(freshSecond.id)}"]`) as HTMLElement | null;
    if (!isMergeableTextBlockEl(firstEl, freshFirst) || !isMergeableTextBlockEl(secondEl, freshSecond)) {
      return false;
    }
    const firstRoot = getEditableContentRoot(firstEl!, freshFirst.type);
    const secondRoot = getEditableContentRoot(secondEl!, freshSecond.type);
    if (!firstRoot || !secondRoot) return false;

    const boundaryRange = document.createRange();
    boundaryRange.setStart(firstRoot, firstRoot.childNodes.length);
    boundaryRange.setEnd(secondRoot, 0);

    const startBoundary = extractBoundaryEdit(firstEl!, freshFirst, freshFirstIdx, boundaryRange, 'start');
    const endBoundary = extractBoundaryEdit(secondEl!, freshSecond, freshSecondIdx, boundaryRange, 'end');
    const result = replaceCrossBlockSelection(session.currentText, freshBlocks, startBoundary, endBoundary, '');

    clearPendingLiveSync();
    applyDocumentMutation(result.text);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();

    if (result.openCaret) {
      const mergedBlocks = getParsedBlocks(session.currentText);
      const mergedIdx = mergedBlocks.findIndex((b) => b.startLine === result.openCaret!.blockStartLine);
      const mergedBlock = mergedIdx >= 0 ? mergedBlocks[mergedIdx] : null;
      const mergedEl = mergedBlock
        ? (docEl.querySelector(`[data-block-id="${CSS.escape(mergedBlock.id)}"]`) as HTMLElement | null)
        : null;
      if (mergedBlock && mergedEl && isRichTextBlockType(mergedBlock.type)) {
        openBlockEditor(mergedEl, mergedBlocks, mergedIdx);
        const editable = mergedEl.querySelector('.sb-seamless-editable') as HTMLElement | null;
        if (editable) {
          setSelectionByTextOffsets(editable, result.openCaret.charOffset, result.openCaret.charOffset);
        }
      }
    }
    return true;
  }

  async function openBlockEditor(
    blockEl: HTMLElement,
    blocks: SpecBlock[],
    blockIdx: number,
    tableRange?: { startLine: number; endLine: number },
    initialCell?: { row: number; col: number; x?: number; y?: number },
    initialCaret?: 'start' | 'end',
    toolbarHostOverride?: HTMLElement,
    isSpotlight = false,
    initialPoint?: { x: number; y: number }
  ) {
    const block = blocks[blockIdx];
    if (session.compareSession?.isCommitCompare) return;
    if (session.activeEditor?.el === blockEl) return;
    const loadSeq = activeLoadSeq;
    if (block.type === 'table') {
      const { mountTableEditor } = tableEditorMod ?? (await loadTableEditor());
      if (loadSeq !== activeLoadSeq || !blockEl.isConnected || session.compareSession?.isCommitCompare || session.activeEditor?.el === blockEl) {
        return;
      }
      clearArmedDelete();
      closeActiveTableViewMenu?.();
      closeOrCommitActiveEditor();
      blockEl.querySelectorAll('.sb-cv-auto-text').forEach((el) => el.classList.remove('sb-cv-auto-text'));
      session.editingBlockId = block.id;
      session.activeEditorDirty = false;
      setEditingToolbar(true);
      const spotlightWidth = isSpotlight
        ? Math.max(320, Math.floor((blockEl.clientWidth || docEl.clientWidth || 760) - 48))
        : undefined;
      const hasExplicitWidths = hasExplicitTableWidths(blocks, blockIdx);
      let resetWidthsInEditor = false;
      const initialWidths = resolveTableDisplayWidths(
        blocks,
        blockIdx,
        spotlightWidth,
        blockEl.parentElement ?? docEl
      );
      blockEl.querySelectorAll<HTMLElement>('.sb-cell-sticky-inner').forEach((inner) => {
        const parent = inner.parentElement;
        if (!parent) return;
        while (inner.firstChild) parent.insertBefore(inner.firstChild, inner);
        inner.remove();
      });
      const tableOrdinal = blocks.slice(0, blockIdx).filter((b) => b.type === 'table').length;
      const resolveLiveTableByOrdinal = () => {
        const liveBlocks = getParsedBlocks(session.currentText);
        let seen = 0;
        const liveIdx = liveBlocks.findIndex((b) => b.type === 'table' && seen++ === tableOrdinal);
        return liveIdx >= 0 ? { liveBlocks, liveIdx } : null;
      };
      const handle = mountTableEditor(
        blockEl,
        block,
        {
          toolbarHost: toolbarHostOverride ?? editHostEl,
          onDirtyChange: (dirty) => {
            session.activeEditorDirty = dirty;
            updateSaveUi();
          },
          onSave: (md, colWidths, freezeConfig) => {
            session.activeEditorDirty = false;
            setEditingToolbar(false);
            saveTableReplacement(blocks, blockIdx, md, freezeConfig, colWidths);
            if (resetWidthsInEditor && !colWidths?.length) {
              const afterBlocks = getParsedBlocks(session.currentText);
              const tableOrd = blocks.slice(0, blockIdx).filter((b) => b.type === 'table').length;
              let seen = 0;
              const afterIdx = afterBlocks.findIndex((b) => b.type === 'table' && seen++ === tableOrd);
              if (afterIdx >= 0 && stripLegacyTableWidthsConfig(afterBlocks, afterIdx)) {
                recomputeDiffs();
                updateSaveUi();
                renderDocument();
              }
            }
          },
          onCancel: () => {
            const hadUnrestoredWrap = Boolean(blockEl.querySelector(':scope > .sb-table-editor'));
            if (!session.activeEditorDirty && handle?.detach) {
              handle.detach();
            }
            session.editingBlockId = null;
            session.activeEditor = null;
            session.activeEditorDirty = false;
            setEditingToolbar(false);
            updateSaveUi();
            if (resetWidthsInEditor) {
              const stripped = stripLegacyTableWidthsConfig(blocks, blockIdx);
              if (stripped) {
                recomputeDiffs();
                updateSaveUi();
              }
              renderDocument();
              if (activeSpotlight?.handle.isOpen()) {
                refreshActiveSpotlight();
              }
            } else if (hadUnrestoredWrap && blockEl.querySelector(':scope > .sb-table-editor')) {
              renderDocument();
            }
          },
          onCopyTsv: (tsv, label) => void adapter.copyToClipboard(tsv, label),
          ...(!isSpotlight
            ? {
                canMoveUp: () => {
                  const found = resolveLiveTableByOrdinal();
                  return found ? getSectionMoveTargets(found.liveBlocks, found.liveIdx).upAfterLine !== null : false;
                },
                canMoveDown: () => {
                  const found = resolveLiveTableByOrdinal();
                  return found ? getSectionMoveTargets(found.liveBlocks, found.liveIdx).downAfterLine !== null : false;
                },
                onMoveUp: () => {
                  const found = resolveLiveTableByOrdinal();
                  if (!found) return;
                  const range = getSectionLineRange(found.liveBlocks, found.liveIdx);
                  const targets = getSectionMoveTargets(found.liveBlocks, found.liveIdx);
                  if (targets.upAfterLine !== null) {
                    moveRangeAfter(range.startLine, range.endLine, targets.upAfterLine);
                  }
                },
                onMoveDown: () => {
                  const found = resolveLiveTableByOrdinal();
                  if (!found) return;
                  const range = getSectionLineRange(found.liveBlocks, found.liveIdx);
                  const targets = getSectionMoveTargets(found.liveBlocks, found.liveIdx);
                  if (targets.downAfterLine !== null) {
                    moveRangeAfter(range.startLine, range.endLine, targets.downAfterLine);
                  }
                },
              }
            : {}),
          onDelete: () => {
            session.editingBlockId = null;
            session.activeEditor = null;
            session.activeEditorDirty = false;
            setEditingToolbar(false);
            const r = tableRange ?? getTableLineRange(blocks, blockIdx);
            void deleteRange(r.startLine, r.endLine);
          },
          onWidthsChange: (nextWidths) => {
            resetWidthsInEditor = false;
            saveTableColumnWidths(blocks, blockIdx, nextWidths);
          },
          onResetWidths: () => {
            resetWidthsInEditor = true;
            clearTableColumnWidths(blocks, blockIdx);
          },
          onPasteImage: savePastedImageToMarkdown,
          onPasteWarning: (msg) => flashStatus(msg),
          onContentRendered: (container) => enhanceInlineImages(container),
        },
        initialCell,
        initialWidths,
        { hasExplicitWidths }
      );
      session.activeEditor = { el: blockEl, handle };
      commentsController.refreshBodyHighlights();
      updateSaveUi();
      return;
    }

    const { mountVisualBlockEditor, stripSlashQueryAtCaret, isCalloutTrailingLineEmpty } =
      blockEditorMod ?? (await loadBlockEditor());
    if (loadSeq !== activeLoadSeq || !blockEl.isConnected || session.compareSession?.isCommitCompare || session.activeEditor?.el === blockEl) {
      return;
    }
    clearArmedDelete();
    closeActiveTableViewMenu?.();
    if (session.activeEditor) {
      if (!closeActiveEditorInPlaceIfClean()) {
        session.activeEditor.handle.commit();
      }
    }
    blockEl.querySelectorAll('.sb-cv-auto-text').forEach((el) => el.classList.remove('sb-cv-auto-text'));
    session.editingBlockId = block.id;
    session.activeEditorDirty = false;
    setEditingToolbar(true);

    const isCalloutBlock = block.type === 'blockquote' && Boolean(blockEl.querySelector('.spec-alert'));
    const preEditText = session.currentText;
    let liveStartLine = block.startLine;
    let liveEndLine = block.endLine;
    const syncLiveRange = (md: string, historyMeta?: HistoryPushOptions) => {
      const nextText = spliceBlockLines(session.currentText, liveStartLine, liveEndLine, md);
      liveEndLine = liveStartLine + md.replace(/\r\n/g, '\n').split('\n').length - 1;
      if (nextText !== session.currentText) {
        applyDocumentMutation(nextText, historyMeta);
        pendingLiveDiffSync = true;
        pendingLiveSaveUiSync = true;
        updateSaveUi({ deferHostSync: true });
        if (liveSyncTimer !== null) clearTimeout(liveSyncTimer);
        liveSyncTimer = setTimeout(flushPendingLiveSync, 300);
      }
    };

    const handle: EditorHandle = mountVisualBlockEditor(blockEl, block, {
      toolbarHost: editHostEl,
      initialCaret,
      initialPoint,
      onSlashCommand: isCalloutBlock
        ? {
            onOpen: (query) => {
              actionBarAnchor = {
                blockId: block.id,
                afterLine: block.endLine,
                target: { kind: 'block', line: block.startLine },
              };
              activeCalloutSlashCleanup = () => {
                stripSlashQueryAtCaret(blockEl);
                const startLine = block.startLine;
                session.activeEditor?.handle.commit();
                const refreshed = getParsedBlocks(session.currentText).find((b) => b.startLine === startLine);
                if (refreshed) actionBarAnchor.afterLine = refreshed.endLine;
              };
              actionBar.openInsertMenu(blockEl);
              actionBar.setMenuFilter(query);
            },
            onFilter: (query) => {
              actionBar.setMenuFilter(query);
            },
            onKeyDown: (e) => {
              if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
                return actionBar.focusMenu();
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                return actionBar.pickFirstMenuItem();
              }
              return false;
            },
            onClose: () => {
              activeCalloutSlashCleanup = null;
              if (actionBar.getMode() === 'insert') actionBar.close();
            },
          }
        : undefined,
      onContentChange: syncLiveRange,
      onSplitParagraph: (beforeMd, afterMd, options) => {
        if (!session.activePath) return false;
        const eol = session.currentText.includes('\r\n') ? '\r\n' : '\n';
        const editorToClose = session.activeEditor;
        session.activeEditor = null;
        session.editingBlockId = null;
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        editorToClose?.handle.detach?.();

        if (!beforeMd && !afterMd) {
          clearPendingLiveSync();
          const nextText = deleteBlockLines(session.currentText, liveStartLine, liveEndLine);
          applyDocumentMutation(nextText);
          recomputeDiffs();
          updateSaveUi();
          renderDocument();
          const refreshedBlocks = getParsedBlocks(session.currentText);
          const prevIdx = refreshedBlocks.reduce(
            (best, b, idx) => (b.endLine < liveStartLine ? idx : best),
            -1
          );
          const prevBlock = prevIdx >= 0 ? refreshedBlocks[prevIdx] : null;
          const prevEl = prevBlock
            ? (docEl.querySelector(`[data-block-id="${CSS.escape(prevBlock.id)}"]`) as HTMLElement | null)
            : null;
          openInsertDraft(prevBlock?.endLine ?? 0, prevEl);
          return true;
        }

        if (!beforeMd && afterMd) {
          clearPendingLiveSync();
          const nextText = spliceBlockLines(session.currentText, liveStartLine, liveEndLine, afterMd);
          applyDocumentMutation(nextText);
          recomputeDiffs();
          updateSaveUi();
          renderDocument();
          const refreshedBlocks = getParsedBlocks(session.currentText);
          if (options?.insertBlankBetween) {
            const prevIdx = refreshedBlocks.reduce(
              (best, b, idx) => (b.endLine < liveStartLine ? idx : best),
              -1
            );
            const prevBlock = prevIdx >= 0 ? refreshedBlocks[prevIdx] : null;
            const prevEl = prevBlock
              ? (docEl.querySelector(`[data-block-id="${CSS.escape(prevBlock.id)}"]`) as HTMLElement | null)
              : null;
            openInsertDraft(prevBlock?.endLine ?? 0, prevEl);
            return true;
          }
          const targetIdx = refreshedBlocks.findIndex((b) => b.startLine === liveStartLine);
          const targetBlock = targetIdx >= 0 ? refreshedBlocks[targetIdx] : null;
          const targetEl = targetBlock
            ? (docEl.querySelector(`[data-block-id="${CSS.escape(targetBlock.id)}"]`) as HTMLElement | null)
            : null;
          if (targetBlock && targetEl) {
            openBlockEditor(targetEl, refreshedBlocks, targetIdx, undefined, undefined, 'start');
          }
          return true;
        }

        const beforeLines = beforeMd.replace(/\r\n/g, '\n').split('\n');
        const replacement = afterMd
          ? `${beforeMd}${eol}${eol}${options?.insertBlankBetween ? eol : ''}${afterMd}`
          : block.type === 'list'
            ? `${beforeMd}${eol}`
            : beforeMd;
        clearPendingLiveSync();
        const nextText = spliceBlockLines(session.currentText, liveStartLine, liveEndLine, replacement);
        applyDocumentMutation(nextText);
        recomputeDiffs();
        updateSaveUi();
        renderDocument();

        const refreshedBlocks = getParsedBlocks(session.currentText);
        if (!afterMd || options?.insertBlankBetween) {
          const firstIdx = refreshedBlocks.findIndex((b) => b.startLine === liveStartLine);
          const firstBlock = firstIdx >= 0 ? refreshedBlocks[firstIdx] : null;
          const firstEl = firstBlock
            ? (docEl.querySelector(`[data-block-id="${CSS.escape(firstBlock.id)}"]`) as HTMLElement | null)
            : null;
          if (firstBlock && firstEl) {
            openInsertDraft(firstBlock.endLine, firstEl);
          }
          return true;
        }

        const secondStartLine = liveStartLine + beforeLines.length + 1;
        const secondIdx = refreshedBlocks.findIndex((b) => b.startLine === secondStartLine);
        const secondBlock = secondIdx >= 0 ? refreshedBlocks[secondIdx] : null;
        const secondEl = secondBlock
          ? (docEl.querySelector(`[data-block-id="${CSS.escape(secondBlock.id)}"]`) as HTMLElement | null)
          : null;
        if (secondBlock && secondEl) {
          openBlockEditor(secondEl, refreshedBlocks, secondIdx, undefined, undefined, 'start');
        }
        return true;
      },
      onLiveBlockConvert: (convertedMd, trigger) => {
        if (!session.activePath) return false;
        clearPendingLiveSync();
        const nextText = spliceBlockLines(session.currentText, liveStartLine, liveEndLine, convertedMd);
        const editorToClose = session.activeEditor;
        session.activeEditor = null;
        session.editingBlockId = null;
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        editorToClose?.handle.detach?.();
        applyDocumentMutation(nextText);
        recomputeDiffs();
        updateSaveUi();
        renderDocument();

        const refreshedBlocks = getParsedBlocks(session.currentText);
        const targetIdx = refreshedBlocks.findIndex((b) => b.startLine === liveStartLine);
        const targetBlock = targetIdx >= 0 ? refreshedBlocks[targetIdx] : null;
        const targetEl = targetBlock
          ? (docEl.querySelector(`[data-block-id="${CSS.escape(targetBlock.id)}"]`) as HTMLElement | null)
          : null;
        if (targetBlock && targetEl) {
          if (trigger.kind === 'thematicBreak') {
            openInsertDraft(targetBlock.endLine, targetEl);
          } else {
            openBlockEditor(targetEl, refreshedBlocks, targetIdx, undefined, undefined, 'end');
          }
        }
        return true;
      },
      onPasteMarkdown: (beforeMd, pastedMd, afterMd) => {
        if (!session.activePath) return false;
        clearPendingLiveSync();
        const parts: string[] = [];
        if (beforeMd.trim()) parts.push(beforeMd.trimEnd());
        parts.push(pastedMd.trim());
        if (afterMd.trim()) parts.push(afterMd.trimStart());
        const combinedMd = parts.join('\n\n');
        const nextText = spliceBlockLines(session.currentText, liveStartLine, liveEndLine, combinedMd);
        const editorToClose = session.activeEditor;
        session.activeEditor = null;
        session.editingBlockId = null;
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        editorToClose?.handle.detach?.();
        applyDocumentMutation(nextText);
        recomputeDiffs();
        updateSaveUi();
        renderDocument();
        return true;
      },
      onPasteImage: savePastedImageToMarkdown,
      onPasteWarning: (msg) => flashStatus(msg),
      onEnterAtEnd: () => {
        if (block.type === 'blockquote') {
          if (!isCalloutTrailingLineEmpty(blockEl)) return false;
          const startLine = block.startLine;
          session.activeEditor?.handle.commit();
          const refreshed = getParsedBlocks(session.currentText).find((b) => b.startLine === startLine);
          const refreshedEl = refreshed
            ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshed.id)}"]`) as HTMLElement | null)
            : null;
          openInsertDraft(refreshed?.endLine ?? block.endLine, refreshedEl);
          return true;
        }
        if (block.type !== 'heading') return false;
        const startLine = block.startLine;
        session.activeEditor?.handle.commit();
        const refreshed = getParsedBlocks(session.currentText).find((b) => b.startLine === startLine);
        const refreshedEl = refreshed
          ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshed.id)}"]`) as HTMLElement | null)
          : null;
        openInsertDraft(refreshed?.endLine ?? liveEndLine, refreshedEl);
        return true;
      },
      onNavigate: (dir) => {
        const step = dir === 'next' ? 1 : -1;
        let scanIdx = blockIdx + step;
        while (scanIdx >= 0 && scanIdx < blocks.length) {
          const candEl = docEl.querySelector(`[data-block-id="${CSS.escape(blocks[scanIdx].id)}"]`) as HTMLElement | null;
          if (!candEl?.classList.contains('sb-section-hidden')) break;
          scanIdx += step;
        }
        const directNeighbor = scanIdx >= 0 && scanIdx < blocks.length ? blocks[scanIdx] : undefined;
        // No visible block at all in that direction: leave the key to the browser.
        if (!directNeighbor) return false;
        const neighbor = findAdjacentTextBlock(blocks, scanIdx - step, dir);
        const lineCount = () => session.currentText.split(/\r?\n/).length;
        const before = lineCount();
        // Commit keeps the change in the dirty buffer only; nothing is written to disk.
        if (!closeActiveEditorInPlaceIfClean()) {
          handle.commit();
        }
        // Neighbor is a table/diagram/etc: editing just ends and nothing is selected.
        if (!neighbor) return true;
        // Blocks after the edited one shift by the number of lines the edit added or removed.
        const startLine = neighbor.block.startLine + (dir === 'next' ? lineCount() - before : 0);
        const refreshedBlocks = getParsedBlocks(session.currentText);
        const refreshedIdx = refreshedBlocks.findIndex((b) => b.startLine === startLine);
        const refreshed = refreshedIdx >= 0 ? refreshedBlocks[refreshedIdx] : null;
        const refreshedEl = refreshed
          ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshed.id)}"]`) as HTMLElement | null)
          : null;
        if (refreshed && refreshedEl && !refreshedEl.classList.contains('sb-section-hidden')) {
          openBlockEditor(refreshedEl, refreshedBlocks, refreshedIdx, undefined, undefined, dir === 'next' ? 'start' : 'end');
          refreshedEl.scrollIntoView({ block: 'nearest' });
        }
        return true;
      },
      onEdgeDelete: (key) => handleEdgeDelete(blockEl, liveStartLine, liveEndLine, key),
      onExtendSelection: (dir) => extendSelectionFromActiveEditor(dir),
      onDirtyChange: (dirty) => {
        session.activeEditorDirty = dirty;
        updateSaveUi();
      },
      onSave: (md) => {
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        saveBlockReplacement({ ...block, startLine: liveStartLine, endLine: liveEndLine }, md);
      },
      onCancel: () => {
        clearPendingLiveSync();
        session.editingBlockId = null;
        session.activeEditor = null;
        session.activeEditorDirty = false;
        setEditingToolbar(false);
        delete blockEl.dataset.reuseKey;
        if (session.currentText !== preEditText) {
          applyDocumentMutation(preEditText);
          recomputeDiffs();
        }
        updateSaveUi();
        renderDocument();
      },
    });
    session.activeEditor = { el: blockEl, handle };
    commentsController.refreshBodyHighlights();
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
    applyDetailsCollapse(blockEls);
    scheduleStickyUpdate();
    scheduleViewStateSave();
    requestAnimationFrame(() => diffOverview.refresh());
  }

  /**
   * Accordions written as `<details>`: hides the blocks inside closed ones (on top of heading
   * collapse) and indents the blocks inside open ones (`--sb-details-depth`).
   */
  function applyDetailsCollapse(blockEls: HTMLElement[]) {
    const groups = blockEls
      .filter((el) => el.dataset.detailsEnd !== undefined)
      .map((el) => {
        const isOpen = isDetailsOpen(el);
        el.querySelector('.spec-details-toggle')?.setAttribute('aria-expanded', String(isOpen));
        return { el, from: Number(el.dataset.endLine), to: Number(el.dataset.detailsEnd), isOpen };
      });
    for (const el of blockEls) {
      const line = Number(el.dataset.startLine);
      const around = groups.filter((g) => line > g.from && line < g.to);
      if (around.some((g) => !g.isOpen)) el.classList.add('sb-section-hidden');
      if (around.length) el.style.setProperty('--sb-details-depth', String(around.length));
      else el.style.removeProperty('--sb-details-depth');
      el.classList.toggle('sb-details-inner', around.length > 0);
    }
  }

  /** Subtle outline around an open accordion while the pointer is over it. */
  function wireDetailsHoverOutline() {
    let outlined: HTMLElement | null = null;
    const clear = () => {
      outlined?.querySelector(':scope > .sb-details-outline')?.remove();
      outlined = null;
    };
    docEl.addEventListener('mouseover', (e) => {
      const blockEl = (e.target as HTMLElement).closest('#sb-doc > .sb-block') as HTMLElement | null;
      if (!blockEl) return clear();
      const line = Number(blockEl.dataset.startLine);
      // Innermost open accordion that holds (or is) this block.
      const toggles = Array.from(docEl.querySelectorAll<HTMLElement>(':scope > .sb-block[data-details-end]')).filter(
        (d) => isDetailsOpen(d) && (d === blockEl || (line > Number(d.dataset.endLine) && line < Number(d.dataset.detailsEnd)))
      );
      const group = toggles[toggles.length - 1] ?? null;
      if (group === outlined) return;
      clear();
      if (!group) return;
      const end = Number(group.dataset.detailsEnd);
      const inner = Array.from(docEl.querySelectorAll<HTMLElement>(':scope > .sb-block:not(.sb-section-hidden)')).filter(
        (el) => Number(el.dataset.startLine) > Number(group.dataset.endLine) && Number(el.dataset.startLine) < end
      );
      const last = inner[inner.length - 1] ?? group;
      const outline = document.createElement('div');
      outline.className = 'sb-details-outline';
      outline.style.height = `${last.getBoundingClientRect().bottom - group.getBoundingClientRect().top}px`;
      group.appendChild(outline);
      outlined = group;
    });
    docEl.addEventListener('mouseleave', clear);
  }

  /** Renames an accordion in place: its `<summary>` line is rewritten on Enter or blur; Escape cancels. */
  function editDetailsSummary(toggle: HTMLElement, block: SpecBlock) {
    const before = block.summary ?? '';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'spec-details-rename';
    input.value = before;
    input.setAttribute('aria-label', 'Accordion title');
    toggle.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      const next = input.value.replace(/\s+/g, ' ').trim();
      if (!save || !next || next === before) {
        input.replaceWith(toggle);
        return;
      }
      const lines = session.currentText.split(/\r?\n/);
      const eol = session.currentText.includes('\r\n') ? '\r\n' : '\n';
      const last = Math.min(lines.length, block.detailsEndLine ?? lines.length);
      const summaryIdx = lines.findIndex((l, i) => i >= block.startLine - 1 && i < last && /<summary[^>]*>[\s\S]*?<\/summary>/i.test(l));
      if (summaryIdx >= 0) {
        lines[summaryIdx] = lines[summaryIdx].replace(
          /(<summary[^>]*>)[\s\S]*?(<\/summary>)/i,
          (_m, open, close) => `${open}${escapeHtml(next)}${close}`
        );
      } else {
        lines.splice(block.startLine, 0, `<summary>${escapeHtml(next)}</summary>`); // none yet: add under <details>
      }
      applyDocumentMutation(lines.join(eol));
      recomputeDiffs();
      updateSaveUi();
      renderDocument();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('blur', () => finish(true));
  }

  function isDetailsOpen(el: HTMLElement): boolean {
    return (el.dataset.detailsStartsOpen === 'true') !== toggledDetails.has(el.dataset.blockId || '');
  }

  /** Opens collapsed headings and any `<details>` around a block so it can be shown. */
  function revealBlock(el: HTMLElement) {
    collapsedHeadings.clear();
    const line = Number(el.dataset.startLine);
    docEl.querySelectorAll<HTMLElement>('.sb-block[data-details-end]').forEach((d) => {
      const inside = line > Number(d.dataset.endLine) && line < Number(d.dataset.detailsEnd);
      if (!inside || isDetailsOpen(d)) return;
      const id = d.dataset.blockId || '';
      if (toggledDetails.has(id)) toggledDetails.delete(id);
      else toggledDetails.add(id);
    });
    applyHeadingCollapse();
  }

  function wireDiffActions(wrapper: HTMLElement, entry: BlockDiffEntry) {
    wrapper.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn) return;
      const blockAct = btn.dataset.diffAct;
      const rowAct = btn.dataset.diffRowAct;
      if (blockAct === 'accept') {
        e.stopPropagation();
        acceptDiffEntry(entry.id);
        recomputeDiffs();
        renderDocument();
      } else if (blockAct === 'reject' && session.compareSession) {
        e.stopPropagation();
        restoreFromOldVersion(rejectBlockDiff(session.compareSession.baseText, session.currentText, entry.id));
      } else if (blockAct === 'reject') {
        e.stopPropagation();
        if (session.isDirty) {
          // Warn user via status indicator on unsaved local edits before reverting
          saveStatusEl.textContent = 'Reverted';
        }
        applyDocumentMutation(rejectBlockDiff(session.lastReviewedText, session.currentText, entry.id));
        recomputeDiffs();
        saveRevertedText();
      } else if (rowAct === 'accept' || rowAct === 'reject') {
        e.stopPropagation();
        const rowIndex = Number(btn.dataset.diffRow);
        if (rowAct === 'accept') {
          if (session.compareSession) {
            session.compareSession.baseText = acceptTableRowDiff(session.compareSession.baseText, session.currentText, entry.id, rowIndex);
          } else {
            session.lastReviewedText = acceptTableRowDiff(session.lastReviewedText, session.currentText, entry.id, rowIndex);
          }
          recomputeDiffs();
          renderDocument();
        } else if (session.compareSession) {
          restoreFromOldVersion(rejectTableRowDiff(session.compareSession.baseText, session.currentText, entry.id, rowIndex));
        } else {
          applyDocumentMutation(rejectTableRowDiff(session.lastReviewedText, session.currentText, entry.id, rowIndex));
          recomputeDiffs();
          saveRevertedText();
        }
      }
    });
  }

  function collectVisibleBlockRects(root: HTMLElement): BlockRect[] {
    const out: BlockRect[] = [];
    const els = root.querySelectorAll('.sb-block[data-block-id]');
    for (const node of els) {
      const el = node as HTMLElement;
      if (el.classList.contains('sb-section-hidden')) continue;
      const id = el.dataset.blockId;
      if (!id) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height === 0 && rect.width === 0) continue;
      out.push({ id, top: rect.top, bottom: rect.bottom });
    }
    return out;
  }

  function moveElementPreservingState(
    parent: HTMLElement,
    node: HTMLElement,
    before: Node | null
  ): void {
    if ('moveBefore' in Element.prototype) {
      (parent as HTMLElement & { moveBefore(n: Node, ref: Node | null): void }).moveBefore(node, before);
    } else {
      parent.insertBefore(node, before);
    }
  }

  docEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const wrapper = target?.closest<HTMLElement>('.sb-block');
    if (!wrapper) return;
    const idxAttr = wrapper.dataset.blockIdx;
    if (idxAttr === undefined) return;
    const idx = Number(idxAttr);
    const block = session.renderedBlocks[idx];
    if (!block) return;
    if (block.type === 'thematicBreak' || block.type === 'htmlComment') return;
    if (block.type === 'table' || block.type === 'diagram' || block.type === 'htmlDiagram') return;
    if (wrapper.classList.contains('sb-diff-block')) return;
    if (wrapper.classList.contains('sb-wireframe-wrap')) return;
    if (suppressNextClickBlockId === block.id) {
      suppressNextClickBlockId = null;
      return;
    }
    if (
      target?.closest('.sb-collapse-btn') ||
      target?.closest('.sb-heading-copy-btn') ||
      target?.closest('.sb-left-tab') ||
      target?.closest('.sb-comment-body-badge') ||
      target?.closest('.sb-wireframe-actions') ||
      target?.closest('.spec-frontmatter-summary') ||
      target?.closest('a[data-spec-link="true"]') ||
      session.activeEditor?.el === wrapper
    ) {
      return;
    }
    if (window.getSelection()?.toString().trim()) return;
    openBlockEditor(wrapper, session.renderedBlocks, idx, undefined, undefined, undefined, undefined, false, {
      x: e.clientX,
      y: e.clientY,
    });
  });

  const isExternalFileDrag = (dt: DataTransfer | null): boolean => {
    if (!dt) return false;
    const types = Array.from(dt.types ?? []);
    if (types.includes('application/x-sb-new-table') || types.includes('application/x-sb-move-block')) {
      return false;
    }
    return types.includes('Files');
  };

  docEl.addEventListener('dragover', (e) => {
    if (isExternalFileDrag(e.dataTransfer)) {
      if (session.activePath && isMarkdownFile(session.activePath)) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        docEl.classList.add('sb-html-drop-active');
      }
      return;
    }
    const wrapper = (e.target as HTMLElement | null)?.closest<HTMLElement>('.sb-block');
    if (!wrapper) return;
    const types = e.dataTransfer?.types;
    if (types?.includes('application/x-sb-new-table') || types?.includes('application/x-sb-move-block')) {
      e.preventDefault();
      wrapper.classList.add('sb-drop-zone');
    }
  });

  docEl.addEventListener('dragleave', (e) => {
    if (e.target === docEl || !docEl.contains(e.relatedTarget as Node | null)) {
      docEl.classList.remove('sb-html-drop-active');
    }
    const wrapper = (e.target as HTMLElement | null)?.closest<HTMLElement>('.sb-block');
    if (!wrapper) return;
    wrapper.classList.remove('sb-drop-zone');
  });

  docEl.addEventListener('drop', (e) => {
    docEl.classList.remove('sb-html-drop-active');
    if (isExternalFileDrag(e.dataTransfer)) {
      const files = Array.from(e.dataTransfer?.files ?? []);
      const htmlFile = files.find(
        (f) => /\.html?$/i.test(f.name) || f.type === 'text/html'
      );
      if (htmlFile) {
        e.preventDefault();
        void htmlFile.text().then((content) => handleImportHtmlContent(content, htmlFile.name));
      }
      return;
    }
    const wrapper = (e.target as HTMLElement | null)?.closest<HTMLElement>('.sb-block');
    if (!wrapper) return;
    wrapper.classList.remove('sb-drop-zone');
    const idxAttr = wrapper.dataset.blockIdx;
    if (idxAttr === undefined) return;
    const block = session.renderedBlocks[Number(idxAttr)];
    if (!block) return;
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

  docEl.addEventListener('contextmenu', (e) => {
    const wrapper = (e.target as HTMLElement | null)?.closest<HTMLElement>('.sb-block');
    if (!wrapper) return;
    const idxAttr = wrapper.dataset.blockIdx;
    if (idxAttr === undefined) return;
    const block = session.renderedBlocks[Number(idxAttr)];
    if (block) pendingQuoteBlock = block;
  });

  function renderDocument() {
    try {
      renderDocumentCore();
    } finally {
      mainScrollbar.sync();
    }
  }

  function renderDocumentCore() {
    scheduleViewStateSave();
    clearReviewHover();
    queueMicrotask(paintReviewMarks);
    requestAnimationFrame(() => diffOverview.refresh());
    syncFocusModeClasses();
    if (suppressRender) return;
    if (activeCodeView) {
      activeCodeView.setText(session.currentText);
      return;
    }
    discardInsertDraft();
    clearArmedDelete();
    const seq = ++renderDocSeq;
    const sameFile = lastRenderedPath !== '' && lastRenderedPath === session.activePath;
    const prevScrollY = window.scrollY;
    const prevDocScrollTop = docEl.scrollTop;

    setFilepath(session.activePath || 'No file selected');

    if (session.activePath === HISTORY_VIEW_PATH) {
      releaseCurrentDiagramsForNavigation();
      renderAccessHistoryView();
      return;
    }
    if (session.activePath === SEARCH_VIEW_PATH) {
      releaseCurrentDiagramsForNavigation();
      renderSearchView();
      return;
    }
    if (session.activePath === BOARD_VIEW_PATH) {
      renderBoardView();
      return;
    }

    if (activeHistoryPage) {
      activeHistoryPage.destroy();
      activeHistoryPage = null;
    }
    destroySearchPage();

    if (!session.activePath) {
      releaseCurrentDiagramsForNavigation();
      docEl.style.minHeight = '';
      lastRenderedPath = '';
      conflictHostEl.innerHTML = '';
      hasRightPanelContent = false;
      activeOutlineHostEl = null;
      activeCommentsHostEl = null;
      openCommentsCount = 0;
      commentsController.clearHighlights();
      rightPanelEl.innerHTML = '';
      applyRightPanelLayout();
      if (activeHomePage) {
        activeHomePage.update(buildHomePageData());
      } else {
        activeHomePage = mountHomePage(docEl, buildHomePageData(), {
          onOpenBookmark: (bm, res) => openBookmark(bm, res),
          onOpenFile: (relPath, heading = null) => openLinkedPath(relPath, heading),
          onOpenHistory: () => openHistoryView(),
          onOpenBoard: openBoardView,
          onOpenSearch: (query) => openSearchView(query ? { query } : undefined),
          onSearchFolder: searchInFolder,
          onRenameBookmark: (id, name) => {
            updateBookmarkSettings((cur) => ({
              ...cur,
              bookmarks: renameBookmark(cur.bookmarks ?? [], id, name),
            }));
          },
          onRemoveBookmark: (id) => {
            updateBookmarkSettings((cur) => ({
              ...cur,
              bookmarks: removeBookmark(cur.bookmarks ?? [], id),
            }));
          },
          onMoveBookmark: (id, targetFolderId) => {
            updateBookmarkSettings((cur) => ({
              ...cur,
              bookmarks: moveBookmark(cur.bookmarks ?? [], id, targetFolderId, cur.bookmarkFolders ?? []),
            }));
          },
          onMoveFolder: (id, targetFolderId) => {
            updateBookmarkSettings((cur) => ({
              ...cur,
              bookmarkFolders: moveFolder(cur.bookmarkFolders ?? [], id, targetFolderId),
            }));
          },
        });
      }
      scheduleStickyUpdate();
      return;
    }

    if (activeHomePage) {
      activeHomePage.destroy();
      activeHomePage = null;
    }

    if (detectMergeConflict(session.currentText)) {
      if (sameFile) destroyAllDiagrams();
      else releaseCurrentDiagramsForNavigation();
      docEl.style.minHeight = '';
      hasRightPanelContent = false;
      activeOutlineHostEl = null;
      activeCommentsHostEl = null;
      openCommentsCount = 0;
      commentsController.clearHighlights();
      rightPanelEl.innerHTML = '';
      applyRightPanelLayout();
      conflictHostEl.innerHTML = `
        <div class="sb-conflict-banner">
          <span>Merge conflict markers detected. Resolve conflicts before editing.</span>
          <button class="sb-btn" id="sb-open-merge" type="button">Open in Merge Editor</button>
        </div>
      `;
      conflictHostEl.querySelector('#sb-open-merge')?.addEventListener('click', () => {
        void adapter.openMergeEditor(session.activePath);
      });
      docEl.innerHTML = `<pre class="spec-code">${escapeHtml(session.currentText)}</pre>`;
      if (sameFile) {
        if (prevScrollY > 0) window.scrollTo(0, prevScrollY);
        if (prevDocScrollTop > 0) docEl.scrollTop = prevDocScrollTop;
      }
      lastRenderedPath = session.activePath;
      scheduleStickyUpdate();
      return;
    }

    closeActiveMoveMenu();
    closeActiveTableViewMenu?.();
    conflictHostEl.innerHTML = '';

    if (session.isRawDocMode) {
      if (sameFile) destroyAllDiagrams();
      else releaseCurrentDiagramsForNavigation();
      docEl.style.minHeight = '';
      hasRightPanelContent = false;
      activeOutlineHostEl = null;
      activeCommentsHostEl = null;
      openCommentsCount = 0;
      commentsController.clearHighlights();
      rightPanelEl.innerHTML = '';
      applyRightPanelLayout();

      const formatLineCount = (text: string) => {
        const lineCount = text.length === 0 ? 1 : text.split('\n').length;
        return `${lineCount} ${lineCount === 1 ? 'line' : 'lines'}`;
      };

      // Reuse the mounted CodeMirror instance on same-file updates (e.g. Find & Replace) to preserve scroll/cursor.
      if (sameFile && activeRawMdView && docEl.querySelector('.sb-raw-doc-shell')) {
        activeRawMdView.setText(session.currentText);
        const metaEl = docEl.querySelector('.sb-raw-doc-meta');
        if (metaEl) metaEl.textContent = formatLineCount(session.currentText);
        lastRenderedPath = session.activePath;
        scheduleStickyUpdate();
        return;
      }

      destroyRawMdView();
      docEl.innerHTML = '';
      const rawShell = document.createElement('div');
      rawShell.className = 'sb-raw-doc-shell';

      const rawMeta = document.createElement('div');
      rawMeta.className = 'sb-raw-doc-meta';
      rawMeta.textContent = formatLineCount(session.currentText);

      const rawHost = document.createElement('div');
      rawHost.className = 'sb-code-file sb-raw-doc-code-file';
      rawShell.append(rawMeta, rawHost);
      docEl.appendChild(rawShell);

      const mountSeq = ++rawMdMountSeq;
      const mountPath = session.activePath;
      void import('./codeFileView.ts').then(({ mountCodeFileView }) => {
        if (mountSeq !== rawMdMountSeq || !session.isRawDocMode || session.activePath !== mountPath || !rawHost.isConnected) {
          return;
        }
        activeRawMdView = mountCodeFileView(rawHost, {
          text: session.currentText,
          ext: '.md',
          onChange: (text) => {
            rawMeta.textContent = formatLineCount(text);
            applyDocumentMutation(text);
            updateSaveUi();
            if (rawDiffTimer !== null) clearTimeout(rawDiffTimer);
            rawDiffTimer = setTimeout(() => {
              rawDiffTimer = null;
              recomputeDiffs();
            }, 250);
          },
          onSelect: (sel) => {
            if (!session.reviewMode || !session.activePath) return;
            const snippet = sel.text.trim();
            if (!snippet) return;
            openReviewComposerFor(
              {
                path: session.activePath,
                kind: 'text',
                startLine: sel.startLine + 1,
                endLine: sel.endLine + 1,
                snippet: sel.text,
              },
              sel.rect
            );
          },
        });
        if (sameFile) {
          if (prevScrollY > 0) window.scrollTo(0, prevScrollY);
          if (prevDocScrollTop > 0) docEl.scrollTop = prevDocScrollTop;
        }
      });

      lastRenderedPath = session.activePath;
      scheduleStickyUpdate();
      return;
    }

    if (activeRawMdView) {
      destroyRawMdView();
    }

    const docText = session.compareSession?.targetText ?? session.currentText;
    const blocks = getParsedBlocks(docText);
    headingCache.set(session.activePath, extractHeadingsFromMarkdown(session.activePath, docText));
    const docComments = extractDocumentComments(blocks);
    openCommentsCount = docComments.filter((c) => c.status === 'open').length;

    const anchor = sameFile
      ? captureScrollAnchor(
          collectVisibleBlockRects(docEl),
          window.innerHeight || document.documentElement.clientHeight
        )
      : null;
    const prevHeight = sameFile ? docEl.getBoundingClientRect().height : 0;
    if (prevHeight > 0) {
      docEl.style.minHeight = `${Math.ceil(prevHeight)}px`;
    }

    const reusablePool = new Map<string, RenderedDiagramEntry[]>();
    if (sameFile) {
      const pooledHandles = new Set<DiagramMountHandle>();
      for (const entry of renderedDiagrams) {
        pooledHandles.add(entry.handle);
        const currentCard = entry.handle.getCard();
        if (currentCard.isConnected) {
          entry.card = currentCard;
          const list = reusablePool.get(entry.key) ?? [];
          list.push(entry);
          reusablePool.set(entry.key, list);
        } else {
          entry.handle.destroy();
        }
      }
      for (const h of session.diagramHandles) {
        if (!pooledHandles.has(h)) h.destroy();
      }
      session.diagramHandles = [];
      lazyDiagramHandles = [];
      renderedDiagrams = [];
    } else {
      releaseCurrentDiagramsForNavigation();
      const parkedPage = isMarkdownFile(session.activePath) ? diagramPark.take(session.activePath) : null;
      if (parkedPage) {
        for (const [diagPath, diagHtml] of Object.entries(parkedPage.htmlDiagrams)) {
          if (!(diagPath in htmlDiagrams)) htmlDiagrams[diagPath] = diagHtml;
        }
        for (const entry of parkedPage.entries) {
          const currentCard = entry.handle.getCard();
          if (currentCard.isConnected) {
            entry.card = currentCard;
            const list = reusablePool.get(entry.key) ?? [];
            list.push(entry);
            reusablePool.set(entry.key, list);
          } else {
            entry.handle.destroy();
          }
        }
      }
    }

    const oldChildren = Array.from(docEl.childNodes);
    const nextChildren: Node[] = [];
    const pendingDiagramMoves: Array<{
      wrapper: HTMLElement;
      card: HTMLElement;
      beforeNode: Node | null;
    }> = [];

    const topAccordionsEl = document.createElement('div');
    topAccordionsEl.className = 'sb-doc-top-accordions';
    nextChildren.push(topAccordionsEl);

    if (blocks.length === 0 && !session.reviewMode && !session.isRawDocMode && !session.compareSession) {
      const emptyAddWrap = document.createElement('div');
      emptyAddWrap.className = 'sb-empty-add-wrap';
      const emptyGutter = document.createElement('div');
      emptyGutter.className = 'sb-block-gutter';
      const emptyAddBtn = document.createElement('button');
      emptyAddBtn.type = 'button';
      emptyAddBtn.className = 'sb-section-add-btn sb-empty-add-btn';
      emptyAddBtn.setAttribute('aria-label', 'Add block');
      emptyAddBtn.title = 'Add block';
      emptyAddBtn.innerHTML = iconSvg('plus', 13);
      emptyAddBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openInsertDraft(0, emptyAddWrap, { openMenu: true });
      });
      emptyGutter.appendChild(emptyAddBtn);
      const emptyPlaceholder = document.createElement('p');
      emptyPlaceholder.className = 'sb-empty-doc-placeholder';
      emptyPlaceholder.textContent = "Type text, or press '/' for commands";
      emptyAddWrap.append(emptyGutter, emptyPlaceholder);
      emptyAddWrap.addEventListener('click', (e) => {
        e.stopPropagation();
        openInsertDraft(0, emptyAddWrap, { openMenu: false });
      });
      nextChildren.push(emptyAddWrap);
    }

    const diffByNewId = new Map<string, BlockDiffEntry>();
    // Removed blocks are shown where they used to be: just before the block that now follows them.
    const removedBefore = new Map<string, BlockDiffEntry[]>();
    const removedAtEnd: BlockDiffEntry[] = [];
    for (const entry of diffEntries) {
      if (entry.status === 'removed') {
        const anchor = entry.beforeNewBlockId;
        if (anchor && blocks.some((b) => b.id === anchor)) {
          removedBefore.set(anchor, [...(removedBefore.get(anchor) ?? []), entry]);
        } else {
          removedAtEnd.push(entry);
        }
      } else if (entry.newBlock) {
        diffByNewId.set(entry.newBlock.id, entry);
      }
    }
    const compareDiffUiMode = () =>
      session.compareSession ? (session.compareSession.isCommitCompare ? 'history' : 'compare') : 'review';
    const pushRemoved = (entries: BlockDiffEntry[] | undefined) => {
      for (const entry of entries ?? []) {
        const removedEl = document.createElement('div');
        removedEl.className = 'sb-block sb-diff-block sb-diff-removed';
        removedEl.innerHTML = renderDiffBlockHtml(
          entry,
          renderInlineMarkdown,
          compareDiffUiMode(),
          resolveDiffTableWidths(entry)
        );
        wireDiffActions(removedEl, entry);
        nextChildren.push(removedEl);
      }
    };

    let jiraFrontmatter: { block: SpecBlock; blockIdx: number } | null = null;
    const outlineHeadings: (OutlineHeading & { line: number })[] = [];
    session.renderedBlocks = blocks;
    const reusableBlockPool = new Map<string, HTMLElement[]>();
    if (sameFile) {
      for (const child of Array.from(docEl.children)) {
        const el = child as HTMLElement;
        const rk = el.dataset.reuseKey;
        if (rk) {
          const list = reusableBlockPool.get(rk);
          if (list) list.push(el);
          else reusableBlockPool.set(rk, [el]);
        }
      }
    }

    hasDocTablesToFit = false;
    let prevVisibleEndLine = 0;
    let diagramMountOrdinal = 0;
    let needsMermaidWarmup = false;
    const neededUltimateKinds = new Set<UltimateDiagramKind>();
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (block.type === 'table') hasDocTablesToFit = true;
      const activeDiff = diffByNewId.get(block.id);
      pushRemoved(removedBefore.get(block.id));

      if (block.type === 'heading') {
        const depth = block.depth ?? 1;
        if (depth <= OUTLINE_MAX_DEPTH) {
          const rawTitle = block.raw.replace(/^#{1,6}\s+/, '');
          const tmp = document.createElement('span');
          tmp.innerHTML = renderInlineMarkdown(rawTitle);
          const title = (tmp.textContent ?? rawTitle).trim();
          if (title) {
            outlineHeadings.push({ id: block.id, depth, title, line: block.startLine });
          }
        }
      }

      if (block.type === 'frontmatter' && !activeDiff) {
        const parsedFm = parseYamlFrontmatter(block.value ?? '');
        if (parsedFm.entries.length > 0 || (block.value ?? '').trim()) {
          jiraFrontmatter = {
            block,
            blockIdx: i,
          };
          continue;
        }
      }

      if (
        block.type === 'htmlComment' &&
        !activeDiff &&
        block.details !== 'open' &&
        !isRenderableHtmlBlock(block.raw)
      ) {
        continue;
      }

      const isBlankSpacerTarget =
        !activeDiff &&
        block.type !== 'frontmatter' &&
        !(block.type === 'htmlComment' && block.details !== 'open' && !isRenderableHtmlBlock(block.raw));
      if (isBlankSpacerTarget && prevVisibleEndLine > 0 && block.startLine - prevVisibleEndLine > 2) {
        const extraLines = Math.min(8, block.startLine - prevVisibleEndLine - 2);
        for (let b = 0; b < extraLines; b++) {
          const blankLineEl = document.createElement('div');
          blankLineEl.className = 'sb-blank-line';
          blankLineEl.setAttribute('aria-hidden', 'true');
          const insertAfter = prevVisibleEndLine;
          blankLineEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (session.activeEditor) session.activeEditor.handle.commit();
            openInsertDraft(insertAfter, blankLineEl);
          });
          nextChildren.push(blankLineEl);
        }
      }
      if (isBlankSpacerTarget) prevVisibleEndLine = Math.max(prevVisibleEndLine, block.endLine);

      const isDiagramBlock = (block.type === 'diagram' || block.type === 'htmlDiagram') && Boolean(block.diagram);
      const isReuseEligible =
        !isDiagramBlock &&
        !gherkinTableBlocks.has(block.id) &&
        !activeDiff &&
        session.editingBlockId !== block.id;
      const reuseKey = isReuseEligible
        ? computeBlockRenderKey({
            id: block.id,
            type: block.type,
            raw: block.raw,
            startLine: block.startLine,
            endLine: block.endLine,
            depth: block.depth,
            details: block.details,
            startsOpen: block.startsOpen,
            detailsEndLine: block.detailsEndLine,
            isCollapsed: collapsedHeadings.has(block.id),
            hasDiff: false,
            isEditing: false,
            extraKey:
              block.type === 'table'
                ? tableRenderExtraKey(blocks, i)
                : block.type === 'code' && wireframeRawBlocks.has(block.id)
                  ? 'wf:raw'
                  : undefined,
          })
        : null;
      if (sameFile && reuseKey) {
        const reusedWrapper = reusableBlockPool.get(reuseKey)?.shift();
        if (reusedWrapper) {
          reusedWrapper.setAttribute('data-block-idx', String(i));
          reusedWrapper.setAttribute('data-start-line', String(block.startLine));
          reusedWrapper.setAttribute('data-end-line', String(block.endLine));
          if (i >= 15) {
            reusedWrapper.querySelectorAll('.spec-table-wrap, .sb-diagram-card, pre').forEach((el) => {
              el.classList.add('sb-cv-auto');
            });
          }
          nextChildren.push(reusedWrapper);
          continue;
        }
      }

      const wrapper = document.createElement('div');
      wrapper.className = 'sb-block';
      wrapper.setAttribute('data-block-id', block.id);
      wrapper.setAttribute('data-block-idx', String(i));
      wrapper.setAttribute('data-block-type', block.type);
      if (reuseKey) wrapper.setAttribute('data-reuse-key', reuseKey);
      wrapper.setAttribute('data-start-line', String(block.startLine));
      wrapper.setAttribute('data-end-line', String(block.endLine));
      if (block.depth) wrapper.setAttribute('data-heading-depth', String(block.depth));

      if (activeDiff && !activeDiff.isDiagram) {
        wrapper.classList.add('sb-diff-block');
        wrapper.innerHTML = renderDiffBlockHtml(
          activeDiff,
          renderInlineMarkdown,
          compareDiffUiMode(),
          resolveDiffTableWidths(activeDiff, blocks, i)
        );
        wireDiffActions(wrapper, activeDiff);

        // Safe editing during active diffs: clicking changed block auto-accepts it into edit mode (disabled in read-only commit history)
        if (block.type !== 'thematicBreak' && !session.compareSession?.isCommitCompare) {
          wrapper.addEventListener('click', (e) => {
            const target = e.target as HTMLElement;
            if (target.closest('[data-diff-act], [data-diff-row-act], a[data-spec-link="true"]')) return;
            if (window.getSelection()?.toString().trim()) return;
            acceptDiffEntry(activeDiff.id);
            recomputeDiffs();
            renderDocument();
            const refreshedEl = docEl.querySelector(`[data-block-id="${CSS.escape(block.id)}"]`) as HTMLElement | null;
            const refreshedBlocks = parseSpecBlocks(session.currentText);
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
        nextChildren.push(wrapper);
        continue;
      }

      if (
        block.type === 'diagram' &&
        block.diagram?.kind === 'mermaid' &&
        block.diagram.source === 'embed' &&
        block.diagramPath
      ) {
        const label = block.diagram.title || block.diagramPath;
        wrapper.innerHTML = `<p class="sb-diagram-embed-link"><a href="${escapeHtml(block.diagramPath)}" data-spec-link="true">${escapeHtml(label)}</a></p>`;
        if (!activeDiff) {
          attachSectionLeftTab(wrapper, blocks, i);
        }
        nextChildren.push(wrapper);
        continue;
      }

      let reusedCard: HTMLElement | null = null;
      if ((block.type === 'htmlDiagram' || block.type === 'diagram') && block.diagram) {
        const initialContent =
          block.diagram.source === 'fence'
            ? block.diagram.code
            : block.diagramPath
              ? htmlDiagrams[block.diagramPath]
              : undefined;
        const theme = resolveEffectiveTheme();
        const diagramMeta = block.diagram;
        const diagramRelPath = block.diagramPath ?? diagramMeta.path ?? '';
        const makeKey = (content: string | undefined, t: 'light' | 'dark') =>
          computeDiagramCacheKey({
            kind: diagramMeta.kind,
            source: diagramMeta.source,
            path: diagramRelPath,
            title: diagramMeta.title,
            content,
            theme: t,
          });
        const cacheKey = makeKey(initialContent, theme);
        const callbacks: DiagramMountCallbacks = {
          theme,
          embedAssets: embedAssetsFor(session.activePath),
          onOpenSource: (relPath) => void adapter.openSourceFile?.(relPath, session.activePath),
          onSaveHtmlDiagram: (relPath, html) => adapter.saveHtmlDiagram(session.activePath, relPath, html),
          onDownloadFile: adapter.saveExportedFile
            ? (filename, dataUrl) => adapter.saveExportedFile!(filename, dataUrl)
            : undefined,
          onCopyText: (t) => adapter.copyToClipboard(t),
          onDirtyChange: () => updateSaveUi(),
          onSaveMermaidDiagram: (nextMermaid) => {
            if (block.diagram?.source === 'embed' && block.diagramPath) {
              return adapter.saveHtmlDiagram(session.activePath, block.diagramPath, nextMermaid);
            }
            if (block.diagram?.source === 'fence') {
              const { text: updated, endLine: nextEndLine } = replaceFencedBlockContent(
                session.currentText,
                block.startLine,
                block.endLine,
                nextMermaid
              );
              block.endLine = nextEndLine;
              applyDocumentMutation(updated);
              updateSaveUi();
              updateRightPanelMetadata();
              const path = session.activePath;
              return guardedSave(path, updated).then((ok) => {
                if (!ok) throw new Error('The spec was not saved');
                if (session.activePath !== path) return;
                session.savedText = updated;
                session.lastReviewedText = updated;
                session.isDirty = session.currentText !== session.savedText;
                updateSaveUi();
                void refreshActiveFileMetadata(path);
              });
            }
          },
          onEditSource:
            block.type === 'diagram' && block.diagram.source === 'fence'
              ? () => openBlockEditor(wrapper, blocks, i)
              : undefined,
        };

        const isEagerDiagram = diagramMountOrdinal < 2;
        diagramMountOrdinal++;
        if (block.diagram.kind === 'mermaid') {
          const detected = initialContent ? detectUltimateDiagram(initialContent) : { kind: null };
          if (detected.kind) neededUltimateKinds.add(detected.kind);
          else needsMermaidWarmup = true;
        }
        const cached = reusablePool.get(cacheKey)?.shift();
        if (cached) {
          cached.handle.updateCallbacks(callbacks);
          if ('rebindHost' in cached.handle && typeof cached.handle.rebindHost === 'function') {
            (cached.handle as LazyDiagramMountHandle).rebindHost(wrapper);
          }
          if ('hibernate' in cached.handle) {
            lazyDiagramHandles.push(cached.handle as LazyDiagramMountHandle);
          }
          session.diagramHandles.push(cached.handle);
          cached.card = cached.handle.getCard();
          cached.path = block.diagramPath;
          cached.makeKey = makeKey;
          renderedDiagrams.push(cached);
          if (
            block.type === 'diagram' &&
            block.diagram.source === 'embed' &&
            block.diagramPath &&
            block.diagram.kind === 'mermaid' &&
            adapter.readTextFile
          ) {
            void adapter
              .readTextFile(block.diagramPath, session.activePath)
              .then((text) => updateDiagramEntryContent(cached, text))
              .catch(() => {
                // Keep parked diagram if file cannot be read
              });
          }
          reusedCard = cached.card;
        } else {
          const handle = mountLazyDiagramCard(wrapper, block.diagram, initialContent, callbacks, {
            eager: isEagerDiagram,
          });
          session.diagramHandles.push(handle);
          lazyDiagramHandles.push(handle);
          const entry: RenderedDiagramEntry = {
            key: cacheKey,
            path: block.diagramPath,
            content: initialContent,
            card: handle.getCard(),
            handle,
            makeKey,
          };
          renderedDiagrams.push(entry);
          if (
            block.type === 'diagram' &&
            block.diagram.source === 'embed' &&
            block.diagramPath &&
            initialContent === undefined &&
            adapter.readTextFile
          ) {
            void adapter
              .readTextFile(block.diagramPath, session.activePath)
              .then((text) => updateDiagramEntryContent(entry, text))
              .catch(() => {
                // Keep metadata fallback card if file cannot be read
              });
          }
        }
        if (activeDiff?.isDiagram) {
          wrapper.classList.add('sb-diff-block', 'sb-diff-diagram-updated');
          const diffBar = document.createElement('div');
          diffBar.className = 'sb-diff-header';
          diffBar.setAttribute('data-diff-entry', activeDiff.id);
          const badgeText = session.compareSession?.isCommitCompare ? 'Changed in this version' : 'Updated externally';
          const acts = session.compareSession?.isCommitCompare
            ? ''
            : `<div class="sb-diff-actions">${diffActionButtonsHtml('change', 'data-diff-act', '', '', compareDiffUiMode())}</div>`;
          diffBar.innerHTML = `<span class="sb-diff-badge">${badgeText}</span>${acts}`;
          wrapper.prepend(diffBar);
          wireDiffActions(wrapper, activeDiff);
        }
      } else {
        if (block.type === 'table') {
          mountInteractiveTable(wrapper, block, blocks, i);
        } else if (block.type === 'code' && isGherkinBlock(block.value ?? '', block.lang)) {
          const parsedGh = parseGherkinToTable(block.value ?? '');
          const isTableMode = gherkinTableBlocks.has(block.id) && parsedGh.scenarios.length > 0;

          const saveGherkinCode = (nextGherkin: string) => {
            const fence = `\`\`\`${block.lang ?? 'gherkin'}\n${nextGherkin}\n\`\`\``;
            const nextText = spliceBlockLines(session.currentText, block.startLine, block.endLine, fence);
            if (nextText !== session.currentText) {
              applyDocumentMutation(nextText);
              recomputeDiffs();
              updateSaveUi();
              renderDocument();
            }
          };

          const openNestedSpotlight = async (nestedId: string) => {
            const nested = parsedGh.nestedById.get(nestedId);
            if (!nested) return;
            const loadSeq = activeLoadSeq;
            const { openTableSpotlightDialog } = tableSpotlightMod ?? (await loadTableSpotlight());
            if (loadSeq !== activeLoadSeq) return;
            if (session.activeEditor) session.activeEditor.handle.commit();
            if (activeSpotlight?.handle.isOpen()) activeSpotlight.handle.close();

            const handle = openTableSpotlightDialog(document, {
              title: nested.heading || nested.label,
              meta: `${nested.table.rows.length} rows \u00d7 ${nested.table.headers.length} cols`,
              host: rootEl,
              onBeforeClose: (reason) => {
                if (reason === 'cancel') {
                  if (handle.dialog.querySelector('.sb-lightbox-backdrop')) {
                    closeInlineLightbox?.();
                    closeInlineLightbox = null;
                    return false;
                  }
                  if (handle.dialog.querySelector('.sb-link-modal-backdrop')) {
                    linkController.closeAll();
                    return false;
                  }
                  if (handle.dialog.querySelector('.sb-cell-editing, .sb-raw-textarea:focus')) {
                    return false;
                  }
                }
                if (session.activeEditor && handle.dialog.contains(session.activeEditor.el)) {
                  if (session.activeEditorDirty) session.activeEditor.handle.commit();
                  else {
                    const ed = session.activeEditor;
                    session.activeEditor = null;
                    session.editingBlockId = null;
                    session.activeEditorDirty = false;
                    setEditingToolbar(false);
                    ed.handle.cancel();
                  }
                }
              },
              onAfterClose: () => {
                activeSpotlight = null;
                setEditingToolbar(false);
              },
            });

            handle.bodyEl.addEventListener('click', (e) => {
              const target = e.target as HTMLElement | null;
              const anchor = target?.closest('a[data-spec-link="true"], .spec-table-wrap a, .sb-table-editor a') as HTMLAnchorElement | null;
              if (!anchor) return;
              if (anchor.hasAttribute('data-img-link') && anchor.closest('.sb-editing')) {
                e.preventDefault();
                return;
              }
              linkController.handleLinkClick(anchor, e);
            });
            handle.bodyEl.addEventListener('auxclick', (e) => {
              const target = e.target as HTMLElement | null;
              const anchor = target?.closest('a[data-spec-link="true"], .spec-table-wrap a') as HTMLAnchorElement | null;
              if (!anchor) return;
              linkController.handleLinkAuxClick(anchor, e);
            });

            const nestedBlock: SpecBlock = {
              id: `${block.id}-${nested.id}`,
              type: 'table',
              startLine: block.startLine,
              endLine: block.endLine,
              raw: '',
              table: nested.table,
            };

            const mountNestedView = (curTable: typeof nested.table) => {
              const curBlock: SpecBlock = { ...nestedBlock, table: curTable };
              handle.bodyEl.innerHTML = '';
              const tableHost = document.createElement('div');
              tableHost.className = 'sb-block sb-spotlight-table-block';
              tableHost.innerHTML = renderBlockHtml(curBlock);
              tableHost.addEventListener('click', (ev) => {
                const target = ev.target as HTMLElement;
                if (
                  session.activeEditor?.el === tableHost ||
                  window.getSelection()?.toString().trim() ||
                  target.closest('a, img.spec-inline-img, button')
                ) {
                  return;
                }
                const cellEl = target.closest('th, td') as HTMLTableCellElement | null;
                const trEl = cellEl?.closest('tr') as HTMLTableRowElement | null;
                const isHeader = Boolean(trEl?.closest('thead'));
                const rowIdx = trEl ? (isHeader ? -1 : Array.from(trEl.parentElement?.children ?? []).indexOf(trEl)) : 0;
                const initialCell = cellEl ? { row: rowIdx, col: cellEl.cellIndex, x: ev.clientX, y: ev.clientY } : undefined;
                const clickLoadSeq = activeLoadSeq;
                void (async () => {
                  const { mountTableEditor } = tableEditorMod ?? (await loadTableEditor());
                  if (clickLoadSeq !== activeLoadSeq || !tableHost.isConnected || session.activeEditor?.el === tableHost) return;
                  session.editingBlockId = curBlock.id;
                  session.activeEditorDirty = false;
                  setEditingToolbar(true);
                  const edHandle = mountTableEditor(
                    tableHost,
                    curBlock,
                    {
                      toolbarHost: handle.bodyEl,
                      onDirtyChange: (dirty) => {
                        session.activeEditorDirty = dirty;
                        updateSaveUi();
                      },
                      onSave: (md) => {
                        session.activeEditorDirty = false;
                        session.editingBlockId = null;
                        session.activeEditor = null;
                        setEditingToolbar(false);
                        const savedTable = parseSpecBlocks(md)[0]?.table;
                        if (savedTable) {
                          const nextGherkin = serializeTableToGherkin(
                            parsedGh,
                            parsedGh.table,
                            new Map([[nested.id, savedTable]])
                          );
                          saveGherkinCode(nextGherkin);
                          mountNestedView(savedTable);
                        }
                      },
                      onCancel: () => {
                        session.editingBlockId = null;
                        session.activeEditor = null;
                        session.activeEditorDirty = false;
                        setEditingToolbar(false);
                        mountNestedView(curTable);
                      },
                      onCopyTsv: (tsv, label) => void adapter.copyToClipboard(tsv, label),
                      onContentRendered: (container) => enhanceInlineImages(container),
                    },
                    initialCell
                  );
                  session.activeEditor = { el: tableHost, handle: edHandle };
                })();
              });
              handle.bodyEl.appendChild(tableHost);
              enhanceInlineImages(tableHost);
            };
            mountNestedView(nested.table);
          };

          const buildActionsBar = () => {
            const bar = document.createElement('div');
            bar.className = 'sb-gherkin-actions';
            if (parsedGh.scenarios.length > 0) {
              const modeBtn = document.createElement('button');
              modeBtn.type = 'button';
              modeBtn.className = 'sb-btn sb-btn-compact sb-gherkin-mode-btn';
              modeBtn.textContent = isTableMode ? 'Gherkin' : 'Table';
              modeBtn.title = isTableMode ? 'Switch to Gherkin steps view' : 'Switch to AC | Given | When | Then table';
              modeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (isTableMode) gherkinTableBlocks.delete(block.id);
                else gherkinTableBlocks.add(block.id);
                renderDocument();
              });
              bar.appendChild(modeBtn);
            }
            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'sb-btn sb-btn-compact sb-btn-icon sb-gherkin-copy-btn';
            copyBtn.title = 'Copy Gherkin';
            copyBtn.setAttribute('aria-label', 'Copy Gherkin');
            copyBtn.innerHTML = iconSvg('copy', 13);
            copyBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              const text = block.value ?? '';
              if (adapter.copyToClipboard) void adapter.copyToClipboard(text, 'Gherkin copied');
              else void navigator.clipboard?.writeText(text);
              flashStatus('Copied Gherkin');
            });
            bar.appendChild(copyBtn);
            return bar;
          };

          if (isTableMode) {
            const tableBlock: SpecBlock = {
              id: block.id,
              type: 'table',
              startLine: block.startLine,
              endLine: block.endLine,
              raw: block.raw,
              table: parsedGh.table,
            };
            wrapper.classList.add('sb-gherkin-table-wrap');
            wrapper.innerHTML = renderBlockHtml(tableBlock);
            wrapper.appendChild(buildActionsBar());
            wrapper.addEventListener('click', (e) => {
              const target = e.target as HTMLElement;
              const link = target.closest('a[data-spec-link="true"]') as HTMLAnchorElement | null;
              const href = link?.getAttribute('href') ?? '';
              if (href.startsWith('#gh-table:')) {
                e.preventDefault();
                e.stopPropagation();
                openNestedSpotlight(href.slice('#gh-table:'.length));
                return;
              }
              if (
                target.closest('.sb-gherkin-actions') ||
                target.closest('.sb-left-tab') ||
                target.closest('a[data-spec-link="true"]') ||
                session.activeEditor?.el === wrapper ||
                window.getSelection()?.toString().trim()
              ) {
                return;
              }
              e.stopPropagation();
              const cellEl = target.closest('th, td') as HTMLTableCellElement | null;
              const trEl = cellEl?.closest('tr') as HTMLTableRowElement | null;
              const isHeader = Boolean(trEl?.closest('thead'));
              const rowIdx = trEl ? (isHeader ? -1 : Array.from(trEl.parentElement?.children ?? []).indexOf(trEl)) : 0;
              const initialCell = cellEl ? { row: rowIdx, col: cellEl.cellIndex, x: e.clientX, y: e.clientY } : undefined;
              const clickLoadSeq = activeLoadSeq;
              void (async () => {
                const { mountTableEditor } = tableEditorMod ?? (await loadTableEditor());
                if (clickLoadSeq !== activeLoadSeq || !wrapper.isConnected || session.activeEditor?.el === wrapper) return;
                session.editingBlockId = block.id;
                session.activeEditorDirty = false;
                setEditingToolbar(true);
                const handle = mountTableEditor(
                  wrapper,
                  tableBlock,
                  {
                    toolbarHost: editHostEl,
                    onDirtyChange: (dirty) => {
                      session.activeEditorDirty = dirty;
                      updateSaveUi();
                    },
                    onSave: (md) => {
                      session.activeEditorDirty = false;
                      session.editingBlockId = null;
                      session.activeEditor = null;
                      setEditingToolbar(false);
                      const updatedTable = parseSpecBlocks(md)[0]?.table;
                      if (updatedTable) {
                        saveGherkinCode(serializeTableToGherkin(parsedGh, updatedTable));
                      } else {
                        renderDocument();
                      }
                    },
                    onCancel: () => {
                      session.editingBlockId = null;
                      session.activeEditor = null;
                      session.activeEditorDirty = false;
                      setEditingToolbar(false);
                      updateSaveUi();
                      renderDocument();
                    },
                    onCopyTsv: (tsv, label) => void adapter.copyToClipboard(tsv, label),
                    onContentRendered: (container) => enhanceInlineImages(container),
                  },
                  initialCell
                );
                session.activeEditor = { el: wrapper, handle };
                updateSaveUi();
              })();
            });
          } else {
            wrapper.innerHTML = renderBlockHtml(block);
            const ghPre = wrapper.querySelector('pre.spec-code.spec-gherkin') as HTMLElement | null;
            if (ghPre) {
              ghPre.appendChild(buildActionsBar());
            }
          }
        } else if (block.type === 'code' && isWireframeCodeBlock(block.value ?? '', block.lang)) {
          const isRawMode = wireframeRawBlocks.has(block.id);
          const rawCode = block.value ?? '';

          const buildWireframeActionsBar = () => {
            const bar = document.createElement('div');
            bar.className = 'sb-wireframe-actions';
            const modeBtn = document.createElement('button');
            modeBtn.type = 'button';
            modeBtn.className = 'sb-btn sb-btn-compact sb-wireframe-mode-btn';
            modeBtn.textContent = isRawMode ? 'Preview' : 'ASCII';
            modeBtn.title = isRawMode ? 'Switch to wireframe preview' : 'Switch to raw ASCII view';
            modeBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              if (isRawMode) wireframeRawBlocks.delete(block.id);
              else wireframeRawBlocks.add(block.id);
              renderDocument();
            });
            bar.appendChild(modeBtn);

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'sb-btn sb-btn-compact sb-btn-icon sb-wireframe-copy-btn';
            copyBtn.title = 'Copy SVG';
            copyBtn.setAttribute('aria-label', 'Copy SVG');
            copyBtn.innerHTML = iconSvg('copy', 13);
            copyBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              const palette = resolveWireframePalette(resolveEffectiveTheme(), getComputedStyle(wrapper));
              const { svg } = renderWireframeSvg(rawCode, { palette });
              if (!svg) return;
              if (adapter.copyToClipboard) void adapter.copyToClipboard(svg, 'SVG copied');
              else void navigator.clipboard?.writeText(svg);
              flashStatus('Copied SVG');
            });
            bar.appendChild(copyBtn);

            if (!isRawMode) {
              const editBtn = document.createElement('button');
              editBtn.type = 'button';
              editBtn.className = 'sb-btn sb-btn-compact sb-btn-icon sb-wireframe-edit-btn';
              editBtn.title = 'Edit raw code block';
              editBtn.setAttribute('aria-label', 'Edit raw code block');
              editBtn.innerHTML = iconSvg('edit', 13);
              editBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (session.reviewMode || wrapper.classList.contains('sb-diff-block') || session.activeEditor?.el === wrapper) return;
                const liveIdx = Number(wrapper.dataset.blockIdx ?? '-1');
                if (liveIdx < 0 || !session.renderedBlocks[liveIdx]) return;
                openBlockEditor(wrapper, session.renderedBlocks, liveIdx);
              });
              bar.appendChild(editBtn);
            }
            return bar;
          };

          if (isRawMode) {
            wrapper.innerHTML = renderBlockHtml(block);
            const pre = wrapper.querySelector('pre.spec-code') as HTMLElement | null;
            if (pre) {
              pre.classList.add('sb-wireframe-raw');
              pre.appendChild(buildWireframeActionsBar());
            }
          } else {
            let svg = '';
            try {
              svg = renderWireframeSvg(rawCode, { theme: resolveEffectiveTheme() }).svg;
            } catch {
              svg = '';
            }
            if (svg) {
              wrapper.classList.add('sb-wireframe-wrap');
              const preview = document.createElement('div');
              preview.className = 'sb-wireframe-preview';
              const svgHost = document.createElement('div');
              svgHost.innerHTML = svg;
              const svgEl = svgHost.firstElementChild;
              if (svgEl) preview.appendChild(svgEl);
              wrapper.replaceChildren(preview, buildWireframeActionsBar());
            } else {
              wrapper.innerHTML = renderBlockHtml(block);
            }
          }
        } else {
          wrapper.innerHTML = renderBlockHtml(block);
          if (block.details === 'open') {
            wrapper.dataset.detailsEnd = String(block.detailsEndLine ?? Number.POSITIVE_INFINITY);
            if (block.startsOpen) wrapper.dataset.detailsStartsOpen = 'true';
            const toggle = wrapper.querySelector('.spec-details-toggle') as HTMLElement | null;
            toggle?.addEventListener('click', (e) => {
              e.stopPropagation();
              if (toggledDetails.has(block.id)) toggledDetails.delete(block.id);
              else toggledDetails.add(block.id);
              applyHeadingCollapse();
            });
            toggle?.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              // Its two clicks toggled twice, so the accordion is back as it was.
              const idxAttr = Number(wrapper.dataset.blockIdx ?? '-1');
              const liveBlock =
                (idxAttr >= 0 && session.renderedBlocks[idxAttr]?.id === block.id ? session.renderedBlocks[idxAttr] : null) ??
                session.renderedBlocks.find((b) => b.id === block.id) ??
                block;
              editDetailsSummary(toggle, liveBlock);
            });
          }
          if (block.type === 'heading') {
            const collapseBtn = wrapper.querySelector('.sb-collapse-btn') as HTMLButtonElement | null;
            if (collapseBtn) {
              const isCollapsed = collapsedHeadings.has(block.id);
              collapseBtn.innerHTML = iconSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 14);
              collapseBtn.setAttribute('aria-expanded', String(!isCollapsed));
              collapseBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (collapsedHeadings.has(block.id)) collapsedHeadings.delete(block.id);
                else collapsedHeadings.add(block.id);
                const nowCollapsed = collapsedHeadings.has(block.id);
                collapseBtn.innerHTML = iconSvg(nowCollapsed ? 'chevron-right' : 'chevron-down', 14);
                collapseBtn.setAttribute('aria-expanded', String(!nowCollapsed));
                applyHeadingCollapse();
              });
            }
          }
        }
      }

      if (!activeDiff) {
        attachSectionLeftTab(wrapper, blocks, i);
        if (block.type === 'diagram' || block.type === 'htmlDiagram') {
          wrapper.addEventListener('mouseenter', () => wrapper.classList.add('is-gutter-visible'));
          wrapper.addEventListener('mouseleave', () => wrapper.classList.remove('is-gutter-visible'));
        }
      }

      if (reusedCard) {
        pendingDiagramMoves.push({
          wrapper,
          card: reusedCard,
          beforeNode: wrapper.querySelector('.sb-block-gutter'),
        });
      }

      if (i >= 15) {
        wrapper.querySelectorAll('.spec-table-wrap, .sb-diagram-card, pre').forEach((el) => {
          el.classList.add('sb-cv-auto');
        });
      }

      nextChildren.push(wrapper);
    }
    pushRemoved(removedAtEnd);

    const visualLines = isMarkdownFile(session.activePath) ? findSpecVisuals(session.currentText, session.activePath).map((v) => v.line) : [];
    outlineDots.setHeadings(markVisuals(outlineHeadings, visualLines));
    reconcileContainerChildren(docEl, oldChildren, nextChildren, () => {
      for (const move of pendingDiagramMoves) {
        moveElementPreservingState(move.wrapper, move.card, move.beforeNode);
      }
    });
    for (const leftoverList of reusablePool.values()) {
      for (const leftover of leftoverList) {
        leftover.handle.destroy();
      }
    }

    renderDocumentTopAccordions(topAccordionsEl, jiraFrontmatter);
    renderRightPanel();
    applyHeadingCollapse();
    enhanceInlineImages();
    markBrokenLinks();
    commentsController.update(docComments, activeCommentsHostEl);
    void refreshCommentAuthors(docComments);
    refreshActiveSpotlight();

    if (sameFile) {
      if (anchor) {
        const nextRects = collectVisibleBlockRects(docEl);
        const target = findRestoreTarget(anchor, nextRects);
        if (target) {
          const delta = target.top - anchor.offsetTop;
          if (Math.abs(delta) > 0.5) {
            window.scrollTo(0, Math.max(0, window.scrollY + delta));
          }
        } else {
          window.scrollTo(0, prevScrollY);
        }
      } else if (prevScrollY > 0) {
        window.scrollTo(0, prevScrollY);
      }
      if (prevDocScrollTop > 0 && docEl.scrollTop !== prevDocScrollTop) {
        docEl.scrollTop = prevDocScrollTop;
      }
    } else if (!pendingHeadingSlug && !pendingBlockAnchor) {
      docEl.scrollTop = 0;
      for (let el: Element | null = docEl.parentElement; el; el = el.parentElement) {
        if (el.scrollTop > 0) el.scrollTop = 0;
      }
      window.scrollTo(0, 0);
    }
    lastRenderedPath = session.activePath;
    if (needsMermaidWarmup || neededUltimateKinds.size > 0) {
      const warmupPayload = {
        mermaid: needsMermaidWarmup,
        ultimateKinds: Array.from(neededUltimateKinds),
      };
      const ric = (
        window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(() => preloadDiagramRuntimes(warmupPayload), { timeout: 300 });
      } else {
        setTimeout(() => preloadDiagramRuntimes(warmupPayload), 120);
      }
    }

    requestAnimationFrame(() => {
      if (seq === renderDocSeq) {
        docEl.style.minHeight = '';
      }
      applyStickyOffsets();
      updateStickyHeaders();
      if (prevHeight > 0) diffOverview.refresh();
      mainScrollbar.sync();
    });
  }

  /** Remembers where the page and every scrolled parent of the document are; the returned function puts them back. */
  function captureScrollPositions(): () => void {
    const saved: Array<[Element, number]> = [];
    for (let el: Element | null = docEl; el; el = el.parentElement) {
      if (el.scrollTop > 0) saved.push([el, el.scrollTop]);
    }
    const { scrollX, scrollY } = window;
    return () => {
      for (const [el, top] of saved) if (el.scrollTop !== top) el.scrollTop = top;
      if (window.scrollY !== scrollY || window.scrollX !== scrollX) window.scrollTo(scrollX, scrollY);
    };
  }

  function createDetailsAccordion(jiraFrontmatter: {
    block: SpecBlock | null;
    blockIdx: number;
  }): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'sb-doc-details-wrap sb-jira-panel-header';
    wrap.style.position = 'relative';

    const card = document.createElement('details');
    card.className = 'sb-jira-panel sb-file-meta-panel sb-doc-details-panel';
    card.style.border = 'none';
    card.style.borderRadius = '0';
    card.style.background = 'transparent';
    const fmEntries = jiraFrontmatter.block ? parseYamlFrontmatter(jiraFrontmatter.block.value ?? '').entries : [];
    const hasFrontmatter = Boolean(jiraFrontmatter.block);
    card.open = fmEntries.length > 0 && !detailsCollapsed;
    card.setAttribute('aria-label', 'Document details');
    let detailsLastOpen = card.open;
    card.addEventListener('toggle', () => {
      if (card.open === detailsLastOpen) return;
      detailsLastOpen = card.open;
      if (hasFrontmatter) setDetailsCollapsed(!card.open);
    });

    const header = document.createElement('summary');
    header.className = 'sb-file-meta-summary';
    if (jiraFrontmatter.block) header.style.paddingRight = '76px';
    header.innerHTML = `<span class="sb-file-meta-title">Details</span>`;

    const rawBtn = document.createElement('button');
    rawBtn.type = 'button';
    rawBtn.className = 'sb-btn sb-btn-compact sb-jira-raw-btn';
    rawBtn.setAttribute('aria-pressed', String(rawFrontmatter));
    rawBtn.title = rawFrontmatter ? 'Switch to table view' : 'Switch to raw YAML';
    rawBtn.textContent = 'Raw YAML';
    rawBtn.style.position = 'absolute';
    rawBtn.style.top = '2px';
    rawBtn.style.right = '4px';
    rawBtn.style.zIndex = '1';
    rawBtn.hidden = !jiraFrontmatter.block;

    const body = document.createElement('div');
    body.className = 'sb-jira-panel-body';
    let pendingFmCell: { key: string; col: 'key' | 'value' } | null = null;
    body.addEventListener(
      'mousedown',
      (e) => {
        const target = e.target as HTMLElement | null;
        const row = target?.closest<HTMLTableRowElement>('tr[data-fm-key]');
        const cell = target?.closest<HTMLTableCellElement>('td');
        if (!row || !cell || !row.dataset.fmKey) {
          pendingFmCell = null;
          return;
        }
        const col = cell === row.cells[0] ? 'key' : 'value';
        pendingFmCell = { key: row.dataset.fmKey, col };
        setTimeout(() => {
          pendingFmCell = null;
        }, 0);
      },
      true
    );

    const mountRawEditor = () => {
      if (!jiraFrontmatter.block) return;
      refreshDetailsTable = null;
      body.innerHTML = '';
      const val = jiraFrontmatter.block.value ?? '';
      const textarea = document.createElement('textarea');
      textarea.className = 'sb-raw-textarea sb-jira-raw-textarea';
      textarea.value = val;
      textarea.rows = Math.max(4, val.split(/\r?\n/).length + 1);
      textarea.setAttribute('aria-label', 'Raw YAML frontmatter');
      let fmStart = jiraFrontmatter.block.startLine;
      let fmEnd = jiraFrontmatter.block.endLine;
      textarea.addEventListener('input', () => {
        const nextMd = `---\n${textarea.value}\n---`;
        const nextText = spliceBlockLines(session.currentText, fmStart, fmEnd, nextMd);
        if (nextText !== session.currentText) {
          fmEnd = fmStart + nextMd.split('\n').length - 1;
          applyDocumentMutation(nextText);
          recomputeDiffs();
          updateSaveUi();
        }
        textarea.rows = Math.max(4, textarea.value.split(/\r?\n/).length + 1);
      });
      body.appendChild(textarea);
    };

    const renderGrid = () => {
      body.innerHTML = '';
      const fmDocPath = session.activePath;
      body.appendChild(
        createFrontmatterTable({
          entries: parseYamlFrontmatter(jiraFrontmatter.block?.value ?? '').entries,
          getText: () => session.currentText,
          linkFor: (key, text) => resolveFrontmatterLink(key, text, session.activePath, session.knownFiles),
          apply: (next) => {
            const targetCell = pendingFmCell;
            pendingFmCell = null;
            const inRightPanel = rightPanelEl.contains(body);
            const restoreScroll = captureScrollPositions();
            applyDocumentMutation(next);
            recomputeDiffs();
            updateSaveUi();
            renderDocument();
            // Editing a field must not move the page, however the page scrolls (window or a parent panel).
            restoreScroll();
            requestAnimationFrame(restoreScroll);
            if (targetCell) {
              const scope = inRightPanel ? rightPanelEl : docEl;
              const nextRow = Array.from(scope.querySelectorAll<HTMLTableRowElement>('.sb-fm-table tr[data-fm-key]')).find(
                (r) => r.dataset.fmKey === targetCell.key
              );
              const nextEl = nextRow?.querySelector<HTMLElement>(
                targetCell.col === 'key' ? '.sb-fm-crud-key' : '.sb-fm-crud-value'
              );
              if (nextEl) {
                if (nextEl.contentEditable === 'true') nextEl.focus();
                else nextEl.click();
              }
            }
          },
        })
      );
      if (adapter.getFileInfo && fmDocPath) {
        const getFileInfo = adapter.getFileInfo.bind(adapter);
        const slashIdx = fmDocPath.lastIndexOf('/');
        const currentDir = slashIdx > 0 ? fmDocPath.slice(0, slashIdx) : '';
        body.querySelectorAll<HTMLSpanElement>('.spec-frontmatter-link-warn').forEach((warnEl) => {
          const anchor = warnEl.previousElementSibling as HTMLAnchorElement | null;
          if (!anchor || anchor.tagName !== 'A') return;
          const rawVal = (anchor.textContent ?? '').trim();
          const hashIdx = rawVal.indexOf('#');
          const fragment = hashIdx === -1 ? '' : rawVal.slice(hashIdx);
          const candidates = frontmatterCandidatePaths(rawVal, fmDocPath);
          if (candidates.length === 0) return;
          void (async () => {
            for (const candidate of candidates) {
              try {
                await getFileInfo(candidate);
                if (session.activePath !== fmDocPath || !anchor.isConnected) return;
                anchor.setAttribute('href', relativeFilePath(currentDir, candidate) + fragment);
                warnEl.remove();
                return;
              } catch {
                // Try next nearest candidate.
              }
            }
          })();
        });
      }
    };
    if (rawFrontmatter && jiraFrontmatter.block) {
      mountRawEditor();
    } else {
      renderGrid();
    }
    let refreshWaiting = false;
    refreshDetailsTable = () => {
      if (!body.isConnected || rawFrontmatter) return;
      // Not while someone is typing in the table: redraw once they leave it.
      if (body.contains(document.activeElement)) {
        refreshWaiting = true;
        return;
      }
      refreshWaiting = false;
      renderGrid();
    };
    body.addEventListener('focusout', () => {
      if (!refreshWaiting) return;
      // Let a pending edit commit first (it redraws the page itself), then catch up.
      setTimeout(() => {
        if (refreshWaiting && body.isConnected && !body.contains(document.activeElement)) refreshDetailsTable?.();
      }, 0);
    });

    card.append(header, body);
    wrap.append(card, rawBtn);

    rawBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (!jiraFrontmatter.block) return;
      setDetailsCollapsed(false);
      setRawFrontmatter(!rawFrontmatter);
      renderDocument();
    });

    return wrap;
  }

  function renderDocumentTopAccordions(
    hostEl: HTMLElement,
    jiraFrontmatter: { block: SpecBlock; blockIdx: number } | null
  ) {
    hostEl.innerHTML = '';
    if (session.activePath === HISTORY_VIEW_PATH) {
      renderAccessHistoryView();
      return;
    }
    if (session.activePath === SEARCH_VIEW_PATH) {
      renderSearchView();
      return;
    }
    if (session.activePath === BOARD_VIEW_PATH) {
      renderBoardView();
      return;
    }

    if (activeHistoryPage) {
      activeHistoryPage.destroy();
      activeHistoryPage = null;
    }
    destroySearchPage();

    if (!session.activePath) {
      hostEl.hidden = true;
      return;
    }
    hostEl.hidden = false;
    hostEl.appendChild(createDetailsAccordion(jiraFrontmatter ?? { block: null, blockIdx: -1 }));
  }

  async function loadReviewedCopy(relPath: string): Promise<string | null> {
    if (!adapter.getReviewedCopy) return null;
    try {
      const text = await adapter.getReviewedCopy(relPath);
      if (typeof text !== 'string') return null;
      persistedReviewed.set(relPath, text);
      return text;
    } catch {
      return null; // Storage unavailable: behave as before (no highlights for edits made while closed).
    }
  }

  /**
   * Keep the host's reviewed copy in step with `lastReviewedText` (debounced). Not while there are
   * unsaved edits: those are the user's own, and may still be discarded.
   */
  function scheduleReviewedCopySave() {
    if (!isOutsideChangeHighlightsEnabled() || !adapter.saveReviewedCopy || !session.activePath || reviewedCopyPath !== session.activePath || !hasReviewedCopy || session.isDirty) return;
    if (persistedReviewed.get(session.activePath) === session.lastReviewedText) {
      if (pendingReviewedSave?.path === session.activePath) pendingReviewedSave = null;
      return;
    }
    pendingReviewedSave = { path: session.activePath, text: session.lastReviewedText };
    if (reviewedSaveTimer) clearTimeout(reviewedSaveTimer);
    reviewedSaveTimer = setTimeout(flushReviewedCopySave, 400);
  }

  function flushReviewedCopySave() {
    if (reviewedSaveTimer) clearTimeout(reviewedSaveTimer);
    reviewedSaveTimer = null;
    const pending = pendingReviewedSave;
    pendingReviewedSave = null;
    if (!pending || !adapter.saveReviewedCopy) return;
    persistedReviewed.set(pending.path, pending.text);
    adapter.saveReviewedCopy(pending.path, pending.text).catch(() => {
      persistedReviewed.delete(pending.path); // try again on the next change
    });
  }

  /** One History list per open file, kept across re-renders of the right panel. */
  async function ensureHistoryPanelForActiveFile(shouldLoad = false): Promise<HistoryPanel | null> {
    const path = session.activePath;
    if (!path || !adapter.git) return null;
    if (historyPanel && historyPanelPath === path) {
      if (historyPanelHostEl && historyPanelHostEl.isConnected && historyPanel.el.parentElement !== historyPanelHostEl) {
        historyPanelHostEl.appendChild(historyPanel.el);
      }
      if (shouldLoad) historyPanel.ensureLoaded();
      return historyPanel;
    }
    const mod = historyPanelMod ?? (await loadHistoryPanel());
    if (path !== session.activePath || !adapter.git) return null;
    if (historyPanel && historyPanelPath === path) {
      if (historyPanelHostEl && historyPanelHostEl.isConnected && historyPanel.el.parentElement !== historyPanelHostEl) {
        historyPanelHostEl.appendChild(historyPanel.el);
      }
      if (shouldLoad) historyPanel.ensureLoaded();
      return historyPanel;
    }
    historyPanel?.destroy();
    historyPanelPath = path;
    historyPanel = mod.createHistoryPanel(document, {
      load: (skip) => adapter.git!.getLog(path, { skip, limit: mod.HISTORY_PAGE_SIZE }),
      onSelect: (commit, meta) => {
        if (!commit) exitCompare();
        else void enterCompare(commit, meta);
      },
      onNotRepo: () => {
        notRepoPath = path;
        if (path === session.activePath) historyPanel?.el.closest('details')?.setAttribute('hidden', '');
      },
    });
    if (historyPanelHostEl && historyPanelHostEl.isConnected) {
      historyPanelHostEl.appendChild(historyPanel.el);
    }
    if (shouldLoad) historyPanel.ensureLoaded();
    return historyPanel;
  }

  /** File info's History accordion: the file's commit list, open by default in the side panel. */
  function historyAccordion(): HTMLDetailsElement {
    const details = document.createElement('details');
    details.className = 'sb-file-meta-panel';
    details.open = panelHistoryOpen;
    details.setAttribute('aria-label', 'History');
    const summary = document.createElement('summary');
    summary.className = 'sb-file-meta-summary';
    summary.innerHTML = '<span class="sb-file-meta-title">History</span>';
    const body = document.createElement('div');
    body.className = 'sb-file-meta-body sb-history-body';
    historyPanelHostEl = body;
    if (historyPanel && historyPanelPath === session.activePath) {
      body.appendChild(historyPanel.el);
    }
    details.append(summary, body);
    details.addEventListener('toggle', () => {
      panelHistoryOpen = details.open;
      if (details.open) void ensureHistoryPanelForActiveFile(true);
    });
    return details;
  }

  /** Close the open block editor before the document is re-rendered as a diff. */
  function settleActiveEditor() {
    if (!session.activeEditor) return;
    if (session.activeEditorDirty) {
      session.activeEditor.handle.commit();
      return;
    }
    const editorToCancel = session.activeEditor;
    session.activeEditor = null;
    session.editingBlockId = null;
    session.activeEditorDirty = false;
    setEditingToolbar(false);
    editorToCancel.handle.cancel();
  }

  async function enterCompare(
    commit: GitCommitInfo,
    meta?: { prevCommit: GitCommitInfo | null; isSinceHead: boolean }
  ) {
    const git = adapter.git;
    if (!git || !session.activePath) return;
    const path = session.activePath;
    const seq = ++compareSeq;
    const isSinceHead = Boolean(meta?.isSinceHead);
    const isCommitCompare = !isSinceHead;
    historyPanel?.setSelected(isSinceHead ? '__since_head__' : commit.hash);
    const selCommit = commit as Partial<GitSelectionCommitInfo>;
    const partScope = activeSelectionHistory;

    const spliceSectionSlice = (sliceText: string): string => {
      const lines = session.currentText.replace(/\r\n/g, '\n').split('\n');
      const before = lines.slice(0, Math.max(0, partScope!.startLine - 1));
      const after = lines.slice(Math.max(0, partScope!.endLine));
      const sliceLines = sliceText === '' ? [] : sliceText.split('\n');
      return [...before, ...sliceLines, ...after].join(session.currentText.includes('\r\n') ? '\r\n' : '\n');
    };

    let baseText: string;
    let targetText: string | undefined;
    if (partScope && typeof selCommit.sliceText === 'string') {
      if (isSinceHead) {
        baseText = spliceSectionSlice(selCommit.sliceText);
      } else {
        targetText = spliceSectionSlice(selCommit.sliceText);
        const prevSel = meta?.prevCommit as Partial<GitSelectionCommitInfo> | null | undefined;
        const prevSlice = prevSel && typeof prevSel.sliceText === 'string' ? prevSel.sliceText : '';
        baseText = spliceSectionSlice(prevSlice);
      }
    } else {
      try {
        if (isSinceHead) {
          try {
            baseText = await git.getFileAtCommit(path, commit.hash);
          } catch {
            // Untracked or newly added file not yet in HEAD: show all blocks as added.
            baseText = '';
          }
        } else {
          targetText = await git.getFileAtCommit(path, commit.hash);
          const prevRef = meta?.prevCommit
            ? meta.prevCommit.hash
            : commit.hash.startsWith('local:')
              ? null
              : `${commit.hash}~1`;
          if (!prevRef) {
            baseText = '';
          } else {
            try {
              baseText = await git.getFileAtCommit(path, prevRef);
            } catch {
              // Root commit or file added in this commit: no previous version, show all as added.
              baseText = '';
            }
          }
        }
      } catch (err) {
        if (seq !== compareSeq || path !== session.activePath) return;
        historyPanel?.setSelected(session.compareSession?.hash ?? null);
        flashStatus(`Couldn't open that version${err instanceof Error ? `: ${err.message}` : ''}`);
        return;
      }
    }
    if (seq !== compareSeq || path !== session.activePath) return;
    const { describeCommit } = historyPanelMod ?? (await loadHistoryPanel());
    if (seq !== compareSeq || path !== session.activePath) return;
    settleActiveEditor();
    clearFlashTimer();
    session.compareSession = {
      hash: commit.hash,
      shortHash: commit.shortHash,
      label: describeCommit(commit, Date.now()),
      baseText,
      targetText,
      isCommitCompare,
      scopeLabel: partScope ? partScope.label : undefined,
      authorUncertainty: commit.authorUncertainty,
    };
    jumpPill.setMode(isCommitCompare ? 'history' : 'compare');
    jumpPill.setCompareInfo({
      shortHash: session.compareSession.shortHash,
      label: session.compareSession.label,
      scopeLabel: session.compareSession.scopeLabel,
      authorUncertainty: session.compareSession.authorUncertainty,
    });
    jumpPill.setLeftOffset(bottomLeftOffset());
    changes?.setSuspended(true);
    recomputeDiffs();
    renderDocument();
    renderNotices();
  }

  /** Drop compare state without re-rendering (the caller renders). */
  function endCompareState() {
    ++compareSeq;
    if (!session.compareSession) return;
    session.compareSession = null;
    historyPanel?.setSelected(null);
    jumpPill.setCompareInfo(null);
    jumpPill.setMode('review');
    changes?.setSuspended(false);
  }

  function exitCompare() {
    if (!session.compareSession) {
      ++compareSeq;
      historyPanel?.setSelected(null);
      return;
    }
    endCompareState();
    recomputeDiffs();
    renderDocument();
    renderNotices();
  }

  /** "Accept" (review) or "Hide" (compare) one changed block. */
  function acceptDiffEntry(entryId: string) {
    if (session.compareSession) session.compareSession.baseText = acceptBlockDiff(session.compareSession.baseText, session.currentText, entryId);
    else session.lastReviewedText = acceptBlockDiff(session.lastReviewedText, session.currentText, entryId);
  }

  /** "Restore" in compare mode: an ordinary unsaved edit (the user saves it). */
  function restoreFromOldVersion(nextText: string) {
    settleActiveEditor();
    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
  }

  async function restoreWholeOldVersion() {
    if (!session.compareSession) return;
    const compared = session.compareSession;
    const choice = await showConfirmDialog(rootEl, {
      title: compared.scopeLabel ? 'Restore this part?' : 'Restore the whole old version?',
      message: compared.scopeLabel
        ? `Only this part will be restored to "${compared.label}". Nothing is saved until you press Save.`
        : `Every difference from "${compared.label}" will be undone in this file. Nothing is saved until you press Save.`,
      buttons: [
        { id: 'cancel', label: 'Cancel' },
        { id: 'restore', label: 'Restore all', primary: true },
      ],
    });
    if (choice !== 'restore' || session.compareSession !== compared) return;
    const targetRestoreText = compared.isCommitCompare ? (compared.targetText ?? compared.baseText) : compared.baseText;
    restoreFromOldVersion(targetRestoreText);
    if (compared.isCommitCompare) {
      exitCompare();
    }
  }

  function renderRightPanel() {
    rightPanelEl.innerHTML = '';
    activeOutlineHostEl = null;
    activeCommentsHostEl = null;
    historyPanelHostEl = null;
    hasRightPanelContent = Boolean(session.activePath);
    if (!hasRightPanelContent) {
      applyRightPanelLayout();
      return;
    }

    // Headings live in the outline dots; this tab keeps the file details only.
    const outlineLabel = 'File info';
    const showHistory = historyAvailable();
    const commentsBadgeHtml =
      openCommentsCount > 0 ? `<span class="sb-right-panel-tab-count">${openCommentsCount}</span>` : '';

    const topBar = document.createElement('div');
    topBar.className = 'sb-right-panel-topbar';
    topBar.innerHTML = `
      <div class="sb-right-panel-tabs" role="tablist" aria-label="Right panel views">
        <button type="button" role="tab" id="sb-rp-tab-outline" class="sb-right-panel-tab" data-rp-tab="outline" aria-controls="sb-rp-pane-outline" aria-selected="${String(rightPanelTab === 'outline')}">${outlineLabel}</button>
        <button type="button" role="tab" id="sb-rp-tab-comments" class="sb-right-panel-tab" data-rp-tab="comments" aria-controls="sb-rp-pane-comments" aria-selected="${String(rightPanelTab === 'comments')}"><span>Comments</span>${commentsBadgeHtml}</button>
      </div>
    `;
    const toTab = (value: string | undefined): RightPanelTab =>
      value === 'comments' ? value : 'outline';
    const tabBtns = Array.from(topBar.querySelectorAll<HTMLButtonElement>('[data-rp-tab]'));
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = toTab(btn.dataset.rpTab);
        setRightPanelTab(nextTab, false);
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const curIdx = tabBtns.indexOf(btn);
          const nextBtn = tabBtns[(curIdx + (e.key === 'ArrowRight' ? 1 : -1) + tabBtns.length) % tabBtns.length];
          const nextTab = toTab(nextBtn.dataset.rpTab);
          setRightPanelTab(nextTab, false);
          nextBtn.focus();
        }
      });
    });
    rightPanelEl.appendChild(topBar);

    const outlineHost = document.createElement('div');
    outlineHost.id = 'sb-rp-pane-outline';
    outlineHost.className = 'sb-right-panel-pane';
    outlineHost.setAttribute('role', 'tabpanel');
    outlineHost.setAttribute('aria-labelledby', 'sb-rp-tab-outline');

    const commentsHost = document.createElement('div');
    commentsHost.id = 'sb-rp-pane-comments';
    commentsHost.className = 'sb-right-panel-pane sb-comments-pane';
    commentsHost.setAttribute('role', 'tabpanel');
    commentsHost.setAttribute('aria-labelledby', 'sb-rp-tab-comments');

    activeOutlineHostEl = outlineHost;
    activeCommentsHostEl = commentsHost;
    const resizerEl = document.createElement('div');
    resizerEl.className = 'sb-right-panel-resizer';
    resizerEl.setAttribute('aria-hidden', 'true');
    rightPanelEl.append(resizerEl, outlineHost, commentsHost);
    applyRightPanelLayout();

    const infoCard = document.createElement('div');
    infoCard.className = 'sb-info-card';
    outlineHost.appendChild(infoCard);

    const metaForActive = activeFileMetaPath === session.activePath ? activeFileMeta : null;
    const fileMetaSection = createFileMetadataSection(document, {
      entries: buildFileMetadataEntries({
        relativePath: session.activePath,
        text: session.currentText,
        fileMeta: metaForActive,
        loadState: activeFileMetaState,
      }),
      open: panelMetaOpen,
      onToggle: (isOpen) => {
        panelMetaOpen = isOpen;
      },
    });
    infoCard.appendChild(fileMetaSection);
    if (showHistory) infoCard.appendChild(historyAccordion());
    if (showHistory && panelHistoryOpen && !rightPanelEl.hidden && rightPanelTab === 'outline') {
      void ensureHistoryPanelForActiveFile(true);
    }
  }

  let brokenLinkCheckGen = 0;
  const verifiedLocalLinkExists = new Map<string, boolean>();

  function setBrokenLinkState(anchor: HTMLAnchorElement, missing: string | null) {
    if (missing) {
      anchor.classList.add('sb-link-broken');
      anchor.dataset.brokenLink = 'true';
      anchor.title = `File not found: ${missing}`;
    } else {
      anchor.classList.remove('sb-link-broken');
      delete anchor.dataset.brokenLink;
      if (anchor.title.startsWith('File not found: ')) anchor.removeAttribute('title');
    }
  }

  function markBrokenLinks() {
    if (!session.activePath) return;
    const gen = ++brokenLinkCheckGen;
    const docPath = session.activePath;
    const pendingByPathPart = new Map<string, Array<{ anchor: HTMLAnchorElement; missing: string }>>();

    docEl.querySelectorAll<HTMLAnchorElement>('a[data-spec-link="true"]').forEach((anchor) => {
      const rawHref = anchor.getAttribute('href') ?? '';
      const missing = findBrokenLocalLinkTarget(rawHref, docPath, session.knownPaths, session.knownLazyDirs);
      if (!missing) {
        setBrokenLinkState(anchor, null);
        return;
      }
      const trimmed = rawHref.trim();
      const hashIdx = trimmed.indexOf('#');
      const pathPart = (hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx)).trim();
      if (!adapter.getFileInfo || !pathPart) {
        setBrokenLinkState(anchor, missing);
        return;
      }
      const cacheKey = `${docPath}\0${pathPart}`;
      const cached = verifiedLocalLinkExists.get(cacheKey);
      if (cached !== undefined) {
        setBrokenLinkState(anchor, cached ? null : missing);
        return;
      }
      setBrokenLinkState(anchor, null);
      const bucket = pendingByPathPart.get(pathPart);
      if (bucket) {
        bucket.push({ anchor, missing });
      } else {
        pendingByPathPart.set(pathPart, [{ anchor, missing }]);
      }
    });

    if (pendingByPathPart.size === 0 || !adapter.getFileInfo) return;
    const getFileInfo = adapter.getFileInfo.bind(adapter);
    for (const [pathPart, items] of pendingByPathPart) {
      const cacheKey = `${docPath}\0${pathPart}`;
      void getFileInfo(pathPart, docPath).then(
        () => {
          verifiedLocalLinkExists.set(cacheKey, true);
          if (gen !== brokenLinkCheckGen || session.activePath !== docPath) return;
          for (const { anchor } of items) {
            if (anchor.isConnected) setBrokenLinkState(anchor, null);
          }
        },
        () => {
          verifiedLocalLinkExists.set(cacheKey, false);
          if (gen !== brokenLinkCheckGen || session.activePath !== docPath) return;
          for (const { anchor, missing } of items) {
            if (anchor.isConnected) setBrokenLinkState(anchor, missing);
          }
        }
      );
    }
  }

  function enhanceInlineImages(container: ParentNode = docEl, basePath?: string) {
    const resolvedBasePath = basePath || session.activePath;
    container.querySelectorAll('img.spec-inline-img').forEach((node) => {
      const img = node as HTMLImageElement;
      if (img.dataset.sbImgEnhanced === '1') return;
      img.dataset.sbImgEnhanced = '1';

      const rawSrc = img.dataset.rawSrc || img.getAttribute('src') || '';
      img.dataset.rawSrc = rawSrc;
      const isRemoteOrData = /^(https?:|data:|blob:|vscode-webview-resource:|vscode-resource:)/i.test(rawSrc);
      let resolvingAsset = false;

      const clearMissingCard = () => {
        img.style.display = '';
        img.closest('.spec-image-figure')?.querySelector('.sb-image-missing-card')?.remove();
      };

      const showMissingCard = () => {
        if (!img.isConnected) return;
        const figure = img.closest('.spec-image-figure');
        if (figure && !figure.querySelector('.sb-image-missing-card')) {
          img.style.display = 'none';
          const card = document.createElement('div');
          card.className = 'sb-image-missing-card';
          card.innerHTML = `
            <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;">
              ${iconSvg('image', 16)}
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Missing image: <code>${escapeHtml(rawSrc || '(no path)')}</code></span>
            </span>
            <button type="button" class="sb-btn sb-img-edit-trigger">Edit Image</button>
          `;
          figure.prepend(card);
        }
      };

      img.addEventListener('load', () => {
        if (!img.isConnected) return;
        clearMissingCard();
      });
      img.addEventListener('error', () => {
        if (!img.isConnected || resolvingAsset) return;
        showMissingCard();
      });

      if (rawSrc && !isRemoteOrData && adapter.getAssetUrl && resolvedBasePath) {
        resolvingAsset = true;
        void adapter
          .getAssetUrl(rawSrc, resolvedBasePath)
          .then((resolvedUrl) => {
            resolvingAsset = false;
            if (!img.isConnected) return;
            if (resolvedUrl) {
              clearMissingCard();
              img.src = resolvedUrl;
            } else {
              showMissingCard();
            }
          })
          .catch(() => {
            resolvingAsset = false;
            if (img.isConnected && img.complete && img.naturalWidth === 0) {
              showMissingCard();
            }
          });
      } else if (img.complete && img.naturalWidth === 0) {
        showMissingCard();
      }

      if (!img.closest('.sb-editing, .sb-table-editor')) {
        img.style.cursor = 'zoom-in';
      }
      img.addEventListener('click', (e) => {
        if (img.closest('.sb-editing, .sb-table-editor')) return;
        e.stopPropagation();
        if (!img.src || img.style.display === 'none') return;
        const dialogHost = img.closest('dialog[open]') as HTMLElement | null;
        void openImageLightboxLazy(document, {
          src: img.src,
          alt: img.alt,
          title: rawSrc || img.alt,
          ...(dialogHost ? { host: dialogHost } : {}),
          onOpenExternal:
            adapter.openExternal && rawSrc && !isRemoteOrData
              ? () => void adapter.openExternal?.(rawSrc, resolvedBasePath)
              : undefined,
        }).then((close) => {
          closeInlineLightbox?.();
          closeInlineLightbox = close;
        });
      });
    });
  }

  interface QuoteCapture {
    startLine: number;
    endLine: number;
    snippet: string;
    tableHeaderMd?: string;
    rect: AnchorRect;
  }

  /** Reads the current document selection as a line-anchored quote (text or table rows). */
  function captureSelectionQuote(): QuoteCapture | null {
    const sel = window.getSelection();
    const selectedText = sel ? sel.toString().trim() : '';
    if (!selectedText || !sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const anchorEl = sel.anchorNode?.nodeType === 1 ? (sel.anchorNode as Element) : sel.anchorNode?.parentElement;
    const focusEl = sel.focusNode?.nodeType === 1 ? (sel.focusNode as Element) : sel.focusNode?.parentElement;
    if (!anchorEl || !docEl.contains(anchorEl)) return null;
    const aLineEl = anchorEl.closest('[data-line],[data-start-line]');
    const bLineEl = focusEl?.closest('[data-line],[data-start-line]');
    const aLine = Number(aLineEl?.getAttribute('data-line') || aLineEl?.getAttribute('data-start-line') || 1);
    const bLine = Number(bLineEl?.getAttribute('data-line') || bLineEl?.getAttribute('data-end-line') || aLine);
    const tableWrap = anchorEl.closest('.spec-table-wrap');
    let tableHeaderMd: string | undefined;
    let snippet = selectedText;
    if (tableWrap) {
      const ths = Array.from(tableWrap.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
      if (ths.length > 0) {
        tableHeaderMd = `| ${ths.join(' | ')} |\n| ${ths.map(() => ':---').join(' | ')} |`;
        const bodyRows = Array.from(tableWrap.querySelectorAll('tbody tr')).filter((tr) => range.intersectsNode(tr));
        if (bodyRows.length > 0) snippet = bodyRows.map(tableRowToMarkdown).join('\n');
      }
    }
    const r = range.getBoundingClientRect();
    return {
      startLine: Math.min(aLine, bLine),
      endLine: Math.max(aLine, bLine),
      snippet,
      tableHeaderMd,
      rect: { top: r.top, left: r.left, bottom: r.bottom, right: r.right },
    };
  }

  function tableRowToMarkdown(tr: Element): string {
    const cells = Array.from(tr.querySelectorAll('td')).map((td) =>
      (td.textContent ?? '').trim().replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
    );
    return `| ${cells.join(' | ')} |`;
  }

  function performQuote(fallbackBlock: SpecBlock | null) {
    if (!session.activePath) return;
    const cap = captureSelectionQuote();
    if (cap) {
      const payload = formatQuoteForChat(session.activePath, cap.startLine, cap.endLine, cap.snippet, cap.tableHeaderMd);
      void adapter.copyToClipboard(payload, `${session.activePath}:L${cap.startLine}-L${cap.endLine}`);
      return;
    }
    if (fallbackBlock) {
      const payload = formatQuoteForChat(session.activePath, fallbackBlock.startLine, fallbackBlock.endLine, fallbackBlock.raw);
      void adapter.copyToClipboard(payload, `${session.activePath}:L${fallbackBlock.startLine}-L${fallbackBlock.endLine}`);
    }
  }

  // ── Review mode ───────────────────────────────────────────────────────────

  function copyReviewNotes(label?: string) {
    const text = formatReviewNotesForChat(reviewNotes);
    if (text) void adapter.copyToClipboard(text, label);
  }

  function collectReviewFilePaths(notes: readonly ReviewNote[]): string[] {
    const seen = new Set<string>();
    for (const n of notes) {
      const target = n.snipPath || (n.kind === 'file' ? n.path : '');
      if (target) seen.add(target);
    }
    return Array.from(seen);
  }

  function sendReviewNotesToChat(preserveFocus: boolean) {
    if (!session.canSendToChat || !adapter.sendToChat) return;
    const text = formatReviewNotesForChat(reviewNotes);
    if (!text) return;
    void adapter
      .sendToChat({ text, filePaths: collectReviewFilePaths(reviewNotes), preserveFocus })
      .catch(() => undefined);
  }

  function renderReviewTray() {
    reviewTray?.render({
      count: reviewNotes.length,
      ...formatReviewNoteParts(reviewNotes),
      unsavedSnips: reviewNotes.flatMap((n) => {
        const url = n.kind === 'snip' && !n.snipPath ? reviewSnips.get(n.id)?.url : undefined;
        return url ? [{ id: n.id, url }] : [];
      }),
    });
    const counts = countReviewNotesByPath(reviewNotes);
    fileBrowser.setReviewState({ active: session.reviewMode, counts });
    adapter.reviewStateChanged?.({ active: session.reviewMode, counts: Object.fromEntries(counts) });
    scheduleViewStateSave();
  }

  /** Every change re-copies the whole list, so one paste always carries every note. */
  function commitReviewNotes(next: ReviewNote[]) {
    for (const [id, snip] of reviewSnips) {
      if (!next.some((n) => n.id === id)) {
        URL.revokeObjectURL(snip.url);
        reviewSnips.delete(id);
      }
    }
    reviewNotes = next;
    renderReviewTray();
    paintReviewMarks();
    copyReviewNotes();
    sendReviewNotesToChat(true);
  }

  function setReviewMode(on: boolean, restored?: { notes: ReviewNote[]; snipSeq: number }) {
    if (on === session.reviewMode) return;
    if (on) {
      exitCompare();
      if (session.activeEditor) closeOrCommitActiveEditor();
    }
    session.reviewMode = on;
    reviewComposer?.close();
    reviewComposer = null;
    setPendingReviewRange(null);
    reviewSnipSelection?.cancel();
    reviewSnipSelection = null;
    clearReviewHover();
    rootEl.classList.toggle('sb-review-mode', on);
    reviewBtnEl.setAttribute('aria-pressed', String(on));
    const reviewLabelEl = reviewBtnEl.querySelector('span');
    if (reviewLabelEl) reviewLabelEl.textContent = on ? 'Exit citing' : 'Cite to AI';
    reviewBtnEl.title = on
      ? 'Exit citing and clear notes'
      : 'Cite to AI: collect notes to paste into the AI chat (Ctrl+Shift+Q)';
    session.activeHtmlPage?.setReviewMode(on);
    session.activePreviewHandle?.setReviewMode?.(on);
    if (on) {
      hideSelectionBar();
      // Snips from the previous review were kept until now so the agent could still read them.
      // A review brought back after a tab reload keeps its snips and notes.
      if (!restored) void adapter.clearReviewSnips?.().catch(() => undefined);
      reviewSnipSeq = restored?.snipSeq ?? 0;
      if (restored) reviewNotes = restored.notes;
      reviewTray = createReviewTray(document, {
        onCopyAll: () => copyReviewNotes(`Cite to AI (${reviewNotes.length})`),
        onExit: () => setReviewMode(false),
        onRemove: (id) => commitReviewNotes(reviewNotes.filter((n) => n.id !== id)),
        onCopyImage: (id) => void copyReviewSnipImage(id),
      }, { supportsSnips: true });
      rootEl.appendChild(reviewTray.el);
      renderReviewTray();
      if (restored) paintReviewMarks();
    } else {
      reviewTray?.destroy();
      reviewTray = null;
      for (const snip of reviewSnips.values()) URL.revokeObjectURL(snip.url);
      reviewSnips.clear();
      reviewNotes = [];
      renderReviewTray();
      paintReviewMarks();
    }
  }

  /** Keeps a text selection visibly marked while the note box has focus (focus hides the real selection). */
  function setPendingReviewRange(range: Range | null) {
    const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!highlights) return;
    if (range && HighlightCtor) highlights.set('sb-review-pending', new HighlightCtor(range));
    else highlights.delete('sb-review-pending');
  }

  function openReviewComposerFor(
    draft: Omit<ReviewNote, 'id' | 'comment'>,
    rect: AnchorRect,
    beforeAdd?: (id: string, note: ReviewNote) => Promise<ReviewNote>,
    pendingRange?: Range
  ) {
    reviewComposer?.close();
    setPendingReviewRange(pendingRange ?? null);
    reviewComposer = openReviewNoteComposer(document, {
      anchorRect: rect,
      host: rootEl,
      // The quoted piece stays highlighted on the page; only whole-file notes need a name here.
      ...(draft.kind === 'file' ? { label: getFileBasename(draft.path) } : {}),
      onSubmit: (comment) => {
        reviewComposer = null;
        setPendingReviewRange(null);
        clearReviewHover();
        window.getSelection()?.removeAllRanges();
        const note: ReviewNote = { ...draft, id: createReviewNoteId(), comment };
        if (!beforeAdd) {
          commitReviewNotes(addReviewNote(reviewNotes, note));
          return;
        }
        void beforeAdd(note.id, note).then((finalNote) => {
          if (session.reviewMode) commitReviewNotes(addReviewNote(reviewNotes, finalNote));
        });
      },
      onCancel: () => {
        reviewComposer = null;
        setPendingReviewRange(null);
        clearReviewHover();
      },
    });
  }

  /** Marks every note on the open file: exact text for selections, else the row, list item, block or picture. */
  function paintReviewMarks() {
    docEl.querySelectorAll('.sb-review-noted').forEach((n) => n.classList.remove('sb-review-noted'));
    const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    highlights?.delete('sb-review-noted');
    if (session.activeHtmlPage) {
      const marks: HtmlReviewMark[] = session.reviewMode
        ? reviewNotes
            .filter((n) => n.path === session.activePath && n.kind !== 'file')
            .map((n) => ({ kind: n.kind as HtmlReviewMark['kind'], startLine: n.startLine, endLine: n.endLine, text: n.snippet }))
        : [];
      session.activeHtmlPage.setReviewMarks(marks);
      return;
    }
    if (!session.reviewMode || !session.activePath) return;
    const notes = reviewNotes.filter((n) => n.path === session.activePath && n.kind !== 'file');
    if (notes.length === 0) return;
    const blocks = parseSpecBlocks(session.currentText);
    const blockEls = Array.from(docEl.querySelectorAll<HTMLElement>('.sb-block[data-start-line]'));
    const overlapping = (n: ReviewNote) =>
      blockEls.filter((el) => {
        const s = Number(el.dataset.startLine);
        const e = Number(el.dataset.endLine ?? s);
        return n.startLine !== undefined && s <= (n.endLine ?? n.startLine) && n.startLine <= e;
      });
    const ranges: Range[] = [];
    const mark = (el: Element | null | undefined) => el?.classList.add('sb-review-noted');
    for (const n of notes) {
      if (n.kind === 'snip') {
        const els = n.startLine === undefined ? [docEl] : overlapping(n);
        els.forEach((el) => mark(el.querySelector('.sb-diagram-card, img.spec-inline-img, .sb-image-preview img') ?? el));
      } else if (n.kind === 'table') {
        for (const el of overlapping(n)) {
          el.querySelectorAll<HTMLElement>('tbody tr[data-line]').forEach((tr) => {
            const line = Number(tr.dataset.line);
            if (line >= n.startLine! && line <= (n.endLine ?? n.startLine!)) mark(tr);
          });
        }
      } else if (n.kind === 'text') {
        const els = overlapping(n);
        const range = highlights ? findTextRange(els, n.snippet) : null;
        if (range) ranges.push(range);
        else els.forEach(mark);
      } else {
        for (const el of overlapping(n)) {
          const block = blocks.find((b) => b.id === el.dataset.blockId);
          const lis = Array.from(el.querySelectorAll('li'));
          const whole = block && block.startLine === n.startLine && block.endLine === n.endLine;
          const idx =
            block && !whole && lis.length
              ? listItemLineRanges(block.raw).findIndex(
                  (r) => r.start + block.startLine - 1 === n.startLine && r.end + block.startLine - 1 === n.endLine
                )
              : -1;
          mark(idx >= 0 && idx < lis.length ? lis[idx] : el);
        }
      }
    }
    if (highlights && ranges.length) {
      const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
      if (HighlightCtor) highlights.set('sb-review-noted', new HighlightCtor(...ranges));
    }
  }

  /** Range of the first match of `snippet` (whitespace-insensitive) in the text of `els`, or null. */
  function findTextRange(els: HTMLElement[], snippet: string): Range | null {
    const target = snippet.replace(/\s+/g, '');
    if (!target) return null;
    for (const root of els) {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) nodes.push(t as Text);
      // Map every non-space character to its text node and offset, then search the squashed text.
      const map: Array<[Text, number]> = [];
      let squashed = '';
      for (const t of nodes) {
        const v = t.nodeValue ?? '';
        for (let i = 0; i < v.length; i++) {
          if (/\s/.test(v[i])) continue;
          squashed += v[i];
          map.push([t, i]);
        }
      }
      const at = squashed.indexOf(target);
      if (at < 0) continue;
      const [sn, so] = map[at];
      const [en, eo] = map[at + target.length - 1];
      const range = document.createRange();
      range.setStart(sn, so);
      range.setEnd(en, eo + 1);
      return range;
    }
    return null;
  }

  function clearReviewHover() {
    reviewHoverEl?.classList.remove('sb-review-hover');
    reviewHoverEl = null;
  }
  function setReviewHover(next: HTMLElement | null) {
    if (next === reviewHoverEl) return;
    clearReviewHover();
    reviewHoverEl = next;
    next?.classList.add('sb-review-hover');
  }
  /** The piece a click would quote: table row, list item, else the whole block (a paragraph, heading, quote or code). */
  function findReviewHoverTarget(target: Element): HTMLElement | null {
    const blockEl = target.closest('.sb-block[data-block-id]') as HTMLElement | null;
    if (!blockEl || findSnipTarget(target)) return null;
    const piece = target.closest('tbody tr[data-line]') ?? target.closest('li');
    return (piece && blockEl.contains(piece) ? piece : blockEl) as HTMLElement;
  }

  function addReviewNoteFromSelection(): boolean {
    if (!session.activePath) return false;
    const cap = captureSelectionQuote();
    if (!cap) return false;
    const sel = window.getSelection();
    const pendingRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : undefined;
    openReviewComposerFor(
      {
        path: session.activePath,
        kind: cap.tableHeaderMd ? 'table' : 'text',
        startLine: cap.startLine,
        endLine: cap.endLine,
        snippet: cap.snippet,
        tableHeaderMd: cap.tableHeaderMd,
      },
      cap.rect,
      undefined,
      pendingRange
    );
    return true;
  }

  /** Click without a selection: a table body row or list item becomes its own note, anything else a whole-block note. */
  function addReviewNoteFromClick(target: HTMLElement): boolean {
    if (!session.activePath) return false;
    const blockEl = target.closest('.sb-block[data-block-id]') as HTMLElement | null;
    if (!blockEl) return false;
    const rowEl = target.closest('tbody tr[data-line]');
    const tableWrap = rowEl?.closest('.spec-table-wrap');
    if (rowEl && tableWrap) {
      const ths = Array.from(tableWrap.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
      const line = Number(rowEl.getAttribute('data-line'));
      const r = rowEl.getBoundingClientRect();
      openReviewComposerFor(
        {
          path: session.activePath,
          kind: 'table',
          startLine: line,
          endLine: line,
          snippet: tableRowToMarkdown(rowEl),
          tableHeaderMd: `| ${ths.join(' | ')} |\n| ${ths.map(() => ':---').join(' | ')} |`,
        },
        { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
      );
      return true;
    }
    const block =
      parseSpecBlocks(session.currentText).find((b) => b.id === blockEl.dataset.blockId) ??
      (blockEl.dataset.blockIdx !== undefined ? session.renderedBlocks[Number(blockEl.dataset.blockIdx)] : undefined);
    if (!block) {
      const startLine = Number(blockEl.dataset.startLine);
      const endLine = Number(blockEl.dataset.endLine ?? startLine);
      const snippet = (blockEl.textContent ?? '').trim();
      if (!Number.isFinite(startLine) || !snippet) return false;
      const r = blockEl.getBoundingClientRect();
      openReviewComposerFor(
        { path: session.activePath, kind: 'block', startLine, endLine: Number.isFinite(endLine) ? endLine : startLine, snippet },
        { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
      );
      return true;
    }
    const liEl = target.closest('li');
    if (liEl && blockEl.contains(liEl)) {
      const lis = Array.from(blockEl.querySelectorAll('li'));
      const hit = locateListItem(block.raw, block.startLine, lis.indexOf(liEl), lis.length);
      if (hit) {
        const lr = liEl.getBoundingClientRect();
        openReviewComposerFor(
          { path: session.activePath, kind: 'block', startLine: hit.startLine, endLine: hit.endLine, snippet: hit.snippet },
          { top: lr.top, left: lr.left, bottom: lr.bottom, right: lr.right }
        );
        return true;
      }
    }
    const r = blockEl.getBoundingClientRect();
    openReviewComposerFor(
      { path: session.activePath, kind: 'block', startLine: block.startLine, endLine: block.endLine, snippet: block.raw },
      { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
    );
    return true;
  }

  async function blobToBase64(blob: Blob): Promise<string> {
    return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
  }

  async function copyReviewSnipImage(id: string) {
    const snip = reviewSnips.get(id);
    if (!snip) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': snip.blob })]);
      saveStatusEl.textContent = 'Snip copied as image';
    } catch {
      saveStatusEl.textContent = 'This window cannot copy images; paste the snip file path instead';
    }
  }

  function snipSlug(text: string): string {
    return (
      text
        .toLowerCase()
        .replace(/\.[a-z0-9]+$/, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'snip'
    );
  }

  /** Raw (markdown) source of an inline image, kept before its src is swapped for a resolved URL. */
  async function readSnipImageBytes(target: SnipTarget): Promise<Uint8Array | undefined> {
    if (target.kind !== 'img' || !adapter.readBinary || !session.activePath) return undefined;
    const raw = target.el.dataset.rawSrc ?? '';
    const rel = raw && !/^(https?:|data:|blob:)/i.test(raw) ? raw : target.el.closest('.sb-image-preview') ? session.activePath : '';
    if (!rel) return undefined;
    try {
      return rel === session.activePath ? await adapter.readBinary(session.activePath) : await adapter.readBinary(rel, session.activePath);
    } catch {
      return undefined;
    }
  }

  /** Review mode press on an image or diagram: drag a box to snip it, or click for a whole-embed note. */
  function beginReviewSnip(target: SnipTarget, e: MouseEvent) {
    if (!session.activePath) return;
    const sourcePath = session.activePath;
    const blockEl = target.el.closest('.sb-block[data-block-id]') as HTMLElement | null;
    const block = blockEl ? parseSpecBlocks(session.currentText).find((b) => b.id === blockEl.dataset.blockId) : undefined;
    const isDiagram = target.kind !== 'img';
    const label = isDiagram
      ? (target.el.closest('.sb-diagram-card')?.querySelector('.sb-diagram-title')?.textContent?.trim() ||
          blockEl?.previousElementSibling?.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim() ||
          '')
      : (target.el.getAttribute('alt') || target.el.dataset.rawSrc || getFileBasename(sourcePath)).trim();
    const context = blockEl ? `${isDiagram ? 'diagram' : 'image'}${label ? ` "${label}"` : ''}` : undefined;
    reviewSnipSelection?.cancel();
    reviewSnipSelection = startSnipSelection(document, rootEl, target.el, {
      startPoint: { clientX: e.clientX, clientY: e.clientY },
      onClick: () => {
        reviewSnipSelection = null;
        if (target.kind === 'iframe') session.activeHtmlPage?.setSnipMode(false);
        // Table cells hold small inline previews: a plain click opens the lightbox (drag still snips).
        if (target.kind === 'img' && target.el.closest('td, th')) return target.el.click();
        const wholeEmbedNote = () => {
          if (blockEl) addReviewNoteFromClick(blockEl);
          else {
            const r = target.el.getBoundingClientRect();
            openReviewComposerFor({ path: sourcePath, kind: 'file', snippet: '' }, { top: r.top, left: r.left, bottom: r.bottom, right: r.right });
          }
        };
        // A click on one diagram item (shape, line, note) cites just that item when the diagram can say which.
        const diagramHandle =
          target.kind === 'iframe'
            ? session.diagramHandles.find((h) => h.getIframe() === target.el)
            : target.kind === 'svg'
              ? session.diagramHandles.find((h) => h.getCard().contains(target.el))
              : undefined;
        if (!diagramHandle || (!diagramHandle.isHosted() && target.kind !== 'svg')) return wholeEmbedNote();
        const { clientX, clientY } = e;
        void diagramHandle.pickItemAt(clientX, clientY).then((item) => {
          if (!session.reviewMode || session.activePath !== sourcePath) return;
          if (!item) return wholeEmbedNote();
          openReviewComposerFor(
            {
              path: sourcePath,
              kind: 'block',
              snippet: item.label,
              itemLabel: `${item.kind} "${item.label}", id ${item.itemId}`,
              ...(block ? { startLine: block.startLine, endLine: block.endLine } : {}),
            },
            { top: clientY, left: clientX, bottom: clientY, right: clientX }
          );
        });
      },
      onCancel: () => {
        reviewSnipSelection = null;
        if (target.kind === 'iframe') session.activeHtmlPage?.setSnipMode(false);
      },
      onSelect: ({ region, viewportRect }) => {
        reviewSnipSelection = null;
        if (target.kind === 'iframe') session.activeHtmlPage?.setSnipMode(false);
        void (async () => {
          let captured: { blob: Blob; region: { x: number; y: number; width: number; height: number } };
          try {
            captured = await captureSnip(target, region, { imageBytes: await readSnipImageBytes(target) });
          } catch (err) {
            saveStatusEl.textContent = `Snip failed: ${err instanceof Error ? err.message : String(err)}`;
            return;
          }
          if (!session.reviewMode) return;
          const draft: Omit<ReviewNote, 'id' | 'comment'> = {
            path: sourcePath,
            kind: 'snip',
            snippet: '',
            region: captured.region,
            ...(block ? { startLine: block.startLine, endLine: block.endLine } : {}),
            ...(context ? { context } : {}),
          };
          openReviewComposerFor(draft, viewportRect, async (id, note) => {
            reviewSnips.set(id, { blob: captured.blob, url: URL.createObjectURL(captured.blob) });
            if (!adapter.saveReviewSnip) return note;
            reviewSnipSeq += 1;
            const name = `${String(reviewSnipSeq).padStart(2, '0')}-${snipSlug(label || (isDiagram ? 'diagram' : getFileBasename(sourcePath)))}.png`;
            try {
              return { ...note, snipPath: await adapter.saveReviewSnip(name, await blobToBase64(captured.blob)) };
            } catch {
              return note;
            }
          });
        })();
      },
    });
  }

  /** Steps through history; the position goes back when the user stays on a file with unsaved edits. */
  function openHistoryEntry(step: () => NavigationEntry | null) {
    const from = navHistory.getBackList().length;
    const entry = step();
    if (!entry) return;
    updateNavUi();
    void loadFile(entry.path, entry.headingSlug, {
      recordHistory: false,
      onCancel: () => {
        navHistory.goTo(from);
        updateNavUi();
      },
    });
  }

  function navigateBack() {
    openHistoryEntry(() => navHistory.back());
  }

  function navigateForward() {
    openHistoryEntry(() => navHistory.forward());
  }

  /** Reads the file list and the specs from the disk again. */
  async function refreshFiles() {
    if (adapter.refreshFiles) {
      // The host then reports that everything changed, to this page too.
      await adapter.refreshFiles().catch(() => undefined);
      return;
    }
    specSource?.drop();
    await fileBrowser.reload();
  }

  async function reloadCurrentPage() {
    if (hasUnsavedEdits()) {
      const ok = window.confirm('Reload page and discard unsaved changes?');
      if (!ok) return;
    }
    if (session.activeEditor) {
      session.activeEditor.handle.cancel?.();
      session.activeEditor = null;
      session.editingBlockId = null;
      session.activeEditorDirty = false;
      setEditingToolbar(false);
    }
    session.isDirty = false;
    updateSaveUi();
    if (session.activePath) {
      diagramPark.evict(session.activePath);
      destroyAllDiagrams();
      await Promise.all([refreshFiles(), loadFile(session.activePath, undefined, { recordHistory: false })]);
      flashStatus('Reloaded');
    } else {
      await refreshFiles();
      activeHomePage?.update(buildHomePageData());
    }
  }

  function saveCurrent() {
    if (!session.isDirty && !session.activeEditorDirty && dirtyDiagramHandles().length > 0) {
      void saveDirtyDiagrams();
      return;
    }
    if (!session.isDirty && !session.activeEditorDirty && session.activePath && !isMarkdownFile(session.activePath) && session.diagramHandles.length > 0) {
      return;
    }
    void saveToDisk();
  }

  saveBtnEl.addEventListener('click', saveCurrent);
  function hasUnsavedEdits(): boolean {
    return shouldPromptBeforeUnload({
      isDirty: session.isDirty,
      activeEditorDirty: session.activeEditorDirty,
      hasDirtyDiagrams: dirtyDiagramHandles().length > 0,
    });
  }

  // Web version: closing or reloading the page with unsaved edits asks first.
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedEdits()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  cancelBtnEl.addEventListener('click', () => cancelWholeFile());
  undoBtnEl.addEventListener('click', () => performUndo());
  redoBtnEl.addEventListener('click', () => performRedo());
  navBackBtnEl.addEventListener('click', () => navigateBack());
  navForwardBtnEl.addEventListener('click', () => navigateForward());

  // The side buttons of a mouse go back and forward, as in a web browser. The file list and the
  // preview sheet handle them first for their own history.
  const onMouseHistoryButton = (e: MouseEvent) => {
    if (e.button !== 3 && e.button !== 4) return;
    const overlay = activeSpotlight?.handle.isOpen() || document.querySelector('[aria-modal="true"], .sb-lightbox-backdrop');
    const entry = e.button === 3 ? navHistory.peekBack() : navHistory.peekForward();
    // Nothing to go to: the web browser may leave the page.
    if (!overlay && !entry) return;
    e.preventDefault();
    if (overlay || e.type !== 'mouseup') return;
    if (e.button === 3) navigateBack();
    else navigateForward();
  };
  const mouseHistoryEl: HTMLElement | Document = isContainerScroller ? container : document;
  mouseHistoryEl.addEventListener('mousedown', onMouseHistoryButton as EventListener);
  mouseHistoryEl.addEventListener('mouseup', onMouseHistoryButton as EventListener);
  navReloadBtnEl.addEventListener('click', () => {
    void reloadCurrentPage();
  });
  container.querySelector('#sb-open-default-viewer-btn')?.addEventListener('click', () => {
    setSettingsOpen(false);
    if (session.activePath && adapter.openSourceFile) {
      void adapter.openSourceFile(session.activePath, session.activePath);
    }
  });
  container.querySelector('#sb-open-native-app-btn')?.addEventListener('click', () => {
    setSettingsOpen(false);
    if (session.activePath && adapter.openExternal) {
      void adapter.openExternal(session.activePath, session.activePath);
    }
  });
  accessHistoryBtnEl.addEventListener('click', () => {
    setSettingsOpen(false);
    toggleHistoryView();
  });

  async function renderMermaidSvgForExport(code: string): Promise<string | null> {
    try {
      const mod = await import('mermaid');
      const mmd = (mod as { default?: { initialize?: (cfg: Record<string, unknown>) => void; render?: (id: string, text: string) => Promise<{ svg: string }> } }).default;
      if (!mmd || typeof mmd.render !== 'function') return null;
      mmd.initialize?.({ startOnLoad: false, theme: 'default', securityLevel: 'strict' });
      const res = await mmd.render(`sb-exp-mmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, code);
      return DOMPurify.sanitize(res.svg, { USE_PROFILES: { svg: true, svgFilters: true } });
    } catch {
      return null;
    }
  }

  async function resolveImageDataUrlForExport(rawSrc: string): Promise<string | null> {
    const matchingImg = Array.from(docEl.querySelectorAll<HTMLImageElement>('img')).find(
      (img) => img.getAttribute('data-sb-raw-src') === rawSrc || img.getAttribute('src') === rawSrc
    );
    const fetchUrl = matchingImg?.src || rawSrc;
    if (!fetchUrl) return null;
    try {
      const resp = await fetch(fetchUrl);
      if (!resp.ok) return null;
      const blob = await resp.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }

  async function handleExportHtml() {
    if (!session.activePath || !isMarkdownFile(session.activePath)) {
      flashStatus('Open a Markdown file to export HTML.');
      return;
    }
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    flashStatus('Building HTML export…');
    try {
      const { collectLoadedDocumentCss, exportMarkdownToHtml } = await import('../export/htmlExporter.ts');
      const docPath = session.activePath;
      const exported = await exportMarkdownToHtml({
        markdown: session.currentText,
        sourcePath: docPath,
        loadedCss: collectLoadedDocumentCss(document),
        readLinkedFile: async (relPath) => {
          if (htmlDiagrams[relPath] !== undefined) return htmlDiagrams[relPath];
          try {
            const map = await adapter.readHtmlDiagrams(docPath, [relPath]);
            return map[relPath] ?? null;
          } catch {
            return null;
          }
        },
        renderMermaidSvg: renderMermaidSvgForExport,
        resolveImageDataUrl: resolveImageDataUrlForExport,
      });

      if (adapter.exportHtmlFile) {
        const saved = await adapter.exportHtmlFile(exported.suggestedFileName, exported.html);
        if (saved) flashStatus(`Exported ${exported.suggestedFileName}`);
      } else {
        const blob = new Blob([exported.html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = exported.suggestedFileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        flashStatus(`Exported ${exported.suggestedFileName}`);
      }
    } catch (err) {
      flashStatus(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleImportHtmlContent(htmlContent: string, fileName?: string): Promise<void> {
    if (!session.activePath || !isMarkdownFile(session.activePath)) {
      flashStatus('Open a Markdown file before importing HTML comments.');
      return;
    }
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }

    const {
      applyHtmlCommentImport,
      checkImportSourceMatch,
      extractExportPayloadFromHtml,
      formatImportedCommentsForChat,
      planHtmlCommentImport,
      rebuildHtmlCommentImport,
    } = await import('../export/htmlCommentImport.ts');
    const extracted = extractExportPayloadFromHtml(htmlContent);
    if (!extracted.ok) {
      await showConfirmDialog(container, {
        title: 'Cannot import HTML comments',
        message: extracted.error,
        buttons: [],
      });
      return;
    }

    const payload = extracted.payload;
    const match = checkImportSourceMatch(payload, session.activePath, session.currentText);
    if (!match.isSameFile) {
      const normKnown = session.knownFiles.map((f) => f.replace(/\\/g, '/').replace(/^\.\/+/, ''));
      const sourceExists = Boolean(match.sourcePath && normKnown.includes(match.sourcePath));
      const buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[] = [];
      if (sourceExists) {
        buttons.push({
          id: 'open-source',
          label: `Open ${match.sourcePath} & import`,
          primary: true,
        });
      }
      buttons.push({
        id: 'import-here',
        label: 'Import into current file anyway',
        primary: !sourceExists,
        danger: true,
      });

      const choice = await showConfirmDialog(container, {
        title: 'HTML belongs to a different file',
        message: `"${fileName || 'This HTML file'}" was exported from "${match.sourcePath || '(unknown file)'}", not "${match.currentPath}".`,
        buttons,
      });

      if (choice === 'open-source' && sourceExists) {
        await loadFile(match.sourcePath);
        if (session.activePath !== match.sourcePath) return; // the user chose to stay
        await handleImportHtmlContent(htmlContent, fileName);
        return;
      }
      if (choice !== 'import-here') return;
    }

    const importPath = session.activePath;
    const plan = planHtmlCommentImport(session.currentText, payload);
    if (!plan.hasChanges) {
      flashStatus('No new or updated comments found in this HTML file.');
      return;
    }

    const newReplyCount = plan.updates.reduce((acc, u) => acc + u.addedReplies.length, 0);
    const statusCount = plan.updates.filter((u) => Boolean(u.nextStatus)).length;
    const summaryParts: string[] = [];
    if (plan.newComments.length > 0) {
      summaryParts.push(`${plan.newComments.length} new comment${plan.newComments.length === 1 ? '' : 's'}`);
    }
    if (newReplyCount > 0) {
      summaryParts.push(`${newReplyCount} new ${newReplyCount === 1 ? 'reply' : 'replies'}`);
    }
    if (statusCount > 0) {
      summaryParts.push(`${statusCount} status ${statusCount === 1 ? 'update' : 'updates'}`);
    }

    const previewItems: string[] = [];
    for (const nc of plan.newComments.slice(0, 6)) {
      previewItems.push(`New (L${nc.targetBlockStartLine}): ${nc.authoredText.slice(0, 100)}`);
    }
    for (const upd of plan.updates.slice(0, 6)) {
      for (const r of upd.addedReplies) {
        previewItems.push(`Reply: ${r.slice(0, 100)}`);
      }
      if (upd.nextStatus) {
        previewItems.push(`Status -> ${upd.nextStatus}: ${upd.existing.text.slice(0, 80)}`);
      }
    }

    const fallbackNote =
      plan.unanchoredCount > 0
        ? ` ${plan.unanchoredCount} comment${plan.unanchoredCount === 1 ? '' : 's'} could not match an exact line and will attach to the nearest section.`
        : '';

    const importButtons: { id: string; label: string; primary?: boolean }[] = [];
    if (session.canSendToChat && adapter.sendToChat) {
      importButtons.push({ id: 'import-chat', label: 'Import & Add to Chat', primary: true });
      importButtons.push({ id: 'import-only', label: 'Import into Markdown' });
    } else {
      importButtons.push({ id: 'import-only', label: 'Import into Markdown', primary: true });
    }

    const action = await showConfirmDialog(container, {
      title: 'Import HTML review comments',
      message: `Found ${summaryParts.join(', ')}.${fallbackNote}`,
      sections: previewItems.length > 0 ? [{ heading: 'Incoming feedback', items: previewItems }] : undefined,
      buttons: importButtons,
    });
    if (!action) return;

    // The text may have changed while the dialog was open: plan again from what is there now.
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    const freshPlan = session.activePath === importPath ? rebuildHtmlCommentImport(plan, session.currentText, payload) : null;
    if (!freshPlan) {
      await showConfirmDialog(container, {
        title: 'Comments were not imported',
        message:
          session.activePath === importPath
            ? 'This file changed while the import was waiting, and the comments no longer match it. Import the HTML file again.'
            : 'Another file was opened while the import was waiting. Open the file again and import the HTML file again.',
        buttons: [],
      });
      return;
    }

    const applied = applyHtmlCommentImport(session.currentText, freshPlan);
    mutateCommentsMarkdown(() => applied.markdown);

    if (action === 'import-chat' && adapter.sendToChat && applied.importedItemsForChat.length > 0) {
      const chatText = formatImportedCommentsForChat(session.activePath, applied.importedItemsForChat);
      try {
        await adapter.sendToChat({
          text: chatText,
          filePaths: [session.activePath],
          preserveFocus: false,
        });
        flashStatus(`Imported ${summaryParts.join(', ')} and sent to Chat.`);
        return;
      } catch {
        flashStatus(`Imported ${summaryParts.join(', ')}, but could not send to Chat.`);
        return;
      }
    }

    flashStatus(`Imported ${summaryParts.join(', ')}.`);
  }

  async function handlePickAndImportHtml() {
    if (!session.activePath || !isMarkdownFile(session.activePath)) {
      flashStatus('Open a Markdown file before importing HTML comments.');
      return;
    }
    if (adapter.pickHtmlFile) {
      const picked = await adapter.pickHtmlFile();
      if (picked) await handleImportHtmlContent(picked.content, picked.name);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.html,.htm,text/html';
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      const content = await file.text();
      await handleImportHtmlContent(content, file.name);
    });
    document.body.appendChild(input);
    input.click();
  }

  exportHtmlBtnEl.addEventListener('click', () => {
    setSettingsOpen(false);
    void handleExportHtml();
  });

  importHtmlCommentsBtnEl.addEventListener('click', () => {
    setSettingsOpen(false);
    void handlePickAndImportHtml();
  });
  attachNavHistoryMenu(navBackBtnEl, {
    direction: 'back',
    getItems: () => navHistory.getBackList(),
    boardLabel,
    onJump: (index) => openHistoryEntry(() => navHistory.goTo(index)),
    onOpenFullHistory: () => openHistoryView(),
  });
  attachNavHistoryMenu(navForwardBtnEl, {
    direction: 'forward',
    getItems: () => navHistory.getForwardList(),
    boardLabel,
    onJump: (index) => openHistoryEntry(() => navHistory.goTo(index)),
    onOpenFullHistory: () => openHistoryView(),
  });
  if (adapter.getOpenTabs && adapter.switchToTab) {
    openTabsBtnEl.hidden = false;
    openTabsMenu = attachOpenTabsMenu(openTabsBtnEl, {
      getTabs: () => adapter.getOpenTabs!(),
      onSwitchTab: (tabId) => adapter.switchToTab!(tabId),
      onCloseTab: adapter.closeTab ? (tabId) => adapter.closeTab!(tabId) : undefined,
    });
    if (adapter.onOpenTabsChanged) {
      adapter.onOpenTabsChanged(() => openTabsMenu?.refresh());
    }
  }
  drawerBtnEl.addEventListener('click', () => {
    void toggleDrawer();
  });
  container.querySelector('#sb-drawer-close')?.addEventListener('click', () => {
    if (drawerPinned) {
      drawerPinned = false;
      session.settings = { ...session.settings, drawerPinned: false };
      void adapter.saveSettings(session.settings);
      applyDrawerLayout();
    }
    void toggleDrawer(false);
    drawerBtnEl.focus();
  });
  drawerPinBtnEl?.addEventListener('click', () => {
    drawerPinned = !drawerPinned;
    session.settings = { ...session.settings, drawerPinned };
    void adapter.saveSettings(session.settings);
    applyDrawerLayout();
  });
  function openDrawerOnHover() {
    if (drawerHoverTimer) {
      clearTimeout(drawerHoverTimer);
      drawerHoverTimer = null;
    }
    if (drawerPinned || drawerEl.classList.contains('open')) return;
    void toggleDrawer(true);
  }

  function scheduleDrawerHoverClose() {
    if (
      drawerPinned ||
      drawerEl.classList.contains('is-resizing') ||
      (drawerSearchEl !== null && document.activeElement === drawerSearchEl)
    ) {
      return;
    }
    drawerHoverTimer = setTimeout(() => {
      if (!drawerPinned && !drawerEl.matches(':hover') && !drawerBtnEl.matches(':hover')) {
        void toggleDrawer(false);
      }
    }, 240);
  }

  if (dockedPanel || hostFileList) {
    // No hover-to-open: the docked panel only follows its toolbar button, VS Code has its own sidebar.
    drawerHoverZoneEl.hidden = true;
  } else {
    drawerHoverZoneEl.addEventListener('mouseenter', openDrawerOnHover);
    drawerEl.addEventListener('mouseenter', () => {
      if (drawerHoverTimer) {
        clearTimeout(drawerHoverTimer);
        drawerHoverTimer = null;
      }
    });
    drawerEl.addEventListener('mouseleave', scheduleDrawerHoverClose);
  }

  drawerResizerEl.addEventListener('mousedown', (e) => {
    e.preventDefault();
    drawerEl.classList.add('is-resizing');
    let moveFrame = 0;
    const onMove = (ev: MouseEvent) => {
      drawerWidth = Math.max(200, Math.min(Math.round(window.innerWidth * 0.65), ev.clientX));
      if (moveFrame) return;
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        applyDrawerLayout();
      });
    };
    const onUp = () => {
      cancelAnimationFrame(moveFrame);
      applyDrawerLayout();
      drawerEl.classList.remove('is-resizing');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      session.settings = { ...session.settings, drawerWidth };
      void adapter.saveSettings(session.settings);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });

  rightPanelBtnEl.addEventListener('click', () => {
    const open = !isRightPanelOpen();
    setRightPanelOpen(open);
    if (open && narrowPanelMq?.matches) {
      rightPanelEl.querySelector<HTMLElement>('[data-rp-tab].is-active')?.focus({ preventScroll: true });
    }
  });
  narrowPanelMq?.addEventListener('change', () => {
    narrowPanelOpen = false;
    applyRightPanelLayout();
  });
  // A press on the page closes the panel that covers it. "pointerdown" and not "click", so a text
  // selection or a resize that starts in the panel and ends on the page does not close it.
  mainLayoutEl.addEventListener(
    'pointerdown',
    (e) => {
      if (!narrowPanelMq?.matches || !narrowPanelOpen || rightPanelEl.contains(e.target as Node)) return;
      setRightPanelOpen(false);
    },
    true
  );

  rightPanelEl.addEventListener('mousedown', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.sb-right-panel-resizer')) return;
    e.preventDefault();
    rightPanelEl.classList.add('is-resizing');
    const panelRight = rightPanelEl.getBoundingClientRect().right;
    const onMove = (ev: MouseEvent) => {
      rightPanelWidth = Math.max(RIGHT_PANEL_MIN_WIDTH, Math.min(Math.round(window.innerWidth * 0.55), Math.round(panelRight - ev.clientX)));
      applyRightPanelLayout();
    };
    const onUp = () => {
      rightPanelEl.classList.remove('is-resizing');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      session.settings = { ...session.settings, rightPanelWidth };
      void adapter.saveSettings(session.settings);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });

  settingsPopEl.querySelectorAll('[data-width-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      contentWidth = (btn as HTMLElement).dataset.widthOpt === 'full' ? 'full' : 'centered';
      session.settings = { ...session.settings, contentWidth };
      applyContentWidthLayout();
      void adapter.saveSettings(session.settings);
      setSettingsOpen(false);
    });
  });

  formatBtnEl.addEventListener('click', () => {
    setSettingsOpen(false);
    if (activeCodeView && !activeCodeView.format()) flashStatus('Not valid JSON, nothing changed');
  });

  openSourceBtnEl.addEventListener('click', () => {
    if (session.activePath) void adapter.openSourceFile?.(session.activePath, session.activePath);
  });

  rawDocBtnEl.addEventListener('click', async () => {
    if (!session.activePath || isSpecialView(session.activePath)) return;
    if (!isMarkdownFile(session.activePath)) {
      // Switching a diagram page to raw text (or back) rebuilds it, so ask about its edits first.
      const path = session.activePath;
      if (!(await confirmLeaveDirtyDiagrams()) || session.activePath !== path) return;
    }
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    session.isRawDocMode = !session.isRawDocMode;
    rawDocBtnEl.setAttribute('aria-pressed', String(session.isRawDocMode));
    setSettingsOpen(false);
    actionBar.close();
    if (isMarkdownFile(session.activePath)) {
      renderDocument();
    } else {
      renderNonMarkdownFile(session.activePath);
    }
  });

  // Review mode intercepts pointer input on the document (capture phase) so clicks add notes
  // instead of opening editors; links and section collapse still work.
  const REVIEW_PASSTHROUGH = 'a[href], .sb-collapse-btn, .sb-heading-copy-btn, .sb-wireframe-actions, input, textarea, [contenteditable="true"], .sb-html-page-toolbar, .sb-diagram-fullscreen-btn, .sb-diagram-floating-toolbar, .sb-diagram-shield.is-space-panning, .sb-diagram-shield.is-dragging, .sb-office-cite-btn, .sb-pdf-cite-btn, .sb-preview-header-actions, .sb-image-controls, .sb-viewer-floating-actions, .sb-image-stage.is-space-panning, .sb-image-stage.is-dragging, .sb-lightbox-stage.is-space-panning, .sb-lightbox-stage.is-dragging';
  const isReviewIntercept = (e: Event) =>
    session.reviewMode && !(e.target as HTMLElement | null)?.closest(REVIEW_PASSTHROUGH);
  docEl.addEventListener(
    'mousedown',
    (e) => {
      if (!isReviewIntercept(e)) return;
      if (e.button !== 0) return;
      e.stopPropagation();
      const snipTarget = findSnipTarget(e.target as Element);
      if (snipTarget) {
        e.preventDefault(); // no native image drag / text selection while boxing
        beginReviewSnip(snipTarget, e);
      }
    },
    true
  );
  docEl.addEventListener('mouseover', (e) => {
    if (reviewComposer) return; // keep the piece being noted highlighted while the note box is open
    if (!session.reviewMode || e.buttons !== 0 || reviewSnipSelection) return clearReviewHover();
    const t = e.target as Element | null;
    if (!t || t.closest(REVIEW_PASSTHROUGH)) return clearReviewHover();
    setReviewHover(findReviewHoverTarget(t));
  });
  docEl.addEventListener('mouseleave', () => {
    if (!reviewComposer) clearReviewHover();
  });
  docEl.addEventListener(
    'mouseup',
    (e) => {
      if (!isReviewIntercept(e)) return;
      e.stopPropagation();
      requestAnimationFrame(() => addReviewNoteFromSelection());
    },
    true
  );
  docEl.addEventListener(
    'click',
    (e) => {
      if (!isReviewIntercept(e)) return;
      e.stopPropagation();
      e.preventDefault();
      if (window.getSelection()?.toString().trim()) return; // handled on mouseup
      addReviewNoteFromClick(e.target as HTMLElement);
    },
    true
  );
  reviewBtnEl.addEventListener('click', () => setReviewMode(!session.reviewMode));
  // The host opened a file the spec browser cannot quote from: tell the reviewer in the tray.
  adapter.onReviewNotice?.((relPath) => {
    if (session.reviewMode) reviewTray?.showNotice(formatReviewNotice(relPath));
  });
  // Whole-file/folder note asked for from the VS Code sidebar: anchor near the left edge at the row's vertical position.
  adapter.onAddFileNoteRequest?.((path, anchor) => {
    if (!session.reviewMode || !path) return;
    const top = anchor ? Math.max(48, Math.round(anchor.top)) : Math.round(window.innerHeight / 3);
    const bottom = anchor ? Math.max(top, Math.round(anchor.bottom)) : top;
    const left = anchor ? 8 : Math.max(8, Math.round(window.innerWidth / 2 - 160));
    openReviewComposerFor({ path, kind: 'file', snippet: '' }, { top, left, bottom, right: left });
  });

  wireDetailsHoverOutline();

  docEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const headingCopyBtn = target?.closest('.sb-heading-copy-btn') as HTMLButtonElement | null;
    if (headingCopyBtn && docEl.contains(headingCopyBtn) && session.activePath) {
      e.preventDefault();
      e.stopPropagation();
      const row = headingCopyBtn.closest('.sb-heading-row');
      const headingEl = row?.querySelector('h1, h2, h3, h4, h5, h6') as HTMLElement | null;
      let headingText = '';
      if (headingEl) {
        const clone = headingEl.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.sb-collapse-btn, .sb-heading-copy-btn').forEach((b) => b.remove());
        headingText = (clone.textContent ?? '').trim();
      }
      const slug = slugifyHeading(headingText) || headingCopyBtn.getAttribute('data-heading-slug') || '';
      if (slug) {
        const label = headingText || slug;
        const mdLink = `[${label}](${encodeURI(session.activePath)}#${slug})`;
        void adapter.copyToClipboard(mdLink, `${session.activePath}#${slug}`);
        headingCopyBtn.classList.add('is-copied');
        flashStatus('Copied link to section');
        window.setTimeout(() => headingCopyBtn.classList.remove('is-copied'), 1500);
      }
      return;
    }
    if (
      session.activePath &&
      !isSpecialView(session.activePath) &&
      target &&
      !target.closest('.sb-home')
    ) {
      const headingEl = target.closest('h1, h2, h3, h4, h5, h6, [data-heading-slug]') as HTMLElement | null;
      const blockEl = target.closest('[data-block-index], .sb-block[data-block-idx]') as HTMLElement | null;
      if (headingEl && docEl.contains(headingEl)) {
        const explicitSlug = headingEl.getAttribute('data-heading-slug') || headingEl.id;
        const clone = headingEl.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.sb-collapse-btn').forEach((b) => b.remove());
        const headingText = (clone.textContent ?? '').trim();
        const slug = explicitSlug || slugifyHeading(headingText);
        if (slug) {
          selectedBlockAnchor = { headingSlug: slug };
          selectedBlockLabel = headingText;
          updateAddressBarBookmark();
        }
      } else if (blockEl && docEl.contains(blockEl)) {
        const allBlocks = Array.from(docEl.querySelectorAll<HTMLElement>('[data-block-index], .sb-block[data-block-idx]'));
        const attrIdx = blockEl.getAttribute('data-block-index') ?? blockEl.getAttribute('data-block-idx');
        const domIdx = allBlocks.indexOf(blockEl);
        const blockIndex = domIdx >= 0 ? domIdx : Number(attrIdx);
        const textHint = makeTextHint(blockEl.textContent ?? '');
        if (Number.isInteger(blockIndex) && blockIndex >= 0) {
          selectedBlockAnchor = textHint ? { blockIndex, textHint } : { blockIndex };
          selectedBlockLabel = textHint;
          updateAddressBarBookmark();
        }
      } else if (selectedBlockAnchor) {
        selectedBlockAnchor = null;
        selectedBlockLabel = '';
        updateAddressBarBookmark();
      }
    }

    const anchor = target?.closest('a[data-spec-link="true"], .spec-table-wrap a, .sb-table-editor a') as HTMLAnchorElement | null;
    if (!anchor) {
      handleEmptyMarkdownAreaClick(target, e.clientX, e.clientY);
      return;
    }
    const insideTable = Boolean(anchor.closest('.spec-table-wrap, .sb-table-editor'));
    if (anchor.hasAttribute('data-img-link') && anchor.closest('.sb-editing')) {
      e.preventDefault();
      return;
    }
    if (anchor.closest('.sb-editing') && !insideTable) return;
    if (insideTable && window.getSelection()?.toString().trim()) return;
    void linkController.handleLinkClick(anchor, e);
    if (session.activeEditor && !session.activeEditor.el.contains(anchor)) {
      closeOrCommitActiveEditor();
    }
  });

  function isInlineCursorEditableBlock(block: SpecBlock): boolean {
    if (block.type === 'paragraph') {
      return !/^!\[([^\]]*)\]\(([^)]+)\)$/.test(block.raw.trim());
    }
    return (
      block.type === 'heading' ||
      block.type === 'list' ||
      block.type === 'blockquote' ||
      block.type === 'code'
    );
  }

  function focusNearestEditableBlockEnd(clientX: number, clientY: number): boolean {
    const candidateEls = Array.from(
      docEl.querySelectorAll('.sb-block[data-block-id]:not(.sb-diff-block):not(.sb-section-hidden)')
    ) as HTMLElement[];
    const entries: Array<{ el: HTMLElement; idx: number; rect: DOMRect }> = [];
    for (const el of candidateEls) {
      const idx = Number(el.dataset.blockIdx ?? '-1');
      const block = session.renderedBlocks[idx];
      if (!block || !isInlineCursorEditableBlock(block)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      entries.push({ el, idx, rect });
    }
    if (entries.length === 0) return false;
    const bestIdx = nearestBlockIndex(
      entries.map((entry) => entry.rect),
      clientX,
      clientY
    );
    if (bestIdx < 0) return false;
    const picked = entries[bestIdx];
    if (insertDraft) discardInsertDraft();
    void openBlockEditor(
      picked.el,
      session.renderedBlocks,
      picked.idx,
      undefined,
      undefined,
      'end',
      undefined,
      false,
      { x: picked.rect.right + 1000, y: clientY }
    );
    return true;
  }

  function handleEmptyMarkdownAreaClick(target: HTMLElement | null, clientX: number, clientY: number): void {
    if (
      !target ||
      !target.isConnected ||
      !docEl.classList.contains('sb-doc-markdown') ||
      !session.activePath ||
      session.reviewMode ||
      session.isRawDocMode ||
      session.compareSession ||
      target.closest(
        '.sb-block, .sb-doc-top-accordions, .sb-insert-draft, .sb-empty-add-wrap, .sb-actionbar, .sb-block-gutter, .sb-home, .sb-floating-bar, .sb-move-menu, .sb-right-panel, button, a, input, textarea, select, summary'
      ) ||
      window.getSelection()?.toString().trim()
    ) {
      return;
    }
    const emptyWrap = docEl.querySelector('.sb-empty-add-wrap') as HTMLElement | null;
    if (emptyWrap) {
      if (insertDraft) {
        insertDraft.input.focus();
      } else {
        openInsertDraft(0, emptyWrap, { openMenu: false });
      }
      return;
    }
    focusNearestEditableBlockEnd(clientX, clientY);
  }

  mainLayoutEl?.addEventListener('click', (e) => {
    if (e.target === mainLayoutEl) {
      handleEmptyMarkdownAreaClick(mainLayoutEl, e.clientX, e.clientY);
    }
  });

  // Middle click: open a local link's file in a new tab.
  docEl.addEventListener('auxclick', (e) => {
    const anchor = (e.target as HTMLElement | null)?.closest('a[data-spec-link="true"], .spec-table-wrap a, .sb-table-editor a') as HTMLAnchorElement | null;
    if (anchor) linkController.handleLinkAuxClick(anchor, e);
  });

  // Right click on a link: select the link text so only the selection toolbar shows (it has the
  // link editor); the "Open in…" bar stays hidden. The block context menu below does the rest.
  docEl.addEventListener('contextmenu', (e) => {
    const anchor = (e.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor || !docEl.contains(anchor) || anchor.closest('.sb-link-accordion, .sb-fm-table-host')) return;
    linkController.closeAll();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(anchor);
    sel.removeAllRanges();
    sel.addRange(range);
    hadSelectionAtContextDown = true;
  });

  // Hover a link: show the link address in the native tooltip (no hover toolbar).
  docEl.addEventListener('mouseover', (e) => {
    const anchor = (e.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor || !docEl.contains(anchor)) return;
    const href = anchor.getAttribute('href');
    if (href && !anchor.getAttribute('title')) {
      anchor.setAttribute('title', href);
    }
  });

  async function editLinkInPlace(anchor: HTMLAnchorElement) {
    const href = anchor.getAttribute('href');
    const text = anchor.textContent;
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(anchor);
    sel.removeAllRanges();
    sel.addRange(range);
    let editableEl = await ensureSelectionEditableEl();
    if (!editableEl && session.activeEditor) {
      const cellEditable = anchor.closest('.sb-cell-editable') as HTMLElement | null;
      if (cellEditable && session.activeEditor.el.contains(cellEditable)) {
        cellEditable.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        editableEl =
          (session.activeEditor.el.querySelector('[contenteditable="true"]:focus') as HTMLElement | null) ??
          (cellEditable.getAttribute('contenteditable') === 'true' ? cellEditable : null);
      }
    }
    if (!editableEl) return;
    const live = Array.from(editableEl.querySelectorAll('a')).find(
      (a) => a.getAttribute('href') === href && a.textContent === text
    );
    if (live) {
      const liveRange = document.createRange();
      liveRange.selectNodeContents(live);
      sel.removeAllRanges();
      sel.addRange(liveRange);
    }
    editableEl.focus();
    // Ctrl+K is the editor's own "edit link" shortcut.
    editableEl.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
    );
  }

  let actionBarAnchor: {
    blockId?: string;
    afterLine?: number;
    target?: CommentTarget;
  } = {};

  function buildBlockActionContext(
    block: SpecBlock,
    mode: 'selection' | 'block',
    commonEl?: HTMLElement | null
  ): ActionBarContext {
    const canShowHistory = Boolean(
      adapter.capabilities.gitHistory &&
        adapter.git?.getSelectionLog &&
        session.activePath &&
        session.activePath.toLowerCase().endsWith('.md') &&
        notRepoPath !== session.activePath
    );
    const activeFormats = mode === 'selection' ? detectSelectionFormats(commonEl) : undefined;
    const inTableCell = Boolean(commonEl?.closest('td, th, .sb-cell-editable'));
    if (inTableCell && block.type === 'table') {
      return {
        mode,
        target: 'tableCell',
        canShowHistory,
        activeFormats,
        freezeCols: block.table?.freezeCols ?? 1,
        freezeRows: block.table?.freezeRows ?? 1,
        maxCols: Math.max(1, block.table?.headers.length ?? 1),
        maxRows: Math.max(1, (block.table?.rows.length ?? 0) + 1),
      };
    }

    let target: ActionBarTarget = 'prose';
    let headingDepth: number | undefined;
    let listKind: 'ul' | 'ol' | 'task' | undefined;
    let alertKind: string | undefined;

    switch (block.type) {
      case 'heading':
        target = 'heading';
        headingDepth = block.depth ?? 1;
        break;
      case 'list':
        target = 'list';
        if (/^\s*[-*+]\s+\[[ xX]\]/.test(block.raw)) listKind = 'task';
        else if (/^\s*\d+\.\s+/.test(block.raw)) listKind = 'ol';
        else listKind = 'ul';
        break;
      case 'blockquote': {
        target = 'blockquote';
        const alertMatch = block.raw.match(
          /^\s*>\s*(?:\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]|(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\s*<br\s*\/?>)/i
        );
        if (alertMatch) {
          alertKind = (alertMatch[1] || alertMatch[2]).toUpperCase();
        }
        break;
      }
      case 'table':
        target = 'table';
        break;
      case 'code':
        target = 'code';
        break;
      case 'diagram':
      case 'htmlDiagram':
        target = 'diagram';
        break;
      case 'htmlComment':
      case 'tagged':
        target = 'comment';
        break;
      case 'thematicBreak':
        target = 'divider';
        break;
      default:
        target = 'prose';
        break;
    }

    return {
      mode,
      target,
      canShowHistory,
      headingDepth,
      listKind,
      alertKind,
      activeFormats,
      freezeCols: block.table?.freezeCols ?? 1,
      freezeRows: block.table?.freezeRows ?? 1,
      maxCols: Math.max(1, block.table?.headers.length ?? 1),
      maxRows: Math.max(1, (block.table?.rows.length ?? 0) + 1),
    };
  }

  async function ensureSelectionEditableEl(): Promise<HTMLElement | null> {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const commonEl = common.nodeType === Node.ELEMENT_NODE ? (common as HTMLElement) : common.parentElement;
    if (!commonEl) return null;

    let editableEl = commonEl.closest('[contenteditable="true"]') as HTMLElement | null;
    if (!editableEl && !session.activeEditor) {
      let blockEl = commonEl.closest('.sb-block[data-block-id]') as HTMLElement | null;
      const blockId = blockEl?.dataset.blockId;
      const selectedStr = sel.toString();
      if (blockEl && blockId) {
        if (blockEl.classList.contains('sb-diff-block')) {
          if (blockEl.classList.contains('sb-diff-removed')) return null;
          const activeDiff = diffEntries.find((entry) => entry.newBlock?.id === blockId);
          if (activeDiff) {
            acceptDiffEntry(activeDiff.id);
            recomputeDiffs();
            renderDocument();
            blockEl = docEl.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`) as HTMLElement | null;
            if (!blockEl) return null;
          }
        }
        const blocks = parseSpecBlocks(session.currentText);
        const idx = blocks.findIndex((b) => b.id === blockId);
        const block = idx >= 0 ? blocks[idx] : null;
        if (
          block &&
          block.type !== 'thematicBreak' &&
          block.type !== 'htmlComment' &&
          block.type !== 'tagged' &&
          block.type !== 'htmlDiagram' &&
          block.type !== 'diagram'
        ) {
          let initialCell: { row: number; col: number } | undefined;
          if (block.type === 'table') {
            const cellEl = commonEl.closest('th, td') as HTMLTableCellElement | null;
            const trEl = cellEl?.closest('tr') as HTMLTableRowElement | null;
            if (cellEl && trEl) {
              const isHeader = Boolean(trEl.closest('thead'));
              const rowIdx = isHeader ? -1 : Array.from(trEl.parentElement?.children ?? []).indexOf(trEl);
              initialCell = { row: rowIdx, col: cellEl.cellIndex };
            }
          }
          const preRoot = getEditableContentRoot(blockEl, block.type) ?? blockEl;
          const startOff =
            block.type !== 'table' && preRoot.contains(range.startContainer)
              ? getTextOffsetInElement(preRoot, range.startContainer, range.startOffset)
              : -1;
          const endOff =
            block.type !== 'table' && preRoot.contains(range.endContainer)
              ? getTextOffsetInElement(preRoot, range.endContainer, range.endOffset)
              : -1;
          const rangeLines = block.type === 'table' ? getTableLineRange(blocks, idx) : undefined;
          await openBlockEditor(blockEl, blocks, idx, rangeLines, initialCell);
          editableEl =
            (blockEl.querySelector('[contenteditable="true"]:focus') as HTMLElement | null) ??
            (blockEl.querySelector('[contenteditable="true"]') as HTMLElement | null);
          if (editableEl) {
            if (startOff >= 0 && endOff >= startOff) {
              const sPt = resolveTextOffsetPoint(editableEl, startOff);
              const ePt = resolveTextOffsetPoint(editableEl, endOff);
              const r = document.createRange();
              r.setStart(sPt.node, sPt.offset);
              r.setEnd(ePt.node, ePt.offset);
              sel.removeAllRanges();
              sel.addRange(r);
            } else {
              selectTextInElement(editableEl, selectedStr);
            }
          }
        }
      }
    }
    return editableEl;
  }

  function closeActiveEditorInPlaceIfClean(): boolean {
    if (!session.activeEditor || session.activeEditorDirty || !session.activeEditor.handle.detach) return false;
    session.activeEditor.handle.detach();
    session.editingBlockId = null;
    session.activeEditor = null;
    session.activeEditorDirty = false;
    setEditingToolbar(false);
    updateSaveUi();
    return true;
  }

  function closeOrCommitActiveEditor(): void {
    if (!session.activeEditor) return;
    if (!closeActiveEditorInPlaceIfClean()) {
      session.activeEditor.handle.commit();
    }
  }

  function caretPointFromCoords(x: number, y: number): { node: Node; offset: number } | null {
    const docAny = document as unknown as {
      caretPositionFromPoint?: (cx: number, cy: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (cx: number, cy: number) => Range | null;
    };
    if (typeof docAny.caretPositionFromPoint === 'function') {
      const pos = docAny.caretPositionFromPoint(x, y);
      if (pos) return { node: pos.offsetNode, offset: pos.offset };
    }
    if (typeof docAny.caretRangeFromPoint === 'function') {
      const r = docAny.caretRangeFromPoint(x, y);
      if (r) return { node: r.startContainer, offset: r.startOffset };
    }
    return null;
  }

  function clampRangeEndpointOffset(root: HTMLElement, range: Range, edge: 'start' | 'end'): number {
    const full = document.createRange();
    full.selectNodeContents(root);
    if (edge === 'start') {
      if (range.compareBoundaryPoints(Range.START_TO_START, full) <= 0) return 0;
      if (range.compareBoundaryPoints(Range.START_TO_END, full) >= 0) {
        return getTextOffsetInElement(root, full.endContainer, full.endOffset);
      }
      return getTextOffsetInElement(root, range.startContainer, range.startOffset);
    }
    if (range.compareBoundaryPoints(Range.END_TO_START, full) <= 0) return 0;
    if (range.compareBoundaryPoints(Range.END_TO_END, full) >= 0) {
      return getTextOffsetInElement(root, full.endContainer, full.endOffset);
    }
    return getTextOffsetInElement(root, range.endContainer, range.endOffset);
  }

  function getActiveDocSelection(): {
    sel: Selection;
    range: Range;
    blocks: SpecBlock[];
    slices: SelectedBlockSlice[];
  } | null {
    if (session.isRawDocMode || !session.activePath) return null;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) return null;
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const commonEl = common.nodeType === Node.ELEMENT_NODE ? (common as HTMLElement) : common.parentElement;
    if (
      !commonEl ||
      !docEl.contains(commonEl) ||
      commonEl.closest('.sb-raw-textarea, .sb-raw-doc-textarea, .sb-diff-block, .sb-link-accordion, .sb-table-editor')
    ) {
      return null;
    }
    const blocks = parseSpecBlocks(session.currentText);
    const slices = getSelectedBlockSlices(docEl, blocks, range);
    if (slices.length === 0) return null;
    if (slices.some((s) => s.blockEl.classList.contains('sb-diff-block'))) return null;
    return { sel, range, blocks, slices };
  }

  function extendSelectionFromActiveEditor(dir: 'prev' | 'next'): boolean {
    if (!session.activeEditor) return false;
    const oldBlockEl = session.activeEditor.el;
    const oldStartLine = Number(oldBlockEl.dataset.startLine || '0');
    const oldBlockId = oldBlockEl.dataset.blockId ?? '';
    const editable = oldBlockEl.querySelector('.sb-seamless-editable') as HTMLElement | null;
    const sel = window.getSelection();
    if (!editable || !sel || sel.rangeCount === 0) return false;
    const anchorOffset = getTextOffsetInElement(editable, sel.anchorNode ?? editable, sel.anchorOffset);
    const focusOffset = getTextOffsetInElement(editable, sel.focusNode ?? editable, sel.focusOffset);

    closeOrCommitActiveEditor();

    const refreshedBlocks = parseSpecBlocks(session.currentText);
    const refreshedBlock =
      refreshedBlocks.find((b) => b.startLine === oldStartLine) ??
      refreshedBlocks.find((b) => b.id === oldBlockId);
    const targetEl = refreshedBlock
      ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshedBlock.id)}"]`) as HTMLElement | null)
      : oldBlockEl;
    const contentRoot =
      targetEl && refreshedBlock
        ? getEditableContentRoot(targetEl, refreshedBlock.type) ?? targetEl
        : targetEl;
    if (contentRoot) {
      setSelectionByTextOffsets(contentRoot, anchorOffset, focusOffset);
      if (typeof sel.modify === 'function') {
        sel.modify('extend', dir === 'next' ? 'forward' : 'backward', 'line');
      }
      requestAnimationFrame(updateSelectionBar);
      return true;
    }
    return false;
  }

  function applyCrossBlockReplace(insertText: string, splitAtInsert = false, insertAsBlocks = false): boolean {
    const info = getActiveDocSelection();
    if (!info) return false;
    const { range, blocks, slices } = info;
    if (slices.length === 1 && !isRichTextBlockType(slices[0].block.type)) {
      return false;
    }

    closeOrCommitActiveEditor();

    const firstSlice = slices[0];
    const lastSlice = slices[slices.length - 1];
    const startBoundary = extractBoundaryEdit(
      firstSlice.blockEl,
      firstSlice.block,
      firstSlice.blockIdx,
      range,
      'start'
    );
    const endBoundary = extractBoundaryEdit(
      lastSlice.blockEl,
      lastSlice.block,
      lastSlice.blockIdx,
      range,
      'end'
    );
    const result = replaceCrossBlockSelection(
      session.currentText,
      blocks,
      startBoundary,
      endBoundary,
      insertText,
      splitAtInsert,
      insertAsBlocks
    );

    hideSelectionBar();
    applyDocumentMutation(result.text);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();

    if (result.openCaret) {
      const refreshedBlocks = parseSpecBlocks(session.currentText);
      let targetIdx = refreshedBlocks.findIndex((b) => b.startLine === result.openCaret!.blockStartLine);
      if (targetIdx < 0) {
        targetIdx = refreshedBlocks.findIndex(
          (b) =>
            b.startLine <= result.openCaret!.blockStartLine &&
            b.endLine >= result.openCaret!.blockStartLine
        );
      }
      const targetBlock = targetIdx >= 0 ? refreshedBlocks[targetIdx] : null;
      const targetEl = targetBlock
        ? (docEl.querySelector(`[data-block-id="${CSS.escape(targetBlock.id)}"]`) as HTMLElement | null)
        : null;
      if (
        targetBlock &&
        targetEl &&
        targetBlock.type !== 'thematicBreak' &&
        targetBlock.type !== 'htmlComment' &&
        targetBlock.type !== 'htmlDiagram' &&
        targetBlock.type !== 'diagram'
      ) {
        const tableRange =
          targetBlock.type === 'table' ? getTableLineRange(refreshedBlocks, targetIdx) : undefined;
        const charOffset = result.openCaret.charOffset;
        void openBlockEditor(targetEl, refreshedBlocks, targetIdx, tableRange).then(() => {
          const editable = targetEl.querySelector('.sb-seamless-editable') as HTMLElement | null;
          if (editable) {
            setSelectionByTextOffsets(editable, charOffset, charOffset);
            return;
          }
          const codeTa = targetEl.querySelector('.sb-code-edit-textarea') as HTMLTextAreaElement | null;
          if (codeTa) {
            codeTa.focus();
            const pos = Math.min(charOffset, codeTa.value.length);
            codeTa.setSelectionRange(pos, pos);
          }
        });
      }
    } else {
      window.getSelection()?.removeAllRanges();
    }
    return true;
  }

  function applyCrossBlockFormat(cmd: InlineFormatCommand | 'clear'): boolean {
    const info = getActiveDocSelection();
    if (!info) return false;
    const { sel, range, slices } = info;
    const edits = buildFormattedBlockEdits(slices, range, cmd);
    if (edits.length === 0) return false;

    const firstSlice = slices[0];
    const lastSlice = slices[slices.length - 1];
    const firstRoot = getEditableContentRoot(firstSlice.blockEl, firstSlice.block.type);
    const lastRoot = getEditableContentRoot(lastSlice.blockEl, lastSlice.block.type);
    const firstOffset = firstRoot ? clampRangeEndpointOffset(firstRoot, range, 'start') : 0;
    const lastOffset = lastRoot ? clampRangeEndpointOffset(lastRoot, range, 'end') : 0;
    const firstStartLine = firstSlice.block.startLine;
    const lastStartLine = lastSlice.block.startLine;

    closeOrCommitActiveEditor();

    const nextText = spliceMultipleBlocks(session.currentText, edits);
    if (nextText === session.currentText) return false;

    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();

    const refreshedBlocks = parseSpecBlocks(session.currentText);
    const newFirstBlock = refreshedBlocks.find((b) => b.startLine === firstStartLine);
    const newLastBlock = refreshedBlocks.find((b) => b.startLine === lastStartLine);
    const newFirstEl = newFirstBlock
      ? (docEl.querySelector(`[data-block-id="${CSS.escape(newFirstBlock.id)}"]`) as HTMLElement | null)
      : null;
    const newLastEl = newLastBlock
      ? (docEl.querySelector(`[data-block-id="${CSS.escape(newLastBlock.id)}"]`) as HTMLElement | null)
      : null;
    const newFirstRoot =
      newFirstEl && newFirstBlock ? getEditableContentRoot(newFirstEl, newFirstBlock.type) ?? newFirstEl : null;
    const newLastRoot =
      newLastEl && newLastBlock ? getEditableContentRoot(newLastEl, newLastBlock.type) ?? newLastEl : null;
    if (newFirstRoot && newLastRoot) {
      const sPt = resolveTextOffsetPoint(newFirstRoot, firstOffset);
      const ePt = resolveTextOffsetPoint(newLastRoot, lastOffset);
      const restored = document.createRange();
      restored.setStart(sPt.node, sPt.offset);
      restored.setEnd(ePt.node, ePt.offset);
      sel.removeAllRanges();
      sel.addRange(restored);
      requestAnimationFrame(updateSelectionBar);
    }
    return true;
  }

  async function applySelectionInlineFormat(fmt: InlineFormatCommand, triggerBtn: HTMLElement) {
    const info = getActiveDocSelection();
    if (info && info.slices.length >= 2) {
      applyCrossBlockFormat(fmt);
      return;
    }
    const editableEl = await ensureSelectionEditableEl();
    if (!editableEl) return;
    if (fmt === 'link') {
      const { openLinkPopover } = blockEditorMod ?? (await loadBlockEditor());
      if (!editableEl.isConnected) return;
      openLinkPopover(triggerBtn, editableEl, actionBar.element, () => {
        editableEl?.dispatchEvent(new Event('input', { bubbles: true }));
        actionBar.close();
      });
    } else if (fmt === 'ul' || fmt === 'ol') {
      const isHeadingEditable = /^h[1-6]$/i.test(editableEl.tagName);
      if (isHeadingEditable && actionBarAnchor.blockId) {
        actionBar.close();
        convertBlockById(actionBarAnchor.blockId, fmt === 'ul' ? 'bulletList' : 'orderedList');
        return;
      }
      editableEl.focus();
      document.execCommand(fmt === 'ul' ? 'insertUnorderedList' : 'insertOrderedList', false);
      editableEl.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const { applyInlineFormat } = blockEditorMod ?? (await loadBlockEditor());
      if (!editableEl.isConnected) return;
      applyInlineFormat(editableEl, fmt);
      editableEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  async function applySelectionClearFormatting() {
    const info = getActiveDocSelection();
    if (info && info.slices.length >= 2) {
      applyCrossBlockFormat('clear');
      return;
    }
    const editableEl = await ensureSelectionEditableEl();
    if (!editableEl) return;
    if (clearSelectionFormatting(editableEl)) {
      editableEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function deleteAnchorBlock(): void {
    if (!actionBarAnchor.blockId) return;
    const blocks = parseSpecBlocks(session.currentText);
    const idx = blocks.findIndex((b) => b.id === actionBarAnchor.blockId);
    const block = idx >= 0 ? blocks[idx] : null;
    if (!block) return;
    const range = block.type === 'table' ? getTableLineRange(blocks, idx) : { startLine: block.startLine, endLine: block.endLine };
    deleteRange(range.startLine, range.endLine);
  }

  function getSelectedListItemIndices(blockEl: HTMLElement, range: Range): number[] {
    const listItems = Array.from(blockEl.querySelectorAll('li'));
    const indices: number[] = [];
    listItems.forEach((li, idx) => {
      // Check only this <li>'s own content (ignore nested <ul>/<ol> so selecting a child item never selects its parent).
      const ownIntersects = Array.from(li.childNodes).some((child) => {
        if (child.nodeType === 1 && /^(UL|OL)$/i.test((child as Element).tagName)) {
          return false;
        }
        try {
          return range.intersectsNode(child);
        } catch {
          return false;
        }
      });
      if (ownIntersects) indices.push(idx);
    });
    return indices;
  }

  function applyCrossBlockConvert(kind: ConvertSyntaxKind): boolean {
    if (!session.activePath) return false;
    const info = getActiveDocSelection();
    if (!info || info.slices.length < 2) return false;
    const { sel, range, slices } = info;
    const eol = session.currentText.includes('\r\n') ? '\r\n' : '\n';
    const items: MultiBlockConvertItem[] = slices.map((slice) => ({
      block: slice.block,
      blockIdx: slice.blockIdx,
      ...(slice.block.type === 'list'
        ? { selectedListItemIndices: getSelectedListItemIndices(slice.blockEl, range) }
        : {}),
    }));
    const edits = buildMultiBlockConversionEdits(items, kind, eol);
    if (edits.length === 0) return false;

    closeOrCommitActiveEditor();
    const nextText = spliceMultipleBlocks(session.currentText, edits);
    if (nextText === session.currentText) return false;

    sel.removeAllRanges();
    applyDocumentMutation(nextText);
    recomputeDiffs();
    updateSaveUi();
    renderDocument();
    return true;
  }

  let activeCalloutSlashCleanup: (() => void) | null = null;
  const actionBar = createActionBar(rootEl, {
    onInlineFormat: (cmd, triggerBtn) => {
      applySelectionInlineFormat(cmd, triggerBtn);
    },
    onClearFormatting: () => {
      applySelectionClearFormatting();
    },
    onInsertSyntax: (kind) => {
      activeCalloutSlashCleanup?.();
      activeCalloutSlashCleanup = null;
      discardInsertDraft();
      insertSyntaxBelow(actionBarAnchor.afterLine ?? 0, kind);
    },
    onConvertSyntax: (kind) => {
      if (actionBar.getMode() === 'selection') {
        const info = getActiveDocSelection();
        if (info && info.slices.length >= 2) {
          actionBar.close();
          applyCrossBlockConvert(kind);
          return;
        }
      }
      if (!actionBarAnchor.blockId) return;
      let selectionInput: SelectedBlockConversionInput | undefined;
      if (actionBar.getMode() === 'selection') {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const selectedText = sel.toString();
          const blockEl = docEl.querySelector(
            `[data-block-id="${CSS.escape(actionBarAnchor.blockId)}"]`
          ) as HTMLElement | null;
          if (blockEl) {
            const selectedListItemIndices = getSelectedListItemIndices(blockEl, range);
            selectionInput = {
              selectedText,
              ...(selectedListItemIndices.length > 0 ? { selectedListItemIndices } : {}),
            };
          }
        }
      }
      actionBar.close();
      convertBlockById(actionBarAnchor.blockId, kind, selectionInput);
    },
    onTableAction: (action) => {
      if (!actionBarAnchor.blockId) return;
      quickTableActionById(actionBarAnchor.blockId, action);
    },
    onFreezeTable: (freezeCols, freezeRows) => {
      if (!actionBarAnchor.blockId) return;
      freezeTableById(actionBarAnchor.blockId, freezeCols, freezeRows);
    },
    onAddComment: (commentText) => {
      addCommentAtContext(
        actionBarAnchor.blockId,
        actionBarAnchor.afterLine,
        commentText,
        actionBarAnchor.target
      );
    },
    onQuoteToChat: () => {
      const blocks = parseSpecBlocks(session.currentText);
      const targetBlock = actionBarAnchor.blockId
        ? blocks.find((b) => b.id === actionBarAnchor.blockId) ?? null
        : pendingQuoteBlock;
      performQuote(targetBlock);
    },
    onShowHistory: () => {
      const getSelectionLog = adapter.git?.getSelectionLog;
      if (!session.activePath || !getSelectionLog) return;
      const blocks = parseSpecBlocks(session.currentText);
      const blockIdx = actionBarAnchor.blockId
        ? blocks.findIndex((b) => b.id === actionBarAnchor.blockId)
        : -1;
      const targetBlock = blockIdx >= 0 ? blocks[blockIdx] : pendingQuoteBlock;
      if (!targetBlock) return;
      let startLine = targetBlock.startLine;
      let endLine = targetBlock.endLine;
      let label = `Part history · Lines ${startLine}–${endLine}`;
      if (targetBlock.type === 'heading' && blockIdx >= 0) {
        const range = getSectionLineRange(blocks, blockIdx);
        startLine = range.startLine;
        endLine = range.endLine;
        const headingText = targetBlock.raw.replace(/^#{1,6}\s+/, '').trim();
        label = headingText ? `Part history · ${headingText.slice(0, 32)}` : `Part history · Lines ${startLine}–${endLine}`;
      } else if (actionBarAnchor.target?.kind === 'tableRow' && typeof actionBarAnchor.target.line === 'number') {
        startLine = actionBarAnchor.target.line;
        endLine = actionBarAnchor.target.line;
        label = `Part history · Line ${startLine}`;
      }
      activeSelectionHistory = { startLine, endLine, label };
      const path = session.activePath;
      if (!isRightPanelOpen()) setRightPanelOpen(true);
      panelHistoryOpen = true;
      setRightPanelTab('outline');
      void (async () => {
        const mod = historyPanelMod ?? (await loadHistoryPanel());
        const panel = await ensureHistoryPanelForActiveFile(false);
        if (!panel || path !== session.activePath) return;
        panel.loadSelection(
          (skip) => getSelectionLog(path, { startLine, endLine, skip, limit: mod.HISTORY_PAGE_SIZE }),
          {
            label,
            onShowWholeFile: () => {
              activeSelectionHistory = null;
              exitCompare();
              panel.setScope(null);
              panel.reload();
            },
          }
        );
      })();
      actionBar.close();
    },
    onBookmark: () => {
      if (!session.activePath) return;
      const selText = window.getSelection()?.toString().replace(/\s+/g, ' ').trim() ?? '';
      const blocks = parseSpecBlocks(session.currentText);
      const blockIdx = actionBarAnchor.blockId
        ? blocks.findIndex((b) => b.id === actionBarAnchor.blockId)
        : -1;
      const targetBlock = blockIdx >= 0 ? blocks[blockIdx] : null;
      let anchor: BookmarkAnchor | undefined;
      let label = '';
      if (targetBlock?.type === 'heading') {
        const headingText = targetBlock.raw.replace(/^#{1,6}\s+/, '').trim();
        const slug = slugifyHeading(headingText);
        if (slug) anchor = { headingSlug: slug };
        label = selText.slice(0, 60) || headingText;
      } else if (blockIdx >= 0) {
        const textHint = (selText || targetBlock?.raw.replace(/\s+/g, ' ').trim() || '').slice(0, 80);
        anchor = textHint ? { blockIndex: blockIdx, textHint } : { blockIndex: blockIdx };
        label = (selText || textHint).slice(0, 60);
      } else if (selectedBlockAnchor) {
        anchor = selectedBlockAnchor;
        label = selText.slice(0, 60) || selectedBlockLabel;
      } else if (selText) {
        anchor = { textHint: selText.slice(0, 80) };
        label = selText.slice(0, 60);
      }
      const absPath = toAbsPath(workspaceRoot, session.activePath);
      const existing = findBookmark(session.settings.bookmarks ?? [], absPath, anchor);
      if (existing) {
        void adapter.copyToClipboard(clipboardText(existing), existing.label);
        flashStatus('Already bookmarked · copied path');
        return;
      }
      const finalLabel = label || getFileBasename(session.activePath) || session.activePath;
      let created: Bookmark | null = null;
      updateBookmarkSettings((cur) => {
        const res = addBookmark(cur.bookmarks ?? [], {
          absPath,
          kind: 'file',
          anchor,
          label: finalLabel,
        });
        created = res.bookmark;
        return { ...cur, bookmarks: res.list };
      });
      if (created) {
        void adapter.copyToClipboard(clipboardText(created), finalLabel);
        flashStatus('Bookmarked and copied path');
      }
    },
    onEditBlock: () => {
      if (!actionBarAnchor.blockId) return;
      const blocks = parseSpecBlocks(session.currentText);
      const idx = blocks.findIndex((b) => b.id === actionBarAnchor.blockId);
      const block = idx >= 0 ? blocks[idx] : null;
      const blockEl = docEl.querySelector(
        `[data-block-id="${CSS.escape(actionBarAnchor.blockId)}"]`
      ) as HTMLElement | null;
      if (block && blockEl) {
        const range = block.type === 'table' ? getTableLineRange(blocks, idx) : undefined;
        openBlockEditor(blockEl, blocks, idx, range);
      }
    },
    onDeleteBlock: () => deleteAnchorBlock(),
    onDeleteSelection: () => {
      if (applyCrossBlockReplace('')) return;
      deleteAnchorBlock();
    },
    onOpenInsertBelow: (anchorEl) => {
      openInsertDraft(actionBarAnchor.afterLine ?? 0, anchorEl.closest('.sb-block') as HTMLElement | null, {
        openMenu: true,
      });
    },
  });

  // Floating selection actionbar popup
  function hideSelectionBar() {
    // Caret moves in the new blank line must not close its Add block dropdown.
    if (insertDraft && actionBar.getMode() === 'insert') return;
    actionBar.close();
  }

  function buildSelectionCommentTarget(
    block: SpecBlock,
    blockEl: HTMLElement | null,
    range: Range,
    commonEl: HTMLElement,
    selectedText: string
  ): CommentTarget {
    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as Element)
        : range.startContainer.parentElement;
    const endEl =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? (range.endContainer as Element)
        : range.endContainer.parentElement;

    if (block.type === 'table') {
      const startCell = startEl?.closest('th, td') as HTMLTableCellElement | null;
      const endCell = endEl?.closest('th, td') as HTMLTableCellElement | null;
      const trEl = (startCell ?? commonEl.closest('td, th'))?.closest('tr') as HTMLTableRowElement | null;
      const isHeader = Boolean(trEl?.closest('thead'));
      const rowIdx = trEl ? (isHeader ? -1 : Array.from(trEl.parentElement?.children ?? []).indexOf(trEl)) : undefined;
      const lineNum = Number(trEl?.getAttribute('data-line') || block.startLine);

      if (startCell && endCell && startCell === endCell) {
        const occ = countTextOccurrenceBeforeRange(startCell, range, selectedText);
        return {
          kind: 'tableCell',
          quote: selectedText,
          ...(occ > 1 ? { occ } : {}),
          line: lineNum,
          row: rowIdx,
          col: startCell.cellIndex,
        };
      }
      if (startCell && endCell && startCell.closest('tr') === endCell.closest('tr')) {
        return {
          kind: 'tableRow',
          quote: selectedText,
          line: lineNum,
          row: rowIdx,
        };
      }
      return {
        kind: 'table',
        quote: selectedText,
        line: block.startLine,
      };
    }

    const occ = blockEl ? countTextOccurrenceBeforeRange(blockEl, range, selectedText) : 1;
    return {
      kind: 'text',
      quote: selectedText,
      ...(occ > 1 ? { occ } : {}),
      line: block.startLine,
    };
  }

  function updateSelectionBar() {
    if (session.isRawDocMode) {
      hideSelectionBar();
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) {
      hideSelectionBar();
      return;
    }
    const selectedText = sel.toString().trim();
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const commonEl = common.nodeType === Node.ELEMENT_NODE ? (common as HTMLElement) : common.parentElement;
    if (
      !commonEl ||
      !docEl.contains(commonEl) ||
      commonEl.closest('.sb-raw-textarea, .sb-raw-doc-textarea, .sb-diff-block, .sb-link-accordion')
    ) {
      hideSelectionBar();
      return;
    }
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideSelectionBar();
      return;
    }

    const blocks = parseSpecBlocks(session.currentText);
    const blockEl = commonEl.closest('.sb-block[data-block-id]') as HTMLElement | null;
    const blockId = blockEl?.dataset.blockId;
    const block = blockId ? blocks.find((b) => b.id === blockId) : undefined;
    if (block) {
      actionBarAnchor = {
        blockId: block.id,
        afterLine: block.endLine,
        target: buildSelectionCommentTarget(block, blockEl, range, commonEl, selectedText),
      };
      actionBar.openAtRect(rect, buildBlockActionContext(block, 'selection', commonEl));
      return;
    }

    const slices = getSelectedBlockSlices(docEl, blocks, range);
    if (slices.length === 0 || slices.some((s) => s.blockEl.classList.contains('sb-diff-block'))) {
      hideSelectionBar();
      return;
    }

    if (slices.length === 1) {
      const only = slices[0];
      const targetRoot = getEditableContentRoot(only.blockEl, only.block.type) ?? only.blockEl;
      actionBarAnchor = {
        blockId: only.block.id,
        afterLine: only.block.endLine,
        target: buildSelectionCommentTarget(only.block, only.blockEl, range, targetRoot, selectedText),
      };
      actionBar.openAtRect(rect, buildBlockActionContext(only.block, 'selection', targetRoot));
      return;
    }

    const firstSlice = slices[0];
    const lastSlice = slices[slices.length - 1];
    const hasTextBlocks = slices.some(
      (s) =>
        !s.block.details &&
        !s.block.isLinkDefinition &&
        isRichTextBlockType(s.block.type) &&
        Boolean(getEditableContentRoot(s.blockEl, s.block.type))
    );
    // Comment on text that runs across blocks: remember where it starts (first block) and the last
    // words (final block). The comment sits above the first block.
    const startQuote = selectedTextInBlock(range, firstSlice.blockEl, 'start');
    const endQuote = selectedTextInBlock(range, lastSlice.blockEl, 'end');
    const startOcc = startQuote ? countTextOccurrenceBeforeRange(firstSlice.blockEl, range, startQuote) : 1;
    actionBarAnchor = {
      blockId: firstSlice.block.id,
      afterLine: lastSlice.block.endLine,
      target: {
        kind: 'text',
        quote: startQuote || selectedText,
        ...(startQuote && endQuote ? { endQuote } : {}),
        ...(startOcc > 1 ? { occ: startOcc } : {}),
        line: firstSlice.block.startLine,
      },
    };
    actionBar.openAtRect(rect, {
      mode: 'selection',
      target: 'multiBlock',
      hasTextBlocks,
      activeFormats: hasTextBlocks ? detectCrossBlockFormats(slices, range) : undefined,
    });
  }

  docEl.addEventListener('mouseup', (e) => {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.sb-block-gutter, .sb-section-add-btn, .sb-empty-add-btn, .sb-left-tab, .sb-col-handle-btn, .sb-row-handle-btn, .sb-table-ctx-menu, .sb-collapse-btn, .sb-diagram-bar, .sb-comment-body-badge'
      )
    ) {
      return;
    }
    requestAnimationFrame(updateSelectionBar);
  });
  docEl.addEventListener('keyup', () => requestAnimationFrame(updateSelectionBar));
  document.addEventListener('selectionchange', () => {
    if (actionBar.getMode() !== 'selection') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      if (actionBar.isOpen() && !actionBar.contains(document.activeElement)) {
        const activeTarget = document.activeElement as HTMLElement | null;
        if (!activeTarget?.closest('.sb-block-gutter, .sb-section-add-btn, .sb-empty-add-btn, .sb-link-popover')) {
          hideSelectionBar();
        }
      }
    }
  });

  function selectTextInElement(root: HTMLElement, targetText: string): boolean {
    if (!targetText) return false;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const idx = node.data.indexOf(targetText);
      if (idx >= 0) {
        const r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + targetText.length);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
        return true;
      }
    }
    return false;
  }

  let settingsSubmenuHoverTimer: ReturnType<typeof setTimeout> | null = null;
  const clearSubmenuHoverTimer = () => {
    if (settingsSubmenuHoverTimer !== null) {
      clearTimeout(settingsSubmenuHoverTimer);
      settingsSubmenuHoverTimer = null;
    }
  };
  settingsBtnEl.addEventListener('click', () => {
    setSettingsOpen(!settingsPopEl.classList.contains('open'));
  });
  settingsBtnEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!settingsPopEl.classList.contains('open')) setSettingsOpen(true);
      accessHistoryBtnEl.focus();
    }
  });
  accessHistoryBtnEl.addEventListener('pointerenter', () => {
    clearSubmenuHoverTimer();
    setSettingsSubmenuOpen(false);
  });
  settingsSubmenuWrapEl.addEventListener('pointerenter', () => {
    clearSubmenuHoverTimer();
    setSettingsSubmenuOpen(true);
  });
  settingsSubmenuWrapEl.addEventListener('pointerleave', () => {
    clearSubmenuHoverTimer();
    settingsSubmenuHoverTimer = setTimeout(() => {
      settingsSubmenuHoverTimer = null;
      if (!settingsSubmenuEl.contains(document.activeElement)) {
        setSettingsSubmenuOpen(false);
      }
    }, 180);
  });
  settingsSubmenuBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    setSettingsSubmenuOpen(settingsSubmenuEl.hidden);
  });
  settingsPopEl.addEventListener('keydown', (e) => {
    const active = document.activeElement as HTMLElement | null;
    const inSubmenu = Boolean(active && settingsSubmenuEl.contains(active));
    if (inSubmenu) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setSettingsSubmenuOpen(false);
        settingsSubmenuBtnEl.focus();
      }
      return;
    }
    const items = [accessHistoryBtnEl, settingsSubmenuBtnEl];
    const idx = active ? items.indexOf(active as HTMLButtonElement) : -1;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'ArrowRight' && active === settingsSubmenuBtnEl) {
      e.preventDefault();
      setSettingsSubmenuOpen(true);
      (settingsSubmenuEl.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
    }
  });
  settingsPopEl.querySelectorAll('[data-fs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fs = (btn as HTMLElement).dataset.fs as UserSettings['fontSize'];
      applySettings({ ...session.settings, fontSize: fs });
      void adapter.saveSettings(session.settings);
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-font-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = (btn as HTMLElement).dataset.fontOpt;
      const fontFamily: UserSettings['fontFamily'] =
        raw === 'geist' || raw === 'vscode' ? raw : 'inter';
      applySettings({ ...session.settings, fontFamily });
      void adapter.saveSettings(session.settings);
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-code-font-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = (btn as HTMLElement).dataset.codeFontOpt;
      const codeFontFamily: UserSettings['codeFontFamily'] =
        raw === 'jetbrains' || raw === 'vscode' ? raw : 'open-mono';
      applySettings({ ...session.settings, codeFontFamily });
      void adapter.saveSettings(session.settings);
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = (btn as HTMLElement).dataset.themeOpt as UserSettings['theme'];
      applySettings({ ...session.settings, theme });
      void adapter.saveSettings(session.settings);
      renderDocument();
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-crumb-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applySettings({ ...session.settings, autoHideBreadcrumbs: (btn as HTMLElement).dataset.crumbOpt === 'auto' });
      void adapter.saveSettings(session.settings);
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-diff-flag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const enabled = (btn as HTMLElement).dataset.diffFlag === 'on';
      if (enabled === isOutsideChangeHighlightsEnabled()) {
        setSettingsOpen(false);
        return;
      }
      applySettings({ ...session.settings, outsideChangeHighlights: enabled });
      void adapter.saveSettings(session.settings);
      if (enabled) {
        changesStartRequested = true;
        scheduleChangesStart();
        if (session.activePath && isMarkdownFile(session.activePath)) {
          const path = session.activePath;
          void loadReviewedCopy(path).then((reviewed) => {
            if (session.activePath !== path || !isOutsideChangeHighlightsEnabled()) return;
            hasReviewedCopy = reviewed !== null;
            session.lastReviewedText = reviewed ?? session.currentText;
            recomputeDiffs();
            renderDocument();
          });
        }
      } else {
        clearFlashTimer();
        hasReviewedCopy = false;
        session.lastReviewedText = session.currentText;
        if (!session.compareSession) {
          recomputeDiffs();
          renderDocument();
        }
      }
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-pinned-bm-flag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const enabled = (btn as HTMLElement).dataset.pinnedBmFlag === 'on';
      applySettings({ ...session.settings, pinnedBookmarks: enabled });
      void adapter.saveSettings(session.settings);
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelectorAll('[data-diff-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextDiffMode = (btn as HTMLElement).dataset.diffOpt as DiffDisplayMode;
      applySettings({ ...session.settings, diffMode: nextDiffMode });
      void adapter.saveSettings(session.settings);
      if (diffMode === 'flash' && diffEntries.length > 0) scheduleFlashClear();
      else clearFlashTimer();
      setSettingsOpen(false);
    });
  });
  settingsPopEl.querySelector('#sb-clear-local-data-btn')?.addEventListener('click', () => {
    setSettingsOpen(false);
    void (async () => {
      const choice = await showConfirmDialog(rootEl, {
        title: 'Clear all local data?',
        message:
          'This removes locally saved settings, browsing history, undo history, reviewed copies, and saved folder access. Your workspace files on disk are not affected.',
        buttons: [
          { id: 'cancel', label: 'Cancel' },
          { id: 'clear', label: 'Clear All Local Data', primary: true, danger: true },
        ],
      });
      if (choice !== 'clear') return;
      await adapter.clearAllLocalData?.();
      applySettings({
        fontSize: 'medium',
        fontFamily: 'inter',
        codeFontFamily: 'open-mono',
        theme: 'auto',
        diffMode: 'sticky',
        outsideChangeHighlights: false,
        ideTheme,
      });
      flashStatus('Local data cleared');
      renderDocument();
    })();
  });

  // Task checkboxes are clickable in both reading and editing. Reading: flip that one
  // `[ ]` / `[x]` in the source. Editing: the live editor saves the box's new state.
  docEl.addEventListener(
    'click',
    (e) => {
      const box = (e.target as HTMLElement | null)?.closest('input.spec-task-check') as HTMLInputElement | null;
      if (!box || session.reviewMode || session.isRawDocMode) return;
      e.stopPropagation();
      const blockEl = box.closest('.sb-block[data-block-id]') as HTMLElement | null;
      if (!blockEl) return;
      if (blockEl.classList.contains('sb-editing')) {
        box.toggleAttribute('checked', box.checked);
        box.closest('[contenteditable="true"]')?.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      const startLine = Number(blockEl.dataset.startLine || '0');
      const rel = Number(box.dataset.taskLine || '0');
      if (!startLine || !rel) return;
      const nextText = toggleTaskAtLine(session.currentText, startLine + rel - 1);
      if (nextText === session.currentText) return;
      applyDocumentMutation(nextText);
      recomputeDiffs();
      updateSaveUi();
      renderDocument();
    },
    true
  );

  // Right-click opens the same action bar as a text selection. With nothing highlighted,
  // the whole line under the pointer is selected first, so actions apply to that line.
  let hadSelectionAtContextDown = false;
  docEl.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 2) return;
      const sel = window.getSelection();
      hadSelectionAtContextDown = Boolean(sel && !sel.isCollapsed && sel.toString().trim());
    },
    true
  );

  function selectLineAt(target: HTMLElement, blockEl: HTMLElement): boolean {
    const lineEl = target.closest(
      '.spec-task-row > span:last-child, li, td, th, h1, h2, h3, h4, h5, h6, p, .spec-alert-body, blockquote'
    ) as HTMLElement | null;
    const root =
      lineEl && blockEl.contains(lineEl)
        ? lineEl
        : (blockEl.querySelector('.sb-seamless-editable, .sb-block-content') as HTMLElement | null);
    if (!root || !root.textContent?.trim()) return false;
    const range = document.createRange();
    const taskText = root.tagName === 'LI' ? root.querySelector(':scope > .spec-task-row > span:last-child') : null;
    range.selectNodeContents(taskText ?? root);
    // A list item's own line only: stop before any nested list.
    const nested = root.tagName === 'LI' && !taskText ? root.querySelector(':scope > ul, :scope > ol') : null;
    if (nested) range.setEndBefore(nested);
    const sel = window.getSelection();
    if (!sel) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    return Boolean(sel.toString().trim());
  }

  docEl.addEventListener('contextmenu', (e) => {
    if (!session.activePath || session.isRawDocMode || session.reviewMode) return;
    const target = e.target as HTMLElement;
    // Raw text boxes and diagram frames keep the browser's own menu (copy / paste).
    if (target.closest('textarea, input, iframe, .sb-raw-textarea, .sb-code-edit-textarea')) return;
    const blockEl = target.closest('.sb-block[data-block-id]') as HTMLElement | null;
    if (!blockEl || blockEl.classList.contains('sb-diff-block')) return;
    e.preventDefault();
    const blocks = parseSpecBlocks(session.currentText);
    const block = blocks.find((b) => b.id === blockEl.dataset.blockId);
    if (!block) return;
    pendingQuoteBlock = block;
    const sel = window.getSelection();
    const keepSelection =
      hadSelectionAtContextDown && Boolean(sel && sel.rangeCount > 0 && blockEl.contains(sel.anchorNode));
    if (keepSelection || selectLineAt(target, blockEl)) {
      updateSelectionBar();
      return;
    }
    // Nothing to select (diagram, image, divider): show the block's own actions at the pointer.
    actionBarAnchor = { blockId: block.id, afterLine: block.endLine, target: { kind: 'block', line: block.startLine } };
    actionBar.openAtRect(new DOMRect(e.clientX, e.clientY, 0, 0), {
      ...buildBlockActionContext(block, 'block'),
      anchorEl: blockEl,
    });
  });

  type CrossDragState =
    | {
        kind: 'escape-editor';
        blockEl: HTMLElement;
        blockId: string;
        startLine: number;
        downX: number;
        downY: number;
        escaped: boolean;
        anchorNode: Node | null;
        anchorOffset: number;
      }
    | {
        kind: 'outside-after-rerender';
        downX: number;
        downY: number;
        targetStartLine: number | null;
        nextInitialCell?: { row: number; col: number };
        didDrag: boolean;
      };

  let crossDragState: CrossDragState | null = null;

  function openRefreshedBlockAtStartLine(
    startLine: number,
    initialCell?: { row: number; col: number }
  ): void {
    const refreshedBlocks = parseSpecBlocks(session.currentText);
    const refreshedIdx = refreshedBlocks.findIndex((b) => b.startLine === startLine);
    const refreshedBlock = refreshedIdx >= 0 ? refreshedBlocks[refreshedIdx] : null;
    const refreshedEl = refreshedBlock
      ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshedBlock.id)}"]`) as HTMLElement | null)
      : null;
    if (
      refreshedEl &&
      refreshedBlock &&
      refreshedBlock.type !== 'thematicBreak' &&
      refreshedBlock.type !== 'htmlComment' &&
      refreshedBlock.type !== 'htmlDiagram' &&
      refreshedBlock.type !== 'diagram'
    ) {
      suppressNextClickBlockId = refreshedBlock.id;
      const range =
        refreshedBlock.type === 'table'
          ? getTableLineRange(refreshedBlocks, refreshedIdx)
          : undefined;
      openBlockEditor(refreshedEl, refreshedBlocks, refreshedIdx, range, initialCell);
    }
  }

  document.addEventListener('mousedown', (e) => {
    const target = e.target as HTMLElement;
    crossDragState = null;
    clearArmedDelete();

    if (
      !dockedPanel &&
      !drawerPinned &&
      drawerEl.classList.contains('open') &&
      !drawerEl.contains(target) &&
      !drawerBtnEl.contains(target) &&
      !drawerHoverZoneEl.contains(target)
    ) {
      void toggleDrawer(false);
    }
    if (
      settingsPopEl.classList.contains('open') &&
      !settingsPopEl.contains(target) &&
      !settingsBtnEl.contains(target)
    ) {
      setSettingsOpen(false);
    }

    if (
      actionBar.isOpen() &&
      !actionBar.contains(target) &&
      !target.closest('.sb-block-gutter, .sb-section-add-btn, .sb-empty-add-btn, .sb-insert-draft, .sb-link-popover')
    ) {
      actionBar.close();
    }

    // Click away from an untouched new line: drop it after the click lands, so the page does not shift under the pointer.
    // On an empty document, clicking white space keeps the draft line active and focused instead.
    const draft = insertDraft;
    const isEmptyDocWhiteArea =
      Boolean(docEl.querySelector('.sb-empty-add-wrap')) &&
      docEl.classList.contains('sb-doc-markdown') &&
      docEl.contains(target) &&
      !target.closest('.sb-block, .sb-doc-top-accordions, .sb-home');
    if (
      draft &&
      !draft.el.contains(target) &&
      !actionBar.contains(target) &&
      !isEmptyDocWhiteArea &&
      !target.closest('.sb-block-gutter, .sb-section-add-btn, .sb-empty-add-btn')
    ) {
      const dropLater = () => setTimeout(() => {
        if (insertDraft === draft) discardInsertDraft();
      });
      window.addEventListener('pointerup', dropLater, { once: true });
      window.addEventListener('pointercancel', dropLater, { once: true });
    }

    if (!target.closest('.sb-table-ctx-menu, .sb-col-handle-btn, .sb-row-handle-btn')) {
      closeActiveTableViewMenu?.();
    }

    // Track drags starting inside a visual block editor so dragging past its border escapes cleanly.
    if (
      e.button === 0 &&
      !e.shiftKey &&
      session.activeEditor &&
      session.activeEditor.el.contains(target) &&
      session.activeEditor.el.dataset.blockType !== 'table' &&
      !target.closest(UI_CHROME_SELECTOR) &&
      !target.closest('button, input, textarea')
    ) {
      const editable = session.activeEditor.el.querySelector('.sb-seamless-editable') as HTMLElement | null;
      if (editable) {
        crossDragState = {
          kind: 'escape-editor',
          blockEl: session.activeEditor.el,
          blockId: session.activeEditor.el.dataset.blockId ?? '',
          startLine: Number(session.activeEditor.el.dataset.startLine || '1'),
          downX: e.clientX,
          downY: e.clientY,
          escaped: false,
          anchorNode: null,
          anchorOffset: 0,
        };
      }
      return;
    }

    if (
      session.activeEditor &&
      !session.activeEditor.el.contains(target) &&
      !editHostEl.contains(target) &&
      !target.closest('.sb-table-spotlight-toolbar') &&
      !target.closest('.sb-table-spotlight-close') &&
      !saveBtnEl.contains(target) &&
      !actionBar.contains(target) &&
      !target.closest('.sb-block-gutter') &&
      !target.closest('.sb-section-add-btn, .sb-empty-add-btn') &&
      !target.closest('.sb-floating-bar') &&
      !target.closest('.sb-link-popover') &&
      !target.closest('.sb-link-action-popover') &&
      !target.closest('.sb-link-modal-backdrop') &&
      !target.closest('.sb-table-ctx-menu') &&
      !target.closest('#sb-cancel-btn') &&
      !target.closest('#sb-undo-btn') &&
      !target.closest('#sb-redo-btn') &&
      !target.closest('.sb-link-popover') &&
      !target.closest('.sb-move-menu')
    ) {
      const clickedBlock = target.closest('.sb-block[data-block-id]') as HTMLElement | null;
      const clickedLink = target.closest('a[data-spec-link="true"], .spec-table-wrap a') as HTMLAnchorElement | null;
      const isInteractiveSkip = Boolean(
        clickedLink ||
          target.closest('.sb-collapse-btn, .sb-heading-copy-btn, .sb-left-tab, .sb-section-add-btn, .sb-comment-body-badge, .sb-diagram-bar')
      );

      // Shift+Click from an active editor into another block extends selection across blocks.
      if (
        e.shiftKey &&
        e.button === 0 &&
        clickedBlock &&
        !isInteractiveSkip &&
        docEl.contains(clickedBlock)
      ) {
        const oldEditable = session.activeEditor.el.querySelector('.sb-seamless-editable') as HTMLElement | null;
        const oldStartLine = Number(session.activeEditor.el.dataset.startLine || '1');
        const oldBlockId = session.activeEditor.el.dataset.blockId ?? '';
        const sel = window.getSelection();
        const anchorCharOffset =
          oldEditable && sel && sel.rangeCount > 0 && oldEditable.contains(sel.anchorNode)
            ? getTextOffsetInElement(oldEditable, sel.anchorNode!, sel.anchorOffset)
            : 0;

        e.preventDefault();
        closeOrCommitActiveEditor();

        const refreshedBlocks = parseSpecBlocks(session.currentText);
        const oldBlock =
          refreshedBlocks.find((b) => b.startLine === oldStartLine) ??
          refreshedBlocks.find((b) => b.id === oldBlockId);
        const oldEl = oldBlock
          ? (docEl.querySelector(`[data-block-id="${CSS.escape(oldBlock.id)}"]`) as HTMLElement | null)
          : null;
        const oldRoot =
          oldEl && oldBlock ? getEditableContentRoot(oldEl, oldBlock.type) ?? oldEl : null;
        const focusPt = caretPointFromCoords(e.clientX, e.clientY);
        if (oldRoot && focusPt && docEl.contains(focusPt.node) && sel) {
          const anchorPt = resolveTextOffsetPoint(oldRoot, anchorCharOffset);
          sel.setBaseAndExtent(anchorPt.node, anchorPt.offset, focusPt.node, focusPt.offset);
          suppressNextClickBlockId = clickedBlock.dataset.blockId ?? null;
          requestAnimationFrame(updateSelectionBar);
        }
        return;
      }

      const nextBlockId = clickedBlock && !isInteractiveSkip ? clickedBlock.dataset.blockId ?? null : null;
      let nextInitialCell: { row: number; col: number } | undefined;
      if (clickedBlock?.dataset.blockType === 'table' && nextBlockId) {
        const cellEl = target.closest('th, td') as HTMLTableCellElement | null;
        const trEl = cellEl?.closest('tr') as HTMLTableRowElement | null;
        if (cellEl && trEl) {
          const isHeader = Boolean(trEl.closest('thead'));
          const rowIdx = isHeader ? -1 : Array.from(trEl.parentElement?.children ?? []).indexOf(trEl);
          nextInitialCell = { row: rowIdx, col: cellEl.cellIndex };
        }
      }

      // Clean visual editors detach in place so native drag selection across blocks works untouched.
      if (closeActiveEditorInPlaceIfClean()) {
        return;
      }

      // Keep the clicked link connected until click/auxclick fires; commit() re-renders and detaches it.
      if (clickedLink) {
        return;
      }

      const oldEditedEndLine = Number(session.activeEditor.el.dataset.endLine || '0');
      const oldClickedStartLine = clickedBlock ? Number(clickedBlock.dataset.startLine || '0') : 0;
      const beforeLineCount = session.currentText.split(/\r?\n/).length;

      session.activeEditor.handle.commit();

      if (nextBlockId && oldClickedStartLine > 0) {
        const lineDelta = session.currentText.split(/\r?\n/).length - beforeLineCount;
        const targetStartLine =
          oldClickedStartLine > oldEditedEndLine
            ? oldClickedStartLine + lineDelta
            : oldClickedStartLine;
        if (e.button === 0 && docEl.contains(target)) {
          crossDragState = {
            kind: 'outside-after-rerender',
            downX: e.clientX,
            downY: e.clientY,
            targetStartLine,
            nextInitialCell,
            didDrag: false,
          };
        } else {
          openRefreshedBlockAtStartLine(targetStartLine, nextInitialCell);
        }
      }
    }
  });

  document.addEventListener('mousemove', (e) => {
    if (!crossDragState) return;
    if ((e.buttons & 1) === 0) {
      crossDragState = null;
      return;
    }

    const sel = window.getSelection();
    if (!sel) return;

    if (crossDragState.kind === 'escape-editor') {
      if (!crossDragState.escaped) {
        const rect = crossDragState.blockEl.getBoundingClientRect();
        const hoveredEl = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
        const hoveredBlock = hoveredEl?.closest('.sb-block[data-block-id]') as HTMLElement | null;
        const crossedOtherBlock = Boolean(hoveredBlock && hoveredBlock !== crossDragState.blockEl);
        const leftVertically = e.clientY < rect.top - 4 || e.clientY > rect.bottom + 4;
        if (!crossedOtherBlock && !leftVertically) return;

        const editable = crossDragState.blockEl.querySelector('.sb-seamless-editable') as HTMLElement | null;
        let anchorCharOffset = 0;
        if (editable) {
          if (sel.rangeCount > 0 && editable.contains(sel.anchorNode)) {
            anchorCharOffset = getTextOffsetInElement(editable, sel.anchorNode!, sel.anchorOffset);
          } else {
            const downPt = caretPointFromCoords(crossDragState.downX, crossDragState.downY);
            if (downPt && editable.contains(downPt.node)) {
              anchorCharOffset = getTextOffsetInElement(editable, downPt.node, downPt.offset);
            }
          }
        }

        const oldStartLine = crossDragState.startLine;
        const oldBlockId = crossDragState.blockId;
        closeOrCommitActiveEditor();

        const refreshedBlocks = parseSpecBlocks(session.currentText);
        const refreshedBlock =
          refreshedBlocks.find((b) => b.startLine === oldStartLine) ??
          refreshedBlocks.find((b) => b.id === oldBlockId);
        const refreshedEl = refreshedBlock
          ? (docEl.querySelector(`[data-block-id="${CSS.escape(refreshedBlock.id)}"]`) as HTMLElement | null)
          : crossDragState.blockEl;
        const contentRoot =
          refreshedEl && refreshedBlock
            ? getEditableContentRoot(refreshedEl, refreshedBlock.type) ?? refreshedEl
            : refreshedEl;
        if (!contentRoot) {
          crossDragState = null;
          return;
        }
        const anchorPt = resolveTextOffsetPoint(contentRoot, anchorCharOffset);
        crossDragState.anchorNode = anchorPt.node;
        crossDragState.anchorOffset = anchorPt.offset;
        crossDragState.escaped = true;
      }

      if (crossDragState.anchorNode) {
        const focusPt = caretPointFromCoords(e.clientX, e.clientY);
        if (focusPt && docEl.contains(focusPt.node) && !(focusPt.node as HTMLElement).closest?.(UI_CHROME_SELECTOR)) {
          e.preventDefault();
          sel.setBaseAndExtent(
            crossDragState.anchorNode,
            crossDragState.anchorOffset,
            focusPt.node,
            focusPt.offset
          );
        }
      }
      return;
    }

    if (crossDragState.kind === 'outside-after-rerender') {
      if (!crossDragState.didDrag && Math.hypot(e.clientX - crossDragState.downX, e.clientY - crossDragState.downY) > 4) {
        crossDragState.didDrag = true;
      }
      if (crossDragState.didDrag) {
        const anchorPt = caretPointFromCoords(crossDragState.downX, crossDragState.downY);
        const focusPt = caretPointFromCoords(e.clientX, e.clientY);
        if (anchorPt && focusPt && docEl.contains(anchorPt.node) && docEl.contains(focusPt.node)) {
          e.preventDefault();
          sel.setBaseAndExtent(anchorPt.node, anchorPt.offset, focusPt.node, focusPt.offset);
        }
      }
    }
  });

  document.addEventListener('mouseup', () => {
    const state = crossDragState;
    crossDragState = null;
    if (!state) return;

    if (state.kind === 'escape-editor' && state.escaped) {
      suppressNextClickBlockId = state.blockId;
      requestAnimationFrame(updateSelectionBar);
      return;
    }

    if (state.kind === 'outside-after-rerender') {
      if (state.didDrag) {
        requestAnimationFrame(updateSelectionBar);
      } else if (!window.getSelection()?.toString().trim() && state.targetStartLine !== null) {
        openRefreshedBlockAtStartLine(state.targetStartLine, state.nextInitialCell);
      }
    }
  });

  let docAllSelected = false;
  let selectingWholeDoc = false;
  let docPlainTextPasteUntil = 0;
  document.addEventListener('selectionchange', () => {
    if (!selectingWholeDoc) docAllSelected = false;
  });

  document.addEventListener('copy', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"], .sb-table-editor, .cm-editor')) return;
    if (!docEl.classList.contains('sb-doc-markdown') || session.isRawDocMode) return;
    let md = '';
    if (docAllSelected) {
      md = session.currentText;
    } else {
      const info = getActiveDocSelection();
      if (!info) return;
      md = extractSelectionMarkdown(session.currentText, info.slices, info.range, {
        allBlocks: info.blocks,
        includeHidden: true,
      });
    }
    if (!md) return;
    e.preventDefault();
    if (e.clipboardData) {
      e.clipboardData.setData('text/plain', md);
    } else if (session.activePath) {
      void adapter.copyToClipboard(md, session.activePath);
    }
  });

  document.addEventListener('cut', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"], .sb-table-editor, .cm-editor')) return;
    if (!docEl.classList.contains('sb-doc-markdown') || session.isRawDocMode || session.compareSession) return;
    if (docAllSelected) {
      if (!session.currentText) return;
      e.preventDefault();
      if (e.clipboardData) {
        e.clipboardData.setData('text/plain', session.currentText);
      } else if (session.activePath) {
        void adapter.copyToClipboard(session.currentText, session.activePath);
      }
      docAllSelected = false;
      closeOrCommitActiveEditor();
      hideSelectionBar();
      applyDocumentMutation('');
      recomputeDiffs();
      updateSaveUi();
      renderDocument();
      window.getSelection()?.removeAllRanges();
      return;
    }
    const info = getActiveDocSelection();
    if (!info) return;
    if (info.slices.length === 1 && !isRichTextBlockType(info.slices[0].block.type)) return;
    const selectedMd = extractSelectionMarkdown(session.currentText, info.slices, info.range, {
      allBlocks: info.blocks,
      includeHidden: true,
    });
    if (!selectedMd) return;
    e.preventDefault();
    if (e.clipboardData) {
      e.clipboardData.setData('text/plain', selectedMd);
    } else if (session.activePath) {
      void adapter.copyToClipboard(selectedMd, session.activePath);
    }
    applyCrossBlockReplace('');
  });

  document.addEventListener('paste', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"], .sb-table-editor, .cm-editor')) return;
    if (!docEl.classList.contains('sb-doc-markdown') || session.isRawDocMode || session.compareSession || !session.activePath) return;

    const info = getActiveDocSelection();
    const canReplaceSelection = Boolean(
      info && (info.slices.length > 1 || isRichTextBlockType(info.slices[0].block.type))
    );
    const isEmptyDoc = !session.currentText.trim();
    if (!docAllSelected && !canReplaceSelection && !isEmptyDoc) return;

    const plainTextOnly = Date.now() <= docPlainTextPasteUntil;
    docPlainTextPasteUntil = 0;

    const dt = e.clipboardData;
    const html = dt?.getData('text/html') ?? '';
    const text = dt?.getData('text/plain') ?? '';
    const selectedText = canReplaceSelection && info ? info.sel.toString() : '';

    const applyDocPasteResult = (result: ReturnType<ClipboardToMarkdownModule['convertClipboardToMarkdown']>) => {
      if (result.kind === 'empty') return;
      if (result.kind === 'markdownWithWarnings') {
        for (const w of result.warnings) flashStatus(w);
      }
      const applyMarkdown = (md: string, insertAsBlocks: boolean) => {
        if (!md) return;
        if (docAllSelected) {
          docAllSelected = false;
          hideSelectionBar();
          applyDocumentMutation(md);
          recomputeDiffs();
          updateSaveUi();
          renderDocument();
          return;
        }
        if (canReplaceSelection) {
          applyCrossBlockReplace(md, false, insertAsBlocks);
          return;
        }
        if (isEmptyDoc) {
          insertMarkdownBelow(0, md);
        }
      };

      if (result.kind === 'image') {
        void savePastedImageToMarkdown(result.image, result.alt).then((imgMd) => {
          if (imgMd) applyMarkdown(imgMd, true);
        });
        return;
      }
      const isPlain = result.kind === 'plain';
      const insertAsBlocks =
        result.kind === 'table' ||
        (!isPlain && !result.inlineOnly) ||
        (!isPlain && /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|```|~~~|---+\s*$|\|.*\|)/.test(result.markdown));
      applyMarkdown(result.markdown, insertAsBlocks);
    };

    if (!plainTextOnly && hasClipboardImages(dt)) {
      e.preventDefault();
      const imageFiles = snapshotClipboardImageFiles(dt);
      void loadClipboardToMarkdown().then(async ({ convertClipboardToMarkdown, extractClipboardImages }) => {
        const images = await extractClipboardImages({ files: imageFiles } as unknown as DataTransfer);
        applyDocPasteResult(convertClipboardToMarkdown({ html, text, images, plainTextOnly, selectedText }));
      });
      return;
    }

    if (!html && !text) return;
    if (clipboardToMarkdownMod) {
      const result = clipboardToMarkdownMod.convertClipboardToMarkdown({ html, text, plainTextOnly, selectedText });
      if (result.kind === 'empty') return;
      e.preventDefault();
      applyDocPasteResult(result);
      return;
    }
    e.preventDefault();
    void loadClipboardToMarkdown().then(({ convertClipboardToMarkdown }) => {
      const result = convertClipboardToMarkdown({ html, text, plainTextOnly, selectedText });
      if (result.kind === 'empty') return;
      applyDocPasteResult(result);
    });
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
      docPlainTextPasteUntil = Date.now() + 500;
    }
    if (armedDeleteBlock) {
      if (
        e.key === 'Delete' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.isComposing
      ) {
        e.preventDefault();
        e.stopPropagation();
        executeArmedDelete();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        clearArmedDelete();
        return;
      }
      clearArmedDelete();
    }
    const isSelectAllKey = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a';
    if (isSelectAllKey) {
      const target = e.target as HTMLElement | null;
      const inEditor = Boolean(
        target?.closest('input, textarea, [contenteditable="true"], .sb-table-editor, .cm-editor, [role="dialog"], .sb-popover, .sb-move-menu')
      );
      if (!inEditor && docEl.classList.contains('sb-doc-markdown') && !session.isRawDocMode && !session.compareSession) {
        const sel = window.getSelection();
        if (sel) {
          e.preventDefault();
          e.stopPropagation();
          selectingWholeDoc = true;
          try {
            const range = document.createRange();
            range.selectNodeContents(docEl);
            sel.removeAllRanges();
            sel.addRange(range);
            docAllSelected = true;
          } finally {
            queueMicrotask(() => {
              selectingWholeDoc = false;
            });
          }
          return;
        }
      }
    }
    const isAddressBarKey = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'l';
    const isFindKey = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';
    const isReplaceKey =
      (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'h') ||
      (e.metaKey && e.altKey && e.code === 'KeyF');
    if (isAddressBarKey) {
      e.preventDefault();
      e.stopPropagation();
      addressBar.focus();
    } else if (isFindKey || isReplaceKey) {
      e.preventDefault();
      e.stopPropagation();
      findBar.open(isReplaceKey);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      saveCurrent();
    } else if (changes && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC') {
      e.preventDefault();
      changes.toggle();
    } else if (changes && e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault();
      changes.nextFile(e.code === 'BracketRight' ? 1 : -1);
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b' && !hostFileList) {
      if (!isEditableCtrlBTarget(e.target)) {
        const info = getActiveDocSelection();
        if (info && !e.shiftKey) {
          applyCrossBlockFormat('bold');
          e.preventDefault();
          e.stopPropagation();
        } else {
          e.preventDefault();
          void toggleDrawer();
        }
      }
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'q') {
      e.preventDefault();
      // With a selection: quick quote (or a note in review mode). Without one: start review mode.
      // Only the Exit button (or the toolbar Review button) leaves review mode.
      if (session.reviewMode) {
        addReviewNoteFromSelection();
      } else if (window.getSelection()?.toString().trim()) {
        performQuote(null);
      } else if (session.activePath) {
        setReviewMode(true);
      }
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
      const target = e.target as HTMLElement | null;
      const isEditingText = Boolean(
        target?.closest('input, textarea, [contenteditable="true"]')
      );
      const canFallbackHistory = Boolean(
        session.activeEditor && !session.activeEditorDirty && (e.shiftKey ? docHistory.canRedo() : docHistory.canUndo())
      );
      if (!isEditingText || canFallbackHistory) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) performRedo();
        else performUndo();
      } else {
        // Keep native undo/redo in the active text field without letting VS Code steal the shortcut.
        e.stopPropagation();
      }
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'y') {
      const target = e.target as HTMLElement | null;
      const isEditingText = Boolean(
        target?.closest('input, textarea, [contenteditable="true"]')
      );
      const canFallbackRedo = Boolean(session.activeEditor && !session.activeEditorDirty && docHistory.canRedo());
      if (!isEditingText || canFallbackRedo) {
        e.preventDefault();
        e.stopPropagation();
        performRedo();
      } else {
        e.stopPropagation();
      }
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyH') {
      const target = e.target as HTMLElement | null;
      const isEditingText = Boolean(
        target?.closest('input, textarea, [contenteditable="true"]')
      );
      if (!isEditingText) {
        e.preventDefault();
        openHistoryView();
      }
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
      if (e.defaultPrevented) return;
      if (document.querySelector('.sb-lightbox-backdrop')) {
        closeInlineLightbox?.();
        closeInlineLightbox = null;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (reviewSnipSelection) {
        reviewSnipSelection.cancel();
        reviewSnipSelection = null;
        e.preventDefault();
        return;
      }
      if (openTabsMenu?.isOpen()) {
        openTabsMenu.close();
        openTabsBtnEl.focus();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (settingsPopEl.classList.contains('open')) {
        if (!settingsSubmenuEl.hidden) {
          setSettingsSubmenuOpen(false);
          settingsSubmenuBtnEl.focus();
        } else {
          setSettingsOpen(false);
          settingsBtnEl.focus();
        }
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!dockedPanel && drawerEl.classList.contains('open')) {
        void toggleDrawer(false);
        drawerBtnEl.focus();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (rootEl.querySelector('.sb-link-modal-backdrop, .sb-link-action-popover')) {
        linkController.closeAll(true);
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const escTarget = e.target as HTMLElement | null;
      if (
        narrowPanelMq?.matches &&
        narrowPanelOpen &&
        !rightPanelEl.hidden &&
        !session.activeEditor &&
        !escTarget?.closest('input, textarea, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"]')
      ) {
        setRightPanelOpen(false);
        rightPanelBtnEl.focus();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (session.compareSession && !session.activeEditor && !escTarget?.closest('input, textarea, [contenteditable="true"], [role="dialog"], [role="alertdialog"]')) {
        exitCompare();
        e.preventDefault();
      }
    } else if (!e.isComposing) {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.closest(
          'input, textarea, select, button, [contenteditable="true"], .sb-table-editor, .sb-floating-bar, .sb-actionbar, .sb-drawer, .sb-right-panel, .sb-toolbar, .sb-settings-pop, .sb-ctx-menu'
        )
      ) {
        return;
      }
      const info = getActiveDocSelection();
      if (!info) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (!e.shiftKey && lower === 'i' && applyCrossBlockFormat('italic')) {
          e.preventDefault();
          e.stopPropagation();
        } else if (!e.shiftKey && lower === 'u' && applyCrossBlockFormat('underline')) {
          e.preventDefault();
          e.stopPropagation();
        } else if (!e.shiftKey && lower === 'e' && applyCrossBlockFormat('code')) {
          e.preventDefault();
          e.stopPropagation();
        } else if (e.shiftKey && lower === 'x' && applyCrossBlockFormat('strikethrough')) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (docAllSelected && !session.compareSession && !session.reviewMode) {
          docAllSelected = false;
          closeOrCommitActiveEditor();
          hideSelectionBar();
          applyDocumentMutation('');
          recomputeDiffs();
          updateSaveUi();
          renderDocument();
          window.getSelection()?.removeAllRanges();
          e.preventDefault();
          e.stopPropagation();
        } else if (
          !session.compareSession &&
          !session.reviewMode &&
          info.slices.length === 1 &&
          info.slices[0].block.type === 'table'
        ) {
          const tableEl = info.slices[0].blockEl.querySelector('table');
          const trs = tableEl ? Array.from(tableEl.querySelectorAll('tr')) : [];
          const wholeTableSelected = Boolean(
            tableEl &&
              (info.range.startContainer === tableEl ||
                (info.range.commonAncestorContainer === tableEl &&
                  trs.length > 0 &&
                  trs.every((tr) => info.range.intersectsNode(tr))))
          );
          if (wholeTableSelected) {
            const tableRange = getTableLineRange(info.blocks, info.slices[0].blockIdx);
            hideSelectionBar();
            window.getSelection()?.removeAllRanges();
            deleteRange(tableRange.startLine, tableRange.endLine);
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (applyCrossBlockReplace('')) {
          e.preventDefault();
          e.stopPropagation();
        }
      } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        if (applyCrossBlockReplace('', true)) {
          e.preventDefault();
          e.stopPropagation();
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (applyCrossBlockReplace(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }
  }, true);

  async function openFileWithCompareHead(
    nextPath: string,
    headingSlug?: string | null,
    opts?: { compareHead?: boolean; compareBaseText?: string; compareLabel?: string }
  ) {
    if (nextPath !== session.activePath) {
      await loadFile(nextPath, headingSlug ?? null);
    } else {
      if (!session.isDirty) {
        try {
          const fresh = await adapter.readFile(nextPath);
          if (session.activePath === nextPath && !session.isDirty && fresh !== session.currentText) {
            applyDiskVersion(fresh);
          }
        } catch {
          // Keep current buffer if disk read fails.
        }
      }
      if (headingSlug) {
        scrollToHeadingSlug(headingSlug);
      }
    }
    if (session.activePath !== nextPath) return;
    if (typeof opts?.compareBaseText === 'string') {
      const label = opts.compareLabel || 'Before AI edit';
      ++compareSeq;
      settleActiveEditor();
      clearFlashTimer();
      session.compareSession = {
        hash: 'chat-snapshot',
        shortHash: 'AI edit',
        label,
        baseText: opts.compareBaseText,
        targetText: undefined,
        isCommitCompare: false,
      };
      jumpPill.setMode('compare');
      jumpPill.setCompareInfo({
        shortHash: session.compareSession.shortHash,
        label: session.compareSession.label,
      });
      jumpPill.setLeftOffset(bottomLeftOffset());
      changes?.setSuspended(true);
      recomputeDiffs();
      renderDocument();
      renderNotices();
      return;
    }
    if (adapter.git) {
      let headCommit: GitCommitInfo = {
        hash: 'HEAD',
        shortHash: 'HEAD',
        authorName: '',
        authorDate: '',
        subject: 'Last commit (HEAD)',
      };
      try {
        const log = await adapter.git.getLog(nextPath, { limit: 1 });
        if (log.status === 'ok' && log.changedSinceHead && log.commits[0]) {
          headCommit = log.commits[0];
        }
      } catch {
        // Fall back to empty baseline when the file has no committed version yet.
      }
      if (session.activePath !== nextPath) return;
      await enterCompare(headCommit, { prevCommit: null, isSinceHead: true });
    }
  }

  /** The open file was renamed or moved: unsaved text goes along instead of being saved to the old path. */
  function followMovedFile(nextPath: string, headingSlug?: string | null) {
    if (session.activeEditor) session.activeEditor.handle.commit();
    flushPendingLiveSync();
    const state = captureViewState();
    if (state.dirty) {
      void loadFile(nextPath, headingSlug, { restore: { ...state, path: nextPath }, keepsUnsavedText: true });
    } else {
      void loadFile(nextPath, headingSlug);
    }
  }

  adapter.onSwitchFile?.((nextPath, headingSlug, opts) => {
    if (nextPath && opts?.movedFrom && opts.movedFrom === session.activePath) {
      followMovedFile(nextPath, headingSlug);
      return;
    }
    if (nextPath && (opts?.compareHead || typeof opts?.compareBaseText === 'string') && isMarkdownFile(nextPath)) {
      void openFileWithCompareHead(nextPath, headingSlug, opts);
      return;
    }
    if (nextPath && nextPath !== session.activePath) {
      void loadFile(nextPath, headingSlug);
    } else if (headingSlug) {
      scrollToHeadingSlug(headingSlug);
    }
  });

  adapter.onThemeChanged?.((theme) => {
    ideTheme = theme;
    applySettings({ ...session.settings, ideTheme: theme });
    if (isMermaidFile(session.activePath)) {
      const effectiveTheme = resolveEffectiveTheme();
      session.diagramHandles.forEach((h) => {
        const iframe = h.getIframe();
        if (iframe?.contentWindow) {
          iframe.contentWindow.postMessage({ type: 'set-theme', theme: effectiveTheme }, '*');
        } else {
          h.updateContent(session.currentText);
        }
      });
      return;
    }
    renderDocument();
  });

  // Live "being updated" signal: any write the host reports, for any file.
  if (adapter.onFileActivityBatch) {
    adapter.onFileActivityBatch((events, changedDirs) => {
      fileBrowser.recordActivityBatch(events, changedDirs);
      noteSpecChanges(events.map((ev) => ev.path));
    });
  } else {
    adapter.onFileActivity?.((path, kind = 'changed') => {
      fileBrowser.recordActivity(path, kind);
      noteSpecChanges([path]);
    });
  }
  adapter.onFilesRewritten?.((paths) => {
    fileBrowser.noteRewrittenFiles?.(paths);
    if (paths) noteSpecChanges(paths);
    else specSource?.drop();
  });
  adapter.onTreeChanged?.(() => {
    treeStale = true;
    void fileBrowser.reload();
  });
  adapter.onExpandedDirsChanged?.((dirs) => {
    session.settings = { ...session.settings, expandedDirs: dirs };
    if (fileBrowser.setExpandedDirs(dirs)) {
      fileBrowser.render();
    }
  });
  adapter.onSearchInFolder?.(searchInFolder);
  /** Asked for while the page still opens its first file. */
  let startupBoard: string | null = null;
  adapter.onOpenBoard?.((scope) => {
    if (startupSettled) openBoardView(scope || ALL_SPECS);
    else startupBoard = scope || ALL_SPECS;
  });
  adapter.onSettingsChanged?.((next) => {
    const prevDiffEnabled = isOutsideChangeHighlightsEnabled();
    session.settings = {
      ...session.settings,
      fontSize: next.fontSize ?? session.settings.fontSize,
      fontFamily: next.fontFamily ?? session.settings.fontFamily,
      codeFontFamily: next.codeFontFamily ?? session.settings.codeFontFamily,
      theme: next.theme ?? session.settings.theme,
      diffMode: next.diffMode ?? session.settings.diffMode,
      outsideChangeHighlights: next.outsideChangeHighlights ?? session.settings.outsideChangeHighlights,
      pinnedBookmarks: next.pinnedBookmarks ?? session.settings.pinnedBookmarks,
      bookmarks: next.bookmarks ?? session.settings.bookmarks,
      bookmarkFolders: next.bookmarkFolders ?? session.settings.bookmarkFolders,
      recentBookmarks: next.recentBookmarks ?? session.settings.recentBookmarks,
      recentFiles: next.recentFiles ?? session.settings.recentFiles,
      searchScope: next.searchScope ?? session.settings.searchScope,
      bookmarksOpen: next.bookmarksOpen ?? session.settings.bookmarksOpen,
      bookmarksHeight: next.bookmarksHeight ?? session.settings.bookmarksHeight,
      collapsedBookmarkFolders: next.collapsedBookmarkFolders ?? session.settings.collapsedBookmarkFolders,
      rightPanelCollapsed: next.rightPanelCollapsed ?? session.settings.rightPanelCollapsed,
      rightPanelWidth: next.rightPanelWidth ?? session.settings.rightPanelWidth,
      rightPanelTab: next.rightPanelTab ?? session.settings.rightPanelTab,
      specsOpen: next.specsOpen ?? session.settings.specsOpen,
      specsHeight: next.specsHeight ?? session.settings.specsHeight,
      specFolders: next.specFolders ?? session.settings.specFolders,
      specStatuses: next.specStatuses ?? session.settings.specStatuses,
      specSort: next.specSort ?? session.settings.specSort,
      specView: next.specView ?? session.settings.specView,
      specScope: next.specScope ?? session.settings.specScope,
    };
    fileBrowser.setSpecState?.(session.settings);
    if (session.activePath === BOARD_VIEW_PATH) renderBoardView();
    scheduleStickyUpdate();
    void refreshSpecs();
    applyRootTheme(rootEl, session.settings, ideTheme);
    settingsPopEl.querySelectorAll('[data-fs]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.fs === session.settings.fontSize))
    );
    settingsPopEl.querySelectorAll('[data-font-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.fontOpt === (session.settings.fontFamily ?? 'inter')))
    );
    settingsPopEl.querySelectorAll('[data-code-font-opt]').forEach((b) =>
      b.setAttribute(
        'aria-pressed',
        String((b as HTMLElement).dataset.codeFontOpt === (session.settings.codeFontFamily ?? 'open-mono'))
      )
    );
    settingsPopEl.querySelectorAll('[data-theme-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.themeOpt === (session.settings.theme ?? 'auto')))
    );
    diffMode = session.settings.diffMode ?? 'sticky';
    const nextDiffEnabled = isOutsideChangeHighlightsEnabled();
    settingsPopEl.querySelectorAll('[data-diff-flag]').forEach((b) =>
      b.setAttribute('aria-pressed', String(((b as HTMLElement).dataset.diffFlag === 'on') === nextDiffEnabled))
    );
    const diffModeRowEl = settingsPopEl.querySelector('#sb-diff-mode-row') as HTMLElement | null;
    if (diffModeRowEl) diffModeRowEl.hidden = !nextDiffEnabled;
    settingsPopEl.querySelectorAll('[data-diff-opt]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.diffOpt === diffMode))
    );
    const nextPinnedBmEnabled = Boolean(session.settings.pinnedBookmarks);
    settingsPopEl.querySelectorAll('[data-pinned-bm-flag]').forEach((b) =>
      b.setAttribute('aria-pressed', String(((b as HTMLElement).dataset.pinnedBmFlag === 'on') === nextPinnedBmEnabled))
    );
    changes?.setEnabled(nextDiffEnabled);
    if (prevDiffEnabled && !nextDiffEnabled) {
      clearFlashTimer();
      hasReviewedCopy = false;
      session.lastReviewedText = session.currentText;
      if (!session.compareSession) {
        recomputeDiffs();
        renderDocument();
      }
    } else if (!prevDiffEnabled && nextDiffEnabled) {
      changesStartRequested = true;
      scheduleChangesStart();
      if (session.activePath && isMarkdownFile(session.activePath)) {
        const path = session.activePath;
        void loadReviewedCopy(path).then((reviewed) => {
          if (session.activePath !== path || !isOutsideChangeHighlightsEnabled()) return;
          hasReviewedCopy = reviewed !== null;
          session.lastReviewedText = reviewed ?? session.currentText;
          recomputeDiffs();
          renderDocument();
        });
      }
    }
    fileBrowser.setBookmarksState({
      open: session.settings.bookmarksOpen,
      height: session.settings.bookmarksHeight,
      collapsedFolderIds: session.settings.collapsedBookmarkFolders,
    });
    fileBrowser.setPinnedBookmarksMode?.(nextPinnedBmEnabled);
    refreshBookmarksUi();
    // Another tab opened or closed the side panel: this one follows.
    if (typeof session.settings.rightPanelCollapsed === 'boolean') rightPanelCollapsed = session.settings.rightPanelCollapsed;
    if (typeof session.settings.rightPanelWidth === 'number' && Number.isFinite(session.settings.rightPanelWidth)) rightPanelWidth = session.settings.rightPanelWidth;
    if (session.settings.rightPanelTab === 'outline' || session.settings.rightPanelTab === 'comments') rightPanelTab = session.settings.rightPanelTab;
    applyRightPanelLayout();
  });

  changes = createChangesController(adapter, rootEl, {
    activeFile: () =>
      session.activePath && reviewedCopyPath === session.activePath
        ? { path: session.activePath, reviewed: hasReviewedCopy ? session.lastReviewedText : null, current: session.currentText }
        : null,
    openFile: (path) => loadFile(path),
    jumpTo: (entryId) => {
      const target = docEl.querySelector(`[data-diff-entry="${CSS.escape(entryId)}"]`) as HTMLElement | null;
      jumpPill.setActiveEntry(entryId);
      scrollDiffTargetIntoView(target);
    },
    acceptInPage: (entryId) => {
      session.lastReviewedText = entryId ? acceptBlockDiff(session.lastReviewedText, session.currentText, entryId) : session.currentText;
      if (!entryId || session.lastReviewedText === session.currentText) hasReviewedCopy = true;
      recomputeDiffs();
      renderDocument();
    },
    rejectAllInPage: () => rejectAllToReviewed(),
    leftOffset: () => bottomLeftOffset(),
  });
  changes?.setEnabled(isOutsideChangeHighlightsEnabled());
  let changesStartRequested = false;
  let changesStarted = false;
  let changesStartHandle: number | ReturnType<typeof setTimeout> | null = null;
  let changesStartUsesIdle = false;

  function cancelPendingChangesStart() {
    if (changesStartHandle === null) return;
    if (changesStartUsesIdle) {
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (typeof cic === 'function') cic(changesStartHandle as number);
    } else {
      clearTimeout(changesStartHandle as ReturnType<typeof setTimeout>);
    }
    changesStartHandle = null;
  }

  function scheduleChangesStart() {
    if (!isOutsideChangeHighlightsEnabled() || !changes || changesStarted || changesStartHandle !== null || isPageHidden()) return;
    const run = () => {
      changesStartHandle = null;
      if (!isOutsideChangeHighlightsEnabled() || !changes || changesStarted || isPageHidden()) return;
      changesStarted = true;
      changes.start();
    };
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof ric === 'function') {
      changesStartUsesIdle = true;
      changesStartHandle = ric(run, { timeout: 1500 });
    } else {
      changesStartUsesIdle = false;
      changesStartHandle = setTimeout(run, 150);
    }
  }
  window.addEventListener('resize', () => syncBottomLeftBars(), { passive: true });

  // Closing the tab or window: write any pending reviewed copy now.
  window.addEventListener('pagehide', () => {
    flushReviewedCopySave();
    flushUndoHistorySave();
    flushViewState();
  });
  function hibernateCleanDiagrams() {
    for (const h of lazyDiagramHandles) {
      if (!h.isDirty()) h.hibernate();
    }
    diagramPark.clear();
    clearMermaidSvgCache();
    clearUltimateLayoutCache();
    persistedReviewed.clear();
    headingCache.clear();
    if (hostFileList && document.visibilityState === 'hidden') {
      workspaceTree = [];
      session.knownFiles = [];
      knownFolders = [];
      session.knownPaths = new Set(['']);
      lazyDirCache.clear();
      treeStale = true;
    }
  }
  const OFFSCREEN_HIBERNATE_MARGIN_PX = 2400;
  function hibernateFarOffscreenDiagrams() {
    const mounted = lazyDiagramHandles.filter((h) => h.isMounted() && !h.isDirty());
    if (mounted.length <= MAX_HOT_MOUNTED_DIAGRAMS) return;
    const viewHeight = window.innerHeight || 900;
    // Batch DOM reads before calling hibernate() writes to prevent layout thrashing.
    const candidates: Array<{ handle: LazyDiagramMountHandle; distance: number }> = [];
    for (const handle of mounted) {
      if (handle.isEager()) continue;
      const rect = handle.getCard().getBoundingClientRect?.();
      if (!rect || rect.height <= 0) continue;
      if (rect.bottom < -OFFSCREEN_HIBERNATE_MARGIN_PX) {
        candidates.push({ handle, distance: -OFFSCREEN_HIBERNATE_MARGIN_PX - rect.bottom });
      } else if (rect.top > viewHeight + OFFSCREEN_HIBERNATE_MARGIN_PX) {
        candidates.push({ handle, distance: rect.top - (viewHeight + OFFSCREEN_HIBERNATE_MARGIN_PX) });
      }
    }
    if (candidates.length === 0) return;
    candidates.sort((a, b) => b.distance - a.distance);
    let remainingMounted = mounted.length;
    for (const { handle } of candidates) {
      if (remainingMounted <= MAX_HOT_MOUNTED_DIAGRAMS) break;
      if (handle.hibernate()) remainingMounted--;
    }
  }
  let offscreenDiagramTrimTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleOffscreenDiagramTrim = () => {
    if (offscreenDiagramTrimTimer !== null) clearTimeout(offscreenDiagramTrimTimer);
    offscreenDiagramTrimTimer = setTimeout(() => {
      offscreenDiagramTrimTimer = null;
      hibernateFarOffscreenDiagrams();
    }, 450);
  };
  docEl.addEventListener('scroll', scheduleOffscreenDiagramTrim, { passive: true });
  window.addEventListener('scroll', scheduleOffscreenDiagramTrim, { passive: true });
  adapter.onTrimMemory?.(hibernateCleanDiagrams);
  adapter.onUnloadRequest?.(() => {
    const isFile = Boolean(session.activePath) && session.activePath !== BOARD_VIEW_PATH;
    if (!isFile || !viewStateReady || hasUnsavedEdits() || session.activeEditor || session.reviewMode || session.compareSession) return false;
    flushReviewedCopySave();
    void flushUndoHistorySave();
    flushViewState();
    return true;
  });
  let idleHibernateTimer: ReturnType<typeof setTimeout> | null = null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      cancelPendingChangesStart();
      flushReviewedCopySave();
      flushUndoHistorySave();
      flushViewState();
      if (idleHibernateTimer !== null) clearTimeout(idleHibernateTimer);
      idleHibernateTimer = setTimeout(() => {
        idleHibernateTimer = null;
        hibernateCleanDiagrams();
      }, 20_000);
    } else {
      if (idleHibernateTimer !== null) {
        clearTimeout(idleHibernateTimer);
        idleHibernateTimer = null;
      }
      catchUpAfterHidden();
    }
  });
  function catchUpAfterHidden() {
    if (changesStartRequested && !changesStarted) scheduleChangesStart();
    if (specsStale) {
      specsStale = false;
      void refreshSpecs();
    }
    // Back in view: the watcher may have missed events (a big git checkout), so re-read the file list.
    if (hostFileList && (treeStale || Date.now() - lastTreeFetchMs > 30_000)) {
      void refreshWorkspaceTree().catch(() => {});
    }
    requestAnimationFrame(() => diffOverview.refresh());
    void resyncActiveFileFromDisk();
  }
  // Only background work stops here: an open block editor and mounted diagrams stay as they are, so
  // switching tabs never closes an edit or redraws a diagram.
  adapter.onTabVisibility?.((visible) => {
    if (tabHiddenByHost === !visible) return;
    tabHiddenByHost = !visible;
    if (visible) catchUpAfterHidden();
    else cancelPendingChangesStart();
  });

  // The reviewed copy of the open file changed (accepted in another tab, or links updated after a
  // move): compare against it. The file is re-read with it, so a link update never shows as a change.
  adapter.onReviewedCopyChanged?.((relPath) => {
    if (!isOutsideChangeHighlightsEnabled() || relPath !== session.activePath || reviewedCopyPath !== session.activePath) return;
    void Promise.all([loadReviewedCopy(relPath), adapter.readFile(relPath)]).then(([reviewed, disk]) => {
      if (relPath !== session.activePath || reviewed === null || session.isDirty || session.editingBlockId || session.activeEditorDirty) return;
      hasReviewedCopy = true;
      if (reviewed === session.lastReviewedText && disk === session.currentText) return;
      session.lastReviewedText = reviewed;
      if (disk !== session.currentText) applyDiskVersion(disk);
      else {
        recomputeDiffs();
        renderDocument();
      }
    });
  });

  function handleExternalChange(evt: ExternalChangeEvent) {
    if (evt.path !== session.activePath) return;
    if (isBinaryOrReferencePreview(session.activePath)) {
      void loadFile(session.activePath, undefined, { recordHistory: false });
      return;
    }
    if (isPlainTextFile(session.activePath)) {
      if (!session.isDirty && evt.content !== session.savedText) {
        applyDiskVersion(evt.content);
        void refreshCodeBaseline(session.activePath);
        return;
      }
      // Never reload over unsaved edits: ask first. Disk text we already have (e.g. our own save) needs no question.
      const known = evt.content === session.savedText || evt.content === session.currentText;
      pendingExternal = known ? null : evt.content;
      renderNotices();
      return;
    }
    if (isMermaidFile(session.activePath) || getFileExtension(session.activePath) === '.html') {
      if (evt.content === session.savedText) return; // echo of our own save
      if (getFileExtension(session.activePath) === '.html' && isUltimateDiagramHtml(evt.content) === Boolean(session.activeHtmlPage)) {
        void loadFile(session.activePath, undefined, { recordHistory: false }); // page became a diagram or back
        return;
      }
      if (dirtyDiagramHandles().length > 0) {
        diagramDiskPending = evt.content; // never reload over unsaved diagram edits: ask first
        renderNotices();
        return;
      }
      applyStandaloneDiskVersion(evt.content);
      return;
    }
    // A clean open block editor (clicked while reading) has no unsaved edits; let applyDiskVersion close and reload it.
    if (!session.isDirty && !session.activeEditorDirty) {
      applyDiskVersion(evt.content, evt.htmlDiagrams);
      return;
    }
    // Same text as our buffer (e.g. the echo of our own save): nothing to protect.
    if (evt.content === session.currentText || evt.content === session.savedText) {
      pendingExternal = null;
      renderNotices();
      return;
    }
    // Never apply it over unsaved work; ask first and block saves until answered.
    pendingExternal = evt.content;
    if (evt.htmlDiagrams) htmlDiagrams = evt.htmlDiagrams;
    renderNotices();
  }

  let resyncSeq = 0;
  /** Re-reads the open file on tab focus or after startup in case a watcher event was missed. */
  async function resyncActiveFileFromDisk() {
    const path = session.activePath;
    if (!path || isSpecialView(path) || isBinaryOrReferencePreview(path)) return;
    const seq = ++resyncSeq;
    const loadSeq = activeLoadSeq;
    try {
      const disk = await adapter.readFile(path);
      if (seq !== resyncSeq || loadSeq !== activeLoadSeq || path !== session.activePath) return;
      if (disk === session.savedText) return;
      let nextDiagrams: Record<string, string> | undefined;
      if (isMarkdownFile(path)) {
        const diagramPaths = parseSpecBlocks(disk)
          .filter((b) => b.type === 'htmlDiagram' && b.diagramPath)
          .map((b) => b.diagramPath as string);
        if (diagramPaths.length > 0) {
          nextDiagrams = await adapter.readHtmlDiagrams(path, diagramPaths).catch(() => undefined);
          if (seq !== resyncSeq || loadSeq !== activeLoadSeq || path !== session.activePath) return;
        }
      }
      handleExternalChange({
        path,
        content: disk,
        ...(nextDiagrams ? { htmlDiagrams: nextDiagrams } : {}),
      });
    } catch {
      // Ignore transient read errors during external writes or deletes.
    }
  }

  adapter.onExternalChange(handleExternalChange);

  window.addEventListener('scroll', scheduleStickyUpdate, { passive: true });
  window.addEventListener('scroll', () => {
    pendingHeadingSlug = null;
    scheduleViewStateSave();
    if (isContainerScroller) mainScrollbar.sync();
    else mainScrollbar.flash();
  }, { passive: true });
  if (isContainerScroller) {
    container.addEventListener(
      'scroll',
      () => {
        scheduleStickyUpdate();
        pendingHeadingSlug = null;
        scheduleViewStateSave();
        mainScrollbar.flash();
      },
      { passive: true }
    );
  }
  window.addEventListener(
    'resize',
    () => {
      scheduleStickyUpdate();
      mainScrollbar.sync();
      if (settingsPopEl.classList.contains('open')) positionSettingsPopover();
    },
    { passive: true }
  );

  // ── Tab state (see viewState.ts) ──────────────────────────────────────────

  function captureViewState(): ViewState {
    const anchor = session.activePath && !session.isRawDocMode
      ? captureScrollAnchor(collectVisibleBlockRects(docEl), window.innerHeight)
      : null;
    const reviewInSync = session.lastReviewedText === session.currentText;
    return buildViewState({
      path: session.activePath,
      heading: pendingHeadingSlug,
      isDirty: session.isDirty,
      currentText: session.currentText,
      savedText: session.savedText,
      reviewInSync,
      reviewedText: reviewInSync ? undefined : session.lastReviewedText,
      review: { active: session.reviewMode, notes: reviewNotes, snipSeq: reviewSnipSeq },
      scroll: anchor ? { blockId: anchor.id, offset: anchor.offsetTop, y: window.scrollY } : null,
      collapsed: collapsedHeadings,
      details: toggledDetails,
      raw: session.isRawDocMode,
    });
  }

  function viewStateSignature(text: string): string {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    }
    return `${text.length}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
  }

  function writeViewState() {
    viewStateTimer = null;
    if (!viewStateReady || !adapter.saveViewState) return;
    const state = captureViewState();
    const sig = viewStateSignature(JSON.stringify(state));
    if (sig === lastViewStateSig) return;
    lastViewStateSig = sig;
    adapter.saveViewState(state);
  }

  /** Saves a moment after the last change; the page can be destroyed without warning while hidden. */
  function scheduleViewStateSave() {
    if (!adapter.saveViewState || !viewStateReady || viewStateTimer) return;
    viewStateTimer = setTimeout(writeViewState, 250);
  }

  /** The tab is going away: save right now. A block still being typed in is kept in the buffer first. */
  function flushViewState() {
    if (!adapter.saveViewState || !viewStateReady) return;
    if (viewStateTimer) clearTimeout(viewStateTimer);
    if (session.activeEditor && session.activeEditorDirty) session.activeEditor.handle.commit();
    writeViewState();
  }

  /** Puts the page back to the saved scroll anchor; images and diagrams may still be settling, so it retries once. */
  function restoreScrollPosition(
    saved: { blockId: string; offset: number; y: number },
    relPath: string,
    loadSeq: number
  ) {
    const apply = () => {
      if (loadSeq !== activeLoadSeq || session.activePath !== relPath) return;
      const el = docEl.querySelector<HTMLElement>(`.sb-block[data-block-id="${CSS.escape(saved.blockId)}"]`);
      if (!el || el.classList.contains('sb-section-hidden')) {
        window.scrollTo(0, saved.y);
        return;
      }
      const delta = el.getBoundingClientRect().top - saved.offset;
      if (Math.abs(delta) > 0.5) window.scrollTo(0, Math.max(0, window.scrollY + delta));
    };
    requestAnimationFrame(apply);
    setTimeout(apply, 400);
  }

  adapter.onAccessHistoryChanged?.((next) => {
    accessHistory = next;
    if (!session.activePath && activeHomePage) {
      activeHomePage.update(buildHomePageData());
    }
    if (session.activePath === HISTORY_VIEW_PATH && activeHistoryPage) {
      activeHistoryPage.update({ entries: accessHistory, knownPaths: session.knownPaths });
    }
  });

  void (async () => {
    let loadedSettings: UserSettings;
    let root: string;
    let loadedHistory: AccessHistoryEntry[];
    let initial: string;
    let initialHeading: string | null = null;
    let initialFileText: string | undefined;
    let initialReviewedCopy: string | null | undefined;

    if (adapter.getBootstrap) {
      const boot = await adapter.getBootstrap();
      loadedSettings = boot.settings;
      root = boot.workspaceRoot;
      workspaceName = boot.workspaceName ?? '';
      loadedHistory = boot.accessHistory;
      ideTheme = boot.theme;
      initial = boot.activePath;
      initialHeading = boot.initialHeading;
      initialFileText = boot.initialFileText;
      initialReviewedCopy = boot.initialReviewedCopy;
      // This tab took the place of one that showed the board: Back returns to it.
      if (boot.backBoard) navHistory.push(BOARD_VIEW_PATH, boot.backBoard);
      session.canSendToChat = Boolean(adapter.sendToChat && boot.canSendToChat);
    } else {
      [loadedSettings, root, loadedHistory] = await Promise.all([
        adapter.getSettings(),
        adapter.getWorkspaceRoot ? adapter.getWorkspaceRoot().catch(() => '') : Promise.resolve(''),
        adapter.getAccessHistory ? adapter.getAccessHistory().catch(() => []) : Promise.resolve([]),
      ]);
      if (adapter.getTheme) {
        ideTheme = await adapter.getTheme();
      }
      initial = await adapter.getActivePath();
      if (initial && adapter.consumeInitialHeading) {
        initialHeading = await adapter.consumeInitialHeading(initial);
      }
    }

    accessHistory = loadedHistory;
    workspaceRoot = root;
    applySettings({ ...loadedSettings, ideTheme: loadedSettings.ideTheme ?? ideTheme });
    if (hostFileList && initial) {
      const scheduleTree = () => void refreshWorkspaceTree().catch(() => {});
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(scheduleTree);
      } else {
        setTimeout(scheduleTree, 1500);
      }
    } else {
      void refreshWorkspaceTree().catch(() => {});
    }
    // State from before this page was unloaded. The host's current file wins; edits made on a
    // file that has since been moved still come back (the move keeps the same text).
    const saved = parseViewState(adapter.getViewState?.());
    const restore: ViewState | null =
      saved && initial && saved.path === initial
        ? saved
        : saved?.dirty && initial
          ? { ...saved, path: initial, heading: undefined }
          : null;
    if (!initial) {
      navHistory.push('');
      if (!dockedPanel && !hostFileList) await toggleDrawer(true);
      renderDocument();
    } else {
      await loadFile(initial, initialHeading ?? restore?.heading ?? null, {
        restore,
        restoreMovedFile: Boolean(restore && saved && saved.path !== initial),
        preloaded:
          initialFileText !== undefined
            ? { text: initialFileText, reviewedCopy: initialReviewedCopy, skipOpenFile: true }
            : undefined,
      });
    }
    if (saved?.review && !session.reviewMode) setReviewMode(true, saved.review);
    changes?.layout();
    changesStartRequested = true;
    scheduleChangesStart();
    return initialFileText === undefined;
  })().then(
    (needsStartupResync) => {
      startupSettled = true;
      if (startupBoard) openBoardView(startupBoard);
      viewStateReady = true;
      scheduleViewStateSave();
      adapter.viewReady?.();
      if (needsStartupResync) {
        void resyncActiveFileFromDisk();
      }
    },
    (err) => {
      // The saved state stays untouched until the user opens something; queued host messages still go out.
      console.error(err);
      startupSettled = true;
      adapter.viewReady?.();
    }
  );
}
