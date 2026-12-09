import { relativePath } from '../ui/fileManage.ts';
import { parseLocalMarkdownLink } from './linkSlicer.ts';

/** Keys whose values are labels or lozenges (tags like `c4` are not file names), never references to another file. */
const NO_LINK_KEYS = /^(title|status|state|stage|priority|tags?|labels?|keywords?|categor(y|ies))$/i;
const MARKDOWN_RE = /\.(md|markdown)$/i;
const FILE_EXT_RE = /\.[a-z0-9]{1,10}$/i;
const SHOWN_OTHERS = 4;

export interface FrontmatterLink {
  /** Link target the page's link handling understands. */
  href: string;
  /** Set when the link is a best guess (several matches, or the written path is out of date). */
  warning?: string;
}

function baseOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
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
 * Turns a front matter value into a link, or null when it does not look like a link.
 *  - `https://…` links as is.
 *  - A path with slashes or a filename with an extension (e.g. `epics/EP-12.md`, `glossary.md`)
 *    links when that file exists, from the open file's folder first, then from the workspace root.
 *    If the file has moved, the files whose path ends the same way, then the files with the same
 *    name, are used and a warning says the written path is out of date.
 * Plain words without a link format (e.g. `Get Policy Details`) are never auto-linked.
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

  const hash = value.indexOf('#');
  const pathPart = hash === -1 ? value : value.slice(0, hash);
  if (!/\s/.test(value) && FILE_EXT_RE.test(pathPart)) {
    return resolveSlashValue(value, currentPath, files);
  }
  return null;
}

/**
 * Ordered workspace-relative candidate targets (nearest-first: doc folder, ancestor folders, root)
 * for a frontmatter slash/file value.
 */
export function frontmatterCandidatePaths(value: string, currentPath: string): string[] {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return [];
  const hash = trimmed.indexOf('#');
  const pathPart = hash === -1 ? trimmed : trimmed.slice(0, hash);
  if (!pathPart || pathPart.endsWith('/')) return [];
  const hasExtension = baseOf(pathPart).includes('.');
  const cleanRel = pathPart.replace(/^\.?\//, '');
  const seen = new Set<string>();
  const out: string[] = [];
  const pushWithMd = (target: string) => {
    if (!target) return;
    if (!seen.has(target)) {
      seen.add(target);
      out.push(target);
    }
    if (!hasExtension && !seen.has(`${target}.md`)) {
      seen.add(`${target}.md`);
      out.push(`${target}.md`);
    }
  };

  pushWithMd(parseLocalMarkdownLink(pathPart, currentPath).targetPath);
  if (!pathPart.startsWith('./') && !pathPart.startsWith('../') && !pathPart.startsWith('/')) {
    // Walk up ancestor folders (e.g. same parent folder) before workspace root.
    let dir = parentOf(currentPath);
    while (dir) {
      dir = parentOf(dir);
      const candidate = dir ? `${dir}/${cleanRel}` : cleanRel;
      pushWithMd(parseLocalMarkdownLink(`/${candidate}`, currentPath).targetPath);
    }
  }
  pushWithMd(parseLocalMarkdownLink(`/${cleanRel}`, currentPath).targetPath);
  return out;
}

function resolveSlashValue(value: string, currentPath: string, files: readonly string[]): FrontmatterLink | null {
  if (/\s/.test(value)) return null;
  const hash = value.indexOf('#');
  const pathPart = hash === -1 ? value : value.slice(0, hash);
  const fragment = hash === -1 ? '' : value.slice(hash);
  if (pathPart.endsWith('/')) return null;

  const hasExtension = baseOf(pathPart).includes('.');
  const fileSet = new Set(files);
  const fromDoc = parseLocalMarkdownLink(pathPart, currentPath).targetPath;
  // 1. Where a Markdown link would point: doc folder, ancestor folders, then workspace root.
  for (const target of frontmatterCandidatePaths(value, currentPath)) {
    if (!fileSet.has(target)) continue;
    if (target === currentPath && !fragment) return null;
    const isExactDoc = target === fromDoc || (!hasExtension && target === `${fromDoc}.md`);
    return {
      href: isExactDoc && target === fromDoc ? value : relativePath(parentOf(currentPath), target) + fragment,
    };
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
