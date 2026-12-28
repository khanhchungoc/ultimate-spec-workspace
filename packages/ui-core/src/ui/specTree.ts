/**
 * Rows of the sidebar's Specs section, and the spec icons of the file list.
 * The Specs tree is drawn by the file list itself (`fileBrowser.ts`): this module only turns
 * the specs into tree nodes and gives the parts that a file row does not have.
 */
import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { SPEC_LEVELS, columnOf, folderLevel, type SpecItem, type SpecLevel, type StatusSetup } from '../specBoard.ts';
import { ALL_SPECS, type SpecModel, type SpecNode } from '../specView.ts';
import { TREE_ICON, TREE_SPACER_HTML, iconSvg, treeChevronHtml, treeFileIconHtml, type IconName } from './icons.ts';
import { baseName, parentDir } from './fileManage.ts';

export interface SpecRow {
  /** Board scope: the item key or a group. */
  key: string;
  level: SpecLevel | null;
  /** Short ID; the full one is in the hint. */
  id: string;
  /** What the row's file actions work on. Null for groups. */
  target: { path: string; isDir: boolean } | null;
  /** The anchor of an item inside a file. Null opens the whole file. */
  heading: string | null;
  icon: { name: IconName; tone: string; label: string };
  /** Hint: the full ID, the status, and how many stories below are closed. */
  title: string;
  /** A file or folder that belongs to an item. It is no spec itself. */
  file?: true;
}

export type SpecTreeNode = FileTreeNode & { spec: SpecRow };

/** Tree paths of spec rows start with this, so they never equal a file path. */
const ROOT = ':specs';
export const isSpecPath = (path: string): boolean => path.startsWith(`${ROOT}/`);

const LEVEL_LABEL: Readonly<Record<SpecLevel, string>> = { initiative: 'Initiative', epic: 'Epic', feature: 'Feature', story: 'Story' };
const STATES = {
  open: { name: 'state-open', tone: 'open', label: 'Open' },
  progress: { name: 'state-progress', tone: 'progress', label: 'In progress' },
  closed: { name: 'state-closed', tone: 'closed', label: 'Closed' },
  none: { name: 'state-none', tone: 'none', label: 'Uncategorized' },
} as const;

export const levelIcon = (level: SpecLevel): SpecRow['icon'] => ({ name: `spec-${level}`, tone: level, label: LEVEL_LABEL[level] });

/** A story shows its state, all other items show their level. */
export const specItemIcon = (item: SpecItem, statuses: StatusSetup): SpecRow['icon'] =>
  item.level === 'story' ? STATES[columnOf(item.status, statuses) ?? 'none'] : levelIcon(item.level);

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;

/** The files of an item as rows, folders first. `files` are all below `folder`. */
function fileRows(folder: string, files: readonly string[], parentPath: string): SpecTreeNode[] {
  const inside = new Map<string, string[]>();
  for (const file of files) {
    const [name, ...rest] = file.slice(folder.length + 1).split('/');
    if (!inside.has(name)) inside.set(name, []);
    if (rest.length > 0) inside.get(name)!.push(file);
  }
  const isDir = (name: string): boolean => inside.get(name)!.length > 0;
  return [...inside.keys()]
    .sort((a, b) => Number(isDir(b)) - Number(isDir(a)) || byName(a, b))
    .map((name) => {
      const target = { path: `${folder}/${name}`, isDir: isDir(name) };
      const path = `${parentPath}/${encodeURIComponent(name)}`;
      return {
        name,
        path,
        kind: target.isDir ? 'dir' : 'file',
        ...(target.isDir ? { children: fileRows(target.path, inside.get(name)!, path) } : {}),
        spec: { key: target.path, level: null, id: '', target, heading: null, icon: { name: 'files', tone: 'group', label: '' }, title: target.path, file: true },
      };
    });
}

/**
 * A row's path is the path of its parent row plus its own part. Opening, closing, the filter and
 * the saved open folders then work as they do for folders.
 */
export function buildSpecTree(model: SpecModel, files: SpecFiles = new Map()): SpecTreeNode[] {
  const row = (node: SpecNode, parentPath: string): SpecTreeNode => {
    const { item } = node;
    const path = `${parentPath}/${encodeURIComponent(node.key)}`;
    const isStory = item?.level === 'story';
    const own = files.get(node.key);
    const children = node.key === ALL_SPECS ? [] : [...node.children.map((child) => row(child, path)), ...(own ? fileRows(own.folder, own.files, path) : [])];
    return {
      name: node.title,
      path,
      kind: children.length > 0 ? 'dir' : 'file',
      ...(children.length > 0 ? { children } : {}),
      spec: {
        key: node.key,
        level: item?.level ?? null,
        id: model.shortIds.get(node.key) ?? '',
        target: item ? { path: item.path ?? item.key, isDir: item.path === null } : null,
        heading: item?.heading ?? null,
        icon: !item
          ? { name: node.key === ALL_SPECS ? 'blocks' : 'minus', tone: 'group', label: '' }
          : specItemIcon(item, model.statuses),
        title: [
          item?.id,
          item?.title,
          item?.status,
          isStory || node.stories.length === 0 ? '' : `${node.closed} of ${node.stories.length} closed`,
        ].filter(Boolean).join(' · '),
      },
    };
  };
  return model.items.size > 0 ? [row(model.all, ROOT), ...model.all.children.map((child) => row(child, ROOT))] : [];
}

/** Every row that shows this board scope or this file. */
export function findSpecRows(nodes: readonly SpecTreeNode[], matches: (row: SpecRow) => boolean): SpecTreeNode[] {
  return nodes.flatMap((node) => [
    ...(matches(node.spec) ? [node] : []),
    ...findSpecRows((node.children ?? []) as SpecTreeNode[], matches),
  ]);
}

export function specIconHtml(icon: SpecRow['icon']): string {
  const label = icon.label ? `<span class="sb-sr-only">${icon.label}: </span>` : '';
  return `<span class="sb-tree-type-icon sb-tree-spec-icon" data-spec-tone="${icon.tone}" aria-hidden="true">${iconSvg(icon.name, TREE_ICON)}</span>${label}`;
}

/** What stands before the title: the arrow, the icon and the ID. */
export function specRowLeadHtml(spec: SpecRow, expanded: boolean | null): string {
  const id = spec.id ? `<span class="sb-tree-spec-id">${escapeHtml(spec.id)}</span>` : '';
  const icon = !spec.file || !spec.target
    ? specIconHtml(spec.icon)
    : spec.target.isDir
      ? `<span class="sb-tree-type-icon sb-tree-folder-icon" aria-hidden="true">${iconSvg(expanded ? 'folder-open' : 'folder', TREE_ICON)}</span>`
      : treeFileIconHtml(spec.target.path);
  return `${expanded === null ? TREE_SPACER_HTML : treeChevronHtml(expanded)}${icon}${id}`;
}

export function specRowAttrs(spec: SpecRow): string {
  const target = spec.target
    ? ` data-spec-path="${escapeHtml(spec.target.path)}"${spec.target.isDir ? ' data-spec-dir="1"' : ''}`
    : '';
  const heading = spec.heading ? ` data-spec-heading="${escapeHtml(spec.heading)}"` : '';
  return ` data-spec-key="${escapeHtml(spec.key)}"${spec.level === 'story' ? ' data-spec-story="1"' : ''}${spec.file ? ' data-spec-file="1"' : ''}${target}${heading}`;
}

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** The folder named after each item, such as the folder of an epic with its file inside. */
export function specFolders(items: Iterable<SpecItem>): Map<string, SpecItem> {
  const folders = new Map<string, SpecItem>();
  for (const item of items) {
    const { key, path, id, heading } = item;
    if (!path) {
      folders.set(key, item);
      continue;
    }
    // A folder is named after a file, not after a part of one.
    if (heading !== null) continue;
    const folder = parentDir(path);
    const name = plain(baseName(folder));
    const stem = plain(baseName(path).split('.')[0]);
    const named = name && (stem.startsWith(name) || name.startsWith(stem) || (id !== '' && name.includes(plain(id))));
    if (named && folderLevel(folder) === undefined && !folders.has(folder)) folders.set(folder, item);
  }
  return folders;
}

/** The other files in the own folder of an item, by the key of the item. */
export type SpecFiles = ReadonlyMap<string, { folder: string; files: string[] }>;

/**
 * Finds what belongs to each item that is a folder: its files and those of its subfolders, without other specs and
 * their own files. A folder with another spec of the same or a higher level directly in it is a group, not the folder of one item.
 */
export function specFiles(items: readonly SpecItem[], paths: Iterable<string>): SpecFiles {
  const specs = new Set(items.flatMap((item) => item.path ?? []));
  /** The levels of the files directly in each folder. */
  const levelsIn = new Map<string, number[]>();
  for (const { path, heading, level } of items) {
    if (!path || heading !== null) continue;
    const levels = levelsIn.get(parentDir(path));
    if (levels) levels.push(SPEC_LEVELS.indexOf(level));
    else levelsIn.set(parentDir(path), [SPEC_LEVELS.indexOf(level)]);
  }
  const ownerOf = new Map<string, string>();
  for (const [folder, item] of specFolders(items)) {
    const rivals = (levelsIn.get(folder) ?? []).filter((level) => level <= SPEC_LEVELS.indexOf(item.level)).length;
    if (rivals <= (item.path ? 1 : 0)) ownerOf.set(folder, item.key);
  }
  const found = new Map<string, { folder: string; files: string[] }>();
  if (ownerOf.size === 0) return found;
  for (const path of paths) {
    if (specs.has(path)) continue;
    for (let folder = parentDir(path); folder; folder = parentDir(folder)) {
      const key = ownerOf.get(folder);
      if (key === undefined) continue;
      // Hidden files, such as `.DS_Store`.
      if (path.slice(folder.length).includes('/.')) break;
      const own = found.get(key);
      if (own) own.files.push(path);
      else found.set(key, { folder, files: [path] });
      break;
    }
  }
  for (const own of found.values()) own.files.sort(byName);
  return found;
}
