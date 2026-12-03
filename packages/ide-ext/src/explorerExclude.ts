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
