/** Where inside a file a bookmark points. All parts optional: no anchor means the top of the file. */
export interface BookmarkAnchor {
  headingSlug?: string;
  /** Position among the document's blocks; fallback when `textHint` no longer matches. */
  blockIndex?: number;
  /** Start of the block's text, used to find the block again after edits. */
  textHint?: string;
}

export interface Bookmark {
  id: string;
  /** Full path: host root + '/' + workspace-relative path. Normalised to forward slashes, no trailing slash. */
  absPath: string;
  kind: 'file' | 'dir';
  anchor?: BookmarkAnchor;
  /** A folder bookmark that opens the folder as specs. Only the value true counts. */
  specs?: boolean;
  label: string;
  /** Parent folder id; undefined/empty means root. */
  parentId?: string;
  createdAt: number;
}

export interface BookmarkFolder {
  id: string;
  name: string;
  parentId?: string;
  createdAt: number;
}

export type DeleteFolderMode = 'move-up' | 'delete-all';

export type BookmarkTreeNode =
  | { kind: 'folder'; folder: BookmarkFolder; children: BookmarkTreeNode[] }
  | { kind: 'bookmark'; bookmark: Bookmark };

export type BookmarkResolution =
  | { status: 'ok'; relPath: string }
  | { status: 'missing' };

export const TEXT_HINT_LENGTH = 60;

export function normalizePath(p: string): string {
  const s = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}

/** Join a host root and a workspace-relative path ('' is the root itself). */
export function toAbsPath(root: string, relPath: string): string {
  const r = normalizePath(root);
  const rel = normalizePath(relPath).replace(/^\//, '');
  return rel ? `${r}/${rel}` : r;
}

export function makeTextHint(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, TEXT_HINT_LENGTH);
}

function sameAnchor(a?: BookmarkAnchor, b?: BookmarkAnchor): boolean {
  return (
    (a?.headingSlug ?? '') === (b?.headingSlug ?? '') &&
    (a?.blockIndex ?? -1) === (b?.blockIndex ?? -1) &&
    (a?.textHint ?? '') === (b?.textHint ?? '')
  );
}

/** A bookmark that opens its folder in the Specs section. */
export const opensAsSpecs = (b: Pick<Bookmark, 'kind' | 'specs'>): boolean => b.kind === 'dir' && b.specs === true;

/** Add a bookmark; an identical path+anchor of the same sort is not added twice. Returns the new list and the entry now in it. */
export function addBookmark(
  list: Bookmark[],
  input: Omit<Bookmark, 'id' | 'createdAt'>,
  now: number = Date.now()
): { list: Bookmark[]; bookmark: Bookmark; added: boolean } {
  const absPath = normalizePath(input.absPath);
  const existing = list.find((b) => b.absPath === absPath && opensAsSpecs(b) === opensAsSpecs(input) && sameAnchor(b.anchor, input.anchor));
  if (existing) return { list, bookmark: existing, added: false };
  const bookmark: Bookmark = { ...input, absPath, id: `bm-${now.toString(36)}-${list.length}`, createdAt: now };
  return { list: [...list, bookmark], bookmark, added: true };
}

export function removeBookmark(list: Bookmark[], id: string): Bookmark[] {
  return list.filter((b) => b.id !== id);
}

export function renameBookmark(list: Bookmark[], id: string, label: string): Bookmark[] {
  const clean = label.trim();
  if (!clean) return list;
  return list.map((b) => (b.id === id ? { ...b, label: clean } : b));
}

/** Text copied to the clipboard when bookmarking: the full path, plus `#slug` for a heading. */
export function clipboardText(b: Pick<Bookmark, 'absPath' | 'anchor'>): string {
  return b.anchor?.headingSlug ? `${b.absPath}#${b.anchor.headingSlug}` : b.absPath;
}

/**
 * Map a bookmark into the open workspace. Missing when it sits outside the host root, or when the
 * file/folder is not in `knownPaths` (workspace-relative paths of every file and folder in the tree).
 */
export function resolveBookmark(
  b: Bookmark,
  root: string,
  knownPaths: ReadonlySet<string>
): BookmarkResolution {
  const r = normalizePath(root);
  if (b.absPath !== r && !b.absPath.startsWith(`${r}/`)) return { status: 'missing' };
  const relPath = b.absPath.slice(r.length).replace(/^\//, '');
  if (!knownPaths.has(relPath)) return { status: 'missing' };
  return { status: 'ok', relPath };
}

/**
 * Find a bookmarked block among current block texts: text hint first, then the stored index
 * (when in range), else -1 (open at the top).
 */
export function findBlockIndex(anchor: BookmarkAnchor, blockTexts: readonly string[]): number {
  if (anchor.textHint) {
    const hit = blockTexts.findIndex((t) => makeTextHint(t) === anchor.textHint);
    if (hit >= 0) return hit;
  }
  const i = anchor.blockIndex;
  return i !== undefined && i >= 0 && i < blockTexts.length ? i : -1;
}

function withParentId<T extends { parentId?: string }>(item: T, parentId?: string): T {
  const clean = parentId || undefined;
  if (clean) return { ...item, parentId: clean };
  const { parentId: _removed, ...rest } = item;
  return rest as T;
}

/** Add a bookmark folder. Empty/whitespace names return null and leave the list unchanged. */
export function addFolder(
  folders: BookmarkFolder[],
  name: string,
  parentId?: string,
  now: number = Date.now()
): { folders: BookmarkFolder[]; folder: BookmarkFolder | null } {
  const clean = name.trim();
  if (!clean) return { folders, folder: null };
  const existingIds = new Set(folders.map((f) => f.id));
  let suffix = folders.length;
  let id = `bmf-${now.toString(36)}-${suffix}`;
  while (existingIds.has(id)) {
    suffix++;
    id = `bmf-${now.toString(36)}-${suffix}`;
  }
  const cleanParentId = parentId || undefined;
  const folder: BookmarkFolder = cleanParentId
    ? { id, name: clean, parentId: cleanParentId, createdAt: now }
    : { id, name: clean, createdAt: now };
  return { folders: [...folders, folder], folder };
}

export function renameFolder(folders: BookmarkFolder[], id: string, name: string): BookmarkFolder[] {
  const clean = name.trim();
  if (!clean) return folders;
  return folders.map((f) => (f.id === id ? { ...f, name: clean } : f));
}

/** True if `candidateId` is `ancestorId` or nested anywhere inside `ancestorId`. Guards against cycles. */
export function isDescendantFolder(
  folders: readonly BookmarkFolder[],
  candidateId: string,
  ancestorId: string
): boolean {
  if (candidateId === ancestorId) return true;
  const byId = new Map<string, BookmarkFolder>();
  for (const f of folders) byId.set(f.id, f);
  const visited = new Set<string>();
  let cur: string | undefined = candidateId;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    const parentId: string | undefined = byId.get(cur)?.parentId;
    if (!parentId) return false;
    if (parentId === ancestorId) return true;
    cur = parentId;
  }
  return false;
}

/**
 * Delete a bookmark folder.
 * - `'move-up'`: reparent direct child folders and bookmarks to the deleted folder's parentId.
 * - `'delete-all'`: remove the folder, all descendant folders, and all bookmarks inside them.
 */
export function deleteFolder(
  folders: BookmarkFolder[],
  bookmarks: Bookmark[],
  id: string,
  mode: DeleteFolderMode
): { folders: BookmarkFolder[]; bookmarks: Bookmark[] } {
  const target = folders.find((f) => f.id === id);
  if (!target) return { folders, bookmarks };

  if (mode === 'move-up') {
    const nextParent = target.parentId || undefined;
    const nextFolders = folders
      .filter((f) => f.id !== id)
      .map((f) => (f.parentId === id ? withParentId(f, nextParent) : f));
    const nextBookmarks = bookmarks.map((b) => (b.parentId === id ? withParentId(b, nextParent) : b));
    return { folders: nextFolders, bookmarks: nextBookmarks };
  }

  const removedIds = new Set<string>();
  for (const f of folders) {
    if (isDescendantFolder(folders, f.id, id)) removedIds.add(f.id);
  }
  return {
    folders: folders.filter((f) => !removedIds.has(f.id)),
    bookmarks: bookmarks.filter((b) => !b.parentId || !removedIds.has(b.parentId)),
  };
}

/** Move a bookmark into `targetFolderId` (or root when omitted/empty). No-op if `folders` is given and target is missing. */
export function moveBookmark(
  bookmarks: Bookmark[],
  id: string,
  targetFolderId?: string,
  folders?: readonly BookmarkFolder[]
): Bookmark[] {
  const nextParent = targetFolderId || undefined;
  if (nextParent && folders && !folders.some((f) => f.id === nextParent)) return bookmarks;
  return bookmarks.map((b) => (b.id === id ? withParentId(b, nextParent) : b));
}

/** Move a folder into `targetFolderId` (or root). Rejects moving into itself, any descendant, or a missing target. */
export function moveFolder(
  folders: BookmarkFolder[],
  id: string,
  targetFolderId?: string
): BookmarkFolder[] {
  if (!folders.some((f) => f.id === id)) return folders;
  const nextParent = targetFolderId || undefined;
  if (nextParent) {
    if (!folders.some((f) => f.id === nextParent)) return folders;
    if (isDescendantFolder(folders, nextParent, id)) return folders;
  }
  return folders.map((f) => (f.id === id ? withParentId(f, nextParent) : f));
}

/**
 * Build a nested tree of bookmark folders (first) and bookmarks.
 * Orphan `parentId`s fall back to root, and cyclic folder references are broken safely.
 */
export function buildBookmarkTree(
  folders: readonly BookmarkFolder[],
  bookmarks: readonly Bookmark[]
): BookmarkTreeNode[] {
  const folderById = new Map<string, BookmarkFolder>();
  for (const f of folders) folderById.set(f.id, f);

  const childFolders = new Map<string, BookmarkFolder[]>();
  const childBookmarks = new Map<string, Bookmark[]>();
  const pushFolder = (parentKey: string, folder: BookmarkFolder) => {
    let list = childFolders.get(parentKey);
    if (!list) {
      list = [];
      childFolders.set(parentKey, list);
    }
    list.push(folder);
  };
  const pushBookmark = (parentKey: string, bookmark: Bookmark) => {
    let list = childBookmarks.get(parentKey);
    if (!list) {
      list = [];
      childBookmarks.set(parentKey, list);
    }
    list.push(bookmark);
  };

  for (const f of folders) {
    const parentKey = f.parentId && folderById.has(f.parentId) && f.parentId !== f.id ? f.parentId : '';
    pushFolder(parentKey, f);
  }
  for (const b of bookmarks) {
    const parentKey = b.parentId && folderById.has(b.parentId) ? b.parentId : '';
    pushBookmark(parentKey, b);
  }

  const placed = new Set<string>();
  const buildChildren = (parentKey: string, ancestors: Set<string>): BookmarkTreeNode[] => {
    const nodes: BookmarkTreeNode[] = [];
    for (const folder of childFolders.get(parentKey) ?? []) {
      if (ancestors.has(folder.id) || placed.has(folder.id)) continue;
      placed.add(folder.id);
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(folder.id);
      nodes.push({ kind: 'folder', folder, children: buildChildren(folder.id, nextAncestors) });
    }
    for (const bookmark of childBookmarks.get(parentKey) ?? []) {
      nodes.push({ kind: 'bookmark', bookmark });
    }
    return nodes;
  };

  const rootNodes = buildChildren('', new Set());

  // Any folder still unplaced belongs to a cycle; promote it to root without infinite recursion.
  for (const folder of folders) {
    if (placed.has(folder.id)) continue;
    placed.add(folder.id);
    const node: BookmarkTreeNode = {
      kind: 'folder',
      folder,
      children: buildChildren(folder.id, new Set([folder.id])),
    };
    const firstBookmarkIdx = rootNodes.findIndex((n) => n.kind === 'bookmark');
    if (firstBookmarkIdx === -1) rootNodes.push(node);
    else rootNodes.splice(firstBookmarkIdx, 0, node);
  }

  return rootNodes;
}

/** Move `id` to the front of a recents list, deduplicated and trimmed to `limit` (default 10). */
export function touchRecent(ids: readonly string[] | undefined, id: string, limit: number = 10): string[] {
  if (limit <= 0) return [];
  const rest = (ids ?? []).filter((x) => x !== id);
  if (!id) return rest.slice(0, limit);
  return [id, ...rest].slice(0, limit);
}

/** Drop ids from `recentIds` that no longer exist in `bookmarks`. */
export function pruneRecentBookmarks(
  recentIds: readonly string[] | undefined,
  bookmarks: readonly Bookmark[]
): string[] {
  if (!recentIds?.length) return [];
  const valid = new Set(bookmarks.map((b) => b.id));
  return recentIds.filter((id) => valid.has(id));
}

/** Find an existing bookmark matching the normalized `absPath` and `anchor`. */
export function findBookmark(
  list: readonly Bookmark[],
  absPath: string,
  anchor?: BookmarkAnchor
): Bookmark | undefined {
  const normalized = normalizePath(absPath);
  return list.find((b) => b.absPath === normalized && sameAnchor(b.anchor, anchor));
}

/** Collect all workspace-relative file and folder paths (plus `''` for root) for `resolveBookmark`. */
export function collectKnownPaths(
  nodes: readonly { path: string; kind: 'file' | 'dir'; children?: readonly any[] }[]
): Set<string> {
  const paths = new Set<string>(['']);
  const walk = (items: readonly { path: string; kind: 'file' | 'dir'; children?: readonly any[] }[]) => {
    for (const node of items) {
      paths.add(normalizePath(node.path).replace(/^\//, ''));
      if (node.children?.length) walk(node.children);
    }
  };
  walk(nodes);
  return paths;
}
