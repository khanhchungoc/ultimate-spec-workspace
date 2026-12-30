import type { GitCommitInfo, GitLogResult, StorageAdapter } from '../adapter.ts';
import { isSpecialView } from '../accessHistory.ts';
import type { AppSession } from './appSession.ts';
import { isMarkdownFile } from './fileBrowser.ts';
import { iconSvg } from './icons.ts';

const GIT_STATUS_REFRESH_DEBOUNCE_MS = 120;

export interface QuickDiffVisibilityInput {
  hasGitHistory: boolean;
  activePath: string;
  isDocumentView: boolean;
  isRawDocMode: boolean;
  isReviewMode: boolean;
  hasCompareSession: boolean;
  log: GitLogResult | null;
}

/** True only when a Markdown document view can toggle uncommitted Git changes since HEAD. */
export function shouldShowQuickDiffButton(input: QuickDiffVisibilityInput): boolean {
  return (
    input.hasGitHistory &&
    Boolean(input.activePath) &&
    !isSpecialView(input.activePath) &&
    isMarkdownFile(input.activePath) &&
    input.isDocumentView &&
    !input.isRawDocMode &&
    !input.isReviewMode &&
    !input.hasCompareSession &&
    input.log !== null &&
    input.log.status === 'ok' &&
    input.log.changedSinceHead === true &&
    input.log.commits.length > 0
  );
}

export interface QuickDiffPillDeps {
  adapter: StorageAdapter;
  rootEl: HTMLElement;
  enterSinceHead: (latestCommit: GitCommitInfo) => Promise<void>;
  isDocumentView: () => boolean;
  isReviewMode: () => boolean;
}

export interface QuickDiffPillController {
  element: HTMLElement;
  syncVisibility(): void;
  refresh(): void;
  destroy(): void;
}

/** Floating bottom-right "Show changes" pill to toggle uncommitted Git changes on Markdown docs. */
export function createQuickDiffPill(
  session: AppSession,
  deps: QuickDiffPillDeps
): QuickDiffPillController {
  const { adapter, rootEl, enterSinceHead, isDocumentView, isReviewMode } = deps;
  const hasGitHistory = Boolean(adapter.capabilities.gitHistory && adapter.git);
  const doc = rootEl.ownerDocument ?? document;

  const pillEl = doc.createElement('div');
  pillEl.className = 'sb-quick-diff-pill';
  pillEl.hidden = true;
  pillEl.style.display = 'none';

  const actionBtn = doc.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'sb-quick-diff-action';
  actionBtn.setAttribute('aria-label', 'Show changes');
  actionBtn.title = 'Show uncommitted Git changes since last commit';
  actionBtn.innerHTML = `${iconSvg('git-diff', 14)}<span class="sb-quick-diff-label">Show changes</span>`;

  pillEl.append(actionBtn);
  rootEl.appendChild(pillEl);

  let requestSeq = 0;
  let cachedPath = '';
  let cachedLog: GitLogResult | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let entering = false;

  function isEligibleForFetch(): boolean {
    return (
      hasGitHistory &&
      Boolean(session.activePath) &&
      !isSpecialView(session.activePath) &&
      isMarkdownFile(session.activePath) &&
      isDocumentView() &&
      !session.isRawDocMode &&
      !isReviewMode() &&
      !session.compareSession
    );
  }

  function syncVisibility(): void {
    const show = shouldShowQuickDiffButton({
      hasGitHistory,
      activePath: session.activePath,
      isDocumentView: isDocumentView(),
      isRawDocMode: session.isRawDocMode,
      isReviewMode: isReviewMode(),
      hasCompareSession: Boolean(session.compareSession),
      log: cachedPath === session.activePath ? cachedLog : null,
    });
    pillEl.hidden = !show;
    pillEl.style.display = show ? '' : 'none';
  }

  async function fetchLog(path: string): Promise<void> {
    if (!adapter.git) return;
    const seq = ++requestSeq;
    try {
      const log = await adapter.git.getLog(path, { skip: 0, limit: 1 });
      if (seq !== requestSeq || session.activePath !== path) return;
      cachedPath = path;
      cachedLog = log;
      syncVisibility();
    } catch {
      if (seq !== requestSeq || session.activePath !== path) return;
      cachedPath = path;
      cachedLog = null;
      syncVisibility();
    }
  }

  function clearDebounce(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function refresh(): void {
    clearDebounce();
    syncVisibility();
    if (!isEligibleForFetch()) return;
    void fetchLog(session.activePath);
  }

  const onActionClick = () => {
    if (entering) return;
    const log = cachedPath === session.activePath ? cachedLog : null;
    if (
      !shouldShowQuickDiffButton({
        hasGitHistory,
        activePath: session.activePath,
        isDocumentView: isDocumentView(),
        isRawDocMode: session.isRawDocMode,
        isReviewMode: isReviewMode(),
        hasCompareSession: Boolean(session.compareSession),
        log,
      }) ||
      !log ||
      log.status !== 'ok' ||
      log.commits.length === 0
    ) {
      return;
    }
    const latestCommit = log.commits[0];
    entering = true;
    actionBtn.disabled = true;
    void enterSinceHead(latestCommit)
      .catch(() => {})
      .finally(() => {
        entering = false;
        actionBtn.disabled = false;
        syncVisibility();
      });
  };

  actionBtn.addEventListener('click', onActionClick);

  const unsubscribeGit =
    hasGitHistory && adapter.git?.onStatusChanged
      ? adapter.git.onStatusChanged(() => {
          if (!isEligibleForFetch()) {
            cachedPath = '';
            cachedLog = null;
            syncVisibility();
            return;
          }
          const path = session.activePath;
          clearDebounce();
          debounceTimer = setTimeout(() => {
            debounceTimer = null;
            if (session.activePath !== path || !isEligibleForFetch()) return;
            void fetchLog(path);
          }, GIT_STATUS_REFRESH_DEBOUNCE_MS);
        })
      : null;

  return {
    element: pillEl,
    syncVisibility,
    refresh,
    destroy() {
      clearDebounce();
      ++requestSeq;
      unsubscribeGit?.();
      actionBtn.removeEventListener('click', onActionClick);
      pillEl.remove();
    },
  };
}
