/**
 * What the sidebar's Specs tree and the board page both show: the hierarchy with its groups,
 * short IDs, progress and sort order. Pure, like `specBoard.ts`.
 */
import { SPEC_LEVELS, columnOf, openDependencies } from './specBoard.ts';
import type { BoardColumn, SpecItem, SpecLevel, StatusSetup } from './specBoard.ts';
import type { SpecSort } from '../../shared/src/specs.ts';

export { BOARD_VIEW_PATH, SPEC_SORTS, SPEC_VIEWS } from '../../shared/src/specs.ts';
export type { SpecSort, SpecView } from '../../shared/src/specs.ts';

/** Scopes that are not items. File paths never start with `:`. */
export const ALL_SPECS = ':all';
export const NO_INITIATIVE = ':no-initiative';
export const NO_EPIC = ':no-epic';
export const NO_PARENT = ':no-parent';

export interface SpecNode {
  /** Item key, or one of the scopes above. */
  key: string;
  /** Null for a group. */
  item: SpecItem | null;
  title: string;
  /** Key of the node above; null at the top. */
  parent: string | null;
  /** In ID order. */
  children: SpecNode[];
  /** Every story below, at any depth, in ID order. */
  stories: SpecItem[];
  closed: number;
}

export interface SpecModel {
  items: ReadonlyMap<string, SpecItem>;
  statuses: StatusSetup;
  /** The whole board. Its children are the rows at the top of the Specs tree. */
  all: SpecNode;
  nodes: ReadonlyMap<string, SpecNode>;
  /** Item key to the ID that rows and cards show: only the last part of a long ID. */
  shortIds: ReadonlyMap<string, string>;
  /** Item key to the ID that a link to the item shows. Longer than the short ID if another item of the level ends the same. */
  linkIds: ReadonlyMap<string, string>;
  /** Item key to the other items of its level with the same ID in the same epic. Only items that have some. */
  duplicates: ReadonlyMap<string, readonly string[]>;
  /** Items inside a file that do not show the file's change mark: another item of the file shows it. */
  unmarked: ReadonlySet<string>;
  /** Item keys that are pinned to the top. A key can be of an item that does not exist now. */
  pinned: ReadonlySet<string>;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byId = (a: SpecItem, b: SpecItem): number =>
  Number(!a.id) - Number(!b.id) || collator.compare(a.id, b.id) || collator.compare(a.title, b.title) || (a.key < b.key ? -1 : 1);

/** Longer IDs than this are shortened. */
const MAX_ID = 8;

/** The last part of each ID of one level. IDs that are all short stay whole. */
export function lastIdParts(ids: readonly string[]): Map<string, string> {
  const distinct = [...new Set(ids.filter(Boolean))];
  const whole = distinct.every((id) => id.length <= MAX_ID);
  return new Map(distinct.map((id) => [id, whole ? id : id.split('-').filter(Boolean).at(-1) ?? id]));
}

/** The shortest ending (whole parts between hyphens) that is unique among the IDs of one level. */
export function shortenIds(ids: readonly string[]): Map<string, string> {
  const distinct = [...new Set(ids.filter(Boolean))];
  if (distinct.every((id) => id.length <= MAX_ID)) return new Map(distinct.map((id) => [id, id]));
  const parts = distinct.map((id) => id.split('-'));
  const longest = Math.max(...parts.map((p) => p.length));
  for (let n = 1; n < longest; n++) {
    const ends = parts.map((p) => p.slice(-n).join('-'));
    if (new Set(ends).size === distinct.length) return new Map(distinct.map((id, i) => [id, ends[i]]));
  }
  return new Map(distinct.map((id) => [id, id]));
}

export function buildSpecModel(
  found: readonly SpecItem[],
  statuses: StatusSetup = {},
  pinned: ReadonlySet<string> = new Set()
): SpecModel {
  const sorted = [...found].sort(byId);
  const items = new Map(sorted.map((item) => [item.key, item]));
  const nodes = new Map<string, SpecNode>();
  const shortIds = new Map<string, string>();
  const linkIds = new Map<string, string>();
  const duplicates = new Map<string, string[]>();

  // The app does not know which part of a file changed, so only its top item says that it did.
  const top = new Map<string, SpecItem>();
  const height = (item: SpecItem): number => (item.heading === null ? -1 : SPEC_LEVELS.indexOf(item.level));
  for (const item of sorted) {
    if (!item.path) continue;
    const other = top.get(item.path);
    if (!other || height(item) < height(other) || (height(item) === height(other) && (item.at ?? 0) < (other.at ?? 0))) {
      top.set(item.path, item);
    }
  }
  const unmarked = new Set(sorted.filter((item) => item.path && top.get(item.path) !== item).map((item) => item.key));

  /**
   * Many repos number the stories of each epic from 001, so the same ID in another epic is normal.
   * Without an epic, items inside files repeat their numbers in every file, such as `US1` in each spec.
   */
  const epicOf = (item: SpecItem): string => {
    let up = items.get(item.parent ?? '');
    while (up && up.level !== 'epic') up = items.get(up.parent ?? '');
    return up?.key ?? (item.heading === null ? '' : (item.path ?? ''));
  };

  for (const level of SPEC_LEVELS) {
    const same = sorted.filter((item) => item.level === level);
    const ids = same.map((item) => item.id);
    const short = lastIdParts(ids);
    const unique = shortenIds(ids);
    const uses = new Map<string, number>();
    for (const part of short.values()) uses.set(part, (uses.get(part) ?? 0) + 1);
    const byFullId = new Map<string, string[]>();
    const idInEpic = (item: SpecItem): string => JSON.stringify([epicOf(item), item.id]);
    for (const item of same) if (item.id) byFullId.set(idInEpic(item), [...(byFullId.get(idInEpic(item)) ?? []), item.key]);
    for (const item of same) {
      const { id, key } = item;
      const shortId = short.get(id) ?? '';
      shortIds.set(key, shortId);
      linkIds.set(key, (uses.get(shortId) ?? 0) > 1 ? unique.get(id)! : shortId);
      const others = byFullId.get(idInEpic(item))?.filter((other) => other !== key) ?? [];
      if (others.length > 0) duplicates.set(key, others);
    }
  }

  const make = (key: string, title: string, parent: string | null, item: SpecItem | null, below: readonly SpecItem[]): SpecNode => {
    const node: SpecNode = { key, item, title, parent, children: [], stories: [], closed: 0 };
    nodes.set(key, node);
    node.children = below.map((child) => make(child.key, child.title, key, child, childrenOf(child.key)));
    return node;
  };
  const finish = (node: SpecNode): SpecNode => {
    const stories = new Set<SpecItem>();
    for (const child of node.children) {
      finish(child);
      if (child.item?.level === 'story') stories.add(child.item);
      for (const story of child.stories) stories.add(story);
    }
    node.stories = [...stories].sort(byId);
    node.closed = node.stories.filter((story) => columnOf(story.status, statuses) === 'closed').length;
    return node;
  };
  const levelOrder = (item: SpecItem): number => SPEC_LEVELS.indexOf(item.level);
  const below = new Map<string | null, SpecItem[]>();
  for (const item of sorted) {
    const parent = item.parent !== null && items.has(item.parent) ? item.parent : null;
    below.set(parent, [...(below.get(parent) ?? []), item]);
  }
  const childrenOf = (key: string | null): SpecItem[] =>
    (below.get(key) ?? []).sort((a, b) => levelOrder(a) - levelOrder(b) || byId(a, b));

  const loose = (level: SpecLevel): SpecItem[] => childrenOf(null).filter((item) => item.level === level);
  const has = (level: SpecLevel): boolean => sorted.some((item) => item.level === level);
  const all = make(ALL_SPECS, 'All specs', null, null, []);
  const group = (key: string, title: string, inside: readonly SpecItem[], parent: SpecNode): SpecNode | null => {
    if (inside.length === 0) return null;
    const node = make(key, title, parent.key, null, inside);
    parent.children.push(node);
    return node;
  };
  const add = (parent: SpecNode, inside: readonly SpecItem[]) => {
    for (const item of inside) parent.children.push(make(item.key, item.title, parent.key, item, childrenOf(item.key)));
  };

  // Each level keeps one indentation: what misses a level sits in a group at that level.
  add(all, loose('initiative'));
  let epicHome: SpecNode = all;
  const looseFeatures = loose('feature');
  if (has('initiative')) {
    const epics = loose('epic');
    if (epics.length + looseFeatures.length > 0) {
      epicHome = make(NO_INITIATIVE, 'No initiative', ALL_SPECS, null, epics);
      all.children.push(epicHome);
    }
  } else {
    add(all, loose('epic'));
  }
  if (has('epic')) group(NO_EPIC, 'No epic', looseFeatures, epicHome);
  else add(epicHome, looseFeatures);
  group(NO_PARENT, 'No parent found', loose('story'), all);

  finish(all);
  return { items, statuses, all, nodes, shortIds, linkIds, duplicates, unmarked, pinned };
}

/** Breadcrumb label for a spec node: spec ID, or file name if no ID exists, or group/folder title. */
export function specCrumbLabel(node: Pick<SpecNode, 'item' | 'title'>): string {
  const { item, title } = node;
  if (!item) return title;
  const id = item.id.trim();
  if (id) return id;
  if (item.path) return item.path.split('/').pop()!;
  return title;
}

/**
 * The path above an open file: the items above it, then the file. Empty if the file has no specs.
 * A file that only holds items inside it has the items above all of them, and its own name last.
 * `scope` is the board to open, or null for an entry without a board. `level` is null for an entry that is not an item.
 */
export function specFilePath(
  model: SpecModel,
  path: string
): { scope: string | null; title: string; crumb: string; level: SpecLevel | null }[] {
  const inside = [...model.items.values()].filter((item) => item.path === path);
  if (inside.length === 0) return [];
  const own = inside.find((item) => item.heading === null);
  const [first, ...others] = own ? [own] : inside;
  const rest = others.map((item) => new Set(ancestorsOf(model, item.key).map((node) => node.key)));
  const above = ancestorsOf(model, first.key).filter((node) => node.item?.path !== path && rest.every((keys) => keys.has(node.key)));
  const fileName = path.split('/').pop()!;
  return [
    { scope: ALL_SPECS, title: model.all.title, crumb: model.all.title, level: null },
    ...above.map((node) => ({ scope: node.key, title: node.title, crumb: specCrumbLabel(node), level: node.item?.level ?? null })),
    // The last entry is the open page. Only an item above a story also has a board.
    own
      ? { scope: own.level === 'story' ? null : own.key, title: own.title, crumb: specCrumbLabel({ item: own, title: own.title }), level: own.level }
      : { scope: null, title: fileName, crumb: fileName, level: null },
  ];
}

/** The nodes above a node, highest first, without "All specs". */
export function ancestorsOf(model: SpecModel, key: string): SpecNode[] {
  const out: SpecNode[] = [];
  let node = model.nodes.get(key);
  while (node?.parent && node.parent !== ALL_SPECS) {
    node = model.nodes.get(node.parent);
    if (node) out.unshift(node);
  }
  return out;
}

/**
 * The column of a card. A story has the column of its status. A parent has the column that is further ahead: that of
 * its own status, or that of its stories. Its stories are closed if all are closed, and in progress if one has started.
 */
export function itemColumn(model: SpecModel, item: SpecItem): BoardColumn | null {
  const own = columnOf(item.status, model.statuses);
  if (item.level === 'story') return own;
  const columns = (model.nodes.get(item.key)?.stories ?? []).map((story) => columnOf(story.status, model.statuses));
  if (own === 'closed' || (columns.length > 0 && columns.every((column) => column === 'closed'))) return 'closed';
  return [own, ...columns].some((column) => column === 'closed' || column === 'progress') ? 'progress' : 'open';
}

/** Stories per column; `none` is Uncategorized. */
export function columnCounts(model: SpecModel, stories: readonly SpecItem[]): Record<BoardColumn | 'none', number> {
  const counts = { open: 0, progress: 0, closed: 0, none: 0 };
  for (const story of stories) counts[itemColumn(model, story) ?? 'none']++;
  return counts;
}

export type PriorityLevel = 'high' | 'medium' | 'low';
const PRIORITY_WORDS: Readonly<Record<PriorityLevel, readonly string[]>> = {
  high: ['high', 'highest', 'critical', 'urgent', 'must', 'must have', 'p0', 'p1', '1'],
  medium: ['medium', 'normal', 'should', 'should have', 'p2', '2'],
  low: ['low', 'lowest', 'could', 'could have', "won't", 'p3', 'p4', '3', '4'],
};

/** Null when the file names no known priority. */
export function priorityOf(item: SpecItem): PriorityLevel | null {
  const word = item.priority.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  return (Object.keys(PRIORITY_WORDS) as PriorityLevel[]).find((level) => PRIORITY_WORDS[level].includes(word)) ?? null;
}

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

/** When each file was last changed (ms), by path. */
export type SpecTimes = ReadonlyMap<string, number>;

/** The newest change of an item or of anything below it. 0 if no time is known. */
export function newestTime(model: SpecModel, item: SpecItem, times: SpecTimes): number {
  const own = (item.path && times.get(item.path)) || 0;
  const below = model.nodes.get(item.key)?.children ?? [];
  return below.reduce((newest, child) => Math.max(newest, child.item ? newestTime(model, child.item, times) : 0), own);
}

/** A parent can be pinned. A pinned item always can, to unpin it. */
export function canPin(model: SpecModel, item: SpecItem): boolean {
  if (model.pinned.has(item.key)) return true;
  if (item.level === 'story') return false;
  return item.level === 'initiative' || item.level === 'epic' || (model.nodes.get(item.key)?.children.length ?? 0) > 0;
}

/** A sorted copy. Pinned items come first. Equal items keep the ID order. Only the `updated` sort needs `times`. */
export function sortSpecs(model: SpecModel, items: readonly SpecItem[], sort: SpecSort, times: SpecTimes = new Map()): SpecItem[] {
  const newest = new Map(sort === 'updated' ? items.map((item) => [item, newestTime(model, item, times)]) : []);
  const priority = (item: SpecItem): number => {
    const level = priorityOf(item);
    return level ? PRIORITY_ORDER[level] : 3;
  };
  const blocked = (item: SpecItem): number =>
    openDependencies(item, model.items, model.statuses)?.kind === 'blocked' ? 0 : 1;
  const first: Record<SpecSort, (a: SpecItem, b: SpecItem) => number> = {
    priority: (a, b) => priority(a) - priority(b),
    id: () => 0,
    title: (a, b) => collator.compare(a.title, b.title),
    updated: (a, b) => newest.get(b)! - newest.get(a)!,
    blocked: (a, b) => blocked(a) - blocked(b) || priority(a) - priority(b),
  };
  const unpinned = (item: SpecItem): number => Number(!model.pinned.has(item.key));
  return [...items].sort((a, b) => unpinned(a) - unpinned(b) || first[sort](a, b) || byId(a, b));
}

/** The rows below a node: pinned items, then by level, sorted inside each level, groups last. */
export function sortChildren(model: SpecModel, node: SpecNode, sort: SpecSort, times?: SpecTimes): SpecNode[] {
  const items = node.children.flatMap((child) => child.item ?? []);
  const pinned = sortSpecs(model, items.filter((item) => model.pinned.has(item.key)), sort, times);
  const rest = items.filter((item) => !model.pinned.has(item.key));
  return [
    ...[...pinned, ...SPEC_LEVELS.flatMap((level) => sortSpecs(model, rest.filter((item) => item.level === level), sort, times))]
      .map((item) => model.nodes.get(item.key)!),
    ...node.children.filter((child) => !child.item),
  ];
}

/** The cards of the board: what is directly below a node, also what is in its groups. An epic is one card, with its stories inside. */
export function boardCards(node: SpecNode): SpecItem[] {
  return node.children.flatMap((child) => child.item ?? boardCards(child));
}

/** `other` has no column: no status at all, which some workflows never write, or a word that the app does not know. */
export type StoryState = BoardColumn | 'other';
export const STORY_STATES: readonly StoryState[] = ['closed', 'progress', 'open', 'other'];
export const storyState = (model: SpecModel, story: SpecItem): StoryState =>
  (story.status.trim() ? columnOf(story.status, model.statuses) : null) ?? 'other';

export interface StoryMapRow {
  /** Null for a group. */
  item: SpecItem | null;
  title: string;
  /** Title of the item above, such as the initiative of an epic. */
  above: string;
  stories: readonly SpecItem[];
}

/**
 * The rows of the story map on Home, newest change first. Epics are the rows at any depth, so a row means the
 * same in every project. Without epics: features, then initiatives. Without those (`level` is null): the states.
 */
export function mapRows(model: SpecModel, times: SpecTimes): { level: SpecLevel | null; rows: StoryMapRow[] } {
  const items = [...model.items.values()];
  const all = model.all.stories;
  const level = (['epic', 'feature', 'initiative'] as const).find((one) => items.some((item) => item.level === one)) ?? null;
  if (!level) {
    const states = (['progress', 'open', 'other', 'closed'] as const)
      .map((state) => ({ state, stories: all.filter((story) => storyState(model, story) === state) }))
      .filter(({ stories }) => stories.length > 0);
    const titles = { progress: 'In progress', open: 'Open', other: 'Other', closed: 'Closed' };
    const only = states.length === 1 && states[0].state === 'other';
    return { level, rows: states.map(({ state, stories }) => ({ item: null, title: only ? 'All stories' : titles[state], above: '', stories })) };
  }
  // An item below another one of its level is part of that row.
  const top = items.filter((item) => item.level === level && !ancestorsOf(model, item.key).some((node) => node.item?.level === level));
  const rows = sortSpecs(model, top, 'updated', times).map((item): StoryMapRow => {
    const node = model.nodes.get(item.key)!;
    return { item, title: item.title, above: model.items.get(node.parent ?? '')?.title ?? '', stories: node.stories };
  });
  const inside = new Set(rows.flatMap((row) => row.stories));
  const loose = all.filter((story) => !inside.has(story));
  if (loose.length > 0) rows.push({ item: null, title: `No ${level}`, above: '', stories: loose });
  return { level, rows };
}

/**
 * Specs of `before` whose file is gone, with the folders above them that are gone too, so they keep their place.
 * A file that was moved is not deleted: a new file has its name, or its ID and title.
 */
export function findDeletedSpecs(before: readonly SpecItem[], now: readonly SpecItem[], files: ReadonlySet<string>): SpecItem[] {
  const keys = new Set(now.map((item) => item.key));
  const old = new Set(before.map((item) => item.key));
  const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const added = now.filter((item) => item.path && !old.has(item.key));
  const moved = (item: SpecItem): boolean =>
    added.some((other) => other.level === item.level && (nameOf(other.path!) === nameOf(item.path!) || (item.id !== '' && other.id === item.id && other.title === item.title)));
  const gone = new Set(before.filter((item) => item.path && !keys.has(item.key) && !files.has(item.path) && !moved(item)));
  const above = new Set([...gone].map((item) => item.parent));
  return before.filter((item) => gone.has(item) || (!item.path && above.has(item.key) && !keys.has(item.key)));
}

/**
 * Keys of the items below a node that a search keeps. Each word must be in the ID or title of the item or of something above it.
 * An item that matches stays with everything below it, and with the way to it. Null means that there is no search.
 */
export function searchSpecs(node: SpecNode, query: string): ReadonlySet<string> | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const shown = new Set<string>();
  const addAll = (one: SpecNode): void => {
    shown.add(one.key);
    one.children.forEach(addAll);
  };
  const walk = (one: SpecNode, above: string): boolean => {
    const text = one.item ? `${above} ${one.item.id} ${one.item.title}`.toLowerCase() : above;
    if (words.every((word) => text.includes(word))) {
      addAll(one);
      return true;
    }
    if (one.children.filter((child) => walk(child, text)).length === 0) return false;
    shown.add(one.key);
    return true;
  };
  // The node itself does not count: its title would match everything on its own board.
  node.children.forEach((child) => walk(child, ''));
  return shown;
}

/**
 * The search of a board, for the board of `key` that a result of it opens. Without the words that only name that
 * item or one above it, if the whole search finds nothing there. '' if nothing below it matches at all.
 */
export function carriedQuery(model: SpecModel, key: string, query: string): string {
  const node = model.nodes.get(key);
  if (!node) return '';
  if (searchSpecs(node, query)?.size) return query;
  const names = [...ancestorsOf(model, key), node].map(({ item }) => (item ? `${item.id} ${item.title}` : '')).join(' ').toLowerCase();
  const rest = query.split(/\s+/).filter((word) => !names.includes(word.toLowerCase())).join(' ');
  return searchSpecs(node, rest)?.size ? rest : '';
}
