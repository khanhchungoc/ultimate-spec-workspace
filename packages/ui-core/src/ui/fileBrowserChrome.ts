import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { FileActivityKind } from './fileActivity.ts';
import { iconSvg, type IconName } from './icons.ts';

/**
 * Pure markup helpers for the file browser's chrome (filter, badges, markers),
 * kept apart from the DOM wiring so they can be tested without a document.
 */

export type FileMarkerKind = FileActivityKind | 'conflicted';

export const FILE_CHANGE_MARKERS: Record<FileMarkerKind, { icon: IconName; label: string }> = {
  created: { icon: 'git-added', label: 'New file' },
  changed: { icon: 'git-modified', label: 'Updated' },
  deleted: { icon: 'git-deleted', label: 'Deleted' },
  conflicted: { icon: 'git-conflict', label: 'Merge conflict' },
};

export interface ChangeMarker {
  cls: string;
  html: string;
}

/** Row class and marker: a coloured icon on the changed file, a faint dot on its parent folders. */
export function changeMarkerHtml(
  isDir: boolean,
  state: { kind?: FileMarkerKind; updating: boolean } | null
): ChangeMarker {
  if (!state) return { cls: '', html: '' };
  const cls = state.updating ? ' has-change is-updating' : ' has-change';
  if (isDir) {
    return {
      cls,
      html: `<span class="sb-tree-change" data-kind="folder" title="Contains changed files"><span class="sb-sr-only">Contains changed files</span></span>`,
    };
  }
  const kind = state.kind ?? 'changed';
  const { icon, label } = FILE_CHANGE_MARKERS[kind];
  const text = state.updating ? `${label}, updating now` : label;
  return {
    cls,
    html: `<span class="sb-tree-change" data-kind="${kind}" title="${text}">${iconSvg(icon, 13)}<span class="sb-sr-only">${text}</span></span>`,
  };
}

/** Accent pill with a file's (or folder's) review note count; empty for zero. */
export function reviewCountPillHtml(n: number): string {
  if (n <= 0) return '';
  const label = `${n} review ${n === 1 ? 'note' : 'notes'}`;
  return `<span class="sb-tree-note-count" title="${label}" aria-label="${label}">${n}</span>`;
}

/**
 * Puts a row's count pill and add-note button in one shared slot, so the button
 * replaces the count on hover instead of sitting beside it (no width change).
 */
export function groupNoteSlot(inner: string): string {
  if (!inner.includes('sb-tree-note-btn')) return inner;
  const btn = /<button class="sb-tree-note-btn[ "][\s\S]*?<\/button>/.exec(inner);
  if (!btn) return inner;
  const count = /<span class="sb-tree-note-count"[^>]*>\d+<\/span>/.exec(inner);
  const rest = inner.replace(btn[0], '').replace(count?.[0] ?? '', '');
  return `<span class="sb-tree-note-slot">${count?.[0] ?? ''}${btn[0]}</span>${rest}`;
}

export function noMatchHtml(query: string): string {
  return `<div class="sb-tree-empty" role="status">No files match &ldquo;${escapeHtml(query.trim())}&rdquo;</div>`;
}

/**
 * Breadcrumb fit: how many trailing folders to keep (the rest collapse into "…").
 * Returns null when the whole path fits, else the largest tail (at least 1) that fits.
 * `fits(tail)` renders that candidate and reports whether it stays within the line limit.
 */
export function pickCrumbTail(segmentCount: number, fits: (tail: number | null) => boolean): number | null {
  if (fits(null)) return null;
  for (let tail = segmentCount - 1; tail > 1; tail--) {
    if (fits(tail)) return tail;
  }
  return 1;
}
