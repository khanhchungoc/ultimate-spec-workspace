/** What the column browser shows, without a DOM. */

/** The folders that have a column: the workspace root (''), then each folder down to `dir`. */
export function columnDirs(dir: string): string[] {
  const parts = dir.split('/').filter(Boolean);
  return ['', ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))];
}

/** `dir`, or its closest parent that still exists. */
export function nearestExisting(dir: string, exists: (path: string) => boolean): string {
  let found = '';
  for (const next of columnDirs(dir).slice(1)) {
    if (!exists(next)) break;
    found = next;
  }
  return found;
}

/** Where `path` is after `from` was renamed to `to`. */
export function movedPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** Characters kept at the end of a cut name: the extension and what comes before it. */
const TAIL = 10;

/** One line, cut in the middle. `width` and `measure` use the same unit. */
export function cutMiddle(name: string, width: number, measure: (text: string) => number): string {
  if (width <= 0 || measure(name) <= width) return name;
  const chars = Array.from(name);
  for (let tail = Math.min(TAIL, chars.length - 1); tail >= 0; tail--) {
    const end = tail ? chars.slice(-tail).join('') : '';
    let low = 0;
    let high = chars.length - tail;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (measure(`${chars.slice(0, mid).join('')}…${end}`) <= width) low = mid;
      else high = mid - 1;
    }
    // Keep a few characters of the start, so that the end gives way in a very narrow column.
    if (low >= Math.min(3, chars.length - tail) || tail === 0) return `${chars.slice(0, low).join('')}…${end}`;
  }
  return name;
}

/**
 * The row for typed letters: the next one that starts with them. One letter moves past the current
 * row, more letters may stay on it. -1: none.
 */
export function typeAheadIndex(names: readonly string[], typed: string, current: number): number {
  const needle = typed.toLowerCase();
  const start = Math.max(0, current + (needle.length > 1 ? 0 : 1));
  for (let i = 0; i < names.length; i++) {
    const at = (start + i) % names.length;
    if (names[at].toLowerCase().startsWith(needle)) return at;
  }
  return -1;
}

/** The name of the workspace root: with several folders open, the root lists them all. */
export function rootLabel(multiRoot: boolean, workspaceName: string, workspaceRoot: string): string {
  const folder = workspaceRoot.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  return (multiRoot ? '' : workspaceName || folder) || 'Workspace';
}
