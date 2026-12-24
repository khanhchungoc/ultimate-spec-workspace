/**
 * Version History tab (right panel): lists the commits that changed the open file.
 * Knows nothing about diffs: it reports the picked commit through `onSelect`.
 */
import type { GitCommitInfo, GitLogResult, GitSelectionLogResult, LocalSnapshotInfo } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { iconSvg } from './icons.ts';

export const HISTORY_PAGE_SIZE = 50;

export type HistoryState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'not-repo' }
  | { kind: 'no-git' }
  | {
      kind: 'ready';
      commits: GitCommitInfo[];
      localSnapshots?: LocalSnapshotInfo[];
      changedSinceHead: boolean;
      hasMore: boolean;
      loadingMore: boolean;
      moreError?: string;
    };

function snapshotToCommit(snap: LocalSnapshotInfo): GitCommitInfo {
  const isSave = snap.source === 'save';
  return {
    hash: snap.id,
    shortHash: 'draft',
    subject: isSave ? 'Saved in Spec Browser' : 'External edit',
    authorName: isSave ? 'Local save' : 'External',
    authorDate: snap.savedAt,
  };
}

/** "just now", "5 minutes ago", "3 days ago", "2 months ago", "1 year ago". */
export function formatRelativeDate(iso: string, now: number): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const sec = Math.max(0, Math.round((now - then) / 1000));
  const steps: Array<[number, string]> = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ];
  if (sec < 45) return 'just now';
  let value = sec;
  for (const [size, unit] of steps) {
    if (value < size) {
      const n = Math.max(1, Math.round(value));
      if (unit === 'day' && n === 1) return 'yesterday';
      return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
    }
    value /= size;
  }
  return '';
}

function formatFullDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function messageHtml(text: string): string {
  return `<p class="sb-history-message">${escapeHtml(text)}</p>`;
}

export interface HistoryScope {
  label: string;
  onShowWholeFile: () => void;
}

/** Commit label used by the compare banner too. */
export function describeCommit(c: GitCommitInfo, now: number): string {
  const when = formatRelativeDate(c.authorDate, now);
  return [c.subject || '(no message)', c.authorName, when].filter(Boolean).join(' · ');
}

export function renderHistoryHtml(
  state: HistoryState,
  selectedHash: string | null,
  now: number,
  scope?: HistoryScope | null
): string {
  const scopeBar = scope
    ? `<div class="sb-history-scope-bar">` +
        `<span class="sb-history-scope-label sb-truncate">${escapeHtml(scope.label)}</span>` +
        `<button type="button" class="sb-btn sb-btn-compact sb-history-whole-file" data-history-act="whole-file">Show whole file</button>` +
      `</div>`
    : '';
  switch (state.kind) {
    case 'loading':
      return scopeBar + messageHtml('Loading history…');
    case 'error':
      return (
        scopeBar +
        messageHtml(`History could not be loaded. ${state.message}`) +
        `<button type="button" class="sb-btn sb-btn-compact sb-history-retry" data-history-act="retry">Try again</button>`
      );
    case 'not-repo':
      return scopeBar + messageHtml("This file isn't in a Git repository, so there's no history.");
    case 'no-git':
      return scopeBar + messageHtml("Git isn't available, so history can't be shown.");
    case 'ready':
      break;
  }
  const localSnapshots = scope ? [] : (state.localSnapshots ?? []);
  if (state.commits.length === 0 && localSnapshots.length === 0) {
    return (
      scopeBar +
      messageHtml(
        scope
          ? "This part hasn't been committed yet, so there's no history for it."
          : 'No saved versions yet. History appears after the first commit.'
      )
    );
  }
  const rows: string[] = [];
  if (state.changedSinceHead && state.commits.length > 0) {
    const headHash = state.commits[0].hash;
    const selected = selectedHash === '__since_head__';
    rows.push(
      `<li class="sb-history-item sb-history-item-uncommitted${selected ? ' is-selected' : ''}">` +
        `<button type="button" class="sb-history-row sb-history-since-head${selected ? ' is-selected' : ''}" data-history-hash="${escapeHtml(headHash)}" data-history-since-head="true" aria-pressed="${selected}">` +
        `<span class="sb-history-row-head">` +
        `<span class="sb-history-subject">Changes since last commit</span>` +
        (selected
          ? `<span class="sb-history-exit-hint" title="Click again to exit compare">Exit ${iconSvg('close', 11)}</span>`
          : `<span class="sb-history-badge sb-history-badge-uncommitted">Uncommitted</span>`) +
        `</span>` +
        `<span class="sb-history-meta">Compare working copy with latest commit</span>` +
        `</button></li>`
    );
  }
  for (const snap of localSnapshots) {
    const isSel = selectedHash === snap.id;
    const label = snap.source === 'save' ? 'Saved in Spec Browser' : 'External edit';
    const fullDate = formatFullDate(snap.savedAt);
    const badgeHtml = isSel
      ? `<span class="sb-history-exit-hint" title="Click again to exit compare">Exit ${iconSvg('close', 11)}</span>`
      : `<span class="sb-history-badge sb-history-badge-uncommitted">Uncommitted</span>`;
    rows.push(
      `<li class="sb-history-item sb-history-item-uncommitted${isSel ? ' is-selected' : ''}">` +
        `<button type="button" class="sb-history-row sb-history-local-snapshot${isSel ? ' is-selected' : ''}" data-history-hash="${escapeHtml(snap.id)}" data-history-local="true" aria-pressed="${isSel}" title="${escapeHtml(label)}">` +
        `<span class="sb-history-row-head">` +
        `<span class="sb-history-subject">${escapeHtml(label)}</span>` +
        badgeHtml +
        `</span>` +
        `<span class="sb-history-meta">` +
        `<span class="sb-history-meta-author"><span class="sb-history-meta-name">${escapeHtml(snap.source === 'save' ? 'Local save' : 'External')}</span>` +
        `<span class="sb-history-meta-when"> · <time datetime="${escapeHtml(snap.savedAt)}" title="${escapeHtml(fullDate)}">${escapeHtml(formatRelativeDate(snap.savedAt, now))}</time></span></span>` +
        `</span>` +
        `</button></li>`
    );
  }
  for (let i = 0; i < state.commits.length; i++) {
    const c = state.commits[i];
    const isLatest = i === 0;
    const isSel = selectedHash === c.hash;
    const subjectText = c.subject || '(no message)';
    const fullDate = formatFullDate(c.authorDate);
    const badgeHtml = isSel
      ? `<span class="sb-history-exit-hint" title="Click again to exit compare">Exit ${iconSvg('close', 11)}</span>`
      : '';
    const uncertainHtml = c.authorUncertainty
      ? `<span class="sb-author-uncertain" title="${escapeHtml(c.authorUncertainty.details)}" aria-label="${escapeHtml(c.authorUncertainty.details)}" tabindex="0">${iconSvg('info', 12)}</span>`
      : '';
    const syncHtml =
      c.remoteSynced === true
        ? `<span class="sb-history-sync is-synced" title="Synced to remote" aria-label="Synced to remote">${iconSvg('cloud', 12)}</span>`
        : '';
    rows.push(
      `<li class="sb-history-item${isSel ? ' is-selected' : ''}${isLatest ? ' is-latest' : ''}">` +
        `<button type="button" class="sb-history-row${isSel ? ' is-selected' : ''}" data-history-hash="${escapeHtml(c.hash)}" aria-pressed="${isSel}" title="${escapeHtml(subjectText)}">` +
        `<span class="sb-history-row-head">` +
        `<span class="sb-history-subject">${escapeHtml(subjectText)}</span>` +
        badgeHtml +
        `</span>` +
        `<span class="sb-history-meta">` +
        `<span class="sb-history-meta-author"><span class="sb-history-meta-name">${escapeHtml(c.authorName)}</span>${uncertainHtml}` +
        `<span class="sb-history-meta-when"> · <time datetime="${escapeHtml(c.authorDate)}" title="${escapeHtml(fullDate)}">${escapeHtml(formatRelativeDate(c.authorDate, now))}</time></span></span>` +
        `<span class="sb-history-meta-right">` +
        `<code class="sb-history-hash">${escapeHtml(c.shortHash)}</code>` +
        syncHtml +
        `</span>` +
        `</span>` +
        `</button></li>`
    );
  }
  let footer = '';
  if (state.moreError) {
    footer = messageHtml(`More history could not be loaded. ${state.moreError}`);
  }
  if (state.hasMore) {
    footer += `<button type="button" class="sb-btn sb-btn-compact sb-history-more" data-history-act="more"${state.loadingMore ? ' disabled' : ''}>${state.loadingMore ? 'Loading…' : 'Show more'}</button>`;
  }
  return `${scopeBar}<ul class="sb-history-list" aria-label="Versions of this file">${rows.join('')}</ul>${footer}`;
}

export interface HistorySelection {
  commit: GitCommitInfo;
  /** The immediately preceding commit (`commits[i + 1]`), or `null` if none / `isSinceHead`. */
  prevCommit: GitCommitInfo | null;
  /** True when the user clicked "Changes since last commit" (`HEAD → Current`). */
  isSinceHead: boolean;
}

export interface HistoryPanelOptions {
  load(skip: number): Promise<GitLogResult>;
  /** A row was clicked: the selection, or null when the selected row was clicked again. */
  onSelect(commit: GitCommitInfo | null, meta?: { prevCommit: GitCommitInfo | null; isSinceHead: boolean }): void;
  /** The first page showed the file is not in a Git repository (the host can drop the panel). */
  onNotRepo?(): void;
  now?: () => number;
}

export interface HistoryPanel {
  readonly el: HTMLElement;
  /** Load the first page once (later calls do nothing until `reload`). */
  ensureLoaded(): void;
  reload(): void;
  setSelected(hash: string | null): void;
  setScope(scope: HistoryScope | null): void;
  loadSelection(loader: (skip: number) => Promise<GitSelectionLogResult | GitLogResult>, scope: HistoryScope): void;
  destroy(): void;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createHistoryPanel(doc: Document, opts: HistoryPanelOptions): HistoryPanel {
  const now = opts.now ?? (() => Date.now());
  const el = doc.createElement('div');
  el.className = 'sb-history';
  el.setAttribute('aria-live', 'polite');
  let state: HistoryState = { kind: 'loading' };
  let selected: string | null = null;
  let activeScope: HistoryScope | null = null;
  let activeLoader: (skip: number) => Promise<GitSelectionLogResult | GitLogResult> = opts.load;
  let started = false;
  let seq = 0;
  let destroyed = false;

  const render = () => {
    const focusedHash = (doc.activeElement as HTMLElement | null)?.dataset?.historyHash;
    el.innerHTML = renderHistoryHtml(state, selected, now(), activeScope);
    if (focusedHash) {
      el.querySelector<HTMLElement>(`[data-history-hash="${CSS.escape(focusedHash)}"]`)?.focus();
    }
  };

  const loadFirst = () => {
    const mySeq = ++seq;
    started = true;
    state = { kind: 'loading' };
    render();
    activeLoader(0).then(
      (res) => {
        if (destroyed || mySeq !== seq) return;
        state =
          res.status === 'ok'
            ? {
                kind: 'ready',
                commits: res.commits,
                localSnapshots: 'localSnapshots' in res && Array.isArray(res.localSnapshots) ? res.localSnapshots : [],
                changedSinceHead: res.changedSinceHead,
                hasMore: res.hasMore,
                loadingMore: false,
              }
            : { kind: res.status };
        render();
        if (res.status === 'not-repo') opts.onNotRepo?.();
      },
      (err) => {
        if (destroyed || mySeq !== seq) return;
        state = { kind: 'error', message: errorText(err) };
        render();
      }
    );
  };

  const loadMore = () => {
    if (state.kind !== 'ready' || state.loadingMore || !state.hasMore) return;
    const mySeq = seq;
    const current = state;
    state = { ...current, loadingMore: true, moreError: undefined };
    render();
    activeLoader(current.commits.length).then(
      (res) => {
        if (destroyed || mySeq !== seq || state.kind !== 'ready') return;
        if (res.status !== 'ok') {
          state = { ...state, loadingMore: false, moreError: 'Try again later.' };
        } else {
          const known = new Set(state.commits.map((c) => c.hash));
          state = {
            ...state,
            commits: [...state.commits, ...res.commits.filter((c) => !known.has(c.hash))],
            hasMore: res.hasMore,
            loadingMore: false,
          };
        }
        render();
      },
      (err) => {
        if (destroyed || mySeq !== seq || state.kind !== 'ready') return;
        state = { ...state, loadingMore: false, moreError: errorText(err) };
        render();
      }
    );
  };

  el.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const act = target.closest<HTMLElement>('[data-history-act]')?.dataset.historyAct;
    if (act === 'retry') return loadFirst();
    if (act === 'more') return loadMore();
    if (act === 'whole-file') return activeScope?.onShowWholeFile();
    const btn = target.closest<HTMLElement>('[data-history-hash]');
    const hash = btn?.dataset.historyHash;
    if (!hash || state.kind !== 'ready') return;
    if (btn?.dataset.historyLocal === 'true') {
      const snaps = state.localSnapshots ?? [];
      const snapIdx = snaps.findIndex((s) => s.id === hash);
      if (selected === hash || snapIdx < 0) {
        opts.onSelect(null);
        return;
      }
      const commit = snapshotToCommit(snaps[snapIdx]);
      const prevCommit =
        snapIdx + 1 < snaps.length
          ? snapshotToCommit(snaps[snapIdx + 1])
          : state.commits[0] ?? null;
      opts.onSelect(commit, { prevCommit, isSinceHead: false });
      return;
    }
    const isSinceHead = btn?.dataset.historySinceHead === 'true';
    const selKey = isSinceHead ? '__since_head__' : hash;
    const idx = state.commits.findIndex((c) => c.hash === hash);
    const commit = idx >= 0 ? state.commits[idx] : null;
    if (selected === selKey || !commit) {
      opts.onSelect(null);
      return;
    }
    const prevCommit = !isSinceHead && idx >= 0 && idx + 1 < state.commits.length ? state.commits[idx + 1] : null;
    opts.onSelect(commit, { prevCommit, isSinceHead });
  });

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = Array.from(el.querySelectorAll<HTMLElement>('.sb-history-row'));
    const idx = rows.indexOf(doc.activeElement as HTMLElement);
    if (idx < 0) return;
    e.preventDefault();
    rows[Math.min(rows.length - 1, Math.max(0, idx + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  });

  return {
    el,
    ensureLoaded() {
      if (!started) loadFirst();
    },
    reload() {
      loadFirst();
    },
    setSelected(hash) {
      if (selected === hash) return;
      selected = hash;
      if (started) render();
    },
    setScope(scope) {
      activeScope = scope;
      if (!scope) activeLoader = opts.load;
      if (started) render();
    },
    loadSelection(loader, scope) {
      activeScope = scope;
      activeLoader = loader;
      selected = null;
      loadFirst();
    },
    destroy() {
      destroyed = true;
      el.remove();
    },
  };
}
