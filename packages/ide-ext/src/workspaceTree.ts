/**
 * The file list of the workspace. A quick scan reads the open folders, and a full scan reads all of
 * them in the background (no `vscode` import, so it can be tested directly).
 */
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import type { WalkSpecTreeOptions } from './specTree.ts';
import {
  areFileTreesEqual,
  loadPersistedWorkspaceIndex,
  savePersistedWorkspaceIndex,
  type PersistedRootSnapshot,
  type WorkspaceRootDescriptor,
} from './workspaceTreeIndex.ts';
import { createTreeCache } from './workspaceWatcher.ts';

export interface ScanQueue<T> {
  /** A scan that starts after the last change. It joins the running scan if nothing changed since that began. */
  request(rootDir: string): Promise<T>;
  /** Something changed: the running scan can have missed it. */
  markChanged(): void;
}

/**
 * Runs one full scan at a time and never cancels it, so scans also end while files change all the
 * time. Requests that come after a change share the one scan that follows.
 */
export function createScanQueue<T>(scan: (rootDir: string) => Promise<T>): ScanQueue<T> {
  let running: Promise<T> | null = null;
  let next: Promise<T> | null = null;
  let changed = false;

  const start = (rootDir: string): Promise<T> => {
    changed = false;
    const run: Promise<T> = scan(rootDir).finally(() => {
      if (running === run) running = null;
    });
    running = run;
    return run;
  };

  return {
    request(rootDir) {
      if (next) return next;
      if (!running) return start(rootDir);
      if (!changed) return running;
      next = running
        .catch(() => undefined)
        .then(() => {
          next = null;
          return start(rootDir);
        });
      return next;
    },
    markChanged() {
      changed = true;
    },
  };
}

/**
 * Fills the folders that a shallow walk did not read with what the last full walk found there.
 * Without this, every rescan would hide the files of closed folders until the full walk ends.
 */
export function fillUnreadFolders(
  tree: readonly FileTreeNode[],
  known: readonly FileTreeNode[] | undefined
): FileTreeNode[] {
  const knownDirs = new Map<string, FileTreeNode>();
  for (const node of known ?? []) if (node.kind === 'dir') knownDirs.set(node.path, node);
  return tree.map((node) => {
    const before = node.kind === 'dir' ? knownDirs.get(node.path) : undefined;
    // `before.lazy`: the full walk does not read this folder either (ignored by Git, for example).
    if (!before || before.lazy) return node;
    if (!node.lazy) return { ...node, children: fillUnreadFolders(node.children ?? [], before.children) };
    const { lazy: _lazy, ...read } = node;
    return { ...read, children: before.children ?? [] };
  });
}

export interface WorkspaceTreeDeps {
  getRoots(fallbackRootDir: string): WorkspaceRootDescriptor[];
  getExpandedDirs(): Set<string>;
  /** Asks Git which folders it ignores: the full scan does not read those. */
  loadIgnoredDirs(rootPath: string): Promise<void>;
  build(
    roots: readonly WorkspaceRootDescriptor[],
    opts: WalkSpecTreeOptions,
    useLoadedLazy?: boolean
  ): Promise<FileTreeNode[]>;
  /** Where the list is kept for the next start. Empty: nowhere. */
  indexPath(): string;
  ignoredDirsOf(rootPath: string): string[] | null;
  restoreIgnoredDirs(rootPath: string, ignored: string[] | null): void;
  /** True while the list can miss files. */
  setIndexing(active: boolean): void;
  /** The pages must ask for the list again. */
  onChanged(): void;
}

export interface WorkspaceTree {
  /** The list at once: closed folders come from the last full scan, or are marked as not read. */
  list(fallbackRootDir: string): Promise<FileTreeNode[]>;
  /** The list with all folders read. */
  listAll(fallbackRootDir: string): Promise<FileTreeNode[]>;
  /** A file was created, deleted or moved. */
  invalidate(): void;
  /** The workspace folders or the exclude settings changed: the last full scan no longer fits. */
  reset(): void;
}

export function createWorkspaceTree(deps: WorkspaceTreeDeps): WorkspaceTree {
  const cache = createTreeCache<FileTreeNode[]>();
  const fullScans = createScanQueue(scanAll);
  const quickScans = createScanQueue(scanOpen);
  /** The list of the last session, read from disk once: it fills the first list. */
  let savedTree: Promise<FileTreeNode[] | null> | null = null;
  let isComplete = false;
  /** Goes up with each created, deleted or moved file. */
  let generation = 0;
  /** Goes up with each `reset`: older scans do not fit any more. */
  let setupGeneration = 0;
  /** The last full scan. It outlives `invalidate`, so a rescan does not hide the files of closed folders. */
  let lastFullTree: FileTreeNode[] | null = null;
  /** False until the first full scan ends: until then, the list can miss files. */
  let fullScanDone = false;
  /** The list that the pages got last. */
  let servedTree: FileTreeNode[] | null = null;

  function invalidate(): void {
    generation++;
    isComplete = false;
    fullScans.markChanged();
    quickScans.markChanged();
    cache.invalidate();
  }

  function reset(): void {
    setupGeneration++;
    lastFullTree = null;
    fullScanDone = false;
    savedTree = Promise.resolve(null);
    invalidate();
  }

  const scanAllLater = (fallbackRootDir: string): void => {
    void fullScans.request(fallbackRootDir).catch(() => undefined);
  };

  function saveTree(roots: readonly WorkspaceRootDescriptor[], tree: FileTreeNode[]): void {
    const filePath = deps.indexPath();
    if (!filePath) return;
    const snapshots: PersistedRootSnapshot[] = roots.map((r, i) => ({
      rootPath: r.rootPath,
      prefix: r.prefix,
      ignoredDirs: deps.ignoredDirsOf(r.rootPath),
      tree: roots.length === 1 ? tree : (tree[i]?.children ?? []),
    }));
    void savePersistedWorkspaceIndex(filePath, { version: 1, roots: snapshots }).catch(() => undefined);
  }

  /** The file list of the last session, or null if there is none for these folders. */
  async function loadSavedTree(roots: readonly WorkspaceRootDescriptor[]): Promise<FileTreeNode[] | null> {
    const saved = await loadPersistedWorkspaceIndex(deps.indexPath(), roots);
    if (!saved) return null;
    for (const r of saved.roots) deps.restoreIgnoredDirs(r.rootPath, r.ignoredDirs);
    if (roots.length === 1) return saved.roots[0].tree;
    return saved.roots.map((r) => ({ name: r.prefix, path: r.prefix, kind: 'dir', workspaceRoot: true, children: r.tree }));
  }

  /** Reads all folders. A change on the way does not stop it: the result is used, and the queue scans again. */
  async function scanAll(fallbackRootDir: string): Promise<FileTreeNode[]> {
    const gen = generation;
    const setup = setupGeneration;
    // After the first full scan the list is complete, so later scans stay silent.
    if (!fullScanDone) deps.setIndexing(true);
    try {
      const roots = deps.getRoots(fallbackRootDir);
      await Promise.all(roots.map((r) => deps.loadIgnoredDirs(r.rootPath)));
      const tree = await deps.build(
        roots,
        { expandedDirs: deps.getExpandedDirs(), shallow: false, includeOsHidden: 'expanded', concurrency: 8, yieldEvery: 25 },
        true
      );
      if (setup !== setupGeneration) return tree;

      lastFullTree = tree;
      fullScanDone = true;
      const isCurrent = gen === generation;
      if (isCurrent) {
        isComplete = true;
        saveTree(roots, tree);
      }
      // A list that was made after the change is newer than this scan, and its own scan follows.
      if (!isCurrent && cache.has()) return tree;
      if (!servedTree || !areFileTreesEqual(servedTree, tree)) {
        if (isCurrent) {
          cache.set(tree);
          servedTree = tree;
        }
        deps.onChanged();
      }
      return tree;
    } finally {
      deps.setIndexing(false);
    }
  }

  /** Reads the open folders. The closed ones come from the last full scan, and a new full scan starts. */
  async function scanOpen(fallbackRootDir: string): Promise<FileTreeNode[]> {
    const gen = generation;
    const roots = deps.getRoots(fallbackRootDir);
    if (!lastFullTree) {
      const setup = setupGeneration;
      const saved = await (savedTree ??= loadSavedTree(roots));
      if (saved && !lastFullTree && setup === setupGeneration) {
        lastFullTree = saved;
        // Nothing changed since the start: show the saved list at once, and check it in the background.
        if (gen === 0 && gen === generation) {
          isComplete = true;
          servedTree = saved;
          scanAllLater(fallbackRootDir);
          return saved;
        }
      }
    }

    const opened = await deps.build(roots, {
      expandedDirs: deps.getExpandedDirs(),
      shallow: true,
      includeOsHidden: true,
      concurrency: 8,
      yieldEvery: 25,
    });
    const tree = fillUnreadFolders(opened, lastFullTree ?? undefined);
    // A list that is already old can arrive after a newer one: then the next scan always updates the pages.
    servedTree = gen === generation ? tree : null;
    // Also if a file changed on the way: without a scan, closed folders could stay unread.
    scanAllLater(fallbackRootDir);
    return tree;
  }

  const list = (fallbackRootDir: string): Promise<FileTreeNode[]> => cache.get(() => quickScans.request(fallbackRootDir));

  return {
    list,
    async listAll(fallbackRootDir) {
      const tree = await list(fallbackRootDir);
      return isComplete ? (lastFullTree ?? tree) : fullScans.request(fallbackRootDir);
    },
    invalidate,
    reset,
  };
}
