import type { FileTreeNode } from '../adapter.ts';
import {
  buildBookmarkTree,
  resolveBookmark,
  type Bookmark,
  type BookmarkFolder,
  type BookmarkResolution,
  type BookmarkTreeNode,
  type DeleteFolderMode,
} from '../bookmarks.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { getFileTreeIconName, iconSvg } from './icons.ts';

export interface BookmarksPaneState {
  open: boolean;
  height?: number;
  collapsedFolderIds?: string[];
}

export interface BookmarksPaneData {
  bookmarks: readonly Bookmark[];
  folders: readonly BookmarkFolder[];
  workspaceRoot: string;
  knownPaths: ReadonlySet<string>;
  /** Experimental: browse bookmarked workspace folders in place and drop files onto them. */
  pinnedMode?: boolean;
  fileTree?: readonly FileTreeNode[];
  activePath?: string;
}

export interface BookmarksPaneHost {
  openBookmark(bookmark: Bookmark, resolution: BookmarkResolution): void;
  createFolder(name: string, parentId?: string): void;
  renameBookmark(id: string, name: string): void;
  removeBookmark(id: string): void;
  renameFolder(id: string, name: string): void;
  deleteFolder(id: string, mode: DeleteFolderMode): void;
  moveBookmark(id: string, targetFolderId?: string): void;
  moveFolder(id: string, targetFolderId?: string): void;
  saveState?(state: BookmarksPaneState): void;
  confirmDeleteFolder?(folder: BookmarkFolder, hasChildren: boolean): Promise<DeleteFolderMode | null>;
  openFile?(relPath: string): void;
  openFileInNewTab?(relPath: string, headingSlug?: string | null): void;
  openDir?(dirPath: string): void;
  loadLazyDir?(dirPath: string): void;
  moveTreePaths?(paths: string[], targetDir: string, copy?: boolean): void;
  pinTreePaths?(paths: string[], targetFolderId?: string): void;
}

export interface BookmarksPaneController {
  readonly el: HTMLElement;
  setData(data: BookmarksPaneData): void;
  setState(state: Partial<BookmarksPaneState> | undefined): void;
  layout(available: number): void;
}

export const BOOKMARKS_MIN_HEIGHT = 60;
export const BOOKMARKS_TREE_MIN = 140;
export const BOOKMARKS_INDENT = 14;
const BOOKMARKS_KEY_STEP = 16;
const DRAG_MIME = 'application/x-sb-bookmark';
const TREE_DRAG_MIME = 'application/x-spec-browser-paths';

export function defaultBookmarksHeight(available: number, viewport: number = available): number {
  return clampBookmarksHeight(Math.round(viewport / 4), available);
}

export function clampBookmarksHeight(height: number, available: number): number {
  const max = Math.max(BOOKMARKS_MIN_HEIGHT, available - BOOKMARKS_TREE_MIN);
  return Math.round(Math.min(max, Math.max(BOOKMARKS_MIN_HEIGHT, height)));
}

export interface RenderBookmarkTreeOptions {
  workspaceRoot: string;
  knownPaths: ReadonlySet<string>;
  collapsedFolderIds?: ReadonlySet<string>;
  editing?: { kind: 'bookmark' | 'folder'; id: string; value: string } | null;
  newFolderParentId?: string | null;
  depth?: number;
  pinnedMode?: boolean;
  fileTree?: readonly FileTreeNode[];
  activePath?: string;
  expandedPinnedDirs?: ReadonlySet<string>;
}

function findTreeNode(nodes: readonly FileTreeNode[] | undefined, relPath: string): FileTreeNode | null {
  if (!nodes || !relPath) return null;
  for (const n of nodes) {
    if (n.path === relPath) return n;
    if (n.kind === 'dir' && n.children && relPath.startsWith(`${n.path}/`)) {
      const hit = findTreeNode(n.children, relPath);
      if (hit) return hit;
    }
  }
  return null;
}

function canDropTreePathsInto(targetDir: string, paths: readonly string[], copy = false): boolean {
  if (!paths.length) return false;
  return paths.every((p) => {
    if (!p || p === targetDir || targetDir.startsWith(`${p}/`)) return false;
    if (!copy) {
      const parent = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      if (parent === targetDir) return false;
    }
    return true;
  });
}

function renderWorkspaceChildren(
  nodes: readonly FileTreeNode[],
  opts: RenderBookmarkTreeOptions,
  bmId: string,
  depth: number
): string {
  const parts: string[] = [];
  const pad = 8 + depth * BOOKMARKS_INDENT;
  const visible = nodes.filter((n) => !n.hidden);
  if (visible.length === 0) {
    return `<li class="sb-bm-li"><div class="sb-bm-ws-empty" style="padding-left:${pad + 18}px">Empty folder</div></li>`;
  }
  for (const child of visible) {
    if (child.kind === 'dir') {
      const key = `${bmId}:${child.path}`;
      const isExpanded = opts.expandedPinnedDirs?.has(key) ?? false;
      const chevron = iconSvg(isExpanded ? 'chevron-down' : 'chevron-right', 14);
      const folderIcon = iconSvg(isExpanded ? 'folder-open' : 'folder', 14);
      const childrenHtml = isExpanded
        ? `<ul class="sb-bm-list sb-bm-ws-list" role="group">${renderWorkspaceChildren(child.children ?? [], opts, bmId, depth + 1)}</ul>`
        : '';
      parts.push(
        `<li class="sb-bm-li" role="treeitem" aria-expanded="${isExpanded}">` +
          `<div class="sb-bm-row sb-bm-ws-dir" data-bm-kind="ws-dir" data-ws-dir-path="${escapeHtml(child.path)}" data-pinned-key="${escapeHtml(key)}" draggable="true" title="${escapeHtml(child.path)}" style="padding-left:${pad}px">` +
          `<button type="button" class="sb-bm-open" data-bm-action="toggle-pinned-dir" data-pinned-key="${escapeHtml(key)}" data-ws-dir-path="${escapeHtml(child.path)}" aria-label="${isExpanded ? 'Collapse' : 'Expand'} ${escapeHtml(child.name)}">` +
          `<span class="sb-bm-chevron" aria-hidden="true">${chevron}</span>` +
          `<span class="sb-bm-icon" aria-hidden="true">${folderIcon}</span>` +
          `<span class="sb-bm-label">${escapeHtml(child.name)}</span>` +
          `</button>` +
          `</div>` +
          `${childrenHtml}` +
          `</li>`
      );
    } else {
      const isActive = Boolean(opts.activePath) && child.path === opts.activePath;
      const fileIcon = iconSvg(getFileTreeIconName(child.path), 13);
      parts.push(
        `<li class="sb-bm-li" role="treeitem">` +
          `<div class="sb-bm-row sb-bm-ws-file${isActive ? ' is-active' : ''}" data-bm-kind="ws-file" data-ws-file-path="${escapeHtml(child.path)}" draggable="true" title="${escapeHtml(child.path)}" style="padding-left:${pad}px">` +
          `<span class="sb-bm-spacer" aria-hidden="true"></span>` +
          `<button type="button" class="sb-bm-open" data-bm-action="open-ws-file" data-ws-file-path="${escapeHtml(child.path)}"${isActive ? ' aria-current="page"' : ''}>` +
          `<span class="sb-bm-icon" aria-hidden="true">${fileIcon}</span>` +
          `<span class="sb-bm-label">${escapeHtml(child.name)}</span>` +
          `</button>` +
          `</div>` +
          `</li>`
      );
    }
  }
  return parts.join('');
}

function renderInlineNewFolderRow(parentId: string | undefined, depth: number): string {
  const pad = 8 + depth * BOOKMARKS_INDENT;
  return `<li class="sb-bm-li sb-bm-new-folder-li"><div class="sb-bm-row sb-bm-folder is-editing" style="padding-left:${pad}px"><span class="sb-bm-chevron" aria-hidden="true">${iconSvg('chevron-right', 14)}</span><span class="sb-bm-icon" aria-hidden="true">${iconSvg('folder', 14)}</span><input type="text" class="sb-bm-inline-input" data-bm-new-folder-parent="${escapeHtml(parentId ?? '')}" placeholder="Folder name…" aria-label="New folder name" /></div></li>`;
}

function orderNodesAvailableFirst(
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

function renderNodes(nodes: readonly BookmarkTreeNode[], opts: RenderBookmarkTreeOptions, depth: number): string {
  const collapsed = opts.collapsedFolderIds;
  const parts: string[] = [];
  const ordered = orderNodesAvailableFirst(nodes, opts.workspaceRoot, opts.knownPaths);

  for (const node of ordered) {
    const pad = 8 + depth * BOOKMARKS_INDENT;
    if (node.kind === 'folder') {
      const folder = node.folder;
      const isCollapsed = collapsed?.has(folder.id) ?? false;
      const isEditing = opts.editing?.kind === 'folder' && opts.editing.id === folder.id;
      const chevron = iconSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 14);
      const folderIcon = iconSvg(isCollapsed ? 'folder' : 'folder-open', 14);

      const labelHtml = isEditing
        ? `<input type="text" class="sb-bm-inline-input" data-bm-edit-kind="folder" data-bm-edit-id="${escapeHtml(folder.id)}" value="${escapeHtml(opts.editing!.value)}" aria-label="Rename folder" />`
        : `<span class="sb-bm-label">${escapeHtml(folder.name)}</span>`;

      const actionsHtml = isEditing
        ? ''
        : `<span class="sb-bm-actions">` +
          `<button type="button" class="sb-bm-action-btn" data-bm-action="add-subfolder" data-folder-id="${escapeHtml(folder.id)}" title="New subfolder" aria-label="New subfolder">${iconSvg('plus', 12)}</button>` +
          `<button type="button" class="sb-bm-action-btn" data-bm-action="rename-folder" data-folder-id="${escapeHtml(folder.id)}" title="Rename folder" aria-label="Rename folder">${iconSvg('edit', 12)}</button>` +
          `<button type="button" class="sb-bm-action-btn" data-bm-action="delete-folder" data-folder-id="${escapeHtml(folder.id)}" title="Delete folder" aria-label="Delete folder">${iconSvg('trash', 12)}</button>` +
          `</span>`;

      let childrenHtml = '';
      if (!isCollapsed) {
        const subNew = opts.newFolderParentId === folder.id ? renderInlineNewFolderRow(folder.id, depth + 1) : '';
        const inner = renderNodes(node.children, opts, depth + 1);
        if (subNew || inner) {
          childrenHtml = `<ul class="sb-bm-list" role="group">${subNew}${inner}</ul>`;
        }
      }

      parts.push(
        `<li class="sb-bm-li" role="treeitem" aria-expanded="${!isCollapsed}">` +
          `<div class="sb-bm-row sb-bm-folder${isEditing ? ' is-editing' : ''}" data-bm-kind="folder" data-folder-id="${escapeHtml(folder.id)}" draggable="${isEditing ? 'false' : 'true'}" style="padding-left:${pad}px">` +
          `<button type="button" class="sb-bm-toggle" data-bm-action="toggle-folder" data-folder-id="${escapeHtml(folder.id)}" aria-label="${isCollapsed ? 'Expand' : 'Collapse'} ${escapeHtml(folder.name)}">` +
          `<span class="sb-bm-chevron" aria-hidden="true">${chevron}</span>` +
          `<span class="sb-bm-icon" aria-hidden="true">${folderIcon}</span>` +
          `</button>` +
          `${labelHtml}${actionsHtml}` +
          `</div>` +
          `${childrenHtml}` +
          `</li>`
      );
    } else {
      const bm = node.bookmark;
      const res = resolveBookmark(bm, opts.workspaceRoot, opts.knownPaths);
      const missing = res.status === 'missing';
      const isEditing = opts.editing?.kind === 'bookmark' && opts.editing.id === bm.id;

      if (opts.pinnedMode && bm.kind === 'dir' && res.status === 'ok') {
        const pinnedKey = `${bm.id}:${res.relPath}`;
        const isExpanded = opts.expandedPinnedDirs?.has(pinnedKey) ?? false;
        const chevron = iconSvg(isExpanded ? 'chevron-down' : 'chevron-right', 14);
        const folderIcon = iconSvg(isExpanded ? 'folder-open' : 'folder', 14);
        const titleAttr = ` title="${escapeHtml(res.relPath)}"`;
        const dirNode = findTreeNode(opts.fileTree, res.relPath);
        const childrenHtml = isExpanded
          ? `<ul class="sb-bm-list sb-bm-ws-list" role="group">${renderWorkspaceChildren(dirNode?.children ?? [], opts, bm.id, depth + 1)}</ul>`
          : '';
        const labelHtml = isEditing
          ? `<input type="text" class="sb-bm-inline-input" data-bm-edit-kind="bookmark" data-bm-edit-id="${escapeHtml(bm.id)}" value="${escapeHtml(opts.editing!.value)}" aria-label="Rename bookmark" />`
          : `<button type="button" class="sb-bm-open" data-bm-action="toggle-pinned-dir" data-pinned-key="${escapeHtml(pinnedKey)}" data-ws-dir-path="${escapeHtml(res.relPath)}"${titleAttr}>` +
            `<span class="sb-bm-chevron" aria-hidden="true">${chevron}</span>` +
            `<span class="sb-bm-icon" aria-hidden="true">${folderIcon}</span>` +
            `<span class="sb-bm-label">${escapeHtml(bm.label)}</span>` +
            `</button>`;
        const actionsHtml = isEditing
          ? ''
          : `<span class="sb-bm-actions">` +
            `<button type="button" class="sb-bm-action-btn" data-bm-action="rename-bookmark" data-bookmark-id="${escapeHtml(bm.id)}" title="Rename bookmark" aria-label="Rename bookmark">${iconSvg('edit', 12)}</button>` +
            `<button type="button" class="sb-bm-action-btn" data-bm-action="remove-bookmark" data-bookmark-id="${escapeHtml(bm.id)}" title="Remove bookmark" aria-label="Remove bookmark">${iconSvg('trash', 12)}</button>` +
            `</span>`;
        parts.push(
          `<li class="sb-bm-li" role="treeitem" aria-expanded="${isExpanded}">` +
            `<div class="sb-bm-row sb-bm-item sb-bm-pinned-dir${isEditing ? ' is-editing' : ''}" data-bm-kind="bookmark" data-bookmark-id="${escapeHtml(bm.id)}" data-ws-dir-path="${escapeHtml(res.relPath)}" data-pinned-key="${escapeHtml(pinnedKey)}" draggable="${isEditing ? 'false' : 'true'}"${titleAttr} style="padding-left:${pad}px">` +
            `${isEditing ? `<span class="sb-bm-chevron" aria-hidden="true">${chevron}</span><span class="sb-bm-icon" aria-hidden="true">${folderIcon}</span>` : ''}${labelHtml}${actionsHtml}` +
            `</div>` +
            `${childrenHtml}` +
            `</li>`
        );
        continue;
      }

      const iconHtml =
        bm.kind === 'dir'
          ? `<span class="sb-bm-icon" aria-hidden="true">${iconSvg('folder', 14)}</span>`
          : `<span class="sb-bm-icon" aria-hidden="true">${iconSvg(getFileTreeIconName(res.status === 'ok' ? res.relPath : bm.absPath), 14)}</span>`;

      const titleAttr = missing
        ? ' title="Not in this workspace"'
        : ` title="${escapeHtml(res.relPath + (bm.anchor?.headingSlug ? `#${bm.anchor.headingSlug}` : ''))}"`;

      const labelHtml = isEditing
        ? `<input type="text" class="sb-bm-inline-input" data-bm-edit-kind="bookmark" data-bm-edit-id="${escapeHtml(bm.id)}" value="${escapeHtml(opts.editing!.value)}" aria-label="Rename bookmark" />`
        : `<button type="button" class="sb-bm-open" data-bm-action="open-bookmark" data-bookmark-id="${escapeHtml(bm.id)}"${titleAttr}>${iconHtml}<span class="sb-bm-label">${escapeHtml(bm.label)}</span></button>`;

      const actionsHtml = isEditing
        ? ''
        : `<span class="sb-bm-actions">` +
          `<button type="button" class="sb-bm-action-btn" data-bm-action="rename-bookmark" data-bookmark-id="${escapeHtml(bm.id)}" title="Rename bookmark" aria-label="Rename bookmark">${iconSvg('edit', 12)}</button>` +
          `<button type="button" class="sb-bm-action-btn" data-bm-action="remove-bookmark" data-bookmark-id="${escapeHtml(bm.id)}" title="Remove bookmark" aria-label="Remove bookmark">${iconSvg('trash', 12)}</button>` +
          `</span>`;

      parts.push(
        `<li class="sb-bm-li" role="treeitem">` +
          `<div class="sb-bm-row sb-bm-item${missing ? ' is-missing' : ''}${isEditing ? ' is-editing' : ''}" data-bm-kind="bookmark" data-bookmark-id="${escapeHtml(bm.id)}" draggable="${isEditing ? 'false' : 'true'}"${titleAttr} style="padding-left:${pad}px">` +
          `<span class="sb-bm-spacer" aria-hidden="true"></span>` +
          `${isEditing ? iconHtml : ''}${labelHtml}${actionsHtml}` +
          `</div>` +
          `</li>`
      );
    }
  }

  return parts.join('');
}

/** Pure HTML renderer for a bookmark tree (folders + bookmarks). */
export function renderBookmarkTreeHtml(
  nodes: readonly BookmarkTreeNode[],
  opts: RenderBookmarkTreeOptions
): string {
  const depth = opts.depth ?? 0;
  const rootNew = opts.newFolderParentId === '' ? renderInlineNewFolderRow(undefined, depth) : '';
  const body = renderNodes(nodes, opts, depth);
  if (!rootNew && !body) {
    return '<div class="sb-fb-bookmarks-empty" role="status">No bookmarks yet.</div>';
  }
  return `<ul class="sb-bm-list" role="tree" aria-label="Bookmarks">${rootNew}${body}</ul>`;
}

export function createBookmarksPane(doc: Document, host: BookmarksPaneHost): BookmarksPaneController {
  const el = doc.createElement('section');
  el.className = 'sb-fb-bookmarks';
  el.setAttribute('aria-label', 'Bookmarks');
  el.innerHTML = `
    <div class="sb-fb-bookmarks-bar" role="separator" aria-orientation="horizontal" aria-label="Resize bookmarks" tabindex="0"></div>
    <div class="sb-fb-bookmarks-head">
      <button type="button" class="sb-fb-bookmarks-toggle" aria-expanded="false">
        <span class="sb-fb-bookmarks-chevron" aria-hidden="true">${iconSvg('chevron-right', 14)}</span>
        <span class="sb-fb-bookmarks-title">Bookmarks</span>
      </button>
      <button type="button" class="sb-fb-bookmarks-add" data-bm-action="new-folder" title="New bookmark folder" aria-label="New bookmark folder">${iconSvg('plus', 14)}</button>
    </div>
    <div class="sb-fb-bookmarks-confirm" hidden></div>
    <div class="sb-fb-bookmarks-body"></div>`;

  const barEl = el.querySelector('.sb-fb-bookmarks-bar') as HTMLElement;
  const toggleEl = el.querySelector('.sb-fb-bookmarks-toggle') as HTMLButtonElement;
  const chevronEl = el.querySelector('.sb-fb-bookmarks-chevron') as HTMLElement;
  const addBtn = el.querySelector('.sb-fb-bookmarks-add') as HTMLButtonElement;
  const confirmEl = el.querySelector('.sb-fb-bookmarks-confirm') as HTMLElement;
  const bodyEl = el.querySelector('.sb-fb-bookmarks-body') as HTMLElement;

  let open = false;
  let height: number | undefined;
  let available = 0;
  let collapsedFolderIds = new Set<string>();
  const expandedPinnedDirs = new Set<string>();
  let data: BookmarksPaneData = {
    bookmarks: [],
    folders: [],
    workspaceRoot: '',
    knownPaths: new Set<string>(),
  };
  let editing: { kind: 'bookmark' | 'folder'; id: string; value: string } | null = null;
  let newFolderParentId: string | null = null; // '' for root, folderId for subfolder, null for none
  let pendingDeleteFolderId: string | null = null;
  let dragPayload: { kind: 'bookmark' | 'folder'; id: string } | null = null;

  const viewportHeight = () => doc.defaultView?.innerHeight ?? available;

  function saveState() {
    host.saveState?.({
      open,
      height,
      collapsedFolderIds: Array.from(collapsedFolderIds),
    });
  }

  function applyHeight() {
    if (!open || available <= 0) {
      el.style.height = '';
      return;
    }
    const h = clampBookmarksHeight(height ?? defaultBookmarksHeight(available, viewportHeight()), available);
    el.style.height = `${h}px`;
    barEl.setAttribute('aria-valuenow', String(h));
  }

  function applyOpen() {
    el.classList.toggle('is-collapsed', !open);
    toggleEl.setAttribute('aria-expanded', String(open));
    chevronEl.innerHTML = iconSvg(open ? 'chevron-down' : 'chevron-right', 14);
    bodyEl.hidden = !open;
    barEl.hidden = !open;
    if (!open) confirmEl.hidden = true;
    applyHeight();
  }

  function folderHasChildren(folderId: string): boolean {
    return (
      data.bookmarks.some((b) => b.parentId === folderId) ||
      data.folders.some((f) => f.parentId === folderId)
    );
  }

  function renderTree() {
    const tree = buildBookmarkTree(data.folders, data.bookmarks);
    bodyEl.innerHTML = renderBookmarkTreeHtml(tree, {
      workspaceRoot: data.workspaceRoot,
      knownPaths: data.knownPaths,
      collapsedFolderIds,
      editing,
      newFolderParentId,
      pinnedMode: data.pinnedMode,
      fileTree: data.fileTree,
      activePath: data.activePath,
      expandedPinnedDirs,
    });
    const input = bodyEl.querySelector('.sb-bm-inline-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.select?.();
    }
  }

  function showInlineDeleteConfirm(folder: BookmarkFolder) {
    pendingDeleteFolderId = folder.id;
    confirmEl.hidden = false;
    confirmEl.innerHTML =
      `<div class="sb-bm-confirm" role="alertdialog" aria-label="Delete folder">` +
      `<span class="sb-bm-confirm-text">Delete "${escapeHtml(folder.name)}"?</span>` +
      `<div class="sb-bm-confirm-btns">` +
      `<button type="button" class="sb-bm-confirm-btn" data-bm-confirm="move-up">Move items up</button>` +
      `<button type="button" class="sb-bm-confirm-btn is-danger" data-bm-confirm="delete-all">Delete all</button>` +
      `<button type="button" class="sb-bm-confirm-btn" data-bm-confirm="cancel">Cancel</button>` +
      `</div></div>`;
  }

  function clearInlineDeleteConfirm() {
    pendingDeleteFolderId = null;
    confirmEl.hidden = true;
    confirmEl.innerHTML = '';
  }

  let isClosingInline = false;

  function commitInlineInput(input: HTMLInputElement) {
    if (isClosingInline || (!editing && newFolderParentId === null)) return;
    isClosingInline = true;
    try {
      const val = input.value.trim();
      if (input.hasAttribute('data-bm-new-folder-parent')) {
        const parentId = input.dataset.bmNewFolderParent || undefined;
        newFolderParentId = null;
        if (val) host.createFolder(val, parentId);
        renderTree();
        return;
      }
      const kind = input.dataset.bmEditKind as 'bookmark' | 'folder' | undefined;
      const id = input.dataset.bmEditId;
      const prev = editing;
      editing = null;
      if (val && kind && id && (!prev || val !== prev.value)) {
        if (kind === 'bookmark') host.renameBookmark(id, val);
        else host.renameFolder(id, val);
      }
      renderTree();
    } finally {
      isClosingInline = false;
    }
  }

  function cancelInlineInput() {
    if (isClosingInline || (!editing && newFolderParentId === null)) return;
    isClosingInline = true;
    try {
      editing = null;
      newFolderParentId = null;
      renderTree();
    } finally {
      isClosingInline = false;
    }
  }

  toggleEl.addEventListener('click', () => {
    open = !open;
    applyOpen();
    saveState();
  });

  addBtn.addEventListener('click', () => {
    if (!open) {
      open = true;
      applyOpen();
      saveState();
    }
    editing = null;
    newFolderParentId = '';
    renderTree();
  });

  confirmEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-bm-confirm]') as HTMLElement | null;
    if (!btn || !pendingDeleteFolderId) return;
    const choice = btn.dataset.bmConfirm;
    const folderId = pendingDeleteFolderId;
    clearInlineDeleteConfirm();
    if (choice === 'move-up' || choice === 'delete-all') {
      host.deleteFolder(folderId, choice);
    }
  });

  bodyEl.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;
    const actionEl = target.closest('[data-bm-action]') as HTMLElement | null;
    if (!actionEl) return;
    const action = actionEl.dataset.bmAction;

    if (action === 'toggle-folder') {
      const folderId = actionEl.dataset.folderId;
      if (!folderId) return;
      if (collapsedFolderIds.has(folderId)) collapsedFolderIds.delete(folderId);
      else collapsedFolderIds.add(folderId);
      renderTree();
      saveState();
      return;
    }

    if (action === 'toggle-pinned-dir') {
      const key = actionEl.dataset.pinnedKey;
      const dirPath = actionEl.dataset.wsDirPath;
      if (!key || !dirPath) return;
      if (expandedPinnedDirs.has(key)) {
        expandedPinnedDirs.delete(key);
      } else {
        expandedPinnedDirs.add(key);
        const dirNode = findTreeNode(data.fileTree, dirPath);
        if (dirNode?.lazy) host.loadLazyDir?.(dirPath);
      }
      renderTree();
      host.openDir?.(dirPath);
      return;
    }

    if (action === 'open-ws-file') {
      const filePath = actionEl.dataset.wsFilePath;
      if (filePath) host.openFile?.(filePath);
      return;
    }

    if (action === 'open-bookmark') {
      const id = actionEl.dataset.bookmarkId;
      const bm = data.bookmarks.find((b) => b.id === id);
      if (!bm) return;
      const res = resolveBookmark(bm, data.workspaceRoot, data.knownPaths);
      host.openBookmark(bm, res);
      return;
    }

    if (action === 'add-subfolder') {
      const folderId = actionEl.dataset.folderId;
      if (!folderId) return;
      collapsedFolderIds.delete(folderId);
      editing = null;
      newFolderParentId = folderId;
      renderTree();
      return;
    }

    if (action === 'rename-bookmark') {
      const id = actionEl.dataset.bookmarkId;
      const bm = data.bookmarks.find((b) => b.id === id);
      if (!bm) return;
      newFolderParentId = null;
      editing = { kind: 'bookmark', id: bm.id, value: bm.label };
      renderTree();
      return;
    }

    if (action === 'remove-bookmark') {
      const id = actionEl.dataset.bookmarkId;
      if (id) host.removeBookmark(id);
      return;
    }

    if (action === 'rename-folder') {
      const id = actionEl.dataset.folderId;
      const folder = data.folders.find((f) => f.id === id);
      if (!folder) return;
      newFolderParentId = null;
      editing = { kind: 'folder', id: folder.id, value: folder.name };
      renderTree();
      return;
    }

    if (action === 'delete-folder') {
      const id = actionEl.dataset.folderId;
      const folder = data.folders.find((f) => f.id === id);
      if (!folder) return;
      const hasChildren = folderHasChildren(folder.id);
      if (host.confirmDeleteFolder) {
        const mode = await host.confirmDeleteFolder(folder, hasChildren);
        if (mode) host.deleteFolder(folder.id, mode);
      } else if (!hasChildren) {
        host.deleteFolder(folder.id, 'move-up');
      } else {
        showInlineDeleteConfirm(folder);
      }
    }
  });

  bodyEl.addEventListener('mousedown', (e) => {
    if (e.button !== 1) return;
    const actionEl = (e.target as HTMLElement | null)?.closest('[data-bm-action]') as HTMLElement | null;
    const action = actionEl?.dataset.bmAction;
    if (action === 'open-ws-file' || action === 'open-bookmark') {
      e.preventDefault();
    }
  });

  bodyEl.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const actionEl = (e.target as HTMLElement | null)?.closest('[data-bm-action]') as HTMLElement | null;
    if (!actionEl) return;
    const action = actionEl.dataset.bmAction;
    if (action === 'open-ws-file') {
      const filePath = actionEl.dataset.wsFilePath;
      if (!filePath) return;
      e.preventDefault();
      e.stopPropagation();
      if (host.openFileInNewTab) host.openFileInNewTab(filePath, null);
      else host.openFile?.(filePath);
      return;
    }
    if (action === 'open-bookmark') {
      const id = actionEl.dataset.bookmarkId;
      const bm = data.bookmarks.find((b) => b.id === id);
      if (!bm || bm.kind === 'dir') return;
      const res = resolveBookmark(bm, data.workspaceRoot, data.knownPaths);
      if (res.status === 'missing') return;
      e.preventDefault();
      e.stopPropagation();
      if (host.openFileInNewTab) host.openFileInNewTab(res.relPath, bm.anchor?.headingSlug ?? null);
      else host.openBookmark(bm, res);
    }
  });

  bodyEl.addEventListener('keydown', (e) => {
    const input = (e.target as HTMLElement).closest('.sb-bm-inline-input') as HTMLInputElement | null;
    if (!input) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitInlineInput(input);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelInlineInput();
    }
  });

  bodyEl.addEventListener('focusout', (e) => {
    const input = (e.target as HTMLElement).closest('.sb-bm-inline-input') as HTMLInputElement | null;
    if (!input) return;
    commitInlineInput(input);
  });

  // HTML5 Drag and Drop
  let wsDragPaths: string[] | null = null;

  function clearDragHighlights() {
    bodyEl.classList.remove('is-drag-over');
    bodyEl.querySelectorAll('.is-drag-over').forEach((n) => n.classList.remove('is-drag-over'));
  }

  function readDragPayload(ev: DragEvent): { kind: 'bookmark' | 'folder'; id: string } | null {
    if (dragPayload) return dragPayload;
    const raw = ev.dataTransfer?.getData(DRAG_MIME);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if ((parsed.kind === 'bookmark' || parsed.kind === 'folder') && typeof parsed.id === 'string') {
        return parsed;
      }
    } catch {
      // ignore malformed drag data
    }
    return null;
  }

  function hasTreeDrag(ev: DragEvent): boolean {
    if (wsDragPaths) return true;
    const types = ev.dataTransfer?.types;
    return Boolean(types && Array.from(types).includes(TREE_DRAG_MIME));
  }

  function readTreeDragPaths(ev: DragEvent): string[] | null {
    if (wsDragPaths) return wsDragPaths;
    const raw = ev.dataTransfer?.getData(TREE_DRAG_MIME);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      // ignore malformed drag data
    }
    return null;
  }

  bodyEl.addEventListener('dragstart', (e) => {
    const ev = e as DragEvent;
    const row = (ev.target as HTMLElement).closest('.sb-bm-row[draggable="true"]') as HTMLElement | null;
    if (!row) return;
    const kind = row.dataset.bmKind as 'bookmark' | 'folder' | 'ws-file' | 'ws-dir' | undefined;
    if (kind === 'ws-file' || kind === 'ws-dir') {
      const path = kind === 'ws-file' ? row.dataset.wsFilePath : row.dataset.wsDirPath;
      if (!path) return;
      wsDragPaths = [path];
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'copyMove';
        ev.dataTransfer.setData(TREE_DRAG_MIME, JSON.stringify(wsDragPaths));
        ev.dataTransfer.setData('text/plain', path);
      }
      return;
    }
    const id = kind === 'folder' ? row.dataset.folderId : row.dataset.bookmarkId;
    if (!kind || !id) return;
    dragPayload = { kind, id };
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData(DRAG_MIME, JSON.stringify(dragPayload));
      ev.dataTransfer.setData('text/plain', id);
    }
  });

  bodyEl.addEventListener('dragover', (e) => {
    const ev = e as DragEvent;
    const payload = readDragPayload(ev);
    if (payload) {
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
      clearDragHighlights();
      const folderRow = (ev.target as HTMLElement).closest('.sb-bm-folder') as HTMLElement | null;
      if (folderRow) {
        if (payload.kind === 'folder' && folderRow.dataset.folderId === payload.id) return;
        folderRow.classList.add('is-drag-over');
      } else {
        bodyEl.classList.add('is-drag-over');
      }
      return;
    }
    if (!data.pinnedMode || !hasTreeDrag(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = ev.altKey ? 'copy' : 'move';
    clearDragHighlights();
    const wsDirRow = (ev.target as HTMLElement).closest('[data-ws-dir-path]') as HTMLElement | null;
    if (wsDirRow) {
      wsDirRow.classList.add('is-drag-over');
      return;
    }
    const folderRow = (ev.target as HTMLElement).closest('.sb-bm-folder') as HTMLElement | null;
    if (folderRow) {
      folderRow.classList.add('is-drag-over');
    } else {
      bodyEl.classList.add('is-drag-over');
    }
  });

  bodyEl.addEventListener('dragleave', (e) => {
    const ev = e as DragEvent;
    const row = (ev.target as HTMLElement).closest('.sb-bm-row') as HTMLElement | null;
    if (row) row.classList.remove('is-drag-over');
  });

  bodyEl.addEventListener('drop', (e) => {
    const ev = e as DragEvent;
    const payload = readDragPayload(ev);
    if (payload) {
      clearDragHighlights();
      dragPayload = null;
      ev.preventDefault();
      const folderRow = (ev.target as HTMLElement).closest('.sb-bm-folder') as HTMLElement | null;
      const targetFolderId = folderRow?.dataset.folderId || undefined;
      if (payload.kind === 'folder' && targetFolderId === payload.id) return;
      if (payload.kind === 'bookmark') host.moveBookmark(payload.id, targetFolderId);
      else host.moveFolder(payload.id, targetFolderId);
      return;
    }
    if (!data.pinnedMode) return;
    const paths = readTreeDragPaths(ev);
    clearDragHighlights();
    wsDragPaths = null;
    if (!paths || paths.length === 0) return;
    ev.preventDefault();
    const wsDirRow = (ev.target as HTMLElement).closest('[data-ws-dir-path]') as HTMLElement | null;
    if (wsDirRow && wsDirRow.dataset.wsDirPath) {
      const targetDir = wsDirRow.dataset.wsDirPath;
      const copying = ev.altKey;
      if (canDropTreePathsInto(targetDir, paths, copying)) {
        host.moveTreePaths?.(paths, targetDir, copying);
      }
      return;
    }
    const folderRow = (ev.target as HTMLElement).closest('.sb-bm-folder') as HTMLElement | null;
    host.pinTreePaths?.(paths, folderRow?.dataset.folderId || undefined);
  });

  bodyEl.addEventListener('dragend', () => {
    clearDragHighlights();
    dragPayload = null;
    wsDragPaths = null;
  });

  // Resize handle (matches outlinePane.ts)
  function setHeight(next: number) {
    height = clampBookmarksHeight(next, available);
    applyHeight();
  }

  barEl.addEventListener('pointerdown', (e) => {
    const ev = e as PointerEvent;
    if (ev.button !== 0 || available <= 0) return;
    ev.preventDefault();
    const startY = ev.clientY;
    const startH = el.getBoundingClientRect().height;
    barEl.setPointerCapture?.(ev.pointerId);
    el.classList.add('is-resizing');
    const move = (m: Event) => setHeight(startH + (startY - (m as PointerEvent).clientY));
    const up = () => {
      barEl.removeEventListener('pointermove', move);
      barEl.removeEventListener('pointerup', up);
      barEl.removeEventListener('pointercancel', up);
      el.classList.remove('is-resizing');
      saveState();
    };
    barEl.addEventListener('pointermove', move);
    barEl.addEventListener('pointerup', up);
    barEl.addEventListener('pointercancel', up);
  });

  barEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const cur = height ?? defaultBookmarksHeight(available, viewportHeight());
    setHeight(cur + (e.key === 'ArrowUp' ? BOOKMARKS_KEY_STEP : -BOOKMARKS_KEY_STEP));
    saveState();
  });

  applyOpen();
  renderTree();

  return {
    el,
    setData(next) {
      data = next;
      renderTree();
    },
    setState(state) {
      if (typeof state?.open === 'boolean') open = state.open;
      if (typeof state?.height === 'number' && Number.isFinite(state.height)) height = state.height;
      if (Array.isArray(state?.collapsedFolderIds)) {
        collapsedFolderIds = new Set(state.collapsedFolderIds);
      }
      applyOpen();
      renderTree();
    },
    layout(room) {
      available = room;
      applyHeight();
    },
  };
}
