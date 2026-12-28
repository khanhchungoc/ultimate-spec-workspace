/**
 * References (backlinks) tab feature for the Markdown right sidebar.
 * Scans in the background while the sidebar is open, cancels superseded/closed scans,
 * and lists one row for each file that links here.
 */
import { isLinkingExtension } from '../../../shared/src/linkScan.ts';
import type { FileReferenceGroup, FindReferencesResult, StorageAdapter } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import type { AppSession } from './appSession.ts';
import { isMarkdownFile } from './fileBrowser.ts';
import { iconSvg } from './icons.ts';

export interface ReferencesFeatureDeps {
  adapter: StorageAdapter;
  rightPanelEl: HTMLElement;
  isPanelOpen: () => boolean;
  openReference: (path: string, line: number) => void;
}

export interface ReferencesFeature {
  mountPane(paneEl: HTMLElement): void;
  tabBadgeHtml(): string;
  sync(): void;
  invalidate(changedPaths?: readonly string[]): void;
  /** The workspace file list was read again. Scans only if files were added or removed. */
  invalidateTree(before: readonly string[], after: readonly string[]): void;
  clear(): void;
  destroy(): void;
}

type ReferencesLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

const INVALIDATE_DEBOUNCE_MS = 450;

function formatRefBadgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

function splitGroupPath(relPath: string): { name: string; dir: string } {
  const clean = relPath.replace(/\\/g, '/');
  const idx = clean.lastIndexOf('/');
  if (idx < 0) return { name: clean, dir: '' };
  return { name: clean.slice(idx + 1), dir: clean.slice(0, idx) };
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'AbortError');
}

function errorMessageOf(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return 'Unexpected error.';
}

function renderFileHtml(group: FileReferenceGroup): string {
  const { name, dir } = splitGroupPath(group.path);
  const line = Math.min(...group.matches.map((m) => m.line));
  return (
    `<li><button type="button" class="sb-refs-file" data-ref-path="${escapeHtml(group.path)}" data-ref-line="${line}" title="${escapeHtml(group.path)}" aria-label="${escapeHtml(`Open ${group.path}`)}">` +
    `<span class="sb-refs-file-name sb-truncate">${escapeHtml(name)}</span>` +
    (dir ? `<span class="sb-refs-file-dir sb-truncate">${escapeHtml(dir)}</span>` : '') +
    `</button></li>`
  );
}

export function createReferencesFeature(session: AppSession, deps: ReferencesFeatureDeps): ReferencesFeature {
  const { adapter, rightPanelEl, isPanelOpen, openReference } = deps;

  let currentPath = '';
  let status: ReferencesLoadStatus = 'idle';
  let result: FindReferencesResult | null = null;
  let errorMessage = '';
  let paneEl: HTMLElement | null = null;
  let activeAbort: AbortController | null = null;
  let scanSeq = 0;
  let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
  /** A scan runs. The last result stays on screen while it does. */
  let busy = false;
  /** Files changed during a scan: scan once more when it ends, instead of starting over each time. */
  let rescanAfter = false;

  function clearInvalidateTimer(): void {
    if (invalidateTimer) {
      clearTimeout(invalidateTimer);
      invalidateTimer = null;
    }
  }

  function abortInFlight(resetLoading: boolean): void {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    ++scanSeq;
    if (resetLoading && (busy || status === 'loading')) {
      status = 'idle';
    }
    busy = false;
    rescanAfter = false;
  }

  function tabBadgeHtml(): string {
    if (!currentPath || currentPath !== session.activePath) return '';
    if (status === 'loading') {
      return '<span class="sb-search-spinner sb-rp-tab-spinner" aria-hidden="true" title="Scanning references…"></span>';
    }
    if (status !== 'error' && result && result.groups.length > 0) {
      return `<span class="sb-right-panel-tab-count">${formatRefBadgeCount(result.groups.length)}</span>`;
    }
    return '';
  }

  function syncTabButton(): void {
    const tabBtn = rightPanelEl.querySelector<HTMLElement>('#sb-rp-tab-references');
    if (!tabBtn) return;
    tabBtn.querySelector('.sb-rp-tab-spinner')?.remove();
    tabBtn.querySelector('.sb-right-panel-tab-count')?.remove();
    const html = tabBadgeHtml();
    if (html) {
      tabBtn.insertAdjacentHTML('beforeend', html);
    }
  }

  function renderPane(): void {
    if (!paneEl) return;
    if (!currentPath || !isMarkdownFile(currentPath)) {
      paneEl.innerHTML = '';
      return;
    }
    const note = status !== 'error' && result?.truncated ? 'Too many links: the list is not complete.' : 'Files that link here';
    const headHtml =
      `<div class="sb-refs-head">` +
      `<span class="sb-refs-note">${note}</span>` +
      `<button type="button" class="sb-icon-btn is-sm sb-refs-refresh" data-refs-refresh aria-label="Refresh references" title="Refresh references"${busy ? ' disabled' : ''}>${iconSvg('refresh', 13)}</button>` +
      `</div>`;

    let bodyHtml = '';
    if (status === 'error') {
      bodyHtml =
        `<div class="sb-refs-status is-error" role="alert">` +
        `<p class="sb-refs-message">Could not scan references. ${escapeHtml(errorMessage)}</p>` +
        `<button type="button" class="sb-btn sb-btn-compact" data-refs-retry>Retry</button>` +
        `</div>`;
    } else if (!result) {
      bodyHtml =
        `<div class="sb-refs-status" role="status">` +
        `<span class="sb-search-spinner" aria-hidden="true"></span>` +
        `<span>Scanning files for references…</span>` +
        `</div>`;
    } else if (result.groups.length === 0) {
      bodyHtml = `<p class="sb-side-empty">No files link here yet.</p>`;
    } else {
      bodyHtml = `<ul class="sb-refs-files" role="list">${result.groups.map(renderFileHtml).join('')}</ul>`;
    }

    paneEl.innerHTML = `${headHtml}<div class="sb-refs-body">${bodyHtml}</div>`;
  }

  function startScan(targetPath: string): void {
    if (!targetPath || !isMarkdownFile(targetPath) || !isPanelOpen()) return;
    clearInvalidateTimer();
    const keep = currentPath === targetPath && result !== null && status !== 'error';
    abortInFlight(false);

    if (!adapter.findReferences) {
      currentPath = targetPath;
      status = 'ready';
      result = { groups: [], totalMatches: 0 };
      errorMessage = '';
      syncTabButton();
      renderPane();
      return;
    }

    const controller = new AbortController();
    activeAbort = controller;
    const seq = ++scanSeq;
    currentPath = targetPath;
    status = keep ? 'ready' : 'loading';
    if (!keep) result = null;
    busy = true;
    errorMessage = '';
    syncTabButton();
    renderPane();

    void adapter
      .findReferences(targetPath, { signal: controller.signal })
      .then((res) => {
        if (seq !== scanSeq || controller.signal.aborted || session.activePath !== targetPath || !isPanelOpen()) return;
        activeAbort = null;
        busy = false;
        status = 'ready';
        result = res;
        errorMessage = '';
        syncTabButton();
        renderPane();
        if (rescanAfter) {
          rescanAfter = false;
          startScan(targetPath);
        }
      })
      .catch((err: unknown) => {
        if (seq !== scanSeq || controller.signal.aborted || isAbortError(err)) return;
        activeAbort = null;
        busy = false;
        rescanAfter = false;
        if (session.activePath !== targetPath || !isPanelOpen()) {
          status = 'idle';
          syncTabButton();
          return;
        }
        status = 'error';
        errorMessage = errorMessageOf(err);
        syncTabButton();
        renderPane();
      });
  }

  function mountPane(el: HTMLElement): void {
    paneEl = el;
    el.addEventListener('click', (e) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest('[data-refs-refresh]') || target.closest('[data-refs-retry]')) {
        if (session.activePath && isMarkdownFile(session.activePath)) {
          startScan(session.activePath);
        }
        return;
      }
      const matchBtn = target.closest<HTMLElement>('[data-ref-path]');
      if (matchBtn) {
        const refPath = matchBtn.dataset.refPath;
        const line = Number(matchBtn.dataset.refLine);
        if (refPath && Number.isInteger(line) && line >= 1) {
          openReference(refPath, line);
        }
      }
    });
    renderPane();
  }

  function sync(): void {
    const active = session.activePath;
    if (!active || !isMarkdownFile(active)) {
      clear();
      return;
    }
    if (currentPath !== active) {
      clearInvalidateTimer();
      abortInFlight(false);
      currentPath = active;
      status = 'idle';
      result = null;
      errorMessage = '';
    }
    if (!isPanelOpen()) {
      clearInvalidateTimer();
      abortInFlight(true);
      syncTabButton();
      renderPane();
      return;
    }
    if (status === 'idle') {
      startScan(active);
      return;
    }
    syncTabButton();
    renderPane();
  }

  function invalidate(changedPaths?: readonly string[]): void {
    if (!currentPath || !isMarkdownFile(currentPath) || currentPath !== session.activePath) return;
    if (
      changedPaths &&
      !changedPaths.some((p) => isLinkingExtension(p) && p !== currentPath)
    ) {
      return;
    }
    if (!isPanelOpen()) {
      clearInvalidateTimer();
      abortInFlight(true);
      status = 'idle';
      result = null;
      syncTabButton();
      return;
    }
    clearInvalidateTimer();
    invalidateTimer = setTimeout(() => {
      invalidateTimer = null;
      if (session.activePath !== currentPath || !isPanelOpen()) return;
      if (busy) rescanAfter = true;
      else startScan(currentPath);
    }, INVALIDATE_DEBOUNCE_MS);
  }

  function invalidateTree(before: readonly string[], after: readonly string[]): void {
    if (!currentPath) return;
    const was = new Set(before);
    const now = new Set(after);
    const changed = [...after.filter((p) => !was.has(p)), ...before.filter((p) => !now.has(p))];
    if (changed.length > 0) invalidate(changed);
  }

  function clear(): void {
    clearInvalidateTimer();
    abortInFlight(false);
    currentPath = '';
    status = 'idle';
    result = null;
    errorMessage = '';
    paneEl = null;
    syncTabButton();
  }

  function destroy(): void {
    clear();
  }

  return { mountPane, tabBadgeHtml, sync, invalidate, invalidateTree, clear, destroy };
}
