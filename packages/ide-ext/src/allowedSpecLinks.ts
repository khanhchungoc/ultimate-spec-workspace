/**
 * The folders and files outside the workspace that the user lets the specs read, by their real paths.
 * They are kept for this workspace on this computer only, never in files that are shared or synced.
 * A link that is changed to lead elsewhere needs a new approval.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { contains, realOf } from './linkInfo.ts';
import { createInsideCheck } from './safeFiles.ts';

const KEY = 'baSpecBrowser.allowedSpecLinks';
const MAX_LINKS = 1000;

export interface AllowedSpecLinksDeps {
  memento(): { get<T>(key: string): T | undefined; update(key: string, value: unknown): PromiseLike<void> } | undefined;
  roots(): string[];
  /** The path of a workspace path, or null for a refused path. */
  resolve(relPath: string): string | null;
  home?: string;
}

export function createAllowedSpecLinks(deps: AllowedSpecLinksDeps) {
  const list = (): string[] => {
    const stored = deps.memento()?.get<unknown>(KEY);
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : [];
  };
  const save = async (entries: string[] | undefined): Promise<void> => {
    await deps.memento()?.update(KEY, entries);
  };

  /** The messages of a page are not trusted: it names links of the workspace, never a target. */
  function linkFiles(links: unknown): string[] {
    if (!Array.isArray(links) || links.length === 0 || links.length > MAX_LINKS) throw new Error('No links to change');
    return links.map((link) => {
      const file = typeof link === 'string' ? deps.resolve(link) : null;
      if (!file || !fs.lstatSync(file).isSymbolicLink()) throw new Error(`Not a link in this workspace: ${String(link)}`);
      return file;
    });
  }

  return {
    list,
    /** True for a file that the specs can read: inside the workspace, or allowed. */
    reader(): (file: string) => boolean {
      const isInside = createInsideCheck(deps.roots());
      const allowed = list();
      return (file) => {
        if (isInside(file)) return true;
        if (allowed.length === 0) return false;
        const real = realOf(file);
        return allowed.some((entry) => contains(entry, real));
      };
    },
    async allow(links: unknown): Promise<void> {
      const roots = deps.roots().map(realOf);
      const home = realOf(deps.home ?? os.homedir());
      const added = linkFiles(links).map((file) => {
        const real = fs.realpathSync.native(file);
        if (roots.some((root) => contains(root, real))) throw new Error(`This link does not lead outside the workspace: ${real}`);
        const tooWide = path.dirname(real) === real || contains(real, home) || roots.some((root) => contains(real, root));
        if (tooWide) throw new Error(`This folder is too wide to allow, because it holds your project or your home folder: ${real}`);
        return real;
      });
      await save([...new Set([...list(), ...added])]);
    },
    async disallow(links: unknown): Promise<void> {
      const gone = linkFiles(links).map(realOf);
      await save(list().filter((entry) => !gone.some((real) => contains(entry, real))));
    },
    clear: () => save(undefined),
  };
}
