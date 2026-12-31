import * as fs from 'node:fs';
import * as path from 'node:path';
import type { RemoteFileLink } from '../../shared/src/adapterTypes.ts';
import { resolveGitRepoRoot, runGit } from './gitStatus.ts';

/** A repository on a known Git host. The names are decoded. */
export interface RemoteRepo {
  service: RemoteFileLink['service'];
  /** GitHub, GitLab, Bitbucket: the path of the repository. Azure DevOps: organization, project, repository. */
  parts: string[];
}

const HOSTS: Record<string, RemoteRepo['service']> = {
  'github.com': 'GitHub',
  'ssh.github.com': 'GitHub',
  'gitlab.com': 'GitLab',
  'altssh.gitlab.com': 'GitLab',
  'bitbucket.org': 'Bitbucket',
  'altssh.bitbucket.org': 'Bitbucket',
};

function decodeUrlPart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Reads an HTTPS or SSH remote address. A user name, password or token in it is dropped: the result holds
 * only the names of the repository. null for any other host or form.
 */
export function parseRemoteUrl(remoteUrl: string): RemoteRepo | null {
  const text = remoteUrl.trim();
  let host: string;
  let pathname: string;
  const scp = /^(?:[^/@:]+@)?([^/:@]+):(?!\/\/)(.+)$/.exec(text);
  if (scp) {
    [, host, pathname] = scp;
  } else {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'ssh:') return null;
    ({ hostname: host, pathname } = url);
  }
  host = host.toLowerCase();
  const parts = pathname.split('/').filter(Boolean).map(decodeUrlPart);
  if (parts.some((p) => p === '.' || p === '..' || p.includes('/'))) return null;

  if (host === 'ssh.dev.azure.com' || host === 'vs-ssh.visualstudio.com') {
    return parts.length === 4 && parts[0] === 'v3' ? { service: 'Azure DevOps', parts: parts.slice(1) } : null;
  }
  const oldOrg = /^([a-z0-9-]+)\.visualstudio\.com$/.exec(host)?.[1];
  if (host === 'dev.azure.com' || oldOrg) {
    const at = parts.indexOf('_git');
    if (at < 0 || at !== parts.length - 2) return null;
    const repo = parts[at + 1];
    const before = parts.slice(0, at).filter((p) => p !== 'DefaultCollection');
    const org = oldOrg ?? before.shift();
    // A project's first repository has the project's name, and then the address may leave the project out.
    return org && before.length <= 1 ? { service: 'Azure DevOps', parts: [org, before[0] ?? repo, repo] } : null;
  }

  const service = Object.hasOwn(HOSTS, host) ? HOSTS[host] : undefined;
  if (!service) return null;
  if (parts.length) parts[parts.length - 1] = parts[parts.length - 1].replace(/\.git$/i, '');
  // Only GitLab has groups inside groups.
  const fits = service === 'GitLab' ? parts.length >= 2 : parts.length === 2;
  return fits && parts.every(Boolean) ? { service, parts } : null;
}

const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

/** The https page of `filePath` (from the repository root, with `/`) on `branch`. */
export function buildRemoteFileUrl(repo: RemoteRepo, branch: string, filePath: string): string {
  const names = repo.parts.map(encodeURIComponent);
  const ref = encodePath(branch);
  const file = encodePath(filePath);
  switch (repo.service) {
    case 'GitHub':
      return `https://github.com/${names.join('/')}/blob/${ref}/${file}`;
    case 'GitLab':
      return `https://gitlab.com/${names.join('/')}/-/blob/${ref}/${file}`;
    case 'Bitbucket':
      return `https://bitbucket.org/${names.join('/')}/src/${ref}/${file}`;
    case 'Azure DevOps': {
      const [org, project, name] = names;
      const query = `path=${encodeURIComponent(`/${filePath}`)}&version=GB${encodeURIComponent(branch)}`;
      return `https://dev.azure.com/${org}/${project}/_git/${name}?${query}`;
    }
  }
}

/**
 * The link to a file on the Git host of its own repository, without network access: "pushed" means that
 * the remote-tracking branch holds the file. `filePath` is a checked absolute path.
 */
export async function getRemoteFileLink(gitPath: string, filePath: string): Promise<RemoteFileLink | null> {
  const file = await fs.promises.realpath(filePath).catch(() => null);
  if (!file) return null;
  const root = await resolveGitRepoRoot(gitPath, path.dirname(file));
  if (!root) return null;
  const relative = path.relative(await fs.promises.realpath(root), file).split(path.sep).join('/');
  const git = async (...args: string[]) => {
    const res = await runGit(gitPath, ['--no-optional-locks', ...args], root);
    return res.code === 0 ? res.stdout.trim() : '';
  };

  const head = await git('symbolic-ref', '-q', 'HEAD');
  if (!head.startsWith('refs/heads/')) return null;
  const local = head.slice('refs/heads/'.length);
  let remote = await git('config', `branch.${local}.remote`);
  let branch = (await git('config', `branch.${local}.merge`)).replace(/^refs\/heads\//, '');
  // No upstream, or an upstream that is a local branch ('.').
  if (!remote || remote === '.' || !branch) {
    const remotes = (await git('remote')).split(/\r?\n/).filter(Boolean);
    remote = remotes.includes('origin') ? 'origin' : remotes[0] ?? '';
    branch = local;
  }
  if (!remote) return null;
  const repo = parseRemoteUrl(await git('remote', 'get-url', remote));
  if (!repo) return null;

  const pushed = await runGit(gitPath, ['cat-file', '-e', `refs/remotes/${remote}/${branch}:${relative}`], root);
  return pushed.code === 0
    ? { service: repo.service, url: buildRemoteFileUrl(repo, branch, relative) }
    : { service: repo.service };
}
