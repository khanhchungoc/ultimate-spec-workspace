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
  /** True when the entry is a symbolic link. */
  symlink?: boolean;
  /** True for a top-level folder of a multi-root workspace (never for an ordinary folder). */
  workspaceRoot?: boolean;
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

/** Stable slash-normalized token representing an explicitly opened external file. */
export function externalFileToken(fsPath: string): string {
  return normalizeSlashes(path.resolve(fsPath));
}

/**
 * Resolves `relPath` ONLY when it matches the explicitly opened `externalFilePath`.
 * Prevents arbitrary absolute-path reads while letting an external custom-editor tab read/save its own file.
 */
export function resolveExternalFilePath(
  relPath: string,
  externalFilePath: string
): { rootDir: string; resolved: string } | null {
  if (!relPath || !externalFilePath) return null;
  const resolved = path.resolve(externalFilePath);
  if (normalizeSlashes(relPath) !== normalizeSlashes(resolved)) return null;
  return { rootDir: path.dirname(resolved), resolved };
}

/**
 * Resolves a relative asset/link (`relPath`) referenced from an explicitly opened external document,
 * staying inside that external document's parent folder.
 */
export function resolveExternalAssetPath(
  relPath: string,
  docRelativePath: string | undefined,
  externalFilePath: string
): { rootDir: string; resolved: string } | null {
  if (!relPath || path.isAbsolute(relPath) || !externalFilePath) return null;
  const resolvedExternal = path.resolve(externalFilePath);
  const externalTok = normalizeSlashes(resolvedExternal);
  if (docRelativePath && normalizeSlashes(docRelativePath) !== externalTok) return null;
  const rootDir = path.dirname(resolvedExternal);
  const resolved = path.resolve(rootDir, relPath);
  return isInsideRoot(resolved, rootDir) ? { rootDir, resolved } : null;
}

/** Return filesystem metadata without a separate existence probe. */
export async function statAsync(fsPath: string): Promise<fs.Stats | undefined> {
  try {
    return await fs.promises.stat(fsPath);
  } catch {
    return undefined;
  }
}

export interface WalkSpecTreeOptions {
  /**
   * Directories currently expanded in the UI (ancestors are included automatically).
   * Used by `shallow` (to stop at collapsed dirs) and `includeOsHidden: 'expanded'`.
   */
  expandedDirs?: ReadonlySet<string>;
  /**
   * When `true`, only recurse into root and directories in `expandedDirs` (plus ancestors).
   * Other directories become `lazy: true` without reading their contents.
   */
  shallow?: boolean;
  /**
   * Whether to query OS hidden attributes (`cmd.exe` on Windows, `find` on macOS).
   * - `true` (default): check every visited folder.
   * - `'expanded'`: check only root and directories present in `expandedDirs`.
   * - `false`: skip OS hidden attribute checks entirely (for background path indexing).
   */
  includeOsHidden?: boolean | 'expanded';
  /** Max concurrent directory I/O operations across the walk (default 8). */
  concurrency?: number;
  /** Yield to the event loop every N directories (default 25, 0 to disable). */
  yieldEvery?: number;
}

interface WalkContext {
  walkTargets: Set<string> | null;
  shallow: boolean;
  osHiddenMode: boolean | 'expanded';
  acquire: () => Promise<void>;
  release: () => void;
  tickYield: () => Promise<void>;
}

/** Expand `dirs` into a set containing each directory and all its ancestor paths. */
export function expandAncestorPaths(dirs: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const raw of dirs) {
    const clean = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const parts = clean.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      out.add(parts.slice(0, i).join('/'));
    }
  }
  return out;
}

function createWalkContext(opts?: WalkSpecTreeOptions): WalkContext {
  const concurrency = Math.max(1, opts?.concurrency ?? 8);
  const yieldEvery = Math.max(0, opts?.yieldEvery ?? 25);
  let active = 0;
  const waiters: Array<() => void> = [];
  let visitedDirs = 0;

  const acquire = (): Promise<void> => {
    if (active < concurrency) {
      active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      waiters.push(() => {
        active++;
        resolve();
      });
    });
  };

  const release = (): void => {
    active--;
    const next = waiters.shift();
    if (next) next();
  };

  const tickYield = async (): Promise<void> => {
    if (yieldEvery <= 0) return;
    visitedDirs++;
    if (visitedDirs > 1 && visitedDirs % yieldEvery === 1) {
      await new Promise<void>((r) => setImmediate(r));
    }
  };

  return {
    walkTargets: opts?.expandedDirs ? expandAncestorPaths(opts.expandedDirs) : null,
    shallow: Boolean(opts?.shallow),
    osHiddenMode: opts?.includeOsHidden ?? true,
    acquire,
    release,
    tickYield,
  };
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
  ancestors?: Set<string>,
  opts?: WalkSpecTreeOptions,
  ctx?: WalkContext,
  currentNodePath = ''
): Promise<FileTreeNode[]> {
  const walkCtx = ctx ?? createWalkContext(opts);
  let visited = ancestors;
  if (!visited) {
    visited = new Set<string>();
    try {
      visited.add(normalizeRealKey(fs.realpathSync(dirPath)));
    } catch {
      // If realpath fails, readdir below will also fail and return [].
    }
  }

  await walkCtx.tickYield();

  let entries: fs.Dirent[];
  let osHiddenNames = new Set<string>();
  const pendingChildDirs: Array<{
    name: string;
    fullPath: string;
    nodePath: string;
    hidden: boolean;
    symlink: boolean;
    nextVisited: Set<string>;
  }> = [];
  const dirs: FileTreeNode[] = [];
  const files: FileTreeNode[] = [];

  // Hold the concurrency permit only for this directory's own filesystem/OS calls,
  // releasing before recursing into children so nested folders cannot deadlock.
  await walkCtx.acquire();
  try {
    try {
      entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    } catch {
      return [];
    }

    const checkHidden =
      entries.length > 0 &&
      (walkCtx.osHiddenMode === true ||
        (walkCtx.osHiddenMode === 'expanded' &&
          (currentNodePath === '' || currentNodePath === prefix || Boolean(walkCtx.walkTargets?.has(currentNodePath)))));

    if (checkHidden) {
      osHiddenNames = await listOsHiddenNames(dirPath);
    }

    const isOsHidden = (name: string): boolean =>
      osHiddenNames.has(process.platform === 'win32' ? name.toLowerCase() : name);

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const rel = normalizeSlashes(path.relative(rootPath, fullPath));
      if (isExcluded(rel)) continue;
      const nodePath = prefix ? `${prefix}/${rel}` : rel;
      const hidden = isOsHidden(entry.name);

      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      const isSymlink = entry.isSymbolicLink();
      let realDirKey: string | null = null;

      if (isSymlink) {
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
        const symlinkProp = isSymlink ? { symlink: true } : {};
        const shallowSkip = walkCtx.shallow && !walkCtx.walkTargets?.has(nodePath);
        if (depth <= 1 || lazy?.isLazyDir(rel) || shallowSkip) {
          dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children: [], lazy: true, ...(hidden ? { hidden: true } : {}), ...symlinkProp });
          continue;
        }
        if (realDirKey && visited.has(realDirKey)) {
          dirs.push({ name: entry.name, path: nodePath, kind: 'dir', children: [], ...(hidden ? { hidden: true } : {}), ...symlinkProp });
          continue;
        }
        const nextVisited = realDirKey ? new Set([...visited, realDirKey]) : visited;
        pendingChildDirs.push({ name: entry.name, fullPath, nodePath, hidden, symlink: isSymlink, nextVisited });
      } else if (isFile) {
        files.push({
          name: entry.name,
          path: nodePath,
          kind: 'file',
          ...(hidden ? { hidden: true } : {}),
          ...(isSymlink ? { symlink: true } : {}),
        });
      }
    }
  } finally {
    walkCtx.release();
  }

  if (pendingChildDirs.length > 0) {
    const childNodes = await Promise.all(
      pendingChildDirs.map(async (child) => {
        const children = await walkSpecTree(
          child.fullPath,
          rootPath,
          prefix,
          isExcluded,
          depth - 1,
          lazy,
          child.nextVisited,
          opts,
          walkCtx,
          child.nodePath
        );
        return {
          name: child.name,
          path: child.nodePath,
          kind: 'dir' as const,
          children,
          ...(child.hidden ? { hidden: true } : {}),
          ...(child.symlink ? { symlink: true } : {}),
        };
      })
    );
    dirs.push(...childNodes);
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}

/**
 * First path segment for each folder of a multi-root workspace: its name, or "name (2)" when an
 * earlier folder has the same name, so a path always points to exactly one folder.
 */
export function uniqueFolderPrefixes(names: readonly string[]): string[] {
  const taken = new Set(names);
  const seen = new Set<string>();
  return names.map((name) => {
    if (!seen.has(name)) {
      seen.add(name);
      return name;
    }
    let n = 2;
    while (taken.has(`${name} (${n})`)) n++;
    const unique = `${name} (${n})`;
    taken.add(unique);
    return unique;
  });
}

/** Which workspace folder a path names, or -1: only a multi-root workspace has removable folders. */
export function removableRootIndex(prefixes: readonly string[], dirPath: string): number {
  return prefixes.length > 1 ? prefixes.indexOf(dirPath.replace(/^\/+|\/+$/g, '')) : -1;
}
