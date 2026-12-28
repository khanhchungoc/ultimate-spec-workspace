/**
 * Text pasted or typed into the address bar: a path, a Markdown link, a `file://` URI or a breadcrumb.
 * No DOM here: the app gives what it knows about the workspace and does the opening.
 */
import { normalizePath } from '../../shared/src/paths.ts';
import { slugifyHeading } from '../../shared/src/markdownText.ts';

export interface PastedText {
  kind: 'path' | 'link' | 'uri' | 'url' | 'crumbs';
  /** The path without its heading. For `crumbs`: the items joined with "/". */
  target: string;
  headingSlug: string | null;
  /** Items of a breadcrumb. */
  segments?: string[];
}

export interface PastedContext {
  /** Workspace-relative paths of every file and folder in the tree. */
  knownPaths: ReadonlySet<string>;
  folders: ReadonlySet<string>;
  activePath: string;
  workspaceRoot: string;
}

export type PastedResolution =
  | { type: 'file'; path: string; headingSlug: string | null }
  | { type: 'folder'; path: string }
  | { type: 'heading'; headingSlug: string }
  /** Not in the file list. `path` is what opens when nothing better is found; `candidates` may exist on disk. */
  | { type: 'unknown'; path: string; candidates: string[]; headingSlug: string | null };

const CRUMB_SEPARATOR = /\s*(?:>|›|»|→)\s*|\s+\/\s+/;
const QUOTES: ReadonlyArray<[string, string]> = [['"', '"'], ["'", "'"], ['`', '`'], ['“', '”'], ['‘', '’']];

/** Heuristic: does the typed string look like a direct workspace path? */
export function looksLikePath(query: string): boolean {
  const q = query.trim();
  if (!q || /\s/.test(q) && !q.includes('/') && !q.includes('\\')) return false;
  if (q.includes('/') || q.includes('\\')) return true;
  return /^[^/\\]+\.[a-z0-9]{1,8}$/i.test(q);
}

/** Never throws: text with a broken percent code stays as it is. */
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function unwrap(text: string): string {
  let out = text.trim();
  for (let i = 0; i < 3; i++) {
    const pair = QUOTES.find(([open, close]) => out.length > 1 && out.startsWith(open) && out.endsWith(close));
    if (!pair) break;
    out = out.slice(1, -1).trim();
  }
  return out;
}

function splitHeading(value: string): { target: string; headingSlug: string | null } {
  const at = value.indexOf('#');
  if (at < 0) return { target: value.trim(), headingSlug: null };
  return { target: value.slice(0, at).trim(), headingSlug: slugifyHeading(decode(value.slice(at + 1).trim())) || null };
}

/** Null: not a path, so the text is an ordinary search. */
export function parsePasted(input: string): PastedText | null {
  let raw = unwrap(input);
  if (!raw) return null;
  let kind: PastedText['kind'] = 'path';
  const link = /^!?\[(?:[^[\]]|\[[^\]]*\])*\]\((.*)\)$/.exec(raw);
  if (link) {
    kind = 'link';
    raw = link[1].trim();
    const angle = /^<([^>]*)>/.exec(raw);
    raw = angle ? angle[1] : raw.replace(/\s+(?:"[^"]*"|'[^']*'|\([^()]*\))$/, '');
  } else if (raw.startsWith('<') && raw.endsWith('>')) {
    kind = 'link';
    raw = raw.slice(1, -1);
  }
  raw = raw.trim();
  if (!raw) return null;

  if (/^(?:https?:\/\/|mailto:)/i.test(raw)) return { kind: 'url', ...splitHeading(raw) };
  if (/^file:\/\//i.test(raw)) {
    const rest = raw.slice('file://'.length).replace(/^localhost(?=\/)/i, '');
    const { target, headingSlug } = splitHeading(rest);
    return { kind: 'uri', target: decode(target).replace(/^\/(?=[a-z]:)/i, ''), headingSlug };
  }
  if (kind === 'path' && CRUMB_SEPARATOR.test(raw)) {
    const segments = raw.split(CRUMB_SEPARATOR).map((s) => s.trim()).filter(Boolean);
    if (segments.length > 1) return { kind: 'crumbs', target: segments.join('/'), headingSlug: null, segments };
  }
  if (kind === 'path' && !looksLikePath(raw)) return null;
  return { kind, ...splitHeading(raw) };
}

/** `.` and `..` resolved. Null when the path leaves the workspace. */
function collapse(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part !== '..') out.push(part);
    else if (out.length === 0) return null;
    else out.pop();
  }
  return out.join('/');
}

/** The workspace paths one written target can mean, in the order to try them. */
function candidatePaths(target: string, ctx: PastedContext): string[] {
  const found: string[] = [];
  const add = (path: string | null): void => {
    if (path && !found.includes(path)) found.push(path);
  };
  const root = normalizePath(ctx.workspaceRoot).replace(/\/$/, '');
  const activeDir = ctx.activePath.includes('/') ? ctx.activePath.slice(0, ctx.activePath.lastIndexOf('/')) : '';
  const decoded = decode(target);
  for (const variant of decoded === target ? [target] : [target, decoded]) {
    const path = normalizePath(variant);
    const drive = /^[a-z]:/i.test(path);
    const inRoot = root && (drive ? path.toLowerCase().startsWith(`${root.toLowerCase()}/`) : path.startsWith(`${root}/`));
    if (drive || path.startsWith('/')) {
      // Absolute: inside the workspace it becomes relative. "/docs/a.md" may also mean the workspace root.
      if (inRoot) add(collapse(path.slice(root.length + 1)));
      else if (!drive) add(collapse(path));
      continue;
    }
    const fromRoot = collapse(path);
    const fromActive = activeDir ? collapse(`${activeDir}/${path}`) : null;
    for (const next of /^\.\.?\//.test(path) ? [fromActive, fromRoot] : [fromRoot, fromActive]) add(next);
    // A root that is only a folder name (web), written in front of the path.
    if (inRoot) add(collapse(path.slice(root.length + 1)));
  }
  return found;
}

/** A breadcrumb that names something in the file list. Items after a file, such as a heading, do not count. */
function resolveCrumbs(segments: string[], ctx: PastedContext): PastedResolution | null {
  const rootName = normalizePath(ctx.workspaceRoot).split('/').pop()?.toLowerCase();
  const lists = [segments];
  if (rootName && segments[0].toLowerCase() === rootName) lists.push(segments.slice(1));
  for (const list of lists) {
    for (let count = list.length; count > 0; count--) {
      const { target, headingSlug } = splitHeading(list.slice(0, count).join('/'));
      const path = candidatePaths(target, ctx).find((p) => ctx.knownPaths.has(p));
      if (path === undefined) continue;
      if (!ctx.folders.has(path)) return { type: 'file', path, headingSlug };
      if (count === list.length) return { type: 'folder', path };
    }
  }
  return null;
}

export function resolvePasted(parsed: PastedText, ctx: PastedContext): PastedResolution | null {
  if (parsed.kind === 'crumbs') return resolveCrumbs(parsed.segments!, ctx);
  const { target, headingSlug } = parsed;
  const asTyped = normalizePath(target).replace(/^\.\//, '').replace(/^\//, '');
  if (parsed.kind === 'url') return { type: 'unknown', path: asTyped, candidates: [], headingSlug };
  if (!target) return headingSlug ? { type: 'heading', headingSlug } : null;
  const candidates = candidatePaths(target, ctx);
  const path = candidates.find((p) => ctx.knownPaths.has(p));
  if (path === undefined) return { type: 'unknown', path: candidates[0] ?? asTyped, candidates, headingSlug };
  return ctx.folders.has(path) ? { type: 'folder', path } : { type: 'file', path, headingSlug };
}

/** The closest folder above `path` that is in the file list, without the workspace root. */
export function nearestKnownParent(path: string, folders: ReadonlySet<string>): string | null {
  const parts = path.split('/');
  while (parts.length > 1) {
    parts.pop();
    const parent = parts.join('/');
    if (parent && folders.has(parent)) return parent;
  }
  return null;
}

export interface PasteHost {
  context(): PastedContext;
  openFile(path: string, headingSlug: string | null): void;
  openFolder(path: string): void;
  scrollToHeading(slug: string): void;
  /** For paths that the file list does not hold, such as inside a folder that is not loaded yet. */
  fileExists?(path: string): Promise<boolean>;
  folderExists?(path: string): Promise<boolean>;
  say(message: string): void;
}

export interface PasteOpener {
  /** False: the text is no path of this workspace, so the caller searches for it. */
  open(text: string): boolean;
  /** What to suggest for while this text is in the box. */
  query(text: string): string;
}

export function createPasteOpener(host: PasteHost): PasteOpener {
  const goTo = (path: string, headingSlug: string | null): void => {
    if (path && path !== host.context().activePath) host.openFile(path, headingSlug);
    else if (headingSlug) host.scrollToHeading(headingSlug);
  };

  async function openUnknown(found: Extract<PastedResolution, { type: 'unknown' }>): Promise<void> {
    const { path, candidates, headingSlug } = found;
    const ctx = host.context();
    if (!host.fileExists || candidates.length === 0 || path === ctx.activePath) return goTo(path, headingSlug);
    const stale = (): boolean => host.context().activePath !== ctx.activePath;
    for (const candidate of candidates) {
      if (await host.fileExists(candidate)) return stale() ? undefined : goTo(candidate, headingSlug);
    }
    for (const candidate of candidates) {
      if (await host.folderExists?.(candidate)) return stale() ? undefined : host.openFolder(candidate);
    }
    if (stale()) return;
    const parent = nearestKnownParent(path, ctx.folders);
    if (parent === null) return goTo(path, headingSlug);
    host.openFolder(parent);
    host.say(`Not found: ${path}. Showing ${parent}`);
  }

  return {
    open(text) {
      const parsed = parsePasted(text);
      const found = parsed && resolvePasted(parsed, host.context());
      if (!found) return false;
      if (found.type === 'folder') host.openFolder(found.path);
      else if (found.type === 'heading') host.scrollToHeading(found.headingSlug);
      else if (found.type === 'file') goTo(found.path, found.headingSlug);
      else void openUnknown(found);
      return true;
    },
    query(text) {
      const parsed = parsePasted(text);
      if (!parsed || parsed.kind === 'url') return text;
      const found = resolvePasted(parsed, host.context());
      if (found?.type === 'file' || found?.type === 'folder') return found.path;
      return parsed.kind === 'link' || parsed.kind === 'uri' ? parsed.target : text;
    },
  };
}
