import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 15_000;
const GIT_MAX_BUFFER = 8 * 1024 * 1024;

export type GitChangeStatus = 'modified' | 'added' | 'deleted' | 'untracked' | 'conflicted';

export interface GitWorkingChange {
  path: string;
  status: GitChangeStatus;
  staged: boolean;
  repoRoot?: string;
  repoName?: string;
}

const CONFLICT_CODES = new Set(['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']);

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function realpathOrResolve(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/** Path of `workspaceRoot` inside `repoRoot` ('' = the same folder), or null when it is outside. */
function pathInRepo(repoRoot: string, workspaceRoot: string): string | null {
  const sub = normalizeSlashes(path.relative(realpathOrResolve(repoRoot), realpathOrResolve(workspaceRoot)));
  if (sub === '..' || sub.startsWith('../') || path.isAbsolute(sub)) return null;
  return sub.replace(/\/+$/, '');
}

/**
 * The parts of `repoRoot` the user has open, as repository-relative folders ([''] = all of it).
 * Discard and commit must stay inside these: the repository can be larger than the open folder.
 */
export function openRepoScopes(
  targets: readonly { repoRoot: string; workspaceRoot: string }[],
  repoRoot: string
): string[] {
  const root = realpathOrResolve(repoRoot);
  const scopes = new Set<string>();
  for (const t of targets) {
    if (path.relative(root, realpathOrResolve(t.repoRoot)) !== '') continue;
    const sub = pathInRepo(t.repoRoot, t.workspaceRoot);
    if (sub !== null) scopes.add(sub);
  }
  return scopes.has('') ? [''] : [...scopes];
}

function isInScopes(relPath: string, scopes: readonly string[]): boolean {
  return scopes.some((s) => s === '' || relPath === s || relPath.startsWith(`${s}/`));
}

/**
 * Rebase changes returned by `git status` (which are relative to `repoRoot`) so they are
 * relative to `workspaceRoot`, dropping entries outside `workspaceRoot` and prepending
 * `pathPrefix` (for multi-root workspaces or child repos).
 */
export function mapRepoChangesToWorkspaceRoot(
  changes: readonly GitWorkingChange[],
  repoRoot: string,
  workspaceRoot: string,
  pathPrefix = ''
): GitWorkingChange[] {
  if (changes.length === 0) return [];
  const subPath = pathInRepo(repoRoot, workspaceRoot);
  if (subPath === null) return [];

  const prefix = pathPrefix ? `${normalizeSlashes(pathPrefix).replace(/\/+$/, '')}/` : '';
  const out: GitWorkingChange[] = [];
  for (const c of changes) {
    let rel = normalizeSlashes(c.path);
    if (subPath) {
      if (rel !== subPath && !rel.startsWith(`${subPath}/`)) continue;
      rel = rel === subPath ? '' : rel.slice(subPath.length + 1);
      if (!rel) continue;
    }
    out.push({ ...c, path: prefix + rel });
  }
  return out;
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
  const res = await runGit(gitPath, ['--no-optional-locks', 'rev-parse', '--show-toplevel'], cwd);
  if (res.code !== 0) return null;
  const top = res.stdout.trim();
  return top || null;
}

export async function hasGitRemote(gitPath: string, repoRoot: string): Promise<boolean> {
  const res = await runGit(gitPath, ['--no-optional-locks', 'remote'], repoRoot);
  return res.code === 0 && res.stdout.trim().length > 0;
}

export async function getGitIdentity(gitPath: string, cwd: string): Promise<{ name: string; email: string }> {
  const [nameRes, emailRes] = await Promise.all([
    runGit(gitPath, ['--no-optional-locks', 'config', 'user.name'], cwd),
    runGit(gitPath, ['--no-optional-locks', 'config', 'user.email'], cwd),
  ]);
  return {
    name: nameRes.code === 0 ? nameRes.stdout.trim() : '',
    email: emailRes.code === 0 ? emailRes.stdout.trim() : '',
  };
}

export async function setGitIdentity(
  gitPath: string,
  cwd: string,
  name: string,
  email: string,
  global = true
): Promise<void> {
  const scope = global ? ['--global'] : [];
  await runGit(gitPath, ['config', ...scope, 'user.name', name.trim()], cwd);
  await runGit(gitPath, ['config', ...scope, 'user.email', email.trim()], cwd);
}

export async function ensureGitIgnoreEntry(repoRoot: string, entry: string): Promise<void> {
  const gitignorePath = path.join(repoRoot, '.gitignore');
  let existing = '';
  try {
    existing = await fs.promises.readFile(gitignorePath, 'utf8');
  } catch {
    existing = '';
  }
  const lines = existing.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(entry.trim())) return;
  const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
  await fs.promises.writeFile(gitignorePath, `${existing}${prefix}${entry.trim()}\n`, 'utf8');
}

export async function initGitRepo(gitPath: string, folderPath: string): Promise<{ ok: boolean; error?: string }> {
  const initRes = await runGit(gitPath, ['init'], folderPath);
  if (initRes.code !== 0) {
    return { ok: false, error: initRes.stderr.trim() || 'git init failed' };
  }
  await ensureGitIgnoreEntry(folderPath, '.spec-review/');
  await runGit(gitPath, ['add', '-A'], folderPath);
  const commitRes = await runGit(gitPath, ['commit', '--allow-empty', '-m', 'Initial version'], folderPath);
  if (commitRes.code !== 0) {
    return { ok: false, error: commitRes.stderr.trim() || 'Initial commit failed' };
  }
  return { ok: true };
}

export async function getGitWorkingChanges(
  gitPath: string,
  repoRoot: string,
  pathPrefix = '',
  scopes: readonly string[] = ['']
): Promise<GitWorkingChange[]> {
  const res = await runGit(gitPath, ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '-uall'], repoRoot);
  if (res.code !== 0) return [];
  const changes = parseGitStatusPorcelain(res.stdout).filter((c) => isInScopes(c.path, scopes));
  const prefix = pathPrefix ? `${normalizeSlashes(pathPrefix).replace(/\/+$/, '')}/` : '';
  return prefix ? changes.map((c) => ({ ...c, path: prefix + c.path })) : changes;
}

export async function stageCommitAndPush(
  gitPath: string,
  repoRoot: string,
  message: string,
  opts?: { push?: boolean; scopes?: readonly string[] }
): Promise<{ committed: boolean; pushed: boolean; noRemote?: boolean; error?: string }> {
  const trimmed = message.trim();
  if (!trimmed) return { committed: false, pushed: false, error: 'Commit message is empty' };

  // Only folders with changes: Git rejects a commit path that matches nothing.
  let pathArgs: string[] = [];
  const scopes = opts?.scopes ?? [''];
  if (!scopes.includes('')) {
    const changes = await getGitWorkingChanges(gitPath, repoRoot, '', scopes);
    const changed = scopes.filter((s) => changes.some((c) => isInScopes(c.path, [s])));
    if (changed.length === 0) return { committed: false, pushed: false, error: 'No changes to commit' };
    pathArgs = ['--', ...changed];
  }

  const addRes = await runGit(gitPath, ['--literal-pathspecs', 'add', '-A', ...pathArgs], repoRoot);
  if (addRes.code !== 0) {
    return { committed: false, pushed: false, error: addRes.stderr.trim() || 'git add failed' };
  }

  const commitRes = await runGit(gitPath, ['--literal-pathspecs', 'commit', '-m', trimmed, ...pathArgs], repoRoot);
  if (commitRes.code !== 0) {
    return {
      committed: false,
      pushed: false,
      error: commitRes.stderr.trim() || commitRes.stdout.trim() || 'git commit failed',
    };
  }

  if (opts?.push === false) {
    return { committed: true, pushed: false, noRemote: true };
  }

  let pushArgs = ['push'];
  const upstreamRes = await runGit(
    gitPath,
    ['--no-optional-locks', 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
    repoRoot
  );
  if (upstreamRes.code !== 0) {
    const branchRes = await runGit(gitPath, ['--no-optional-locks', 'symbolic-ref', '--short', 'HEAD'], repoRoot);
    if (branchRes.code === 0 && branchRes.stdout.trim()) {
      const remotesRes = await runGit(gitPath, ['--no-optional-locks', 'remote'], repoRoot);
      const remotes = remotesRes.code === 0
        ? remotesRes.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        : [];
      const remote = remotes.includes('origin') ? 'origin' : remotes[0];
      if (remote) {
        pushArgs = ['push', '-u', remote, 'HEAD'];
      }
    }
  }

  const pushRes = await runGit(gitPath, pushArgs, repoRoot);
  if (pushRes.code !== 0) {
    return {
      committed: true,
      pushed: false,
      error: pushRes.stderr.trim() || pushRes.stdout.trim() || 'git push failed',
    };
  }

  return { committed: true, pushed: true };
}

export async function discardGitChanges(
  gitPath: string,
  repoRoot: string,
  repoRelPath = ''
): Promise<{ discarded: boolean; error?: string }> {
  const cleanRel = normalizeSlashes(repoRelPath).replace(/\/+$/, '');
  const pathArgs = cleanRel && cleanRel !== '.' ? ['--', cleanRel] : [];
  const headRes = await runGit(gitPath, ['--no-optional-locks', 'rev-parse', '--verify', 'HEAD'], repoRoot);
  const hasHead = headRes.code === 0;

  if (hasHead) {
    const resetRes = await runGit(gitPath, ['--literal-pathspecs', 'reset', '-q', 'HEAD', ...pathArgs], repoRoot);
    if (resetRes.code !== 0) {
      return { discarded: false, error: resetRes.stderr.trim() || 'git reset failed' };
    }
    const trackedRes = await runGit(gitPath, ['--no-optional-locks', '--literal-pathspecs', 'ls-files', '-z', ...pathArgs], repoRoot);
    if (trackedRes.code === 0 && trackedRes.stdout.length > 0) {
      const checkoutRes = await runGit(gitPath, ['--literal-pathspecs', 'checkout', '-f', 'HEAD', ...(pathArgs.length ? pathArgs : ['--', '.'])], repoRoot);
      if (checkoutRes.code !== 0) {
        return { discarded: false, error: checkoutRes.stderr.trim() || 'git checkout failed' };
      }
    }
  } else {
    await runGit(gitPath, ['--literal-pathspecs', 'rm', '-rf', '--cached', '--ignore-unmatch', ...(pathArgs.length ? pathArgs : ['--', '.'])], repoRoot);
  }

  const cleanRes = await runGit(gitPath, ['--literal-pathspecs', 'clean', '-fd', ...(pathArgs.length ? pathArgs : [])], repoRoot);
  if (cleanRes.code !== 0) {
    return { discarded: false, error: cleanRes.stderr.trim() || 'git clean failed' };
  }

  return { discarded: true };
}

export function suggestCommitMessage(changes: readonly GitWorkingChange[]): string {
  if (changes.length === 0) return 'Update specs';
  const baseName = (p: string): string => path.posix.basename(normalizeSlashes(p)) || p;
  const allAdded = changes.every((c) => c.status === 'added' || c.status === 'untracked');
  const allDeleted = changes.every((c) => c.status === 'deleted');
  const verb = allAdded ? 'Add' : allDeleted ? 'Remove' : 'Update';

  if (changes.length === 1) {
    return `${verb} ${baseName(changes[0].path)}`;
  }
  if (changes.length === 2) {
    return `${verb} ${baseName(changes[0].path)} and ${baseName(changes[1].path)}`;
  }
  return `${verb} ${baseName(changes[0].path)}, ${baseName(changes[1].path)} (+${changes.length - 2} more)`;
}

