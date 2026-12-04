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
  label: string;
  createdAt: number;
}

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

/** Add a bookmark; an identical path+anchor is not added twice. Returns the new list and the entry now in it. */
export function addBookmark(
  list: Bookmark[],
  input: Omit<Bookmark, 'id' | 'createdAt'>,
  now: number = Date.now()
): { list: Bookmark[]; bookmark: Bookmark; added: boolean } {
  const absPath = normalizePath(input.absPath);
  const existing = list.find((b) => b.absPath === absPath && sameAnchor(b.anchor, input.anchor));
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
