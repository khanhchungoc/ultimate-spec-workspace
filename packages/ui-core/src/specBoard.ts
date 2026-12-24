/**
 * Rules for the spec board: which Markdown files are initiatives, epics, features and stories,
 * how they nest, and which column a status belongs to.
 * Pure (no screen, no file access), and free of the page renderer so the sidebar stays light.
 */
import { extractAtxHeadings } from './markdown/headings.ts';
import { parseFrontmatterLineMeta, readFrontmatter, splitInlineList, unquoteYamlScalar } from './markdown/frontmatter.ts';
import { frontmatterCandidatePaths } from './markdown/frontmatterLinks.ts';
import { parseLocalMarkdownLink } from './markdown/linkSlicer.ts';
import { baseName, parentDir } from './ui/fileManage.ts';

/** Highest first. An item's parent is always from an earlier level. */
export const SPEC_LEVELS = ['initiative', 'epic', 'feature', 'story'] as const;
export type SpecLevel = (typeof SPEC_LEVELS)[number];

export interface SpecFile {
  /** Workspace-relative path with forward slashes. */
  path: string;
  text: string;
}

/** The user's own corrections. Every key is a folder path. */
export interface SpecFolderSetup {
  /** Folders the board shows. Empty or missing means everything. */
  roots?: readonly string[];
  levels?: Readonly<Record<string, SpecLevel | 'ignore'>>;
  /** Folder to the key of the parent item. */
  parents?: Readonly<Record<string, string>>;
}

/** Why an item has its parent. */
export type ParentReason = 'setup' | 'field' | 'label' | 'link' | 'folder' | 'title';

export type StageState = 'none' | 'doing' | 'done';
export interface DeliveryStage {
  name: 'BA' | 'Dev' | 'Test';
  value: string;
  state: StageState;
}

export interface SpecItem {
  /** File path, or folder path for a feature folder without its own file. IDs can repeat, keys cannot. */
  key: string;
  /** Null when the item is only a folder. */
  path: string | null;
  level: SpecLevel;
  id: string;
  title: string;
  status: string;
  priority: string;
  parent: string | null;
  parentReason: ParentReason | null;
  /** Another clue that names a different parent. */
  conflict: { parent: string; reason: ParentReason } | null;
  /** Keys of the items this one depends on. */
  dependsOn: string[];
  /** Null when there is no progress file. */
  stages: DeliveryStage[] | null;
}

const LEVEL_BY_WORD: Readonly<Record<string, SpecLevel>> = {
  initiative: 'initiative', initiatives: 'initiative',
  epic: 'epic', epics: 'epic',
  feature: 'feature', features: 'feature',
  story: 'story', stories: 'story', 'user story': 'story', 'user stories': 'story',
};
const LEVEL_BY_SUFFIX: Readonly<Record<string, SpecLevel>> = {
  initiative: 'initiative', epic: 'epic', feature: 'feature', us: 'story',
};
const SUFFIX_RE = /\.(initiative|epic|feature|us)$/i;
const MARKDOWN_RE = /\.(md|markdown)$/i;
const TEMPLATE_RE = /(^|[-_. ])template$/i;
const FOLDER_NOTE_RE = /^(index|readme)$/i;
const LINK_RE = /\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))[^)\n]*\)/g;

const rank = (level: SpecLevel): number => SPEC_LEVELS.indexOf(level);
/** `User-Stories`, `user_stories` and `user stories` are the same word. */
const words = (text: string): string => text.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
/** Folder names come from the user, so `constructor` must not find a built-in. */
const own = <T>(map: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  map && Object.hasOwn(map, key) ? map[key] : undefined;
const levelOfWord = (text: string): SpecLevel | undefined =>
  own(LEVEL_BY_WORD, words(text));
/** Only plural names group items: `epics/` holds epics, but `rules/epic/` holds texts about epics. */
export const folderLevel = (folder: string): SpecLevel | undefined =>
  /s$/i.test(folder) ? levelOfWord(baseName(folder)) : undefined;
const isUnder = (path: string, folder: string): boolean => folder === '' || path === folder || path.startsWith(`${folder}/`);
const stemOf = (path: string): string => baseName(path).replace(MARKDOWN_RE, '').replace(SUFFIX_RE, '');

/** The folder itself, then each folder above it, up to the workspace root (''). */
function foldersUp(folder: string): string[] {
  const out = [folder];
  while (folder) out.push((folder = parentDir(folder)));
  return out;
}

/** Fields of a file. A field under `metadata` counts when the same field is not at the top. */
class Fields {
  private readonly values = new Map<string, string[]>();

  constructor(markdown: string) {
    const nested = this.add(markdown);
    if (nested) this.add(`---\n${nested}\n---`);
  }

  /** Returns the text of the `metadata` block, if there is one. */
  private add(markdown: string): string {
    // The raw value has no trailing `# comment`, and its quotes show which `#` belongs to the text.
    const raw = new Map(parseFrontmatterLineMeta(markdown).map((meta) => [meta.key, meta.rawValue]));
    let nested = '';
    for (const entry of readFrontmatter(markdown).entries) {
      const key = entry.key.toLowerCase();
      if (entry.multiline) {
        if (key === 'metadata') nested = entry.text ?? '';
        continue;
      }
      if (this.values.has(key)) continue;
      const value = raw.get(entry.key) ?? '';
      const items = value.startsWith('[') && value.endsWith(']') ? splitInlineList(value.slice(1, -1)) : entry.items;
      this.values.set(key, items ?? [unquoteYamlScalar(value)]);
    }
    return nested;
  }

  text(key: string): string {
    return this.values.get(key)?.[0] ?? '';
  }

  list(key: string): string[] {
    const found = this.values.get(key) ?? [];
    return (found.length === 1 ? splitInlineList(found[0]) : found).map((value) => value.trim()).filter(Boolean);
  }
}

interface ParsedFile {
  path: string;
  text: string;
  fields: Fields;
  body: string;
  /** Filled when first needed. They depend only on the path and the text. */
  links?: BodyLink[];
  about?: ReturnType<typeof describe>;
}

/** Parsed files by path, so an unchanged file is not parsed again. */
export type SpecCache = Map<string, ParsedFile>;

/** Parses the Markdown files. A file in the cache with the same text is reused. */
export function parseSpecs(files: readonly SpecFile[], cache: SpecCache = new Map()): ParsedFile[] {
  return files
    .filter((file) => MARKDOWN_RE.test(file.path))
    .map(({ path, text }) => {
      let parsed = cache.get(path);
      if (parsed?.text !== text) {
        cache.set(path, (parsed = { path, text, fields: new Fields(text), body: readFrontmatter(text).body }));
      }
      return parsed;
    });
}

interface BodyLink {
  target: string;
  /** Levels named next to the word "Parent" on the same line. */
  parentLabels: SpecLevel[];
  /** Level named by the heading above the link, such as "User Stories". */
  section: SpecLevel | null;
}

function readLinks(file: ParsedFile): BodyLink[] {
  const links: BodyLink[] = [];
  let fence = '';
  let section: { level: SpecLevel; depth: number } | null = null;
  for (const raw of file.body.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = '';
      continue;
    }
    if (fence) continue;
    const heading = extractAtxHeadings(raw)[0];
    if (heading) {
      const level = levelOfWord(heading.text.replace(/[`*:]/g, ''));
      if (level) section = { level, depth: heading.depth };
      else if (section && heading.depth <= section.depth) section = null;
    }
    const line = raw.replace(/`[^`]*`/g, '');
    const targets = [...line.matchAll(LINK_RE)].map((match) => parseLocalMarkdownLink(match[1] ?? match[2], file.path));
    if (targets.length === 0) continue;
    // Folder names inside a link target are not labels.
    const label = line.replace(/\]\([^)]*\)/g, ']');
    const parentLabels = /\bparent\b/i.test(label)
      ? SPEC_LEVELS.filter((level) => new RegExp(`\\b${level}\\b`, 'i').test(label))
      : [];
    for (const target of targets) {
      if (target.isMarkdown && !target.isSameFile) {
        links.push({ target: target.targetPath, parentLabels, section: section?.level ?? null });
      }
    }
  }
  return links;
}

/** `requirement epic` and `Epic` are epics. `story/progress` names something else. */
function levelOfType(type: string): SpecLevel | null {
  return levelOfWord(words(type).replace(/^requirement /, '')) ?? null;
}

/** Finds the level of each file. Files that are not cards are left out. */
function findLevels(files: readonly ParsedFile[], setup: SpecFolderSetup): Map<string, SpecLevel> {
  const itemFolders = new Set(
    files.filter((file) => stemOf(file.path) === baseName(parentDir(file.path))).map((file) => parentDir(file.path))
  );
  const levels = new Map<string, SpecLevel>();
  for (const { path, fields } of files) {
    const folder = parentDir(path);
    const above = foldersUp(folder);
    if (above.some((dir) => own(setup.levels, dir) === 'ignore') || TEMPLATE_RE.test(stemOf(path))) continue;

    const type = fields.text('type');
    const typed = levelOfType(type);
    const suffix = SUFFIX_RE.exec(baseName(path).replace(MARKDOWN_RE, ''))?.[1].toLowerCase();
    // A file belongs to a level folder when it is directly inside, or is the main file of its own folder.
    const start = itemFolders.has(folder) && stemOf(path) === baseName(folder) ? 1 : 0;
    const groupLevel = (levelOf: (dir: string) => SpecLevel | undefined): SpecLevel | undefined => {
      if (FOLDER_NOTE_RE.test(stemOf(path))) return undefined;
      if (start === 0) return levelOf(folder);
      for (const dir of above.slice(start)) {
        const level = levelOf(dir);
        if (level) return level;
        // Inside another item's folder, the level folder above describes that item, not this file.
        if (itemFolders.has(dir)) return undefined;
      }
      return undefined;
    };
    const chosen = groupLevel((dir) => own(setup.levels, dir) as SpecLevel | undefined);
    const level =
      (type && !typed ? undefined : chosen) ??
      typed ??
      (suffix ? LEVEL_BY_SUFFIX[suffix] : undefined) ??
      (type ? undefined : groupLevel(folderLevel));
    if (level) levels.set(path, level);
  }
  return levels;
}

/** Folders that act as an item without having a main file, such as `features/ft-01/`. */
function findFolderItems(levels: ReadonlyMap<string, SpecLevel>, setup: SpecFolderSetup): Map<string, SpecLevel> {
  // The highest level (lowest rank) inside each folder.
  const highest = new Map<string, number>();
  for (const [path, level] of levels) {
    for (const folder of foldersUp(parentDir(path))) {
      // The folders above already have a level at least this high.
      if ((highest.get(folder) ?? Infinity) <= rank(level)) break;
      highest.set(folder, rank(level));
    }
  }
  const found = new Map<string, SpecLevel>();
  for (const path of levels.keys()) {
    for (const folder of foldersUp(parentDir(path))) {
      if (!folder || found.has(folder)) continue;
      const group = parentDir(folder);
      const set = own(setup.levels, group);
      const level = set ?? (folderLevel(group) === 'feature' ? 'feature' : undefined);
      if (!level || level === 'ignore' || level === 'story') continue;
      if (highest.get(folder)! > rank(level)) found.set(folder, level);
    }
  }
  return found;
}

const ID_IN_NAME_RE = /^((?:[a-z]+-)?\d+)(?=[-_.\s]|$)/i;

function describe(file: ParsedFile): Pick<SpecItem, 'id' | 'title' | 'status' | 'priority'> {
  const stem = stemOf(file.path);
  const id = file.fields.text('id') || ID_IN_NAME_RE.exec(stem)?.[1] || '';
  let title = file.fields.text('title');
  if (!title) {
    title = (extractAtxHeadings(file.body, 1)[0]?.text ?? '').replace(/[`*]/g, '').trim();
    if (id && title.toLowerCase().startsWith(id.toLowerCase())) {
      title = title.slice(id.length).replace(/^\s*[-–—:.]\s*/, '').trim() || title;
    }
  }
  return { id, title: title || stem, status: file.fields.text('status'), priority: file.fields.text('priority') };
}

const STAGE_DONE: Readonly<Record<DeliveryStage['name'], readonly string[]>> = {
  BA: ['published', 'approved'],
  Dev: ['completed'],
  Test: ['userstoryresolved'],
};

function readStages(body: string): DeliveryStage[] {
  const rows = body
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
  const head = rows.findIndex((row) => /^stages?$/i.test(row[0]) && row.some((cell) => /^status$/i.test(cell)));
  const column = head === -1 ? -1 : rows[head].findIndex((cell) => /^status$/i.test(cell));
  return (Object.keys(STAGE_DONE) as DeliveryStage['name'][]).map((name) => {
    const row = head === -1 ? undefined : rows.slice(head + 1).find((cells) => cells[0].toLowerCase() === name.toLowerCase());
    const value = row?.[column] ?? '';
    const state = !value ? 'none' : STAGE_DONE[name].includes(statusKey(value)) ? 'done' : 'doing';
    return { name, value, state };
  });
}

/** Items that share an ID, by level, then by every folder above them. */
type SameId = Map<SpecLevel, Map<string, SpecItem[]>>;

/** The folders to search, nearest first. '/' holds only root files, which are nearest to each other. */
const searchFolders = (folder: string): string[] => (folder ? foldersUp(folder) : ['/', '']);

function addById(same: SameId, item: SpecItem): void {
  let folders = same.get(item.level);
  if (!folders) same.set(item.level, (folders = new Map()));
  for (const folder of searchFolders(parentDir(item.key))) {
    const list = folders.get(folder);
    // Three are enough: the searching item itself, and two others that make a tie.
    if (!list) folders.set(folder, [item]);
    else if (list.length < 3) list.push(item);
  }
}

/** Items that share an ID are told apart by the folder they are nearest to. A tie gives no answer. */
function nearest(same: SameId, from: SpecItem, levels: readonly SpecLevel[]): SpecItem | null {
  for (const folder of searchFolders(parentDir(from.key))) {
    let found: SpecItem | null = null;
    for (const level of levels) {
      for (const item of same.get(level)?.get(folder) ?? []) {
        if (item === from) continue;
        if (found) return null;
        found = item;
      }
    }
    if (found) return found;
  }
  return null;
}

/** Items handled between two places where detection can pause. */
const STEP = 100;

/** Finds the initiatives, epics, features and stories in a set of files, with their parents. */
export function detectSpecs(files: readonly SpecFile[], setup: SpecFolderSetup = {}, cache?: SpecCache): SpecItem[] {
  const steps = detectSpecsInSteps(files, setup, cache);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** The same, but it stops now and then, so a large repo does not freeze the page. */
export function* detectSpecsInSteps(
  files: readonly SpecFile[],
  setup: SpecFolderSetup = {},
  cache?: SpecCache
): Generator<void, SpecItem[]> {
  const parsed = parseSpecs(files, cache);
  const levels = findLevels(parsed, setup);
  yield;
  const sources = new Map(parsed.map((file) => [file.path, file]));

  const items = new Map<string, SpecItem>();
  const blank = { parent: null, parentReason: null, conflict: null, stages: null };
  for (const [path, level] of levels) {
    const file = sources.get(path)!;
    items.set(path, { key: path, path, level, ...(file.about ??= describe(file)), ...blank, dependsOn: [] });
    if (items.size % STEP === 0) yield;
  }
  for (const [folder, level] of findFolderItems(levels, setup)) {
    items.set(folder, {
      key: folder, path: null, level, id: '', title: baseName(folder), status: '', priority: '', ...blank, dependsOn: [],
    });
  }

  const byId = new Map<string, SameId>();
  /** Null: more than one epic has this title, so it names none. */
  const epicByTitle = new Map<string, SpecItem | null>();
  const byFolder = new Map<string, SpecItem[]>();
  const push = (map: Map<string, SpecItem[]>, key: string, item: SpecItem): void => {
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  };
  for (const item of items.values()) {
    if (item.id) {
      const id = item.id.toLowerCase();
      let same = byId.get(id);
      if (!same) byId.set(id, (same = new Map()));
      addById(same, item);
    }
    if (item.level === 'epic') {
      const name = words(item.title);
      epicByTitle.set(name, epicByTitle.has(name) ? null : item);
    }
    // A main file stands for its folder. A folder item stands for itself.
    push(byFolder, item.path === null ? item.key : parentDir(item.key), item);
  }

  /** The item a field value names: a path, a Markdown link, or an ID. */
  const lookUp = (value: string, from: SpecItem, levels: readonly SpecLevel[]): SpecItem | null => {
    const link = [...value.matchAll(LINK_RE)][0];
    const text = link ? (link[1] ?? link[2]) : value;
    if (link || text.includes('/') || MARKDOWN_RE.test(text)) {
      for (const path of frontmatterCandidatePaths(text, from.key)) {
        const item = items.get(path);
        if (item && item !== from && levels.includes(item.level)) return item;
      }
      return null;
    }
    const same = byId.get(text.toLowerCase());
    return same ? nearest(same, from, levels) : null;
  };

  const chainOf = (item: SpecItem): SpecItem[] => {
    const chain: SpecItem[] = [];
    // Parents are always from a higher level, so this ends.
    for (let up = item.parent; up; up = items.get(up)?.parent ?? null) chain.push(items.get(up)!);
    return chain;
  };
  const isAbove = (upper: SpecItem, lower: SpecItem): boolean => chainOf(lower).includes(upper);
  /** True when the lower item does not say who its own parent is at the upper item's level. */
  const isOpenTo = (upper: SpecItem, lower: SpecItem): boolean =>
    rank(upper.level) < rank(lower.level) && !chainOf(lower).some((item) => item.level === upper.level);
  /** A feature and its epic are one answer: the feature. */
  const single = (found: readonly (SpecItem | null)[]): SpecItem | null => {
    const unique = [...new Set(found.filter((item) => item !== null))];
    // Two items at the most detailed level cannot be told apart, so do not compare them all.
    const deepest = unique.reduce((most, item) => Math.max(most, rank(item.level)), 0);
    if (unique.filter((item) => rank(item.level) === deepest).length > 1) return null;
    const lowest = unique.filter((a) => !unique.some((b) => b !== a && (isAbove(a, b) || isOpenTo(a, b))));
    return lowest.length === 1 ? lowest[0] : null;
  };

  const linksOf = new Map<string, BodyLink[]>();
  for (const path of levels.keys()) {
    const file = sources.get(path)!;
    linksOf.set(path, (file.links ??= readLinks(file)));
    if (linksOf.size % STEP === 0) yield;
  }
  const listedBy = new Map<string, SpecItem[]>();
  for (const [path, links] of linksOf) {
    for (const { target, section } of links) {
      const child = items.get(target);
      const parent = items.get(path)!;
      if (child && section === child.level && rank(parent.level) < rank(child.level)) push(listedBy, target, parent);
    }
  }

  /** The folder clue is the same for every item of one level, and higher items are settled by then. */
  const folderAnswers = new Map<string, SpecItem | null>();
  const answers = (item: SpecItem): [ParentReason, SpecItem | null][] => {
    const higher = (other: SpecItem): boolean => rank(other.level) < rank(item.level);
    const folder = item.path === null ? parentDir(item.key) : parentDir(item.path);
    const fields = item.path === null ? null : sources.get(item.path)!.fields;
    const links = (item.path === null ? [] : linksOf.get(item.path)!)
      .map((link) => ({ ...link, item: items.get(link.target) }))
      .filter((link): link is BodyLink & { item: SpecItem } => link.item !== undefined && higher(link.item));

    const setFolder = foldersUp(folder).find((dir) => own(setup.parents, dir));
    const set = setFolder === undefined ? undefined : items.get(setup.parents![setFolder]);

    const named = fields
      ? [
          ...fields.list('parent').map((value) => lookUp(value, item, SPEC_LEVELS.slice(0, rank(item.level)))),
          ...SPEC_LEVELS.filter((level) => rank(level) < rank(item.level)).flatMap((level) =>
            fields.list(`${level}-id`).map((value) => lookUp(value, item, [level]))
          ),
        ]
      : [];

    const labelled = [
      ...links.filter((link) => link.parentLabels.includes(link.item.level)).map((link) => link.item),
      ...(listedBy.get(item.key) ?? []),
    ];

    const lowest = Math.max(...links.map((link) => rank(link.item.level)));
    const linked = links.map((link) => link.item).filter((other) => rank(other.level) === lowest);

    let inFolder: SpecItem | null = null;
    for (const dir of foldersUp(folder)) {
      const clue = `${item.level}:${dir}`;
      let answer = folderAnswers.get(clue);
      if (answer === undefined) folderAnswers.set(clue, (answer = single((byFolder.get(dir) ?? []).filter(higher))));
      inFolder = answer;
      if (inFolder) break;
    }

    const epicName = words(fields?.text('epic') ?? '');
    const titled = epicName && rank('epic') < rank(item.level) ? (epicByTitle.get(epicName) ?? null) : null;

    return [
      ['setup', set && set !== item && higher(set) ? set : null],
      ['field', single(named)],
      ['label', single(labelled)],
      ['link', single(linked)],
      ['folder', inFolder],
      ['title', titled],
    ];
  };

  // Higher levels first: a story needs to know which epic its feature belongs to.
  const ordered = [...items.values()].sort((a, b) => rank(a.level) - rank(b.level) || a.key.localeCompare(b.key));
  let linked = 0;
  for (const item of ordered) {
    if (++linked % STEP === 0) yield;
    let parent: SpecItem | null = null;
    let reason: ParentReason | null = null;
    const others: [ParentReason, SpecItem][] = [];
    for (const [why, answer] of answers(item)) {
      if (!answer) continue;
      // The user's own choice is final. Otherwise a later clue can only make the answer more exact.
      if (!parent || (reason !== 'setup' && isAbove(parent, answer))) [parent, reason] = [answer, why];
      else others.push([why, answer]);
    }
    item.parent = parent?.key ?? null;
    item.parentReason = reason;
    const other = others.find(
      ([, answer]) => reason !== 'setup' && answer !== parent && !isAbove(answer, parent!) && !isOpenTo(answer, parent!) && !isOpenTo(parent!, answer)
    );
    item.conflict = other ? { reason: other[0], parent: other[1].key } : null;

    if (item.path === null) continue;
    const { fields } = sources.get(item.path)!;
    const needed = [...fields.list('depends-on'), ...fields.list('blocked-by')].map((value) => lookUp(value, item, SPEC_LEVELS));
    item.dependsOn = [...new Set(needed.flatMap((other) => (other ? [other.key] : [])))];
  }

  for (const file of parsed) {
    if (words(file.fields.text('type')) !== 'story/progress') continue;
    const stories = (byFolder.get(parentDir(file.path)) ?? []).filter((item) => item.level === 'story');
    const named = stories.filter((item) => item.id && stemOf(file.path).toLowerCase().startsWith(`${item.id.toLowerCase()}-`));
    const story = stories.length === 1 ? stories[0] : named.length === 1 ? named[0] : null;
    if (story) story.stages = readStages(file.body);
  }

  return underRoots(ordered, setup.roots);
}

/**
 * The items in the picked folders, and their children elsewhere. No folders means all items.
 * The given items are not changed.
 */
export function underRoots(items: SpecItem[], roots: readonly string[] = []): SpecItem[] {
  if (roots.length === 0) return items;
  const byKey = new Map(items.map((item) => [item.key, item]));
  const inRoots = (item: SpecItem): boolean => {
    for (let one: SpecItem | undefined = item; one; one = byKey.get(one.parent ?? '')) {
      const { key } = one;
      if (roots.some((root) => isUnder(key, root))) return true;
    }
    return false;
  };
  const shown = items.filter(inRoots);
  const keys = new Set(shown.map((item) => item.key));
  return shown.map((item) => (item.parent && !keys.has(item.parent) ? { ...item, parent: null, parentReason: null } : item));
}

/** The deepest folder that holds every item ('' is the workspace root). */
export function commonFolder(items: readonly SpecItem[]): string {
  if (items.length === 0) return '';
  return foldersUp(parentDir(items[0].key)).find((folder) => items.every((item) => isUnder(item.key, folder))) ?? '';
}

export const BOARD_COLUMNS = ['open', 'progress', 'closed'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** `To Do`, `to-do` and `TODO` are the same status. */
export function statusKey(status: string): string {
  return status.toLowerCase().replace(/[\s_'’-]+/g, '');
}

const DEFAULT_STATUSES: Readonly<Record<BoardColumn, readonly string[]>> = {
  open: [
    'Draft', 'Drafted', 'Refinement', 'Analysis', 'Proposed', 'Idea', 'Quality Gate Checked', 'To Do', 'New', 'Open',
    'Backlog', 'Ready', 'Published', 'Approved', 'Signed-off', 'Selected for Development', 'Planned',
  ],
  progress: [
    'In Progress', 'Active', 'Doing', 'Started', 'Initiated', 'Committed', 'In Development', 'Implemented', 'Blocked',
    'On Hold', 'In Review', 'Review', 'Code Review', 'Pending Code Review', 'Ready for QA', 'Ready for Test', 'In QA',
    'Testing', 'In Test', 'UAT',
  ],
  closed: [
    'Done', 'Resolved', 'Closed', 'Completed', 'Released', 'Deployed', 'Cancelled', 'Canceled', 'Deprecated', 'Removed',
    'Rejected', "Won't Do", 'Duplicate', 'Obsolete',
  ],
};
const DEFAULT_COLUMN = new Map(
  BOARD_COLUMNS.flatMap((column) => DEFAULT_STATUSES[column].map((status) => [statusKey(status), column] as const))
);

/** The user's own grouping: status key to column, or null for Uncategorized. */
export type StatusSetup = Readonly<Record<string, BoardColumn | null>>;

/** Null means Uncategorized. A status the user never moved follows the default groups. */
export function columnOf(status: string, setup: StatusSetup = {}): BoardColumn | null {
  const key = statusKey(status);
  return Object.hasOwn(setup, key) ? setup[key] : (DEFAULT_COLUMN.get(key) ?? null);
}

/**
 * Dependencies that are not closed yet. They block a story only when its work has started.
 * Before that, they are the normal order of work.
 */
export function openDependencies(
  item: SpecItem,
  items: ReadonlyMap<string, SpecItem>,
  setup: StatusSetup = {}
): { kind: 'blocked' | 'waiting'; keys: string[] } | null {
  const column = columnOf(item.status, setup);
  if (column === 'closed') return null;
  const keys = item.dependsOn.filter((key) => {
    const other = items.get(key);
    return other !== undefined && columnOf(other.status, setup) !== 'closed';
  });
  return keys.length > 0 ? { kind: column === 'progress' ? 'blocked' : 'waiting', keys } : null;
}
