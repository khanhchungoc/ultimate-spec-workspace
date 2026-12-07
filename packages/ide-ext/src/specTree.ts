import * as fs from 'fs';
import * as path from 'path';
import type { LazyDirMatcher } from './explorerExclude';

export interface FileTreeNode {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  children?: FileTreeNode[];
  /** Folder not read yet (dependency / build folder): the list asks for it with `listDir` when opened. */
  lazy?: boolean;
}

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

function normalizeRealKey(realPath: string): string {
  const resolved = path.resolve(realPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function resolveRealPath(targetPath: string): string | null {
  const abs = path.resolve(targetPath);
  try {
    return fs.realpathSync(abs);
  } catch {
    try {
      if (fs.lstatSync(abs).isSymbolicLink()) return null;
    } catch {
      // Target does not exist yet: resolve the nearest existing ancestor below.
    }
    const tail: string[] = [];
    let cur = abs;
    while (true) {
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.unshift(path.basename(cur));
      cur = parent;
      try {
        const realAncestor = fs.realpathSync(cur);
        return path.join(realAncestor, ...tail);
      } catch {
        try {
          if (fs.lstatSync(cur).isSymbolicLink()) return null;
        } catch {
          // Keep walking up until an existing ancestor is found.
        }
      }
    }
  }
}

export function isInsideRoot(targetPath: string, rootDir: string): boolean {
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(path.resolve(rootDir));
  } catch {
    return false;
  }
  const realTarget = resolveRealPath(targetPath);
  if (!realTarget) return false;
  let normalizedRoot = path.resolve(realRoot);
  let normalizedTarget = path.resolve(realTarget);
  if (process.platform === 'win32') {
    normalizedRoot = normalizedRoot.toLowerCase();
    normalizedTarget = normalizedTarget.toLowerCase();
  }
  const rootWithSep = normalizedRoot.endsWith(path.sep) ? normalizedRoot : normalizedRoot + path.sep;
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(rootWithSep);
}

/** Return filesystem metadata without a separate existence probe. */
export async function statAsync(fsPath: string): Promise<fs.Stats | undefined> {
  try {
    return await fs.promises.stat(fsPath);
  } catch {
    return undefined;
  }
}

/**
 * Walk a workspace folder into the file-tree shape used by both the webview and sidebar.
 * Resolves in-root symbolic links to files/directories while guarding against cycles and
 * out-of-root escapes.
 */
export async function walkSpecTree(
  dirPath: string,
  rootPath: string,
  prefix = '',
  isExcluded: (relPath: string) => boolean = () => false,
  depth = Infinity,
  lazy: LazyDirMatcher | null = null,
  ancestors?: Set<string>
): Promise<FileTreeNode[]> {
  let visited = ancestors;
  if (!visited) {
    visited = new Set<string>();
    try {
      visited.add(normalizeRealKey(fs.realpathSync(dirPath)));
    } catch {
      // If realpath fails, readdir below will also fail and return [].
    }
  }

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs: FileTreeNode[] = [];
  const files: FileTreeNode[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const rel = normalizeSlashes(path.relative(rootPath, fullPath));
    if (isExcluded(rel)) continue;
    const nodePath = prefix ? `${prefix}/${rel}` : rel;

    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    let realDirKey: string | null = null;

    if (entry.isSymbolicLink()) {
      if (!isInsideRoot(fullPath, rootPath)) continue;
      const st = await statAsync(fullPath);
      if (!st) continue;
      isDir = st.isDirectory();
      isFile = st.isFile();
      if (isDir) {
        try {
          realDirKey = normalizeRealKey(fs.realpathSync(fullPath));
        } catch {
          continue;
        }
      }
    }

    if (isDir) {
      if (depth <= 1 || lazy?.isLazyDir(rel)) {
        dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children: [], lazy: true });
        continue;
      }
      if (realDirKey && visited.has(realDirKey)) {
        dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children: [] });
        continue;
      }
      const nextVisited = realDirKey ? new Set([...visited, realDirKey]) : visited;
      const children = await walkSpecTree(fullPath, rootPath, prefix, isExcluded, depth - 1, lazy, nextVisited);
      dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children });
    } else if (isFile) {
      files.push({ name: entry.name, path: nodePath, kind: 'file' });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}
