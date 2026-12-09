import type { FileTreeNode, GitChangeStatus } from '../adapter.ts';
import type { FileMarkerKind } from './fileBrowserChrome.ts';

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

function maxSubtreeMtime(
  node: FileTreeNode,
  mtimes: ReadonlyMap<string, number>,
  cache: Map<FileTreeNode, number>
): number {
  const cached = cache.get(node);
  if (cached !== undefined) return cached;
  let best = mtimes.get(node.path) ?? node.mtimeMs ?? 0;
  if (node.kind === 'dir' && node.children) {
    for (const child of node.children) {
      const childMtime = maxSubtreeMtime(child, mtimes, cache);
      if (childMtime > best) best = childMtime;
    }
  }
  cache.set(node, best);
  return best;
}

export function sortTreeNodes(
  nodes: FileTreeNode[],
  mode: 'name' | 'updated',
  mtimes: ReadonlyMap<string, number>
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
      const diff = maxSubtreeMtime(b, mtimes, cache) - maxSubtreeMtime(a, mtimes, cache);
      if (diff !== 0) return diff;
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return NAME_COLLATOR.compare(a.name, b.name);
    });
    return sorted;
  };
  return sortLevel(nodes);
}
