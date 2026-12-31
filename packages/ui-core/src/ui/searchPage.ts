import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import {
  FULL_SEARCH_TEXT_LIMIT,
  SUGGEST_GROUP_ORDER,
  TEXT_GROUP_COLLAPSED_LIMIT,
  groupTextHitsByFile,
  type SearchScope,
  type SuggestGroup,
  type SuggestGroupKind,
  type SuggestItem,
  type TextFileGroup,
  type TextHit,
} from '../search.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg, TREE_SPACER_HTML, treeChevronHtml } from './icons.ts';
import {
  SEARCH_DEBOUNCE_MS,
  appendExpandedFolderRows,
  commonDirPrefix,
  folderToggleBtnHtml,
  formatTextHitContext,
  highlightHtml,
  isImeComposingEnter,
  itemIconHtml,
  renderFolderStatusHtml,
  renderPathWithPrefixHtml,
  renderRecentSearchesHtml,
  renderScopeSwitchHtml,
  renderWithinBannerHtml,
  type FolderBrowseOptions,
  type SearchStatus,
  type SuggestRow,
} from './searchShared.ts';

export type SearchFilterTab = 'all' | SuggestGroupKind;

export interface SearchPageState {
  query: string;
  withinPath: string;
  activeTab: SearchFilterTab;
  expandedGroups: string[];
  expandedFolders: string[];
  collapsedSections: string[];
  collapsedTextFiles: string[];
  expandedTextFiles: string[];
  withinBackStack: Array<{ within: string; query: string }>;
}

export interface SearchPageData {
  recentQueries?: readonly string[];
  searchScope: SearchScope;
}

export interface SearchPageHost {
  getSuggestions(query: string, opts: { withinPath?: string; scope: SearchScope }): SuggestGroup[];
  searchText?(
    query: string,
    opts: { limit: number; scope: SearchScope; withinPath?: string; signal?: AbortSignal }
  ): Promise<TextHit[]>;
  getFolderChildren?(dirPath: string): readonly FileTreeNode[] | undefined;
  loadFolderChildren?(dirPath: string): Promise<readonly FileTreeNode[]>;
  onSearchScopeChange(scope: SearchScope): void;
  onSelect(item: SuggestItem): void;
  onSelectInNewTab?(item: SuggestItem): void;
  onCopyPath?(path: string): void;
  onRecordQuery?(query: string): void;
  onStateChange?(state: SearchPageState): void;
  onClose?(): void;
}

export interface SearchPageController {
  update(data: SearchPageData): void;
  focusSearch(): void;
  getState(): SearchPageState;
  destroy(): void;
}

const NON_TEXT_COLLAPSED_LIMIT = 10;
const MIN_TEXT_SEARCH_CHARS = 2;

const FILTER_TABS: ReadonlyArray<{ id: SearchFilterTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'folders', label: 'Folders' },
  { id: 'files', label: 'Files' },
  { id: 'text', label: 'Text' },
];

export interface SearchPageRenderModel {
  query: string;
  withinPath: string;
  scope: SearchScope;
  activeTab: SearchFilterTab;
  status: SearchStatus;
  groups: readonly SuggestGroup[];
  textGroups: readonly TextFileGroup[];
  textHitCount: number;
  textCapped: boolean;
  recentQueries: readonly string[];
  expandedGroups: ReadonlySet<SuggestGroupKind>;
  collapsedSections?: ReadonlySet<SuggestGroupKind>;
  collapsedTextFiles: ReadonlySet<string>;
  expandedTextFiles: ReadonlySet<string>;
  folderBrowse?: FolderBrowseOptions;
  activeIndex: number;
  inputId: string;
}

export interface RenderedSearchPage {
  html: string;
  navItems: SuggestRow[];
}

function getGroupCount(kind: SuggestGroupKind, groups: readonly SuggestGroup[], textHitCount: number): number {
  if (kind === 'text') return textHitCount;
  const group = groups.find((g) => g.kind === kind);
  return group ? group.total ?? group.items.length : 0;
}

function renderFilterTabsHtml(
  activeTab: SearchFilterTab,
  groups: readonly SuggestGroup[],
  textHitCount: number,
  status: SearchStatus
): string {
  const allCount = SUGGEST_GROUP_ORDER.reduce((sum, kind) => sum + getGroupCount(kind, groups, textHitCount), 0);
  const buttons = FILTER_TABS.map(({ id, label }) => {
    const count = id === 'all' ? allCount : getGroupCount(id, groups, textHitCount);
    const active = activeTab === id;
    const isSearchingText = id === 'text' && status === 'searching' && count === 0;
    const isEmpty = count === 0 && !isSearchingText;
    const countBadge = isSearchingText
      ? '<span class="sb-sp-tab-count">…</span>'
      : `<span class="sb-sp-tab-count">${count}</span>`;
    return (
      `<button type="button" class="sb-sp-tab${active ? ' is-active' : ''}${isEmpty ? ' is-empty' : ''}" data-sp-tab="${id}" aria-pressed="${active}">` +
      `<span>${escapeHtml(label)}</span>${countBadge}</button>`
    );
  }).join('');
  return `<div class="sb-sp-tabs" role="group" aria-label="Filter results by type">${buttons}</div>`;
}

function renderCopyBtnHtml(path: string, label: string): string {
  return `<button type="button" class="sb-sp-icon-btn sb-icon-btn is-lg" data-copy-path="${escapeHtml(path)}" title="Copy path" aria-label="Copy path for ${escapeHtml(label)}">${iconSvg('copy', 13)}</button>`;
}

function renderFolderSearchBtnHtml(path: string, label: string): string {
  return `<button type="button" class="sb-sp-icon-btn sb-icon-btn is-lg" data-folder-path="${escapeHtml(path)}" title="Search in this folder" aria-label="Search in ${escapeHtml(label)}">${iconSvg('search', 13)}</button>`;
}

function renderSummaryHtml(
  query: string,
  groups: readonly SuggestGroup[],
  textGroups: readonly TextFileGroup[],
  textHitCount: number,
  status: SearchStatus,
  textCapped: boolean,
  hasTextSearch: boolean
): string {
  const trimmed = query.trim();
  if (!trimmed) return '';
  if (status === 'error') {
    return `<p class="sb-sp-summary is-error" role="alert">Full-text search failed. File, folder, and bookmark matches are still shown.</p>`;
  }
  const nonTextCount = groups
    .filter((g) => g.kind !== 'text')
    .reduce((sum, g) => sum + (g.total ?? g.items.length), 0);
  const parts: string[] = [];
  if (nonTextCount > 0) parts.push(`${nonTextCount} navigation ${nonTextCount === 1 ? 'match' : 'matches'}`);
  if (hasTextSearch && trimmed.length >= MIN_TEXT_SEARCH_CHARS && status === 'complete') {
    parts.push(`${textHitCount} text ${textHitCount === 1 ? 'hit' : 'hits'} in ${textGroups.length} ${textGroups.length === 1 ? 'file' : 'files'}`);
  }
  const cappedNote = textCapped
    ? ` (showing the first ${FULL_SEARCH_TEXT_LIMIT} text matches — refine your search or pick a folder)`
    : '';
  if (status === 'searching') {
    return `<p class="sb-sp-summary" aria-live="polite">${parts.length > 0 ? escapeHtml(parts.join(' · ')) : 'Searching…'}</p>`;
  }
  if (parts.length === 0) return '';
  return `<p class="sb-sp-summary" aria-live="polite">${escapeHtml(parts.join(' · '))}${escapeHtml(cappedNote)}</p>`;
}

function renderSectionHeadHtml(
  kind: SuggestGroupKind,
  title: string,
  countLabel: string,
  isCollapsed: boolean
): string {
  return (
    `<h2 class="sb-sp-section-head">` +
    `<button type="button" class="sb-sp-section-toggle" data-toggle-section="${kind}" aria-expanded="${!isCollapsed}">` +
    `${treeChevronHtml(!isCollapsed)}` +
    `<span class="sb-sp-section-title">${escapeHtml(title)}</span>` +
    (countLabel ? `<span class="sb-sp-section-count">${escapeHtml(countLabel)}</span>` : '') +
    `</button></h2>`
  );
}

function renderTextFileGroupsHtml(
  textGroups: readonly TextFileGroup[],
  query: string,
  status: SearchStatus,
  textCapped: boolean,
  hasTextSearch: boolean,
  isSectionCollapsed: boolean,
  collapsedTextFiles: ReadonlySet<string>,
  expandedTextFiles: ReadonlySet<string>,
  activeIndex: number,
  navItems: SuggestRow[]
): string {
  const trimmed = query.trim();
  if (textGroups.length === 0 && status === 'searching') {
    return (
      `<section class="sb-sp-section" aria-label="Text matches">` +
      `${renderSectionHeadHtml('text', 'Text matches', '', isSectionCollapsed)}` +
      (isSectionCollapsed
        ? ''
        : `<div class="sb-sp-loading" role="progressbar" aria-label="Searching workspace text">` +
          `<span class="sb-search-spinner" aria-hidden="true"></span><span>Searching inside workspace files…</span>` +
          `</div>`) +
      `</section>`
    );
  }
  if (textGroups.length === 0) {
    if (hasTextSearch && trimmed.length > 0 && trimmed.length < MIN_TEXT_SEARCH_CHARS) {
      return (
        `<section class="sb-sp-section" aria-label="Text matches">` +
        `${renderSectionHeadHtml('text', 'Text matches', '', isSectionCollapsed)}` +
        (isSectionCollapsed
          ? ''
          : `<p class="sb-sp-section-hint">Type at least ${MIN_TEXT_SEARCH_CHARS} characters to search inside files.</p>`) +
        `</section>`
      );
    }
    return '';
  }

  const countLabel = `${textGroups.length} ${textGroups.length === 1 ? 'file' : 'files'}`;
  if (isSectionCollapsed) {
    return (
      `<section class="sb-sp-section" aria-label="Text matches">` +
      `${renderSectionHeadHtml('text', 'Text matches', countLabel, true)}` +
      `</section>`
    );
  }

  const loadingBanner = status === 'searching'
    ? `<div class="sb-sp-loading is-inline" role="progressbar" aria-label="Updating text matches"><span class="sb-search-spinner" aria-hidden="true"></span><span>Updating text matches…</span></div>`
    : '';

  const textCommonPrefix = commonDirPrefix(textGroups.map((g) => g.detail ?? ''));

  const cardsHtml = textGroups.map((fileGroup) => {
    const isCollapsed = collapsedTextFiles.has(fileGroup.path);
    const isExpandedAll = expandedTextFiles.has(fileGroup.path);
    const visibleHits = isExpandedAll ? fileGroup.hits : fileGroup.hits.slice(0, TEXT_GROUP_COLLAPSED_LIMIT);
    const hiddenHits = fileGroup.hits.length - visibleHits.length;
    const matchCountLabel = `${fileGroup.hits.length} ${fileGroup.hits.length === 1 ? 'match' : 'matches'}`;

    const fileIcon = `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(fileGroup.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(fileGroup.path), 14)}</span>`;
    const fileDirHtml = fileGroup.detail
      ? renderPathWithPrefixHtml(fileGroup.detail, textCommonPrefix, query, 96)
      : '';
    const toggleBtn =
      `<button type="button" class="sb-sp-file-toggle" data-toggle-text-file="${escapeHtml(fileGroup.path)}" aria-expanded="${!isCollapsed}" aria-label="${isCollapsed ? 'Expand' : 'Collapse'} matches in ${escapeHtml(fileGroup.label)}" title="${escapeHtml(fileGroup.path)}">` +
      `${treeChevronHtml(!isCollapsed)}` +
      `${fileIcon}` +
      `<span class="sb-sp-file-text">` +
      `<span class="sb-sp-file-top">` +
      `<span class="sb-sp-file-name sb-truncate">${highlightHtml(fileGroup.label, query)}</span>` +
      `<span class="sb-sp-match-count">${matchCountLabel}</span>` +
      `</span>` +
      (fileDirHtml ? `<span class="sb-sp-file-dir sb-truncate">${fileDirHtml}</span>` : '') +
      `</span>` +
      `</button>`;

    const actions =
      `<span class="sb-sp-row-actions">` +
      `${renderCopyBtnHtml(fileGroup.path, fileGroup.label)}` +
      `<button type="button" class="sb-sp-icon-btn sb-icon-btn is-lg" data-open-text-file="${escapeHtml(fileGroup.path)}" title="Open file" aria-label="Open ${escapeHtml(fileGroup.label)}">${iconSvg('external', 13)}</button>` +
      `</span>`;

    let hitsHtml = '';
    if (!isCollapsed) {
      const hitRows = visibleHits.map((hit) => {
        const idx = navItems.length;
        navItems.push({ type: 'item', item: hit });
        const activeCls = idx === activeIndex ? ' is-active' : '';
        const ctx = formatTextHitContext(hit);
        return (
          `<li class="sb-sp-hit-li">` +
          `<button type="button" class="sb-sp-hit-row${activeCls}" data-sp-idx="${idx}" title="${escapeHtml(ctx.tooltip)}">` +
          `<span class="sb-sp-hit-snippet sb-truncate">${highlightHtml(hit.label, query)}</span>` +
          (ctx.trail ? `<span class="sb-sp-hit-heading sb-truncate">${highlightHtml(ctx.trail, query)}</span>` : '') +
          `</button></li>`
        );
      }).join('');

      const moreBtn = hiddenHits > 0
        ? `<li class="sb-sp-hit-li"><button type="button" class="sb-sp-more-btn sb-sp-hit-more" data-expand-text-file="${escapeHtml(fileGroup.path)}">Show ${hiddenHits} more ${hiddenHits === 1 ? 'match' : 'matches'}</button></li>`
        : '';

      hitsHtml = `<ul class="sb-sp-hit-list">${hitRows}${moreBtn}</ul>`;
    }

    return (
      `<div class="sb-sp-file-group">` +
      `<div class="sb-sp-file-head">${toggleBtn}${actions}</div>` +
      `${hitsHtml}` +
      `</div>`
    );
  }).join('');

  const capNote = textCapped
    ? `<p class="sb-sp-section-hint">Showing the first ${FULL_SEARCH_TEXT_LIMIT} text matches. Refine your search or choose a folder to narrow it down.</p>`
    : '';

  return (
    `<section class="sb-sp-section" aria-label="Text matches">` +
    `${renderSectionHeadHtml('text', 'Text matches', countLabel, false)}` +
    `${loadingBanner}` +
    `${cardsHtml}` +
    `${capNote}` +
    `</section>`
  );
}

/** Pure, XSS-safe HTML renderer for the full-screen Search page. */
export function renderSearchPageResultsHtml(
  model: SearchPageRenderModel,
  hasTextSearch: boolean
): RenderedSearchPage {
  const navItems: SuggestRow[] = [];
  const sections: string[] = [];

  if (!model.query.trim() && model.recentQueries.length > 0) {
    sections.push(renderRecentSearchesHtml(model.recentQueries));
  }

  for (const kind of SUGGEST_GROUP_ORDER) {
    if (model.activeTab !== 'all' && model.activeTab !== kind) continue;
    const isSectionCollapsed = Boolean(model.collapsedSections?.has(kind));

    if (kind === 'text') {
      const textSection = renderTextFileGroupsHtml(
        model.textGroups,
        model.query,
        model.status,
        model.textCapped,
        hasTextSearch,
        isSectionCollapsed,
        model.collapsedTextFiles,
        model.expandedTextFiles,
        model.activeIndex,
        navItems
      );
      if (textSection) sections.push(textSection);
      continue;
    }

    const group = model.groups.find((g) => g.kind === kind);
    if (!group || group.items.length === 0) continue;

    if (isSectionCollapsed) {
      const total = group.total ?? group.items.length;
      sections.push(
        `<section class="sb-sp-section" aria-label="${escapeHtml(group.title)}">` +
        `${renderSectionHeadHtml(kind, group.title, String(total), true)}` +
        `</section>`
      );
      continue;
    }

    const isExpanded = model.expandedGroups.has(kind);
    const visibleItems = isExpanded ? group.items : group.items.slice(0, NON_TEXT_COLLAPSED_LIMIT);
    const rows: SuggestRow[] = [];
    for (const item of visibleItems) {
      rows.push({ type: 'item', item });
      if (model.folderBrowse && item.kind === 'dir' && !item.missing && model.folderBrowse.expandedFolders.has(item.id)) {
        appendExpandedFolderRows(rows, item.id, item.path, 1, model.folderBrowse);
      }
    }
    const hidden = group.items.length - visibleItems.length;
    if (hidden > 0) {
      rows.push({ type: 'more', group: kind, label: `Show ${hidden} more ${group.title.toLowerCase()}` });
    }

    const groupCommonPrefix = commonDirPrefix(
      visibleItems.filter((it) => !it.missing && it.detail).map((it) => it.detail!)
    );

    const rowsHtml = rows.map((row) => {
      const idx = navItems.length;
      navItems.push(row);
      const activeCls = idx === model.activeIndex ? ' is-active' : '';

      if (row.type === 'more') {
        return `<li class="sb-sp-row-li"><button type="button" class="sb-sp-more-btn${activeCls}" data-sp-idx="${idx}">${escapeHtml(row.label)}</button></li>`;
      }

      if (row.type === 'tree-dir') {
        const hiddenCls = row.hidden ? ' is-hidden' : '';
        const toggleHtml = folderToggleBtnHtml(row.expandKey, row.path, row.label, row.expanded);
        const iconHtml = `<span class="sb-addr-item-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(row.expanded ? 'folder-open' : 'folder', 14)}</span>`;
        const statusHtml = row.expanded && model.folderBrowse
          ? renderFolderStatusHtml(row.path, row.depth + 1, model.folderBrowse)
          : '';
        return (
          `<li class="sb-sp-row-li">` +
          `<div class="sb-sp-row sb-addr-tree-row sb-addr-tree-dir${activeCls}${hiddenCls}" style="--sb-depth:${row.depth}" title="${escapeHtml(row.path)}">` +
          `${toggleHtml}` +
          `<button type="button" class="sb-sp-row-main" data-sp-idx="${idx}">` +
          `${iconHtml}<span class="sb-sp-row-label sb-truncate">${escapeHtml(row.label)}</span>` +
          `</button>` +
          `<span class="sb-sp-row-actions">${renderCopyBtnHtml(row.path, row.label)}${renderFolderSearchBtnHtml(row.path, row.label)}</span>` +
          `</div>${statusHtml}</li>`
        );
      }

      if (row.type === 'tree-file') {
        const hiddenCls = row.hidden ? ' is-hidden' : '';
        const iconHtml = `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(row.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(row.path), 14)}</span>`;
        return (
          `<li class="sb-sp-row-li">` +
          `<div class="sb-sp-row sb-addr-tree-row sb-addr-tree-file${activeCls}${hiddenCls}" style="--sb-depth:${row.depth}" title="${escapeHtml(row.path)}">` +
          `${TREE_SPACER_HTML}` +
          `<button type="button" class="sb-sp-row-main" data-sp-idx="${idx}">` +
          `${iconHtml}<span class="sb-sp-row-label sb-truncate">${escapeHtml(row.label)}</span>` +
          `</button>` +
          `<span class="sb-sp-row-actions">${renderCopyBtnHtml(row.path, row.label)}</span>` +
          `</div></li>`
        );
      }

      const item = row.item;
      const missingCls = item.missing ? ' is-missing' : '';
      const canExpand = Boolean(model.folderBrowse && item.kind === 'dir' && !item.missing);
      const isDirExpanded = canExpand && model.folderBrowse!.expandedFolders.has(item.id);
      const toggleHtml = canExpand ? folderToggleBtnHtml(item.id, item.path, item.label, isDirExpanded) : '';
      const detailHtml = item.missing
        ? escapeHtml('Not in this workspace')
        : item.detail
          ? renderPathWithPrefixHtml(item.detail, groupCommonPrefix, model.query, 96)
          : '';
      const folderSearchBtn = item.kind === 'dir' && !item.missing
        ? renderFolderSearchBtnHtml(item.path, item.label)
        : '';
      const copyBtn = !item.missing ? renderCopyBtnHtml(item.path, item.label) : '';
      const statusHtml = isDirExpanded && model.folderBrowse
        ? renderFolderStatusHtml(item.path, 1, model.folderBrowse)
        : '';

      return (
        `<li class="sb-sp-row-li">` +
        `<div class="sb-sp-row${activeCls}${missingCls}" title="${escapeHtml(item.missing ? `${item.path} (not in this workspace)` : item.path)}">` +
        `${toggleHtml}` +
        `<button type="button" class="sb-sp-row-main" data-sp-idx="${idx}">` +
        `${itemIconHtml(item, isDirExpanded, 15)}` +
        `<span class="sb-sp-row-text">` +
        `<span class="sb-sp-row-label sb-truncate">${highlightHtml(item.label, model.query, item.group === 'files' || item.group === 'folders')}</span>` +
        (detailHtml ? `<span class="sb-sp-row-detail sb-truncate">${detailHtml}</span>` : '') +
        `</span>` +
        `</button>` +
        (copyBtn || folderSearchBtn ? `<span class="sb-sp-row-actions">${copyBtn}${folderSearchBtn}</span>` : '') +
        `</div>${statusHtml}</li>`
      );
    }).join('');

    const total = group.total ?? group.items.length;
    const cutOff = isExpanded && total > group.items.length;
    sections.push(
      `<section class="sb-sp-section" aria-label="${escapeHtml(group.title)}">` +
      `${renderSectionHeadHtml(kind, group.title, String(total), false)}` +
      `<ul class="sb-sp-list">${rowsHtml}</ul>` +
      (cutOff ? `<p class="sb-sp-section-hint">Showing the first ${group.items.length} results. Refine your search to narrow it down.</p>` : '') +
      `</section>`
    );
  }

  const trimmed = model.query.trim();
  const emptyHints = ['Try a shorter word'];
  if (model.scope === 'spec') emptyHints.push('switch to All files');
  if (model.withinPath) emptyHints.push('clear the folder filter');
  const emptyHintText = emptyHints.length === 1
    ? `${emptyHints[0]}.`
    : emptyHints.length === 2
      ? `${emptyHints[0]} or ${emptyHints[1]}.`
      : `${emptyHints[0]}, ${emptyHints[1]}, or ${emptyHints[2]}.`;
  const bodyHtml = sections.length > 0
    ? sections.join('')
    : trimmed
      ? `<div class="sb-sp-empty" role="status"><p class="sb-sp-empty-title">No results for "${escapeHtml(trimmed)}"</p><p class="sb-sp-empty-hint">${emptyHintText}</p></div>`
      : `<div class="sb-sp-empty" role="status"><p class="sb-sp-empty-title">Search your workspace</p><p class="sb-sp-empty-hint">Type to search folders, files, bookmarks, and text inside documents.</p></div>`;

  return { html: bodyHtml, navItems };
}

let nextSearchPageId = 1;

export function mountSearchPage(
  container: HTMLElement,
  initialData: SearchPageData,
  initialState: Partial<SearchPageState> | undefined,
  host: SearchPageHost
): SearchPageController {
  const inputId = `sb-search-page-input-${nextSearchPageId++}`;
  let currentData = initialData;
  let query = initialState?.query ?? '';
  let withinPath = initialState?.withinPath ?? '';
  let activeTab: SearchFilterTab = initialState?.activeTab ?? 'all';
  const expandedGroups = new Set<SuggestGroupKind>(
    (initialState?.expandedGroups ?? []) as SuggestGroupKind[]
  );
  const expandedFolders = new Set<string>(initialState?.expandedFolders ?? []);
  const collapsedSections = new Set<SuggestGroupKind>(
    (initialState?.collapsedSections ?? []) as SuggestGroupKind[]
  );
  const collapsedTextFiles = new Set<string>(initialState?.collapsedTextFiles ?? []);
  const expandedTextFiles = new Set<string>(initialState?.expandedTextFiles ?? []);
  const withinBackStack: Array<{ within: string; query: string }> = [
    ...(initialState?.withinBackStack ?? []),
  ];
  const loadingFolders = new Set<string>();
  const failedFolders = new Set<string>();

  let syncGroups: SuggestGroup[] = [];
  let rawTextHits: TextHit[] = [];
  let textGroups: TextFileGroup[] = [];
  let textCapped = false;
  let status: SearchStatus = 'idle';
  let navItems: SuggestRow[] = [];
  let activeIndex = -1;
  let searchSeq = 0;
  let searchAbort: AbortController | null = null;
  let folderLoadSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let copyResetTimers = new Set<ReturnType<typeof setTimeout>>();
  let destroyed = false;

  container.innerHTML =
    `<div class="sb-page sb-search-page">` +
    `<header class="sb-page-header sb-sp-header">` +
    `<div class="sb-page-title-row">` +
    `<h1 class="sb-page-title">Search</h1>` +
    `</div>` +
    `<div class="sb-page-controls">` +
    `<div class="sb-page-search sb-sp-input-wrap">` +
    `<label for="${inputId}" class="visually-hidden">Search folders, files, bookmarks, or text</label>` +
    `<span class="sb-page-search-icon" aria-hidden="true">${iconSvg('search', 16)}</span>` +
    `<input id="${inputId}" type="search" class="sb-page-search-input" placeholder="Search folders, files, bookmarks, or text…" autocomplete="off" spellcheck="false" />` +
    `<button type="button" class="sb-sp-clear sb-icon-btn is-lg" data-sp-clear aria-label="Clear search" title="Clear" hidden>×</button>` +
    `</div>` +
    `<div class="sb-sp-scope-slot"></div>` +
    `</div>` +
    `<div class="sb-sp-within-slot"></div>` +
    `<div class="sb-sp-tabs-slot"></div>` +
    `<div class="sb-sp-summary-slot"></div>` +
    `</header>` +
    `<div class="sb-sp-results"></div>` +
    `</div>`;

  const inputEl = container.querySelector(`#${inputId}`) as HTMLInputElement;
  const clearBtn = container.querySelector('[data-sp-clear]') as HTMLButtonElement;
  const scopeSlot = container.querySelector('.sb-sp-scope-slot') as HTMLElement;
  const withinSlot = container.querySelector('.sb-sp-within-slot') as HTMLElement;
  const tabsSlot = container.querySelector('.sb-sp-tabs-slot') as HTMLElement;
  const summarySlot = container.querySelector('.sb-sp-summary-slot') as HTMLElement;
  const resultsEl = container.querySelector('.sb-sp-results') as HTMLElement;

  inputEl.value = query;

  function getState(): SearchPageState {
    return {
      query,
      withinPath,
      activeTab,
      expandedGroups: Array.from(expandedGroups),
      expandedFolders: Array.from(expandedFolders),
      collapsedSections: Array.from(collapsedSections),
      collapsedTextFiles: Array.from(collapsedTextFiles),
      expandedTextFiles: Array.from(expandedTextFiles),
      withinBackStack: withinBackStack.map((item) => ({ ...item })),
    };
  }

  function emitState() {
    host.onStateChange?.(getState());
  }

  function clearPendingSearch() {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    searchAbort?.abort();
    searchAbort = null;
    searchSeq++;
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

  const FOCUS_ATTRS = [
    'data-sp-tab',
    'data-toggle-section',
    'data-scope-toggle',
    'data-toggle-text-file',
    'data-toggle-dir-key',
    'data-sp-idx',
    'data-open-text-file',
    'data-expand-text-file',
    'data-copy-path',
    'data-folder-path',
    'data-recent-query',
  ];

  /** A redraw replaces the controls: focus the equivalent of the focused one, else the search box. */
  function keepFocus(): () => void {
    const focused = container.ownerDocument?.activeElement as HTMLElement | null | undefined;
    if (!focused || focused === inputEl || !container.contains(focused)) return () => {};
    const attr = FOCUS_ATTRS.find((name) => focused.getAttribute(name) !== null);
    const value = attr ? focused.getAttribute(attr) : null;
    const selector = attr ? `[${attr}]` : '.sb-addr-within-back';
    const matches = () =>
      Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
        (node) => !attr || node.getAttribute(attr) === value
      );
    // The same path can have two copy buttons (file header and row): keep the same one.
    const nth = Math.max(0, matches().indexOf(focused));
    return () => {
      // Untouched controls keep their focus.
      if (container.contains(focused)) return;
      (matches()[nth] ?? inputEl).focus({ preventScroll: true });
    };
  }

  function render() {
    const restoreFocus = keepFocus();
    clearBtn.hidden = query.length === 0;
    scopeSlot.innerHTML = renderScopeSwitchHtml(currentData.searchScope);
    withinSlot.innerHTML = renderWithinBannerHtml(withinPath);
    tabsSlot.innerHTML = renderFilterTabsHtml(activeTab, syncGroups, rawTextHits.length, status);
    summarySlot.innerHTML = renderSummaryHtml(
      query,
      syncGroups,
      textGroups,
      rawTextHits.length,
      status,
      textCapped,
      Boolean(host.searchText)
    );

    const rendered = renderSearchPageResultsHtml(
      {
        query,
        withinPath,
        scope: currentData.searchScope,
        activeTab,
        status,
        groups: syncGroups,
        textGroups,
        textHitCount: rawTextHits.length,
        textCapped,
        recentQueries: currentData.recentQueries ?? [],
        expandedGroups,
        collapsedSections,
        collapsedTextFiles,
        expandedTextFiles,
        folderBrowse: getFolderBrowseOptions(),
        activeIndex,
        inputId,
      },
      Boolean(host.searchText)
    );
    navItems = rendered.navItems;
    if (activeIndex >= navItems.length) activeIndex = navItems.length - 1;
    resultsEl.innerHTML = rendered.html;
    restoreFocus();
  }

  function runSearch(immediate = false) {
    clearPendingSearch();
    const trimmed = query.trim();
    const scope = currentData.searchScope;
    const within = withinPath || undefined;
    syncGroups = host.getSuggestions(query, { withinPath: within, scope }).filter((g) => g.kind !== 'text');
    rawTextHits = [];
    textGroups = [];
    textCapped = false;
    activeIndex = -1;
    status = 'idle';
    emitState();
    render();

    if (!host.searchText || trimmed.length < MIN_TEXT_SEARCH_CHARS) return;

    const seq = ++searchSeq;
    status = 'searching';
    render();

    const execute = () => {
      searchTimer = null;
      searchAbort = new AbortController();
      const { signal } = searchAbort;
      host.searchText!(trimmed, { limit: FULL_SEARCH_TEXT_LIMIT, scope, withinPath: within, signal }).then(
        (hits) => {
          if (destroyed || seq !== searchSeq) return;
          rawTextHits = hits;
          textCapped = hits.length >= FULL_SEARCH_TEXT_LIMIT;
          textGroups = groupTextHitsByFile(hits, trimmed, { scope, withinPath: within });
          status = 'complete';
          render();
        },
        (err: unknown) => {
          // A cancelled search is neither a failure nor an empty result.
          if (destroyed || seq !== searchSeq || (err as Error)?.name === 'AbortError') return;
          status = 'error';
          render();
        }
      );
    };

    if (immediate) execute();
    else searchTimer = setTimeout(execute, SEARCH_DEBOUNCE_MS);
  }

  function toggleFolder(expandKey: string, dirPath: string) {
    if (!host.getFolderChildren) return;
    if (expandedFolders.has(expandKey)) {
      expandedFolders.delete(expandKey);
      emitState();
      render();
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
          if (destroyed || seq !== folderLoadSeq) return;
          render();
        },
        () => {
          loadingFolders.delete(dirPath);
          if (destroyed || seq !== folderLoadSeq) return;
          failedFolders.add(dirPath);
          render();
        }
      );
    }
    emitState();
    render();
  }

  function enterFolderSearch(dirPath: string) {
    withinBackStack.push({ within: withinPath, query });
    withinPath = dirPath;
    query = '';
    inputEl.value = '';
    expandedFolders.clear();
    collapsedTextFiles.clear();
    expandedTextFiles.clear();
    folderLoadSeq++;
    inputEl.focus();
    runSearch(true);
  }

  function exitFolderSearch() {
    const prev = withinBackStack.pop();
    withinPath = prev?.within ?? '';
    if (prev) {
      query = prev.query;
      inputEl.value = query;
    }
    expandedFolders.clear();
    folderLoadSeq++;
    inputEl.focus();
    runSearch(true);
  }

  function setActiveIndex(next: number) {
    activeIndex = next;
    container.querySelectorAll('[data-sp-idx]').forEach((node) => {
      const el = node as HTMLElement;
      el.classList.toggle('is-active', Number(el.dataset.spIdx) === activeIndex);
    });
    if (activeIndex >= 0) {
      const activeEl = container.querySelector(`[data-sp-idx="${activeIndex}"]`) as HTMLElement | null;
      activeEl?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  function activateRow(row: SuggestRow, newTab = false) {
    if (row.type === 'more') {
      expandedGroups.add(row.group);
      emitState();
      render();
      return;
    }
    if (row.type === 'tree-dir') {
      toggleFolder(row.expandKey, row.path);
      return;
    }
    const item: SuggestItem = row.type === 'tree-file'
      ? { group: 'files', id: `file:${row.path}`, label: row.label, path: row.path, kind: 'file', score: 0 }
      : row.item;
    if (query.trim()) host.onRecordQuery?.(query.trim());
    emitState();
    if (newTab && host.onSelectInNewTab && item.kind !== 'dir') host.onSelectInNewTab(item);
    else host.onSelect(item);
  }

  function onInput() {
    query = inputEl.value;
    expandedGroups.clear();
    collapsedTextFiles.clear();
    expandedTextFiles.clear();
    runSearch(false);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' && navItems.length > 0) {
      e.preventDefault();
      setActiveIndex(activeIndex < 0 ? 0 : (activeIndex + 1) % navItems.length);
      return;
    }
    if (e.key === 'ArrowUp' && navItems.length > 0) {
      e.preventDefault();
      setActiveIndex(activeIndex <= 0 ? navItems.length - 1 : activeIndex - 1);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (withinPath) exitFolderSearch();
      else host.onClose?.();
      return;
    }
    if (e.key === 'Backspace' && e.target === inputEl && !inputEl.value && withinPath) {
      e.preventDefault();
      exitFolderSearch();
      return;
    }
    if (e.key === 'Enter' && e.target === inputEl) {
      e.preventDefault();
      if (isImeComposingEnter(e)) return;
      if (activeIndex >= 0 && navItems[activeIndex]) {
        activateRow(navItems[activeIndex], e.ctrlKey || e.metaKey);
        return;
      }
      if (query.trim()) host.onRecordQuery?.(query.trim());
      runSearch(true);
    }
  }

  function onClick(e: Event) {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('[data-sp-clear]')) {
      query = '';
      inputEl.value = '';
      inputEl.focus();
      runSearch(true);
      return;
    }
    const scopeToggle = target.closest('[data-scope-toggle]') as HTMLButtonElement | null;
    if (scopeToggle) {
      const nextScope: SearchScope = currentData.searchScope === 'full' ? 'spec' : 'full';
      currentData = { ...currentData, searchScope: nextScope };
      host.onSearchScopeChange(nextScope);
      runSearch(true);
      return;
    }
    if (target.closest('.sb-addr-within-back')) {
      exitFolderSearch();
      return;
    }
    const tabBtn = target.closest('[data-sp-tab]') as HTMLButtonElement | null;
    if (tabBtn) {
      activeTab = (tabBtn.dataset.spTab ?? 'all') as SearchFilterTab;
      activeIndex = -1;
      emitState();
      render();
      return;
    }
    const recentChip = target.closest('.sb-addr-recent-chip') as HTMLButtonElement | null;
    if (recentChip) {
      query = recentChip.dataset.recentQuery ?? '';
      inputEl.value = query;
      inputEl.focus();
      runSearch(true);
      return;
    }
    const copyBtn = target.closest('[data-copy-path]') as HTMLButtonElement | null;
    if (copyBtn) {
      e.stopPropagation();
      const copyPath = copyBtn.dataset.copyPath ?? '';
      if (copyPath) {
        host.onCopyPath?.(copyPath);
        copyBtn.innerHTML = iconSvg('check', 13);
        const timer = setTimeout(() => {
          copyResetTimers.delete(timer);
          if (copyBtn.isConnected) copyBtn.innerHTML = iconSvg('copy', 13);
        }, 1200);
        copyResetTimers.add(timer);
      }
      return;
    }
    const folderSearchBtn = target.closest('[data-folder-path]') as HTMLButtonElement | null;
    if (folderSearchBtn) {
      e.stopPropagation();
      const dir = folderSearchBtn.dataset.folderPath ?? '';
      if (dir) enterFolderSearch(dir);
      return;
    }
    const toggleDirBtn = target.closest('.sb-addr-folder-toggle') as HTMLButtonElement | null;
    if (toggleDirBtn) {
      e.stopPropagation();
      const key = toggleDirBtn.dataset.toggleDirKey ?? '';
      const dir = toggleDirBtn.dataset.toggleDirPath ?? '';
      if (key) toggleFolder(key, dir);
      return;
    }
    const toggleSectionBtn = target.closest('[data-toggle-section]') as HTMLButtonElement | null;
    if (toggleSectionBtn) {
      const kind = toggleSectionBtn.dataset.toggleSection as SuggestGroupKind | undefined;
      if (!kind) return;
      if (collapsedSections.has(kind)) collapsedSections.delete(kind);
      else collapsedSections.add(kind);
      activeIndex = -1;
      emitState();
      render();
      return;
    }
    const toggleTextFileBtn = target.closest('[data-toggle-text-file]') as HTMLButtonElement | null;
    if (toggleTextFileBtn) {
      const filePath = toggleTextFileBtn.dataset.toggleTextFile ?? '';
      if (!filePath) return;
      if (collapsedTextFiles.has(filePath)) collapsedTextFiles.delete(filePath);
      else collapsedTextFiles.add(filePath);
      emitState();
      render();
      return;
    }
    const openTextFileBtn = target.closest('[data-open-text-file]') as HTMLButtonElement | null;
    if (openTextFileBtn) {
      e.stopPropagation();
      const filePath = openTextFileBtn.dataset.openTextFile ?? '';
      if (!filePath) return;
      if (query.trim()) host.onRecordQuery?.(query.trim());
      emitState();
      host.onSelect({ group: 'files', id: `file:${filePath}`, label: filePath, path: filePath, kind: 'file', score: 0 });
      return;
    }
    const expandTextFileBtn = target.closest('[data-expand-text-file]') as HTMLButtonElement | null;
    if (expandTextFileBtn) {
      const filePath = expandTextFileBtn.dataset.expandTextFile ?? '';
      if (!filePath) return;
      expandedTextFiles.add(filePath);
      emitState();
      render();
      return;
    }
    const idxEl = target.closest('[data-sp-idx]') as HTMLElement | null;
    if (idxEl) {
      const idx = Number(idxEl.dataset.spIdx);
      const row = Number.isInteger(idx) ? navItems[idx] : undefined;
      if (row) activateRow(row, (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey);
    }
  }

  function onAuxClick(e: Event) {
    const me = e as MouseEvent;
    if (me.button !== 1) return;
    const target = me.target as HTMLElement | null;
    if (!target || !host.onSelectInNewTab) return;
    const openFileBtn = target.closest('[data-open-text-file]') as HTMLButtonElement | null;
    if (openFileBtn) {
      me.preventDefault();
      const filePath = openFileBtn.dataset.openTextFile ?? '';
      if (filePath) {
        host.onSelectInNewTab({ group: 'files', id: `file:${filePath}`, label: filePath, path: filePath, kind: 'file', score: 0 });
      }
      return;
    }
    const idxEl = target.closest('[data-sp-idx]') as HTMLElement | null;
    if (!idxEl) return;
    const idx = Number(idxEl.dataset.spIdx);
    const row = Number.isInteger(idx) ? navItems[idx] : undefined;
    if (row && (row.type === 'tree-file' || (row.type === 'item' && row.item.kind !== 'dir'))) {
      me.preventDefault();
      activateRow(row, true);
    }
  }

  inputEl.addEventListener('input', onInput);
  container.addEventListener('keydown', onKeydown);
  container.addEventListener('click', onClick);
  container.addEventListener('auxclick', onAuxClick);

  runSearch(true);

  return {
    update(nextData) {
      const scopeChanged = nextData.searchScope !== currentData.searchScope;
      currentData = nextData;
      if (scopeChanged) {
        runSearch(true);
      } else {
        const within = withinPath || undefined;
        syncGroups = host.getSuggestions(query, { withinPath: within, scope: currentData.searchScope }).filter((g) => g.kind !== 'text');
        render();
      }
    },
    focusSearch() {
      inputEl.focus({ preventScroll: true });
      inputEl.select?.();
    },
    getState,
    destroy() {
      destroyed = true;
      clearPendingSearch();
      for (const timer of copyResetTimers) clearTimeout(timer);
      copyResetTimers.clear();
      inputEl.removeEventListener('input', onInput);
      container.removeEventListener('keydown', onKeydown);
      container.removeEventListener('click', onClick);
      container.removeEventListener('auxclick', onAuxClick);
      container.innerHTML = '';
    },
  };
}
