import { relativePath } from '../ui/fileManage.ts';
import { parseLocalMarkdownLink } from './linkSlicer.ts';

/** Keys whose values are labels or lozenges, never references to another file. */
const NO_LINK_KEYS = /^(title|status|state|stage|priority)$/i;
const ID_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

/** `Customer Onboarding`, `customer_onboarding` and `customer-onboarding` are the same name. */
function normalizeName(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function stemOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.(md|markdown)$/i, '');
}

function parentOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx > 0 ? path.slice(0, idx) : '';
}

/**
 * Turns a front matter value into a link target the page's link handling understands, or null.
 *  - `https://…` links as is.
 *  - A value with slashes (`../epics/EP-12.md#goals`, `epics/EP-12`) links when that file exists.
 *  - A bare name or ID (`Customer Onboarding`, `EP-12`) links when exactly one other Markdown file
 *    has that name, or (for an ID) a name that starts with it, like `EP-12-onboarding.md`.
 * Anything unmatched, or matching more than one file, stays plain text.
 */
export function resolveFrontmatterLink(
  key: string,
  text: string,
  currentPath: string,
  files: readonly string[]
): string | null {
  const value = text.trim();
  if (!value || NO_LINK_KEYS.test(key)) return null;
  if (/^https?:\/\/\S+$/i.test(value)) return value;

  if (value.includes('/')) {
    if (/\s/.test(value)) return null;
    const hash = value.indexOf('#');
    const pathPart = hash === -1 ? value : value.slice(0, hash);
    const fragment = hash === -1 ? '' : value.slice(hash);
    const target = parseLocalMarkdownLink(pathPart, currentPath).targetPath;
    if (!target || target.endsWith('/')) return null;
    if (files.includes(target)) return value;
    const lastSegment = target.slice(target.lastIndexOf('/') + 1);
    if (!lastSegment.includes('.') && files.includes(`${target}.md`)) return `${pathPart}.md${fragment}`;
    return null;
  }

  const name = normalizeName(value);
  if (!name) return null;
  const isId = ID_RE.test(value);
  const matches = files.filter((file) => {
    if (file === currentPath || !/\.(md|markdown)$/i.test(file)) return false;
    const stem = normalizeName(stemOf(file));
    return stem === name || (isId && stem.startsWith(`${name}-`));
  });
  return matches.length === 1 ? relativePath(parentOf(currentPath), matches[0]) : null;
}
