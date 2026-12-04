/**
 * Read-only Git history for one file (Version History tab).
 * Runs the `git` program directly (no shell) so history follows renames (`--follow`).
 * Plain Node only (no `vscode` import) so it can be unit-tested.
 */
import { execFile } from 'child_process';
import * as path from 'path';

export interface GitCommitInfo {
  hash: string;
  shortHash: string;
  subject: string;
  authorName: string;
  /** ISO 8601. */
  authorDate: string;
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

export interface ParsedLogEntry extends GitCommitInfo {
  /** Repo-root-relative path of the file in this commit (changes across renames). */
  pathAtCommit: string;
}

export type CommentOrigin =
  | { status: 'committed'; authorName: string; authorDate: string; verified: boolean }
  | { status: 'draft'; authorName?: string }
  | { status: 'unavailable' };

const RECORD = '\x1e';
const FIELD = '\x1f';
const LOG_FORMAT = `--format=${RECORD}%H${FIELD}%h${FIELD}%an${FIELD}%aI${FIELD}%s`;
const HASH_RE = /^[0-9a-f]{7,40}$/;
const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 20 * 1024 * 1024;
export const PAGE_SIZE = 50;
/** Deepest history the tab pages into (each page re-reads from the newest commit). */
const MAX_COMMITS = 1000;
const COMMENT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,79}$/;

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
    const [header, ...rest] = record.split('\n');
    const fields = header.split(FIELD);
    if (fields.length < 5 || !HASH_RE.test(fields[0])) continue;
    const [hash, shortHash, authorName, authorDate, ...subjectParts] = fields;
    const name = rest.map((l) => l.trim()).find((l) => l.length > 0);
    if (name) lastPath = name;
    entries.push({
      hash,
      shortHash,
      authorName,
      authorDate,
      subject: subjectParts.join(FIELD),
      pathAtCommit: lastPath,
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

/**
 * History for one file. `fileAbs` must already be checked to be inside the workspace.
 * Keeps, per instance, which path each commit had so `getFileAtCommit` never takes a path from the webview.
 */
export function createGitHistory(getGitPath: () => Promise<string>) {
  /** `${fileAbs}\0${hash}` -> repo-relative path at that commit. */
  const pathCache = new Map<string, string>();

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
    const currentPath = path.relative(root, fileAbs).split(path.sep).join('/');
    const [log, diff] = await Promise.all([
      run(gitPath, ['log', '--follow', LOG_FORMAT, '--name-only', '-n', String(safeSkip + safeLimit + 1), '--', fileAbs], cwd),
      run(gitPath, ['diff', '--quiet', 'HEAD', '--', fileAbs], cwd),
    ]);
    // No commits yet on this branch: git log fails; treat as empty history.
    const entries = log.code === 0 ? parseGitLog(log.stdout, currentPath) : [];
    for (const e of entries) pathCache.set(`${fileAbs}\0${e.hash}`, e.pathAtCommit);
    const page = entries.slice(safeSkip, safeSkip + safeLimit);
    return {
      status: 'ok',
      commits: page.map(({ pathAtCommit: _p, ...c }) => c),
      changedSinceHead: diff.code === 1,
      hasMore: entries.length > safeSkip + safeLimit && safeSkip + safeLimit < MAX_COMMITS,
    };
  }

  async function getFileAtCommit(fileAbs: string, hash: string): Promise<string> {
    if (!isValidHash(hash)) throw new Error('Not a valid commit id.');
    const pathAtCommit = pathCache.get(`${fileAbs}\0${hash}`);
    if (!pathAtCommit) throw new Error('This version is not in the loaded history. Reload the History tab.');
    const gitPath = await getGitPath();
    const res = await run(gitPath, ['show', `${hash}:${pathAtCommit}`], path.dirname(fileAbs));
    if (res.code !== 0) throw new Error('Could not read this version of the file.');
    return res.stdout;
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

    const format = `${RECORD}%an${FIELD}%aI${FIELD}%G?`;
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
    const [authorName, authorDate, signature] = record.trim().split(FIELD);
    return {
      status: 'committed',
      authorName: authorName || 'Unknown',
      authorDate: authorDate || '',
      verified: signature === 'G',
    };
  }

  return { getLog, getFileAtCommit, getOrigin: getCommentOrigin };
}
