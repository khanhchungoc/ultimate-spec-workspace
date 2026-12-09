import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 15_000;
const GIT_MAX_BUFFER = 8 * 1024 * 1024;

export type GitChangeStatus = 'modified' | 'added' | 'deleted' | 'untracked' | 'conflicted';

export interface GitWorkingChange {
  path: string;
  status: GitChangeStatus;
  staged: boolean;
}

const CONFLICT_CODES = new Set(['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']);

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Parses `git status --porcelain=v1 -z -uall` output into workspace-relative change records.
 */
export function parseGitStatusPorcelain(stdout: string, pathPrefix = ''): GitWorkingChange[] {
  if (!stdout) return [];
  const prefix = pathPrefix ? `${normalizeSlashes(pathPrefix).replace(/\/+$/, '')}/` : '';
  const tokens = stdout.split('\0');
  const out: GitWorkingChange[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (!entry || entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const x = xy[0];
    const y = xy[1];
    const rawPath = entry.slice(3);
    if (!rawPath) continue;

    // Rename/copy entries in porcelain v1 -z have a second NUL-terminated token (the original path).
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      i++;
    }

    const rel = prefix + normalizeSlashes(rawPath);
    let status: GitChangeStatus;
    let staged = false;

    if (CONFLICT_CODES.has(xy)) {
      status = 'conflicted';
    } else if (xy === '??') {
      status = 'untracked';
    } else {
      staged = x !== ' ' && x !== '?';
      if (x === 'D' || y === 'D') status = 'deleted';
      else if (x === 'A' || y === 'A') status = 'added';
      else status = 'modified';
    }

    out.push({ path: rel, status, staged });
  }

  return out;
}

async function runGit(gitPath: string, args: string[], cwd: string): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(gitPath, args, {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
      encoding: 'utf8',
      windowsHide: true,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    return {
      code: typeof e.code === 'number' ? e.code : 1,
      stdout: typeof e.stdout === 'string' ? e.stdout : '',
      stderr: typeof e.stderr === 'string' ? e.stderr : (e.message ?? ''),
    };
  }
}

export async function resolveGitRepoRoot(gitPath: string, cwd: string): Promise<string | null> {
  const res = await runGit(gitPath, ['rev-parse', '--show-toplevel'], cwd);
  if (res.code !== 0) return null;
  const top = res.stdout.trim();
  return top || null;
}

export async function getGitWorkingChanges(
  gitPath: string,
  repoRoot: string,
  pathPrefix = ''
): Promise<GitWorkingChange[]> {
  const res = await runGit(gitPath, ['status', '--porcelain=v1', '-z', '-uall'], repoRoot);
  if (res.code !== 0) return [];
  return parseGitStatusPorcelain(res.stdout, pathPrefix);
}

export async function stageCommitAndPush(
  gitPath: string,
  repoRoot: string,
  message: string
): Promise<{ committed: boolean; pushed: boolean; error?: string }> {
  const trimmed = message.trim();
  if (!trimmed) return { committed: false, pushed: false, error: 'Commit message is empty' };

  const addRes = await runGit(gitPath, ['add', '-A'], repoRoot);
  if (addRes.code !== 0) {
    return { committed: false, pushed: false, error: addRes.stderr.trim() || 'git add failed' };
  }

  const commitRes = await runGit(gitPath, ['commit', '-m', trimmed], repoRoot);
  if (commitRes.code !== 0) {
    return {
      committed: false,
      pushed: false,
      error: commitRes.stderr.trim() || commitRes.stdout.trim() || 'git commit failed',
    };
  }

  const pushRes = await runGit(gitPath, ['push'], repoRoot);
  if (pushRes.code !== 0) {
    return {
      committed: true,
      pushed: false,
      error: pushRes.stderr.trim() || pushRes.stdout.trim() || 'git push failed',
    };
  }

  return { committed: true, pushed: true };
}
