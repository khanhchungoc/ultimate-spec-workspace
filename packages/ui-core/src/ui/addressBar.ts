import type { FileTreeNode } from '../adapter.ts';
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
import { getFileTreeIconName, getFileTreeIconTone, iconSvg, TREE_SPACER_HTML, treeChevronHtml } from './icons.ts';

/** Progress of the host-side text search for the current query. */
export type SearchStatus = 'idle' | 'searching' | 'complete' | 'error';

export interface AddressBarHost {
  getSuggestions(query: string): SuggestGroup[];
  searchText?(query: string): Promise<SuggestGroup[]>;
  /** Direct children of a folder for inline browsing in search results (omit to disable folder expansion). */
  getFolderChildren?(dirPath: string): readonly FileTreeNode[] | undefined;
  /** Load direct children for a lazy folder when expanded in search results. */
  loadFolderChildren?(dirPath: string): Promise<readonly FileTreeNode[]>;
  /** Search scope switch shown under the results (omit both to hide it). */
  getSearchScope?(): SearchScope;
  onSearchScopeChange?(scope: SearchScope): void;
  /** Folder the search is limited to ('' = whole workspace) and how to lift the limit. */
  getSearchWithin?(): string;
  onSearchWithinChange?(path: string): void;
  onSelect(item: SuggestItem): void;
  onSelectInNewTab?(item: SuggestItem): void;
  onOpenPath(path: string): void;
  onFullSearch?(query: string): void;
  onToggleBookmark(): void;
  onCopyPath?(path: string): void;
  onGoHome?(): void;
}

export interface AddressBarController {
  readonly el: HTMLElement;
  setPath(path: string): void;
  setBookmarked(bookmarked: boolean, visible: boolean): void;
  focus(): void;
  /** Show the same suggestions under other search inputs (e.g. the Home page's) inside `root`. */
  bindSearchRoot(root: HTMLElement, selector: string): () => void;
  close(): void;
  destroy(): void;
}

const SEARCH_DEBOUNCE_MS = 150;
const MAX_TREE_BROWSE_DEPTH = 20;
let nextInstanceId = 1;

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

function itemIconHtml(item: SuggestItem, expanded = false): string {
  if (item.group === 'bookmarks') {
    if (item.kind === 'dir') {
      return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', 14)}</span>`;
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
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', 14)}</span>`;
  }
  return `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(item.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(item.path), 14)}</span>`;
}

function folderToggleBtnHtml(expandKey: string, dirPath: string, label: string, expanded: boolean): string {
  const action = expanded ? 'Collapse' : 'Expand';
  return `<button type="button" class="sb-addr-folder-toggle" data-toggle-dir-key="${escapeHtml(expandKey)}" data-toggle-dir-path="${escapeHtml(dirPath)}" aria-expanded="${expanded}" aria-label="${action} ${escapeHtml(label)}" title="${action} folder">${treeChevronHtml(expanded)}</button>`;
}

/** Options enabling inline folder expansion inside search results. */
export interface FolderBrowseOptions {
  expandedFolders: ReadonlySet<string>;
  getFolderChildren: (dirPath: string) => readonly FileTreeNode[] | undefined;
  loadingFolders?: ReadonlySet<string>;
  failedFolders?: ReadonlySet<string>;
}

/** One keyboard-navigable row of the dropdown: a result, an expanded folder child, or "Show more". */
export type SuggestRow =
  | { type: 'item'; item: SuggestItem }
  | { type: 'more'; group: SuggestGroupKind; label: string }
  | { type: 'tree-dir'; path: string; label: string; depth: number; expandKey: string; expanded: boolean; hidden?: boolean }
  | { type: 'tree-file'; path: string; label: string; depth: number; hidden?: boolean };

export interface SuggestSection {
  group: SuggestGroup;
  rows: SuggestRow[];
  /** Shown under an expanded group whose results were still cut off. */
  note?: string;
}

function appendExpandedFolderRows(
  rows: SuggestRow[],
  parentExpandKey: string,
  dirPath: string,
  depth: number,
  browse: FolderBrowseOptions
): void {
  if (depth > MAX_TREE_BROWSE_DEPTH) return;
  const children = browse.getFolderChildren(dirPath);
  if (!children?.length) return;
  for (const child of children) {
    if (child.kind === 'dir') {
      const childKey = `${parentExpandKey}>${child.path}`;
      const childExpanded = browse.expandedFolders.has(childKey);
      rows.push({
        type: 'tree-dir',
        path: child.path,
        label: child.name,
        depth,
        expandKey: childKey,
        expanded: childExpanded,
        ...(child.hidden ? { hidden: true } : {}),
      });
      if (childExpanded) {
        appendExpandedFolderRows(rows, childKey, child.path, depth + 1, browse);
      }
    } else {
      rows.push({
        type: 'tree-file',
        path: child.path,
        label: child.name,
        depth,
        ...(child.hidden ? { hidden: true } : {}),
      });
    }
  }
}

/** Decide which rows are visible: first few per group until the group is expanded. */
export function buildSuggestSections(
  groups: readonly SuggestGroup[],
  expanded: ReadonlySet<SuggestGroupKind> = new Set(),
  folderBrowse?: FolderBrowseOptions
): SuggestSection[] {
  return groups
    .filter((group) => group.items.length > 0)
    .map((group) => {
      const isExpanded = expanded.has(group.kind);
      const visible = isExpanded ? group.items : group.items.slice(0, SUGGEST_COLLAPSED_LIMIT);
      const rows: SuggestRow[] = [];
      for (const item of visible) {
        rows.push({ type: 'item', item });
        if (folderBrowse && item.kind === 'dir' && !item.missing && folderBrowse.expandedFolders.has(item.id)) {
          appendExpandedFolderRows(rows, item.id, item.path, 1, folderBrowse);
        }
      }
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

function renderFolderStatusHtml(dirPath: string, depth: number, browse: FolderBrowseOptions): string {
  const style = ` style="--sb-depth:${depth}"`;
  if (browse.loadingFolders?.has(dirPath)) {
    return `<div class="sb-addr-tree-status" role="status"${style}><span class="sb-search-spinner" aria-hidden="true"></span>Loading…</div>`;
  }
  if (browse.failedFolders?.has(dirPath)) {
    return `<div class="sb-addr-tree-status" role="status"${style}>Could not load folder</div>`;
  }
  const children = browse.getFolderChildren(dirPath);
  if (children && children.length === 0) {
    return `<div class="sb-addr-tree-status"${style}>Empty folder</div>`;
  }
  return '';
}

/** Pure HTML renderer for recent search chips. */
export function renderRecentSearchesHtml(queries: readonly string[]): string {
  if (queries.length === 0) return '';
  const chips = queries
    .map((q) => `<button type="button" class="sb-addr-recent-chip" data-recent-query="${escapeHtml(q)}">${escapeHtml(q)}</button>`)
    .join('');
  return `<div class="sb-addr-recents" role="group" aria-label="Recent searches"><span class="sb-addr-recents-label">Recent</span>${chips}</div>`;
}

/** Pure HTML renderer for address bar suggestion groups. */
export function renderSuggestionsHtml(
  groups: readonly SuggestGroup[],
  activeIndex: number,
  optionIdPrefix: string,
  query = '',
  opts: {
    status?: SearchStatus;
    folderSearch?: boolean;
    expanded?: ReadonlySet<SuggestGroupKind>;
    folderBrowse?: FolderBrowseOptions;
  } = {}
): string {
  const status = opts.status ?? 'idle';
  const sections = buildSuggestSections(groups, opts.expanded, opts.folderBrowse);
  if (sections.length === 0 && status !== 'searching') {
    return !query.trim()
      ? '<div class="sb-addr-empty" role="status">Type to search files, headings, or bookmarks, or enter a path…</div>'
      : '<div class="sb-addr-empty" role="status">No matching files, headings, or bookmarks.</div>';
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
          if (row.type === 'tree-dir') {
            const hiddenCls = row.hidden ? ' is-hidden' : '';
            const toggleHtml = folderToggleBtnHtml(row.expandKey, row.path, row.label, row.expanded);
            const iconHtml = `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg(row.expanded ? 'folder-open' : 'folder', 14)}</span>`;
            const searchBtn = opts.folderSearch
              ? `<button type="button" class="sb-addr-folder-search" data-folder-path="${escapeHtml(row.path)}" title="Search in this folder" aria-label="Search in ${escapeHtml(row.label)}">${iconSvg('search', 12)}</button>`
              : '';
            const emptyHtml = row.expanded && opts.folderBrowse
              ? renderFolderStatusHtml(row.path, row.depth + 1, opts.folderBrowse)
              : '';
            return (
              `<div id="${escapeHtml(optId)}" class="sb-addr-item sb-addr-tree-row sb-addr-tree-dir${activeCls}${hiddenCls}" role="option" aria-selected="${active}" aria-expanded="${row.expanded}" data-addr-idx="${idx}" style="--sb-depth:${row.depth}" title="${escapeHtml(row.path)}">` +
              `${toggleHtml}${iconHtml}` +
              `<span class="sb-addr-item-label">${escapeHtml(row.label)}</span>` +
              `${searchBtn}` +
              `</div>${emptyHtml}`
            );
          }
          if (row.type === 'tree-file') {
            const hiddenCls = row.hidden ? ' is-hidden' : '';
            const iconHtml = `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(row.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(row.path), 14)}</span>`;
            return (
              `<div id="${escapeHtml(optId)}" class="sb-addr-item sb-addr-tree-row sb-addr-tree-file${activeCls}${hiddenCls}" role="option" aria-selected="${active}" data-addr-idx="${idx}" style="--sb-depth:${row.depth}" title="${escapeHtml(row.path)}">` +
              `${TREE_SPACER_HTML}${iconHtml}` +
              `<span class="sb-addr-item-label">${escapeHtml(row.label)}</span>` +
              `</div>`
            );
          }
          const item = row.item;
          const missingCls = item.missing ? ' is-missing' : '';
          const canExpand = Boolean(opts.folderBrowse && item.kind === 'dir' && !item.missing);
          const isExpanded = canExpand && opts.folderBrowse!.expandedFolders.has(item.id);
          const detail = item.missing
            ? 'Not in this workspace'
            : item.detail ?? (item.line !== undefined ? `${item.path}:${item.line}` : item.path);
          const fullTooltip = item.missing
            ? `${item.path} (not in this workspace)`
            : item.line !== undefined
              ? `${item.path}:${item.line}`
              : item.path;
          const titleAttr = fullTooltip ? ` title="${escapeHtml(fullTooltip)}"` : '';
          const expandedAttr = canExpand ? ` aria-expanded="${isExpanded}"` : '';
          const toggleHtml = canExpand ? folderToggleBtnHtml(item.id, item.path, item.label, isExpanded) : '';
          const emptyHtml = isExpanded && opts.folderBrowse
            ? renderFolderStatusHtml(item.path, 1, opts.folderBrowse)
            : '';
          return (
            `<div id="${escapeHtml(optId)}" class="sb-addr-item${activeCls}${missingCls}" role="option" aria-selected="${active}"${expandedAttr} data-addr-idx="${idx}"${titleAttr}>` +
            `${toggleHtml}${itemIconHtml(item, isExpanded)}` +
            `<span class="sb-addr-item-label">${highlightHtml(item.label, query)}</span>` +
            (detail ? `<span class="sb-addr-item-detail">${highlightHtml(detail, query)}</span>` : '') +
            (opts.folderSearch && item.kind === 'dir' && !item.missing
              ? `<button type="button" class="sb-addr-folder-search" data-folder-path="${escapeHtml(item.path)}" title="Search in this folder" aria-label="Search in ${escapeHtml(item.label)}">${iconSvg('search', 12)}</button>`
              : '') +
            `</div>${emptyHtml}`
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

/** Banner at the top of the dropdown when searching inside a folder. */
export function renderWithinBannerHtml(within: string): string {
  if (!within) return '';
  return `<div class="sb-addr-within-bar" role="status"><button type="button" class="sb-addr-within-back" aria-label="Back to previous search" title="Back">← Back</button><span class="sb-addr-within-path">In <b>${escapeHtml(within)}</b></span></div>`;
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
    `<span class="sb-addr-hint-slot">` +
    `<kbd class="sb-addr-shortcut" aria-hidden="true">Ctrl+L</kbd>` +
    `<button type="button" class="sb-addr-copy" aria-label="Copy address" title="Copy address" hidden>${iconSvg('copy', 14)}</button>` +
    `</span>` +
    `<button type="button" class="sb-addr-clear" aria-label="Clear search" title="Clear" hidden>×</button>` +
    `<button type="button" class="sb-addr-bookmark" aria-pressed="false" title="Bookmark this page" aria-label="Bookmark this page" hidden>${iconSvg('bookmark', 16)}</button>` +
    `<div id="${listboxId}" class="sb-addr-dropdown" role="listbox" aria-label="Suggestions" hidden></div>` +
    `</div>`;

  const homeBtn = el.querySelector('.sb-addr-home') as HTMLButtonElement | null;
  const fieldEl = el.querySelector('.sb-addr-field') as HTMLElement;
  const inputEl = el.querySelector('.sb-addr-input') as HTMLInputElement;
  const shortcutEl = el.querySelector('.sb-addr-shortcut') as HTMLElement | null;
  const copyBtn = el.querySelector('.sb-addr-copy') as HTMLButtonElement | null;
  const clearBtn = el.querySelector('.sb-addr-clear') as HTMLButtonElement;
  const bookmarkBtn = el.querySelector('.sb-addr-bookmark') as HTMLButtonElement;
  const dropdownEl = el.querySelector('.sb-addr-dropdown') as HTMLElement;

  let currentPath = '';
  let isOpen = false;
  // The input the dropdown currently serves: this bar's own, or one bound with `bindSearchRoot`.
  let activeInput = inputEl;
  let activeAnchor = fieldEl;
  let syncGroups: SuggestGroup[] = [];
  let asyncGroups: SuggestGroup[] = [];
  let flatRows: SuggestRow[] = [];
  const expandedGroups = new Set<SuggestGroupKind>();
  const expandedFolders = new Set<string>();
  const loadingFolders = new Set<string>();
  const failedFolders = new Set<string>();
  let folderLoadSeq = 0;
  let activeIndex = -1;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  let searchSeq = 0;
  let status: SearchStatus = 'idle';
  let selectOnMouseUp = false;
  const recentQueries: string[] = [];
  const withinBackStack: Array<{ within: string; query: string }> = [];

  function syncClearBtn() {
    clearBtn.hidden = !(isOpen && activeInput === inputEl && inputEl.value.length > 0);
  }

  function syncCopyBtn() {
    if (!copyBtn) return;
    copyBtn.hidden = !currentPath || isOpen;
  }

  function syncShortcut() {
    if (!shortcutEl) return;
    if (isOpen) {
      shortcutEl.hidden = true;
      return;
    }
    shortcutEl.hidden = false;
    // Hide the Ctrl+L badge if it would crowd/truncate the input text.
    if (inputEl.clientWidth > 0 && inputEl.value.length > 0 && inputEl.scrollWidth > inputEl.clientWidth) {
      shortcutEl.hidden = true;
    }
  }

  function recordRecentQuery(raw: string) {
    const q = raw.trim();
    if (!q) return;
    const lower = q.toLowerCase();
    const existing = recentQueries.findIndex((item) => item.toLowerCase() === lower);
    if (existing !== -1) recentQueries.splice(existing, 1);
    recentQueries.unshift(q);
    if (recentQueries.length > 5) recentQueries.length = 5;
  }

  function clearPendingSearch() {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    searchSeq++;
  }

  function clearExpandedFolders() {
    expandedFolders.clear();
    loadingFolders.clear();
    failedFolders.clear();
    folderLoadSeq++;
  }

  function getFolderBrowseOptions(): FolderBrowseOptions | undefined {
    if (!host.getFolderChildren) return undefined;
    return {
      expandedFolders,
      getFolderChildren: host.getFolderChildren,
      loadingFolders,
      failedFolders,
    };
  }

  function renderDropdown() {
    const merged = mergeGroups(syncGroups, asyncGroups);
    const folderBrowse = getFolderBrowseOptions();
    flatRows = buildSuggestSections(merged, expandedGroups, folderBrowse).flatMap((section) => section.rows);
    if (activeIndex >= flatRows.length) activeIndex = flatRows.length - 1;

    const activeQuery = queryOf(activeInput);
    const within = host.getSearchWithin?.() ?? '';
    const recentsHtml = !activeQuery.trim() && recentQueries.length > 0
      ? renderRecentSearchesHtml(recentQueries)
      : '';

    dropdownEl.innerHTML =
      renderWithinBannerHtml(within) +
      recentsHtml +
      renderSuggestionsHtml(merged, activeIndex, optionPrefix, activeQuery, {
        status,
        folderSearch: Boolean(host.onSearchWithinChange),
        expanded: expandedGroups,
        folderBrowse,
      }) +
      (host.getSearchScope && host.onSearchScopeChange
        ? renderSearchFooterHtml(host.getSearchScope(), within)
        : '');
    updateActiveDescendant();
  }

  function expandGroup(kind: SuggestGroupKind) {
    expandedGroups.add(kind);
    renderDropdown();
  }

  function toggleFolder(expandKey: string, dirPath: string) {
    if (!host.getFolderChildren) return;
    if (expandedFolders.has(expandKey)) {
      expandedFolders.delete(expandKey);
      renderDropdown();
      return;
    }
    expandedFolders.add(expandKey);
    const children = host.getFolderChildren(dirPath);
    if (children === undefined && host.loadFolderChildren && !loadingFolders.has(dirPath)) {
      loadingFolders.add(dirPath);
      failedFolders.delete(dirPath);
      const seq = folderLoadSeq;
      host.loadFolderChildren(dirPath).then(
        () => {
          loadingFolders.delete(dirPath);
          if (!isOpen || seq !== folderLoadSeq) return;
          renderDropdown();
        },
        () => {
          loadingFolders.delete(dirPath);
          if (!isOpen || seq !== folderLoadSeq) return;
          failedFolders.add(dirPath);
          renderDropdown();
        }
      );
    }
    renderDropdown();
  }

  /** Point the dropdown at `input`, placed under `anchor` (the input's own box). */
  function activate(input: HTMLInputElement, anchor: HTMLElement) {
    if (input !== activeInput) {
      activeInput.setAttribute('aria-expanded', 'false');
      activeInput.removeAttribute('aria-activedescendant');
      activeInput = input;
    }
    if (anchor !== activeAnchor) {
      activeAnchor = anchor;
      anchor.appendChild(dropdownEl);
    }
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', listboxId);
  }

  /** What to search for: the bar shows the open file's path when idle, which is not a query. */
  function queryOf(input: HTMLInputElement): string {
    return input === inputEl && input.value === currentPath ? '' : input.value;
  }

  function updateActiveDescendant() {
    if (isOpen && activeIndex >= 0 && activeIndex < flatRows.length) {
      const optId = `${optionPrefix}-${activeIndex}`;
      activeInput.setAttribute('aria-activedescendant', optId);
      const activeEl = dropdownEl.querySelector(`#${optId}`) as HTMLElement | null;
      activeEl?.scrollIntoView?.({ block: 'nearest' });
    } else {
      activeInput.removeAttribute('aria-activedescendant');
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
    clearExpandedFolders();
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
    activeInput.setAttribute('aria-expanded', 'true');
    dropdownEl.hidden = false;
    syncClearBtn();
    syncCopyBtn();
    syncShortcut();
    refreshSuggestions(query);
  }

  function exitFolderSearch() {
    const prev = withinBackStack.pop();
    host.onSearchWithinChange?.(prev?.within ?? '');
    if (prev) activeInput.value = prev.query;
    selectOnMouseUp = false;
    activeInput.focus();
    syncClearBtn();
    refreshSuggestions(queryOf(activeInput));
  }

  function close() {
    clearPendingSearch();
    clearExpandedFolders();
    withinBackStack.length = 0;
    // A folder limit only lasts for one search session.
    if (host.getSearchWithin?.()) host.onSearchWithinChange?.('');
    isOpen = false;
    activeIndex = -1;
    el.classList.remove('is-open');
    activeInput.setAttribute('aria-expanded', 'false');
    activeInput.removeAttribute('aria-activedescendant');
    dropdownEl.hidden = true;
    activate(inputEl, fieldEl);
    syncClearBtn();
    syncCopyBtn();
    syncShortcut();
  }

  function selectItem(item: SuggestItem) {
    const input = activeInput;
    recordRecentQuery(queryOf(input));
    close();
    host.onSelect(item);
    input.blur();
  }

  function selectItemInNewTab(item: SuggestItem) {
    const input = activeInput;
    recordRecentQuery(queryOf(input));
    close();
    if (host.onSelectInNewTab) host.onSelectInNewTab(item);
    else host.onSelect(item);
    input.blur();
  }

  homeBtn?.addEventListener('click', () => {
    close();
    host.onGoHome?.();
  });

  bookmarkBtn.addEventListener('click', () => {
    host.onToggleBookmark();
  });

  function onFocus(input: HTMLInputElement, anchor: HTMLElement) {
    activate(input, anchor);
    input.select?.();
    if (!isOpen) openDropdown(queryOf(input));
  }

  function onInput(input: HTMLInputElement, anchor: HTMLElement) {
    activate(input, anchor);
    syncClearBtn();
    if (!isOpen) openDropdown(input.value);
    else refreshSuggestions(input.value);
  }

  function onKeydown(e: KeyboardEvent, input: HTMLInputElement, anchor: HTMLElement) {
    activate(input, anchor);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) openDropdown(queryOf(input));
      if (flatRows.length > 0) {
        const next = activeIndex < 0 ? 0 : (activeIndex + 1) % flatRows.length;
        setActiveIndex(next);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) openDropdown(queryOf(input));
      if (flatRows.length > 0) {
        const next = activeIndex <= 0 ? flatRows.length - 1 : activeIndex - 1;
        setActiveIndex(next);
      }
      return;
    }

    if (e.key === 'Backspace' && isOpen && !activeInput.value && host.getSearchWithin?.()) {
      e.preventDefault();
      exitFolderSearch();
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) e.stopPropagation?.();
      e.preventDefault();
      if (isOpen && host.getSearchWithin?.()) {
        exitFolderSearch();
        return;
      }
      close();
      if (input === inputEl) input.value = currentPath;
      input.blur();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const activeRow = activeIndex >= 0 ? flatRows[activeIndex] : undefined;
      if (activeRow?.type === 'more') {
        expandGroup(activeRow.group);
        return;
      }
      if (activeRow?.type === 'tree-dir') {
        toggleFolder(activeRow.expandKey, activeRow.path);
        return;
      }
      if (activeRow?.type === 'tree-file') {
        selectItem({
          group: 'files',
          id: `file:${activeRow.path}`,
          label: activeRow.label,
          path: activeRow.path,
          kind: 'file',
          score: 0,
        });
        return;
      }
      if (activeRow) {
        selectItem(activeRow.item);
        return;
      }
      const q = input.value.trim();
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
        recordRecentQuery(q);
        host.onFullSearch(q);
      } else if (resultItems.length > 0) {
        recordRecentQuery(q);
        host.onSelect(resultItems[0]);
      } else {
        recordRecentQuery(q);
        host.onOpenPath(q);
      }
      input.blur();
    }
  }

  inputEl.addEventListener('focus', () => {
    if (inputEl.value.length > 0) {
      selectOnMouseUp = true;
      inputEl.select?.();
    }
    onFocus(inputEl, fieldEl);
  });
  inputEl.addEventListener('mouseup', (e) => {
    if (!selectOnMouseUp) return;
    e.preventDefault();
    inputEl.select?.();
    selectOnMouseUp = false;
  });
  inputEl.addEventListener('blur', () => {
    selectOnMouseUp = false;
  });
  inputEl.addEventListener('click', () => {
    if (!isOpen) onFocus(inputEl, fieldEl);
  });
  inputEl.addEventListener('input', () => onInput(inputEl, fieldEl));
  inputEl.addEventListener('keydown', (e) => {
    selectOnMouseUp = false;
    onKeydown(e, inputEl, fieldEl);
  });

  clearBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });
  clearBtn.addEventListener('click', () => {
    inputEl.value = '';
    selectOnMouseUp = false;
    inputEl.focus();
    syncClearBtn();
    refreshSuggestions('');
  });

  if (copyBtn) {
    copyBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!currentPath) return;
      if (host.onCopyPath) {
        host.onCopyPath(currentPath);
      } else {
        void doc.defaultView?.navigator?.clipboard?.writeText?.(currentPath).catch(() => {});
      }
      if (copyResetTimer !== null) clearTimeout(copyResetTimer);
      copyBtn.setAttribute('data-copied', 'true');
      copyBtn.title = 'Copied';
      copyBtn.innerHTML = iconSvg('check', 14);
      copyResetTimer = setTimeout(() => {
        copyResetTimer = null;
        if (!copyBtn.isConnected) return;
        copyBtn.removeAttribute('data-copied');
        copyBtn.title = 'Copy address';
        copyBtn.innerHTML = iconSvg('copy', 14);
      }, 1500);
    });
  }

  /**
   * Give inputs inside `root` (matching `selector`) the same suggestions, shown right under the
   * input's parent box. Delegated, so inputs that are re-rendered later keep working.
   */
  function bindSearchRoot(root: HTMLElement, selector: string): () => void {
    const hit = (e: Event) => {
      const input = (e.target as HTMLElement).closest?.(selector) as HTMLInputElement | null;
      const anchor = input?.parentElement;
      return input && anchor ? { input, anchor } : null;
    };
    const handlers: Array<[string, (e: Event) => void]> = [
      ['focusin', (e) => { const h = hit(e); if (h) onFocus(h.input, h.anchor); }],
      ['click', (e) => { const h = hit(e); if (h && !isOpen) onFocus(h.input, h.anchor); }],
      ['input', (e) => { const h = hit(e); if (h) onInput(h.input, h.anchor); }],
      ['keydown', (e) => { const h = hit(e); if (h) onKeydown(e as KeyboardEvent, h.input, h.anchor); }],
    ];
    for (const [type, fn] of handlers) root.addEventListener(type, fn);
    return () => {
      for (const [type, fn] of handlers) root.removeEventListener(type, fn);
    };
  }

  dropdownEl.addEventListener('mousedown', (e) => {
    // Keep input focused until click fires
    e.preventDefault();
  });

  dropdownEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const rerun = () => refreshSuggestions(queryOf(activeInput));
    const toggleButton = target.closest('.sb-addr-folder-toggle') as HTMLButtonElement | null;
    if (toggleButton) {
      e.stopPropagation();
      const key = toggleButton.dataset.toggleDirKey ?? '';
      const dirPath = toggleButton.dataset.toggleDirPath ?? '';
      if (key) toggleFolder(key, dirPath);
      return;
    }
    const folderButton = target.closest('.sb-addr-folder-search') as HTMLButtonElement | null;
    if (folderButton) {
      e.stopPropagation();
      withinBackStack.push({ within: host.getSearchWithin?.() ?? '', query: queryOf(activeInput) });
      host.onSearchWithinChange?.(folderButton.dataset.folderPath ?? '');
      activeInput.value = '';
      selectOnMouseUp = false;
      activeInput.focus();
      syncClearBtn();
      refreshSuggestions('');
      return;
    }
    const scopeButton = target.closest('.sb-addr-scope-btn') as HTMLButtonElement | null;
    if (scopeButton) {
      host.onSearchScopeChange?.(scopeButton.dataset.scope === 'full' ? 'full' : 'spec');
      rerun();
      return;
    }
    if (target.closest('.sb-addr-within-back') || target.closest('.sb-addr-within-clear')) {
      exitFolderSearch();
      return;
    }
    const recentChip = target.closest('.sb-addr-recent-chip') as HTMLButtonElement | null;
    if (recentChip) {
      const q = recentChip.dataset.recentQuery ?? '';
      activeInput.value = q;
      selectOnMouseUp = false;
      activeInput.focus();
      syncClearBtn();
      refreshSuggestions(q);
      return;
    }
    const opt = (e.target as HTMLElement).closest('.sb-addr-item') as HTMLElement | null;
    if (!opt) return;
    const idx = Number(opt.dataset.addrIdx);
    const row = Number.isInteger(idx) ? flatRows[idx] : undefined;
    if (row?.type === 'more') {
      expandGroup(row.group);
    } else if (row?.type === 'tree-dir') {
      toggleFolder(row.expandKey, row.path);
    } else if (row?.type === 'tree-file') {
      selectItem({
        group: 'files',
        id: `file:${row.path}`,
        label: row.label,
        path: row.path,
        kind: 'file',
        score: 0,
      });
    } else if (row) {
      selectItem(row.item);
    }
  });

  dropdownEl.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('.sb-addr-folder-toggle') || target.closest('.sb-addr-folder-search')) return;
    const opt = target.closest('.sb-addr-item') as HTMLElement | null;
    if (!opt) return;
    const idx = Number(opt.dataset.addrIdx);
    const row = Number.isInteger(idx) ? flatRows[idx] : undefined;
    if (row?.type === 'tree-file') {
      e.preventDefault();
      e.stopPropagation();
      selectItemInNewTab({
        group: 'files',
        id: `file:${row.path}`,
        label: row.label,
        path: row.path,
        kind: 'file',
        score: 0,
      });
    } else if (row?.type === 'item' && row.item.kind !== 'dir') {
      e.preventDefault();
      e.stopPropagation();
      selectItemInNewTab(row.item);
    }
  });

  function onDocPointerDown(e: Event) {
    if (!isOpen) return;
    const target = e.target as Node | null;
    // Inside the bar, or inside the box the dropdown is attached to (home search).
    const inside = target && (el.contains(target) || activeAnchor.contains(target));
    if (target && !inside) {
      const wasBar = activeInput === inputEl;
      close();
      if (wasBar) inputEl.value = currentPath;
    }
  }

  function onDocKeydown(e: KeyboardEvent) {
    if (!isOpen || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation?.();
    const prev = activeInput;
    close();
    if (prev === inputEl) inputEl.value = currentPath;
    prev.blur();
  }

  const onDropdownWheel = (e: WheelEvent) => {
    if (!isOpen || e.ctrlKey || e.metaKey || !e.deltaY) return;
    if (dropdownEl.scrollHeight <= dropdownEl.clientHeight) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? dropdownEl.clientHeight : 1;
    const step = e.deltaY * unit * 0.35;
    e.preventDefault();
    dropdownEl.scrollTop += step;
  };

  dropdownEl.addEventListener('wheel', onDropdownWheel, { passive: false });
  doc.addEventListener('pointerdown', onDocPointerDown);
  doc.addEventListener('keydown', onDocKeydown);

  let fieldResizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    fieldResizeObserver = new ResizeObserver(() => syncShortcut());
    fieldResizeObserver.observe(fieldEl);
  }
  syncShortcut();
  syncCopyBtn();

  return {
    el,
    setPath(path) {
      currentPath = path;
      if (!isOpen) {
        inputEl.value = path;
      }
      syncClearBtn();
      syncCopyBtn();
      syncShortcut();
    },
    setBookmarked(bookmarked, visible) {
      bookmarkBtn.hidden = !visible;
      bookmarkBtn.classList.toggle('is-bookmarked', bookmarked);
      bookmarkBtn.setAttribute('aria-pressed', String(bookmarked));
      const label = bookmarked ? 'Remove bookmark' : 'Bookmark this page';
      bookmarkBtn.title = label;
      bookmarkBtn.setAttribute('aria-label', label);
      syncShortcut();
    },
    focus() {
      activate(inputEl, fieldEl);
      inputEl.focus();
      inputEl.select?.();
      openDropdown(queryOf(inputEl));
    },
    bindSearchRoot,
    close,
    destroy() {
      clearPendingSearch();
      if (copyResetTimer !== null) {
        clearTimeout(copyResetTimer);
        copyResetTimer = null;
      }
      fieldResizeObserver?.disconnect();
      dropdownEl.removeEventListener?.('wheel', onDropdownWheel);
      doc.removeEventListener('pointerdown', onDocPointerDown);
      doc.removeEventListener('keydown', onDocKeydown);
    },
  };
}
