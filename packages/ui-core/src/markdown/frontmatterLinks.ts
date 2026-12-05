import { relativePath } from '../ui/fileManage.ts';
import { parseLocalMarkdownLink } from './linkSlicer.ts';

/** Keys whose values are labels or lozenges (tags like `c4` are not file names), never references to another file. */
const NO_LINK_KEYS = /^(title|status|state|stage|priority|tags?|labels?|keywords?|categor(y|ies))$/i;
const ID_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
const MARKDOWN_RE = /\.(md|markdown)$/i;
const SHOWN_OTHERS = 4;

export interface FrontmatterLink {
  /** Link target the page's link handling understands. */
  href: string;
  /** Set when the link is a best guess (several matches, or the written path is out of date). */
  warning?: string;
}

/** `Customer Onboarding`, `customer_onboarding` and `customer-onboarding` are the same name. */
function normalizeName(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function baseOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function stemOf(path: string): string {
  return baseOf(path).replace(MARKDOWN_RE, '');
}

function parentOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx > 0 ? path.slice(0, idx) : '';
}

/** Folder steps between two files' folders: 0 = same folder, 1 = parent or child, and so on. */
function folderDistance(a: string, b: string): number {
  const x = parentOf(a).split('/').filter(Boolean);
  const y = parentOf(b).split('/').filter(Boolean);
  let common = 0;
  while (common < x.length && common < y.length && x[common] === y[common]) common++;
  return x.length - common + (y.length - common);
}

/**
 * Always picks one file: the closest to the open file, and for equal distance the first by path,
 * so the same files give the same answer every time. More than one candidate adds a warning.
 */
function pickClosest(
  candidates: readonly string[],
  currentPath: string,
  label: string,
  fallbackNote = ''
): FrontmatterLink | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort(
    (a, b) => folderDistance(currentPath, a) - folderDistance(currentPath, b) || a.localeCompare(b)
  );
  const chosen = sorted[0];
  const href = relativePath(parentOf(currentPath), chosen);
  if (sorted.length === 1) {
    return fallbackNote ? { href, warning: `${fallbackNote} Linking to ${chosen}.` } : { href };
  }
  const others = sorted.slice(1);
  const shown = others.slice(0, SHOWN_OTHERS).join(', ');
  const more = others.length > SHOWN_OTHERS ? `, and ${others.length - SHOWN_OTHERS} more` : '';
  return {
    href,
    warning: `${sorted.length} files match "${label}". Linking to the closest: ${chosen}. Others: ${shown}${more}.`,
  };
}

/**
 * Turns a front matter value into a link, or null when it does not point at anything.
 *  - `https://…` links as is.
 *  - A path with slashes links when that file exists, from the open file's folder first, then from
 *    the workspace root. If the file has moved, the files whose path ends the same way, then the
 *    files with the same name, are used and a warning says the written path is out of date.
 *  - A bare name or ID (`Customer Onboarding`, `EP-12`) matches Markdown files by name, or for an
 *    ID by a name that starts with it (`EP-12-onboarding.md`).
 * With several matches the closest file wins, and a warning lists the others.
 */
export function resolveFrontmatterLink(
  key: string,
  text: string,
  currentPath: string,
  files: readonly string[]
): FrontmatterLink | null {
  const value = text.trim();
  if (!value || NO_LINK_KEYS.test(key)) return null;
  if (/^https?:\/\/\S+$/i.test(value)) return { href: value };

  if (value.includes('/')) return resolveSlashValue(value, currentPath, files);

  const name = normalizeName(value);
  if (!name) return null;
  const isId = ID_RE.test(value);
  const matches = files.filter((file) => {
    if (file === currentPath || !MARKDOWN_RE.test(file)) return false;
    const stem = normalizeName(stemOf(file));
    return stem === name || (isId && stem.startsWith(`${name}-`));
  });
  return pickClosest(matches, currentPath, value);
}

function resolveSlashValue(value: string, currentPath: string, files: readonly string[]): FrontmatterLink | null {
  if (/\s/.test(value)) return null;
  const hash = value.indexOf('#');
  const pathPart = hash === -1 ? value : value.slice(0, hash);
  const fragment = hash === -1 ? '' : value.slice(hash);
  if (pathPart.endsWith('/')) return null;

  const hasExtension = baseOf(pathPart).includes('.');
  const fileSet = new Set(files);
  // 1. Where a Markdown link would point: next to the open file, then from the workspace root.
  const fromDoc = parseLocalMarkdownLink(pathPart, currentPath).targetPath;
  const fromRoot = parseLocalMarkdownLink(`/${pathPart.replace(/^\.?\//, '')}`, currentPath).targetPath;
  for (const target of [fromDoc, fromRoot]) {
    if (!target) continue;
    if (fileSet.has(target)) return { href: target === fromDoc ? value : relativePath(parentOf(currentPath), target) + fragment };
    if (!hasExtension && fileSet.has(`${target}.md`)) {
      return { href: relativePath(parentOf(currentPath), `${target}.md`) + fragment };
    }
  }

  // 2. The file has moved or been renamed folders: same ending path, then same file name.
  const wanted = pathPart.replace(/^(\.{1,2}\/)+/, '').replace(/^\//, '').toLowerCase();
  const wantedFile = hasExtension ? wanted : `${wanted}.md`;
  const note = `"${value}" was not found; it may have moved.`;
  const endsWith = (file: string, tail: string) => {
    const lower = file.toLowerCase();
    return lower === tail || lower.endsWith(`/${tail}`);
  };
  let candidates = files.filter((file) => endsWith(file, wantedFile));
  if (candidates.length === 0) {
    const nameOnly = baseOf(wantedFile);
    candidates = files.filter((file) => baseOf(file).toLowerCase() === nameOnly);
  }
  const result = pickClosest(candidates, currentPath, value, note);
  return result ? { ...result, href: result.href + fragment } : null;
}
