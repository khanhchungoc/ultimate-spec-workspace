/**
 * The files without Markdown that the spec detector reads, and what it reads from them. The hosts give
 * them to the detector with the Markdown files. They are never cards, clues or search results.
 * The files come from the workspace, so a broken or strange one is skipped.
 */
import { MARKDOWN_RE, type SpecFile } from './specFile.ts';
import { parentDir } from './ui/fileManage.ts';

/** The one list of these files. `ide-ext/src/readMarkdownFiles.ts` mirrors it (parity checked in tests). */
export const SPEC_SIDECAR_RE = /(^|\/)(intents\/intents\.json|backlog\.config\.yml|prd\.json|tickets\.toml|sprint-status\.yaml)$/i;

export const isSpecSidecar = (path: string): boolean => SPEC_SIDECAR_RE.test(path);

/** True for each file that the detector wants to read. */
export const isSpecInput = (path: string): boolean => MARKDOWN_RE.test(path) || isSpecSidecar(path);

const named = (files: readonly SpecFile[], name: string): SpecFile[] =>
  files.filter(({ path }) => path.slice(path.lastIndexOf('/') + 1).toLowerCase() === name);

const join = (...parts: string[]): string => parts.filter(Boolean).join('/');

function json(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

const objects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null) : [];

/** The folders that `backlog_directory` in a `backlog.config.yml` names, inside the folder of that file. */
export function backlogDirs(files: readonly SpecFile[]): string[] {
  return named(files, 'backlog.config.yml').flatMap(({ path, text }) => {
    const line = /^[ \t]*backlog_directory[ \t]*:(.*)$/m.exec(text)?.[1] ?? '';
    const value = line.trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '/');
    const parts = value.split('/').filter((part) => part && part !== '.');
    // As Backlog.md does: no absolute path and no way out of the project.
    if (parts.length === 0 || /^([a-z]:)?\//i.test(value) || parts.includes('..')) return [];
    return [join(parentDir(path), ...parts)];
  });
}

/** AI-DLC: the folder of each finished intent in an `intents.json`, with its status. */
export function closedIntents(files: readonly SpecFile[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const { path, text } of named(files, 'intents.json')) {
    for (const { dirName, status } of objects(json(text))) {
      if (typeof dirName !== 'string' || (status !== 'complete' && status !== 'archived')) continue;
      found.set(join(parentDir(path), dirName), status === 'complete' ? 'Complete' : 'Archived');
    }
  }
  return found;
}

export interface PassedStory {
  /** The project folder of the `prd.json`. */
  folder: string;
  id: string;
  title: string;
}

/** Ralph: the stories that `prd.json` marks as passed. */
export function passedStories(files: readonly SpecFile[]): PassedStory[] {
  return named(files, 'prd.json').flatMap(({ path, text }) => {
    // The script folder of Ralph is not where the PRD files are.
    const folder = parentDir(path).replace(/(^|\/)(scripts\/)?\.?ralph$/i, '');
    return objects((json(text) as { userStories?: unknown } | null)?.userStories).flatMap(({ id, title, passes }) =>
      passes === true && typeof id === 'string' ? [{ folder, id, title: typeof title === 'string' ? title : '' }] : []
    );
  });
}

export interface TomlTable {
  /** The name in `[[name]]`. */
  name: string;
  values: Record<string, unknown>;
}

const TOML_SPACE_RE = /(?:\s|#[^\n]*)*/y;
const TOML_HEADER_RE = /\[\[[ \t]*([\w-]+)[ \t]*\]\]/y;
const TOML_KEY_RE = /[ \t]*([\w-]+)[ \t]*=[ \t]*/y;
const TOML_STRING_RE = /"""([\s\S]*?)"""|'''([\s\S]*?)'''|"((?:[^"\\\n]|\\.)*)"|'([^'\n]*)'/y;
const TOML_BARE_RE = /[^\s,\]}#]+/y;

/**
 * The `[[name]]` tables of a TOML file, as BMAD writes its `tickets.toml`: strings, numbers, booleans,
 * arrays and inline tables. A line that does not fit is skipped.
 */
export function tomlTables(text: string): TomlTable[] {
  let at = 0;
  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = at;
    const found = re.exec(text);
    if (found) at = re.lastIndex;
    return found;
  };
  const symbol = (mark: string): boolean => {
    take(TOML_SPACE_RE);
    if (text[at] !== mark) return false;
    at++;
    return true;
  };
  /** `depth` stops a file of many `[` from using up the call stack. */
  const value = (depth: number): unknown => {
    take(TOML_SPACE_RE);
    const string = take(TOML_STRING_RE);
    if (string) return string[3] !== undefined ? string[3].replace(/\\(["\\])/g, '$1') : (string[1] ?? string[2] ?? string[4]).trim();
    if (depth < 8 && symbol('[')) {
      const list: unknown[] = [];
      while (!symbol(']')) {
        list.push(value(depth + 1));
        symbol(',');
      }
      return list;
    }
    if (depth < 8 && symbol('{')) {
      const table: Record<string, unknown> = {};
      while (!symbol('}')) {
        const key = take(TOML_KEY_RE)?.[1];
        if (!key) throw new Error('not a key');
        table[key] = value(depth + 1);
        symbol(',');
      }
      return table;
    }
    const bare = take(TOML_BARE_RE)?.[0];
    // Nothing to read, such as the end of the file inside an array.
    if (bare === undefined) throw new Error('not a value');
    return /^[+-]?\d+$/.test(bare) ? Number(bare) : bare === 'true' ? true : bare === 'false' ? false : bare;
  };

  const tables: TomlTable[] = [];
  let table: TomlTable | null = null;
  text = text.replace(/^\uFEFF/, '');
  while (take(TOML_SPACE_RE) && at < text.length) {
    const header = take(TOML_HEADER_RE);
    if (header) {
      tables.push((table = { name: header[1], values: {} }));
      continue;
    }
    const key = take(TOML_KEY_RE)?.[1];
    if (key) {
      try {
        const read = value(0);
        if (table) table.values[key] = read;
        continue;
      } catch {
        // The rest of the line is skipped below.
      }
    } else if (text[at] === '[') table = null;
    const end = text.indexOf('\n', at);
    at = end === -1 ? text.length : end + 1;
  }
  return tables;
}

export interface Breakdown {
  path: string;
  tables: TomlTable[];
}

/** BMAD 7: each `tickets.toml`, the higher folders first. */
export const breakdowns = (files: readonly SpecFile[]): Breakdown[] =>
  named(files, 'tickets.toml')
    .sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path))
    .map(({ path, text }) => ({ path, tables: tomlTables(text) }));

/** BMAD 6 before version 7 wrote these values. */
const LEGACY_SPRINT: Readonly<Record<string, string>> = { drafted: 'ready-for-dev', contexted: 'in-progress' };

export interface SprintStatus {
  path: string;
  /** `1.2` for a story and `1` for an epic, to their status. */
  stories: Map<string, string>;
  epics: Map<string, string>;
}

/** BMAD 6: the `development_status` block of each `sprint-status.yaml`. */
export function sprintStatuses(files: readonly SpecFile[]): SprintStatus[] {
  return named(files, 'sprint-status.yaml').map(({ path, text }) => {
    const found: SprintStatus = { path, stories: new Map(), epics: new Map() };
    let inside = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^[^\s#]/.test(line)) inside = /^development_status[ \t]*:/.test(line);
      const pair = inside ? /^[ \t]+["']?([^\s:"'#]+)["']?[ \t]*:[ \t]*["']?([a-z-]+)["']?[ \t]*(?:#.*)?$/i.exec(line) : null;
      if (!pair) continue;
      const [, key, raw] = pair;
      const status = Object.hasOwn(LEGACY_SPRINT, raw) ? LEGACY_SPRINT[raw] : raw;
      const epic = /^epic-(\d+)$/.exec(key)?.[1];
      const story = /^(\d+)-(\d+[a-z]?)-/.exec(key);
      if (epic) found.epics.set(epic, status);
      else if (story) found.stories.set(`${story[1]}.${story[2]}`, status);
    }
    return found;
  });
}
