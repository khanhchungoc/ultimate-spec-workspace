import { execFile } from 'child_process';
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
  /** True when marked hidden by the OS (e.g. Windows Hidden attribute / macOS hidden flag). */
  hidden?: boolean;
}

function listOsHiddenNames(dirPath: string): Promise<Set<string>> {
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      execFile(
        'cmd.exe',
        ['/d', '/s', '/c', 'dir /a:h /b'],
        { cwd: dirPath, encoding: 'utf8', timeout: 2000, windowsHide: true },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(new Set());
            return;
          }
          resolve(
            new Set(
              stdout
                .split(/\r?\n/)
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean)
            )
          );
        }
      );
    });
  }
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      execFile(
        'find',
        ['.', '-maxdepth', '1', '-mindepth', '1', '-flags', '+hidden'],
        { cwd: dirPath, encoding: 'utf8', timeout: 2000 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(new Set());
            return;
          }
          resolve(
            new Set(
              stdout
                .split(/\r?\n/)
                .map((s) => s.trim().replace(/^\.\//, ''))
                .filter(Boolean)
            )
          );
        }
      );
    });
  }
  return Promise.resolve(new Set());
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

function isPathWithin(candidatePath: string, rootPath: string): boolean {
  const normalizedRoot = normalizeRealKey(rootPath);
  const normalizedTarget = normalizeRealKey(candidatePath);
  const rootWithSep = normalizedRoot.endsWith(path.sep) ? normalizedRoot : normalizedRoot + path.sep;
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(rootWithSep);
}

export function isInsideRoot(targetPath: string, rootDir: string): boolean {
  if (isPathWithin(targetPath, rootDir)) return true;
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(path.resolve(rootDir));
  } catch {
    return false;
  }
  const realTarget = resolveRealPath(targetPath);
  if (!realTarget) return false;
  return isPathWithin(realTarget, realRoot);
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
 * Resolves symbolic links (including external targets) to files/directories while guarding
 * against cycles and skipping broken links.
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
  let osHiddenNames: Set<string>;
  try {
    [entries, osHiddenNames] = await Promise.all([
      fs.promises.readdir(dirPath, { withFileTypes: true }),
      listOsHiddenNames(dirPath),
    ]);
  } catch {
    return [];
  }

  const isOsHidden = (name: string): boolean =>
    osHiddenNames.has(process.platform === 'win32' ? name.toLowerCase() : name);

  const dirs: FileTreeNode[] = [];
  const files: FileTreeNode[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const rel = normalizeSlashes(path.relative(rootPath, fullPath));
    if (isExcluded(rel)) continue;
    const nodePath = prefix ? `${prefix}/${rel}` : rel;
    const hidden = isOsHidden(entry.name);

    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    let realDirKey: string | null = null;

    if (entry.isSymbolicLink()) {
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
        dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children: [], lazy: true, ...(hidden ? { hidden: true } : {}) });
        continue;
      }
      if (realDirKey && visited.has(realDirKey)) {
        dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children: [], ...(hidden ? { hidden: true } : {}) });
        continue;
      }
      const nextVisited = realDirKey ? new Set([...visited, realDirKey]) : visited;
      const children = await walkSpecTree(fullPath, rootPath, prefix, isExcluded, depth - 1, lazy, nextVisited);
      dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children, ...(hidden ? { hidden: true } : {}) });
    } else if (isFile) {
      files.push({ name: entry.name, path: nodePath, kind: 'file', ...(hidden ? { hidden: true } : {}) });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}
