import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import {
  matchRanges,
  type SearchScope,
  type SuggestGroupKind,
  type SuggestItem,
} from '../search.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg, treeChevronHtml } from './icons.ts';

/** Progress of the host-side text search for the current query. */
export type SearchStatus = 'idle' | 'searching' | 'complete' | 'error';

export const SEARCH_DEBOUNCE_MS = 150;
export const MAX_TREE_BROWSE_DEPTH = 20;

/** True when an Enter keydown is confirming an active IME composition (includes Safari keyCode 229 fallback). */
export function isImeComposingEnter(e: KeyboardEvent): boolean {
  return Boolean(e.isComposing || e.keyCode === 229);
}

/** Escape `value` and wrap literal case-insensitive query occurrences in `<mark>`. */
export function highlightHtml(value: string, query: string): string {
  let cursor = 0;
  let html = '';
  for (const { start, end } of matchRanges(value, query)) {
    html += `${escapeHtml(value.slice(cursor, start))}<mark class="sb-search-highlight">${escapeHtml(value.slice(start, end))}</mark>`;
    cursor = end;
  }
  return html + escapeHtml(value.slice(cursor));
}

export function itemIconHtml(item: SuggestItem, expanded = false, size = 14): string {
  if (item.group === 'bookmarks') {
    if (item.kind === 'dir') {
      return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', size)}</span>`;
    }
    return `<span class="sb-addr-item-icon sb-bm-item-icon" aria-hidden="true">${iconSvg('bookmark', size)}</span>`;
  }
  if (item.group === 'headings') {
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('heading-2', size)}</span>`;
  }
  if (item.group === 'text') {
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg('search', size)}</span>`;
  }
  if (item.kind === 'dir') {
    return `<span class="sb-addr-item-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', size)}</span>`;
  }
  return `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(item.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(item.path), size)}</span>`;
}

export function folderToggleBtnHtml(expandKey: string, dirPath: string, label: string, expanded: boolean): string {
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

/** One keyboard-navigable row of search results: a result, an expanded folder child, or "Show more". */
export type SuggestRow =
  | { type: 'item'; item: SuggestItem }
  | { type: 'more'; group: SuggestGroupKind; label: string }
  | { type: 'tree-dir'; path: string; label: string; depth: number; expandKey: string; expanded: boolean; hidden?: boolean }
  | { type: 'tree-file'; path: string; label: string; depth: number; hidden?: boolean };

export function appendExpandedFolderRows(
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

export function renderFolderStatusHtml(dirPath: string, depth: number, browse: FolderBrowseOptions): string {
  const style = ` style="--sb-depth:${depth}"`;
  if (browse.loadingFolders?.has(dirPath)) {
    return `<div class="sb-addr-tree-status"${style}><span class="sb-search-spinner" aria-hidden="true"></span>Loading…</div>`;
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

/** Banner shown when search is limited to a single folder. */
export function renderWithinBannerHtml(within: string): string {
  if (!within) return '';
  return `<div class="sb-addr-within-bar" role="status"><button type="button" class="sb-addr-within-back" aria-label="Back to previous search" title="Back">← Back</button><span class="sb-addr-within-path">In <b>${escapeHtml(within)}</b></span></div>`;
}

/** Toggle switch between Spec files (off) and All files (on). */
export function renderScopeSwitchHtml(scope: SearchScope): string {
  const isFull = scope === 'full';
  return (
    `<button type="button" class="sb-addr-scope" role="switch" aria-checked="${isFull}" data-scope-toggle title="Off: spec files only · On: all files">` +
    `<span class="sb-addr-scope-track" aria-hidden="true"><span class="sb-addr-scope-thumb"></span></span>` +
    `<span class="sb-addr-scope-label">All files</span>` +
    `</button>`
  );
}
