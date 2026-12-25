/**
 * Rules for the spec board: which Markdown files are initiatives, epics, features and stories,
 * how they nest, and which column a status belongs to.
 * Pure (no screen, no file access), and free of the page renderer so the sidebar stays light.
 */
import { frontmatterCandidatePaths } from './markdown/frontmatterLinks.ts';
import {
  HEADING_ID_RE, LINK_RE, MARKDOWN_RE, SPEC_LEVELS, SUFFIX_RE, WORK_KINDS, checklistOf, factsOf, headingId, levelOfWord, nameId, outlineOf,
  own, parseSpecs, realValue, stemOf, tableRows, tasksOf, words,
} from './specFile.ts';
import { applyBmad } from './specBmad.ts';
import { readFrameworks } from './specFrameworks.ts';
import { backlogDirs, closedIntents, isSpecSidecar, passedStories, type PassedStory } from './specSidecars.ts';
import { applyLearnedParentRules, matchTemplateLevels, onlyIgnored, usesExamples } from './specTemplates.ts';
import { statusKey, statusText } from './specStatus.ts';
import type { FrameworkItem } from './specFrameworks.ts';
import type { BodyLink, Boxes, HeadingItem, Label, ParsedFile, SpecCache, SpecFile, SpecLevel } from './specFile.ts';
import { baseName, parentDir } from './ui/fileManage.ts';
import { BOARD_COLUMNS, type BoardColumn, type SpecFolderSetup, type StatusSetup } from '../../shared/src/specs.ts';

export { SPEC_LEVELS, parseSpecs };
export type { SpecCache, SpecFile, SpecLevel };
export { BOARD_COLUMNS };
export type { BoardColumn, SpecFolderSetup, StatusSetup };

/** Why an item has its parent. */
export type ParentReason = 'setup' | 'heading' | 'field' | 'label' | 'link' | 'folder' | 'title' | 'number';

export type StageState = 'none' | 'doing' | 'done';
export interface DeliveryStage {
  name: 'BA' | 'Dev' | 'Test';
  value: string;
  state: StageState;
}

export interface SpecItem {
  /**
   * File path, or folder path for a folder without its own file. An item inside a file has the path, `#` and
   * an anchor. IDs can repeat, keys cannot. Never read a path out of a key: a file name can contain `#`.
   */
  key: string;
  /** Null when the item is only a folder. */
  path: string | null;
  /** The anchor to open inside the file. Null is the whole file. */
  heading: string | null;
  /** The place of an item inside its file, in reading order. */
  at?: number;
  /** A table row: it has no section of its own. */
  row?: boolean;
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
  initiative: 'initiative', epic: 'epic', feature: 'feature', us: 'story', story: 'story', 'user-story': 'story',
};
/** Next to these kinds of work, `feature` is also a kind of work and not a level. */
const BESIDE_FEATURE_KINDS = ['bug', 'chore', 'enhancement', 'refactor'];
const TEMPLATE_RE = /(^|[-_. ])template$/i;
export const FOLDER_NOTE_RE = /^(index|readme)$/i;
/** Files that list many items. */
export const LIST_NAME_RE = /^(stories|epics|features|user[-_ ]stories|personas)([-_. ]|$)/i;
/** Files that belong to the story with the rest of the name. */
export const COMPANION_RE = /^(.+)-(plan|design|research|result|review|analysis|notes|tasks|progress|retrospective)$/i;
/** Files with these names hold items: a backlog, a list of stories, a spec. */
const HOLDER_NAME_RE =
  /^(stories|epics|features|initiatives|user[-_ ]stories|backlog|requirements|spec|prd)$|^prd[-_ ]|[-_ ](backlog|stories|epics|prd)$|^(epic|feature)[-_ ]?\d/i;
const HOLDER_FOLDER_RE = /^(initiatives|epics|features|stories|user[-_ ]stories|backlog|requirements|prd|epic|feature)$/i;
/** Texts about the work: a guide, a plan or a report names epics and stories that are not its own. */
export const ABOUT_NAME_RE =
  /^(readme|changelog|sprint|writing|how[-_ ]?to)([-_. ]|$)|(^|[-_. ])(guide|howto|examples?|tutorial|cheatsheet|checklist|report|review|plan|planning|retrospective|retro|summary|assessment|map|matrix|progress|tracking|status|tasks?|notes|log|index|result|analysis|research|design|template|personas?)([-_. ]\d[\d_.-]*)?$/i;
const RETRO_NAME_RE = /(^|[-_. ])(retrospective|retro)([-_. ]\d[\d_.-]*)?$/i;
export const ABOUT_FOLDER_RE = /(^|\/)(guides?|tutorials|how-to|retrospectives|reports|reviews|plans|research|examples)(\/|$)/i;
/** Folders of the tools themselves: their templates, commands and skills are not specs. */
const TOOL_PATH_RE = /(^|\/)(templates|archive-v6|\.github|\.specify|_bmad|\.bmad-core|\.kiro\/(settings|steering))\/|(^|\/)\.[^/]+\/([^/]+\/)*(commands|skills|agents|rules|prompts|hooks)\//i;

/** A file that BMAD 6 or 7 writes while it builds one story. It is that story, or a part of it. */
function isBuildRecord(file: ParsedFile): boolean {
  if (!/^(feature|bugfix|refactor|chore)$/.test(words(file.fields.text('type')))) return false;
  if (!/^(draft|ready for dev|in progress|in review|built|done|blocked|dropped)$/.test(words(file.fields.text('status')))) return false;
  // These fields can be empty, so only their names count.
  const front = file.text.split(/^---[ \t]*$/m, 2)[1] ?? '';
  if (/(^|\/)_bmad-output\//.test(file.path)) return /^(route|ticket|baseline_revision):/m.test(front);
  // Other tools use these names too, so elsewhere only a BMAD route counts. A new draft has an empty one.
  if (!/^route:/m.test(front)) return false;
  const route = file.fields.text('route');
  return route ? BUILD_ROUTE_RE.test(route) : /^(baseline_revision|review_loop_iteration):/m.test(front);
}
/** The `route` values of BMAD 6 and 7. */
const BUILD_ROUTE_RE = /^(oneshot|one-shot|dispatch|full|plan-code-review)$/i;
/** `spec-1-1-name` and `1-1-name` build story 1.1. A date, such as `2026-01-05-name`, is not a number of a story. */
const BUILD_ID_RE = /^(?:spec-)?(?!\d{4}-\d\d-\d\d)(\d+)-(\d+[a-z]?)(?=-|$)/i;
const BUILD_KIND: Readonly<Record<string, string>> = { bugfix: 'bug', chore: 'chore' };

/** The retrospective and the context cache of a BMAD epic. */
const isEpicNote = (file: ParsedFile): boolean => {
  const stem = stemOf(file.path);
  if (/^epic-\d+-retro(spective)?([-_]\d[\d-]*)?$/i.test(stem)) return true;
  return /^epic-\d+-context$/i.test(stem) && /^epic \d+ context\b/i.test(factsOf(file).h1);
};

/** The project of a file inside `_bmad-output`. Null: not there. One repo can hold several projects. */
const projectOf = (item: SpecItem): string | null => /^(.*?)_bmad-output\//.exec(item.path ?? item.key)?.[1] ?? null;
const otherProject = (a: SpecItem, b: SpecItem): boolean => {
  const [one, two] = [projectOf(a), projectOf(b)];
  return one !== null && two !== null && one !== two;
};

/** One card for each story that build files name: the story file, or else the latest build file. */
function dropOlderBuilds(levels: Map<string, Found>, files: readonly ParsedFile[]): void {
  const numberOf = (file: ParsedFile): string | null => {
    const found = BUILD_ID_RE.exec(stemOf(file.path));
    return found ? `${parentDir(file.path)}/${found[1]}.${found[2]}`.toLowerCase() : null;
  };
  const stories = files.filter((file) => levels.get(file.path)?.level === 'story' && numberOf(file) !== null);
  const written = new Set(stories.filter((file) => !isBuildRecord(file)).map(numberOf));
  const latest = new Map<string, string>();
  const builds = stories.filter(isBuildRecord).sort((a, b) => stemOf(a.path).localeCompare(stemOf(b.path), undefined, { numeric: true }));
  for (const file of builds) {
    const number = numberOf(file)!;
    const before = latest.get(number);
    if (before !== undefined) levels.delete(before);
    if (written.has(number)) levels.delete(file.path);
    else latest.set(number, file.path);
  }
}

/** CCPM moves finished epics here, `.archived/` before version 2. */
const CCPM_ARCHIVE_RE = /(^|\/)\.claude\/epics\/\.?archived$/i;
/** CCPM writes the level before each title: `Epic: x`, `Task: y`. */
const CCPM_PATH_RE = /(^|\/)\.claude\/epics\//i;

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
  FOLDER_STATUSES.has(statusKey(baseName(folder))) && folderLevel(parentDir(folder)) !== undefined;

/** The type field of a file. `kind` has other meanings too, so it counts only with a known value. */
export function typeOf(file: ParsedFile): string {
  const type = words(file.fields.text('type', 'issuetype', 'workitemtype')).replace(/^requirement /, '');
  // `Technical User Story` is a story, `Business Epic` an epic and `New Feature` a feature.
  if (type) return /^[^/]* (story|epic|feature)$/.exec(type)?.[1] ?? type;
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

/** The word at the start or end of a name: `us-pay`, `pay_us`, `pay (user story)` or `[Epic] Payments`. */
const NAME_WORD_RE =
  /^[[(]?(us|user[-_ ]?story|story|epic|feature)[\])]?[-_ ]+[^-_ ]|[^-_ ][-_ ]+[[(]?(us|user[-_ ]?story|story|epic|feature)[\])]?$/i;
function nameWord(name: string): 'us' | 'userstory' | 'story' | 'epic' | 'feature' | undefined {
  const match = NAME_WORD_RE.exec(name);
  return (match?.[1] ?? match?.[2])?.toLowerCase().replace(/[-_ ]/g, '') as ReturnType<typeof nameWord>;
}

/** `epic-01-payments/` or `epic-payments/`. */
const isEpicFolder = (folder: string): boolean => nameId(folder)?.level === 'epic' || nameWord(baseName(folder)) === 'epic';
/** The same, or `feature-01-search/`. A folder such as `feature-flags/` needs the number. */
const inEpicFolder = (path: string): boolean =>
  foldersUp(parentDir(path)).some((folder) => isEpicFolder(folder) || nameId(folder)?.level === 'feature');

/** The level of the main file of such a folder: `epic-payments/epic.md` or `feature-01-search/feature-01-search.md`. */
function levelFromFolder(folder: string, stem: string): SpecLevel | undefined {
  const name = stem.toLowerCase();
  const same = name === baseName(folder).toLowerCase();
  if (isEpicFolder(folder)) return same || name === 'epic' ? 'epic' : undefined;
  const numbered = nameId(folder)?.level === 'feature';
  return (numbered && same) || (name === 'feature' && (numbered || nameWord(baseName(folder)) === 'feature')) ? 'feature' : undefined;
}

/** The level from an ID in the name or heading. It needs a second clue. */
function levelFromId(file: ParsedFile, hasSibling: () => boolean): SpecLevel | undefined {
  const named = nameId(file.path);
  const headed = headingId(file);
  const level = named?.level ?? headed?.level;
  if (!level) return undefined;
  // The name and the heading agree when they give the same number.
  const number = named?.number ?? /^\d+(\.\d+)*/.exec(stemOf(file.path))?.[0];
  const agree = !!headed && !!number && (!named || named.level === headed.level) && plainNumber(number) === plainNumber(headed.number);
  const second = agree || hasWorkField(file) || factsOf(file).acceptance || factsOf(file).asAStory || inEpicFolder(file.path) || hasSibling();
  return second ? level : undefined;
}
/** `01.2` and `1.2` are the same number. */
const plainNumber = (number: string): string => number.split('.').map(Number).join('.');

const AS_A_STORY_RE = /\bas an?\b[^.!?]{1,200}?\bI want\b/gi;
/** `# User Story: Pay an invoice`, `# Epic - Payments` or `# Feature: Search`. */
const LEVEL_LABEL_RE = /^(user story|story|epic|feature)\s*[:–—-]\s*\S/i;

/** The level of a file that only its text gives away. An unknown type, such as `Requirement`, does not matter here. */
function levelFromText(file: ParsedFile, inEpic: boolean): SpecLevel | undefined {
  const stem = stemOf(file.path);
  // Lists, notes and files such as `pay.gui.md` quote the stories of other files.
  if (ABOUT_NAME_RE.test(stem) || ABOUT_FOLDER_RE.test(parentDir(file.path)) || HOLDER_NAME_RE.test(stem) || LIST_NAME_RE.test(stem)) return undefined;
  if (FOLDER_NOTE_RE.test(stem) || /\.[a-z][a-z-]*$/i.test(stem)) return undefined;
  const { h1, acceptance, asAStory, links } = factsOf(file);
  const label = LEVEL_LABEL_RE.exec(h1);
  const word = nameWord(stem);
  const group = label ? levelOfWord(label[1]) : word;
  if (group === 'epic' || group === 'feature') {
    // A status says little if the type names something else, such as `Architecture`, or for a name such as `feature-flags`.
    const status = hasWorkField(file) && (label !== null || (group === 'epic' && !typeOf(file)));
    const below = group === 'feature' && (asAStory || (inEpic && !typeOf(file)));
    return status || below || acceptance || links.some((link) => link.section === 'story') ? group : undefined;
  }
  if (word === 'userstory' && !typeOf(file)) return 'story';
  // `about-us` and `success-story` are normal names, so these words need a second clue.
  if (word && (acceptance || (inEpic && !typeOf(file)))) return 'story';
  if (!asAStory || !(acceptance || inEpic || label || word || (nameId(file.path) ?? headingId(file))?.level === 'story')) return undefined;
  // A file with many stories is a list, not one story.
  const stories = file.body.replace(/[*_]/g, '').match(AS_A_STORY_RE)?.length ?? 0;
  return stories === 1 && outlineOf(file).items.length === 0 ? 'story' : undefined;
}

interface Found {
  level: SpecLevel;
  kind: string | null;
  /** The user chose it in the folder setup. */
  chosen?: true;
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
    const group = own(setup.levels, above) ?? folderLevel(CCPM_ARCHIVE_RE.test(above) ? parentDir(above) : above);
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

/** False for templates, the folders of tools and folders that the user left out. */
export function isKept(path: string, setup: SpecFolderSetup): boolean {
  return !TEMPLATE_RE.test(stemOf(path)) && isKeptFolder(path, setup);
}

/** The same, for a file whose own name says nothing, such as a task about a template. */
function isKeptFolder(path: string, setup: SpecFolderSetup): boolean {
  const above = foldersUp(parentDir(path));
  if (above.some((dir) => own(setup.levels, dir) === 'ignore')) return false;
  // The user's own choice brings back the folder of a tool.
  // A choice for the top-level files says nothing about tool folders.
  return !TOOL_PATH_RE.test(path) || above.some((dir) => dir !== '' && own(setup.levels, dir) !== undefined);
}

/** Finds the level of each file. Files that are not cards are left out. */
function* findLevels(
  files: readonly ParsedFile[],
  setup: SpecFolderSetup
): Generator<void, { levels: Map<string, Found>; byName: ByName; mains: Map<string, string> }> {
  const kept = files.filter((file) => isKept(file.path, setup) && !isEpicNote(file));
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
    const build = isBuildRecord(file);
    const typed = build ? 'story' : levelOfType(type);
    const kind = build ? (BUILD_KIND[type] ?? null) : WORK_KINDS.has(type) ? type : null;
    // `story/progress` is a part of a story, so the user's level does not make it a card.
    if (type.includes('/')) continue;
    const suffix = SUFFIX_RE.exec(baseName(path).replace(MARKDOWN_RE, ''))?.[1].toLowerCase();
    // The user's choice wins over all rules below. A file such as `story/story.md` is the main file of its
    // own folder, so no folder above covers it.
    const userLevel = (dir: string) => own(setup.levels, dir) as SpecLevel | undefined;
    const chosen =
      groupLevel(userLevel) ?? (main && !typed && !suffix && !folderLevel(parentDir(folder)) ? userLevel(folder) : undefined);
    if (chosen) {
      levels.set(path, { level: chosen, kind: chosen === 'story' ? kind : null, chosen: true });
      chosenByUser.add(path);
      continue;
    }
    // The name ending is as clear as a type, so it also counts next to a type that is not known.
    if (type && !typed && !kind && !suffix) continue;

    let level = typed ?? (kind ? 'story' : suffix ? LEVEL_BY_SUFFIX[suffix] : undefined);
    if (type === 'feature' && !build && featureIsKind(folder)) continue;
    if (!level && !type) {
      const fromId = FOLDER_NOTE_RE.test(stem) ? undefined : levelFromFolder(folder, stem) ?? levelFromId(file, () => (ids.get(folder) ?? 0) > 1);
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

  const epicFolders = new Set(
    [...mains].filter(([, path]) => ['epic', 'feature'].includes(levels.get(path)?.level ?? '')).map(([folder]) => folder)
  );
  read = 0;
  for (const file of kept) {
    if (++read % STEP === 0) yield;
    const type = typeOf(file);
    if (levels.has(file.path) || type.includes('/') || levelOfType(type)) continue;
    const inEpic = inEpicFolder(file.path) || foldersUp(parentDir(file.path)).some((folder) => epicFolders.has(folder));
    const level = levelFromText(file, inEpic);
    if (level) levels.set(file.path, { level, kind: null });
  }

  // A plan, review or result next to a story belongs to that story.
  for (const [path] of levels) {
    const base = COMPANION_RE.exec(stemOf(path))?.[1];
    const story = base === undefined ? undefined : byName.get(nameKey(parentDir(path), base));
    if (story && story.path !== path && levels.get(story.path)?.level === 'story' && !chosenByUser.has(path)) levels.delete(path);
  }

  dropOlderBuilds(levels, kept);

  // Numbered files next to the main file of an epic or feature are its stories.
  for (const file of kept) {
    if (levels.has(file.path) || typeOf(file) || !/^\d+$/.test(stemOf(file.path))) continue;
    const main = levels.get(mains.get(parentDir(file.path)) ?? '')?.level;
    if ((main === 'epic' || main === 'feature') && statusFieldOf(file)) levels.set(file.path, { level: 'story', kind: null });
  }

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
    // Stories inside the file are below it too.
    if (outlineOf(file).items.some((item) => !item.requirement && rank(item.level) > rank(level))) continue;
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

const ID_IN_NAME_RE = /^((?:[a-z]+-|(?:us|epic|feature|story)_?)?\d+(?:\.\d+)*)(?=[-_.\s]|$)/i;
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
  // BMAD writes `1-1-name.md` for `Story 1.1`.
  const dashed = sameLevel && headed[2].includes('.') ? headed[2].replace(/\./g, '-') : '';
  const built = isBuildRecord(file) ? BUILD_ID_RE.exec(stem) : null;
  const id =
    fields.text('id', 'key') ||
    (built ? `${built[1]}.${built[2]}` : '') ||
    (dashed && new RegExp(`^${dashed}([-_ ]|$)`).test(stem) ? headed![2] : '') ||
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
  if (CCPM_PATH_RE.test(path)) title = title.replace(/^(epic|task):\s*/i, '') || title;

  let status = statusFieldOf(file);
  for (const ending of status ? [] : ['result', 'plan']) {
    const other = byName.get(nameKey(folder, `${stem}-${ending}`));
    // Only a BMAD ticket file speaks for the story.
    if (other?.fields.text('ticket')) status = statusFieldOf(other);
    if (status) break;
  }
  const statusFolder = main ? parentDir(folder) : folder;
  if (main && CCPM_ARCHIVE_RE.test(statusFolder) && columnOf(status) !== 'closed') status = 'Archived';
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
  for (const folder of searchFolders(parentDir(item.path ?? item.key))) {
    const list = folders.get(folder);
    // Three are enough: the searching item itself, and two others that make a tie.
    if (!list) folders.set(folder, [item]);
    else if (list.length < 3) list.push(item);
  }
}

/** Items that share an ID are told apart by the folder they are nearest to. A tie gives no answer. */
function nearest(same: SameId, from: SpecItem, levels: readonly SpecLevel[]): SpecItem | null {
  for (const folder of searchFolders(parentDir(from.path ?? from.key))) {
    let found: SpecItem | null = null;
    for (const level of levels) {
      for (const item of same.get(level)?.get(folder) ?? []) {
        if (item === from || otherProject(item, from)) continue;
        if (found) return null;
        found = item;
      }
    }
    if (found) return found;
  }
  return null;
}

/** A file whose headings or table rows are items. */
interface Holder {
  file: ParsedFile;
  /** The level of the file itself, if it is an item. */
  level: SpecLevel | undefined;
  /** Headings of the file that count, with `parent` as an index into this list. */
  items: HeadingItem[];
}

/** Which headings of this file are items. Null: none. */
function holderOf(file: ParsedFile, level: SpecLevel | undefined, byName: ByName): Holder | null {
  if (level === 'story') return null;
  const { path } = file;
  const folder = parentDir(path);
  const stem = stemOf(path);
  // A retrospective, or a plan or review next to its file, repeats the items of another file.
  const base = COMPANION_RE.exec(stem)?.[1];
  if (RETRO_NAME_RE.test(stem) || (base !== undefined && byName.has(nameKey(folder, base)))) return null;
  // Only an ID or a type shows that a file is an item. A folder alone does not.
  const sure = level !== undefined && Boolean(nameId(path) || headingId(file) || typeOf(file) || SUFFIX_RE.test(path.replace(MARKDOWN_RE, '')));
  // Else it must not be a text about the work, or a typed note.
  if (!sure && (ABOUT_NAME_RE.test(stem) || ABOUT_FOLDER_RE.test(folder) || (!level && typeOf(file) && !HOLDER_NAME_RE.test(stem)))) return null;
  const outline = outlineOf(file);
  if (outline.storyFile || outline.items.length === 0) return null;
  // Kiro and tools like it: `requirements.md` next to a design or a task list.
  const requirements =
    stem.toLowerCase() === 'requirements' && (byName.has(nameKey(folder, 'design')) || byName.has(nameKey(folder, 'tasks')));
  const items: HeadingItem[] = [];
  /** Index in the outline to index in `items`; a heading that does not count passes its parent on. */
  const places: (number | null)[] = [];
  for (const item of outline.items) {
    const parent = item.parent === null ? null : places[item.parent];
    const counts = (!item.requirement || requirements) && (!level || rank(item.level) > rank(level));
    places.push(counts ? items.push({ ...item, parent }) - 1 : parent);
  }
  if (items.length === 0) return null;
  const named = level || HOLDER_NAME_RE.test(stem) || HOLDER_FOLDER_RE.test(baseName(folder));
  // Otherwise two headings must each have something below them that shows a work item.
  if (!named && items.filter((item) => item.clue).length < 2) return null;
  return { file, level, items };
}

function* findHolders(
  files: readonly ParsedFile[],
  levels: ReadonlyMap<string, Found>,
  byName: ByName,
  setup: SpecFolderSetup
): Generator<void, Holder[]> {
  const holders: Holder[] = [];
  let read = 0;
  for (const file of files) {
    if (++read % STEP === 0) yield;
    if (!isKept(file.path, setup) || isEpicNote(file)) continue;
    const holder = holderOf(file, levels.get(file.path)?.level, byName);
    if (holder) holders.push(holder);
  }
  // `prd.md` next to a folder `prd/` with items is the whole text that was split into that folder.
  const folders = new Set([...holders.map((holder) => holder.file.path), ...levels.keys()].map(parentDir));
  return holders.filter(({ file }) => !folders.has(file.path.replace(MARKDOWN_RE, '')));
}

const checkboxStatus = ({ checked, boxes }: Boxes): string =>
  CHECKBOX_STATUS[checked === 0 ? 'none' : checked === boxes ? 'all' : 'some'];

/** The label below the heading, then the task list of the folder, then the checkboxes below the heading. */
function headingStatus(item: HeadingItem, folder: string, byName: ByName, specKit: boolean): string {
  if (item.status || item.level !== 'story') return item.status;
  const file = byName.get(nameKey(folder, 'tasks'));
  if (file) {
    const tasks = tasksOf(file);
    const story = /^US(\d+)$/.exec(item.id)?.[1];
    const found = item.requirement ? tasks.requirement.get(parseInt(item.id, 10)) : story ? tasks.story.get(Number(story)) : undefined;
    if (found) return checkboxStatus(found);
    // Spec Kit tasks without any `[US1]` tag speak for every story of the folder.
    if (specKit && story && tasks.story.size === 0 && checklistOf(file).boxes > 0) return checkboxStatus(checklistOf(file));
  }
  return item.boxes > 0 ? checkboxStatus(item) : '';
}

/** Files whose stories make the file a feature: Spec Kit, Kiro and Ralph. */
const FEATURE_DOC_RE = /^(spec|requirements)$|^prd[-_ ]/i;
/** Spec Kit: `specs/<feature>/spec.md`, or one with its usual heading, next to a plan or a task list. */
function isSpecKit(file: ParsedFile, byName: ByName): boolean {
  const folder = parentDir(file.path);
  return (
    stemOf(file.path).toLowerCase() === 'spec' &&
    (byName.has(nameKey(folder, 'plan')) || byName.has(nameKey(folder, 'tasks'))) &&
    (/(^|\/)specs\/[^/]+\/[^/]+$/i.test(file.path) || /^feature spec/i.test(factsOf(file).h1))
  );
}

/** Spec Kit never updates `Status: Draft`, so the work of an open feature says more. */
function specKitStatus(feature: SpecItem, stories: readonly SpecItem[], tasks: ParsedFile | undefined): string {
  if (columnOf(feature.status) !== 'open') return feature.status;
  if (stories.length === 0) {
    const count = tasks && checklistOf(tasks);
    return count && count.checked > 0 ? checkboxStatus(count) : feature.status;
  }
  const columns = stories.map((story) => columnOf(story.status));
  if (columns.every((column) => column === 'closed')) return 'Done';
  return columns.some((column) => column === 'closed' || column === 'progress') ? 'In Progress' : feature.status;
}

const TITLE_PREFIX_RE =
  /^(feature specification|feature spec|specification|product requirements( document)?|requirements( document)?|prd|spec)\b\s*[:–—-]?\s*/i;

function aboutFeatureDoc(file: ParsedFile): About {
  const { fields, path } = file;
  const { h1, labels } = factsOf(file);
  const stem = stemOf(path);
  const folder = baseName(parentDir(path));
  const title = fields.text('title') || (realValue(h1) ? h1.replace(TITLE_PREFIX_RE, '').trim() : '');
  return {
    id: fields.text('id', 'key') || ID_IN_NAME_RE.exec(folder)?.[1] || '',
    title: title || (/^prd[-_ ]/i.test(stem) ? stem.slice(4) : folder || stem),
    status: statusFieldOf(file),
    priority: fields.text('priority') || labels.priority || '',
  };
}

/** The files of one Kiro spec folder. The first one that is there stands for the folder. */
const KIRO_SPEC_RE = /(^|\/)\.kiro\/specs\/([^/]+\/)+(bugfix|requirements|design|tasks)\.md$/i;
const KIRO_ORDER = ['bugfix', 'requirements', 'design', 'tasks'];

/** A Kiro folder with no card yet, such as a bugfix or a spec that has only its design, is one feature. */
function addKiroSpecs(files: readonly ParsedFile[], items: Map<string, SpecItem>, setup: SpecFolderSetup): void {
  const folders = new Map<string, ParsedFile[]>();
  for (const file of files) {
    if (!KIRO_SPEC_RE.test(file.path) || !isKept(file.path, setup)) continue;
    const folder = parentDir(file.path);
    const list = folders.get(folder);
    if (list) list.push(file);
    else folders.set(folder, [file]);
  }
  const order = (file: ParsedFile): number => KIRO_ORDER.indexOf(stemOf(file.path).toLowerCase());
  for (const [folder, list] of folders) {
    if (list.some(({ path }) => items.has(path))) continue;
    const main = list.sort((a, b) => order(a) - order(b))[0];
    const about = aboutFeatureDoc(main);
    // The first heading of the other files names the kind of file, not the spec.
    if (stemOf(main.path).toLowerCase() !== 'requirements') about.title = main.fields.text('title') || baseName(folder);
    const tasks = list.find((file) => stemOf(file.path).toLowerCase() === 'tasks');
    const boxes = tasks && checklistOf(tasks);
    if (boxes && boxes.boxes > 0 && (boxes.checked > 0 || !about.status)) about.status = checkboxStatus(boxes);
    items.set(main.path, {
      key: main.path, path: main.path, heading: null, level: 'feature', kind: null, ...about,
      parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null,
    });
  }
}

/** AI-DLC v2 keeps each piece of work in `intents/<date>-<name>/`. That folder is an epic. */
const INTENT_RE = /^(.*?(?:^|\/)intents\/([^/]+))\//;
const intentTitle = (name: string): string => name.replace(/^(\d{6}|\d{8}|\d{4}-\d\d-\d\d)-/, '');

/** The units of an intent are features. The story map says which stories each one builds. */
function addUnits(
  files: readonly ParsedFile[],
  epics: ReadonlyMap<string, SpecItem>,
  items: Map<string, SpecItem>,
  stories: ReadonlyMap<string, readonly SpecItem[]>
): void {
  const found = new Map<string, { units?: ParsedFile; map?: ParsedFile }>();
  for (const file of files) {
    const stem = stemOf(file.path).toLowerCase();
    if (stem !== 'unit-of-work' && stem !== 'unit-of-work-story-map') continue;
    const folder = INTENT_RE.exec(file.path)?.[1] ?? '';
    if (!epics.has(folder)) continue;
    let entry = found.get(folder);
    if (!entry) found.set(folder, (entry = {}));
    entry[stem === 'unit-of-work' ? 'units' : 'map'] = file;
  }
  for (const [folder, { units, map }] of found) {
    if (!units || !map) continue;
    const unitsOfStory = new Map<string, Set<string>>();
    for (const { cells } of tableRows(map.body)) {
      if (!/^US\d+(\.\d+)*$/i.test(cells[0])) continue;
      const named = unitsOfStory.get(cells[0].toUpperCase()) ?? new Set<string>();
      for (const match of cells.slice(1).join(' ').matchAll(/\bU\d+\b/g)) named.add(match[0]);
      unitsOfStory.set(cells[0].toUpperCase(), named);
    }
    const features = new Map<string, SpecItem>();
    for (const { slug, cells } of tableRows(units.body)) {
      const id = cells.find((cell) => /^U\d+$/i.test(cell));
      if (!id || features.has(id)) continue;
      const name = cells.find((cell) => /^u\d+-[\w.-]+$/i.test(cell))?.replace(/^u\d+-/i, '') ?? cells.find((cell) => cell !== id);
      if (!name || !realValue(name)) continue;
      features.set(id, {
        key: `${units.path}#${slug}:${id}`, path: units.path, heading: slug || null, row: true, level: 'feature', kind: null,
        id, title: name, status: '', priority: '', parent: folder, parentReason: 'folder', conflict: null, dependsOn: [], stages: null,
      });
    }
    for (const story of stories.get(folder) ?? []) {
      const named = unitsOfStory.get(story.id.toUpperCase());
      // A story that several units build stays with the epic.
      const feature = named?.size === 1 ? features.get([...named][0]) : undefined;
      if (!feature) continue;
      items.set(feature.key, feature);
      story.parent = feature.key;
    }
  }
}

/** An intent without stories, such as a bug fix, is still an epic. */
function addEmptyIntents(files: readonly ParsedFile[], items: Map<string, SpecItem>): void {
  for (const { path } of files) {
    const intent = stemOf(path).toLowerCase() === 'aidlc-state' ? INTENT_RE.exec(path) : null;
    if (!intent || baseName(path).toLowerCase() !== 'aidlc-state.md' || parentDir(path) !== intent[1]) continue;
    const [, at, name] = intent;
    if (items.has(at) || [...items.values()].some((item) => isUnder(item.path ?? item.key, at))) continue;
    items.set(at, {
      key: at, path: null, heading: null, level: 'epic', kind: null, id: '', title: intentTitle(name), status: '', priority: '',
      parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null,
    });
  }
}

/** A finished intent closes each of its items that is not closed by its own status. */
function closeIntents(intents: ReadonlyMap<string, string>, items: ReadonlyMap<string, SpecItem>): void {
  if (intents.size === 0) return;
  for (const item of items.values()) {
    const path = item.path ?? item.key;
    const status = intents.get(INTENT_RE.exec(`${path}/`)?.[1] ?? '');
    if (status && !(item.status && columnOf(item.status) === 'closed')) item.status = status;
  }
}

/** Ralph marks finished stories in `prd.json`, not in the PRD. */
function markPassed(passed: readonly PassedStory[], items: ReadonlyMap<string, SpecItem>): void {
  if (passed.length === 0) return;
  const stories = [...items.values()].filter(
    (item) => item.level === 'story' && item.id && /(^|\/)prd([-_ ][^/]*)?\.md$/i.test(item.path ?? '')
  );
  for (const { folder, id, title } of passed) {
    const same = stories.filter((item) => sameId(item.id) === sameId(id) && isUnder(item.path!, folder));
    // Each PRD starts again at US-001. With several, the title must tell which one is meant.
    const fits = same.length > 1 ? same.filter((item) => words(item.title) === words(title)) : same;
    if (fits.length === 1) fits[0].status = 'Done';
  }
}

/** `US-01` and `US-1` are one ID, also `1.1` and `01.1`. */
const sameId = (id: string): string => id.toLowerCase().replace(/^([a-z]+)-(?=\d)/, '$1').replace(/\d+/g, (n) => String(Number(n)));

/**
 * One item in two places: a heading, and a file of its own with the same ID and epic. The file stays.
 * No merge when more than one file or heading fits.
 */
function mergeTwice(items: Map<string, SpecItem>): void {
  const files = new Map<string, SpecItem[]>();
  for (const item of items.values()) {
    if (item.heading !== null || !item.path || !item.id) continue;
    const key = `${item.level}:${sameId(item.id)}`;
    const list = files.get(key);
    if (list) list.push(item);
    else files.set(key, [item]);
  }
  if (files.size === 0) return;
  const epicOf = (item: SpecItem): SpecItem | undefined => {
    let up = items.get(item.parent ?? '');
    while (up && up.level !== 'epic') up = items.get(up.parent ?? '');
    return up;
  };
  // Higher levels first, so that stories see their merged epic.
  for (const level of SPEC_LEVELS) {
    const matches = new Map<SpecItem, SpecItem[]>();
    for (const item of items.values()) {
      if (item.level !== level || item.heading === null || !item.id) continue;
      let fits = files.get(`${level}:${sameId(item.id)}`)?.filter((file) => file.path !== item.path && !otherProject(file, item)) ?? [];
      if (level === 'story' && fits.length > 0) {
        const epic = epicOf(item);
        fits = fits.filter((file) => !epic || !epicOf(file) || epicOf(file) === epic);
      }
      if (fits.length !== 1) continue;
      const list = matches.get(fits[0]);
      if (list) list.push(item);
      else matches.set(fits[0], [item]);
    }
    const moved = new Map<string, string>();
    for (const [file, [heading, ...others]] of matches) {
      if (others.length > 0) continue;
      const parent = items.get(heading.parent ?? '');
      if (!file.parent && parent && rank(parent.level) < rank(file.level)) [file.parent, file.parentReason] = [parent.key, 'heading'];
      file.status ||= heading.status;
      file.priority ||= heading.priority;
      items.delete(heading.key);
      moved.set(heading.key, file.key);
    }
    if (moved.size === 0) continue;
    for (const item of items.values()) {
      if (item.parent !== null) item.parent = moved.get(item.parent) ?? item.parent;
      if (item.conflict) item.conflict.parent = moved.get(item.conflict.parent) ?? item.conflict.parent;
      item.dependsOn = item.dependsOn.map((key) => moved.get(key) ?? key);
    }
  }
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
  saved: SpecFolderSetup = {},
  cache?: SpecCache
): Generator<void, SpecItem[]> {
  const byExample = usesExamples(saved);
  const setup = byExample ? { ...saved, levels: onlyIgnored(saved.levels) } : saved;
  const parsed = parseSpecs(files, cache);
  // A level that the user chose for a folder wins over the framework rules. One for the top-level files does not.
  const free = byExample ? [] : parsed.filter(({ path }) => isKeptFolder(path, setup) && !foldersUp(parentDir(path)).some((dir) => dir !== '' && own(setup.levels, dir)));
  const sidecars = files.filter(({ path }) => isSpecSidecar(path) && isKeptFolder(path, setup));
  const framework = yield* readFrameworks(free, (status) => (status.trim() ? columnOf(status) : null), backlogDirs(sidecars));
  const others = framework.claimed.size === 0 ? parsed : parsed.filter(({ path }) => !framework.claimed.has(path));
  const { levels, byName, mains } = yield* findLevels(others, setup);
  const allDirs = [...new Set(parsed.flatMap(({ path }) => foldersUp(parentDir(path))))];
  const tpl = matchTemplateLevels(others, allDirs, setup);
  if (setup.autoDetect === false) for (const [p, f] of levels) if (!f.chosen) levels.delete(p);
  for (const [p, level] of tpl.fileLevels) if (!levels.get(p)?.chosen) levels.set(p, { level, kind: null, chosen: true });
  yield;
  const sources = new Map(parsed.map((file) => [file.path, file]));

  const holders = setup.autoDetect === false ? [] : yield* findHolders(others, levels, byName, setup);
  yield;
  // A single note with `type: task` must not turn the board on.
  if (holders.length === 0 && framework.items.length === 0 && tpl.folderItems.size === 0 && ![...levels.values()].some((found) => !found.kind || found.chosen)) levels.clear();

  const items = new Map<string, SpecItem>();
  const blank = { heading: null, parent: null, parentReason: null, conflict: null, stages: null };
  for (const [path, { level, kind }] of levels) {
    const about = describe(sources.get(path)!, level, mains.get(parentDir(path)) === path, byName);
    items.set(path, { key: path, path, level, kind, ...about, ...blank, dependsOn: [] });
    if (items.size % STEP === 0) yield;
  }
  for (const [folder, level] of [...(byExample ? [] : findFolderItems(levels, setup)), ...tpl.folderItems]) {
    if (!items.has(folder)) items.set(folder, { key: folder, path: null, level, kind: null, id: '', title: baseName(folder), status: '', priority: '', ...blank, dependsOn: [] });
  }
  const fromFramework = new Map<string, FrameworkItem>();
  for (const { name, fixed, ...one } of framework.items) {
    fromFramework.set(one.key, { name, fixed, ...one });
    items.set(one.key, { ...blank, ...one, dependsOn: [] });
  }
  for (const { file, level, items: found } of holders) {
    const { path } = file;
    if (level || !FEATURE_DOC_RE.test(stemOf(path)) || found.some((item) => item.level !== 'story')) continue;
    items.set(path, { key: path, path, level: 'feature', kind: null, ...aboutFeatureDoc(file), ...blank, dependsOn: [] });
  }
  // A Spec Kit spec is a feature also without a user story.
  const specKit = byExample ? [] : others.filter((file) => isKept(file.path, setup) && !typeOf(file) && isSpecKit(file, byName));
  const held = new Set(holders.map((holder) => holder.file.path));
  for (const file of specKit) {
    const { path } = file;
    if (items.has(path) || held.has(path)) continue;
    items.set(path, { key: path, path, level: 'feature', kind: null, ...aboutFeatureDoc(file), ...blank, dependsOn: [] });
  }
  if (!byExample) addKiroSpecs(others, items, setup);

  /** The `Epic:` label of items inside files. */
  const epicLabels = new Map<string, string>();
  const intentEpics = new Map<string, SpecItem>();
  const intentStories = new Map<string, SpecItem[]>();
  /** How often each key is used: equal headings get a number. */
  const used = new Map<string, number>();
  let made = 0;
  for (const { file, items: found } of holders) {
    const { path } = file;
    const folder = parentDir(path);
    const speckit = isSpecKit(file, byName);
    const intent = found.some((item) => item.level === 'story') ? INTENT_RE.exec(path) : null;
    /** The epic of the intent folder, made when its first item needs it. */
    const intentEpic = (): SpecItem => {
      const [, at, name] = intent!;
      let epic = items.get(at);
      if (!epic) {
        epic = { key: at, path: null, level: 'epic', kind: null, id: '', title: intentTitle(name), status: '', priority: '', ...blank, dependsOn: [] };
        items.set(at, epic);
      }
      intentEpics.set(at, epic);
      return epic;
    };
    const keys: string[] = [];
    for (let at = 0; at < found.length; at++) {
      const one = found[at];
      const base = one.row ? `${path}#${one.slug}:${one.row}` : `${path}#${one.slug}`;
      let count = used.get(base) ?? 0;
      let key = base;
      do key = ++count > 1 ? `${base}~${count}` : base;
      while (items.has(key));
      used.set(base, count);
      keys.push(key);
      // The heading above, or else the file itself.
      let parent = one.parent !== null ? keys[one.parent] : (items.get(path)?.key ?? null);
      if (parent !== null && rank(items.get(parent)!.level) >= rank(one.level)) parent = null;
      let reason: ParentReason | null = parent === null ? null : 'heading';
      if (parent === null && intent && rank(one.level) > rank('epic')) [parent, reason] = [intentEpic().key, 'folder'];
      const item: SpecItem = {
        key, path, heading: one.slug, at, row: one.row !== '', level: one.level, kind: one.kind, id: one.id, title: one.title,
        status: headingStatus(one, folder, byName, speckit), priority: one.priority, parent, parentReason: reason, conflict: null,
        dependsOn: [], stages: null,
      };
      items.set(key, item);
      if (one.epic) epicLabels.set(key, one.epic);
      if (intent && one.level === 'story') {
        const list = intentStories.get(intent[1]);
        if (list) list.push(item);
        else intentStories.set(intent[1], [item]);
      }
      if (++made % STEP === 0) yield;
    }
  }

  for (const { path } of specKit) {
    const feature = items.get(path);
    // A level from the file name or folder keeps its own status.
    if (feature?.level !== 'feature' || levels.has(path)) continue;
    const stories = [...items.values()].filter((item) => item.parent === path && item.level === 'story');
    feature.status = specKitStatus(feature, stories, byName.get(nameKey(parentDir(path), 'tasks')));
  }
  if (!byExample) addEmptyIntents(others.filter(({ path }) => isKept(path, setup)), items);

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
  /** IDs and epic titles that a file of its own has: a heading with the same one is not a second answer. */
  const taken = new Set<string>();
  for (const item of items.values()) {
    const inside = item.heading !== null;
    const id = `${item.level}:${sameId(item.id)}`;
    if (item.id && !(inside && taken.has(id))) index(byId, item.id.toLowerCase(), item);
    if (item.level === 'epic') {
      const name = words(item.title);
      if (!(inside && taken.has(`title:${name}`))) epicByTitle.set(name, epicByTitle.has(name) ? null : item);
      const number = /(?:^|-)(\d+)$/.exec(item.id)?.[1];
      if (number && !(inside && taken.has(id))) index(byNumber, plainNumber(number), item);
      if (!inside) taken.add(`title:${name}`);
    }
    // Items inside a file do not stand for its name or folder.
    if (inside) continue;
    if (item.id) taken.add(id);
    // A framework item is found by its own name, and its folder gives no parent to others.
    const named = fromFramework.get(item.key);
    if (named) {
      index(bySpecName, named.name.toLowerCase(), item);
      continue;
    }
    if (item.path === null) index(bySpecName, baseName(item.key).toLowerCase(), item);
    else {
      const stem = stemOf(item.path);
      if (!GENERAL_NAME_RE.test(stem)) index(bySpecName, stem.toLowerCase(), item);
      const folder = baseName(parentDir(item.path)).toLowerCase();
      if (mains.get(parentDir(item.path)) === item.path && folder !== stem.toLowerCase()) index(bySpecName, folder, item);
    }
    // A main file stands for its folder. A folder item stands for itself.
    push(byFolder, item.path === null ? item.key : parentDir(item.path), item);
  }

  /** The item a field value names: a path, a Markdown link, or an ID. A parent can also be named by its file or folder. */
  const lookUp = (value: string, from: SpecItem, levels: readonly SpecLevel[], names = true): SpecItem | null => {
    const link = [...value.matchAll(LINK_RE)][0];
    const text = link ? (link[1] ?? link[2]) : value;
    if (link || text.includes('/') || MARKDOWN_RE.test(text)) {
      for (const path of frontmatterCandidatePaths(text, from.path ?? from.key)) {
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
  const openToLinks = [...fromFramework.values()].flatMap((one) => (one.path === null || one.fixed ? [] : [one.path]));
  for (const path of [...levels.keys(), ...openToLinks]) {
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
    const folder = parentDir(item.path ?? item.key);
    const inside = item.heading !== null;
    const links = (item.path === null || inside ? [] : (linksOf.get(item.path) ?? []))
      .map((link) => ({ ...link, item: items.get(link.target) }))
      .filter((link): link is BodyLink & { item: SpecItem } => link.item !== undefined && higher(link.item));

    const setFolder = foldersUp(folder).find((dir) => own(setup.parents, dir));
    const set = setFolder === undefined ? undefined : items.get(setup.parents![setFolder]);

    // The fields and links of a file do not speak for the items inside it.
    const source = item.path === null || inside ? null : sources.get(item.path)!;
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
    // Only the framework says where its items belong, not the folders above them.
    for (const dir of fromFramework.has(item.key) ? [] : foldersUp(folder)) {
      const clue = `${item.level}:${dir}`;
      let answer = folderAnswers.get(clue);
      if (answer === undefined) folderAnswers.set(clue, (answer = single((byFolder.get(dir) ?? []).filter(higher))));
      inFolder = answer;
      if (inFolder) break;
    }

    const epicLabel = epicLabels.get(item.key);
    if (epicLabel && rank('epic') < rank(item.level)) named.push(lookUp(epicLabel, item, ['epic']));
    const epicName = words(source?.fields.text('epic') || labels.epic || epicLabel || '');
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
    // An item inside a file already knows its parent from the text around it.
    if (item.heading !== null && item.parent !== null) continue;
    let parent: SpecItem | null = null;
    let reason: ParentReason | null = null;
    const others: [ParentReason, SpecItem][] = [];
    const made = fromFramework.get(item.key);
    if (made) [parent, reason] = [items.get(made.parent ?? '') ?? null, made.parentReason];
    for (const [why, answer] of answers(item)) {
      if (!answer || (made?.fixed && why !== 'setup')) continue;
      if (made?.fixed) [parent, reason] = [null, null];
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

    if (item.path === null || item.heading !== null) continue;
    const { fields } = sources.get(item.path)!;
    const needed = [...fields.list('dependson', 'dependencies', 'after'), ...fields.list('blockedby')].map((value) =>
      lookUp(value, item, SPEC_LEVELS, false)
    );
    item.dependsOn = [...new Set(needed.flatMap((other) => (other ? [other.key] : [])))];
  }
  applyLearnedParentRules(items, sources, setup.parentRules);

  for (const file of parsed) {
    if (typeOf(file) !== 'story/progress') continue;
    const stories = (byFolder.get(parentDir(file.path)) ?? []).filter((item) => item.level === 'story');
    const named = stories.filter((item) => item.id && stemOf(file.path).toLowerCase().startsWith(`${item.id.toLowerCase()}-`));
    const story = stories.length === 1 ? stories[0] : named.length === 1 ? named[0] : null;
    if (story) story.stages = readStages(file.body);
  }

  addUnits(others, intentEpics, items, intentStories);
  mergeTwice(items);
  // After the merge: an entry of `tickets.toml` has an ID that other folders use too.
  applyBmad(items, others.filter(({ path }) => isKept(path, setup)), sidecars);
  closeIntents(closedIntents(sidecars), items);
  markPassed(passedStories(sidecars), items);
  const all = [...items.values()].sort((a, b) => rank(a.level) - rank(b.level) || a.key.localeCompare(b.key));
  return underRoots(all, setup.roots);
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
      const path = one.path ?? one.key;
      if (roots.some((root) => isUnder(path, root))) return true;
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
  const paths = items.map((item) => item.path ?? item.key);
  return foldersUp(parentDir(paths[0])).find((folder) => paths.every((path) => isUnder(path, folder))) ?? '';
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
/** These count as a status only inside a file. As a folder name, such as `features/discovery/`, they can be the name of an item. */
const MORE_STATUSES: Readonly<Record<BoardColumn, readonly string[]>> = {
  open: [
    'Drafting', 'Outline', 'Sketch', 'Discovery', 'Exploring', 'Waiting', 'RFC', 'Scheduled', 'Queued', 'Upcoming',
    'Deferred', 'Postponed', 'On Ice', 'Icebox', 'Triage', 'Needs Triage', 'Needs Info', 'Awaiting Approval',
    'Needs Approval', 'Triaged', 'Assigned', 'Reopened', 'Signed', 'Final', 'Finalized', 'Ratified', 'Adopted', 'Greenlit',
  ],
  progress: [
    'Progress', 'Working', 'Developing', 'Implementing', 'In Dev', 'Under Review', 'Reviewing', 'Peer Review', 'QA Review',
    'Design Review', 'Ready for Review', 'Needs Review', 'Pending Review', 'Awaiting Review', 'Needs Changes',
    'Changes Requested', 'Test', 'In Testing', 'QA', 'Validating', 'Verifying', 'Staging', 'Canary', 'Rolling Out',
    'Hold', 'Paused', 'Snoozed', 'Fixed', 'Merged', 'Passed', 'Certified', 'Failed', 'Broken', 'Stalled', 'Stuck', 'At Risk',
  ],
  closed: ['Live', 'GA', 'Launched', 'Delivered', 'Declined'],
};
const byKey = (statuses: typeof DEFAULT_STATUSES): [string, BoardColumn][] =>
  BOARD_COLUMNS.flatMap((column) => statuses[column].map((status): [string, BoardColumn] => [statusKey(status), column]));
const FOLDER_STATUSES = new Set(byKey(DEFAULT_STATUSES).map(([key]) => key));
const DEFAULT_COLUMN = new Map([...byKey(DEFAULT_STATUSES), ...byKey(MORE_STATUSES)]);

/** A saved setting can be corrupt, so nothing in it is trusted. */
const isSetup = (setup: unknown): setup is StatusSetup => typeof setup === 'object' && setup !== null && !Array.isArray(setup);
const isColumn = (value: unknown): value is BoardColumn | null => value === null || BOARD_COLUMNS.includes(value as BoardColumn);

function columnOfKey(key: string, setup: StatusSetup): BoardColumn | null {
  const saved = isSetup(setup) && Object.hasOwn(setup, key) ? setup[key] : undefined;
  return isColumn(saved) ? saved : (DEFAULT_COLUMN.get(key) ?? null);
}

/** Null means Uncategorized. A status the user never moved follows the default groups. Without a status, no work has started, so the column is Open. */
export function columnOf(status: string, setup: StatusSetup = {}): BoardColumn | null {
  return status.trim() ? columnOfKey(statusKey(status), setup) : 'open';
}

/** One status of the workspace, for the window that groups statuses. */
export interface StatusRow { key: string; label: string; count: number; column: BoardColumn | null; /** The column without the user's own choice. */ fallback: BoardColumn | null }

export function statusRows(items: Iterable<SpecItem>, setup: StatusSetup = {}): StatusRow[] {
  /** Status key to each spelling and its number of items. */
  const found = new Map<string, Map<string, number>>();
  for (const { status } of items) {
    if (!status.trim()) continue;
    const key = statusKey(status);
    const label = statusText(status) || status.trim();
    let labels = found.get(key);
    if (!labels) found.set(key, (labels = new Map()));
    labels.set(label, (labels.get(label) ?? 0) + 1);
  }
  return Array.from(found, ([key, labels]) => ({
    key,
    // The most frequent spelling. On a tie, the first one.
    label: [...labels].reduce((best, next) => (next[1] > best[1] ? next : best))[0],
    count: [...labels.values()].reduce((sum, count) => sum + count, 0),
    column: columnOfKey(key, setup),
    fallback: columnOfKey(key, {}),
  })).sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }));
}

/** The smallest setting for these choices. */
export function mergeStatuses(saved: StatusSetup | undefined, choices: StatusSetup, reset = false): StatusSetup {
  const all = { ...(!reset && isSetup(saved) ? saved : {}), ...(isSetup(choices) ? choices : {}) };
  return Object.fromEntries(
    Object.entries(all).filter(([key, column]) => isColumn(column) && column !== (DEFAULT_COLUMN.get(key) ?? null))
  );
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
