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
  /** The real folder of the link (of its file for a file link). */
  real: string;
  /** Where the link leads. */
  target: string;
  /** See `FileTreeNode.link.top`. */
  top?: string;
  around?: boolean;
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

/** The real path of a file behind an allowed link that leads outside, with a mark so it is no workspace path. */
function allowedKey(path: string, links: SpecLinks): string | null {
  const found = linkOf(path, links);
  if (!found?.[1].allowed) return null;
  const [at, { real }] = found;
  // The part after the link is split too, so that a link to a folder deeper down gives the same key.
  return ['', ...segments(`${real}/${path.slice(at.length + 1)}`)].join('\0');
}

/** The outside link that `path` is, or is inside. */
export function outsideLinkAt(path: string, links: SpecLinks): { link: string; info: SpecLink } | null {
  const found = linkOf(path, links);
  return found && found[1].inside === undefined ? { link: found[0], info: found[1] } : null;
}

/** From any path of a file to the one in `chosen`, so that a file is found under the path through a link. */
export function specAlias(chosen: readonly string[], links: SpecLinks): (path: string) => string {
  const keyOf = (path: string): string => realSpecPath(path, links) ?? allowedKey(path, links) ?? path;
  const byReal = new Map(chosen.map((path) => [keyOf(path), path]));
  return (path) => byReal.get(keyOf(path)) ?? path;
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
 * Files outside the workspace are not in `paths` of the answer, so they are not read, unless the user
 * allowed their link.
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
    const real = realSpecPath(path, links) ?? allowedKey(path, links);
    if (real === null) {
      if (!MARKDOWN_RE.test(path)) continue;
      const [link, info] = linkOf(path, links)!;
      let row = outside.get(link);
      if (!row) {
        const isFile = link === path;
        const folder = isFile ? info.real.slice(0, Math.max(info.real.lastIndexOf('/'), info.real.lastIndexOf('\\'))) : info.real;
        outside.set(link, (row = { link, real: folder, target: info.real, top: info.top, around: info.around, isFile, files: [] }));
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

/** One folder to add to the workspace, for one or more outside links. */
export interface OutsideGroup {
  real: string;
  /** The paths of the links, sorted. */
  links: string[];
  /** Its Markdown files. A file behind two links counts once. */
  count: number;
  /** No link leads to the folder itself, so it can hold files that no link shows. */
  broad: boolean;
}

/** The segments of a real path, of Windows or not. */
const segments = (path: string): string[] => path.replace(/(.)[\\/]+$/, '$1').split(/[\\/]/).filter((part, i) => part !== '' || i === 0);

const isWithin = (parts: readonly string[], folder: readonly string[]): boolean => folder.every((part, i) => part === parts[i]);

/** The closest folder that holds all of them, in the text of the first one. */
function commonParent(paths: readonly string[]): string {
  const all = paths.map(segments);
  let shared = all[0].length;
  for (const parts of all) {
    let same = 0;
    while (same < shared && parts[same] === all[0][same]) same++;
    shared = same;
  }
  if (shared === all[0].length) return paths[0];
  // The segments and the separators between them.
  const text = paths[0].split(/([\\/])/);
  const folder = text.slice(0, shared * 2 - 1).join('');
  // A root keeps its separator: `/` or `C:\`.
  return folder === '' || folder.endsWith(':') ? folder + text[1] : folder;
}

/**
 * Links with the same `top` share their closest common folder. A folder that is equal to or inside
 * the folder of another group joins that group. A link alone keeps its own folder. A link to a folder
 * around the workspace is left out: that folder is never one to add.
 */
export function groupOutsideLinks(outside: readonly OutsideLink[]): OutsideGroup[] {
  const together = new Map<string, OutsideLink[]>();
  for (const link of outside) {
    if (link.around) continue;
    const key = link.top ? `top:${link.top}` : `own:${link.real}`;
    together.set(key, [...(together.get(key) ?? []), link]);
  }

  const groups: { real: string; parts: string[]; members: OutsideLink[] }[] = [];
  const found = [...together.values()].map((members) => {
    const real = commonParent(members.map((link) => link.real));
    return { real, parts: segments(real), members };
  });
  // Shallow folders first, so each one finds the group around it.
  for (const next of found.sort((a, b) => a.parts.length - b.parts.length)) {
    const around = groups.find((group) => isWithin(next.parts, group.parts));
    if (around) around.members.push(...next.members);
    else groups.push(next);
  }

  return groups
    .map(({ real, parts, members }) => {
      const files = new Set(
        members.flatMap(({ link, target, isFile, files }) =>
          files.map((file) => segments(isFile ? target : `${target}/${file.slice(link.length + 1)}`).join('/'))
        )
      );
      // The folder of a file link holds more than that file.
      const broad = !members.some((link) => !link.isFile && segments(link.real).length === parts.length && isWithin(segments(link.real), parts));
      return { real, links: members.map((link) => link.link).sort((a, b) => a.localeCompare(b)), count: files.size, broad };
    })
    .sort((a, b) => a.real.localeCompare(b.real));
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
