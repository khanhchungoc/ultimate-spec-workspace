import type { GitCommitInfo, GitHistoryAccess, GitSelectionCommitInfo, StorageAdapter } from '../adapter.ts';
import { acceptBlockDiff } from '../diff/diffEngine.ts';
import type { JumpPillController } from '../diff/diffUi.ts';
import type { AppSession } from './appSession.ts';
import { showConfirmDialog } from './confirmDialog.ts';
import { isMarkdownFile } from './fileBrowser.ts';
import type { HistoryPanel } from './historyPanel.ts';
import { lazyModule } from './lazyModule.ts';

/** The lines of a section, a block or a table row whose own history is shown. */
export interface DocumentPart {
  startLine: number;
  endLine: number;
  label: string;
}

export interface CompareViewDeps {
  adapter: StorageAdapter;
  rootEl: HTMLElement;
  jumpPill: JumpPillController;
  setEditingToolbar(editing: boolean): void;
  clearFlashTimer(): void;
  flashStatus(text: string): void;
  bottomLeftOffset(): number;
  /** Hides the changes list while an old version is on the screen. */
  setChangesSuspended(on: boolean): void;
  recomputeDiffs(): void;
  renderDocument(): void;
  renderNotices(): void;
  applyDocumentMutation(nextText: string): void;
  updateSaveUi(): void;
  onCompareExit?(): void;
}

export interface CompareView {
  /** Shows what a commit changed, or with `isSinceHead` what changed after it. */
  enter(commit: GitCommitInfo, meta?: { prevCommit: GitCommitInfo | null; isSinceHead: boolean }): Promise<void>;
  /** Shows what changed since a text that the host kept, such as the file before an AI edit. */
  enterSnapshot(baseText: string, label: string): void;
  exit(): void;
  /** Drops the compare state without a render: the caller renders. */
  end(): void;
  /** "Accept" (review) or "Hide" (compare) one changed block. */
  acceptEntry(entryId: string): void;
  restoreText(nextText: string): void;
  restoreAll(): Promise<void>;

  historyAvailable(): boolean;
  isNotRepo(path: string): boolean;
  /** The commit list of the open file, for the side panel. */
  historyAccordion(): HTMLDetailsElement;
  releaseHistoryHost(): void;
  isHistoryOpen(): boolean;
  openHistorySection(): void;
  loadHistory(): void;
  reloadHistory(): void;
  loadPartHistory(part: DocumentPart, getSelectionLog: SelectionLog): Promise<void>;
}

type SelectionLog = NonNullable<GitHistoryAccess['getSelectionLog']>;

const historyPanelModule = lazyModule(() => import('./historyPanel.ts'));

/** The text with the lines of `part` replaced by `slice`. It keeps the line ends of the text. */
export function replaceLines(text: string, part: Pick<DocumentPart, 'startLine' | 'endLine'>, slice: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const before = lines.slice(0, Math.max(0, part.startLine - 1));
  const after = lines.slice(Math.max(0, part.endLine));
  const sliceLines = slice === '' ? [] : slice.split('\n');
  return [...before, ...sliceLines, ...after].join(text.includes('\r\n') ? '\r\n' : '\n');
}

/** Version History of the open file: the commit list, and the document compared with an older version. */
export function createCompareView(session: AppSession, deps: CompareViewDeps): CompareView {
  const {
    adapter,
    rootEl,
    jumpPill,
    setEditingToolbar,
    clearFlashTimer,
    flashStatus,
    bottomLeftOffset,
    setChangesSuspended,
    recomputeDiffs,
    renderDocument,
    renderNotices,
    applyDocumentMutation,
    updateSaveUi,
  } = deps;

  let activeSelectionHistory: { startLine: number; endLine: number; label: string } | null = null;
  let compareSeq = 0;
  let historyPanel: HistoryPanel | null = null;
  let historyPanelPath = '';
  let historyPanelHostEl: HTMLElement | null = null;
  /** The file whose folder is not in a Git repository: it gets no History section. */
  let notRepoPath = '';
  let panelHistoryOpen = true;

  function historyAvailable(): boolean {
    return Boolean(
      adapter.capabilities.gitHistory && adapter.git && session.activePath && isMarkdownFile(session.activePath) && notRepoPath !== session.activePath
    );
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
    const mod = historyPanelModule.loaded ?? (await historyPanelModule.load());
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

    let baseText: string;
    let targetText: string | undefined;
    if (partScope && typeof selCommit.sliceText === 'string') {
      const withSlice = (slice: string) => replaceLines(session.currentText, partScope, slice);
      if (isSinceHead) {
        baseText = withSlice(selCommit.sliceText);
      } else {
        targetText = withSlice(selCommit.sliceText);
        const prevSel = meta?.prevCommit as Partial<GitSelectionCommitInfo> | null | undefined;
        const prevSlice = prevSel && typeof prevSel.sliceText === 'string' ? prevSel.sliceText : '';
        baseText = withSlice(prevSlice);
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
    const { describeCommit } = historyPanelModule.loaded ?? (await historyPanelModule.load());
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
    setChangesSuspended(true);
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
    setChangesSuspended(false);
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
    deps.onCompareExit?.();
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

  function enterSnapshot(baseText: string, label: string) {
    ++compareSeq;
    settleActiveEditor();
    clearFlashTimer();
    session.compareSession = {
      hash: 'chat-snapshot',
      shortHash: 'AI edit',
      label,
      baseText,
      targetText: undefined,
      isCommitCompare: false,
    };
    jumpPill.setMode('compare');
    jumpPill.setCompareInfo({
      shortHash: session.compareSession.shortHash,
      label: session.compareSession.label,
    });
    jumpPill.setLeftOffset(bottomLeftOffset());
    setChangesSuspended(true);
    recomputeDiffs();
    renderDocument();
    renderNotices();
  }

  /** Lists only the commits that changed these lines. */
  async function loadPartHistory(part: DocumentPart, getSelectionLog: SelectionLog) {
    const { startLine, endLine, label } = part;
    activeSelectionHistory = part;
    const path = session.activePath;
    const mod = historyPanelModule.loaded ?? (await historyPanelModule.load());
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
  }

  return {
    enter: enterCompare,
    enterSnapshot,
    exit: exitCompare,
    end: endCompareState,
    acceptEntry: acceptDiffEntry,
    restoreText: restoreFromOldVersion,
    restoreAll: restoreWholeOldVersion,
    historyAvailable,
    isNotRepo: (path) => notRepoPath === path,
    historyAccordion,
    releaseHistoryHost() {
      historyPanelHostEl = null;
    },
    isHistoryOpen: () => panelHistoryOpen,
    openHistorySection() {
      panelHistoryOpen = true;
    },
    loadHistory: () => void ensureHistoryPanelForActiveFile(true),
    reloadHistory: () => historyPanel?.reload(),
    loadPartHistory,
  };
}
