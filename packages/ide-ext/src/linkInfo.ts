/** Tells where a symbolic link leads (plain Node, no `vscode` import). */
import * as fs from 'fs';
import * as path from 'path';
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';

export type LinkInfo = NonNullable<FileTreeNode['link']>;

function realOf(target: string): string {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return path.resolve(target);
  }
}

/**
 * Makes the `link` field of a tree node from the real path of its target. The workspace folders are
 * compared by their real paths, and the deepest one wins. `path.relative` ignores case on Windows.
 */
export function createLinkDescriber(roots: readonly { rootPath: string; prefix: string }[]): (target: string) => LinkInfo {
  let realRoots: { real: string; prefix: string }[] | undefined;
  return (target) => {
    realRoots ??= roots
      .map(({ rootPath, prefix }) => ({ real: realOf(rootPath), prefix }))
      .sort((a, b) => b.real.length - a.real.length);
    const real = realOf(target);
    for (const root of realRoots) {
      const rel = path.relative(root.real, real);
      if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) continue;
      const inside = [root.prefix, rel.replace(/\\/g, '/')].filter(Boolean).join('/');
      return { real, inside };
    }
    return { real };
  };
}
