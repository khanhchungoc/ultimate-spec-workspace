/** Extension-host handler for untrusted remote backlog comment requests from the webview. */
import type {
  RemoteCliAction,
  RemoteTicketRef,
  RemoteTrackerPlatform,
} from '../../shared/src/remoteComments.ts';
import type { RemoteCommentsHostResponse } from './webview/messages.ts';
import { createRemoteCommentsCli } from './remoteCommentsCli';
import { createRemoteCommentsTerminal } from './remoteCommentsTerminal';

const VALID_ACTIONS = new Set<RemoteCliAction>([
  'login',
  'logout',
  'install_cli',
  'install_ado_extension',
]);

function isPlatform(value: unknown): value is RemoteTrackerPlatform {
  return value === 'ado' || value === 'jira';
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function parseTicketRef(raw: unknown): RemoteTicketRef {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid remote ticket reference.');
  }
  const obj = raw as Record<string, unknown>;
  if (!isPlatform(obj.platform) || typeof obj.id !== 'string' || typeof obj.url !== 'string') {
    throw new Error('Remote ticket reference is missing required fields.');
  }
  if (!isOptionalString(obj.orgUrl) || !isOptionalString(obj.project) || !isOptionalString(obj.site) || !isOptionalString(obj.source)) {
    throw new Error('Remote ticket reference has invalid optional fields.');
  }
  return {
    platform: obj.platform,
    id: obj.id,
    url: obj.url,
    orgUrl: obj.orgUrl,
    project: obj.project,
    site: obj.site,
    source: obj.source,
  };
}

const sharedCli = createRemoteCommentsCli();
const sharedTerminal = createRemoteCommentsTerminal({ cli: sharedCli });

export async function handleRemoteCommentsRequest(raw: unknown): Promise<RemoteCommentsHostResponse> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid remote comments request.');
  }
  const req = raw as Record<string, unknown>;
  if (req.op === 'checkStatus') {
    if (!isPlatform(req.platform)) throw new Error('Invalid platform.');
    return sharedCli.checkStatus(req.platform);
  }
  if (req.op === 'fetchComments') {
    const ticket = parseTicketRef(req.ticket);
    const forceRefresh = req.forceRefresh === true;
    return sharedCli.fetchComments(ticket, { forceRefresh });
  }
  if (req.op === 'runAction') {
    if (!isPlatform(req.platform)) throw new Error('Invalid platform.');
    if (typeof req.action !== 'string' || !VALID_ACTIONS.has(req.action as RemoteCliAction)) {
      throw new Error('Invalid remote CLI action.');
    }
    return sharedTerminal.runAction(req.platform, req.action as RemoteCliAction);
  }
  throw new Error('Unknown remote comments operation.');
}
