/**
 * Matches paths against VS Code's `files.exclude` setting, so the Spec Explorer
 * hides exactly what VS Code's own Explorer hides.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

/** Converts a VS Code glob (`**`, `*`, `?`, `{a,b}`) to a whole-path regular expression. */
export function globToRegExp(glob: string, ignoreCase = false): RegExp {
  let src = '';
  let i = 0;
  let inBraces = false;
  while (i < glob.length) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      const atSegmentStart = i === 0 || glob[i - 1] === '/';
      i += 2;
      if (glob[i] === '/' && atSegmentStart) {
        src += '(?:[^/]+/)*'; // "**/": any number of folders, including none
        i += 1;
      } else {
        src += '.*';
      }
      continue;
    }
    if (ch === '*') src += '[^/]*';
    else if (ch === '?') src += '[^/]';
    else if (ch === '{') {
      src += '(?:';
      inBraces = true;
    } else if (ch === '}' && inBraces) {
      src += ')';
      inBraces = false;
    } else if (ch === ',' && inBraces) src += '|';
    else src += ch.replace(/[.+^$()|[\]\\]/g, '\\$&');
    i += 1;
  }
  return new RegExp(`^${src}$`, ignoreCase ? 'i' : '');
}

/**
 * Builds a test for folder-relative paths ("src/a.md"). A path is hidden when it
 * or any folder above it matches an enabled pattern. Patterns with a `when`
 * clause (hide only next to a sibling file) are not supported and stay visible.
 */
export function makeExcludeMatcher(
  patterns: Record<string, unknown> | undefined,
  ignoreCase = false
): (relPath: string) => boolean {
  const regexes = Object.entries(patterns ?? {})
    .filter(([, enabled]) => enabled === true)
    .map(([glob]) => globToRegExp(glob.replace(/^\.\//, '').replace(/\/+$/, ''), ignoreCase));
  if (regexes.length === 0) return () => false;
  return (relPath: string) => {
    const segments = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
    for (let n = 1; n <= segments.length; n++) {
      const prefix = segments.slice(0, n).join('/');
      if (regexes.some((re) => re.test(prefix))) return true;
    }
    return false;
  };
}

/**
 * Fallback list of dependency, build and cache folders, used only when the folder is not in Git
 * (or Git is unavailable). In a Git folder, folders Git ignores are used instead (see
 * `makeLazyDirMatcher`).
 */
export const LAZY_DIR_NAMES: ReadonlySet<string> = new Set([
  'node_modules',
  'bin',
  'obj',
  'dist',
  'out',
  'build',
  'target',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.next',
  '.nuxt',
  '.gradle',
  '.vscode-test',
]);

/** True when a folder of this name is on the fallback list. */
export function isLazyDirName(name: string): boolean {
  return LAZY_DIR_NAMES.has(name);
}

/** Git arguments listing what Git ignores; `--directory` stops at whole ignored folders (fast). */
export const GIT_IGNORED_DIRS_ARGS: readonly string[] = ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'];

/**
 * Folders Git ignores, from `git GIT_IGNORED_DIRS_ARGS` run in the root folder: entries ending
 * in '/' are whole ignored folders (ignored single files are left out).
 */
export function parseIgnoredDirs(stdout: string): Set<string> {
  const dirs = new Set<string>();
  for (const entry of stdout.split('\0')) {
    if (!entry.endsWith('/')) continue;
    const dir = entry.slice(0, -1).replace(/\\/g, '/');
    if (dir && dir !== '.') dirs.add(dir); // './': the root folder itself, which is never lazy
  }
  return dirs;
}

/** Spec folders (root-relative) that are read even when Git ignores them: some tools keep specs out of Git. */
export const KNOWN_SPEC_DIRS: readonly string[] = [
  '.agent-artifacts',
  '.workspace',
  '.planning',
  '.kiro/specs',
  '.claude/epics',
  '.claude/specs',
  '_bmad-output',
  'aidlc-docs',
  'aidlc/spaces',
  'openspec',
  'agent-os/specs',
  '.agent-os/specs',
  'conductor/tracks',
  'docs/superpowers',
  'specs',
  '.taskmaster',
  'backlog',
];

/** An ignored spec folder with more files than this stays lazy. */
export const MAX_IGNORED_SPEC_FILES = 2000;

/**
 * Counts the files the lists would read below `rootPath/relDir`, and stops at the first one over
 * the limit. Null when the folder cannot be opened (most often: it does not exist).
 */
function fitsFileLimit(rootPath: string, relDir: string, isSkipped: (rel: string, name: string) => boolean): boolean | null {
  let files = 0;
  const seen = new Set<string>();
  const pending = [relDir];
  for (let i = 0; i < pending.length; i++) {
    let dir: fs.Dir;
    try {
      const full = path.join(rootPath, pending[i]);
      const real = fs.realpathSync(full); // symlinked folders are followed, but only once
      if (seen.has(real)) continue;
      seen.add(real);
      dir = fs.opendirSync(full);
    } catch {
      if (i === 0) return null;
      continue;
    }
    try {
      for (let entry = dir.readSync(); entry; entry = dir.readSync()) {
        const rel = `${pending[i]}/${entry.name}`;
        let isDir = entry.isDirectory();
        if (entry.isSymbolicLink()) {
          try {
            isDir = fs.statSync(path.join(rootPath, rel)).isDirectory();
          } catch {
            continue; // broken link: not listed
          }
        }
        if (isDir) {
          if (!isSkipped(rel, entry.name)) pending.push(rel);
        } else if (++files > MAX_IGNORED_SPEC_FILES) {
          return false;
        }
      }
    } finally {
      dir.closeSync();
    }
  }
  return true;
}

export interface LazyDirMatcher {
  /** True for a folder (root-relative path) the file lists show but read only when opened. */
  isLazyDir(relDir: string): boolean;
  /** True for a path inside such a folder: its changes never reach the file lists. */
  isInsideLazyDir(relPath: string): boolean;
}

/**
 * Which folders the file lists read only when opened, like VS Code's own search skips them:
 * folders Git ignores (`ignoredDirs`; null when not a Git folder: the fallback name list is used
 * instead) plus folders matched by `search.exclude`. A folder Git ignores mostly holds generated
 * or downloaded files, except for the `KNOWN_SPEC_DIRS`: those are read (up to the file limit),
 * and so are their parents' own entries. All paths are relative to `rootPath`.
 */
export function makeLazyDirMatcher(opts: {
  rootPath: string;
  ignoredDirs: ReadonlySet<string> | null;
  isSearchExcluded: (relPath: string) => boolean;
}): LazyDirMatcher {
  const { rootPath, ignoredDirs, isSearchExcluded } = opts;
  const isIgnored = (rel: string): boolean => {
    const segments = rel.split('/');
    return segments.some((_, i) => ignoredDirs!.has(segments.slice(0, i + 1).join('/')));
  };
  /** Counted once per matcher; a missing folder is not remembered, so a new one is seen at once. */
  const fits = new Map<string, boolean>();
  const isReadable = (specDir: string): boolean => {
    if (isSearchExcluded(specDir)) return false;
    let result = fits.get(specDir);
    if (result === undefined) {
      const counted = fitsFileLimit(rootPath, specDir, (rel, name) => isLazyDirName(name) || isSearchExcluded(rel));
      if (counted === null) return false;
      fits.set(specDir, (result = counted));
    }
    return result;
  };
  const isLazyDir = (relDir: string): boolean => {
    const rel = relDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!rel) return false;
    if (isSearchExcluded(rel)) return true;
    const name = rel.slice(rel.lastIndexOf('/') + 1);
    if (!ignoredDirs) return isLazyDirName(name);
    const specDir = KNOWN_SPEC_DIRS.find((dir) => rel === dir || rel.startsWith(`${dir}/`));
    if (specDir && isIgnored(specDir)) {
      // Git does not report anything below an ignored folder, so the name list applies here.
      return !isReadable(specDir) || (rel !== specDir && isLazyDirName(name));
    }
    if (!isIgnored(rel)) return false;
    return !KNOWN_SPEC_DIRS.some((dir) => dir.startsWith(`${rel}/`) && isReadable(dir));
  };
  return {
    isLazyDir,
    isInsideLazyDir(relPath) {
      const segments = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
      for (let n = 1; n < segments.length; n++) {
        if (isLazyDir(segments.slice(0, n).join('/'))) return true;
      }
      return false;
    },
  };
}
