/**
 * Rewrites file links in Markdown / HTML text after files or folders move.
 * Pure text work (no Node or VS Code API), so it runs in both browser and Node.
 *
 * All paths here are absolute with forward slashes ("C:/repo/a.md" or
 * "/repo/a.md"). A link is only touched when it points at a file that
 * exists (or is being moved), so unrelated text is never changed.
 */

function posixNormalize(p: string): string {
  const isAbs = p.startsWith('/');
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else if (!isAbs) parts.push('..');
    } else {
      parts.push(seg);
    }
  }
  const joined = parts.join('/');
  return isAbs ? `/${joined}` : joined || '.';
}

function posixJoin(...paths: string[]): string {
  const nonEmpty = paths.filter((p) => p.length > 0);
  if (nonEmpty.length === 0) return '.';
  return posixNormalize(nonEmpty.join('/'));
}

function posixDirname(p: string): string {
  if (!p) return '.';
  const stripped = p.length > 1 ? p.replace(/\/+$/, '') : p;
  const idx = stripped.lastIndexOf('/');
  if (idx < 0) return '.';
  if (idx === 0) return '/';
  return stripped.slice(0, idx);
}

function posixBasename(p: string): string {
  if (!p) return '';
  const stripped = p.length > 1 ? p.replace(/\/+$/, '') : p;
  const idx = stripped.lastIndexOf('/');
  return idx < 0 ? stripped : stripped.slice(idx + 1);
}

function posixRelative(from: string, to: string): string {
  const fromNorm = posixNormalize(from);
  const toNorm = posixNormalize(to);
  if (fromNorm === toNorm) return '';
  const fromParts = fromNorm === '/' ? [] : fromNorm.replace(/^\/+/, '').split('/').filter(Boolean);
  const toParts = toNorm === '/' ? [] : toNorm.replace(/^\/+/, '').split('/').filter(Boolean);
  let i = 0;
  while (i < fromParts.length && i < toParts.length && fromParts[i] === toParts[i]) i++;
  const ups = Array(fromParts.length - i).fill('..');
  return [...ups, ...toParts.slice(i)].join('/');
}

export interface Move {
  from: string;
  to: string;
}

/** Maps an old absolute path to its new one (files, or anything inside a moved folder). */
export type Mover = (absPath: string) => string | null;

export function makeMover(moves: Move[], caseInsensitive = false): Mover {
  const key = (p: string) => (caseInsensitive ? p.toLowerCase() : p);
  const list = moves.map((m) => ({ from: key(m.from), fromRaw: m.from, to: m.to }));
  return (absPath) => {
    const k = key(absPath);
    for (const m of list) {
      if (k === m.from) return m.to;
      if (k.startsWith(`${m.from}/`)) return m.to + absPath.slice(m.fromRaw.length);
    }
    return null;
  };
}

export interface RewriteOptions {
  /** Workspace root that holds the file (links may also be written from the root). */
  root: string;
  /** True when the path exists on disk (checked before anything is moved). */
  exists(absPath: string): boolean;
}

// [text](target "title")  -- target may be <wrapped in angle brackets>
const INLINE_LINK = /(\]\(\s*)(<[^>\n]*>|[^)\s]+)/g;
// [id]: target
const REFERENCE_DEF = /^(\s{0,3}\[[^\]\n]+\]:[ \t]*)(<[^>\n]*>|\S+)/gm;
// src="target" / href='target'
const HTML_ATTR = /(\b(?:src|href)\s*=\s*)(["'])([^"'\n]*)\2/gi;

/**
 * Returns the text with links fixed, or null when nothing changed.
 * `fileOld` / `fileNew` are where the file containing the links was and will
 * be (the same when only its targets move).
 */
export function rewriteLinks(
  text: string,
  fileOld: string,
  fileNew: string,
  mover: Mover,
  opts: RewriteOptions
): string | null {
  const fix = (target: string) => rewriteTarget(target, fileOld, fileNew, mover, opts) ?? target;
  let changed = false;
  const track = (before: string, after: string) => {
    if (before !== after) changed = true;
    return after;
  };
  let out = text.replace(INLINE_LINK, (m, lead: string, target: string) => track(m, lead + fix(target)));
  out = out.replace(REFERENCE_DEF, (m, lead: string, target: string) => track(m, lead + fix(target)));
  out = out.replace(HTML_ATTR, (m, lead: string, q: string, target: string) => track(m, `${lead}${q}${fix(target)}${q}`));
  out = rewriteFrontmatterPaths(out, fix, track);
  return changed ? out : null;
}

// key: value   (one plain scalar, optionally quoted, optional trailing comment)
const FRONTMATTER_SCALAR = /^([ \t]*[A-Za-z_][\w.-]*[ \t]*:[ \t]*)(["']?)([^"'\n\r]*?[^"'\s])\2([ \t]+#.*|[ \t]*)$/;

/**
 * Front matter values that point at a file by path (`epic: epics/EP-12.md#goals`) follow a moved
 * file like Markdown links do. Only values with a "/" count: the spec browser links those by path,
 * while bare names and IDs (`EP-12`) are found by search and never go stale.
 */
function rewriteFrontmatterPaths(
  text: string,
  fix: (target: string) => string,
  track: (before: string, after: string) => string
): string {
  const lines = text.split('\n');
  const first = lines[0].replace(/^\uFEFF/, '');
  if (first.trimEnd() !== '---') return text;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (/^(---|\.\.\.)\s*$/.test(line)) break;
    const m = FRONTMATTER_SCALAR.exec(line);
    if (!m || !m[3].includes('/')) continue;
    const fixed = fix(m[3]);
    if (fixed === m[3]) continue;
    const eol = lines[i].endsWith('\r') ? '\r' : '';
    lines[i] = track(lines[i], `${m[1]}${m[2]}${fixed}${m[2]}${m[4]}${eol}`);
  }
  return lines.join('\n');
}

/** The new spelling of one link target, or null to leave it as it is. */
export function rewriteTarget(
  rawTarget: string,
  fileOld: string,
  fileNew: string,
  mover: Mover,
  opts: RewriteOptions
): string | null {
  const bracketed = rawTarget.startsWith('<') && rawTarget.endsWith('>');
  const target = bracketed ? rawTarget.slice(1, -1) : rawTarget;
  if (!target || target.startsWith('#') || target.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
    return null;
  }
  const cut = target.search(/[?#]/);
  const pathPart = cut === -1 ? target : target.slice(0, cut);
  const suffix = cut === -1 ? '' : target.slice(cut);
  if (!pathPart) return null;
  let decoded: string;
  try {
    decoded = decodeURI(pathPart);
  } catch {
    decoded = pathPart;
  }
  decoded = decoded.replace(/\\/g, '/');

  // Same lookup order as the spec browser: next to the document, then from the root.
  const fromDoc = posixJoin(posixDirname(fileOld), decoded);
  const fromRoot = posixJoin(opts.root, decoded);
  let oldTarget: string;
  let base: string;
  if (mover(fromDoc) !== null || opts.exists(fromDoc)) {
    oldTarget = fromDoc;
    base = posixDirname(fileNew);
  } else if (mover(fromRoot) !== null || opts.exists(fromRoot)) {
    oldTarget = fromRoot;
    base = opts.root;
  } else {
    return null;
  }
  const newTarget = mover(oldTarget) ?? oldTarget;
  let rel = posixRelative(base, newTarget) || posixBasename(newTarget);
  if (pathPart.startsWith('./') && !rel.startsWith('../')) rel = `./${rel}`;
  if (decoded.endsWith('/') && !rel.endsWith('/')) rel += '/';

  let written = rel;
  if (!bracketed && (pathPart !== decoded || /\s/.test(rel))) written = encodeURI(rel);
  const result = bracketed ? `<${written}${suffix}>` : `${written}${suffix}`;
  return result === rawTarget ? null : result;
}
