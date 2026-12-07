import {
  HISTORY_VIEW_PATH,
  filterHistoryEntries,
  formatVisitTime,
  groupHistoryByDate,
  type AccessHistoryEntry,
  type ClearHistoryRange,
} from '../accessHistory.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';

export interface AccessHistoryPageData {
  entries: readonly AccessHistoryEntry[];
  knownPaths: ReadonlySet<string>;
}

export interface AccessHistoryPageHost {
  onOpenEntry(path: string, headingSlug?: string | null): void;
  onRemoveEntry(id: string): void;
  onClearHistory(range: ClearHistoryRange): void;
  onClose?(): void;
}

export interface HistoryViewToggleHost {
  getActivePath(): string;
  canGoBack(): boolean;
  goBack(): void;
  openHome(): void;
  openHistory(): void;
}

/** Closes the Browsing History page, returning to the previous page or Home. */
export function closeHistoryView(host: HistoryViewToggleHost): void {
  if (host.getActivePath() !== HISTORY_VIEW_PATH) return;
  if (host.canGoBack()) {
    host.goBack();
  } else {
    host.openHome();
  }
}

/** Toggles Browsing History: opens it when inactive, or closes back to the previous page when active. */
export function toggleHistoryView(host: HistoryViewToggleHost): void {
  if (host.getActivePath() === HISTORY_VIEW_PATH) {
    closeHistoryView(host);
  } else {
    host.openHistory();
  }
}

export const ACCESS_HISTORY_PAGE_SIZE = 100;
export const ACCESS_HISTORY_SEARCH_MIN_CHARS = 2;
export const ACCESS_HISTORY_SEARCH_DEBOUNCE_MS = 150;

export interface AccessHistoryRenderOptions {
  query?: string;
  editedOnly?: boolean;
  clearMenuOpen?: boolean;
  limit?: number;
  now?: number;
}

export interface AccessHistoryPageHandle {
  update(data: AccessHistoryPageData): void;
  focusSearch(): void;
  destroy(): void;
}

function splitPathParts(filePath: string): { base: string; dir: string } {
  const sepIdx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (sepIdx < 0) return { base: filePath, dir: '' };
  return {
    base: filePath.slice(sepIdx + 1),
    dir: filePath.slice(0, sepIdx),
  };
}

function renderHistoryRowHtml(
  entry: AccessHistoryEntry,
  knownPaths: ReadonlySet<string>,
): string {
  const missing = !knownPaths.has(entry.path);
  const { base, dir } = splitPathParts(entry.path);
  const timeText = formatVisitTime(entry.visitedAt);
  const fullTarget = entry.headingSlug ? `${entry.path}#${entry.headingSlug}` : entry.path;
  const titleText = missing ? 'File no longer in workspace' : fullTarget;
  const escapedId = escapeHtml(entry.id);

  const headingChip = entry.headingSlug
    ? `<span class="sb-history-heading-chip">#${escapeHtml(entry.headingSlug)}</span>`
    : '';
  const folderHtml = dir
    ? `<span class="sb-history-folder" title="${escapeHtml(dir)}"><bdi>${escapeHtml(dir)}</bdi></span>`
    : '';
  const editedBadge = entry.edited === true
    ? '<span class="sb-history-edited-badge">Edited</span>'
    : '';

  return (
    `<li class="sb-history-item">` +
    `<div class="sb-history-row${missing ? ' is-missing' : ''}" data-entry-id="${escapedId}" title="${escapeHtml(titleText)}">` +
    `<button type="button" class="sb-history-row-open" data-history-action="open-entry" data-entry-id="${escapedId}"` +
    `${missing ? ' aria-disabled="true"' : ''} title="${escapeHtml(titleText)}">` +
    `<span class="sb-history-time">${escapeHtml(timeText)}</span>` +
    `<span class="sb-history-file-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(entry.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(entry.path), 15)}</span>` +
    `<span class="sb-history-name">${escapeHtml(base)}</span>` +
    `${headingChip}` +
    `${folderHtml}` +
    `${editedBadge}` +
    `</button>` +
    `<button type="button" class="sb-history-remove-btn" data-history-action="remove-entry" data-entry-id="${escapedId}" title="Remove from history" aria-label="Remove ${escapeHtml(base)} from history">` +
    `${iconSvg('close', 14)}` +
    `</button>` +
    `</div>` +
    `</li>`
  );
}

/** Pure, XSS-safe HTML renderer for the grouped body of the Browsing History page. */
export function renderAccessHistoryBodyHtml(
  data: AccessHistoryPageData,
  opts: AccessHistoryRenderOptions = {},
): string {
  const query = opts.query ?? '';
  const effectiveQuery = query.trim().length >= ACCESS_HISTORY_SEARCH_MIN_CHARS ? query : '';
  const editedOnly = Boolean(opts.editedOnly);
  const filtered = filterHistoryEntries(data.entries, effectiveQuery, { editedOnly });

  if (data.entries.length === 0) {
    return (
      `<div class="sb-history-empty" role="status">` +
      `<p class="sb-history-empty-title">No browsing history yet</p>` +
      `<p class="sb-history-empty-hint">Files you open in this workspace will appear here.</p>` +
      `</div>`
    );
  }

  if (filtered.length === 0) {
    return (
      `<div class="sb-history-empty" role="status">` +
      `<p class="sb-history-empty-title">No matching history</p>` +
      `<p class="sb-history-empty-hint">Try clearing your search or turning off the Edited only filter.</p>` +
      `</div>`
    );
  }

  const limit = opts.limit ?? ACCESS_HISTORY_PAGE_SIZE;
  const visible = limit > 0 ? filtered.slice(0, limit) : filtered;
  const groups = groupHistoryByDate(visible, opts.now);
  const remaining = filtered.length - visible.length;
  const showMoreHtml = remaining > 0
    ? `<div class="sb-history-more-wrap"><button type="button" class="sb-btn sb-history-more-btn" data-history-show-more>Show more (${remaining} remaining)</button></div>`
    : '';
  return (
    groups
      .map(
        (group) =>
          `<section class="sb-history-group" aria-label="${escapeHtml(group.label)}">` +
          `<h2 class="sb-history-group-title">${escapeHtml(group.label)}</h2>` +
          `<ul class="sb-history-list">` +
          group.entries.map((entry) => renderHistoryRowHtml(entry, data.knownPaths)).join('') +
          `</ul>` +
          `</section>`,
      )
      .join('') + showMoreHtml
  );
}

/** Pure, XSS-safe HTML renderer for the full Browsing History page. */
export function renderAccessHistoryPageHtml(
  data: AccessHistoryPageData,
  opts: AccessHistoryRenderOptions = {},
): string {
  const query = opts.query ?? '';
  const editedOnly = Boolean(opts.editedOnly);
  const clearMenuOpen = Boolean(opts.clearMenuOpen);
  const hasEntries = data.entries.length > 0;

  const headerHtml =
    `<header class="sb-history-header">` +
    `<div class="sb-history-title-row">` +
    `<button type="button" class="sb-btn sb-btn-icon sb-history-back-btn" data-history-close title="Back to previous page" aria-label="Back to previous page">` +
    `${iconSvg('arrow-left', 15)}` +
    `</button>` +
    `<h1 class="sb-history-title">Browsing History</h1>` +
    `</div>` +
    `<div class="sb-history-controls">` +
    `<div class="sb-history-search">` +
    `<span class="sb-history-search-icon" aria-hidden="true">${iconSvg('search', 16)}</span>` +
    `<input type="text" class="sb-history-search-input" data-history-search value="${escapeHtml(query)}" placeholder="Search history…" aria-label="Search history" autocomplete="off" />` +
    `</div>` +
    `<button type="button" class="sb-btn sb-history-filter-btn${editedOnly ? ' is-active' : ''}" data-history-filter-edited aria-pressed="${editedOnly ? 'true' : 'false'}" title="Show edited files only">` +
    `${iconSvg('edit', 14)}` +
    `<span>Edited only</span>` +
    `</button>` +
    `<div class="sb-history-clear-wrap">` +
    `<button type="button" class="sb-btn sb-btn-icon sb-history-clear-btn" data-history-clear-btn aria-haspopup="menu" aria-expanded="${clearMenuOpen ? 'true' : 'false'}" title="Clear history" aria-label="Clear history"${hasEntries ? '' : ' disabled'}>` +
    `${iconSvg('trash', 15)}` +
    `</button>` +
    `<div class="sb-history-clear-menu" role="menu" aria-label="Clear history range"${clearMenuOpen ? '' : ' hidden'}>` +
    `<button type="button" class="sb-history-clear-option" role="menuitem" data-history-clear-range="hour">Last hour</button>` +
    `<button type="button" class="sb-history-clear-option" role="menuitem" data-history-clear-range="today">Today</button>` +
    `<button type="button" class="sb-history-clear-option is-danger" role="menuitem" data-history-clear-range="all">All time</button>` +
    `</div>` +
    `</div>` +
    `</div>` +
    `</header>`;

  return (
    `<div class="sb-history-page">` +
    `${headerHtml}` +
    `<div class="sb-history-body">${renderAccessHistoryBodyHtml(data, opts)}</div>` +
    `</div>`
  );
}

/**
 * Mounts the interactive Browsing History page into `container`.
 * Updates only the body list and control states on `update()` so the search input keeps focus.
 */
export function mountAccessHistoryPage(
  container: HTMLElement,
  initialData: AccessHistoryPageData,
  host: AccessHistoryPageHost,
  opts?: { searchDebounceMs?: number },
): AccessHistoryPageHandle {
  const doc = container.ownerDocument;
  const debounceMs = opts?.searchDebounceMs ?? ACCESS_HISTORY_SEARCH_DEBOUNCE_MS;
  let currentData = initialData;
  let rawQuery = '';
  let appliedQuery = '';
  let visibleLimit = ACCESS_HISTORY_PAGE_SIZE;
  let editedOnly = false;
  let clearMenuOpen = false;
  let docListenersAttached = false;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  container.innerHTML = renderAccessHistoryPageHtml(currentData, {
    query: appliedQuery,
    editedOnly,
    clearMenuOpen,
    limit: visibleLimit,
  });

  const searchInput = container.querySelector<HTMLInputElement>('[data-history-search]');
  const editedBtn = container.querySelector<HTMLButtonElement>('[data-history-filter-edited]');
  const clearWrap = container.querySelector<HTMLElement>('.sb-history-clear-wrap');
  const clearBtn = container.querySelector<HTMLButtonElement>('[data-history-clear-btn]');
  const clearMenu = container.querySelector<HTMLElement>('.sb-history-clear-menu');
  const bodyEl = container.querySelector<HTMLElement>('.sb-history-body');

  function syncControls(): void {
    if (editedBtn) {
      editedBtn.setAttribute('aria-pressed', editedOnly ? 'true' : 'false');
      editedBtn.classList.toggle('is-active', editedOnly);
    }
    if (clearBtn) {
      clearBtn.disabled = currentData.entries.length === 0;
      clearBtn.setAttribute('aria-expanded', clearMenuOpen ? 'true' : 'false');
    }
    if (clearMenu) {
      clearMenu.hidden = !clearMenuOpen;
    }
  }

  function renderBody(): void {
    if (!bodyEl) return;
    bodyEl.innerHTML = renderAccessHistoryBodyHtml(currentData, {
      query: appliedQuery,
      editedOnly,
      limit: visibleLimit,
    });
  }

  function setClearMenuOpen(open: boolean, restoreFocus = false): void {
    if (open && currentData.entries.length === 0) return;
    clearMenuOpen = open;
    syncControls();
    if (open && !docListenersAttached) {
      doc.addEventListener('pointerdown', onDocPointerDown, true);
      doc.addEventListener('keydown', onDocKeyDown);
      docListenersAttached = true;
    } else if (!open && docListenersAttached) {
      doc.removeEventListener('pointerdown', onDocPointerDown, true);
      doc.removeEventListener('keydown', onDocKeyDown);
      docListenersAttached = false;
    }
    if (open) {
      clearMenu?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus?.();
    } else if (restoreFocus) {
      clearBtn?.focus?.();
    }
  }

  function onDocPointerDown(e: Event): void {
    const target = e.target as Node | null;
    if (target && clearWrap?.contains?.(target)) return;
    setClearMenuOpen(false);
  }

  function onDocKeyDown(e: KeyboardEvent): void {
    if (!clearMenuOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setClearMenuOpen(false, true);
      return;
    }
    if (e.key === 'Tab') {
      setClearMenuOpen(false);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !clearMenu) return;
    const options = Array.from(clearMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (options.length === 0) return;
    e.preventDefault();
    const activeIdx = options.indexOf(doc.activeElement as HTMLButtonElement);
    let nextIdx = 0;
    if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = options.length - 1;
    else if (e.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % options.length;
    else nextIdx = activeIdx <= 0 ? options.length - 1 : activeIdx - 1;
    options[nextIdx]?.focus?.();
  }

  function onInput(e: Event): void {
    const target = e.target as HTMLElement | null;
    if (!searchInput || target !== searchInput) return;
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    rawQuery = searchInput.value;
    const nextApplied = rawQuery.trim().length >= ACCESS_HISTORY_SEARCH_MIN_CHARS ? rawQuery : '';
    if (nextApplied === appliedQuery) return;
    if (debounceMs <= 0) {
      appliedQuery = nextApplied;
      visibleLimit = ACCESS_HISTORY_PAGE_SIZE;
      renderBody();
      return;
    }
    searchTimer = setTimeout(() => {
      searchTimer = null;
      appliedQuery = nextApplied;
      visibleLimit = ACCESS_HISTORY_PAGE_SIZE;
      renderBody();
    }, debounceMs);
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.target === searchInput && e.key === 'Escape' && rawQuery) {
      e.preventDefault();
      if (searchTimer !== null) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
      rawQuery = '';
      appliedQuery = '';
      visibleLimit = ACCESS_HISTORY_PAGE_SIZE;
      if (searchInput) searchInput.value = '';
      renderBody();
    }
  }

  function onClick(e: Event): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('[data-history-close]')) {
      host.onClose?.();
      return;
    }

    if (target.closest('[data-history-filter-edited]')) {
      editedOnly = !editedOnly;
      visibleLimit = ACCESS_HISTORY_PAGE_SIZE;
      syncControls();
      renderBody();
      return;
    }

    if (target.closest('[data-history-show-more]')) {
      visibleLimit += ACCESS_HISTORY_PAGE_SIZE;
      renderBody();
      return;
    }

    if (target.closest('[data-history-clear-btn]')) {
      setClearMenuOpen(!clearMenuOpen);
      return;
    }

    const rangeBtn = target.closest('[data-history-clear-range]') as HTMLElement | null;
    if (rangeBtn) {
      const range = rangeBtn.dataset.historyClearRange as ClearHistoryRange | undefined;
      setClearMenuOpen(false);
      if (range === 'hour' || range === 'today' || range === 'all') {
        host.onClearHistory(range);
      }
      return;
    }

    const actionEl = target.closest('[data-history-action]') as HTMLElement | null;
    if (!actionEl) return;
    const action = actionEl.dataset.historyAction;
    const entryId = actionEl.dataset.entryId;
    if (!entryId) return;

    if (action === 'remove-entry') {
      host.onRemoveEntry(entryId);
      return;
    }

    if (action === 'open-entry') {
      const entry = currentData.entries.find((item) => item.id === entryId);
      if (!entry || !currentData.knownPaths.has(entry.path)) return;
      host.onOpenEntry(entry.path, entry.headingSlug);
    }
  }

  container.addEventListener('input', onInput);
  container.addEventListener('keydown', onKeyDown);
  container.addEventListener('click', onClick);
  syncControls();

  return {
    update(nextData: AccessHistoryPageData): void {
      currentData = nextData;
      if (currentData.entries.length === 0 && clearMenuOpen) {
        setClearMenuOpen(false);
      } else {
        syncControls();
      }
      renderBody();
    },
    focusSearch(): void {
      searchInput?.focus?.();
    },
    destroy(): void {
      if (searchTimer !== null) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
      setClearMenuOpen(false);
      container.removeEventListener('input', onInput);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('click', onClick);
      container.innerHTML = '';
    },
  };
}
