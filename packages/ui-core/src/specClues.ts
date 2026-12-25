/**
 * Weak clues: files that are not items, but look like one in a single way. The user can say what their
 * folders hold. Pure, and one pass over the files.
 */
import {
  ABOUT_FOLDER_RE, ABOUT_NAME_RE, COMPANION_RE, FOLDER_NOTE_RE, LIST_NAME_RE, SPEC_LEVELS, isKept, typeOf,
  type SpecFolderSetup, type SpecItem, type SpecLevel,
} from './specBoard.ts';
import { headingId, levelOfWord, nameId, own, stemOf, type ParsedFile } from './specFile.ts';
import { baseName, parentDir } from './ui/fileManage.ts';

export interface WeakFile {
  path: string;
  level: SpecLevel;
}

/** A folder setting, or `auto` to remove it. */
export type LevelChoice = SpecLevel | 'ignore' | 'auto';
export type LevelChoices = Readonly<Record<string, LevelChoice>>;

export interface LevelRow {
  folder: string;
  /** Markdown files that the level applies to. */
  files: number;
  examples: string[];
  /** The most common level of the folder's clues and items. */
  guess: SpecLevel | null;
  saved: SpecLevel | 'ignore' | null;
}

/** Folders with texts for tools and about the work, outside the hidden tool folders. */
const TOOL_NAME_RE = /(^|\/)(rules|skills|commands|agents|prompts|hooks|templates?)(\/|$)/i;

const fileKey = (folder: string, name: string): string => `${folder}/${name.toLowerCase()}`;

/** The level that the folder names: `story/` and `features/`, also for the main file of a folder in it. */
function folderClue(folder: string, stem: string): SpecLevel | undefined {
  const main = stem.toLowerCase() === baseName(folder).toLowerCase() || levelOfWord(stem) !== undefined;
  return levelOfWord(baseName(folder)) ?? (main ? levelOfWord(baseName(parentDir(folder))) : undefined);
}

export function findClues(files: readonly ParsedFile[], items: readonly SpecItem[], setup: SpecFolderSetup = {}): WeakFile[] {
  const covered = new Set(items.map((item) => item.path));
  const names = new Set(files.map((file) => fileKey(parentDir(file.path), stemOf(file.path))));
  const found: WeakFile[] = [];
  for (const file of files) {
    const { path } = file;
    if (covered.has(path) || !isKept(path, setup)) continue;
    const folder = parentDir(path);
    const stem = stemOf(path);
    if (FOLDER_NOTE_RE.test(stem) || LIST_NAME_RE.test(stem) || ABOUT_FOLDER_RE.test(folder)) continue;
    // A plan or review next to its story belongs to it.
    const base = COMPANION_RE.exec(stem)?.[1];
    if (base !== undefined && names.has(fileKey(folder, base))) continue;
    // `theme` is the one level word that the rules do not know. Other types name other things.
    const type = typeOf(file);
    if (type && type !== 'theme') continue;
    let level: SpecLevel | undefined = type ? 'initiative' : nameId(path)?.level;
    if (!level) {
      if (ABOUT_NAME_RE.test(stem) || TOOL_NAME_RE.test(folder)) continue;
      level = headingId(file)?.level ?? folderClue(folder, stem);
    }
    if (level) found.push({ path, level });
  }
  return found;
}

/** The saved levels with the new choices. Folders without a choice keep theirs. */
export function mergeLevels(
  saved: SpecFolderSetup['levels'],
  choices: LevelChoices
): Record<string, SpecLevel | 'ignore'> {
  const entries = Object.entries({ ...saved, ...choices }).filter(([, level]) => level !== 'auto');
  return Object.fromEntries(entries) as Record<string, SpecLevel | 'ignore'>;
}

/**
 * The folders to ask about, below `dir` ('' is the workspace). A level applies to the files in a folder and
 * to the main files of its subfolders, so a main file is listed with the folder above its own. In the full list,
 * this also holds for a folder with two or more item folders of one level, whatever its name is.
 * `all` lists each folder with Markdown files or a saved choice, else only the folders with weak files.
 * Folders with a guess or a choice come first.
 */
export function levelRows(
  files: readonly { path: string }[],
  weak: readonly WeakFile[],
  items: readonly SpecItem[],
  setup: SpecFolderSetup,
  dir: string,
  all: boolean
): LevelRow[] {
  const under = (path: string): boolean => dir === '' || path === dir || path.startsWith(`${dir}/`);
  /** Folders that hold the file with their own name, so they are items. */
  const itemFolders = new Set(
    items.flatMap((item) =>
      item.path !== null && stemOf(item.path).toLowerCase() === baseName(parentDir(item.path)).toLowerCase() ? [parentDir(item.path)] : []
    )
  );
  const listed = all ? [...weak, ...items.flatMap((item) => (item.path === null ? [] : [{ path: item.path, level: item.level }]))] : weak;
  /** The levels of the items that have a folder of their own, by the folder above. */
  const inside = new Map<string, Map<string, SpecLevel>>();
  for (const { path, level } of all ? listed : []) {
    const folder = parentDir(path);
    if (stemOf(path).toLowerCase() !== baseName(folder).toLowerCase()) continue;
    const above = parentDir(folder);
    if (!inside.has(above)) inside.set(above, new Map());
    inside.get(above)!.set(folder, level);
  }
  const isGroup = (folder: string): boolean => (inside.get(folder)?.size ?? 0) > 1 && new Set(inside.get(folder)!.values()).size === 1;
  const rowOf = (path: string): string => {
    const folder = parentDir(path);
    const above = parentDir(folder);
    const stem = stemOf(path).toLowerCase();
    const main = stem === baseName(folder).toLowerCase() || levelOfWord(stem) !== undefined;
    const lift = main && folder !== dir && above !== '' && (levelOfWord(baseName(above)) !== undefined || itemFolders.has(above) || isGroup(above));
    return lift ? above : folder;
  };

  const clues = new Map<string, { path: string; level: SpecLevel }[]>();
  for (const clue of listed) {
    if (!under(clue.path)) continue;
    const row = rowOf(clue.path);
    let list = clues.get(row);
    if (!list) clues.set(row, (list = []));
    list.push(clue);
  }

  /** The files that a level would cover, also in an ignored folder. */
  const kept = Object.fromEntries(Object.entries(setup.levels ?? {}).filter(([, level]) => level !== 'ignore'));
  const covered = new Map<string, string[]>();
  for (const { path } of files) {
    if (!under(path) || FOLDER_NOTE_RE.test(stemOf(path)) || !isKept(path, { levels: kept })) continue;
    const row = rowOf(path);
    let list = covered.get(row);
    if (!list) covered.set(row, (list = []));
    list.push(path);
  }

  const folders = new Set(clues.keys());
  if (all) {
    for (const folder of [...covered.keys(), ...Object.keys(setup.levels ?? {})]) if (under(folder)) folders.add(folder);
  } else {
    // A level for the top-level files is a big step, so it is not asked here.
    folders.delete('');
  }

  const rows = [...folders].map((folder): LevelRow => {
    const found = clues.get(folder) ?? [];
    const paths = covered.get(folder) ?? [];
    const names = [...new Set((found.length > 0 ? found.map((clue) => clue.path) : paths).map(baseName))].sort();
    const counts = new Map<SpecLevel, number>();
    for (const { level } of found) counts.set(level, (counts.get(level) ?? 0) + 1);
    // A tie goes to the lowest level.
    const guess = [...SPEC_LEVELS].reverse().reduce<SpecLevel | null>(
      (best, level) => ((counts.get(level) ?? 0) > (best ? counts.get(best)! : 0) ? level : best),
      null
    );
    return { folder, files: new Set([...paths, ...found.map((clue) => clue.path)]).size, examples: names.slice(0, 2), guess, saved: own(setup.levels, folder) ?? null };
  });
  const rank = (row: LevelRow): number => (row.guess || row.saved ? 0 : 1);
  return rows.sort((a, b) => rank(a) - rank(b) || a.folder.localeCompare(b.folder));
}

/** "2 epics, 9 stories". Empty when there are no items. */
export function levelTally(items: readonly Pick<SpecItem, 'level'>[]): string {
  return SPEC_LEVELS.flatMap((level) => {
    const count = items.filter((item) => item.level === level).length;
    if (count === 0) return [];
    return [`${count} ${count === 1 ? level : level === 'story' ? 'stories' : `${level}s`}`];
  }).join(', ');
}
