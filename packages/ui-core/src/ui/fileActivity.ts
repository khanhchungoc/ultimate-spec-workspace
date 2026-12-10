/**
 * Tracks files written, created or deleted outside the browser (an agent, a
 * script, another editor). The host only reports single events, so "being
 * updated" means "an event within the last UPDATING_WINDOW_MS".
 * Files changed while not open keep their marker until opened (or, for
 * deleted files, dismissed).
 */
export const UPDATING_WINDOW_MS = 5000;
export const RENAME_WINDOW_MS = 2000;
export const DEFAULT_MAX_TRACKED_PATHS = 1000;

export type FileActivityKind = 'created' | 'changed' | 'deleted';

/** Structural match for the adapter's FileTreeNode (kept local: no imports). */
export interface FileTreeNodeLike {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  children?: FileTreeNodeLike[];
}

export interface FileActivityState {
  kind: FileActivityKind;
  /** True while events are still arriving (marker pulses). */
  updating: boolean;
}

export interface FileActivityTracker {
  /**
   * Record an event. Files other than the open one become unseen. `at` is when
   * it happened (default now), for events replayed after the fact.
   */
  record(path: string, activePath: string, kind?: FileActivityKind, at?: number): void;
  isUpdating(path: string): boolean;
  /** Marker for a file row, or null when there is nothing to show. */
  stateOf(path: string): FileActivityState | null;
  /** Folder marker: any file inside it is marked; updating if any is updating. */
  stateUnder(dir: string): { updating: boolean } | null;
  markSeen(path: string): void;
  /** Deleted files still shown (unseen), for ghost rows in the file list. */
  deletedPaths(): string[];
  /**
   * Remove stale or vanished entries against the current tree paths.
   * Returns true if at least one tracked entry was removed.
   */
  prune(existingPaths: ReadonlySet<string>): boolean;
  /** Number of currently tracked paths. */
  size(): number;
}

/**
 * Folds a new event into the previous kind. Agents often save by deleting and
 * re-creating a file, which should read as "updated", not "new".
 */
function mergeKind(prev: FileActivityKind | undefined, next: FileActivityKind): FileActivityKind | null {
  if (next === 'changed') return prev === 'created' ? 'created' : 'changed';
  if (next === 'created') return prev === 'deleted' || prev === 'changed' ? 'changed' : 'created';
  // Deleted: a file that was new and is gone again leaves no trace.
  return prev === 'created' ? null : 'deleted';
}

function splitPathParts(p: string): { dir: string; base: string; stem: string; ext: string } {
  const slash = p.lastIndexOf('/');
  const dir = slash === -1 ? '' : p.slice(0, slash);
  const base = slash === -1 ? p : p.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot).toLowerCase() : '';
  const stem = (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
  return { dir, base, stem, ext };
}

/**
 * Scores how likely `deletedPath` was renamed or moved to `createdPath`.
 * Returns 0 when the two paths do not look like a rename or move.
 */
function renameMatchScore(deletedPath: string, createdPath: string): number {
  if (deletedPath === createdPath) return 0;
  const a = splitPathParts(deletedPath);
  const b = splitPathParts(createdPath);
  if (a.base.toLowerCase() === b.base.toLowerCase()) return 4;
  if (a.ext !== b.ext) return 0;
  const stemOverlap =
    a.stem.length >= 3 &&
    b.stem.length >= 3 &&
    (a.stem.includes(b.stem) || b.stem.includes(a.stem));
  if (a.dir === b.dir && stemOverlap) return 3;
  if (stemOverlap) return 1;
  return 0;
}

export function createFileActivityTracker(
  now: () => number = Date.now,
  maxPaths: number = DEFAULT_MAX_TRACKED_PATHS,
): FileActivityTracker {
  const lastEvent = new Map<string, number>();
  const kinds = new Map<string, FileActivityKind>();
  const unseen = new Set<string>();
  const pairedCreated = new Set<string>();
  const isUpdating = (path: string) => {
    const t = lastEvent.get(path);
    return t !== undefined && now() - t < UPDATING_WINDOW_MS;
  };
  const stateOf = (path: string): FileActivityState | null => {
    const kind = kinds.get(path);
    if (!kind) return null;
    const updating = isUpdating(path);
    return updating || unseen.has(path) ? { kind, updating } : null;
  };
  const findBestCounterpart = (path: string, targetKind: 'deleted' | 'created', at: number): string | null => {
    let bestPath: string | null = null;
    let bestScore = 0;
    let bestDelta = Infinity;
    for (const [candidate, candidateKind] of kinds.entries()) {
      if (candidateKind !== targetKind) continue;
      if (targetKind === 'created' && pairedCreated.has(candidate)) continue;
      const ts = lastEvent.get(candidate);
      if (ts === undefined) continue;
      const delta = Math.abs(at - ts);
      if (delta > RENAME_WINDOW_MS) continue;
      const score =
        targetKind === 'deleted' ? renameMatchScore(candidate, path) : renameMatchScore(path, candidate);
      if (score > bestScore || (score > 0 && score === bestScore && delta < bestDelta)) {
        bestPath = candidate;
        bestScore = score;
        bestDelta = delta;
      }
    }
    return bestPath;
  };
  const evictIfNeeded = () => {
    if (maxPaths <= 0) return;
    while (kinds.size > maxPaths) {
      let oldestPath: string | undefined;
      let oldestTs = Infinity;
      for (const path of kinds.keys()) {
        const ts = lastEvent.get(path) ?? -Infinity;
        if (oldestPath === undefined || ts < oldestTs) {
          oldestPath = path;
          oldestTs = ts;
        }
      }
      if (oldestPath === undefined) break;
      kinds.delete(oldestPath);
      lastEvent.delete(oldestPath);
      unseen.delete(oldestPath);
      pairedCreated.delete(oldestPath);
    }
  };
  return {
    record(path, activePath, kind = 'changed', at = now()) {
      const merged = mergeKind(kinds.get(path), kind);
      if (!merged) {
        kinds.delete(path);
        lastEvent.delete(path);
        unseen.delete(path);
        pairedCreated.delete(path);
        return;
      }
      if (merged === 'deleted') {
        const createdMatch = findBestCounterpart(path, 'created', at);
        if (createdMatch) {
          pairedCreated.add(createdMatch);
          kinds.delete(path);
          lastEvent.delete(path);
          unseen.delete(path);
          return;
        }
      } else if (merged === 'created') {
        const deletedMatch = findBestCounterpart(path, 'deleted', at);
        if (deletedMatch) {
          kinds.delete(deletedMatch);
          lastEvent.delete(deletedMatch);
          unseen.delete(deletedMatch);
          pairedCreated.add(path);
        }
      }
      kinds.set(path, merged);
      lastEvent.set(path, Math.max(at, lastEvent.get(path) ?? at));
      if (path !== activePath) unseen.add(path);
      evictIfNeeded();
    },
    isUpdating,
    stateOf,
    stateUnder(dir) {
      let marked = false;
      for (const path of kinds.keys()) {
        if (!path.startsWith(`${dir}/`)) continue;
        const state = stateOf(path);
        if (state?.updating) return { updating: true };
        if (state) marked = true;
      }
      return marked ? { updating: false } : null;
    },
    markSeen(path) {
      unseen.delete(path);
      if (!isUpdating(path)) {
        kinds.delete(path);
        lastEvent.delete(path);
        pairedCreated.delete(path);
      }
    },
    deletedPaths() {
      return [...kinds.keys()].filter((p) => kinds.get(p) === 'deleted' && stateOf(p) !== null);
    },
    prune(existingPaths) {
      let removed = false;
      for (const [path, kind] of [...kinds.entries()]) {
        const active = unseen.has(path) || isUpdating(path);
        const shouldRemove =
          kind === 'deleted'
            ? existingPaths.has(path) || !active
            : !existingPaths.has(path) || !active;
        if (shouldRemove) {
          kinds.delete(path);
          lastEvent.delete(path);
          unseen.delete(path);
          pairedCreated.delete(path);
          removed = true;
        }
      }
      for (const path of [...lastEvent.keys()]) {
        if (!kinds.has(path)) {
          lastEvent.delete(path);
          pairedCreated.delete(path);
        }
      }
      return removed;
    },
    size() {
      return kinds.size;
    },
  };
}

/** Collects all file paths from a file tree for pruning tracked activity. */
export function collectTreeFilePaths(nodes: readonly FileTreeNodeLike[]): Set<string> {
  const paths = new Set<string>();
  const walk = (list: readonly FileTreeNodeLike[]) => {
    for (const node of list) {
      if (node.kind === 'file') {
        paths.add(node.path);
      } else if (node.children) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return paths;
}

/**
 * Returns a copy of the tree with placeholder rows for deleted files, so they
 * stay visible where they were. A deleted file whose folder is also gone is
 * placed in the deepest folder that still exists, named by its remaining path.
 */
export function mergeDeletedFiles<T extends FileTreeNodeLike>(tree: T[], deleted: string[]): T[] {
  if (deleted.length === 0) return tree;
  const clone = (nodes: FileTreeNodeLike[]): FileTreeNodeLike[] =>
    nodes.map((n) => (n.children ? { ...n, children: clone(n.children) } : { ...n }));
  const root = clone(tree);
  for (const path of deleted) {
    const parts = path.split('/');
    let level = root;
    let i = 0;
    for (; i < parts.length - 1; i++) {
      const dir = level.find((n) => n.kind === 'dir' && n.name === parts[i]);
      if (!dir?.children) break;
      level = dir.children;
    }
    if (level.some((n) => n.path === path)) continue; // re-created meanwhile
    level.push({ name: parts.slice(i).join('/'), path, kind: 'file' });
  }
  return root as T[];
}
