import {
  buildBookmarkTree,
  opensAsSpecs,
  resolveBookmark,
  type Bookmark,
  type BookmarkFolder,
  type BookmarkResolution,
  type BookmarkTreeNode,
} from '../bookmarks.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { ALL_SPECS } from '../specView.ts';
import { getFileTreeIconName, getFileTreeIconTone, iconSvg } from './icons.ts';
import { bindStoryMap, changedSpecsHtml, specFactsText, storyMapHtml, type StoryMapData } from './storyMap.ts';

export interface HomePageHost {
  onOpenBookmark(bookmark: Bookmark, resolution: BookmarkResolution): void;
  onOpenFile(relPath: string, heading?: string | null): void;
  onOpenHistory?(): void;
  onOpenBoard?(scope: string): void;
  /** `query` is what was already typed into the Home search box. */
  onOpenSearch?(query?: string): void;
  onSearchFolder?(path: string): void;
  /** The folder columns, for a workspace without specs. `shown` false: remove them. */
  columns?(shown: boolean): HTMLElement | null;
  onRenameBookmark?(id: string, name: string): void;
  onRemoveBookmark?(id: string): void;
  onMoveBookmark?(id: string, targetFolderId?: string): void;
  onMoveFolder?(id: string, targetFolderId?: string): void;
}

export interface HomePageData {
  bookmarks: readonly Bookmark[];
  folders: readonly BookmarkFolder[];
  recentFiles: readonly string[];
  editedPaths?: ReadonlySet<string>;
  /** Name of the project. */
  title?: string;
  workspaceRoot: string;
  knownPaths: ReadonlySet<string>;
  hintText?: string;
  /** The specs of the workspace. Without items, Home shows no map and no link to the board. */
  map?: StoryMapData | null;
  /** The specs were read and there are none: Home shows the folders. */
  noSpecs?: boolean;
}

export interface HomePageRenderOptions {
  collapsedFolderIds?: ReadonlySet<string>;
  showBookmarkActions?: boolean;
  showFolderSearch?: boolean;
  showOpenHistory?: boolean;
  /** All rows of the story map. */
  showAllRows?: boolean;
}

/** Next to the story map, the list of recent files is short. */
const MAX_RECENT_BY_MAP = 8;

const HOME_DRAG_MIME = 'application/x-sb-bookmark';

function bookmarkIconHtml(bm: Bookmark, size = 15): string {
  if (opensAsSpecs(bm)) {
    return `<span class="sb-home-item-icon" aria-hidden="true">${iconSvg('blocks', size)}</span>`;
  }
  if (bm.kind === 'dir') {
    return `<span class="sb-home-item-icon" aria-hidden="true">${iconSvg('folder', size)}</span>`;
  }
  return `<span class="sb-home-item-icon sb-bm-item-icon" aria-hidden="true">${iconSvg('bookmark', size)}</span>`;
}

function orderHomeNodesAvailableFirst(
  nodes: readonly BookmarkTreeNode[],
  workspaceRoot: string,
  knownPaths: ReadonlySet<string>
): BookmarkTreeNode[] {
  const available: BookmarkTreeNode[] = [];
  const missing: BookmarkTreeNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'folder') {
      available.push(node);
    } else if (resolveBookmark(node.bookmark, workspaceRoot, knownPaths).status === 'missing') {
      missing.push(node);
    } else {
      available.push(node);
    }
  }
  return [...available, ...missing];
}

function bookmarkDetailText(bm: Bookmark, res: BookmarkResolution): string {
  if (res.status === 'missing') return 'Not in this workspace';
  return bm.anchor?.headingSlug ? `${res.relPath}#${bm.anchor.headingSlug}` : res.relPath;
}

function renderHomeTreeNodes(
  nodes: readonly BookmarkTreeNode[],
  data: HomePageData,
  opts: HomePageRenderOptions,
  depth: number
): string {
  const collapsed = opts.collapsedFolderIds;
  const parts: string[] = [];
  const ordered = orderHomeNodesAvailableFirst(nodes, data.workspaceRoot, data.knownPaths);

  for (const node of ordered) {
    const pad = 8 + depth * 16;
    if (node.kind === 'folder') {
      const folder = node.folder;
      const isCollapsed = collapsed?.has(folder.id) ?? false;
      const chevron = iconSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 14);
      const folderIcon = iconSvg(isCollapsed ? 'folder' : 'folder-open', 15);
      const children = !isCollapsed && node.children.length > 0
        ? `<ul class="sb-home-tree-list" role="group">${renderHomeTreeNodes(node.children, data, opts, depth + 1)}</ul>`
        : '';

      parts.push(
        `<li class="sb-home-tree-li" role="treeitem" aria-expanded="${!isCollapsed}">` +
          `<button type="button" class="sb-home-tree-row sb-home-tree-folder" data-home-action="toggle-folder" data-bm-kind="folder" data-folder-id="${escapeHtml(folder.id)}" draggable="true" style="padding-left:${pad}px">` +
          `<span class="sb-home-chevron" aria-hidden="true">${chevron}</span>` +
          `<span class="sb-home-item-icon" aria-hidden="true">${folderIcon}</span>` +
          `<span class="sb-home-row-label sb-truncate">${escapeHtml(folder.name)}</span>` +
          `</button>` +
          `${children}` +
          `</li>`
      );
    } else {
      const bm = node.bookmark;
      const res = resolveBookmark(bm, data.workspaceRoot, data.knownPaths);
      const missing = res.status === 'missing';
      const detail = bookmarkDetailText(bm, res);
      const titleAttr = missing ? ' title="Not in this workspace"' : ` title="${escapeHtml(detail)}"`;
      const searchBtn = opts.showFolderSearch && bm.kind === 'dir' && res.status === 'ok'
        ? `<button type="button" class="sb-bm-action-btn sb-icon-btn is-sm" data-home-action="search-folder" data-folder-path="${escapeHtml(res.relPath)}" title="Search in this folder" aria-label="Search in ${escapeHtml(bm.label)}">${iconSvg('search', 12)}</button>`
        : '';
      const removeBtn = opts.showBookmarkActions
        ? `<button type="button" class="sb-bm-action-btn sb-icon-btn is-sm" data-home-action="remove-bookmark" data-bookmark-id="${escapeHtml(bm.id)}" title="Remove bookmark" aria-label="Remove bookmark">${iconSvg('trash', 12)}</button>`
        : '';
      const actions = searchBtn || removeBtn ? `<span class="sb-home-row-actions">${searchBtn}${removeBtn}</span>` : '';

      parts.push(
        `<li class="sb-home-tree-li" role="treeitem">` +
          `<div class="sb-home-tree-row sb-home-tree-bookmark${missing ? ' is-missing' : ''}" data-bm-kind="bookmark" data-bookmark-id="${escapeHtml(bm.id)}" draggable="true"${titleAttr} style="padding-left:${pad}px">` +
          `<button type="button" class="sb-home-tree-open" data-home-action="open-bookmark" data-bookmark-id="${escapeHtml(bm.id)}"${titleAttr}>` +
          `<span class="sb-home-spacer" aria-hidden="true"></span>` +
          `${bookmarkIconHtml(bm)}` +
          `<span class="sb-home-row-label sb-truncate">${escapeHtml(bm.label)}</span>` +
          (opensAsSpecs(bm) ? '<span class="sb-bm-tag">Specs</span>' : '') +
          `<span class="sb-home-row-detail sb-truncate">${escapeHtml(detail)}</span>` +
          `</button>` +
          `${actions}` +
          `</div>` +
          `</li>`
      );
    }
  }

  return parts.join('');
}

/** Pure, XSS-safe HTML renderer for the Home page. */
export function renderHomePageHtml(data: HomePageData, opts: HomePageRenderOptions = {}): string {
  const map = data.map?.specs.items.size ? data.map : null;
  const recentFiles = data.recentFiles
    .filter((p) => data.knownPaths.size === 0 || data.knownPaths.has(p))
    .slice(0, map ? MAX_RECENT_BY_MAP : undefined);

  const tree = buildBookmarkTree(data.folders, data.bookmarks);

  const headerHtml =
    `<header class="sb-home-header">` +
    `<h1 class="sb-home-title">${escapeHtml(data.title || 'Ultimate Spec Explorer')}</h1>` +
    `<p class="sb-home-hint">${escapeHtml(map ? specFactsText(map.specs) : data.hintText ?? '')}</p>` +
    `<div class="sb-home-search">` +
    `<span class="sb-home-search-icon" aria-hidden="true">${iconSvg('search', 16)}</span>` +
    `<input type="text" class="sb-home-search-input" data-home-search placeholder="Search folders, files, bookmarks, or text…" aria-label="Search folders, files, bookmarks, or text" autocomplete="off" />` +
    `</div>` +
    `</header>`;

  const bookmarksBody = tree.length === 0
    ? '<p class="sb-home-empty">No bookmarks yet. Click the bookmark icon in the address bar to bookmark any file or heading.</p>'
    : `<ul class="sb-home-tree-list" role="tree" aria-label="Bookmarks">${renderHomeTreeNodes(tree, data, opts, 0)}</ul>`;

  const bookmarksHtml =
    `<section class="sb-home-section sb-home-bookmarks-section" aria-label="Bookmarks">` +
    `<div class="sb-home-section-head">` +
    `<h2 class="sb-home-section-title">Bookmarks</h2>` +
    `</div>` +
    `${bookmarksBody}` +
    `</section>`;

  const recentFilesHtml = recentFiles.length === 0
    ? ''
    : `<section class="sb-home-section" aria-label="Recent files">` +
      `<div class="sb-home-section-head">` +
      `<h2 class="sb-home-section-title">Recent files</h2>` +
      (opts.showOpenHistory
        ? `<button type="button" class="sb-home-section-action" data-home-action="open-history" title="Full History (Alt+H)">Full history</button>`
        : '') +
      `</div>` +
      `<ul class="sb-home-list">` +
      recentFiles
        .map((relPath) => {
          const base = relPath.split('/').pop() ?? relPath;
          const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
          const editedBadge = data.editedPaths?.has(relPath)
            ? `<span class="sb-home-edited-badge">Edited</span>`
            : '';
          return (
            `<li><button type="button" class="sb-home-file-row" data-home-action="open-file" data-rel-path="${escapeHtml(relPath)}" title="${escapeHtml(relPath)}">` +
            `<span class="sb-home-item-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(relPath)}" aria-hidden="true">${iconSvg(getFileTreeIconName(relPath), 15)}</span>` +
            `<span class="sb-home-row-label sb-truncate">${escapeHtml(base)}</span>` +
            editedBadge +
            (dir ? `<span class="sb-home-row-detail sb-truncate">${escapeHtml(dir)}</span>` : '') +
            `</button></li>`
          );
        })
        .join('') +
      `</ul></section>`;

  // With a map, an empty list of bookmarks would only take room from the lists that have something.
  const lists = map
    ? `<div class="sb-home-lists">${recentFilesHtml}${changedSpecsHtml(map)}${tree.length > 0 ? bookmarksHtml : ''}</div>`
    : bookmarksHtml + recentFilesHtml;
  const columnsHtml = data.noSpecs && !map ? '<div class="sb-home-columns"></div>' : '';
  return `<div class="sb-home">${headerHtml}${columnsHtml}${map ? storyMapHtml(map, opts.showAllRows) : ''}${lists}</div>`;
}

let mapWasShown = false;

export function mountHomePage(
  container: HTMLElement,
  initialData: HomePageData,
  host: HomePageHost
): { update(data: HomePageData): void; destroy(): void } {
  let currentData = initialData;
  const collapsedFolderIds = new Set<string>();

  let showAllRows = false;
  let shownHtml = '';

  /** The same button or box after the page is drawn again. */
  const focusId = (el: HTMLElement): string => {
    const { homeAction, homeSearch, key, scope, relPath, bookmarkId, folderId } = el.dataset;
    return JSON.stringify([homeAction, homeSearch, key, scope, relPath, bookmarkId, folderId]);
  };

  /**
   * Draws the page around the folder columns: the columns are not taken out, so they keep their
   * scroll places and a typed name.
   */
  function draw(html: string): void {
    const home = container.querySelector<HTMLElement>('.sb-home');
    const kept = home?.querySelector<HTMLElement>(':scope > .sb-home-columns');
    const template = container.ownerDocument.createElement('template');
    template.innerHTML = html;
    const next = template.content?.firstElementChild;
    const slot = next?.querySelector(':scope > .sb-home-columns');
    if (!home || !kept || !next || !slot) {
      container.innerHTML = html;
      return;
    }
    const children = Array.from(next.children);
    const at = children.indexOf(slot);
    for (const child of Array.from(home.children)) if (child !== kept) child.remove();
    kept.before(...children.slice(0, at));
    kept.after(...children.slice(at + 1));
  }

  function placeColumns(): void {
    const slot = shownHtml.includes('class="sb-home-columns"') ? container.querySelector('.sb-home-columns') : null;
    const el = host.columns?.(Boolean(slot));
    if (slot && el && el.parentElement !== slot) slot.replaceChildren(el);
  }

  function render() {
    const html = renderHomePageHtml(currentData, {
      collapsedFolderIds,
      showAllRows,
      showBookmarkActions: Boolean(host.onRemoveBookmark),
      showFolderSearch: Boolean(host.onSearchFolder),
      showOpenHistory: Boolean(host.onOpenHistory),
    });
    // Most updates change nothing here.
    if (html === shownHtml) return placeColumns();
    shownHtml = html;
    const active = container.ownerDocument?.activeElement as HTMLElement | null | undefined;
    const focused = active && container.contains(active) ? focusId(active) : null;
    draw(html);
    placeColumns();
    if (focused && !container.contains(container.ownerDocument.activeElement)) {
      const again = [...container.querySelectorAll<HTMLElement>('[data-home-action], [data-home-search]')].find((el) => focusId(el) === focused);
      if (again?.classList.contains('sb-home-sheet')) {
        container.querySelector('.sb-home-sheet[tabindex="0"]')?.setAttribute('tabindex', '-1');
        again.tabIndex = 0;
      }
      again?.focus({ preventScroll: true });
    }
    // The sheets come in once. After that, Home opens without motion.
    if (!mapWasShown && currentData.map?.specs.items.size) {
      mapWasShown = true;
      container.querySelector('.sb-home-map')?.classList.add('is-entering');
    }
  }

  function onClick(e: Event) {
    const target = e.target as HTMLElement;
    const actionEl = target.closest('[data-home-action]') as HTMLElement | null;
    if (!actionEl) return;
    const action = actionEl.dataset.homeAction;

    if (action === 'open-board') {
      host.onOpenBoard?.(actionEl.dataset.scope ?? ALL_SPECS);
      return;
    }

    if (action === 'open-spec') {
      const item = currentData.map?.specs.items.get(actionEl.dataset.key ?? '');
      if (!item) return;
      // A folder without its own file, or a file that was just deleted: only the board can show it.
      if (!item.path || currentData.map?.changes.get(item.path)?.kind === 'deleted') host.onOpenBoard?.(ALL_SPECS);
      else host.onOpenFile(item.path, item.heading);
      return;
    }

    if (action === 'toggle-pin') {
      currentData.map?.togglePin?.(actionEl.dataset.key ?? '');
      return;
    }

    if (action === 'toggle-rows') {
      showAllRows = !showAllRows;
      render();
      return;
    }

    if (action === 'toggle-folder') {
      const folderId = actionEl.dataset.folderId;
      if (!folderId) return;
      if (collapsedFolderIds.has(folderId)) collapsedFolderIds.delete(folderId);
      else collapsedFolderIds.add(folderId);
      render();
      return;
    }

    if (action === 'open-bookmark') {
      const id = actionEl.dataset.bookmarkId;
      const bm = currentData.bookmarks.find((b) => b.id === id);
      if (!bm) return;
      const res = resolveBookmark(bm, currentData.workspaceRoot, currentData.knownPaths);
      host.onOpenBookmark(bm, res);
      return;
    }

    if (action === 'search-folder') {
      host.onSearchFolder?.(actionEl.dataset.folderPath ?? '');
      return;
    }

    if (action === 'remove-bookmark') {
      const id = actionEl.dataset.bookmarkId;
      if (id) host.onRemoveBookmark?.(id);
      return;
    }

    if (action === 'open-file') {
      const relPath = actionEl.dataset.relPath;
      if (relPath) host.onOpenFile(relPath);
      return;
    }

    if (action === 'open-history') {
      host.onOpenHistory?.();
    }
  }

  let dragPayload: { kind: 'bookmark' | 'folder'; id: string } | null = null;

  function clearDragHighlights() {
    container.querySelectorAll('.is-drag-over').forEach((n) => n.classList.remove('is-drag-over'));
  }

  function readDragPayload(ev: DragEvent): { kind: 'bookmark' | 'folder'; id: string } | null {
    if (dragPayload) return dragPayload;
    const raw = ev.dataTransfer?.getData(HOME_DRAG_MIME);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if ((parsed.kind === 'bookmark' || parsed.kind === 'folder') && typeof parsed.id === 'string') {
        return parsed;
      }
    } catch {
      // ignore malformed drag payload
    }
    return null;
  }

  function onDragStart(e: Event) {
    const ev = e as DragEvent;
    const row = (ev.target as HTMLElement).closest('.sb-home-tree-row[draggable="true"]') as HTMLElement | null;
    if (!row) return;
    const kind = row.dataset.bmKind as 'bookmark' | 'folder' | undefined;
    const id = kind === 'folder' ? row.dataset.folderId : row.dataset.bookmarkId;
    if (!kind || !id) return;
    dragPayload = { kind, id };
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData(HOME_DRAG_MIME, JSON.stringify(dragPayload));
      ev.dataTransfer.setData('text/plain', id);
    }
  }

  function onDragOver(e: Event) {
    const ev = e as DragEvent;
    const section = (ev.target as HTMLElement).closest('.sb-home-bookmarks-section') as HTMLElement | null;
    if (!section) return;
    const payload = readDragPayload(ev);
    if (!payload) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    clearDragHighlights();
    const folderRow = (ev.target as HTMLElement).closest('.sb-home-tree-folder') as HTMLElement | null;
    if (folderRow) {
      if (payload.kind === 'folder' && folderRow.dataset.folderId === payload.id) return;
      folderRow.classList.add('is-drag-over');
    } else {
      section.classList.add('is-drag-over');
    }
  }

  function onDragLeave(e: Event) {
    const ev = e as DragEvent;
    const folderRow = (ev.target as HTMLElement).closest('.sb-home-tree-folder') as HTMLElement | null;
    if (folderRow) folderRow.classList.remove('is-drag-over');
  }

  function onDrop(e: Event) {
    const ev = e as DragEvent;
    const section = (ev.target as HTMLElement).closest('.sb-home-bookmarks-section') as HTMLElement | null;
    const payload = readDragPayload(ev);
    clearDragHighlights();
    dragPayload = null;
    if (!section || !payload) return;
    ev.preventDefault();
    const folderRow = (ev.target as HTMLElement).closest('.sb-home-tree-folder') as HTMLElement | null;
    const targetFolderId = folderRow?.dataset.folderId || undefined;
    if (payload.kind === 'folder' && targetFolderId === payload.id) return;
    if (payload.kind === 'bookmark') host.onMoveBookmark?.(payload.id, targetFolderId);
    else host.onMoveFolder?.(payload.id, targetFolderId);
  }

  function onDragEnd() {
    clearDragHighlights();
    dragPayload = null;
  }

  // Opens Search on click, typing or Enter; focus alone does not, so Tab can move past the box.
  function onSearchTrigger(e: Event) {
    if (!host.onOpenSearch) return;
    const input = (e.target as HTMLElement | null)?.closest('[data-home-search]') as HTMLInputElement | null;
    if (!input) return;
    if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Enter') return;
    // Wait for an IME composition to finish, so the typed text is complete.
    if ((e as InputEvent).isComposing) return;
    host.onOpenSearch(input.value || undefined);
  }

  const searchTriggers = ['click', 'input', 'compositionend', 'keydown'] as const;

  container.addEventListener('click', onClick);
  for (const type of searchTriggers) container.addEventListener(type, onSearchTrigger);
  container.addEventListener('dragstart', onDragStart);
  container.addEventListener('dragover', onDragOver);
  container.addEventListener('dragleave', onDragLeave);
  container.addEventListener('drop', onDrop);
  container.addEventListener('dragend', onDragEnd);
  const unbindMap = bindStoryMap(container, (key) => currentData.map?.specs.items.get(key)?.title ?? '');
  render();

  return {
    update(nextData) {
      currentData = nextData;
      render();
    },
    destroy() {
      host.columns?.(false);
      unbindMap();
      container.removeEventListener('click', onClick);
      for (const type of searchTriggers) container.removeEventListener(type, onSearchTrigger);
      container.removeEventListener('dragstart', onDragStart);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('dragleave', onDragLeave);
      container.removeEventListener('drop', onDrop);
      container.removeEventListener('dragend', onDragEnd);
      container.innerHTML = '';
    },
  };
}
