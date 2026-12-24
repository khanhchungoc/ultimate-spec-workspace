import { normalizePath } from './paths.ts';

export interface AccessHistoryEntry {
  id: string;
  /** Workspace-relative path, normalized with forward slashes, no leading slash. */
  path: string;
  /** Optional heading slug visited (e.g. 'validation-rules'). */
  headingSlug?: string | null;
  /** Epoch ms of the visit. */
  visitedAt: number;
  /** True when the user saved edits to this file during this visit. */
  edited?: boolean;
}

export function normalizeRelPath(p: string): string {
  return normalizePath(p).replace(/^\/+/, '');
}

/**
 * Rewrite entry paths after file/folder moves. Returns `null` if no entry changed.
 * `rewriter` gets paths with forward slashes, also for an old entry that was saved with backslashes.
 */
export function followMovesInAccessHistory(
  entries: readonly AccessHistoryEntry[],
  rewriter: (relPath: string) => string | null,
): AccessHistoryEntry[] | null {
  let changed = false;
  const next = entries.map((entry) => {
    const moved = rewriter(entry.path.replace(/\\/g, '/'));
    if (moved === null) return entry;
    const normalized = normalizeRelPath(moved);
    if (!normalized || normalized === entry.path) return entry;
    changed = true;
    return { ...entry, path: normalized };
  });
  return changed ? next : null;
}
