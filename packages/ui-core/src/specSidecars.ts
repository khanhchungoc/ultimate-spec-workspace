/**
 * The files without Markdown that the spec detector reads, and what it reads from them. The hosts give
 * them to the detector with the Markdown files. They are never cards, clues or search results.
 * The files come from the workspace, so a broken or strange one is skipped.
 */
import { MARKDOWN_RE, type SpecFile } from './specFile.ts';
import { parentDir } from './ui/fileManage.ts';

/** The one list of these files. `ide-ext/src/readMarkdownFiles.ts` mirrors it (parity checked in tests). */
export const SPEC_SIDECAR_RE = /(^|\/)(intents\/intents\.json|backlog\.config\.yml|prd\.json|tickets\.toml)$/i;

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
