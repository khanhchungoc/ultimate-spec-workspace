/**
 * Keeps bookmarks pointing at files and folders after they are moved or renamed in a file list.
 * Pure (no VS Code API), so it is unit tested on its own.
 */
import type { Mover } from '../../shared/src/linkRewrite.ts';

/**
 * The stored bookmark list with every bookmark on a moved file or folder (or inside a moved
 * folder) re-pointed to its new place; null when none changed. Bookmarks keep their other fields.
 * `mover` maps forward-slash absolute paths, as bookmarks store them (see `makeMover`).
 */
export function followMovesInBookmarks(bookmarks: unknown, mover: Mover): unknown[] | null {
  if (!Array.isArray(bookmarks)) return null;
  let changed = false;
  const next = bookmarks.map((b) => {
    const absPath = (b as { absPath?: unknown } | null)?.absPath;
    if (typeof absPath !== 'string') return b;
    const to = mover(absPath);
    if (!to || to === absPath) return b;
    changed = true;
    return { ...(b as object), absPath: to };
  });
  return changed ? next : null;
}
