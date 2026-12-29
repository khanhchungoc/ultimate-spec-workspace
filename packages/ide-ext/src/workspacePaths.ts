/**
 * Which files a path from a page names. Without `vscode`, so tests use the same rules as the extension.
 * With several workspace folders, each path starts with the prefix of its folder.
 */
import * as path from 'path';
import { isInsideRoot, statAsync } from './specTree.ts';
import type { WorkspaceRootDescriptor } from './workspaceTreeIndex.ts';

export interface ResolvedWorkspacePath {
  rootDir: string;
  resolved: string;
}

/** `roots`: one for each workspace folder. A single one has no prefix in its paths. */
export function resolveInRoots(relPath: string, roots: readonly WorkspaceRootDescriptor[]): ResolvedWorkspacePath | null {
  if (!relPath || path.isAbsolute(relPath)) return null;
  let rootDir = roots[0].rootPath;
  let inner = relPath;
  if (roots.length > 1) {
    const normalized = relPath.replace(/\\/g, '/');
    const slashIdx = normalized.indexOf('/');
    if (slashIdx <= 0) return null;
    const prefix = normalized.slice(0, slashIdx);
    inner = normalized.slice(slashIdx + 1);
    const root = roots.find((r) => r.prefix === prefix);
    if (!inner || path.isAbsolute(inner) || !root) return null;
    rootDir = root.rootPath;
  }
  const resolved = path.resolve(rootDir, inner);
  return isInsideRoot(resolved, rootDir) ? { rootDir, resolved } : null;
}

/** A path to read: next to its document, or at the top of the folder. `resolve` is `resolveInRoots` of the workspace. */
export async function resolveReadable(
  relPath: string,
  docRelativePath: string | undefined,
  currentRelPath: string,
  resolve: (rel: string) => ResolvedWorkspacePath | null
): Promise<ResolvedWorkspacePath | null> {
  if (!relPath || path.isAbsolute(relPath)) return null;

  if (docRelativePath) {
    const docTarget = resolve(docRelativePath);
    if (docTarget) {
      const docRelResolved = path.resolve(path.dirname(docTarget.resolved), relPath);
      if (isInsideRoot(docRelResolved, docTarget.rootDir) && (await statAsync(docRelResolved))) {
        return { rootDir: docTarget.rootDir, resolved: docRelResolved };
      }
      const rootRelResolved = path.resolve(docTarget.rootDir, relPath);
      if (isInsideRoot(rootRelResolved, docTarget.rootDir) && (await statAsync(rootRelResolved))) {
        return { rootDir: docTarget.rootDir, resolved: rootRelResolved };
      }
    }
    const direct = resolve(relPath);
    if (direct && (await statAsync(direct.resolved))) {
      return direct;
    }
    return null;
  }

  const direct = resolve(relPath);
  if (direct && (await statAsync(direct.resolved))) {
    return direct;
  }

  if (currentRelPath) {
    const docTarget = resolve(currentRelPath);
    if (docTarget) {
      const resolved = path.resolve(path.dirname(docTarget.resolved), relPath);
      if (isInsideRoot(resolved, docTarget.rootDir)) {
        return { rootDir: docTarget.rootDir, resolved };
      }
    }
  }

  return direct;
}
