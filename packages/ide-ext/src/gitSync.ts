/**
 * Files that arrive through Git (pull, merge, checkout, rebase, reset) were not written by the
 * author, so they must not show up as changes to review. After such a move, every clean
 * Markdown file Git touched gets its reviewed copy refreshed to what is now on disk.
 * Plain Node only (no `vscode` import) so it can be unit-tested.
 */
import { execFile } from 'child_process';
import { promises as fsp } from 'fs';
import * as path from 'path';
import type { ReviewedCopyStore } from './reviewedCopies';

const TIMEOUT_MS = 15_000;
const MAX_BUFFER = 20 * 1024 * 1024;
const isMarkdown = (p: string) => p.toLowerCase().endsWith('.md');
const COMMIT_HASH_RE = /^[0-9a-f]{7,40}$/i;

export function isValidCommitHash(hash: string): boolean {
  return typeof hash === 'string' && COMMIT_HASH_RE.test(hash);
}

/** `commit`, `commit (amend)`, `commit (initial)`: the author's own work. A merge commit is not. */
export function isLocalCommitReflog(subject: string): boolean {
  return /^commit(?! \(merge\))/.test(subject.trim());
}

/** Paths from `git diff --name-only -z` output. */
export function parseNameList(stdout: string): string[] {
  return stdout.split('\0').filter((p) => p.length > 0);
}

function git(gitPath: string, args: string[], cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      gitPath,
      ['-c', 'core.quotePath=false', ...args],
      { cwd, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => resolve(err ? null : stdout)
    );
  });
}

export interface GitMove {
  gitPath: string;
  repoRoot: string;
  /** HEAD before and after the move. */
  oldHead: string;
  newHead: string;
  store: ReviewedCopyStore;
  /** Store key for an absolute path (null when outside the workspace). */
  keyOf(abs: string): string | null;
}

const lf = (t: string) => t.replace(/\r\n/g, '\n');

/**
 * True when every reflog entry after `oldHead` is something Git brought in (pull, merge, checkout,
 * rebase), none a local commit. False when `oldHead` is not in the log (cannot tell).
 */
async function onlyExternalMoves(gitPath: string, repoRoot: string, oldHead: string): Promise<boolean> {
  const log = await git(gitPath, ['reflog', '-n', '300', '--format=%H%x09%gs', 'HEAD'], repoRoot);
  if (log === null) return false;
  for (const line of log.split('\n')) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    if (line.slice(0, tab) === oldHead) return true;
    if (isLocalCommitReflog(line.slice(tab + 1))) return false;
  }
  return false;
}

/**
 * Refresh the reviewed copies of Markdown files that Git changed between `oldHead` and `newHead`.
 * - Clean files (same as HEAD now): the copy becomes what is on disk.
 * - Files with your uncommitted edits on top: if they were fully reviewed before, the copy becomes
 *   the new commit's text, so only your own edits stay in the list.
 * Does nothing when a local commit is among the moves (the author wrote those and still reviews them).
 * Returns the keys that were updated (for the tabs to refresh).
 */
export async function rebaselineAfterGitMove(move: GitMove): Promise<string[]> {
  const { gitPath, repoRoot, oldHead, newHead, store, keyOf } = move;
  if (!isValidCommitHash(oldHead) || !isValidCommitHash(newHead)) return [];
  if (!(await onlyExternalMoves(gitPath, repoRoot, oldHead))) return [];
  const [moved, dirty] = await Promise.all([
    git(gitPath, ['diff', '--name-only', '--no-renames', '-z', oldHead, newHead, '--'], repoRoot),
    git(gitPath, ['diff', '--name-only', '--no-renames', '-z', 'HEAD', '--'], repoRoot),
  ]);
  if (moved === null || dirty === null) return [];
  const dirtySet = new Set(parseNameList(dirty));
  const updated: string[] = [];
  const toSet: Array<{ key: string; text: string }> = [];
  const toDelete: string[] = [];
  for (const rel of parseNameList(moved)) {
    if (!isMarkdown(rel)) continue;
    const abs = path.join(repoRoot, rel);
    const key = keyOf(abs);
    if (!key) continue;
    if (dirtySet.has(rel)) {
      const [copy, before, after] = await Promise.all([
        store.get(key),
        git(gitPath, ['show', `${oldHead}:${rel}`], repoRoot),
        git(gitPath, ['show', `${newHead}:${rel}`], repoRoot),
      ]);
      if (copy === null || before === null || after === null || lf(copy) !== lf(before)) continue;
      toSet.push({ key, text: after });
      updated.push(key);
      continue;
    }
    let text: string | null;
    try {
      text = await fsp.readFile(abs, 'utf8');
    } catch {
      text = null; // removed by the move
    }
    if (text === null) toDelete.push(key);
    else toSet.push({ key, text });
    updated.push(key);
  }
  if (toSet.length) await store.setMany(toSet);
  if (toDelete.length) await store.deleteMany(toDelete);
  return updated;
}
