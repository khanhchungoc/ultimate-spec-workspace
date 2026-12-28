/** Tells where a symbolic link leads (plain Node, no `vscode` import). */
import * as fs from 'fs';
import * as path from 'path';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';

export type LinkInfo = NonNullable<FileTreeNode['link']>;

export function realOf(target: string): string {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return path.resolve(target);
  }
}

/** True if `target` is `folder` or inside it. `path.relative` ignores case on Windows. */
export function contains(folder: string, target: string): boolean {
  const rel = path.relative(folder, target);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function isFolder(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** The nearest folder with a `.git` entry, from `folder` upwards. */
function repositoryOf(folder: string, known: Map<string, string | undefined>): string | undefined {
  if (known.has(folder)) return known.get(folder);
  const parent = path.dirname(folder);
  const found = fs.existsSync(path.join(folder, '.git')) ? folder : parent === folder ? undefined : repositoryOf(parent, known);
  known.set(folder, found);
  return found;
}

/**
 * The highest folder from `folder` up to its repository that holds no workspace folder, so that
 * a folder to add is never one around the workspace.
 */
function topOf(folder: string, roots: readonly string[], known: Map<string, string | undefined>): string | undefined {
  const repository = repositoryOf(folder, known);
  if (!repository) return undefined;
  let top: string | undefined;
  for (let at = folder; !roots.some((root) => contains(at, root)); at = path.dirname(at)) {
    top = at;
    if (at === repository) break;
  }
  return top;
}

/**
 * Makes the `link` field of a tree node from the real path of its target. The workspace folders are
 * compared by their real paths, and the deepest one wins. `allowed` are real paths outside the
 * workspace that the user lets the specs read.
 */
export function createLinkDescriber(
  roots: readonly { rootPath: string; prefix: string }[],
  allowed: readonly string[] = []
): (target: string) => LinkInfo {
  let realRoots: { real: string; prefix: string }[] | undefined;
  const repositories = new Map<string, string | undefined>();
  return (target) => {
    realRoots ??= roots
      .map(({ rootPath, prefix }) => ({ real: realOf(rootPath), prefix }))
      .sort((a, b) => b.real.length - a.real.length);
    const real = realOf(target);
    const root = realRoots.find((found) => contains(found.real, real));
    if (root) {
      const inside = [root.prefix, path.relative(root.real, real).replace(/\\/g, '/')].filter(Boolean).join('/');
      return { real, inside };
    }
    if (realRoots.some((found) => contains(real, found.real))) return { real, around: true };
    const top = topOf(isFolder(real) ? real : path.dirname(real), realRoots.map((found) => found.real), repositories);
    const isAllowed = allowed.some((found) => contains(found, real));
    return { real, ...(top ? { top } : {}), ...(isAllowed ? { allowed: true } : {}) };
  };
}
