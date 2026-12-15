import type { FileTreeNode, GitChangeStatus, GitWorkingChange } from '../adapter.ts';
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
