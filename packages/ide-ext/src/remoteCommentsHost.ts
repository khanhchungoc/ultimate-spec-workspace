/** Extension-host handler for untrusted remote backlog comment requests from the webview. */
import type {
  RemoteCliAction,
  RemoteTicketRef,
  RemoteTrackerPlatform,
} from '../../shared/src/remoteComments.ts';
import type {
  RemoteCommentPostPayload,
  RemoteImageFetchRequest,
  RemotePastedImage,
  RemoteReplyAuthorTarget,
} from '../../shared/src/remoteCommentsReply.ts';
import type { RemoteCommentsHostResponse } from './webview/messages.ts';
import { createRemoteCommentsCli } from './remoteCommentsCli';
import { createRemoteCommentsMedia } from './remoteCommentsMedia';
import { createRemoteCommentsTerminal } from './remoteCommentsTerminal';
import { fetchTicketStatus } from './remoteStatusCli';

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

function parseReplyTo(raw: unknown): RemoteReplyAuthorTarget | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid reply target.');
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || !isOptionalString(obj.accountId)) {
    throw new Error('Invalid reply target fields.');
  }
  return { name: obj.name, ...(obj.accountId ? { accountId: obj.accountId } : {}) };
}

function parsePastedImages(raw: unknown): RemotePastedImage[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > 4) throw new Error('Invalid pasted images.');
  return raw.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid image entry.');
    const obj = item as Record<string, unknown>;
    if (typeof obj.name !== 'string' || typeof obj.mimeType !== 'string' || typeof obj.base64 !== 'string') {
      throw new Error('Image entry missing fields.');
    }
    return { name: obj.name, mimeType: obj.mimeType, base64: obj.base64 };
  });
}

function parseImageFetchReq(raw: unknown): RemoteImageFetchRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid image request.');
  const obj = raw as Record<string, unknown>;
  if (!isPlatform(obj.platform) || !isOptionalString(obj.imageUrl) || !isOptionalString(obj.attachmentId)) {
    throw new Error('Invalid image request fields.');
  }
  return {
    platform: obj.platform,
    ticket: parseTicketRef(obj.ticket),
    ...(obj.imageUrl ? { imageUrl: obj.imageUrl } : {}),
    ...(obj.attachmentId ? { attachmentId: obj.attachmentId } : {}),
  };
}

function parsePostPayload(raw: unknown): RemoteCommentPostPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid post payload.');
  const obj = raw as Record<string, unknown>;
  if (typeof obj.markdown !== 'string' || !isOptionalString(obj.parentId)) {
    throw new Error('Invalid comment post fields.');
  }
  const replyTo = parseReplyTo(obj.replyTo);
  const images = parsePastedImages(obj.images);
  return {
    ticket: parseTicketRef(obj.ticket),
    markdown: obj.markdown,
    ...(obj.parentId ? { parentId: obj.parentId } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(images ? { images } : {}),
  };
}

const sharedCli = createRemoteCommentsCli();
const sharedMedia = createRemoteCommentsMedia({ clearCommentCache: (p) => sharedCli.clearCache(p) });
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
    return sharedCli.fetchComments(ticket, { forceRefresh: req.forceRefresh === true });
  }
  if (req.op === 'fetchStatus') {
    return fetchTicketStatus(parseTicketRef(req.ticket));
  }
  if (req.op === 'runAction') {
    if (!isPlatform(req.platform)) throw new Error('Invalid platform.');
    if (typeof req.action !== 'string' || !VALID_ACTIONS.has(req.action as RemoteCliAction)) {
      throw new Error('Invalid remote CLI action.');
    }
    const res = await sharedTerminal.runAction(req.platform, req.action as RemoteCliAction);
    if (req.action === 'logout') sharedMedia.clearCache(req.platform);
    return res;
  }
  if (req.op === 'fetchImage') {
    return sharedMedia.fetchImage(parseImageFetchReq(req.req));
  }
  if (req.op === 'postComment') {
    return sharedMedia.postComment(parsePostPayload(req.payload));
  }
  throw new Error('Unknown remote comments operation.');
}
