import { escapeHtml } from '../markdown/renderer.ts';
import {
  matchRanges,
  SUGGEST_COLLAPSED_LIMIT,
  sortSuggestGroups,
  type SearchScope,
  type SuggestGroup,
  type SuggestGroupKind,
  type SuggestItem,
} from '../search.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';

/** Progress of the host-side text search for the current query. */
export type SearchStatus = 'idle' | 'searching' | 'complete' | 'error';

export interface AddressBarHost {
  getSuggestions(query: string): SuggestGroup[];
  searchText?(query: string): Promise<SuggestGroup[]>;
  /** Search scope switch shown under the results (omit both to hide it). */
  getSearchScope?(): SearchScope;
  onSearchScopeChange?(scope: SearchScope): void;
  /** Folder the search is limited to ('' = whole workspace) and how to lift the limit. */
  getSearchWithin?(): string;
  onSearchWithinChange?(path: string): void;
  onSelect(item: SuggestItem): void;
  onOpenPath(path: string): void;
  onFullSearch?(query: string): void;
  onToggleBookmark(): void;
  onGoHome?(): void;
}

export interface AddressBarController {
  readonly el: HTMLElement;
  setPath(path: string): void;
  setBookmarked(bookmarked: boolean, visible: boolean): void;
  focus(): void;
  close(): void;
  destroy(): void;
}

const SEARCH_DEBOUNCE_MS = 150;
let nextInstanceId = 1;

function starSvg(filled: boolean): string {
  const fill = filled ? 'currentColor' : 'none';
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="sb-icon"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
}

function homeSvg(): string {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="sb-icon"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>`;
}

function highlightHtml(value: string, query: string): string {
  let cursor = 0;
  let html = '';
  for (const { start, end } of matchRanges(value, query)) {
    html += `${escapeHtml(value.slice(cursor, start))}<mark class="sb-search-highlight">${escapeHtml(value.slice(start, end))}</mark>`;
    cursor = end;
  }
  return html + escapeHtml(value.slice(cursor));
}

function itemIconHtml(item: SuggestItem): string {
  if (item.group === 'bookmarks') {
    if (item.kind === 'dir') {
      return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('folder', 14)}</span>`;
    }
    return `<span class="sb-addr-item-icon sb-bm-item-icon" aria-hidden="true">${iconSvg('bookmark', 14)}</span>`;
  }
  if (item.group === 'headings') {
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('heading-2', 14)}</span>`;
  }
  if (item.group === 'text') {
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('search', 14)}</span>`;
  }
  if (item.kind === 'dir') {
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('folder', 14)}</span>`;
  }
  return `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(item.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(item.path), 14)}</span>`;
}

/** One keyboard-navigable row of the dropdown: a result, or the "Show more" row of a group. */
export type SuggestRow =
  | { type: 'item'; item: SuggestItem }
  | { type: 'more'; group: SuggestGroupKind; label: string };

export interface SuggestSection {
  group: SuggestGroup;
  rows: SuggestRow[];
  /** Shown under an expanded group whose results were still cut off. */
  note?: string;
}

/** Decide which rows are visible: first few per group until the group is expanded. */
export function buildSuggestSections(
  groups: readonly SuggestGroup[],
  expanded: ReadonlySet<SuggestGroupKind> = new Set()
): SuggestSection[] {
  return groups
    .filter((group) => group.items.length > 0)
    .map((group) => {
      const isExpanded = expanded.has(group.kind);
      const visible = isExpanded ? group.items : group.items.slice(0, SUGGEST_COLLAPSED_LIMIT);
      const rows: SuggestRow[] = visible.map((item) => ({ type: 'item', item }));
      const hidden = group.items.length - visible.length;
      if (hidden > 0) {
        rows.push({ type: 'more', group: group.kind, label: `Show ${hidden} more ${group.title.toLowerCase()}` });
      }
      const cutOff = isExpanded && (group.total ?? group.items.length) > group.items.length;
      return {
        group,
        rows,
        ...(cutOff ? { note: 'Showing the first results. Refine your search to narrow it down.' } : {}),
      };
    });
}

/** Pure HTML renderer for address bar suggestion groups. */
export function renderSuggestionsHtml(
  groups: readonly SuggestGroup[],
  activeIndex: number,
  optionIdPrefix: string,
  query = '',
  opts: { status?: SearchStatus; folderSearch?: boolean; expanded?: ReadonlySet<SuggestGroupKind> } = {}
): string {
  const status = opts.status ?? 'idle';
  const sections = buildSuggestSections(groups, opts.expanded);
  if (sections.length === 0 && status !== 'searching') {
    return '<div class="sb-addr-empty" role="status">No matching files, headings, or bookmarks.</div>';
  }

  let flatIdx = 0;
  const statusHtml = status === 'searching'
    ? '<div class="sb-addr-status is-loading" role="status" aria-live="polite"><span class="sb-search-spinner" aria-hidden="true"></span>Searching workspace files…</div>'
    : status === 'error'
      ? '<div class="sb-addr-status" role="status">Text search failed.</div>'
      : status === 'complete' && sections.length > 0
        ? '<div class="sb-addr-status" role="status">Search complete</div>'
        : '';
  return sections
    .map(({ group, rows, note }) => {
      const rowsHtml = rows
        .map((row) => {
          const idx = flatIdx++;
          const active = idx === activeIndex;
          const optId = `${optionIdPrefix}-${idx}`;
          const activeCls = active ? ' is-active' : '';
          if (row.type === 'more') {
            return `<div id="${escapeHtml(optId)}" class="sb-addr-item sb-addr-more${activeCls}" role="option" aria-selected="${active}" data-addr-idx="${idx}">${escapeHtml(row.label)}</div>`;
          }
          const item = row.item;
          const missingCls = item.missing ? ' is-missing' : '';
          const detail = item.missing
            ? 'Not in this workspace'
            : item.detail ?? (item.line !== undefined ? `${item.path}:${item.line}` : item.path);
          return (
            `<div id="${escapeHtml(optId)}" class="sb-addr-item${activeCls}${missingCls}" role="option" aria-selected="${active}" data-addr-idx="${idx}">` +
            `${itemIconHtml(item)}` +
            `<span class="sb-addr-item-label">${highlightHtml(item.label, query)}</span>` +
            (detail ? `<span class="sb-addr-item-detail">${highlightHtml(detail, query)}</span>` : '') +
            (opts.folderSearch && item.kind === 'dir' && !item.missing
              ? `<button type="button" class="sb-addr-folder-search" data-folder-path="${escapeHtml(item.path)}" title="Search in this folder" aria-label="Search in ${escapeHtml(item.label)}">${iconSvg('search', 12)}</button>`
              : '') +
            `</div>`
          );
        })
        .join('');
      return (
        `<div class="sb-addr-group" role="group" aria-label="${escapeHtml(group.title)}">` +
        `<div class="sb-addr-group-title">${escapeHtml(group.title)}</div>` +
        `${rowsHtml}` +
        (note ? `<div class="sb-addr-group-note" role="status">${escapeHtml(note)}</div>` : '') +
        `</div>`
      );
    })
    .join('') + statusHtml;
}

/** Scope switch and "searching in <folder>" chip shown under the results. */
export function renderSearchFooterHtml(scope: SearchScope, within: string): string {
  const btn = (value: SearchScope, label: string) =>
    `<button type="button" class="sb-addr-scope-btn${scope === value ? ' is-active' : ''}" data-scope="${value}" aria-pressed="${scope === value}">${label}</button>`;
  const chip = within
    ? `<span class="sb-addr-within">In <b>${escapeHtml(within)}</b><button type="button" class="sb-addr-within-clear" aria-label="Search the whole workspace" title="Search the whole workspace">×</button></span>`
    : '';
  return `<div class="sb-addr-footer"><span class="sb-addr-scope" role="group" aria-label="Search scope">${btn('spec', 'Spec files')}${btn('full', 'All files')}</span>${chip}</div>`;
}

/** Heuristic: does the typed string look like a direct workspace path? */
export function looksLikePath(query: string): boolean {
  const q = query.trim();
  if (!q || /\s/.test(q) && !q.includes('/') && !q.includes('\\')) return false;
  if (q.includes('/') || q.includes('\\')) return true;
  return /^[^/\\]+\.[a-z0-9]{1,8}$/i.test(q);
}

function mergeGroups(syncGroups: SuggestGroup[], asyncGroups: SuggestGroup[]): SuggestGroup[] {
  if (asyncGroups.length === 0) return syncGroups;
  const asyncKinds = new Set(asyncGroups.map((g) => g.kind));
  const kept = syncGroups.filter((g) => !asyncKinds.has(g.kind));
  return sortSuggestGroups([...kept, ...asyncGroups]);
}

export function createAddressBar(doc: Document, host: AddressBarHost): AddressBarController {
  const instId = nextInstanceId++;
  const listboxId = `sb-addr-listbox-${instId}`;
  const optionPrefix = `sb-addr-opt-${instId}`;

  const el = doc.createElement('div');
  el.className = 'sb-addr-bar';

  const homeHtml = host.onGoHome
    ? `<button type="button" class="sb-addr-home" title="Home" aria-label="Home">${homeSvg()}</button>`
    : '';

  el.innerHTML =
    `${homeHtml}` +
    `<div class="sb-addr-field">` +
    `<span class="sb-addr-icon" aria-hidden="true">${iconSvg('search', 14)}</span>` +
    `<input type="text" class="sb-addr-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${listboxId}" aria-label="Address bar and search" placeholder="Search files, headings, bookmarks, or enter a path… (Ctrl+L)" autocomplete="off" spellcheck="false" />` +
    `<button type="button" class="sb-addr-star" aria-pressed="false" title="Bookmark this page" aria-label="Bookmark this page" hidden>${starSvg(false)}</button>` +
    `</div>` +
    `<div id="${listboxId}" class="sb-addr-dropdown" role="listbox" aria-label="Suggestions" hidden></div>`;

  const homeBtn = el.querySelector('.sb-addr-home') as HTMLButtonElement | null;
  const inputEl = el.querySelector('.sb-addr-input') as HTMLInputElement;
  const starBtn = el.querySelector('.sb-addr-star') as HTMLButtonElement;
  const dropdownEl = el.querySelector('.sb-addr-dropdown') as HTMLElement;

  let currentPath = '';
  let isOpen = false;
  let syncGroups: SuggestGroup[] = [];
  let asyncGroups: SuggestGroup[] = [];
  let flatRows: SuggestRow[] = [];
  const expandedGroups = new Set<SuggestGroupKind>();
  let activeIndex = -1;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let searchSeq = 0;
  let status: SearchStatus = 'idle';

  function clearPendingSearch() {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    searchSeq++;
  }

  function renderDropdown() {
    const merged = mergeGroups(syncGroups, asyncGroups);
    flatRows = buildSuggestSections(merged, expandedGroups).flatMap((section) => section.rows);
    if (activeIndex >= flatRows.length) activeIndex = flatRows.length - 1;

    dropdownEl.innerHTML =
      renderSuggestionsHtml(merged, activeIndex, optionPrefix, inputEl.value, {
        status,
        folderSearch: Boolean(host.onSearchWithinChange),
        expanded: expandedGroups,
      }) +
      (host.getSearchScope && host.onSearchScopeChange
        ? renderSearchFooterHtml(host.getSearchScope(), host.getSearchWithin?.() ?? '')
        : '');
    updateActiveDescendant();
  }

  function expandGroup(kind: SuggestGroupKind) {
    expandedGroups.add(kind);
    renderDropdown();
  }

  function updateActiveDescendant() {
    if (isOpen && activeIndex >= 0 && activeIndex < flatRows.length) {
      const optId = `${optionPrefix}-${activeIndex}`;
      inputEl.setAttribute('aria-activedescendant', optId);
      const activeEl = dropdownEl.querySelector(`#${optId}`) as HTMLElement | null;
      activeEl?.scrollIntoView?.({ block: 'nearest' });
    } else {
      inputEl.removeAttribute('aria-activedescendant');
    }
  }

  function setActiveIndex(next: number) {
    activeIndex = next;
    dropdownEl.querySelectorAll('.sb-addr-item').forEach((node) => {
      const itemEl = node as HTMLElement;
      const idx = Number(itemEl.dataset.addrIdx);
      const on = idx === activeIndex;
      itemEl.classList.toggle('is-active', on);
      itemEl.setAttribute('aria-selected', String(on));
    });
    updateActiveDescendant();
  }

  function refreshSuggestions(query: string) {
    clearPendingSearch();
    expandedGroups.clear();
    syncGroups = host.getSuggestions(query);
    asyncGroups = [];
    activeIndex = -1;
    status = 'idle';
    renderDropdown();

    const trimmed = query.trim();
    if (host.searchText && trimmed.length >= 2) {
      const seq = ++searchSeq;
      status = 'searching';
      renderDropdown();
      searchTimer = setTimeout(() => {
        searchTimer = null;
        host.searchText!(trimmed).then(
          (extra) => {
            if (!isOpen || seq !== searchSeq) return;
            asyncGroups = extra;
            status = 'complete';
            renderDropdown();
          },
          () => {
            if (!isOpen || seq !== searchSeq) return;
            status = 'error';
            renderDropdown();
          }
        );
      }, SEARCH_DEBOUNCE_MS);
    }
  }

  function openDropdown(query: string) {
    isOpen = true;
    el.classList.add('is-open');
    inputEl.setAttribute('aria-expanded', 'true');
    dropdownEl.hidden = false;
    refreshSuggestions(query);
  }

  function close() {
    clearPendingSearch();
    // A folder limit only lasts for one search session.
    if (host.getSearchWithin?.()) host.onSearchWithinChange?.('');
    isOpen = false;
    activeIndex = -1;
    el.classList.remove('is-open');
    inputEl.setAttribute('aria-expanded', 'false');
    inputEl.removeAttribute('aria-activedescendant');
    dropdownEl.hidden = true;
  }

  function selectItem(item: SuggestItem) {
    close();
    host.onSelect(item);
    inputEl.blur();
  }

  homeBtn?.addEventListener('click', () => {
    close();
    host.onGoHome?.();
  });

  starBtn.addEventListener('click', () => {
    host.onToggleBookmark();
  });

  inputEl.addEventListener('focus', () => {
    inputEl.select?.();
    if (!isOpen) {
      const query = inputEl.value === currentPath ? '' : inputEl.value;
      openDropdown(query);
    }
  });

  inputEl.addEventListener('click', () => {
    if (!isOpen) {
      inputEl.select?.();
      const query = inputEl.value === currentPath ? '' : inputEl.value;
      openDropdown(query);
    }
  });

  inputEl.addEventListener('input', () => {
    if (!isOpen) {
      openDropdown(inputEl.value);
    } else {
      refreshSuggestions(inputEl.value);
    }
  });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        openDropdown(inputEl.value === currentPath ? '' : inputEl.value);
      }
      if (flatRows.length > 0) {
        const next = activeIndex < 0 ? 0 : (activeIndex + 1) % flatRows.length;
        setActiveIndex(next);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openDropdown(inputEl.value === currentPath ? '' : inputEl.value);
      }
      if (flatRows.length > 0) {
        const next = activeIndex <= 0 ? flatRows.length - 1 : activeIndex - 1;
        setActiveIndex(next);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      inputEl.value = currentPath;
      inputEl.blur();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const activeRow = activeIndex >= 0 ? flatRows[activeIndex] : undefined;
      if (activeRow?.type === 'more') {
        expandGroup(activeRow.group);
        return;
      }
      if (activeRow) {
        selectItem(activeRow.item);
        return;
      }
      const q = inputEl.value.trim();
      if (!q) {
        close();
        return;
      }
      const resultItems = flatRows.flatMap((row) => (row.type === 'item' ? [row.item] : []));
      const exactFile = resultItems.find((it) => it.group === 'files' && it.path === q);
      if (exactFile) {
        selectItem(exactFile);
        return;
      }
      close();
      if (looksLikePath(q)) {
        host.onOpenPath(q);
      } else if (host.onFullSearch) {
        host.onFullSearch(q);
      } else if (resultItems.length > 0) {
        host.onSelect(resultItems[0]);
      } else {
        host.onOpenPath(q);
      }
      inputEl.blur();
    }
  });

  dropdownEl.addEventListener('mousedown', (e) => {
    // Keep input focused until click fires
    e.preventDefault();
  });

  dropdownEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const rerun = () => refreshSuggestions(inputEl.value === currentPath ? '' : inputEl.value);
    const folderButton = target.closest('.sb-addr-folder-search') as HTMLButtonElement | null;
    if (folderButton) {
      e.stopPropagation();
      host.onSearchWithinChange?.(folderButton.dataset.folderPath ?? '');
      rerun();
      return;
    }
    const scopeButton = target.closest('.sb-addr-scope-btn') as HTMLButtonElement | null;
    if (scopeButton) {
      host.onSearchScopeChange?.(scopeButton.dataset.scope === 'full' ? 'full' : 'spec');
      rerun();
      return;
    }
    if (target.closest('.sb-addr-within-clear')) {
      host.onSearchWithinChange?.('');
      rerun();
      return;
    }
    const opt = (e.target as HTMLElement).closest('.sb-addr-item') as HTMLElement | null;
    if (!opt) return;
    const idx = Number(opt.dataset.addrIdx);
    const row = Number.isInteger(idx) ? flatRows[idx] : undefined;
    if (row?.type === 'more') {
      expandGroup(row.group);
    } else if (row) {
      selectItem(row.item);
    }
  });

  function onDocPointerDown(e: Event) {
    if (!isOpen) return;
    const target = e.target as Node | null;
    if (target && !el.contains(target)) {
      close();
      inputEl.value = currentPath;
    }
  }

  doc.addEventListener('pointerdown', onDocPointerDown);

  return {
    el,
    setPath(path) {
      currentPath = path;
      if (!isOpen) {
        inputEl.value = path;
      }
    },
    setBookmarked(bookmarked, visible) {
      starBtn.hidden = !visible;
      starBtn.classList.toggle('is-bookmarked', bookmarked);
      starBtn.setAttribute('aria-pressed', String(bookmarked));
      const label = bookmarked ? 'Remove bookmark' : 'Bookmark this page';
      starBtn.title = label;
      starBtn.setAttribute('aria-label', label);
      starBtn.innerHTML = starSvg(bookmarked);
    },
    focus() {
      inputEl.focus();
      inputEl.select?.();
      openDropdown(inputEl.value === currentPath ? '' : inputEl.value);
    },
    close,
    destroy() {
      clearPendingSearch();
      doc.removeEventListener('pointerdown', onDocPointerDown);
    },
  };
}
