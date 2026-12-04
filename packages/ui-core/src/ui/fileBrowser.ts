import type { FileOp, FileOpResult, FileTreeNode } from '../adapter.ts';
import { attachFileManagement, markdownLinkFor, type FileMenuAction } from './fileManage.ts';
export type { FileMenuAction };
import { parseSpecBlocks } from '../markdown/parser.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { slugifyHeading } from '../markdown/linkSlicer.ts';
import {
  TREE_ICON,
  TREE_SPACER_HTML,
  treeChevronHtml,
  treeFileIconHtml,
  treeHeadingPadding,
  treeRowPadding,
  iconSvg,
} from './icons.ts';
import { animateFolderCollapse, animateFolderExpand, animateScrollLeft } from './motion.ts';
import {
  collapseMiddleBreadcrumbSegments,
  computeExpandedFolderScrollLeft,
  computeTreeBreadcrumbTrail,
  getDirectParentDir,
  isTreeDirCollapsed,
  restoreExpandedDirs,
} from './treeScroll.ts';
import {
  UPDATING_WINDOW_MS,
  createFileActivityTracker,
  mergeDeletedFiles,
  type FileActivityKind,
} from './fileActivity.ts';
import {
  changeMarkerHtml,
  groupNoteSlot,
  noMatchHtml,
  reviewCountPillHtml,
} from './fileBrowserChrome.ts';

/**
 * The file browser: header, filter, folder breadcrumbs, tree with heading
 * expansion and live change markers. ONE component, mounted in two places:
 * the spec browser's Files drawer and the VS Code sidebar view. Anything
 * either place shows comes from here, so features never drift apart.
 * Host-specific chrome (drawer pin/close/resize) is added by the host into
 * `headerActionsEl`; keep any such difference minimal and documented.
 */

export interface FileBrowserHost {
  listTree(): Promise<FileTreeNode[]>;
  /** File text, used to list a Markdown file's headings. */
  readText(path: string): Promise<string>;
  /** Open a file, optionally at a heading. */
  open(path: string, headingSlug: string | null): void;
  /** Persist the expanded folders. */
  saveExpandedDirs(dirs: string[]): void;
  /** Activity changed (lets the host refresh things like an "Updating" badge). */
  onActivityChange?(): void;
  /** Review mode: the user asked for a whole-file note (button or N key on a file row). */
  onAddFileNote?(path: string, anchor: { top: number; left: number; bottom: number; right: number }): void;
  /** File management (rename, move, copy, delete, add files...). Without it the list is read-only. */
  fileOp?(op: FileOp): Promise<FileOpResult>;
  /** Delegate right-click menu to VS Code's native `webview/context` menu (sidebar only). */
  nativeContextMenu?: boolean;
}

/** Review mode state shown in the tree: per-file note counts and the add-note affordance. */
export interface FileBrowserReviewState {
  active: boolean;
  /** Notes per file path. Folders show the sum of their files. */
  counts: ReadonlyMap<string, number>;
}

export interface FileBrowserController {
  readonly el: HTMLElement;
  /** Host-specific buttons go here (after the shared collapse-all button). */
  readonly headerActionsEl: HTMLElement;
  readonly searchEl: HTMLInputElement;
  /** Reload the tree from the host, then render. */
  reload(): Promise<void>;
  render(): void;
  /** The file open in the browser; `text` refreshes its heading list. */
  setActivePath(path: string, text?: string): void;
  /** Whether the active file is still showing in the host (false: its tab closed or another tab has focus). Default true. */
  setActiveShown(shown: boolean): void;
  /** Refresh a file's heading list (re-renders only if it is expanded). */
  updateHeadings(path: string, text: string): void;
  setExpandedDirs(dirs: readonly string[] | undefined): void;
  /** `ageMs`: how long ago it happened (events replayed after the fact). */
  recordActivity(path: string, kind?: FileActivityKind, ageMs?: number): void;
  isUpdating(path: string): boolean;
  setReviewState(state: FileBrowserReviewState): void;
  runMenuAction(action: FileMenuAction, targetPath?: string | null): void;
}

type Heading = { depth: number; text: string; slug: string };

export function isMarkdownFile(filePath: string): boolean {
  return /\.(md|markdown)$/i.test(filePath);
}

export function extractHeadingsUpToH3(md: string): Heading[] {
  return parseSpecBlocks(md)
    .filter((b) => b.type === 'heading' && (b.depth ?? 1) <= 3)
    .map((b) => {
      const text = b.raw.replace(/^#{1,6}\s+/, '').trim();
      return { depth: b.depth ?? 1, text, slug: slugifyHeading(text) };
    });
}


function collectDirPaths(nodes: FileTreeNode[]): string[] {
  const dirs: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'dir') {
      dirs.push(n.path);
      if (n.children?.length) dirs.push(...collectDirPaths(n.children));
    }
  }
  return dirs;
}

export function createFileBrowser(doc: Document, host: FileBrowserHost): FileBrowserController {
  let review: FileBrowserReviewState = { active: false, counts: new Map() };
  const el = doc.createElement('div');
  el.className = 'sb-file-browser';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Workspace files');
  el.innerHTML = `
    <div class="sb-drawer-header">
      <span class="sb-drawer-title">Workspace Files</span>
      <div class="sb-drawer-header-actions">
        <button class="sb-btn sb-btn-compact sb-fb-collapse-all" type="button" aria-label="Collapse all folders" title="Collapse all folders">${iconSvg('chevrons-down-up', 14)}</button>
      </div>
    </div>
    <div class="sb-fb-filter">
      <span class="sb-fb-filter-icon" aria-hidden="true">${iconSvg('search', 14)}</span>
      <input class="sb-drawer-search" type="text" placeholder="Filter files" aria-label="Filter files" autocomplete="off" spellcheck="false" />
      <button class="sb-fb-filter-clear" type="button" aria-label="Clear filter" title="Clear filter" hidden>${iconSvg('close', 12)}</button>
    </div>
    <div class="sb-tree-wrap">
      <nav class="sb-tree-breadcrumbs" aria-label="Folder hierarchy" hidden>
        <div class="sb-tree-breadcrumbs-inner"></div>
      </nav>
      <div class="sb-tree"></div>
    </div>`;

  const headerActionsEl = el.querySelector('.sb-drawer-header-actions') as HTMLElement;
  const collapseAllBtnEl = el.querySelector('.sb-fb-collapse-all') as HTMLButtonElement;
  const searchEl = el.querySelector('.sb-drawer-search') as HTMLInputElement;
  const filterClearEl = el.querySelector('.sb-fb-filter-clear') as HTMLButtonElement;
  const treeBreadcrumbsEl = el.querySelector('.sb-tree-breadcrumbs') as HTMLElement;
  const treeBreadcrumbsInnerEl = el.querySelector('.sb-tree-breadcrumbs-inner') as HTMLElement;
  const treeEl = el.querySelector('.sb-tree') as HTMLElement;

  let cachedTree: FileTreeNode[] = [];
  /** Shown instead of the list until a tree has loaded, or when loading failed. */
  let statusText: string | null = 'Loading files…';
  let activePath = '';
  let activeShown = true;
  const expandedDirs = new Set<string>();
  const expandedHeadingFiles = new Set<string>();
  const fileHeadingsCache = new Map<string, Heading[]>();
  const fileActivity = createFileActivityTracker();
  const fileActivityTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let renderedDeletedKey = '';
  const selection = new Set<string>();
  let lastTreeBreadcrumbKey = '';

  // ---- change markers -------------------------------------------------------

  /** Row class and marker for a file-list row (file or folder). */
  function fileActivityMarker(path: string, isDir: boolean): { cls: string; html: string } {
    return changeMarkerHtml(
      isDir,
      isDir ? fileActivity.stateUnder(path) : fileActivity.stateOf(path)
    );
  }

  /** Syncs markers in place, or re-renders when the set of deleted rows changed. */
  function updateActivityUi() {
    host.onActivityChange?.();
    const deletedKey = fileActivity.deletedPaths().sort().join('\n');
    if (deletedKey !== renderedDeletedKey) {
      render();
      return;
    }
    treeEl
      .querySelectorAll<HTMLElement>(
        '.sb-tree-item[data-open-path]:not(.sb-tree-heading), .sb-tree-dir[data-toggle-dir], .sb-tree-item[data-dismiss-deleted]'
      )
      .forEach((node) => {
        const isDir = node.dataset.toggleDir !== undefined;
        const path = node.dataset.toggleDir ?? node.dataset.openPath ?? node.dataset.dismissDeleted ?? '';
        const marker = fileActivityMarker(path, isDir);
        node.classList.toggle('has-change', marker.cls.includes('has-change'));
        node.classList.toggle('is-updating', marker.cls.includes('is-updating'));
        let badges = node.querySelector<HTMLElement>(':scope > .sb-tree-badges');
        badges?.querySelector(':scope > .sb-tree-change')?.remove();
        if (marker.html) {
          if (!badges) {
            node.insertAdjacentHTML('beforeend', '<span class="sb-tree-badges"></span>');
            badges = node.querySelector<HTMLElement>(':scope > .sb-tree-badges');
          }
          badges?.insertAdjacentHTML('beforeend', marker.html);
        } else if (badges && !badges.firstElementChild) {
          badges.remove();
        }
      });
  }

  let treeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  /** New or deleted files change the tree itself: reload it (debounced for bursts). */
  function scheduleTreeRefresh() {
    if (treeRefreshTimer) clearTimeout(treeRefreshTimer);
    treeRefreshTimer = setTimeout(() => {
      treeRefreshTimer = null;
      void reload();
    }, 300);
  }

  function recordActivity(path: string, kind: FileActivityKind = 'changed', ageMs = 0) {
    fileActivity.record(path, activePath, kind, Date.now() - ageMs);
    if (kind !== 'changed') scheduleTreeRefresh();
    updateActivityUi();
    if (ageMs >= UPDATING_WINDOW_MS) return;
    clearTimeout(fileActivityTimers.get(path));
    fileActivityTimers.set(
      path,
      setTimeout(() => {
        fileActivityTimers.delete(path);
        updateActivityUi();
      }, UPDATING_WINDOW_MS + 50 - ageMs)
    );
  }

  // ---- rendering --------------------------------------------------------------

  function updateCollapseAllButton() {
    const allDirs = collectDirPaths(cachedTree);
    const anyExpanded = allDirs.some((d) => expandedDirs.has(d));
    collapseAllBtnEl.innerHTML = iconSvg(anyExpanded ? 'chevrons-down-up' : 'chevrons-up-down', 14);
    collapseAllBtnEl.disabled = allDirs.length === 0;
    collapseAllBtnEl.title = anyExpanded ? 'Collapse all folders' : 'Expand all folders';
    collapseAllBtnEl.setAttribute('aria-label', collapseAllBtnEl.title);
  }

  function updateTreeBreadcrumbs() {
    const treeRect = treeEl.getBoundingClientRect();
    const items: Array<{ path: string; bottom: number }> = [];
    treeEl.querySelectorAll('.sb-tree-item').forEach((node) => {
      const item = node as HTMLElement;
      const path = item.dataset.toggleDir || item.dataset.openPath || '';
      if (!path) return;
      items.push({ path, bottom: item.getBoundingClientRect().bottom });
    });
    const curHeight = treeBreadcrumbsEl.hidden ? 0 : treeBreadcrumbsEl.offsetHeight || 26;
    const barOverlap = treeBreadcrumbsEl.hidden ? 0 : Math.min(curHeight, treeEl.scrollTop);
    let trail = computeTreeBreadcrumbTrail(items, treeRect.top + barOverlap, treeEl.scrollTop);
    if (!treeBreadcrumbsEl.hidden && curHeight > 28) {
      const minOverlap = Math.min(26, treeEl.scrollTop);
      const minTrail = computeTreeBreadcrumbTrail(items, treeRect.top + minOverlap, treeEl.scrollTop);
      if (minTrail.length > trail.length) {
        trail = minTrail;
      }
    }
    if (trail.length === 0) {
      if (!treeBreadcrumbsEl.hidden) {
        treeBreadcrumbsEl.hidden = true;
        treeBreadcrumbsInnerEl.innerHTML = '';
        lastTreeBreadcrumbKey = '';
        treeEl.style.scrollPaddingTop = '';
      }
      return;
    }
    treeBreadcrumbsEl.hidden = false;
    const key = trail.map((s) => s.path).join('\u0000');
    if (key !== lastTreeBreadcrumbKey) {
      lastTreeBreadcrumbKey = key;
      const renderSegments = (segs: ReturnType<typeof collapseMiddleBreadcrumbSegments>) =>
        segs
          .map((seg, idx) => {
            const isLast = idx === segs.length - 1;
            const sep =
              idx > 0
                ? `<span class="sb-tree-breadcrumb-sep" aria-hidden="true">${iconSvg('chevron-right', 10)}</span>`
                : '';
            const currentCls = isLast ? ' is-current' : '';
            const ellipsisCls = seg.isEllipsis ? ' is-ellipsis' : '';
            return `${sep}<button type="button" class="sb-tree-breadcrumb-item${currentCls}${ellipsisCls}" data-tree-breadcrumb-path="${escapeHtml(seg.path)}" title="${escapeHtml(seg.path)}">${escapeHtml(seg.name)}</button>`;
          })
          .join('');

      treeBreadcrumbsInnerEl.innerHTML = renderSegments(trail);
      const maxMiddle = Math.max(0, trail.length - 2);
      for (let collapse = 1; collapse <= maxMiddle; collapse++) {
        const innerH = treeBreadcrumbsInnerEl.scrollHeight;
        const boxH = treeBreadcrumbsEl.clientHeight;
        if (boxH <= 0 || innerH <= boxH - 8) break;
        treeBreadcrumbsInnerEl.innerHTML = renderSegments(
          collapseMiddleBreadcrumbSegments(trail, collapse)
        );
      }
    }
    const headerHeight = treeBreadcrumbsEl.offsetHeight;
    if (headerHeight > 0) {
      treeEl.style.scrollPaddingTop = `${headerHeight + 4}px`;
    }
  }

  /** Trailing badges stay pinned to the right edge of the visible pane when the list scrolls sideways. */
  function badgesHtml(inner: string): string {
    return inner ? `<span class="sb-tree-badges">${groupNoteSlot(inner)}</span>` : '';
  }

  function reviewCountHtml(path: string, isDir: boolean): string {
    let n = 0;
    if (isDir) {
      const prefix = `${path}/`;
      for (const [p, c] of review.counts) if (p.startsWith(prefix)) n += c;
    } else {
      n = review.counts.get(path) ?? 0;
    }
    return reviewCountPillHtml(n);
  }

  function reviewAddBtnHtml(path: string): string {
    if (!review.active || !host.onAddFileNote) return '';
    // Mouse affordance only; keyboard users press N on the focused row.
    return `<button class="sb-tree-note-btn" type="button" tabindex="-1" aria-hidden="true" data-add-file-note="${escapeHtml(path)}" title="Add a note on this whole file">${iconSvg('comment', 12)}</button>`;
  }

  function copyPathBtnHtml(path: string): string {
    // Review mode has its own row button (add a note); one button per row is enough.
    if (review.active) return '';
    return `<button class="sb-tree-copy-btn" type="button" tabindex="-1" aria-hidden="true" data-copy-md-path="${escapeHtml(path)}" title="Cite for Chat: copy a Markdown link to this file">${iconSvg('cite', 12)}</button>`;
  }

  /** Selection and drag attributes for a file or folder row (file management only). */
  function manageAttrs(path: string): { cls: string; attrs: string } {
    if (!host.fileOp) return { cls: '', attrs: '' };
    const sel = selection.has(path);
    return { cls: sel ? ' is-selected' : '', attrs: ` draggable="true" aria-selected="${String(sel)}"` };
  }

  function renderTree(nodes: FileTreeNode[], filter: string, depth = 0): string {
    const q = filter.trim().toLowerCase();
    const activeParentDir = getDirectParentDir(activePath);
    return nodes
      .map((n) => {
        if (n.kind === 'dir') {
          const childrenHtml = renderTree(n.children ?? [], filter, depth + 1);
          if (!childrenHtml && q) return '';
          const isCollapsed = isTreeDirCollapsed(n.path, expandedDirs, q);
          const isActiveParent = Boolean(activeParentDir) && n.path === activeParentDir;
          const activeParentCls = isActiveParent ? ' is-active-parent' : '';
          const folderIcon = `${treeChevronHtml(!isCollapsed)}<span class="sb-tree-type-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(isCollapsed ? 'folder' : 'folder-open', TREE_ICON)}</span>`;
          const dirMarker = fileActivityMarker(n.path, true);
          const childrenWrap = isCollapsed
            ? ''
            : `<div class="sb-tree-children" data-dir-children="${escapeHtml(n.path)}" style="--sb-depth:${depth}">${childrenHtml}</div>`;
          const dirManage = manageAttrs(n.path);
          return `<div class="sb-tree-item sb-tree-dir${activeParentCls}${dirMarker.cls}${dirManage.cls}" role="button" tabindex="0" aria-expanded="${String(!isCollapsed)}"${dirManage.attrs} data-toggle-dir="${escapeHtml(n.path)}" style="padding-left:${treeRowPadding(depth)}px;--sb-depth:${depth}">${folderIcon}<span class="sb-tree-item-label">${escapeHtml(n.name)}</span>${badgesHtml(copyPathBtnHtml(n.path) + reviewCountHtml(n.path, true) + dirMarker.html)}</div>${childrenWrap}`;
        }
        if (q && !n.path.toLowerCase().includes(q)) return '';
        const isActive = n.path === activePath;
        const activeCls = isActive ? ' active' : '';
        const marker = fileActivityMarker(n.path, false);
        if (fileActivity.stateOf(n.path)?.kind === 'deleted') {
          // Ghost row: the file is gone from disk; click dismisses it.
          const ghostIcon = TREE_SPACER_HTML + treeFileIconHtml(n.path);
          return `<div class="sb-tree-item is-deleted${marker.cls}" role="button" tabindex="0" data-dismiss-deleted="${escapeHtml(n.path)}" title="Deleted outside the browser. Click to dismiss." style="padding-left:${treeRowPadding(depth)}px;--sb-depth:${depth}">${ghostIcon}<span class="sb-tree-item-label">${escapeHtml(n.name)}</span>${badgesHtml(marker.html)}</div>`;
        }
        const ariaCurrent = isActive ? ' aria-current="page"' : '';
        const isMd = isMarkdownFile(n.path);
        const isExpanded = isMd && expandedHeadingFiles.has(n.path);
        const ariaExpanded = isMd ? ` aria-expanded="${String(isExpanded)}"` : '';
        const fileIcon = TREE_SPACER_HTML + treeFileIconHtml(n.path);
        let headingsHtml = '';
        if (isExpanded) {
          const headings = fileHeadingsCache.get(n.path) ?? [];
          headingsHtml = headings
            .map(
              (h) =>
                `<div class="sb-tree-item sb-tree-heading" role="button" tabindex="0" data-open-path="${escapeHtml(n.path)}" data-open-heading="${escapeHtml(h.slug)}" style="padding-left:${treeHeadingPadding(depth, h.depth)}px;--sb-depth:${depth};--sb-hlevel:${h.depth - 1};--sb-hx:${treeHeadingPadding(depth, 1)}px"><span class="sb-tree-item-label">${escapeHtml(h.text)}</span></div>`
            )
            .join('');
        }
        const reviewTitle = review.active && host.onAddFileNote ? ' title="Press N to add a note on this whole file"' : '';
        const fileManage = manageAttrs(n.path);
        return `<div class="sb-tree-item${activeCls}${marker.cls}${fileManage.cls}" role="button" tabindex="0"${ariaCurrent}${ariaExpanded}${reviewTitle}${fileManage.attrs} data-open-path="${escapeHtml(n.path)}" style="padding-left:${treeRowPadding(depth)}px;--sb-depth:${depth}">${fileIcon}<span class="sb-tree-item-label">${escapeHtml(n.name)}</span>${badgesHtml(copyPathBtnHtml(n.path) + reviewCountHtml(n.path, false) + reviewAddBtnHtml(n.path) + marker.html)}</div>${headingsHtml}`;
      })
      .join('');
  }

  function measureTreeItemTextRight(labelEl: Element | null, treeRectLeft: number, scrollLeft: number): number {
    if (!labelEl) return 0;
    if (typeof doc.createRange === 'function') {
      const range = doc.createRange();
      range.selectNodeContents(labelEl);
      const right = range.getBoundingClientRect().right;
      if (right > 0) return right - treeRectLeft + scrollLeft;
    }
    return labelEl.getBoundingClientRect().right - treeRectLeft + scrollLeft;
  }

  function findDirEl(dirPath: string): HTMLElement | undefined {
    return Array.from(treeEl.querySelectorAll<HTMLElement>('.sb-tree-dir')).find(
      (node) => node.dataset.toggleDir === dirPath
    );
  }

  function scrollTreeForExpandedFolder(dirPath: string) {
    const dirEl = findDirEl(dirPath);
    if (!dirEl) {
      animateScrollLeft(treeEl, 0);
      return;
    }
    const treeRect = treeEl.getBoundingClientRect();
    const curScroll = treeEl.scrollLeft;
    const parentAnchor =
      dirEl.querySelector('.sb-tree-type-icon') ?? dirEl.querySelector('.sb-tree-item-label');
    const parentLabelLeft = parentAnchor
      ? parentAnchor.getBoundingClientRect().left - treeRect.left + curScroll
      : 0;
    const prefix = `${dirPath}/`;
    let maxChildTextRight = 0;
    treeEl.querySelectorAll('.sb-tree-item').forEach((node) => {
      const item = node as HTMLElement;
      const itemPath = item.dataset.openPath || item.dataset.toggleDir || '';
      if (!itemPath.startsWith(prefix)) return;
      const textRight = measureTreeItemTextRight(
        item.querySelector('.sb-tree-item-label'),
        treeRect.left,
        curScroll
      );
      if (textRight > maxChildTextRight) maxChildTextRight = textRight;
    });
    const maxScrollLeft = Math.max(0, treeEl.scrollWidth - treeEl.clientWidth);
    const targetScrollLeft = computeExpandedFolderScrollLeft({
      treeClientWidth: treeEl.clientWidth,
      parentLabelLeft,
      maxChildTextRight,
      maxScrollLeft,
    });
    animateScrollLeft(treeEl, targetScrollLeft);
  }

  function render(expandedDirPath?: string) {
    // While a name is typed in the list, wait: re-rendering would drop it (it re-renders when done).
    if (manage?.isEditing()) return;
    const deleted = fileActivity.deletedPaths();
    renderedDeletedKey = [...deleted].sort().join('\n');
    // Keep keyboard focus on the same row across the redraw (shortcuts act on the focused row).
    const focused = treeEl.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    const focusKey = focused
      ? (['toggleDir', 'openPath', 'openHeading', 'dismissDeleted'] as const)
          .map((k) => focused.dataset[k] ?? '')
          .join('\u0000')
      : null;
    const treeHtml = renderTree(mergeDeletedFiles(cachedTree, deleted), searchEl.value);
    const body = statusText
      ? `<div class="sb-tree-empty" role="status">${escapeHtml(statusText)}</div>`
      : !treeHtml && searchEl.value.trim()
        ? noMatchHtml(searchEl.value)
        : treeHtml;
    treeEl.innerHTML = `<div class="sb-tree-inner">${body}</div>`;
    if (focusKey !== null) {
      const again = Array.from(treeEl.querySelectorAll<HTMLElement>('.sb-tree-item')).find(
        (node) =>
          (['toggleDir', 'openPath', 'openHeading', 'dismissDeleted'] as const)
            .map((k) => node.dataset[k] ?? '')
            .join('\u0000') === focusKey
      );
      again?.focus({ preventScroll: true });
    }
    if (expandedDirPath) {
      const childrenEl = treeEl.querySelector(
        `.sb-tree-children[data-dir-children="${CSS.escape(expandedDirPath)}"]`
      ) as HTMLElement | null;
      animateFolderExpand(childrenEl);
      requestAnimationFrame(() => scrollTreeForExpandedFolder(expandedDirPath));
    } else {
      animateScrollLeft(treeEl, 0);
    }
    updateTreeBreadcrumbs();
  }

  async function reload() {
    try {
      cachedTree = await host.listTree();
      statusText = cachedTree.length ? null : 'This folder has no files.';
    } catch (err) {
      cachedTree = [];
      statusText = `Could not load files: ${err instanceof Error ? err.message : String(err)}`;
    }
    updateCollapseAllButton();
    render();
  }

  // ---- interactions -------------------------------------------------------------

  function persistExpandedDirs() {
    host.saveExpandedDirs(Array.from(expandedDirs));
  }

  async function loadHeadings(path: string) {
    try {
      fileHeadingsCache.set(path, extractHeadingsUpToH3(await host.readText(path)));
      if (expandedHeadingFiles.has(path)) render();
    } catch {
      // Unreadable file: the row just shows no headings.
    }
  }

  function activateFile(filePath: string, headingSlug: string | null) {
    if (!headingSlug && isMarkdownFile(filePath)) {
      if (filePath === activePath && activeShown) {
        // Clicking the open file (still showing) toggles its heading list.
        if (expandedHeadingFiles.has(filePath)) {
          expandedHeadingFiles.delete(filePath);
        } else {
          expandedHeadingFiles.add(filePath);
          void loadHeadings(filePath); // refresh: the open file may have been edited
        }
        render();
        return;
      }
      expandedHeadingFiles.add(filePath);
    }
    // Opening clears its change marker, also for files shown outside the spec browser.
    fileActivity.markSeen(filePath);
    updateActivityUi();
    host.open(filePath, headingSlug);
  }

  function toggleFolderNode(dirPath: string, dirEl?: HTMLElement | null) {
    const expanding = !expandedDirs.has(dirPath);
    if (expanding) {
      expandedDirs.add(dirPath);
      persistExpandedDirs();
      updateCollapseAllButton();
      render(dirPath);
      return;
    }
    expandedDirs.delete(dirPath);
    persistExpandedDirs();
    updateCollapseAllButton();
    if (dirEl) {
      dirEl.setAttribute('aria-expanded', 'false');
      const iconHost = dirEl.querySelector('.sb-tree-folder-icon');
      if (iconHost) iconHost.innerHTML = iconSvg('folder', TREE_ICON);
      const chevronHost = dirEl.querySelector('.sb-tree-chevron');
      if (chevronHost) chevronHost.innerHTML = iconSvg('chevron-right', TREE_ICON);
    }
    const childrenEl = treeEl.querySelector(
      `.sb-tree-children[data-dir-children="${CSS.escape(dirPath)}"]`
    ) as HTMLElement | null;
    animateFolderCollapse(childrenEl, () => {
      if (!expandedDirs.has(dirPath)) {
        render();
      }
    });
  }

  function dismissDeletedRow(rawTarget: HTMLElement): boolean {
    const ghost = rawTarget.closest('[data-dismiss-deleted]') as HTMLElement | null;
    if (!ghost?.dataset.dismissDeleted) return false;
    fileActivity.markSeen(ghost.dataset.dismissDeleted);
    render();
    return true;
  }

  function activateFromEvent(rawTarget: HTMLElement): boolean {
    if (dismissDeletedRow(rawTarget)) return true;
    const dirTarget = rawTarget.closest('[data-toggle-dir]') as HTMLElement | null;
    if (dirTarget?.dataset.toggleDir) {
      toggleFolderNode(dirTarget.dataset.toggleDir, dirTarget);
      return true;
    }
    const target = rawTarget.closest('[data-open-path]') as HTMLElement | null;
    if (target?.dataset.openPath) {
      activateFile(target.dataset.openPath, target.dataset.openHeading ?? null);
      return true;
    }
    return false;
  }

  collapseAllBtnEl.addEventListener('click', () => {
    const allDirs = collectDirPaths(cachedTree);
    const anyExpanded = allDirs.some((d) => expandedDirs.has(d));
    if (anyExpanded) {
      expandedDirs.clear();
    } else {
      allDirs.forEach((d) => expandedDirs.add(d));
    }
    persistExpandedDirs();
    updateCollapseAllButton();
    render();
  });

  function onFilterChanged() {
    filterClearEl.hidden = searchEl.value === '';
    render();
  }
  function clearFilter() {
    if (searchEl.value === '') return;
    searchEl.value = '';
    onFilterChanged();
  }
  searchEl.addEventListener('input', onFilterChanged);
  searchEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || searchEl.value === '') return;
    // Clear first; a second Escape reaches the host (e.g. closes the drawer).
    e.preventDefault();
    e.stopPropagation();
    clearFilter();
  });
  filterClearEl.addEventListener('click', () => {
    clearFilter();
    searchEl.focus();
  });

  treeEl.addEventListener('scroll', () => updateTreeBreadcrumbs(), { passive: true });

  treeBreadcrumbsInnerEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-tree-breadcrumb-path]') as HTMLElement | null;
    const dirPath = btn?.dataset.treeBreadcrumbPath;
    if (!dirPath) return;
    findDirEl(dirPath)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function requestFileNote(path: string, anchorEl: Element) {
    const r = anchorEl.getBoundingClientRect();
    host.onAddFileNote?.(path, { top: r.top, left: r.left, bottom: r.bottom, right: r.right });
  }

  treeEl.addEventListener('click', (e) => {
    const copyBtn = (e.target as HTMLElement).closest('[data-copy-md-path]') as HTMLElement | null;
    if (copyBtn?.dataset.copyMdPath) {
      e.stopPropagation();
      const text = markdownLinkFor(copyBtn.dataset.copyMdPath, activePath);
      if (host.fileOp) {
        void host.fileOp({ op: 'copyText', text });
      } else {
        void doc.defaultView?.navigator?.clipboard?.writeText?.(text);
      }
      copyBtn.classList.add('is-copied');
      copyBtn.innerHTML = iconSvg('check', 12);
      setTimeout(() => {
        copyBtn.classList.remove('is-copied');
        copyBtn.innerHTML = iconSvg('cite', 12);
      }, 1200);
      return;
    }
    const noteBtn = (e.target as HTMLElement).closest('[data-add-file-note]') as HTMLElement | null;
    if (noteBtn?.dataset.addFileNote) {
      e.stopPropagation();
      requestFileNote(noteBtn.dataset.addFileNote, noteBtn.closest('.sb-tree-item') ?? noteBtn);
      return;
    }
    if (manage?.handleClick(e)) return;
    activateFromEvent(e.target as HTMLElement);
  });
  treeEl.addEventListener('keydown', (e) => {
    if (review.active && host.onAddFileNote && e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const row = (e.target as HTMLElement).closest('.sb-tree-item[data-open-path]:not(.sb-tree-heading)') as HTMLElement | null;
      if (row?.dataset.openPath) {
        e.preventDefault();
        requestFileNote(row.dataset.openPath, row);
        return;
      }
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (activateFromEvent(e.target as HTMLElement)) e.preventDefault();
  });

  const manage = host.fileOp
    ? attachFileManagement({
        doc,
        hostEl: el,
        treeEl,
        fileOp: (op) => host.fileOp!(op),
        selection,
        activePath: () => activePath,
        render: () => render(),
        reload,
        isExpanded: (dir) => expandedDirs.has(dir),
        expandDir(dir) {
          if (expandedDirs.has(dir)) return;
          expandedDirs.add(dir);
          persistExpandedDirs();
          updateCollapseAllButton();
          render(dir);
        },
        open: (path) => activateFile(path, null),
        nativeContextMenu: host.nativeContextMenu,
      })
    : null;

  return {
    el,
    headerActionsEl,
    searchEl,
    reload,
    render: () => render(),
    setActiveShown(shown) {
      activeShown = shown;
    },
    setActivePath(path, text) {
      activePath = path;
      if (path) fileActivity.markSeen(path);
      if (text !== undefined) {
        fileHeadingsCache.set(path, extractHeadingsUpToH3(text));
      } else if (expandedHeadingFiles.has(path) && !fileHeadingsCache.has(path)) {
        void loadHeadings(path);
      }
      updateActivityUi();
      render();
    },
    updateHeadings(path, text) {
      fileHeadingsCache.set(path, extractHeadingsUpToH3(text));
      if (expandedHeadingFiles.has(path)) render();
    },
    setExpandedDirs(dirs) {
      expandedDirs.clear();
      for (const dir of restoreExpandedDirs(dirs)) expandedDirs.add(dir);
      updateCollapseAllButton();
    },
    recordActivity,
    isUpdating: (path) => fileActivity.isUpdating(path),
    setReviewState(state) {
      review = state;
      render();
    },
    runMenuAction(action, targetPath) {
      manage?.runMenuAction(action, targetPath);
    },
  };
}
