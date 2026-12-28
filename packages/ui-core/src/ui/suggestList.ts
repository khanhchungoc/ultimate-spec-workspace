/** The HTML of search suggestions: grouped results and the footer under them. */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import {
  SUGGEST_COLLAPSED_LIMIT,
  sortSuggestGroups,
  type SearchScope,
  type SuggestGroup,
  type SuggestGroupKind,
  type SuggestItem,
} from '../search.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg, TREE_SPACER_HTML } from './icons.ts';
import {
  appendExpandedFolderRows,
  commonDirPrefix,
  folderToggleBtnHtml,
  formatTextHitContext,
  highlightHtml,
  itemIconHtml,
  renderFolderStatusHtml,
  renderPathWithPrefixHtml,
  renderScopeSwitchHtml,
  type FolderBrowseOptions,
  type SearchStatus,
  type SuggestRow,
} from './searchShared.ts';

export interface SuggestSection {
  group: SuggestGroup;
  rows: SuggestRow[];
  /** Shown under an expanded group whose results were still cut off. */
  note?: string;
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
      ? '<div class="sb-addr-empty" role="status">Type to search files or bookmarks, or enter a path…</div>'
      : '<div class="sb-addr-empty" role="status">No matching files or bookmarks.</div>';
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
      const groupPrefix = commonDirPrefix(
        rows
          .filter((r): r is { type: 'item'; item: SuggestItem } => r.type === 'item' && !r.item.missing)
          .map((r) => (r.item.group === 'text' ? r.item.path : r.item.detail ?? ''))
      );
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
            const iconHtml = `<span class="sb-addr-item-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(row.expanded ? 'folder-open' : 'folder', 14)}</span>`;
            const searchBtn = opts.folderSearch
              ? `<button type="button" class="sb-addr-folder-search sb-icon-btn is-sm" data-folder-path="${escapeHtml(row.path)}" title="Search in this folder" aria-label="Search in ${escapeHtml(row.label)}">${iconSvg('search', 12)}</button>`
              : '';
            const emptyHtml = row.expanded && opts.folderBrowse
              ? renderFolderStatusHtml(row.path, row.depth + 1, opts.folderBrowse)
              : '';
            return (
              `<div id="${escapeHtml(optId)}" class="sb-addr-item sb-addr-tree-row sb-addr-tree-dir${activeCls}${hiddenCls}" role="option" aria-selected="${active}" aria-expanded="${row.expanded}" data-addr-idx="${idx}" style="--sb-depth:${row.depth}" title="${escapeHtml(row.path)}">` +
              `${toggleHtml}${iconHtml}` +
              `<span class="sb-addr-item-label sb-truncate">${escapeHtml(row.label)}</span>` +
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
              `<span class="sb-addr-item-label sb-truncate">${escapeHtml(row.label)}</span>` +
              `</div>`
            );
          }
          const item = row.item;
          const missingCls = item.missing ? ' is-missing' : '';
          const canExpand = Boolean(opts.folderBrowse && item.kind === 'dir' && !item.missing);
          const isExpanded = canExpand && opts.folderBrowse!.expandedFolders.has(item.id);
          let detailHtml = '';
          let fullTooltip = item.missing ? `${item.path} (not in this workspace)` : item.path;
          if (item.missing) {
            detailHtml = escapeHtml('Not in this workspace');
          } else if (item.group === 'text') {
            const ctx = formatTextHitContext(item);
            fullTooltip = ctx.tooltip;
            const pathHtml = renderPathWithPrefixHtml(item.path, groupPrefix, query, ctx.trail ? 36 : 52);
            detailHtml = ctx.trail
              ? `${pathHtml}<span class="sb-path-sep" aria-hidden="true"> › </span><span class="sb-heading-trail">${highlightHtml(ctx.trail, query)}</span>`
              : pathHtml;
          } else if (item.detail) {
            detailHtml = renderPathWithPrefixHtml(item.detail, groupPrefix, query, 52);
          }
          const titleAttr = fullTooltip ? ` title="${escapeHtml(fullTooltip)}"` : '';
          const expandedAttr = canExpand ? ` aria-expanded="${isExpanded}"` : '';
          const toggleHtml = canExpand ? folderToggleBtnHtml(item.id, item.path, item.label, isExpanded) : '';
          const emptyHtml = isExpanded && opts.folderBrowse
            ? renderFolderStatusHtml(item.path, 1, opts.folderBrowse)
            : '';
          return (
            `<div id="${escapeHtml(optId)}" class="sb-addr-item${activeCls}${missingCls}" role="option" aria-selected="${active}"${expandedAttr} data-addr-idx="${idx}"${titleAttr}>` +
            `${toggleHtml}${itemIconHtml(item, isExpanded)}` +
            `<span class="sb-addr-item-label sb-truncate">${highlightHtml(item.label, query)}</span>` +
            (detailHtml ? `<span class="sb-addr-item-detail sb-truncate">${detailHtml}</span>` : '') +
            (opts.folderSearch && item.kind === 'dir' && !item.missing
              ? `<button type="button" class="sb-addr-folder-search sb-icon-btn is-sm" data-folder-path="${escapeHtml(item.path)}" title="Search in this folder" aria-label="Search in ${escapeHtml(item.label)}">${iconSvg('search', 12)}</button>`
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

/** Scope switch, "searching in <folder>" chip, and optional "View all results" button shown under the results. */
export function renderSearchFooterHtml(scope: SearchScope, within: string, opts: { showFullSearch?: boolean } = {}): string {
  const chip = within
    ? `<span class="sb-addr-within">In <b>${escapeHtml(within)}</b><button type="button" class="sb-addr-within-clear" aria-label="Search the whole workspace" title="Search the whole workspace">×</button></span>`
    : '';
  const viewAll = opts.showFullSearch
    ? `<button type="button" class="sb-addr-view-all">View all results</button>`
    : '';
  return `<div class="sb-addr-footer">${renderScopeSwitchHtml(scope)}${chip}${viewAll}</div>`;
}

export function mergeGroups(syncGroups: SuggestGroup[], asyncGroups: SuggestGroup[]): SuggestGroup[] {
  if (asyncGroups.length === 0) return syncGroups;
  const asyncKinds = new Set(asyncGroups.map((g) => g.kind));
  const kept = syncGroups.filter((g) => !asyncKinds.has(g.kind));
  return sortSuggestGroups([...kept, ...asyncGroups]);
}
