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
 * Dependency, build and cache folders. File lists still show them (as VS Code's Explorer
 * does) but read their contents only when opened, and ignore file changes inside them:
 * walking them up front made the sidebar slow to start and laggy in code repositories.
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

/** True when a folder of this name is read only when opened. */
export function isLazyDirName(name: string): boolean {
  return LAZY_DIR_NAMES.has(name);
}

/** True when a path ("a/node_modules/x/y.js") lies inside a folder that is read only when opened. */
export function isInsideLazyDir(relPath: string): boolean {
  const segments = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
  return segments.slice(0, -1).some(isLazyDirName);
}
