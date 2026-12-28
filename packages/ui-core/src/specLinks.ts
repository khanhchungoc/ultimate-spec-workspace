/**
 * Files behind symbolic links: one file is one spec, and the board tells about the files that are
 * only outside the workspace. The host says in `FileTreeNode.link` where each link leads.
 */
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import { MARKDOWN_RE, type SpecFolderSetup } from '../../shared/src/specs.ts';
import { isKept } from './specBoard.ts';
import type { LevelRow } from './specClues.ts';
import { own } from './specFile.ts';
import { baseName, parentDir } from './ui/fileManage.ts';

export type SpecLink = NonNullable<FileTreeNode['link']>;
/** The links of the file list, by their path in the workspace. */
export type SpecLinks = ReadonlyMap<string, SpecLink>;

/** A link that leads out of the workspace and has Markdown files. */
export interface OutsideLink {
  /** The path of the link in the workspace. */
  link: string;
  /** The real folder to add to the workspace. */
  real: string;
  /** The link is one file, not a folder. */
  isFile: boolean;
  /** Its Markdown files, by their path through the link. */
  files: string[];
}

export function collectSpecLinks(nodes: readonly FileTreeNode[], found = new Map<string, SpecLink>()): Map<string, SpecLink> {
  for (const node of nodes) {
    if (node.link) found.set(node.path, node.link);
    if (node.children) collectSpecLinks(node.children, found);
  }
  return found;
}

/** The deepest link on the way to `path`, so nothing after it is a link. */
function linkOf(path: string, links: SpecLinks): [at: string, link: SpecLink] | null {
  for (let at = path; at; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
    const link = links.get(at);
    if (link) return [at, link];
  }
  return null;
}

/** The path of the same file without links, or null if it is outside the workspace. */
export function realSpecPath(path: string, links: SpecLinks): string | null {
  const found = linkOf(path, links);
  if (!found) return path;
  const [at, { inside }] = found;
  return inside === undefined ? null : [inside, path.slice(at.length + 1)].filter(Boolean).join('/');
}

const isIgnored = (path: string, setup: SpecFolderSetup): boolean => {
  const parts = path.split('/');
  return parts.some((_, i) => own(setup.levels, parts.slice(0, i + 1).join('/')) === 'ignore');
};

/**
 * Keeps one path for each real file: one that the setup does not leave out, then one in the picked
 * folder, then the real path. So a file that only a link shows keeps the path through the link.
 * Files outside the workspace are not in `paths` of the answer, so they are not read.
 */
export function resolveSpecLinks(
  paths: readonly string[],
  links: SpecLinks,
  setup: SpecFolderSetup
): { paths: readonly string[]; outside: OutsideLink[] } {
  if (links.size === 0) return { paths, outside: [] };
  const root = setup.roots?.[0];
  const rank = (path: string, real: string): number =>
    (isKept(path, setup) ? 0 : 4) + (!root || path === root || path.startsWith(`${root}/`) ? 0 : 2) + (path === real ? 0 : 1);
  const best = new Map<string, { path: string; rank: number }>();
  const outside = new Map<string, OutsideLink>();

  for (const path of paths) {
    const real = realSpecPath(path, links);
    if (real === null) {
      if (!MARKDOWN_RE.test(path)) continue;
      const [link, info] = linkOf(path, links)!;
      let row = outside.get(link);
      if (!row) {
        const isFile = link === path;
        const folder = isFile ? info.real.slice(0, Math.max(info.real.lastIndexOf('/'), info.real.lastIndexOf('\\'))) : info.real;
        outside.set(link, (row = { link, real: folder, isFile, files: [] }));
      }
      row.files.push(path);
      continue;
    }
    const next = { path, rank: rank(path, real) };
    const old = best.get(real);
    if (!old || next.rank < old.rank || (next.rank === old.rank && path < old.path)) best.set(real, next);
  }

  const chosen = new Set([...best.values()].map(({ path }) => path));
  return {
    paths: paths.filter((path) => chosen.has(path)),
    // A link in a folder that is left out, or in the folder of a tool, would show nothing anyway.
    outside: [...outside.values()]
      .filter(({ link, isFile }) => !isIgnored(link, setup) && isKept(isFile ? link : `${link}/x`, setup))
      .sort((a, b) => a.link.localeCompare(b.link)),
  };
}

/**
 * Rows of the Spec folders page for the folders of outside links, so that they can be ignored there.
 * Their files are not read, so `levelRows` does not know them. Ignored links stay, to undo that.
 */
export function addLinkRows(
  rows: LevelRow[],
  paths: readonly string[],
  links: SpecLinks,
  setup: SpecFolderSetup,
  dir: string
): LevelRow[] {
  const levels = Object.fromEntries(Object.entries(setup.levels ?? {}).filter(([, level]) => level !== 'ignore'));
  for (const { link, isFile, files } of resolveSpecLinks(paths, links, { levels }).outside) {
    const folder = isFile ? parentDir(link) : link;
    if (!folder || (dir && folder !== dir && !folder.startsWith(`${dir}/`))) continue;
    const row = rows.find((found) => found.folder === folder);
    if (row) row.files = Math.max(row.files, files.length);
    else {
      const examples = files.map(baseName).sort().slice(0, 2);
      rows.push({ folder, files: files.length, examples, guess: null, saved: own(setup.levels, folder) ?? null });
    }
  }
  return rows;
}
