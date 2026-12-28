import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  formatAdoCommentBody,
  formatJiraCommentBody,
  type RemoteCliActionResult,
  type RemoteCliErrorCode,
  type RemoteCliStatus,
  type RemoteCommentItem,
  type RemoteCommentsFetchResult,
  type RemoteTicketRef,
  type RemoteTrackerPlatform,
} from '../../shared/src/remoteComments.ts';

const execFileAsync = promisify(execFile);

const CLI_TIMEOUT_MS = 20_000;
const CLI_MAX_BUFFER = 5 * 1024 * 1024;
const DEFAULT_CACHE_TTL_MS = 60_000;

const ADO_ID_RE = /^\d+$/;
const JIRA_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
const BARE_HOSTNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/;
const CONTROL_CHARS_RE = /[\r\n\0]/;

export interface CliExecResult {
  code: number;
  stdout: string;
  stderr: string;
  errnoCode?: string;
  killed?: boolean;
  signal?: string | null;
}

export type CliExecFn = (
  command: string,
  args: readonly string[],
  options?: { timeoutMs?: number; maxBuffer?: number }
) => Promise<CliExecResult>;

export interface RemoteCommentsCliDeps {
  exec?: CliExecFn;
  now?: () => number;
  ttlMs?: number;
  platform?: NodeJS.Platform;
}

export interface RemoteCommentsCli {
  checkStatus(platform: RemoteTrackerPlatform): Promise<RemoteCliStatus>;
  fetchComments(ticket: RemoteTicketRef, options?: { forceRefresh?: boolean }): Promise<RemoteCommentsFetchResult>;
  clearCache(platform?: RemoteTrackerPlatform): void;
  logout(platform: RemoteTrackerPlatform): Promise<RemoteCliActionResult>;
}

interface CacheEntry {
  cachedAt: number;
  fetchedAt: string;
  comments: RemoteCommentItem[];
}

interface ClassifiedError {
  code: RemoteCliErrorCode;
  message: string;
}

export function extractNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function validateHttpUrl(rawUrl: string, label: string): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || /\s/.test(trimmed)) {
    return { ok: false, message: `Invalid ${label}. Must be an http or https URL.` };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: `Invalid ${label}. Must be an http or https URL.` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, message: `Invalid ${label}. Only http and https URLs are allowed.` };
  }
  return { ok: true, value: trimmed };
}

function validateJiraSite(rawSite: string): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = rawSite.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || /\s/.test(trimmed) || trimmed.startsWith('-')) {
    return { ok: false, message: 'Invalid Jira site. Must be an http/https URL or hostname.' };
  }
  if (trimmed.includes(':') || trimmed.includes('/')) {
    return validateHttpUrl(trimmed, 'Jira site URL');
  }
  if (!BARE_HOSTNAME_RE.test(trimmed)) {
    return { ok: false, message: 'Invalid Jira site. Must be an http/https URL or hostname.' };
  }
  return { ok: true, value: trimmed };
}

export function validateRemoteTicket(
  ticket: RemoteTicketRef
): { ok: true; ticket: RemoteTicketRef } | { ok: false; message: string } {
  if (ticket.platform !== 'ado' && ticket.platform !== 'jira') {
    return { ok: false, message: 'Unsupported remote tracker platform.' };
  }
  const id = typeof ticket.id === 'string' ? ticket.id.trim() : '';
  if (ticket.url !== undefined && ticket.url !== '') {
    const urlCheck = validateHttpUrl(ticket.url, 'ticket URL');
    if (!urlCheck.ok) return urlCheck;
  }

  if (ticket.platform === 'ado') {
    if (!ADO_ID_RE.test(id)) {
      return { ok: false, message: 'Invalid Azure DevOps work item ID. Expected digits only.' };
    }
    let orgUrl: string | undefined;
    if (ticket.orgUrl !== undefined && ticket.orgUrl !== '') {
      const orgCheck = validateHttpUrl(ticket.orgUrl, 'Azure DevOps organization URL');
      if (!orgCheck.ok) return orgCheck;
      orgUrl = orgCheck.value;
    }
    let project: string | undefined;
    if (ticket.project !== undefined && ticket.project !== '') {
      if (CONTROL_CHARS_RE.test(ticket.project) || ticket.project.trim().length === 0) {
        return { ok: false, message: 'Invalid Azure DevOps project name.' };
      }
      project = ticket.project.trim();
    }
    return { ok: true, ticket: { ...ticket, id, orgUrl, project } };
  }

  if (!JIRA_KEY_RE.test(id)) {
    return { ok: false, message: 'Invalid Jira issue key. Expected format like PROJ-123.' };
  }
  let site: string | undefined;
  if (ticket.site !== undefined && ticket.site !== '') {
    const siteCheck = validateJiraSite(ticket.site);
    if (!siteCheck.ok) return siteCheck;
    site = siteCheck.value;
  }
  return { ok: true, ticket: { ...ticket, id, site } };
}

export function buildWindowsCmdLine(command: string, args: readonly string[]): string {
  const quoteToken = (token: string): string => {
    if (CONTROL_CHARS_RE.test(token)) throw new Error('Invalid control character in CLI argument.');
    return `"${token.replace(/"/g, '""').replace(/%/g, '%%')}"`;
  };
  const inner = [quoteToken(command), ...args.map(quoteToken)].join(' ');
  // cmd.exe /d /s /c strips one outer pair of quotes, preserving inner quotes around paths with spaces.
  return `"${inner}"`;
}

export function findWindowsCliPath(
  command: 'az' | 'twg',
  env: Record<string, string | undefined> = process.env,
  fileExists: (p: string) => boolean = existsSync
): string | null {
  const candidates: string[] = [];
  if (command === 'az') {
    const roots = [
      env.ProgramFiles,
      env['ProgramFiles(x86)'],
      env.LOCALAPPDATA ? `${env.LOCALAPPDATA}\\Programs` : undefined,
      'C:\\Program Files',
      'C:\\Program Files (x86)',
    ];
    for (const root of roots) {
      if (root) candidates.push(`${root.replace(/[\\/]+$/, '')}\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd`);
    }
  } else {
    if (env.LOCALAPPDATA) candidates.push(`${env.LOCALAPPDATA.replace(/[\\/]+$/, '')}\\twg\\twg.exe`);
    if (env.USERPROFILE) {
      const home = env.USERPROFILE.replace(/[\\/]+$/, '');
      candidates.push(`${home}\\.local\\bin\\twg.exe`, `${home}\\.twg\\bin\\twg.exe`);
    }
  }
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (fileExists(candidate)) return candidate;
  }
  return null;
}

function normalizeCliExecError(err: unknown): CliExecResult {
  const e = err as {
    code?: number | string;
    stdout?: string;
    stderr?: string;
    message?: string;
    killed?: boolean;
    signal?: string | null;
  };
  const errnoCode = typeof e?.code === 'string' ? e.code : undefined;
  const stderr = typeof e?.stderr === 'string' && e.stderr.length > 0
    ? e.stderr
    : typeof e?.message === 'string' ? e.message : '';
  return {
    code: typeof e?.code === 'number' ? e.code : 1,
    stdout: typeof e?.stdout === 'string' ? e.stdout : '',
    stderr,
    ...(errnoCode ? { errnoCode } : {}),
    ...(e?.killed !== undefined ? { killed: e.killed } : {}),
    ...(e?.signal !== undefined ? { signal: e.signal } : {}),
  };
}

export function defaultRemoteCliExec(platform: NodeJS.Platform): CliExecFn {
  return async (command, args, options) => {
    const execOpts = {
      windowsHide: true,
      timeout: options?.timeoutMs ?? CLI_TIMEOUT_MS,
      maxBuffer: options?.maxBuffer ?? CLI_MAX_BUFFER,
      encoding: 'utf8' as const,
    };
    if (platform === 'win32' && command === 'az') {
      const comspec = process.env.ComSpec || 'cmd.exe';
      const azTarget = findWindowsCliPath('az') ?? 'az.cmd';
      try {
        const { stdout, stderr } = await execFileAsync(
          comspec,
          ['/d', '/s', '/c', buildWindowsCmdLine(azTarget, args)],
          { ...execOpts, windowsVerbatimArguments: true }
        );
        return { code: 0, stdout, stderr };
      } catch (shellErr) {
        return normalizeCliExecError(shellErr);
      }
    }
    try {
      const { stdout, stderr } = await execFileAsync(command, [...args], execOpts);
      return { code: 0, stdout, stderr };
    } catch (err) {
      const normalized = normalizeCliExecError(err);
      if (platform === 'win32' && command === 'twg' && normalized.errnoCode === 'ENOENT') {
        const twgPath = findWindowsCliPath('twg');
        if (twgPath) {
          try {
            const { stdout, stderr } = await execFileAsync(twgPath, [...args], execOpts);
            return { code: 0, stdout, stderr };
          } catch (retryErr) {
            return normalizeCliExecError(retryErr);
          }
        }
      }
      return normalized;
    }
  };
}

export function parseJsonSafely(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown };
  } catch {
    return { ok: false };
  }
}

export function classifyRemoteCliError(platform: RemoteTrackerPlatform, res: CliExecResult): ClassifiedError {
  const combined = `${res.stderr}\n${res.stdout}`.trim();
  const cliName = platform === 'ado' ? 'Azure CLI (az)' : 'Atlassian CLI (twg)';

  if (
    res.errnoCode === 'ENOENT' ||
    /\bcommand not found\b|is not recognized as an internal or external command|spawn .* ENOENT/i.test(combined)
  ) {
    return { code: 'cli_missing', message: `${cliName} is not installed.` };
  }

  if (
    res.killed === true ||
    res.signal === 'SIGTERM' ||
    res.signal === 'SIGKILL' ||
    res.errnoCode === 'ETIMEDOUT' ||
    /\btimed out\b|\btimeout\b/i.test(combined)
  ) {
    return { code: 'timeout', message: `${cliName} timed out. Check your network and try again.` };
  }

  if (
    platform === 'ado' &&
    /azure-devops.*not installed|no extension found|extension.*azure-devops.*not|az extension add --name azure-devops/i.test(combined)
  ) {
    return { code: 'ado_extension_missing', message: 'Azure DevOps CLI extension is not installed.' };
  }

  if (
    /not logged in|please run ['"]?az login|run ['"]?twg login|\baz login\b|\btwg login\b|unauthenticated|authentication required|invalid.*token|token.*expired|expired.*token|unauthorized|http 401|\b401\b|aadsts|no active profile|login required/i.test(
      combined
    )
  ) {
    return {
      code: 'not_authenticated',
      message: platform === 'ado' ? 'Sign in to Azure CLI (az login).' : 'Sign in to Atlassian CLI (twg login).',
    };
  }

  if (
    /permission denied|access denied|forbidden|insufficient.*permission|not authorized|http 403|\b403\b|tf401027|does not have.*permission/i.test(
      combined
    )
  ) {
    return { code: 'permission_denied', message: 'You do not have permission to view comments for this ticket.' };
  }

  if (
    /not found|does not exist|could not be found|no work item|issue does not exist|http 404|\b404\b|tf401232|vs402335/i.test(
      combined
    )
  ) {
    return { code: 'not_found', message: platform === 'ado' ? 'Work item not found.' : 'Jira issue not found.' };
  }

  const firstLine = combined.split(/\r?\n/).find((line) => line.trim().length > 0)?.trim();
  return { code: 'unknown', message: firstLine || `${cliName} command failed.` };
}

function extractAdoAccount(parsed: unknown): string | undefined {
  if (!parsed || typeof parsed !== 'object') return undefined;
  const record = parsed as Record<string, unknown>;
  const user = record.user as Record<string, unknown> | undefined;
  return extractNonEmptyString(user?.name) ?? extractNonEmptyString(record.name);
}

function extractJiraDoctorState(rawStdout: string): { authenticated: boolean; account?: string } {
  const parsedRes = parseJsonSafely(rawStdout);
  if (!parsedRes.ok || !parsedRes.value || typeof parsedRes.value !== 'object') return { authenticated: true };

  const obj = parsedRes.value as Record<string, unknown>;
  const authObj = (obj.auth && typeof obj.auth === 'object' ? obj.auth : undefined) as Record<string, unknown> | undefined;
  const userObj = (obj.user && typeof obj.user === 'object' ? obj.user : undefined) as Record<string, unknown> | undefined;
  const profileObj = (obj.profile && typeof obj.profile === 'object' ? obj.profile : undefined) as Record<string, unknown> | undefined;
  const statusText = (extractNonEmptyString(obj.status) ?? extractNonEmptyString(authObj?.status) ?? '').toLowerCase();

  const checks = Array.isArray(obj.checks) ? obj.checks : [];
  const authCheckFailed = checks.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const item = entry as Record<string, unknown>;
    const name = `${item.name ?? ''} ${item.id ?? ''} ${item.category ?? ''}`.toLowerCase();
    if (!name.includes('auth') && !name.includes('login') && !name.includes('token')) return false;
    const st = String(item.status ?? '').toLowerCase();
    return (
      item.ok === false ||
      item.passed === false ||
      item.authenticated === false ||
      ['fail', 'failed', 'error', 'unauthenticated'].includes(st)
    );
  });

  if (
    obj.authenticated === false ||
    obj.loggedIn === false ||
    obj.valid === false ||
    obj.ok === false ||
    authObj?.authenticated === false ||
    authObj?.loggedIn === false ||
    ['unauthenticated', 'expired', 'logged_out', 'not_authenticated', 'fail', 'failed', 'error'].includes(statusText) ||
    authCheckFailed
  ) {
    return { authenticated: false };
  }

  const account =
    extractNonEmptyString(obj.account) ??
    extractNonEmptyString(obj.email) ??
    extractNonEmptyString(authObj?.account) ??
    extractNonEmptyString(authObj?.email) ??
    extractNonEmptyString(userObj?.email) ??
    extractNonEmptyString(userObj?.displayName) ??
    extractNonEmptyString(userObj?.name) ??
    extractNonEmptyString(profileObj?.email) ??
    extractNonEmptyString(profileObj?.name) ??
    extractNonEmptyString(profileObj?.account);
  return { authenticated: true, ...(account ? { account } : {}) };
}

function extractJiraProfileListState(rawStdout: string): { authenticated: boolean; account?: string } {
  const parsedRes = parseJsonSafely(rawStdout);
  if (!parsedRes.ok) return { authenticated: false };
  const val = parsedRes.value;
  let list: unknown[] = [];
  if (Array.isArray(val)) list = val;
  else if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.profiles)) list = obj.profiles;
    else if (Array.isArray(obj.data)) list = obj.data;
  }

  const profiles = list.filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'));
  if (profiles.length === 0) return { authenticated: false };

  const active = profiles.find((p) => p.active === true || p.isDefault === true || p.current === true) ?? profiles[0];
  const st = String(active.status ?? '').toLowerCase();
  if (active.authenticated === false || active.expired === true || ['expired', 'unauthenticated', 'logged_out'].includes(st)) {
    return { authenticated: false };
  }

  const account =
    extractNonEmptyString(active.email) ??
    extractNonEmptyString(active.account) ??
    extractNonEmptyString(active.user) ??
    extractNonEmptyString(active.name) ??
    extractNonEmptyString(active.site);
  return { authenticated: true, ...(account ? { account } : {}) };
}

function parseAdoComments(rawStdout: string): RemoteCommentItem[] | null {
  const parsedRes = parseJsonSafely(rawStdout);
  if (!parsedRes.ok) return null;

  const val = parsedRes.value;
  let list: unknown[] | null = null;
  if (Array.isArray(val)) list = val;
  else if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.comments)) list = obj.comments;
    else if (Array.isArray(obj.value)) list = obj.value;
  }
  if (!list) return null;

  return list.map((entry, idx) => {
    const c = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const createdBy = (c.createdBy && typeof c.createdBy === 'object' ? c.createdBy : undefined) as Record<string, unknown> | undefined;
    const modifiedBy = (c.modifiedBy && typeof c.modifiedBy === 'object' ? c.modifiedBy : undefined) as Record<string, unknown> | undefined;
    const rawBody = extractNonEmptyString(c.renderedText) ?? (typeof c.text === 'string' ? c.text : '') ?? '';
    const formatted = formatAdoCommentBody(rawBody);
    const updatedAt = extractNonEmptyString(c.modifiedDate);
    const commentUrl = extractNonEmptyString(c.url);
    const authorId = extractNonEmptyString(createdBy?.id);
    return {
      id: String(c.id ?? c.commentId ?? idx),
      author:
        extractNonEmptyString(createdBy?.displayName) ??
        extractNonEmptyString(createdBy?.uniqueName) ??
        extractNonEmptyString(modifiedBy?.displayName) ??
        'Unknown',
      ...(authorId ? { authorId } : {}),
      createdAt: typeof c.createdDate === 'string' ? c.createdDate : '',
      ...(updatedAt ? { updatedAt } : {}),
      ...(commentUrl ? { url: commentUrl } : {}),
      bodyHtml: formatted.bodyHtml,
      bodyText: formatted.bodyText,
      ...(formatted.images?.length ? { images: formatted.images } : {}),
    };
  });
}

function extractJiraCommentArray(val: unknown): unknown[] | null {
  if (Array.isArray(val)) return val;
  if (!val || typeof val !== 'object') return null;
  const obj = val as Record<string, unknown>;
  if (Array.isArray(obj.comments)) return obj.comments;
  if (Array.isArray(obj.data)) return obj.data;
  if (obj.data && typeof obj.data === 'object') {
    const dataObj = obj.data as Record<string, unknown>;
    if (Array.isArray(dataObj.comments)) return dataObj.comments;
  }
  return null;
}

function parseJiraComments(rawStdout: string, ticketUrl?: string): RemoteCommentItem[] | null {
  const parsedRes = parseJsonSafely(rawStdout);
  if (!parsedRes.ok) return null;
  const list = extractJiraCommentArray(parsedRes.value);
  if (!list) return null;

  return list.map((entry, idx) => {
    const c = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const authorObj = (c.author && typeof c.author === 'object' ? c.author : undefined) as Record<string, unknown> | undefined;
    const updateAuthorObj = (c.updateAuthor && typeof c.updateAuthor === 'object' ? c.updateAuthor : undefined) as
      | Record<string, unknown>
      | undefined;

    const rawBody =
      typeof c.body === 'string'
        ? c.body.length > 0 ? c.body : c.renderedBody ?? ''
        : c.body !== undefined && c.body !== null ? c.body : c.renderedBody ?? '';

    const formatted = formatJiraCommentBody(rawBody, ticketUrl);
    const updatedAt = extractNonEmptyString(c.updated) ?? extractNonEmptyString(c.updatedAt);
    const commentUrl = extractNonEmptyString(c.self) ?? extractNonEmptyString(c.url);
    const parentId = extractNonEmptyString(c.parentId) ?? extractNonEmptyString(c.parent_id) ?? (typeof c.parentId === 'number' ? String(c.parentId) : undefined);
    const authorId = extractNonEmptyString(authorObj?.accountId) ?? extractNonEmptyString(authorObj?.id);
    return {
      id: String(c.id ?? c.commentId ?? idx),
      ...(parentId ? { parentId } : {}),
      author:
        extractNonEmptyString(authorObj?.displayName) ??
        extractNonEmptyString(authorObj?.name) ??
        extractNonEmptyString(updateAuthorObj?.displayName) ??
        'Unknown',
      ...(authorId ? { authorId } : {}),
      createdAt: typeof c.created === 'string' ? c.created : typeof c.createdAt === 'string' ? c.createdAt : '',
      ...(updatedAt ? { updatedAt } : {}),
      ...(commentUrl ? { url: commentUrl } : {}),
      bodyHtml: formatted.bodyHtml,
      bodyText: formatted.bodyText,
      ...(formatted.images?.length ? { images: formatted.images } : {}),
    };
  });
}

function remoteCacheKey(ticket: RemoteTicketRef): string {
  return `${ticket.platform}:${ticket.orgUrl ?? ticket.site ?? ''}:${ticket.id}`;
}

export async function runRemoteCliCommand(
  exec: CliExecFn,
  command: string,
  args: readonly string[],
  timeoutMs = CLI_TIMEOUT_MS
): Promise<CliExecResult> {
  try {
    return await exec(command, args, { timeoutMs, maxBuffer: CLI_MAX_BUFFER });
  } catch (err) {
    return normalizeCliExecError(err);
  }
}

export function createRemoteCommentsCli(deps?: RemoteCommentsCliDeps): RemoteCommentsCli {
  const platform = deps?.platform ?? process.platform;
  const exec = deps?.exec ?? defaultRemoteCliExec(platform);
  const now = deps?.now ?? (() => Date.now());
  const ttlMs = deps?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const cache = new Map<string, CacheEntry>();

  const failFetch = (
    ticket: RemoteTicketRef,
    errorCode: RemoteCliErrorCode,
    errorMessage: string
  ): RemoteCommentsFetchResult => ({
    ok: false,
    ticket,
    comments: [],
    fetchedAt: new Date(now()).toISOString(),
    errorCode,
    errorMessage,
  });

  async function checkAdoStatus(): Promise<RemoteCliStatus> {
    const versionRes = await runRemoteCliCommand(exec, 'az', ['--version']);
    if (versionRes.code !== 0) {
      const classified = classifyRemoteCliError('ado', versionRes);
      return {
        platform: 'ado',
        installed: classified.code !== 'cli_missing' && classified.code !== 'timeout',
        extensionInstalled: false,
        authenticated: false,
        errorCode: classified.code,
        message: classified.message,
      };
    }

    const extRes = await runRemoteCliCommand(exec, 'az', ['extension', 'show', '--name', 'azure-devops', '-o', 'json']);
    if (extRes.code !== 0) {
      const classified = classifyRemoteCliError('ado', extRes);
      if (classified.code === 'timeout') {
        return { platform: 'ado', installed: true, authenticated: false, errorCode: 'timeout', message: classified.message };
      }
      return {
        platform: 'ado',
        installed: true,
        extensionInstalled: false,
        authenticated: false,
        errorCode: 'ado_extension_missing',
        message: 'Azure DevOps CLI extension is not installed.',
      };
    }

    const accountRes = await runRemoteCliCommand(exec, 'az', ['account', 'show', '-o', 'json']);
    if (accountRes.code !== 0) {
      const classified = classifyRemoteCliError('ado', accountRes);
      const errorCode: RemoteCliErrorCode = classified.code === 'unknown' ? 'not_authenticated' : classified.code;
      return {
        platform: 'ado',
        installed: true,
        extensionInstalled: true,
        authenticated: false,
        errorCode,
        message: errorCode === 'not_authenticated' ? 'Sign in to Azure CLI (az login).' : classified.message,
      };
    }

    const parsed = parseJsonSafely(accountRes.stdout);
    const account = parsed.ok ? extractAdoAccount(parsed.value) : undefined;
    return {
      platform: 'ado',
      installed: true,
      extensionInstalled: true,
      authenticated: true,
      ...(account ? { account } : {}),
    };
  }

  async function checkJiraStatus(): Promise<RemoteCliStatus> {
    const versionRes = await runRemoteCliCommand(exec, 'twg', ['--version']);
    if (versionRes.code !== 0) {
      const classified = classifyRemoteCliError('jira', versionRes);
      return {
        platform: 'jira',
        installed: classified.code !== 'cli_missing' && classified.code !== 'timeout',
        authenticated: false,
        errorCode: classified.code,
        message: classified.message,
      };
    }

    const doctorRes = await runRemoteCliCommand(exec, 'twg', ['doctor', '--basic', '-o', 'json']);
    if (doctorRes.code === 0) {
      const state = extractJiraDoctorState(doctorRes.stdout);
      if (!state.authenticated) {
        return {
          platform: 'jira',
          installed: true,
          authenticated: false,
          errorCode: 'not_authenticated',
          message: 'Sign in to Atlassian CLI (twg login).',
        };
      }
      return { platform: 'jira', installed: true, authenticated: true, ...(state.account ? { account: state.account } : {}) };
    }

    const doctorClassified = classifyRemoteCliError('jira', doctorRes);
    if (doctorClassified.code === 'timeout' || doctorClassified.code === 'not_authenticated') {
      return {
        platform: 'jira',
        installed: true,
        authenticated: false,
        errorCode: doctorClassified.code,
        message: doctorClassified.message,
      };
    }

    const profileRes = await runRemoteCliCommand(exec, 'twg', ['auth', 'profile', 'list', '-o', 'json']);
    if (profileRes.code === 0) {
      const state = extractJiraProfileListState(profileRes.stdout);
      if (!state.authenticated) {
        return {
          platform: 'jira',
          installed: true,
          authenticated: false,
          errorCode: 'not_authenticated',
          message: 'Sign in to Atlassian CLI (twg login).',
        };
      }
      return { platform: 'jira', installed: true, authenticated: true, ...(state.account ? { account: state.account } : {}) };
    }

    const profileClassified = classifyRemoteCliError('jira', profileRes);
    const errorCode: RemoteCliErrorCode =
      profileClassified.code === 'timeout'
        ? 'timeout'
        : profileClassified.code === 'cli_missing' ? 'cli_missing' : 'not_authenticated';
    return {
      platform: 'jira',
      installed: errorCode !== 'cli_missing',
      authenticated: false,
      errorCode,
      message: errorCode === 'not_authenticated' ? 'Sign in to Atlassian CLI (twg login).' : profileClassified.message,
    };
  }

  async function fetchAdoComments(ticket: RemoteTicketRef): Promise<RemoteCommentsFetchResult> {
    const buildInvokeArgs = (project?: string): string[] => {
      const routeParams = [`workItemId=${ticket.id}`, ...(project ? [`project=${project}`] : [])];
      const args = [
        'devops', 'invoke',
        '--area', 'wit',
        '--resource', 'comments',
        '--route-parameters', ...routeParams,
        '--api-version', '7.1-preview',
        '-o', 'json',
      ];
      if (ticket.orgUrl) args.push('--org', ticket.orgUrl);
      return args;
    };

    let res = await runRemoteCliCommand(exec, 'az', buildInvokeArgs(ticket.project));
    if (res.code !== 0 && !ticket.project) {
      const firstErr = classifyRemoteCliError('ado', res);
      if (!['cli_missing', 'ado_extension_missing', 'not_authenticated', 'permission_denied', 'timeout'].includes(firstErr.code)) {
        const showArgs = ['boards', 'work-item', 'show', '--id', ticket.id, ...(ticket.orgUrl ? ['--org', ticket.orgUrl] : []), '-o', 'json'];
        const showRes = await runRemoteCliCommand(exec, 'az', showArgs);
        if (showRes.code !== 0) {
          const showErr = classifyRemoteCliError('ado', showRes);
          return failFetch(ticket, showErr.code, showErr.message);
        }
        const showParsed = parseJsonSafely(showRes.stdout);
        const fields =
          showParsed.ok && showParsed.value && typeof showParsed.value === 'object'
            ? ((showParsed.value as Record<string, unknown>).fields as Record<string, unknown> | undefined)
            : undefined;
        const resolvedProject = extractNonEmptyString(fields?.['System.TeamProject']);
        if (resolvedProject && !CONTROL_CHARS_RE.test(resolvedProject)) {
          res = await runRemoteCliCommand(exec, 'az', buildInvokeArgs(resolvedProject));
        }
      }
    }

    if (res.code !== 0) {
      const err = classifyRemoteCliError('ado', res);
      return failFetch(ticket, err.code, err.message);
    }

    const comments = parseAdoComments(res.stdout);
    if (!comments) return failFetch(ticket, 'unknown', 'Azure CLI returned unreadable comment data.');
    return { ok: true, ticket, comments, fetchedAt: new Date(now()).toISOString() };
  }

  async function fetchJiraComments(ticket: RemoteTicketRef): Promise<RemoteCommentsFetchResult> {
    const args = ['jira', 'workitem', 'comment', 'list', ticket.id, '-o', 'json'];
    if (ticket.site) args.push('--site', ticket.site);

    const res = await runRemoteCliCommand(exec, 'twg', args);
    if (res.code !== 0) {
      const err = classifyRemoteCliError('jira', res);
      return failFetch(ticket, err.code, err.message);
    }

    const comments = parseJiraComments(res.stdout, ticket.url);
    if (!comments) return failFetch(ticket, 'unknown', 'Atlassian CLI returned unreadable comment data.');
    return { ok: true, ticket, comments, fetchedAt: new Date(now()).toISOString() };
  }

  return {
    async checkStatus(targetPlatform: RemoteTrackerPlatform): Promise<RemoteCliStatus> {
      return targetPlatform === 'ado' ? checkAdoStatus() : checkJiraStatus();
    },

    async fetchComments(rawTicket: RemoteTicketRef, options?: { forceRefresh?: boolean }): Promise<RemoteCommentsFetchResult> {
      const validated = validateRemoteTicket(rawTicket);
      if (!validated.ok) return failFetch(rawTicket, 'unknown', validated.message);

      const ticket = validated.ticket;
      const key = remoteCacheKey(ticket);
      if (!options?.forceRefresh) {
        const hit = cache.get(key);
        if (hit && now() - hit.cachedAt < ttlMs) {
          return { ok: true, ticket, comments: hit.comments, fetchedAt: hit.fetchedAt };
        }
      }

      const result = ticket.platform === 'ado' ? await fetchAdoComments(ticket) : await fetchJiraComments(ticket);
      if (result.ok) cache.set(key, { cachedAt: now(), fetchedAt: result.fetchedAt, comments: result.comments });
      return result;
    },

    clearCache(targetPlatform?: RemoteTrackerPlatform): void {
      if (!targetPlatform) {
        cache.clear();
        return;
      }
      const prefix = `${targetPlatform}:`;
      for (const key of cache.keys()) {
        if (key.startsWith(prefix)) cache.delete(key);
      }
    },

    async logout(targetPlatform: RemoteTrackerPlatform): Promise<RemoteCliActionResult> {
      const command = targetPlatform === 'ado' ? 'az' : 'twg';
      const res = await runRemoteCliCommand(exec, command, ['logout']);
      this.clearCache(targetPlatform);

      if (res.code !== 0) {
        const classified = classifyRemoteCliError(targetPlatform, res);
        return { ok: false, message: classified.message };
      }
      return {
        ok: true,
        message: targetPlatform === 'ado' ? 'Signed out from Azure CLI.' : 'Signed out from Atlassian CLI.',
      };
    },
  };
}
