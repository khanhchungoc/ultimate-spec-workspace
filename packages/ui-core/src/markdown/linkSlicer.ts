export interface ParsedLocalLink {
  rawHref: string;
  targetPath: string;
  headingSlug: string | null;
  isSameFile: boolean;
  isExternal: boolean;
  isMarkdown: boolean;
  /** Show this Markdown, with links relative to `targetPath`, in place of the whole file. */
  excerpt?: string;
  /** The excerpt collects the visuals of a spec, each below its own H3. */
  visuals?: {
    /** Title of the sheet. */
    title: string;
    /** Level of the spec, such as "story". */
    level: string;
    /** What each visual opens: a linked file, or the section of the spec that holds it. */
    parts: readonly { path: string | null; heading?: string }[];
  };
}

export interface SlicedMarkdownResult {
  found: boolean;
  headingTitle?: string;
  startLine: number;
  endLine: number;
  slicedMarkdown: string;
}

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolvePosixSegments(baseSegments: string[], relSegments: string[]): string[] {
  const stack = [...baseSegments];
  for (const segment of relSegments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack;
}

/**
 * Convert a Markdown heading string into a GitHub-style anchor slug.
 */
export function slugifyHeading(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?u>/gi, '')
    .replace(/\*\*|\*|`/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^-+|-+$/g, '');
}

/**
 * Parse a Markdown link href relative to the current workspace file path.
 * Traversals above workspace root via `..` are clamped cleanly at root.
 */
export function parseLocalMarkdownLink(href: string, currentFilePath: string): ParsedLocalLink {
  const trimmed = href.trim();
  if (/^(https?:\/\/|mailto:|tel:|file:\/\/)/i.test(trimmed)) {
    return {
      rawHref: href,
      targetPath: href,
      headingSlug: null,
      isSameFile: false,
      isExternal: true,
      isMarkdown: false,
    };
  }

  if (!trimmed) {
    return {
      rawHref: href,
      targetPath: '',
      headingSlug: null,
      isSameFile: false,
      isExternal: false,
      isMarkdown: false,
    };
  }

  const hashIdx = trimmed.indexOf('#');
  const rawPathPart = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const rawFragment = hashIdx === -1 ? '' : trimmed.slice(hashIdx + 1);
  const decodedFragment = rawFragment ? safeDecodeUriComponent(rawFragment) : '';
  const slug = decodedFragment ? slugifyHeading(decodedFragment) : '';
  const headingSlug = slug || null;

  const currentSegments = resolvePosixSegments([], currentFilePath.replace(/\\/g, '/').split('/'));
  const normalizedCurrentPath = currentSegments.join('/');

  if (!rawPathPart) {
    return {
      rawHref: href,
      targetPath: normalizedCurrentPath,
      headingSlug,
      isSameFile: true,
      isExternal: false,
      isMarkdown: true,
    };
  }

  const decodedPath = safeDecodeUriComponent(rawPathPart).replace(/\\/g, '/');
  const baseDir = decodedPath.startsWith('/') ? [] : currentSegments.slice(0, -1);
  const resolved = resolvePosixSegments(baseDir, decodedPath.split('/'));
  const targetPath = resolved.join('/');

  return {
    rawHref: href,
    targetPath,
    headingSlug,
    isSameFile: Boolean(targetPath) && targetPath === normalizedCurrentPath,
    isExternal: false,
    isMarkdown: /\.(md|markdown)$/i.test(targetPath),
  };
}

/**
 * If a relative link without `./`, `../`, or `/` doesn't exist relative to the current file
 * but matches a known workspace-root path (e.g. pasted from sidebar quick-copy), return that path.
 */
export function resolveWorkspaceFallbackPath(
  rawHref: string,
  targetPath: string,
  knownPaths: ReadonlySet<string>
): string {
  if (knownPaths.size <= 1) return targetPath;
  const normTarget = targetPath.replace(/^\/+/, '').replace(/\/+$/, '');
  if (normTarget && knownPaths.has(normTarget)) return normTarget;
  const trimmed = rawHref.trim();
  const pathPart = (trimmed.includes('#') ? trimmed.slice(0, trimmed.indexOf('#')) : trimmed).trim();
  if (!pathPart || pathPart.startsWith('./') || pathPart.startsWith('../') || pathPart.startsWith('/')) {
    return targetPath;
  }
  const candidate = safeDecodeUriComponent(pathPart).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (candidate && knownPaths.has(candidate)) return candidate;
  return targetPath;
}

/**
 * Returns the missing workspace-relative path if `href` is a local link whose target
 * is absent from `knownPaths` (and not inside an unexpanded `lazyDirs` folder), or `null`.
 */
export function findBrokenLocalLinkTarget(
  href: string,
  currentFilePath: string,
  knownPaths: ReadonlySet<string>,
  lazyDirs: readonly string[] = []
): string | null {
  if (knownPaths.size <= 1) return null;
  const parsed = parseLocalMarkdownLink(href, currentFilePath);
  if (parsed.isExternal || !parsed.targetPath || parsed.isSameFile) return null;
  const resolved = resolveWorkspaceFallbackPath(href, parsed.targetPath, knownPaths);
  const target = resolved.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!target || knownPaths.has(target)) return null;
  for (const dir of lazyDirs) {
    if (target === dir || target.startsWith(`${dir}/`)) return null;
  }
  return target;
}

/**
 * Extract the section belonging to `headingSlug` (including nested subheadings)
 * until the next heading of equal or higher level, ignoring fenced code blocks.
 */
export function sliceMarkdownByHeading(
  markdown: string,
  headingSlug: string
): SlicedMarkdownResult {
  const targetSlug = slugifyHeading(headingSlug);
  if (!targetSlug) {
    return { found: false, startLine: 1, endLine: 0, slicedMarkdown: '' };
  }

  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);

  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  let startIdx = -1;
  let endIdx = -1;
  let matchedDepth = 0;
  let matchedTitle: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (fenceChar) {
      const closeMatch = line.match(/^\s*(`+|~+)\s*$/);
      if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const openMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (openMatch) {
      fenceChar = openMatch[1][0] as '`' | '~';
      fenceLen = openMatch[1].length;
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (!headingMatch) continue;

    const depth = headingMatch[1].length;
    const title = headingMatch[2].trim();

    if (startIdx === -1) {
      if (slugifyHeading(title) === targetSlug) {
        startIdx = i;
        matchedDepth = depth;
        matchedTitle = title;
      }
    } else if (depth <= matchedDepth) {
      endIdx = i - 1;
      break;
    }
  }

  if (startIdx === -1) {
    return { found: false, startLine: 1, endLine: 0, slicedMarkdown: '' };
  }

  const finalEndIdx = endIdx === -1 ? lines.length - 1 : endIdx;
  return {
    found: true,
    headingTitle: matchedTitle,
    startLine: startIdx + 1,
    endLine: finalEndIdx + 1,
    slicedMarkdown: lines.slice(startIdx, finalEndIdx + 1).join(eol),
  };
}
