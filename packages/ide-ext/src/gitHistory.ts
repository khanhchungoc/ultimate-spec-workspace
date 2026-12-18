/**
 * Read-only Git history for one file (Version History tab).
 * Runs the `git` program directly (no shell) so history follows renames (`--follow`).
 * Plain Node only (no `vscode` import) so it can be unit-tested.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

export type AuthorUncertaintyReason =
  | 'squashed-multi-author'
  | 'different-committer'
  | 'merge-commit'
  | 'unknown-or-bot';

export interface AuthorUncertainty {
  reason: AuthorUncertaintyReason;
  details: string;
}

export interface GitCommitInfo {
  hash: string;
  shortHash: string;
  subject: string;
  authorName: string;
  /** ISO 8601. */
  authorDate: string;
  authorUncertainty?: AuthorUncertainty;
  /** True when reachable from the upstream remote branch, false when local-only/unpushed. */
  remoteSynced?: boolean;
}

export interface GitSelectionCommitInfo extends GitCommitInfo {
  sliceText: string;
}

export type GitLogResult =
  | {
      status: 'ok';
      commits: GitCommitInfo[];
      /** The file on disk differs from the last commit. */
      changedSinceHead: boolean;
      hasMore: boolean;
    }
  | { status: 'not-repo' }
  | { status: 'no-git' };

export type GitSelectionLogResult =
  | {
      status: 'ok';
      commits: GitSelectionCommitInfo[];
      changedSinceHead: boolean;
      hasMore: boolean;
    }
  | { status: 'not-repo' }
  | { status: 'no-git' };

export interface ParsedLogEntry extends GitCommitInfo {
  /** Repo-root-relative path of the file in this commit (changes across renames). */
  pathAtCommit: string;
}

export type CommentOrigin =
  | {
      status: 'committed';
      authorName: string;
      authorDate: string;
      verified: boolean;
      authorUncertainty?: AuthorUncertainty;
    }
  | { status: 'draft'; authorName?: string }
  | { status: 'unavailable' };

const RECORD = '\x1e';
const FIELD = '\x1f';
const LOG_FORMAT = `--format=${RECORD}%H${FIELD}%h${FIELD}%an${FIELD}%ae${FIELD}%aI${FIELD}%cn${FIELD}%ce${FIELD}%P${FIELD}%(trailers:key=Co-authored-by,valueonly)${FIELD}%s${FIELD}%b${FIELD}`;
/** Repo-relative, forward-slash path of `fileAbs`. Git reports the root with long names, so a Windows 8.3 short path
 *  (`C:\Users\JOHNDO~1\...`) must be resolved before it can be made relative. */
function relativeToRoot(root: string, fileAbs: string): string {
  let rel = path.relative(root, fileAbs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    try {
      rel = path.relative(root, fs.realpathSync.native(fileAbs));
    } catch {
      // keep the first answer; git will report the missing path
    }
  }
  return rel.split(path.sep).join('/');
}
const HASH_RE = /^[0-9a-f]{7,40}$/;
const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 20 * 1024 * 1024;
export const PAGE_SIZE = 50;
/** Deepest history the tab pages into (each page re-reads from the newest commit). */
const MAX_COMMITS = 1000;
const COMMENT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,79}$/;
const STANDARD_WEB_UI_COMMITTERS = new Set(['github', 'gitlab', 'azure devops']);
const SQUASHED_COMMIT_RE = /^Squashed commit of the following:/m;

export interface AuthorUncertaintyMeta {
  authorName: string;
  authorEmail: string;
  committerName: string;
  committerEmail: string;
  parents: string[];
  coAuthors: string[];
  body: string;
}

export function detectAuthorUncertainty(meta: AuthorUncertaintyMeta): AuthorUncertainty | undefined {
  const authorName = meta.authorName.trim();
  const authorEmail = meta.authorEmail.trim();
  const committerName = meta.committerName.trim();
  const committerEmail = meta.committerEmail.trim();

  const authorLower = authorName.toLowerCase();
  const authorEmailLower = authorEmail.toLowerCase();
  const committerLower = committerName.toLowerCase();
  const committerEmailLower = committerEmail.toLowerCase();

  const coAuthors = meta.coAuthors
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const nameMatch = line.replace(/\s*<[^>]*>\s*$/, '').trim().toLowerCase();
      const emailMatch = line.match(/<([^>]*)>/)?.[1]?.trim().toLowerCase() ?? '';
      if (authorEmailLower && emailMatch && nameMatch === authorLower && emailMatch === authorEmailLower) {
        return false;
      }
      if (!emailMatch && nameMatch === authorLower) {
        return false;
      }
      return true;
    });

  if (coAuthors.length > 0 || SQUASHED_COMMIT_RE.test(meta.body)) {
    const names = coAuthors.map((c) => c.replace(/\s*<[^>]*>\s*$/, '').trim() || c);
    const details =
      names.length > 0
        ? `Squashed or co-authored commit (${names.join(', ')}).`
        : 'Squashed commit of multiple changes.';
    return { reason: 'squashed-multi-author', details };
  }

  if (meta.parents.length >= 2) {
    return {
      reason: 'merge-commit',
      details: 'This change was introduced while resolving a merge commit.',
    };
  }

  if (
    !authorName ||
    authorLower === 'unknown' ||
    /\[bot\]$/i.test(authorName) ||
    /\[bot\]/i.test(authorEmail)
  ) {
    return {
      reason: 'unknown-or-bot',
      details: 'Author information is unavailable or came from an automated tool.',
    };
  }

  const isWebUiCommitter =
    STANDARD_WEB_UI_COMMITTERS.has(committerLower) || committerEmailLower === 'noreply@github.com';
  if (
    !isWebUiCommitter &&
    committerName &&
    (authorLower !== committerLower || (authorEmailLower && committerEmailLower && authorEmailLower !== committerEmailLower))
  ) {
    return {
      reason: 'different-committer',
      details: `Authored by ${authorName}, committed/merged by ${committerName} — authorship of this specific change may be approximate.`,
    };
  }

  return undefined;
}

function parseLogFields(record: string): {
  commit: GitCommitInfo;
  rest: string;
} | null {
  const fields = record.split(FIELD);
  if (fields.length < 11 || !HASH_RE.test(fields[0])) return null;
  const [
    hash,
    shortHash,
    authorName,
    authorEmail,
    authorDate,
    committerName,
    committerEmail,
    parentsRaw,
    coAuthorsRaw,
    subject,
    body,
    ...restParts
  ] = fields;
  const parents = parentsRaw.trim() ? parentsRaw.trim().split(/\s+/) : [];
  const coAuthors = coAuthorsRaw ? coAuthorsRaw.split(/\r?\n/) : [];
  const authorUncertainty = detectAuthorUncertainty({
    authorName,
    authorEmail,
    committerName,
    committerEmail,
    parents,
    coAuthors,
    body,
  });
  const commit: GitCommitInfo = {
    hash,
    shortHash,
    authorName,
    authorDate,
    subject,
    ...(authorUncertainty ? { authorUncertainty } : {}),
  };
  return { commit, rest: restParts.join(FIELD) };
}

/**
 * Parse `git log --follow --name-only` output in LOG_FORMAT.
 * Merge commits list no file name: they take the path of the next newer commit
 * (or `currentPath` for the newest one).
 */
export function parseGitLog(stdout: string, currentPath: string): ParsedLogEntry[] {
  const entries: ParsedLogEntry[] = [];
  let lastPath = currentPath;
  for (const record of stdout.split(RECORD)) {
    if (!record.trim()) continue;
    const parsed = parseLogFields(record);
    if (!parsed) continue;
    const name = parsed.rest
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    if (name) lastPath = name;
    entries.push({
      ...parsed.commit,
      pathAtCommit: lastPath,
    });
  }
  return entries;
}

export function parseSelectionLog(stdout: string): GitSelectionCommitInfo[] {
  const entries: GitSelectionCommitInfo[] = [];
  for (const record of stdout.split(RECORD)) {
    if (!record.trim()) continue;
    const parsed = parseLogFields(record);
    if (!parsed) continue;
    const sliceLines: string[] = [];
    for (const rawLine of parsed.rest.split(/\r?\n/)) {
      if (rawLine.startsWith('+++ ')) continue;
      if (rawLine.startsWith(' ')) {
        sliceLines.push(rawLine.slice(1));
      } else if (rawLine.startsWith('+')) {
        sliceLines.push(rawLine.slice(1));
      }
    }
    entries.push({
      ...parsed.commit,
      sliceText: sliceLines.join('\n'),
    });
  }
  return entries;
}

export function isValidHash(hash: unknown): hash is string {
  return typeof hash === 'string' && HASH_RE.test(hash);
}

interface RunResult {
  code: number;
  stdout: string;
}

class GitMissingError extends Error {}

function run(gitPath: string, args: string[], cwd: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      gitPath,
      ['-c', 'core.quotePath=false', ...args],
      { cwd, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => {
        if (!err) return resolve({ code: 0, stdout });
        const e = err as NodeJS.ErrnoException & { code?: unknown; killed?: boolean };
        if (e.code === 'ENOENT') return reject(new GitMissingError('Git is not installed.'));
        if (e.killed) return reject(new Error('Git took too long to answer.'));
        if (typeof e.code === 'number') return resolve({ code: e.code, stdout });
        reject(new Error('Git could not be run.'));
      }
    );
  });
}

const DEFAULT_MAX_PATH_CACHE_ENTRIES = 2000;

export interface GitHistoryOptions {
  maxPathCacheEntries?: number;
}

/**
 * History for one file. `fileAbs` must already be checked to be inside the workspace.
 * Keeps, per instance, which path each commit had so `getFileAtCommit` never takes a path from the webview.
 */
export function createGitHistory(getGitPath: () => Promise<string>, opts?: GitHistoryOptions) {
  /** `${fileAbs}\0${hash}` -> repo-relative path at that commit. */
  const pathCache = new Map<string, string>();
  const maxPathCacheEntries =
    typeof opts?.maxPathCacheEntries === 'number' && Number.isFinite(opts.maxPathCacheEntries)
      ? Math.max(1, Math.floor(opts.maxPathCacheEntries))
      : DEFAULT_MAX_PATH_CACHE_ENTRIES;

  function setCachedPath(key: string, value: string): void {
    if (pathCache.has(key)) pathCache.delete(key);
    pathCache.set(key, value);
    while (pathCache.size > maxPathCacheEntries) {
      const oldest = pathCache.keys().next();
      if (oldest.done) break;
      pathCache.delete(oldest.value);
    }
  }

  function getCachedPath(key: string): string | undefined {
    const value = pathCache.get(key);
    if (value === undefined) return undefined;
    pathCache.delete(key);
    pathCache.set(key, value);
    return value;
  }

  async function repoRoot(gitPath: string, fileAbs: string): Promise<string | null> {
    const res = await run(gitPath, ['rev-parse', '--show-toplevel'], path.dirname(fileAbs));
    return res.code === 0 ? res.stdout.trim() : null;
  }

  async function getLog(fileAbs: string, skip = 0, limit = PAGE_SIZE): Promise<GitLogResult> {
    const gitPath = await getGitPath();
    const cwd = path.dirname(fileAbs);
    let root: string | null;
    try {
      root = await repoRoot(gitPath, fileAbs);
    } catch (err) {
      if (err instanceof GitMissingError) return { status: 'no-git' };
      throw err;
    }
    if (!root) return { status: 'not-repo' };

    // `--skip` is applied before `--follow` filters commits, so fetch from the top and slice.
    const safeSkip = Math.min(MAX_COMMITS, Math.max(0, Math.floor(skip)));
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const currentPath = relativeToRoot(root, fileAbs);
    const [log, diff, unpushed] = await Promise.all([
      run(gitPath, ['log', '--follow', LOG_FORMAT, '--name-only', '-n', String(safeSkip + safeLimit + 1), '--', fileAbs], cwd),
      run(gitPath, ['diff', '--quiet', 'HEAD', '--', fileAbs], cwd),
      run(gitPath, ['rev-list', '@{upstream}..HEAD'], cwd),
    ]);
    const hasUpstream = unpushed.code === 0;
    const unpushedHashes = hasUpstream
      ? new Set(unpushed.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
      : null;
    // No commits yet on this branch: git log fails; treat as empty history.
    const entries = log.code === 0 ? parseGitLog(log.stdout, currentPath) : [];
    for (const e of entries) setCachedPath(`${fileAbs}\0${e.hash}`, e.pathAtCommit);
    const page = entries.slice(safeSkip, safeSkip + safeLimit);
    return {
      status: 'ok',
      commits: page.map(({ pathAtCommit: _p, ...c }) => ({
        ...c,
        remoteSynced: hasUpstream ? !unpushedHashes!.has(c.hash) : false,
      })),
      changedSinceHead: diff.code === 1,
      hasMore: entries.length > safeSkip + safeLimit && safeSkip + safeLimit < MAX_COMMITS,
    };
  }

  async function getFileAtCommit(fileAbs: string, hash: string): Promise<string> {
    if (!isValidHash(hash)) throw new Error('Not a valid commit id.');
    const pathAtCommit = getCachedPath(`${fileAbs}\0${hash}`);
    if (!pathAtCommit) throw new Error('This version is not in the loaded history. Reload the History tab.');
    const gitPath = await getGitPath();
    const res = await run(gitPath, ['--no-optional-locks', 'show', `${hash}:${pathAtCommit}`], path.dirname(fileAbs));
    if (res.code !== 0) throw new Error('Could not read this version of the file.');
    return res.stdout;
  }

  async function getSelectionLog(
    fileAbs: string,
    startLine: number,
    endLine: number,
    skip = 0,
    limit = PAGE_SIZE
  ): Promise<GitSelectionLogResult> {
    if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) {
      throw new Error(`Invalid line range: ${startLine}-${endLine}`);
    }
    const gitPath = await getGitPath();
    const cwd = path.dirname(fileAbs);
    let root: string | null;
    try {
      root = await repoRoot(gitPath, fileAbs);
    } catch (err) {
      if (err instanceof GitMissingError) return { status: 'no-git' };
      throw err;
    }
    if (!root) return { status: 'not-repo' };

    const safeSkip = Math.min(MAX_COMMITS, Math.max(0, Math.floor(skip)));
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const currentPath = relativeToRoot(root, fileAbs);
    const log = await run(
      gitPath,
      ['log', '-L', `${startLine},${endLine}:${currentPath}`, LOG_FORMAT, '-n', String(safeSkip + safeLimit + 1)],
      root
    );
    if (log.code !== 0) {
      return { status: 'ok', commits: [], changedSinceHead: true, hasMore: false };
    }
    const entries = parseSelectionLog(log.stdout);
    const page = entries.slice(safeSkip, safeSkip + safeLimit);
    let changedSinceHead = false;
    if (entries.length > 0) {
      const diskText = await fs.promises.readFile(fileAbs, 'utf8');
      const diskLines = diskText.replace(/\r\n/g, '\n').split('\n');
      const currentSlice = diskLines.slice(startLine - 1, endLine).join('\n');
      changedSinceHead = currentSlice !== entries[0].sliceText;
    } else {
      changedSinceHead = true;
    }
    return {
      status: 'ok',
      commits: page,
      changedSinceHead,
      hasMore: entries.length > safeSkip + safeLimit && safeSkip + safeLimit < MAX_COMMITS,
    };
  }

  async function getCommentOrigin(fileAbs: string, commentId: string): Promise<CommentOrigin> {
    if (!COMMENT_ID_RE.test(commentId)) return { status: 'unavailable' };
    const gitPath = await getGitPath();
    const cwd = path.dirname(fileAbs);
    let root: string | null;
    try {
      root = await repoRoot(gitPath, fileAbs);
    } catch (err) {
      if (err instanceof GitMissingError) return { status: 'unavailable' };
      throw err;
    }
    if (!root) return { status: 'unavailable' };

    const format = `${RECORD}%an${FIELD}%ae${FIELD}%aI${FIELD}%cn${FIELD}%ce${FIELD}%P${FIELD}%(trailers:key=Co-authored-by,valueonly)${FIELD}%G?${FIELD}%b`;
    const result = await run(
      gitPath,
      ['log', '--reverse', `--format=${format}`, '-S', `id="${commentId}"`, '--', fileAbs],
      cwd
    );
    const record = result.stdout.split(RECORD).find((entry) => entry.trim());
    if (!record) {
      let authorName: string | undefined;
      try {
        const configured = await run(gitPath, ['config', 'user.name'], cwd);
        authorName = configured.code === 0 ? configured.stdout.trim() || undefined : undefined;
      } catch {
        authorName = undefined;
      }
      return { status: 'draft', ...(authorName ? { authorName } : {}) };
    }
    const [
      authorName,
      authorEmail,
      authorDate,
      committerName,
      committerEmail,
      parentsRaw,
      coAuthorsRaw,
      signature,
      body = '',
    ] = record.split(FIELD);
    const parents = parentsRaw?.trim() ? parentsRaw.trim().split(/\s+/) : [];
    const coAuthors = coAuthorsRaw ? coAuthorsRaw.split(/\r?\n/) : [];
    const authorUncertainty = detectAuthorUncertainty({
      authorName: authorName || '',
      authorEmail: authorEmail || '',
      committerName: committerName || '',
      committerEmail: committerEmail || '',
      parents,
      coAuthors,
      body,
    });
    return {
      status: 'committed',
      authorName: authorName || 'Unknown',
      authorDate: authorDate || '',
      verified: signature?.trim() === 'G',
      ...(authorUncertainty ? { authorUncertainty } : {}),
    };
  }

  return { getLog, getSelectionLog, getFileAtCommit, getOrigin: getCommentOrigin };
}
