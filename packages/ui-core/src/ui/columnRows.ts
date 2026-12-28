/** The HTML of the column browser: file rows, heading rows and a column around them. */
import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { SearchHeading } from '../search.ts';
import { copyLinkButtonHtml } from './copyLinkButton.ts';
import { iconSvg, TREE_ICON, treeChevronHtml, treeFileIconHtml } from './icons.ts';

export interface RowState {
  cursor: boolean;
  /** A folder that has its column open. */
  onPath: boolean;
  open: boolean;
  /** Its headings are in the next column. */
  headings: boolean;
  marker: { cls: string; html: string };
  copy: boolean;
}

const isMarkdown = (name: string): boolean => /\.(md|markdown)$/i.test(name);

export function columnFileRowHtml(node: FileTreeNode, state: RowState): string {
  const isDir = node.kind === 'dir';
  const path = escapeHtml(node.path);
  const name = escapeHtml(node.name);
  const icon = isDir
    ? `<span class="sb-tree-type-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(state.onPath ? 'folder-open' : 'folder', TREE_ICON)}</span>`
    : treeFileIconHtml(node.path);
  let end = '';
  if (isDir) end = `<span class="sb-colb-chev" aria-hidden="true">${iconSvg('chevron-right', 12)}</span>`;
  else if (isMarkdown(node.name)) {
    end = `<button type="button" class="sb-colb-chev sb-colb-headings" tabindex="-1" data-colb-headings="${path}" aria-expanded="${state.headings}" aria-label="Headings of ${name}" title="Show headings">${iconSvg('chevron-right', 12)}</button>`;
  }
  const cls = [
    'sb-tree-item sb-colb-row',
    state.cursor ? 'is-selected' : '',
    state.onPath || state.headings ? 'is-on-path' : '',
    state.open ? 'is-open' : '',
    end ? 'has-end' : '',
    state.marker.cls.trim(),
  ].join(' ');
  const data = isDir ? `data-toggle-dir="${path}" aria-expanded="${state.onPath}"` : `data-open-path="${path}"`;
  const root = node.workspaceRoot ? ' data-workspace-root="1"' : '';
  return (
    `<div class="${cls}" role="option" tabindex="${state.cursor ? 0 : -1}" aria-selected="${state.cursor}"${state.open ? ' aria-current="page"' : ''} ${data}${root} title="${name}" aria-label="${name}">` +
    `${icon}<span class="sb-tree-item-label" data-colb-name="${name}">${name}</span>${state.marker.html}` +
    `<span class="sb-colb-actions">${state.copy ? copyLinkButtonHtml(node.path, isDir ? 'folder' : 'file') : ''}</span>${end}</div>`
  );
}

export function hiddenToggleHtml(dir: string, shown: boolean): string {
  return `<div class="sb-tree-item sb-colb-row sb-colb-hidden" role="option" tabindex="-1" aria-selected="false" aria-expanded="${shown}" data-colb-hidden="${escapeHtml(dir)}">${treeChevronHtml(shown)}<span class="sb-tree-item-label">(show hidden)</span></div>`;
}

export function headingRowHtml(heading: SearchHeading, top: number, focusable: boolean, copy: boolean): string {
  const text = escapeHtml(heading.text);
  return (
    `<div class="sb-tree-item sb-colb-row sb-colb-heading" role="option" tabindex="${focusable ? 0 : -1}" aria-selected="false" data-colb-slug="${escapeHtml(heading.slug)}" style="--sb-colb-level:${heading.depth - top}" title="${text}" aria-label="${text}">` +
    `<span class="sb-tree-item-label" data-colb-name="${text}">${text}</span>` +
    `<span class="sb-colb-actions">${copy ? copyLinkButtonHtml(heading.path, 'heading', heading) : ''}</span></div>`
  );
}

export function emptyHtml(text: string): string {
  return `<div class="sb-colb-empty">${escapeHtml(text)}</div>`;
}

export const loadingHtml = '<div class="sb-colb-empty" role="status"><span class="sb-search-spinner"></span> Loading…</div>';

export function errorHtml(dir: string): string {
  return `<div class="sb-colb-empty" role="alert">Could not read this folder.<br><button type="button" class="sb-btn" data-colb-retry="${escapeHtml(dir)}">Retry</button></div>`;
}

/** `dir` is the folder of a file column, and null for the headings column. */
export function columnHtml(key: string, dir: string | null, label: string, width: number, body: string): string {
  const cls = dir === null ? 'sb-colb-col' : dir ? 'sb-colb-col sb-tree-children' : 'sb-colb-col sb-tree-inner';
  const data = dir === null ? '' : ` data-dir-children="${escapeHtml(dir)}"`;
  return (
    `<div class="sb-colb-wrap" data-colb-key="${escapeHtml(key)}" style="--sb-colb-width:${width}px">` +
    `<div class="${cls}" role="listbox" tabindex="-1" aria-label="${escapeHtml(label)}"${data}>${body}</div>` +
    `<div class="sb-colb-resize" role="separator" aria-orientation="vertical" title="Drag to resize. Double-click to fit the names."></div></div>`
  );
}
