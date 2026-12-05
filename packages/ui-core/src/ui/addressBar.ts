import { escapeHtml } from '../markdown/renderer.ts';
import type { SuggestGroup, SuggestItem } from '../search.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';

export type SearchStatus = 'idle' | 'searching-index' | 'searching-files' | 'complete' | 'cancelled' | 'error';

export interface AddressBarHost {
  getSuggestions(query: string): SuggestGroup[];
  searchText?(query: string, options?: { scope?: 'spec' | 'full'; withinPath?: string }): Promise<SuggestGroup[]>;
  /** Optional live-search status, used for progressive Full-search feedback. */
  getSearchStatus?(): SearchStatus;
  /** Starts a search restricted to folder and its descendants. */
  onSearchFolder?(path: string): void;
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
  const trimmed = query.trim();
  if (!trimmed) return escapeHtml(value);
  const parts: string[] = [];
  const lower = value.toLocaleLowerCase();
  const needle = trimmed.toLocaleLowerCase();
  let cursor = 0;
  let match = lower.indexOf(needle, cursor);
  while (match >= 0) {
    parts.push(escapeHtml(value.slice(cursor, match)));
    parts.push(`<mark class="sb-search-highlight">${escapeHtml(value.slice(match, match + trimmed.length))}</mark>`);
    cursor = match + trimmed.length;
    match = lower.indexOf(needle, cursor);
  }
  parts.push(escapeHtml(value.slice(cursor)));
  return parts.join('');
}

function itemIconHtml(item: SuggestItem): string {
  if (item.group === 'bookmarks') {
    if (item.kind === 'dir') {
      return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('folder', 14)}</span>`;
    }
    return `<span class="sb-addr-item-icon sb-addr-item-star" aria-hidden="true">${starSvg(true)}</span>`;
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

/** Pure HTML renderer for address bar suggestion groups. */
export function renderSuggestionsHtml(
  groups: readonly SuggestGroup[],
  activeIndex: number,
  optionIdPrefix: string,
  query = '',
  status: SearchStatus = 'idle'
): string {
  const nonEmpty = groups.filter((g) => g.items.length > 0);
  if (nonEmpty.length === 0 && status !== 'searching-index' && status !== 'searching-files') {
    return '<div class="sb-addr-empty" role="status">No matching files, headings, or bookmarks.</div>';
  }

  let flatIdx = 0;
  const statusHtml = status === 'searching-index' || status === 'searching-files'
    ? `<div class="sb-addr-status is-loading" role="status" aria-live="polite"><span class="sb-search-spinner" aria-hidden="true"></span>${status === 'searching-files' ? 'Searching workspace files…' : 'Searching index…'}</div>`
    : status === 'complete' && nonEmpty.length > 0
      ? '<div class="sb-addr-status" role="status">Search complete</div>'
      : '';
  return nonEmpty
    .map((group) => {
      const itemsHtml = group.items
        .map((item) => {
          const idx = flatIdx++;
          const active = idx === activeIndex;
          const optId = `${optionIdPrefix}-${idx}`;
          const missingCls = item.missing ? ' is-missing' : '';
          const activeCls = active ? ' is-active' : '';
          const detail = item.missing
            ? 'Not in this workspace'
            : item.detail ?? (item.line !== undefined ? `${item.path}:${item.line}` : item.path);
          return (
            `<div id="${escapeHtml(optId)}" class="sb-addr-item${activeCls}${missingCls}" role="option" aria-selected="${active}" data-addr-idx="${idx}">` +
            `${itemIconHtml(item)}` +
            `<span class="sb-addr-item-label">${highlightHtml(item.label, query)}</span>` +
            (detail ? `<span class="sb-addr-item-detail">${highlightHtml(detail, query)}</span>` : '') +
            `</div>`
          );
        })
        .join('');
      return (
        `<div class="sb-addr-group" role="group" aria-label="${escapeHtml(group.title)}">` +
        `<div class="sb-addr-group-title">${escapeHtml(group.title)}</div>` +
        `${itemsHtml}` +
        `</div>`
      );
    })
    .join('') + statusHtml;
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
  return [...kept, ...asyncGroups];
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
  let flatItems: SuggestItem[] = [];
  let activeIndex = -1;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let searchSeq = 0;

  function clearPendingSearch() {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    searchSeq++;
  }

  function renderDropdown() {
    const merged = mergeGroups(syncGroups, asyncGroups);
    flatItems = merged.flatMap((g) => g.items);
    if (activeIndex >= flatItems.length) activeIndex = flatItems.length - 1;

    dropdownEl.innerHTML = renderSuggestionsHtml(merged, activeIndex, optionPrefix, inputEl.value, host.getSearchStatus?.() ?? 'idle');
    updateActiveDescendant();
  }

  function updateActiveDescendant() {
    if (isOpen && activeIndex >= 0 && activeIndex < flatItems.length) {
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
    syncGroups = host.getSuggestions(query);
    asyncGroups = [];
    activeIndex = -1;
    renderDropdown();

    const trimmed = query.trim();
    if (host.searchText && trimmed.length >= 2) {
      const seq = ++searchSeq;
      searchTimer = setTimeout(() => {
        searchTimer = null;
        host.searchText!(trimmed).then(
          (extra) => {
            if (!isOpen || seq !== searchSeq) return;
            asyncGroups = extra;
            renderDropdown();
          },
          () => {
            // ignore cancelled/failed async search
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
      if (flatItems.length > 0) {
        const next = activeIndex < 0 ? 0 : (activeIndex + 1) % flatItems.length;
        setActiveIndex(next);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openDropdown(inputEl.value === currentPath ? '' : inputEl.value);
      }
      if (flatItems.length > 0) {
        const next = activeIndex <= 0 ? flatItems.length - 1 : activeIndex - 1;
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
      if (activeIndex >= 0 && flatItems[activeIndex]) {
        selectItem(flatItems[activeIndex]);
        return;
      }
      const q = inputEl.value.trim();
      if (!q) {
        close();
        return;
      }
      const exactFile = flatItems.find((it) => it.group === 'files' && it.path === q);
      if (exactFile) {
        selectItem(exactFile);
        return;
      }
      close();
      if (looksLikePath(q)) {
        host.onOpenPath(q);
      } else if (host.onFullSearch) {
        host.onFullSearch(q);
      } else if (flatItems.length > 0) {
        host.onSelect(flatItems[0]);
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
    const folderButton = (e.target as HTMLElement).closest('.sb-addr-folder-search') as HTMLButtonElement | null;
    if (folderButton) {
      e.stopPropagation();
      host.onSearchFolder?.(folderButton.dataset.folderPath ?? '');
      return;
    }
    const opt = (e.target as HTMLElement).closest('.sb-addr-item') as HTMLElement | null;
    if (!opt) return;
    const idx = Number(opt.dataset.addrIdx);
    if (Number.isInteger(idx) && flatItems[idx]) {
      selectItem(flatItems[idx]);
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






