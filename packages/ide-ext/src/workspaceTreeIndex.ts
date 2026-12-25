/**
 * Disk-backed workspace tree & Git-ignored folder snapshot for instant sidebar startup
 * across restarts and reinstalls. Plain Node only (no `vscode` import) so it can be
 * unit-tested directly.
 */
import { promises as fsp } from 'fs';
import * as path from 'path';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';

export interface WorkspaceRootDescriptor {
  rootPath: string;
  prefix: string;
}

export interface PersistedRootSnapshot {
  rootPath: string;
  prefix: string;
  ignoredDirs: string[] | null;
  tree: FileTreeNode[];
}

export interface PersistedWorkspaceIndex {
  version: 1;
  roots: PersistedRootSnapshot[];
}

export const DEFAULT_MAX_INDEX_BYTES = 16 * 1024 * 1024;

function isValidTreeNode(node: unknown): node is FileTreeNode {
  if (!node || typeof node !== 'object') return false;
  const n = node as Partial<FileTreeNode>;
  if (typeof n.name !== 'string' || typeof n.path !== 'string') return false;
  if (n.kind !== 'file' && n.kind !== 'dir') return false;
  if (n.children !== undefined && !Array.isArray(n.children)) return false;
  return true;
}

function rootsMatch(
  saved: readonly PersistedRootSnapshot[],
  expected: readonly WorkspaceRootDescriptor[],
): boolean {
  if (saved.length !== expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (saved[i].rootPath !== expected[i].rootPath || saved[i].prefix !== expected[i].prefix) {
      return false;
    }
  }
  return true;
}

export async function loadPersistedWorkspaceIndex(
  filePath: string,
  expectedRoots: readonly WorkspaceRootDescriptor[],
): Promise<PersistedWorkspaceIndex | null> {
  if (!filePath || expectedRoots.length === 0) return null;
  try {
    const raw = await fsp.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceIndex>;
    if (parsed?.version !== 1 || !Array.isArray(parsed.roots)) return null;
    if (!rootsMatch(parsed.roots as PersistedRootSnapshot[], expectedRoots)) return null;
    for (const root of parsed.roots) {
      if (!root || typeof root !== 'object') return null;
      if (root.ignoredDirs !== null && !Array.isArray(root.ignoredDirs)) return null;
      if (!Array.isArray(root.tree) || !root.tree.every(isValidTreeNode)) return null;
    }
    return parsed as PersistedWorkspaceIndex;
  } catch {
    return null;
  }
}

export async function savePersistedWorkspaceIndex(
  filePath: string,
  data: PersistedWorkspaceIndex,
  maxBytes = DEFAULT_MAX_INDEX_BYTES,
): Promise<boolean> {
  if (!filePath) return false;
  const serialized = JSON.stringify(data);
  if (Buffer.byteLength(serialized, 'utf8') > maxBytes) return false;
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, serialized, 'utf8');
  await fsp.rename(tmp, filePath);
  return true;
}

export async function clearPersistedWorkspaceIndex(filePath: string): Promise<void> {
  if (!filePath) return;
  await fsp.rm(filePath, { force: true }).catch(() => undefined);
}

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

/**
 * Shallow-friendly equality check on two FileTreeNode arrays so a background index refresh
 * avoids triggering a redundant UI reload when nothing changed.
 */
export function areFileTreesEqual(a: readonly FileTreeNode[], b: readonly FileTreeNode[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const na = a[i];
    const nb = b[i];
    if (
      na.name !== nb.name ||
      na.path !== nb.path ||
      na.kind !== nb.kind ||
      Boolean(na.lazy) !== Boolean(nb.lazy) ||
      Boolean(na.hidden) !== Boolean(nb.hidden) ||
      Boolean(na.symlink) !== Boolean(nb.symlink)
    ) {
      return false;
    }
    if (!areFileTreesEqual(na.children ?? [], nb.children ?? [])) return false;
  }
  return true;
}
