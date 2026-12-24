/**
 * Rules for the spec board: which Markdown files are initiatives, epics, features and stories,
 * how they nest, and which column a status belongs to.
 * Pure (no screen, no file access), and free of the page renderer so the sidebar stays light.
 */
import { frontmatterCandidatePaths } from './markdown/frontmatterLinks.ts';
import {
  HEADING_ID_RE, LINK_RE, MARKDOWN_RE, SPEC_LEVELS, SUFFIX_RE, factsOf, headingId, levelOfWord, nameId, own, parseSpecs,
  realValue, stemOf, words,
} from './specFile.ts';
import type { BodyLink, Label, ParsedFile, SpecCache, SpecFile, SpecLevel } from './specFile.ts';
import { baseName, parentDir } from './ui/fileManage.ts';

export { SPEC_LEVELS, parseSpecs };
export type { SpecCache, SpecFile, SpecLevel };

/** The user's own corrections. Every key is a folder path. */
export interface SpecFolderSetup {
  /** Folders the board shows. Empty or missing means everything. */
  roots?: readonly string[];
  levels?: Readonly<Record<string, SpecLevel | 'ignore'>>;
  /** Folder to the key of the parent item. */
  parents?: Readonly<Record<string, string>>;
}

/** Why an item has its parent. */
export type ParentReason = 'setup' | 'field' | 'label' | 'link' | 'folder' | 'title' | 'number';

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
  /** The type of work, such as `bug`. Null is a normal item. */
  kind: string | null;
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

const LEVEL_BY_SUFFIX: Readonly<Record<string, SpecLevel>> = {
  initiative: 'initiative', epic: 'epic', feature: 'feature', us: 'story',
};
/** Kinds of work that are cards at the story level. */
const WORK_KINDS = new Set(['bug', 'defect', 'spike', 'task', 'chore', 'enabler']);
/** Next to these kinds of work, `feature` is also a kind of work and not a level. */
const BESIDE_FEATURE_KINDS = ['bug', 'chore', 'enhancement', 'refactor'];
const TEMPLATE_RE = /(^|[-_. ])template$/i;
const FOLDER_NOTE_RE = /^(index|readme)$/i;
/** Files that list many items. */
const LIST_NAME_RE = /^(stories|epics|features|user[-_ ]stories|personas)([-_. ]|$)/i;
/** Files that belong to the story with the rest of the name. */
const COMPANION_RE = /^(.+)-(plan|design|research|result|review|analysis|notes|tasks|progress|retrospective)$/i;
/** Folders of the tools themselves: their templates, commands and skills are not specs. */
const TOOL_PATH_RE = /(^|\/)(templates|\.github|\.specify|_bmad|\.bmad-core|\.kiro\/(settings|steering))\/|(^|\/)\.[^/]+\/([^/]+\/)*(commands|skills|agents|rules|prompts|hooks)\//i;

const rank = (level: SpecLevel): number => SPEC_LEVELS.indexOf(level);
/** Only plural names group items: `epics/` holds epics, but `rules/epic/` holds texts about epics. */
export const folderLevel = (folder: string): SpecLevel | undefined =>
  /s$/i.test(folder) ? levelOfWord(baseName(folder)) : undefined;
const isUnder = (path: string, folder: string): boolean => folder === '' || path === folder || path.startsWith(`${folder}/`);

/** The folder itself, then each folder above it, up to the workspace root (''). */
function foldersUp(folder: string): string[] {
  const out = [folder];
  while (folder) out.push((folder = parentDir(folder)));
  return out;
}

/** A folder such as `stories/done/` gives a status to its files. */
const isStatusFolder = (folder: string): boolean =>
  DEFAULT_COLUMN.has(statusKey(baseName(folder))) && folderLevel(parentDir(folder)) !== undefined;

/** The type field of a file. `kind` has other meanings too, so it counts only with a known value. */
function typeOf(file: ParsedFile): string {
  const type = words(file.fields.text('type', 'issuetype', 'workitemtype')).replace(/^requirement /, '');
  if (type) return type;
  const kind = words(file.fields.text('kind'));
  return levelOfType(kind) || WORK_KINDS.has(kind) ? kind : '';
}

/** `epic` is an epic. `story/progress` names something else. */
function levelOfType(type: string): SpecLevel | undefined {
  if (type === 'program') return 'initiative';
  return type === 'capability' ? 'feature' : levelOfWord(type);
}

const statusFieldOf = (file: ParsedFile): string => file.fields.text('status') || factsOf(file).labels.status || '';

/** A status, priority, parent or ID, as a field or as text. */
const hasWorkField = (file: ParsedFile): boolean =>
  file.fields.text(
    'status', 'priority', 'id', 'key', 'parent', 'parentid', 'parentkey', 'parenttaskid', 'epic', 'epicid', 'feature', 'featureid',
    'initiative', 'initiativeid'
  ) !== '' || Object.keys(factsOf(file).labels).length > 0;

/** Something in the file or its name that shows it is a work item. */
const hasEvidence = (file: ParsedFile): boolean =>
  nameId(file.path) !== null || headingId(file) !== null || hasWorkField(file) || factsOf(file).acceptance || factsOf(file).asAStory;

/** The level from an ID in the name or heading. It needs a second clue. */
function levelFromId(file: ParsedFile, hasSibling: () => boolean): SpecLevel | undefined {
  const named = nameId(file.path);
  const headed = headingId(file);
  const level = named?.level ?? headed?.level;
  if (!level) return undefined;
  // The name and the heading agree when they give the same number.
  const number = named?.number ?? /^\d+(\.\d+)*/.exec(stemOf(file.path))?.[0];
  const agree = !!headed && !!number && (!named || named.level === headed.level) && plainNumber(number) === plainNumber(headed.number);
  const second = agree || hasWorkField(file) || factsOf(file).acceptance || factsOf(file).asAStory || hasSibling();
  return second ? level : undefined;
}
/** `01.2` and `1.2` are the same number. */
const plainNumber = (number: string): string => number.split('.').map(Number).join('.');

interface Found {
  level: SpecLevel;
  kind: string | null;
}

/** Files by folder and name without the ending, in small letters. */
type ByName = Map<string, ParsedFile>;
const nameKey = (folder: string, name: string): string => `${folder}/${name.toLowerCase()}`;

/** The main file of each folder. */
function findMainFiles(files: readonly ParsedFile[], byName: ByName, setup: SpecFolderSetup): Map<string, string> {
  const mains = new Map<string, string>();
  for (const folder of new Set(files.map((file) => parentDir(file.path)))) {
    if (!folder) continue;
    const above = parentDir(folder);
    const group = own(setup.levels, above) ?? folderLevel(above);
    // A general name, such as `index.md`, counts only directly inside a level folder.
    const names = group && group !== 'ignore' && !isStatusFolder(folder) ? [group, 'index', 'readme'] : [];
    for (const name of [baseName(folder), ...names]) {
      const file = byName.get(nameKey(folder, name));
      if (!file) continue;
      mains.set(folder, file.path);
      break;
    }
  }
  return mains;
}

/** Finds the level of each file. Files that are not cards are left out. */
function* findLevels(
  files: readonly ParsedFile[],
  setup: SpecFolderSetup
): Generator<void, { levels: Map<string, Found>; byName: ByName; mains: Map<string, string> }> {
  const kept = files.filter(({ path }) => {
    const above = foldersUp(parentDir(path));
    if (above.some((dir) => own(setup.levels, dir) === 'ignore') || TEMPLATE_RE.test(stemOf(path))) return false;
    // The user's own choice brings back the folder of a tool.
    return !TOOL_PATH_RE.test(path) || above.some((dir) => own(setup.levels, dir) !== undefined);
  });
  const byName: ByName = new Map(kept.map((file) => [nameKey(parentDir(file.path), stemOf(file.path)), file]));
  const mains = findMainFiles(kept, byName, setup);
  const itemFolders = new Set(mains.keys());

  /** What the files of one folder have in common. */
  const types = new Map<string, Set<string>>();
  const ids = new Map<string, number>();
  for (const file of kept) {
    const folder = parentDir(file.path);
    let found = types.get(folder);
    if (!found) types.set(folder, (found = new Set()));
    found.add(typeOf(file));
    if (nameId(file.path) || headingId(file)) ids.set(folder, (ids.get(folder) ?? 0) + 1);
  }
  const featureIsKind = (folder: string): boolean => {
    const found = types.get(folder)!;
    return !found.has('story') && !found.has('user story') && BESIDE_FEATURE_KINDS.some((kind) => found.has(kind));
  };

  const levels = new Map<string, Found>();
  /** Levels that the user chose. No other rule removes them. */
  const chosenByUser = new Set<string>();
  /** A general main file or a file in `features/` with nothing that shows it is a work item. */
  const weak = new Map<string, { file: ParsedFile; general: boolean }>();
  let read = 0;
  for (const file of kept) {
    if (++read % STEP === 0) yield;
    const { path } = file;
    const folder = parentDir(path);
    const stem = stemOf(path);
    const above = foldersUp(folder);
    const main = mains.get(folder) === path;
    // A file belongs to a level folder when it is directly inside, or is the main file of its own folder.
    const groupLevel = (levelOf: (dir: string) => SpecLevel | undefined): SpecLevel | undefined => {
      if (FOLDER_NOTE_RE.test(stem) && !main) return undefined;
      if (!main) return levelOf(folder) ?? (isStatusFolder(folder) ? levelOf(parentDir(folder)) : undefined);
      for (const dir of above.slice(1)) {
        const level = levelOf(dir);
        if (level) return level;
        // Inside another item's folder, the level folder above describes that item, not this file.
        if (itemFolders.has(dir)) return undefined;
      }
      return undefined;
    };

    const type = typeOf(file);
    const typed = levelOfType(type);
    const kind = WORK_KINDS.has(type) ? type : null;
    if (type && !typed && !kind) continue;
    const chosen = groupLevel((dir) => own(setup.levels, dir) as SpecLevel | undefined);
    if (chosen) {
      levels.set(path, { level: chosen, kind: chosen === 'story' ? kind : null });
      chosenByUser.add(path);
      continue;
    }

    const suffix = SUFFIX_RE.exec(baseName(path).replace(MARKDOWN_RE, ''))?.[1].toLowerCase();
    let level = typed ?? (kind ? 'story' : suffix ? LEVEL_BY_SUFFIX[suffix] : undefined);
    if (type === 'feature' && featureIsKind(folder)) continue;
    if (!level && !type) {
      const fromId = FOLDER_NOTE_RE.test(stem) ? undefined : levelFromId(file, () => (ids.get(folder) ?? 0) > 1);
      level = fromId ?? groupLevel(folderLevel);
      if (level && LIST_NAME_RE.test(stem)) continue;
      if (level && !fromId) {
        const general = main && stem.toLowerCase() !== baseName(folder).toLowerCase() && FOLDER_NOTE_RE.test(stem);
        const inFeatures = !main && level === 'feature';
        if ((general || inFeatures) && !hasEvidence(file)) weak.set(path, { file, general });
      }
    }
    if (!level || (level === 'story' && LIST_NAME_RE.test(stem) && !suffix)) continue;
    levels.set(path, { level, kind });
  }

  dropWeak(levels, weak, kept);

  // A plan, review or result next to a story belongs to that story.
  for (const [path] of levels) {
    const base = COMPANION_RE.exec(stemOf(path))?.[1];
    const story = base === undefined ? undefined : byName.get(nameKey(parentDir(path), base));
    if (story && story.path !== path && levels.get(story.path)?.level === 'story' && !chosenByUser.has(path)) levels.delete(path);
  }

  // Numbered files next to the main file of an epic or feature are its stories.
  for (const file of kept) {
    if (levels.has(file.path) || typeOf(file) || !/^\d+$/.test(stemOf(file.path))) continue;
    const main = levels.get(mains.get(parentDir(file.path)) ?? '')?.level;
    if ((main === 'epic' || main === 'feature') && statusFieldOf(file)) levels.set(file.path, { level: 'story', kind: null });
  }

  // A single note with `type: task` must not turn the board on.
  if (![...levels.values()].some((found) => !found.kind)) levels.clear();
  return { levels, byName, mains };
}

/**
 * The features that another item names as its own: a story with a parent feature, or a list under
 * "Features". The answer holds paths, and names in small letters.
 */
function pointedFeatures(levels: ReadonlyMap<string, Found>, sources: readonly ParsedFile[]): Set<string> {
  const found = new Set<string>();
  for (const file of sources) {
    const level = levels.get(file.path)?.level;
    if (!level) continue;
    for (const link of factsOf(file).links) {
      if (link.section === 'feature' || (level === 'story' && link.parentLabels.includes('feature'))) found.add(link.target);
    }
    if (level !== 'story') continue;
    const value = file.fields.text('featureid', 'featurekey', 'featurelink', 'feature', 'parent') || factsOf(file).labels.feature;
    const link = value ? [...value.matchAll(LINK_RE)][0] : undefined;
    if (value) found.add(stemOf(link ? (link[1] ?? link[2]) : value).toLowerCase());
  }
  return found;
}

/** Removes the weak candidates that nothing else points to. */
function dropWeak(
  levels: Map<string, Found>,
  weak: ReadonlyMap<string, { file: ParsedFile; general: boolean }>,
  sources: readonly ParsedFile[]
): void {
  if (weak.size === 0) return;
  /** Each folder above an item, with the lowest level (highest rank) and whether it holds a story. */
  const lowest = new Map<string, number>();
  for (const [path, { level }] of levels) {
    if (weak.has(path)) continue;
    for (const folder of foldersUp(parentDir(path))) {
      if ((lowest.get(folder) ?? -1) >= rank(level)) break;
      lowest.set(folder, rank(level));
    }
  }
  const pointedTo = pointedFeatures(levels, sources);
  for (const [path, { file, general }] of weak) {
    const level = levels.get(path)!.level;
    const folder = general ? parentDir(path) : `${parentDir(path)}/${stemOf(path)}`;
    if ((lowest.get(folder) ?? -1) > rank(level)) continue;
    if (level === 'feature') {
      const links = factsOf(file).links;
      if (links.some((link) => levels.get(link.target)?.level === 'epic' || link.section === 'story')) continue;
      if (pointedTo.has(path) || pointedTo.has(stemOf(path).toLowerCase())) continue;
    }
    levels.delete(path);
  }
}

/** Folders that act as an item without having a main file, such as `features/ft-01/`. */
function findFolderItems(levels: ReadonlyMap<string, Found>, setup: SpecFolderSetup): Map<string, SpecLevel> {
  // The highest level (lowest rank) inside each folder.
  const highest = new Map<string, number>();
  for (const [path, { level }] of levels) {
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

const ID_IN_NAME_RE = /^((?:[a-z]+-)?\d+(?:\.\d+)*)(?=[-_.\s]|$)/i;
/** Names that say nothing, so the folder gives the ID and title. */
const GENERAL_NAME_RE = /^(initiative|epic|feature|story|index|readme)$/i;

/** The statuses that the checkboxes of a story give. */
const CHECKBOX_STATUS = { none: 'To Do', some: 'In Progress', all: 'Done' } as const;

type About = Pick<SpecItem, 'id' | 'title' | 'status' | 'priority'>;

function describe(file: ParsedFile, level: SpecLevel, main: boolean, byName: ByName): About {
  const { fields, path } = file;
  const { h1, labels, checked, boxes } = factsOf(file);
  const folder = parentDir(path);
  const stem = stemOf(path);
  const general = main && GENERAL_NAME_RE.test(stem);
  const headed = HEADING_ID_RE.exec(h1);
  const sameLevel = !!headed && levelOfWord(headed[1]) === level;
  const id =
    fields.text('id', 'key') ||
    ID_IN_NAME_RE.exec(stem)?.[1] ||
    (sameLevel ? headed[2] : '') ||
    (general ? ID_IN_NAME_RE.exec(baseName(folder))?.[1] : '') ||
    '';
  let title = fields.text('title');
  if (!title) {
    // `# [Title]` is left over from a template.
    title = realValue(h1) ? h1 : '';
    if (id && title.toLowerCase().startsWith(id.toLowerCase())) {
      title = title.slice(id.length).replace(/^\s*[-–—:.]\s*/, '').trim() || title;
    }
    title ||= fields.text('summary', 'name');
  }
  // `Story 1.1: Setup` is "Setup".
  const prefix = HEADING_ID_RE.exec(title);
  if (prefix && levelOfWord(prefix[1]) === level) title = title.slice(prefix[0].length).replace(/^[\s:.–—-]+/, '') || title;

  let status = statusFieldOf(file);
  for (const ending of status ? [] : ['result', 'plan']) {
    const other = byName.get(nameKey(folder, `${stem}-${ending}`));
    // Only a BMAD ticket file speaks for the story.
    if (other?.fields.text('ticket')) status = statusFieldOf(other);
    if (status) break;
  }
  const statusFolder = main ? parentDir(folder) : folder;
  if (!status && isStatusFolder(statusFolder)) status = baseName(statusFolder);
  if (!status && level === 'story' && boxes > 0) {
    status = CHECKBOX_STATUS[checked === 0 ? 'none' : checked === boxes ? 'all' : 'some'];
  }
  return {
    id,
    title: title || (general ? baseName(folder) : stem),
    status,
    priority: fields.text('priority') || labels.priority || '',
  };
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
  const { levels, byName, mains } = yield* findLevels(parsed, setup);
  yield;
  const sources = new Map(parsed.map((file) => [file.path, file]));

  const items = new Map<string, SpecItem>();
  const blank = { parent: null, parentReason: null, conflict: null, stages: null };
  for (const [path, { level, kind }] of levels) {
    const about = describe(sources.get(path)!, level, mains.get(parentDir(path)) === path, byName);
    items.set(path, { key: path, path, level, kind, ...about, ...blank, dependsOn: [] });
    if (items.size % STEP === 0) yield;
  }
  for (const [folder, level] of findFolderItems(levels, setup)) {
    items.set(folder, {
      key: folder, path: null, level, kind: null, id: '', title: baseName(folder), status: '', priority: '', ...blank, dependsOn: [],
    });
  }

  const byId = new Map<string, SameId>();
  /** Null: more than one epic has this title, so it names none. */
  const epicByTitle = new Map<string, SpecItem | null>();
  /** By the name of the item's file or folder. */
  const bySpecName = new Map<string, SameId>();
  /** Epics by the number in their ID. */
  const byNumber = new Map<string, SameId>();
  const byFolder = new Map<string, SpecItem[]>();
  const index = (map: Map<string, SameId>, key: string, item: SpecItem): void => {
    let same = map.get(key);
    if (!same) map.set(key, (same = new Map()));
    addById(same, item);
  };
  const push = (map: Map<string, SpecItem[]>, key: string, item: SpecItem): void => {
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  };
  for (const item of items.values()) {
    if (item.id) index(byId, item.id.toLowerCase(), item);
    if (item.level === 'epic') {
      const name = words(item.title);
      epicByTitle.set(name, epicByTitle.has(name) ? null : item);
      const number = /(?:^|-)(\d+)$/.exec(item.id)?.[1];
      if (number) index(byNumber, plainNumber(number), item);
    }
    if (item.path === null) index(bySpecName, baseName(item.key).toLowerCase(), item);
    else {
      const stem = stemOf(item.path);
      if (!GENERAL_NAME_RE.test(stem)) index(bySpecName, stem.toLowerCase(), item);
      const folder = baseName(parentDir(item.path)).toLowerCase();
      if (mains.get(parentDir(item.path)) === item.path && folder !== stem.toLowerCase()) index(bySpecName, folder, item);
    }
    // A main file stands for its folder. A folder item stands for itself.
    push(byFolder, item.path === null ? item.key : parentDir(item.key), item);
  }

  /** The item a field value names: a path, a Markdown link, or an ID. A parent can also be named by its file or folder. */
  const lookUp = (value: string, from: SpecItem, levels: readonly SpecLevel[], names = true): SpecItem | null => {
    const link = [...value.matchAll(LINK_RE)][0];
    const text = link ? (link[1] ?? link[2]) : value;
    if (link || text.includes('/') || MARKDOWN_RE.test(text)) {
      for (const path of frontmatterCandidatePaths(text, from.key)) {
        const item = items.get(path);
        if (item && item !== from && levels.includes(item.level)) return item;
      }
      return null;
    }
    // `EP-01: Auth` names EP-01.
    const id = byId.get(text.toLowerCase()) ?? byId.get(/^([a-z]+-\d+(?:\.\d+)*)(?=[\s:–—])/i.exec(text)?.[1].toLowerCase() ?? '');
    const same = id ?? (names ? bySpecName.get(text.toLowerCase()) : undefined);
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
    linksOf.set(path, factsOf(sources.get(path)!).links);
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
    const links = (item.path === null ? [] : linksOf.get(item.path)!)
      .map((link) => ({ ...link, item: items.get(link.target) }))
      .filter((link): link is BodyLink & { item: SpecItem } => link.item !== undefined && higher(link.item));

    const setFolder = foldersUp(folder).find((dir) => own(setup.parents, dir));
    const set = setFolder === undefined ? undefined : items.get(setup.parents![setFolder]);

    const source = item.path === null ? null : sources.get(item.path)!;
    const labels = source ? factsOf(source).labels : {};
    /** The front matter wins over the same label in the text. */
    const values = (label: Label, ...keys: string[]): string[] => {
      const found = source?.fields.list(...keys) ?? [];
      return found.length > 0 ? found : labels[label] ? [labels[label]] : [];
    };
    const higherLevels = SPEC_LEVELS.slice(0, rank(item.level));
    const named = [
      ...values('parent', 'parent', 'parentid', 'parentkey', 'parenttaskid').map((value) => lookUp(value, item, higherLevels)),
      ...higherLevels.flatMap((level) =>
        level === 'story' ? [] : values(level, `${level}id`, `${level}key`, `${level}link`, level).map((value) => lookUp(value, item, [level]))
      ),
    ];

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

    const epicName = words(source?.fields.text('epic') || labels.epic || '');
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
    // The number is the weakest clue, so it never argues with another one.
    const number = !parent && item.level === 'story' ? /^(\d+)\.\d+$/.exec(item.id)?.[1] : undefined;
    const numbered = number === undefined ? undefined : byNumber.get(plainNumber(number));
    if (numbered) {
      parent = nearest(numbered, item, ['epic']);
      if (parent) reason = 'number';
    }
    item.parent = parent?.key ?? null;
    item.parentReason = reason;
    const other = others.find(
      ([, answer]) => reason !== 'setup' && answer !== parent && !isAbove(answer, parent!) && !isOpenTo(answer, parent!) && !isOpenTo(parent!, answer)
    );
    item.conflict = other ? { reason: other[0], parent: other[1].key } : null;

    if (item.path === null) continue;
    const { fields } = sources.get(item.path)!;
    const needed = [...fields.list('dependson', 'dependencies', 'after'), ...fields.list('blockedby')].map((value) =>
      lookUp(value, item, SPEC_LEVELS, false)
    );
    item.dependsOn = [...new Set(needed.flatMap((other) => (other ? [other.key] : [])))];
  }

  for (const file of parsed) {
    if (typeOf(file) !== 'story/progress') continue;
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
  // `✅ Done (2026-01-01)` is `done`.
  const text = status.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim();
  const open = /[)\]]$/.test(text) ? Math.max(text.lastIndexOf('('), text.lastIndexOf('[')) : -1;
  return (open > 0 ? text.slice(0, open) : text).toLowerCase().replace(/[\s_'’-]+/g, '');
}

const DEFAULT_STATUSES: Readonly<Record<BoardColumn, readonly string[]>> = {
  open: [
    'Draft', 'Drafted', 'Refinement', 'Analysis', 'Proposed', 'Idea', 'Quality Gate Checked', 'To Do', 'New', 'Open',
    'Backlog', 'Ready', 'Published', 'Approved', 'Signed-off', 'Selected for Development', 'Planned', 'Ready for Dev',
    'Pending', 'Not Started',
  ],
  progress: [
    'In Progress', 'Active', 'Doing', 'Started', 'Initiated', 'Committed', 'In Development', 'Implemented', 'Blocked',
    'On Hold', 'In Review', 'Review', 'Code Review', 'Pending Code Review', 'Ready for QA', 'Ready for Test', 'In QA',
    'Testing', 'In Test', 'UAT', 'WIP', 'Built', 'Verified',
  ],
  closed: [
    'Done', 'Resolved', 'Closed', 'Completed', 'Released', 'Deployed', 'Cancelled', 'Canceled', 'Deprecated', 'Removed',
    'Rejected', "Won't Do", 'Duplicate', 'Obsolete', 'Complete', 'Accepted', 'Shipped', 'Archived', 'Superseded', 'Dropped',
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
