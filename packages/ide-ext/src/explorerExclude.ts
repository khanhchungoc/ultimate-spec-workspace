/**
 * Matches paths against VS Code's `files.exclude` setting, so the Spec Explorer
 * hides exactly what VS Code's own Explorer hides.
 */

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

export interface LazyDirMatcher {
  /** True for a folder (root-relative path) the file lists show but read only when opened. */
  isLazyDir(relDir: string): boolean;
  /** True for a path inside such a folder: its changes never reach the file lists. */
  isInsideLazyDir(relPath: string): boolean;
}

/**
 * Which folders the file lists read only when opened, like VS Code's own search skips them:
 * folders Git ignores (`ignoredDirs`; null when not a Git folder: the fallback name list is used
 * instead) plus folders matched by `search.exclude`. Specs are kept in Git, so a folder Git
 * ignores holds generated or downloaded files, whatever its name.
 */
export function makeLazyDirMatcher(opts: {
  ignoredDirs: ReadonlySet<string> | null;
  isSearchExcluded: (relPath: string) => boolean;
}): LazyDirMatcher {
  const { ignoredDirs, isSearchExcluded } = opts;
  const isLazyDir = (relDir: string): boolean => {
    const rel = relDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!rel) return false;
    if (isSearchExcluded(rel)) return true;
    if (ignoredDirs) return ignoredDirs.has(rel);
    return isLazyDirName(rel.slice(rel.lastIndexOf('/') + 1));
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
