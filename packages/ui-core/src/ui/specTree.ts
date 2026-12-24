/**
 * Rows of the sidebar's Specs section, and the spec icons of the file list.
 * The Specs tree is drawn by the file list itself (`fileBrowser.ts`): this module only turns
 * the specs into tree nodes and gives the parts that a file row does not have.
 */
import type { FileTreeNode } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { SPEC_LEVELS, columnOf, folderLevel, type SpecItem, type SpecLevel, type StatusSetup } from '../specBoard.ts';
import { ALL_SPECS, matchesSpec, type SpecModel, type SpecNode } from '../specView.ts';
import { TREE_ICON, TREE_SPACER_HTML, iconSvg, treeChevronHtml, type IconName } from './icons.ts';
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
  /** Closed and total stories below, such as `2/5`. */
  count: string;
  title: string;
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

const levelIcon = (level: SpecLevel): SpecRow['icon'] => ({ name: `spec-${level}`, tone: level, label: LEVEL_LABEL[level] });

/** A story shows its state, all other items show their level. */
export const specItemIcon = (item: SpecItem, statuses: StatusSetup): SpecRow['icon'] =>
  item.level === 'story' ? STATES[columnOf(item.status, statuses) ?? 'none'] : levelIcon(item.level);

/**
 * A row's path is the path of its parent row plus its own part. Opening, closing, the filter and
 * the saved open folders then work as they do for folders.
 */
export function buildSpecTree(model: SpecModel): SpecTreeNode[] {
  const row = (node: SpecNode, parentPath: string): SpecTreeNode => {
    const { item } = node;
    const path = `${parentPath}/${encodeURIComponent(node.key)}`;
    const isStory = item?.level === 'story';
    const children = node.key === ALL_SPECS ? [] : node.children.map((child) => row(child, path));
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
        count: isStory || node.stories.length === 0 ? '' : `${node.closed}/${node.stories.length}`,
        title: item ? [item.id, item.title, item.status].filter(Boolean).join(' · ') : '',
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

/** Filter score for a spec row: it matches by ID and title, not by its path. */
export function specFilterScore(model: SpecModel, query: string): (node: FileTreeNode) => number | null {
  return (node) => {
    const item = model.items.get((node as SpecTreeNode).spec.key);
    return item && matchesSpec(item, query) ? 1 : null;
  };
}

export function specIconHtml(icon: SpecRow['icon']): string {
  const label = icon.label ? `<span class="sb-sr-only">${icon.label}: </span>` : '';
  return `<span class="sb-tree-type-icon sb-tree-spec-icon" data-spec-tone="${icon.tone}" aria-hidden="true">${iconSvg(icon.name, TREE_ICON)}</span>${label}`;
}

/** Icon of a file or folder in the normal file list that the board knows. */
export const specLevelIconHtml = (level: SpecLevel): string => specIconHtml(levelIcon(level));

/** What stands before the title: the arrow, the icon and the ID. */
export function specRowLeadHtml(spec: SpecRow, expanded: boolean | null): string {
  const id = spec.id ? `<span class="sb-tree-spec-id">${escapeHtml(spec.id)}</span>` : '';
  return `${expanded === null ? TREE_SPACER_HTML : treeChevronHtml(expanded)}${specIconHtml(spec.icon)}${id}`;
}

export function specRowAttrs(spec: SpecRow): string {
  const target = spec.target
    ? ` data-spec-path="${escapeHtml(spec.target.path)}"${spec.target.isDir ? ' data-spec-dir="1"' : ''}`
    : '';
  const heading = spec.heading ? ` data-spec-heading="${escapeHtml(spec.heading)}"` : '';
  return ` data-spec-key="${escapeHtml(spec.key)}"${spec.level === 'story' ? ' data-spec-story="1"' : ''}${target}${heading}`;
}

export const specCountHtml = (spec: SpecRow): string =>
  spec.count ? `<span class="sb-tree-spec-count" title="Closed stories">${spec.count}</span>` : '';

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

/**
 * Files and folders of the normal file list that get a spec icon: each item's file, the folder
 * named after an item, and group folders such as `epics`.
 */
export function specIconLevels(items: readonly SpecItem[]): Map<string, SpecLevel> {
  const levels = new Map<string, SpecLevel>();
  for (const [folder, { level }] of specFolders(items)) levels.set(folder, level);
  for (const { key, path, heading, level } of items) {
    const file = path ?? key;
    // A file with only items inside it shows the highest of their levels.
    const shown = heading === null ? undefined : levels.get(file);
    if (!shown || SPEC_LEVELS.indexOf(level) < SPEC_LEVELS.indexOf(shown)) levels.set(file, level);
    for (let folder = parentDir(file); folder; folder = parentDir(folder)) {
      if (folderLevel(folder) === level) {
        levels.set(folder, level);
        break;
      }
    }
  }
  return levels;
}
