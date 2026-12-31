import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import {
  matchOrderedTokenRanges,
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

/** Escape `value` and wrap matched query occurrences in `<mark>`. */
export function highlightHtml(value: string, query: string, orderedTokens = false): string {
  const ranges = orderedTokens ? matchOrderedTokenRanges(value, query) : matchRanges(value, query);
  let cursor = 0;
  let html = '';
  for (const { start, end } of ranges) {
    html += `${escapeHtml(value.slice(cursor, start))}<mark class="sb-search-highlight">${escapeHtml(value.slice(start, end))}</mark>`;
    cursor = end;
  }
  return html + escapeHtml(value.slice(cursor));
}

export function itemIconHtml(item: SuggestItem, expanded = false, size = 14): string {
  if (item.group === 'bookmarks') {
    if (item.kind === 'dir') {
      return `<span class="sb-addr-item-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', size)}</span>`;
    }
    return `<span class="sb-addr-item-icon sb-bm-item-icon" aria-hidden="true">${iconSvg('bookmark', size)}</span>`;
  }
  if (item.kind === 'dir') {
    return `<span class="sb-addr-item-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', size)}</span>`;
  }
  return `<span class="sb-addr-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(item.path)}" aria-hidden="true">${iconSvg(getFileTreeIconName(item.path), size)}</span>`;
}

export function folderToggleBtnHtml(expandKey: string, dirPath: string, label: string, expanded: boolean): string {
  const action = expanded ? 'Collapse' : 'Expand';
  return `<button type="button" class="sb-addr-folder-toggle sb-icon-btn is-sm" data-toggle-dir-key="${escapeHtml(expandKey)}" data-toggle-dir-path="${escapeHtml(dirPath)}" aria-expanded="${expanded}" aria-label="${action} ${escapeHtml(label)}" title="${action} folder">${treeChevronHtml(expanded)}</button>`;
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
  return `<div class="sb-addr-within-bar" role="status"><button type="button" class="sb-addr-within-back" aria-label="Back to previous search" title="Back">← Back</button><span class="sb-addr-within-path sb-truncate">In <b>${escapeHtml(within)}</b></span></div>`;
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

/** Format a heading trail, keeping the last `maxLevels` entries with `…` in front when deeper. */
export function formatHeadingTrail(trail: readonly string[] | undefined, maxLevels = 2): string {
  if (!trail || trail.length === 0) return '';
  if (trail.length <= maxLevels) return trail.join(' › ');
  return `… › ${trail.slice(-maxLevels).join(' › ')}`;
}

/** Return the shared leading directory prefix across paths (empty if fewer than 2 paths or no shared segment). */
export function commonDirPrefix(paths: readonly string[]): string {
  const valid = paths.map((p) => p.replace(/\\/g, '/')).filter(Boolean);
  if (valid.length < 2) return '';
  const split = valid.map((p) => p.split('/'));
  const maxCommon = Math.min(...split.map((parts) => Math.max(0, parts.length - 1)));
  if (maxCommon <= 0) return '';
  const prefix: string[] = [];
  for (let i = 0; i < maxCommon; i++) {
    const seg = split[0][i];
    if (split.every((parts) => parts[i] === seg)) {
      prefix.push(seg);
    } else {
      break;
    }
  }
  return prefix.join('/');
}

/** Middle-truncate a path while keeping its first segment and trailing parent/filename intact. */
export function middleTruncatePath(rawPath: string, maxChars = 48): string {
  const norm = rawPath.replace(/\\/g, '/');
  if (norm.length <= maxChars) return norm;
  const parts = norm.split('/');
  if (parts.length <= 1) {
    const keep = Math.max(4, Math.floor((maxChars - 1) / 2));
    return `${norm.slice(0, keep)}…${norm.slice(-keep)}`;
  }
  const first = parts[0];
  const tail: string[] = [];
  let tailLen = 0;
  for (let i = parts.length - 1; i >= 1; i--) {
    const part = parts[i];
    const addLen = tail.length === 0 ? part.length : part.length + 1;
    if (tail.length > 0 && first.length + 3 + tailLen + addLen > maxChars) break;
    tail.unshift(part);
    tailLen += addLen;
  }
  if (tail.length === parts.length - 1) return norm;
  const candidate = `${first}/…/${tail.join('/')}`;
  if (candidate.length <= maxChars) return candidate;
  const last = parts[parts.length - 1];
  // Keep the first segment (often the differing branch or version) instead of
  // dropping it when the trailing folder or file name is long.
  const minTail = Math.min(last.length, 10);
  if (first.length + 3 + minTail <= maxChars) {
    const tailBudget = maxChars - first.length - 2; // "/…"
    return `${first}/…${last.slice(-tailBudget)}`;
  }
  const minFirst = Math.min(first.length, 12);
  if (minFirst + 3 + minTail <= maxChars) {
    const firstBudget = Math.max(minFirst, Math.floor((maxChars - 3) / 2));
    const tailBudget = maxChars - 3 - firstBudget;
    return `${first.slice(0, firstBudget)}…/…${last.slice(-tailBudget)}`;
  }
  const leftTrunc = `…/${last}`;
  return leftTrunc.length <= maxChars ? leftTrunc : `…${last.slice(-(Math.max(4, maxChars - 1)))}`;
}

/** Render a path with optional common-prefix dimming and query highlighting. */
export function renderPathWithPrefixHtml(
  rawPath: string,
  commonPrefix: string,
  query: string,
  maxChars = 56
): string {
  const norm = rawPath.replace(/\\/g, '/');
  if (commonPrefix && norm.startsWith(`${commonPrefix}/`)) {
    const shared = `${commonPrefix}/`;
    const diff = norm.slice(shared.length);
    let displayShared = shared;
    if (displayShared.length + diff.length > maxChars) {
      const budget = maxChars - diff.length;
      if (budget >= 6) {
        displayShared = `${middleTruncatePath(commonPrefix, budget - 1)}/`;
      } else {
        displayShared = '…/';
      }
    }
    const displayDiff = diff.length > maxChars ? middleTruncatePath(diff, maxChars) : diff;
    if (displayShared === '…/' && displayDiff.startsWith('…/')) {
      return `<span class="sb-path-diff">${highlightHtml(displayDiff, query)}</span>`;
    }
    return (
      `<span class="sb-path-shared">${highlightHtml(displayShared, query)}</span>` +
      `<span class="sb-path-diff">${highlightHtml(displayDiff, query)}</span>`
    );
  }
  return highlightHtml(middleTruncatePath(norm, maxChars), query);
}

/** Build display context and full hover tooltip for a text match item (no line numbers). */
export function formatTextHitContext(item: SuggestItem): {
  trail: string;
  fullTrail: string;
  tooltip: string;
} {
  const fullTrail = item.headingTrail && item.headingTrail.length > 0 ? item.headingTrail.join(' › ') : '';
  const trail = formatHeadingTrail(item.headingTrail, 2);
  const tooltip = fullTrail ? `${item.path} › ${fullTrail}` : item.path;
  return { trail, fullTrail, tooltip };
}

