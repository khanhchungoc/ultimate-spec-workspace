import type { FileTreeNode, GitChangeStatus, GitSetupState, GitWorkingChange } from '../adapter.ts';
import { basenameOf, fuzzyScore, matchTarget } from '../search.ts';
import type { FileActivityState } from './fileActivity.ts';
import type { FileMarkerKind } from './fileBrowserChrome.ts';

export interface GitRepoChangeGroup {
  repoRoot: string;
  repoName: string;
  conflictPaths: Set<string>;
  normalPaths: Set<string>;
  totalCount: number;
}

export function groupGitChangesByRepo(
  changes: Iterable<GitWorkingChange>
): GitRepoChangeGroup[] {
  const byRepo = new Map<string, GitRepoChangeGroup>();
  for (const c of changes) {
    const repoRoot = c.repoRoot ?? '';
    let group = byRepo.get(repoRoot);
    if (!group) {
      const fallbackName = repoRoot
        ? repoRoot.split(/[\\/]/).filter(Boolean).pop() || repoRoot
        : '';
      group = {
        repoRoot,
        repoName: c.repoName || fallbackName,
        conflictPaths: new Set<string>(),
        normalPaths: new Set<string>(),
        totalCount: 0,
      };
      byRepo.set(repoRoot, group);
    }
    if (c.status === 'conflicted') group.conflictPaths.add(c.path);
    else group.normalPaths.add(c.path);
    group.totalCount++;
  }
  return Array.from(byRepo.values()).sort((a, b) => {
    const cmp = NAME_COLLATOR.compare(a.repoName, b.repoName);
    return cmp !== 0 ? cmp : NAME_COLLATOR.compare(a.repoRoot, b.repoRoot);
  });
}

/**
 * Removes redundant leading directory wrapper nodes that duplicate the
 * repository section header (e.g. `backend/docs/a.md` inside `backend` section).
 */
export function unwrapRepoRootNodes(nodes: FileTreeNode[], repoName: string): FileTreeNode[] {
  const segments = repoName.split('/').filter(Boolean);
  let current = nodes;
  for (const seg of segments) {
    if (
      current.length === 1 &&
      current[0].kind === 'dir' &&
      current[0].name === seg &&
      current[0].children &&
      current[0].children.length > 0
    ) {
      current = current[0].children;
    } else {
      break;
    }
  }
  return current;
}

export function gitStatusToMarkerKind(status: GitChangeStatus): FileMarkerKind {
  if (status === 'conflicted') return 'conflicted';
  if (status === 'added' || status === 'untracked') return 'created';
  if (status === 'deleted') return 'deleted';
  return 'changed';
}

export interface FileChangeState {
  kind: FileMarkerKind;
  updating: boolean;
}

/** The mark of a file in the file list and on the board. Inside a Git repo, only Git decides what changed. */
export function fileChangeState(
  activity: FileActivityState | null,
  gitChange: GitWorkingChange | undefined,
  gitOwned: boolean
): FileChangeState | null {
  if (gitChange) return { kind: gitStatusToMarkerKind(gitChange.status), updating: activity?.updating ?? false };
  return gitOwned && activity?.kind !== 'deleted' ? null : activity;
}

export function isInGitRepo(dirPath: string, setup: Pick<GitSetupState, 'gitInstalled' | 'trackedRoots'> | null): boolean {
  return Boolean(setup?.gitInstalled) && setup!.trackedRoots.some((r) => r === '' || dirPath === r || dirPath.startsWith(`${r}/`));
}

const NAME_COLLATOR = new Intl.Collator();

export function filterTreeByGitChanges(
  nodes: FileTreeNode[],
  changedPaths: ReadonlySet<string>
): FileTreeNode[] {
  if (changedPaths.size === 0 || nodes.length === 0) return [];
  const ancestorDirs = new Set<string>();
  for (const p of changedPaths) {
    let idx = p.indexOf('/');
    while (idx !== -1) {
      if (idx > 0) ancestorDirs.add(p.slice(0, idx));
      idx = p.indexOf('/', idx + 1);
    }
  }
  const filterLevel = (list: FileTreeNode[]): FileTreeNode[] => {
    const out: FileTreeNode[] = [];
    for (const node of list) {
      if (node.kind === 'dir') {
        if (!ancestorDirs.has(node.path)) continue;
        const children = filterLevel(node.children ?? []);
        if (children.length > 0) {
          out.push({ ...node, children });
        }
      } else if (changedPaths.has(node.path)) {
        out.push(node);
      }
    }
    return out;
  };
  return filterLevel(nodes);
}

/**
 * Collapses chains of single-child folders into one folder node (`a/b/c`),
 * matching VS Code's compact folders behavior.
 */
export function compactSingleChildDirs(nodes: FileTreeNode[]): FileTreeNode[] {
  return nodes.map((node) => {
    if (node.kind !== 'dir') return node;
    let current: FileTreeNode = { ...node, children: compactSingleChildDirs(node.children ?? []) };
    while (
      !current.symlink &&
      current.children?.length === 1 &&
      current.children[0].kind === 'dir' &&
      !current.children[0].symlink
    ) {
      const only = current.children[0];
      current = {
        ...only,
        name: `${current.name}/${only.name}`,
      };
    }
    return current;
  });
}

function maxSubtreeMtime(
  node: FileTreeNode,
  mtimes: ReadonlyMap<string, number>,
  cache: Map<FileTreeNode, number>,
  outMtimes?: Map<string, number>
): number {
  const cached = cache.get(node);
  if (cached !== undefined) return cached;
  let best = mtimes.get(node.path) ?? node.mtimeMs ?? 0;
  if (node.kind === 'dir' && node.children) {
    for (const child of node.children) {
      const childMtime = maxSubtreeMtime(child, mtimes, cache, outMtimes);
      if (childMtime > best) best = childMtime;
    }
  }
  cache.set(node, best);
  if (outMtimes && best > 0) outMtimes.set(node.path, best);
  return best;
}

export function sortTreeNodes(
  nodes: FileTreeNode[],
  mode: 'name' | 'updated',
  mtimes: ReadonlyMap<string, number>,
  outMtimes?: Map<string, number>
): FileTreeNode[] {
  if (mode === 'name') return nodes;
  const cache = new Map<FileTreeNode, number>();
  const sortLevel = (list: FileTreeNode[]): FileTreeNode[] => {
    const sorted = list.map((node) =>
      node.kind === 'dir' && node.children
        ? { ...node, children: sortLevel(node.children) }
        : node
    );
    sorted.sort((a, b) => {
      const diff = maxSubtreeMtime(b, mtimes, cache, outMtimes) - maxSubtreeMtime(a, mtimes, cache, outMtimes);
      if (diff !== 0) return diff;
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return NAME_COLLATOR.compare(a.name, b.name);
    });
    return sorted;
  };
  return sortLevel(nodes);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatCompactMtime(mtimeMs: number, now: number = Date.now()): string {
  if (!Number.isFinite(mtimeMs) || mtimeMs <= 0) return '';
  const diffSec = Math.max(0, Math.round((now - mtimeMs) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  const d = new Date(mtimeMs);
  const nowDate = new Date(now);
  const monthDay = `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === nowDate.getFullYear() ? monthDay : `${monthDay}, ${d.getFullYear()}`;
}

export const DEFAULT_TREE_SEARCH_LIMIT = 60;

export interface TreeSearchResult {
  nodes: FileTreeNode[];
  matchedDirs: ReadonlySet<string>;
  matchedFiles: ReadonlySet<string>;
  totalMatches: number;
  shownMatches: number;
  capped: boolean;
}

function addAncestorDirs(filePath: string, keep: Set<string>): void {
  const normalized = filePath.replace(/\\/g, '/');
  let slash = normalized.indexOf('/');
  while (slash !== -1) {
    keep.add(normalized.slice(0, slash));
    slash = normalized.indexOf('/', slash + 1);
  }
}

/**
 * Filter a tree using navbar-search parity (`matchTarget` + `fuzzyScore`) across
 * all folders and files, preserving ancestor folders and capping rendered matches.
 */
export function filterTreeBySearchQuery(
  nodes: FileTreeNode[],
  query: string,
  maxMatches = DEFAULT_TREE_SEARCH_LIMIT,
  customScore?: (node: FileTreeNode) => number | null
): TreeSearchResult {
  const q = query.trim();
  if (!q) {
    return {
      nodes,
      matchedDirs: new Set(),
      matchedFiles: new Set(),
      totalMatches: 0,
      shownMatches: 0,
      capped: false,
    };
  }
  const matches: Array<{ path: string; kind: 'dir' | 'file'; score: number }> = [];
  const scoreNode = (node: FileTreeNode): number | null => {
    if (customScore) return customScore(node);
    const target = matchTarget(q, node.path);
    const primary = fuzzyScore(q, target);
    if (primary) return primary.score;
    // Compacted folders combine segments in `node.name` ("a/b"); allow matching the combined name too.
    if (node.kind === 'dir' && node.name !== basenameOf(node.path)) {
      const compactMatch = fuzzyScore(q, node.name);
      if (compactMatch) return compactMatch.score;
    }
    return null;
  };
  const visit = (list: FileTreeNode[]) => {
    for (const node of list) {
      const score = scoreNode(node);
      if (score !== null) {
        matches.push({ path: node.path, kind: node.kind, score });
      }
      if (node.kind === 'dir' && node.children?.length) {
        visit(node.children);
      }
    }
  };
  visit(nodes);

  const totalMatches = matches.length;
  if (totalMatches === 0) {
    return {
      nodes: [],
      matchedDirs: new Set(),
      matchedFiles: new Set(),
      totalMatches: 0,
      shownMatches: 0,
      capped: false,
    };
  }

  const limit = Math.max(1, maxMatches);
  const capped = totalMatches > limit;
  if (capped) {
    matches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.path.length !== b.path.length) return a.path.length - b.path.length;
      return NAME_COLLATOR.compare(a.path, b.path);
    });
  }
  const keptMatches = capped ? matches.slice(0, limit) : matches;
  const matchedDirs = new Set<string>();
  const matchedFiles = new Set<string>();
  const keepPaths = new Set<string>();
  for (const m of keptMatches) {
    keepPaths.add(m.path);
    addAncestorDirs(m.path, keepPaths);
    if (m.kind === 'dir') matchedDirs.add(m.path);
    else matchedFiles.add(m.path);
  }

  const prune = (list: FileTreeNode[]): FileTreeNode[] => {
    const out: FileTreeNode[] = [];
    for (const node of list) {
      if (!keepPaths.has(node.path)) continue;
      if (node.kind === 'dir') {
        const children = node.children ? prune(node.children) : [];
        out.push({ ...node, children });
      } else {
        out.push(node);
      }
    }
    return out;
  };

  return {
    nodes: prune(nodes),
    matchedDirs,
    matchedFiles,
    totalMatches,
    shownMatches: keptMatches.length,
    capped,
  };
}

