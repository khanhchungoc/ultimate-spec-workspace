import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseRemoteTicketUrl,
  type RemoteTicketRef,
  type RemoteTrackerPlatform,
} from '../../shared/src/remoteComments.ts';
import {
  REMOTE_IMAGE_MAX_BYTES,
  formatJiraReplyMarkdown,
  markdownToAdoCommentHtml,
  type RemoteCommentPostPayload,
  type RemoteCommentPostResult,
  type RemoteImageFetchRequest,
  type RemoteImageFetchResult,
  type RemotePastedImage,
} from '../../shared/src/remoteCommentsReply.ts';
import {
  classifyRemoteCliError,
  defaultRemoteCliExec,
  extractNonEmptyString,
  parseJsonSafely,
  runRemoteCliCommand,
  validateHttpUrl,
  validateRemoteTicket,
  type CliExecFn,
} from './remoteCommentsCli.ts';

const ADO_RESOURCE_ID = '499b84ac-1321-427f-aa17-267ca6975798';
const ADO_TOKEN_TTL_MS = 5 * 60_000;
const MAX_IMAGE_CACHE_ENTRIES = 30;
const PARENT_ID_RE = /^[A-Za-z0-9-]+$/;
const ATTACHMENT_ID_RE = /^[A-Za-z0-9_-]+$/;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

const SAFE_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

export interface RemoteCommentsMediaDeps {
  exec?: CliExecFn;
  fetchFn?: typeof fetch;
  clearCommentCache?: (platform?: RemoteTrackerPlatform) => void;
  now?: () => number;
  tmpDir?: string;
  platform?: NodeJS.Platform;
}

export interface RemoteCommentsMedia {
  fetchImage(req: RemoteImageFetchRequest): Promise<RemoteImageFetchResult>;
  postComment(payload: RemoteCommentPostPayload): Promise<RemoteCommentPostResult>;
  clearCache(platform?: RemoteTrackerPlatform): void;
}

interface DecodedPastedImage {
  bytes: Buffer;
  mimeType: string;
  fileName: string;
}

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 6) {
    const sig6 = buf.subarray(0, 6).toString('ascii');
    if (sig6 === 'GIF87a' || sig6 === 'GIF89a') return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function sanitizeRemoteUploadFileName(rawName: string, mimeType: string): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/')).trim();
  const fallbackExt = MIME_TO_EXT[mimeType] ?? '.png';
  if (!base || base === '.' || base === '..') return `pasted${fallbackExt}`;
  const dotIdx = base.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const rawExt = dotIdx > 0 ? base.slice(dotIdx).toLowerCase() : '';
  const stem = rawStem
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const ext = SAFE_IMAGE_EXTENSIONS.has(rawExt) ? rawExt : fallbackExt;
  return `${stem || 'pasted'}${ext}`;
}

function decodeBase64Image(
  img: RemotePastedImage
): { ok: true; value: DecodedPastedImage } | { ok: false; message: string } {
  const rawInput = img as unknown as Record<string, unknown>;
  let mimeType = typeof img.mimeType === 'string' ? img.mimeType.split(';')[0].trim().toLowerCase() : '';
  let rawBase64 = typeof img.base64 === 'string'
    ? img.base64.trim()
    : typeof rawInput.dataUrl === 'string' ? rawInput.dataUrl.trim() : '';

  const dataUrlMatch = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawBase64);
  if (dataUrlMatch) {
    const dataMime = dataUrlMatch[1].trim().toLowerCase();
    if (!mimeType) mimeType = dataMime;
    else if (mimeType !== dataMime) {
      return { ok: false, message: 'Image MIME type does not match its data URL.' };
    }
    rawBase64 = dataUrlMatch[2];
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    return { ok: false, message: 'Unsupported image type. Only PNG, JPEG, GIF, and WebP are allowed.' };
  }

  const cleanBase64 = rawBase64.replace(/\s+/g, '');
  if (!cleanBase64 || cleanBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return { ok: false, message: 'Invalid image data.' };
  }

  const padding = cleanBase64.endsWith('==') ? 2 : cleanBase64.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4) - padding;
  if (estimatedBytes <= 0 || estimatedBytes > REMOTE_IMAGE_MAX_BYTES) {
    return { ok: false, message: 'Image exceeds the 5 MB size limit.' };
  }

  const bytes = Buffer.from(cleanBase64, 'base64');
  if (bytes.byteLength === 0 || bytes.byteLength > REMOTE_IMAGE_MAX_BYTES) {
    return { ok: false, message: 'Image exceeds the 5 MB size limit.' };
  }

  const rawName = typeof img.name === 'string'
    ? img.name
    : typeof rawInput.fileName === 'string' ? rawInput.fileName : 'pasted';
  return {
    ok: true,
    value: {
      bytes,
      mimeType,
      fileName: sanitizeRemoteUploadFileName(rawName, mimeType),
    },
  };
}

function validateAdoImageUrl(
  imageUrl: string | undefined,
  ticket: RemoteTicketRef
): { ok: true; url: string } | { ok: false; message: string } {
  if (!imageUrl || typeof imageUrl !== 'string') {
    return { ok: false, message: 'Missing image URL.' };
  }
  const urlCheck = validateHttpUrl(imageUrl, 'image URL');
  if (!urlCheck.ok) return urlCheck;

  const orgCandidate = ticket.orgUrl || parseRemoteTicketUrl(ticket.url)?.orgUrl || ticket.url;
  const orgCheck = validateHttpUrl(orgCandidate, 'Azure DevOps organization URL');
  if (!orgCheck.ok) return orgCheck;

  const parsedImage = new URL(urlCheck.value);
  const parsedOrg = new URL(orgCheck.value);
  if (parsedImage.username || parsedImage.password) {
    return { ok: false, message: 'Image URL must not include embedded credentials.' };
  }
  if (parsedImage.host.toLowerCase() !== parsedOrg.host.toLowerCase()) {
    return { ok: false, message: 'Image host does not match the Azure DevOps organization host.' };
  }
  if (parsedOrg.protocol === 'https:' && parsedImage.protocol !== 'https:') {
    return { ok: false, message: 'Image URL must use https to match the Azure DevOps organization.' };
  }
  return { ok: true, url: urlCheck.value };
}

function extractJiraAttachmentId(req: RemoteImageFetchRequest): string | null {
  if (typeof req.attachmentId === 'string' && req.attachmentId.trim()) {
    const candidate = req.attachmentId.trim();
    return ATTACHMENT_ID_RE.test(candidate) ? candidate : null;
  }
  const url = typeof req.imageUrl === 'string' ? req.imageUrl.trim() : '';
  if (!url) return null;
  const contentMatch = /\/attachment\/content\/([A-Za-z0-9_-]+)(?:[/?#]|$)/i.exec(url);
  if (contentMatch) return contentMatch[1];
  const secureMatch = /\/secure\/attachment\/([A-Za-z0-9_-]+)(?:\/|\?|#|$)/i.exec(url);
  return secureMatch ? secureMatch[1] : null;
}

function getLruCacheEntry(
  cache: Map<string, RemoteImageFetchResult>,
  key: string
): RemoteImageFetchResult | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function setLruCacheEntry(
  cache: Map<string, RemoteImageFetchResult>,
  key: string,
  value: RemoteImageFetchResult
): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  if (cache.size > MAX_IMAGE_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

function unlinkSilently(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors for missing or already-removed temp files.
  }
}

export function createRemoteCommentsMedia(deps?: RemoteCommentsMediaDeps): RemoteCommentsMedia {
  const exec = deps?.exec ?? defaultRemoteCliExec(deps?.platform ?? process.platform);
  const fetchFn = deps?.fetchFn ?? globalThis.fetch;
  const now = deps?.now ?? (() => Date.now());
  const tmpDir = deps?.tmpDir ?? os.tmpdir();
  const adoImageCache = new Map<string, RemoteImageFetchResult>();
  const jiraImageCache = new Map<string, RemoteImageFetchResult>();
  let adoTokenCache: { token: string; cachedAt: number } | null = null;

  async function getAdoToken(): Promise<
    { ok: true; token: string; fromCache: boolean } | { ok: false; message: string }
  > {
    if (adoTokenCache && now() - adoTokenCache.cachedAt < ADO_TOKEN_TTL_MS) {
      return { ok: true, token: adoTokenCache.token, fromCache: true };
    }
    const res = await runRemoteCliCommand(exec, 'az', [
      'account',
      'get-access-token',
      '--resource',
      ADO_RESOURCE_ID,
      '--query',
      'accessToken',
      '-o',
      'tsv',
    ]);
    if (res.code !== 0) {
      return { ok: false, message: classifyRemoteCliError('ado', res).message };
    }
    const token = res.stdout.trim();
    if (!token || /[\r\n]/.test(token)) {
      return { ok: false, message: 'Azure CLI returned an invalid access token.' };
    }
    adoTokenCache = { token, cachedAt: now() };
    return { ok: true, token, fromCache: false };
  }

  async function fetchAdoWithAuth(
    url: string,
    initFactory: (token: string) => RequestInit
  ): Promise<{ ok: true; response: Response } | { ok: false; message: string }> {
    let tokenRes = await getAdoToken();
    if (!tokenRes.ok) return tokenRes;

    let response: Response;
    try {
      response = await fetchFn(url, initFactory(tokenRes.token));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network request failed.';
      return { ok: false, message: `Azure DevOps request failed: ${msg}` };
    }

    if ((response.status === 401 || response.status === 403) && tokenRes.fromCache) {
      adoTokenCache = null;
      tokenRes = await getAdoToken();
      if (!tokenRes.ok) return tokenRes;
      try {
        response = await fetchFn(url, initFactory(tokenRes.token));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network request failed.';
        return { ok: false, message: `Azure DevOps request failed: ${msg}` };
      }
    }

    if (response.status === 401) {
      adoTokenCache = null;
      return { ok: false, message: 'Sign in to Azure CLI (az login).' };
    }
    if (response.status === 403) {
      return { ok: false, message: 'You do not have permission to access this Azure DevOps attachment.' };
    }
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, message: `Azure DevOps returned HTTP ${response.status}.` };
    }
    return { ok: true, response };
  }

  async function resolveAdoOrgAndProject(
    ticket: RemoteTicketRef
  ): Promise<{ ok: true; orgUrl: string; project: string } | { ok: false; message: string }> {
    const parsedFromUrl = parseRemoteTicketUrl(ticket.url);
    const orgUrl = ticket.orgUrl ?? parsedFromUrl?.orgUrl;
    if (!orgUrl) {
      return { ok: false, message: 'Missing Azure DevOps organization URL.' };
    }
    let project = ticket.project ?? parsedFromUrl?.project;
    if (!project) {
      const showArgs = ['boards', 'work-item', 'show', '--id', ticket.id, '--org', orgUrl, '-o', 'json'];
      const showRes = await runRemoteCliCommand(exec, 'az', showArgs);
      if (showRes.code !== 0) {
        return { ok: false, message: classifyRemoteCliError('ado', showRes).message };
      }
      const parsed = parseJsonSafely(showRes.stdout);
      const fields =
        parsed.ok && parsed.value && typeof parsed.value === 'object'
          ? ((parsed.value as Record<string, unknown>).fields as Record<string, unknown> | undefined)
          : undefined;
      project = extractNonEmptyString(fields?.['System.TeamProject']);
      if (!project || /[\r\n\0]/.test(project)) {
        return { ok: false, message: 'Could not resolve Azure DevOps project for this work item.' };
      }
    }
    return { ok: true, orgUrl, project };
  }

  async function fetchAdoImage(
    req: RemoteImageFetchRequest,
    ticket: RemoteTicketRef
  ): Promise<RemoteImageFetchResult> {
    const urlCheck = validateAdoImageUrl(req.imageUrl, ticket);
    if (!urlCheck.ok) return { ok: false, errorMessage: urlCheck.message };

    const cacheKey = `ado:${urlCheck.url}`;
    const cached = getLruCacheEntry(adoImageCache, cacheKey);
    if (cached) return cached;

    const fetched = await fetchAdoWithAuth(urlCheck.url, (token) => ({
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }));
    if (!fetched.ok) return { ok: false, errorMessage: fetched.message };

    const { response } = fetched;
    const rawContentType = response.headers.get('content-type') ?? '';
    const mimeType = rawContentType.split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      return { ok: false, errorMessage: 'Unsupported or unsafe image type.' };
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader !== null && contentLengthHeader.trim() !== '') {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > REMOTE_IMAGE_MAX_BYTES) {
        return { ok: false, errorMessage: 'Image exceeds the 5 MB size limit.' };
      }
    }

    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.byteLength === 0) {
      return { ok: false, errorMessage: 'Downloaded image is empty.' };
    }
    if (buf.byteLength > REMOTE_IMAGE_MAX_BYTES) {
      return { ok: false, errorMessage: 'Image exceeds the 5 MB size limit.' };
    }

    const result: RemoteImageFetchResult = {
      ok: true,
      dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
      mimeType,
    };
    setLruCacheEntry(adoImageCache, cacheKey, result);
    return result;
  }

  async function fetchJiraImage(
    req: RemoteImageFetchRequest,
    ticket: RemoteTicketRef
  ): Promise<RemoteImageFetchResult> {
    const attachmentId = extractJiraAttachmentId(req);
    if (!attachmentId) {
      return { ok: false, errorMessage: 'Image cannot be downloaded via TWG CLI.' };
    }

    const cacheKey = `jira:${ticket.site ?? ''}:${attachmentId}`;
    const cached = getLruCacheEntry(jiraImageCache, cacheKey);
    if (cached) return cached;

    const tmpFile = path.join(tmpDir, `use-jira-img-${crypto.randomUUID()}.bin`);
    try {
      const args = [
        'jira',
        'workitem',
        'attachment',
        'download',
        '--attachment-id',
        attachmentId,
        '--output-path',
        tmpFile,
        '--force',
      ];
      if (ticket.site) args.push('--site', ticket.site);

      const res = await runRemoteCliCommand(exec, 'twg', args);
      if (res.code !== 0) {
        return { ok: false, errorMessage: classifyRemoteCliError('jira', res).message };
      }
      if (!fs.existsSync(tmpFile)) {
        return { ok: false, errorMessage: 'Downloaded image file was not created.' };
      }
      const stat = fs.statSync(tmpFile);
      if (stat.size === 0) {
        return { ok: false, errorMessage: 'Downloaded image is empty.' };
      }
      if (stat.size > REMOTE_IMAGE_MAX_BYTES) {
        return { ok: false, errorMessage: 'Image exceeds the 5 MB size limit.' };
      }

      const buf = fs.readFileSync(tmpFile);
      if (buf.byteLength === 0 || buf.byteLength > REMOTE_IMAGE_MAX_BYTES) {
        return { ok: false, errorMessage: 'Image exceeds the 5 MB size limit.' };
      }

      const mimeType = detectImageMimeFromMagicBytes(buf);
      if (!mimeType) {
        return { ok: false, errorMessage: 'Unsupported or unsafe image format.' };
      }

      const result: RemoteImageFetchResult = {
        ok: true,
        dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
        mimeType,
      };
      setLruCacheEntry(jiraImageCache, cacheKey, result);
      return result;
    } finally {
      unlinkSilently(tmpFile);
    }
  }

  async function postAdoComment(
    payload: RemoteCommentPostPayload,
    ticket: RemoteTicketRef
  ): Promise<RemoteCommentPostResult> {
    const decodedImages: DecodedPastedImage[] = [];
    for (const img of payload.images ?? []) {
      const decoded = decodeBase64Image(img);
      if (!decoded.ok) return { ok: false, errorMessage: decoded.message };
      decodedImages.push(decoded.value);
    }

    const resolved = await resolveAdoOrgAndProject(ticket);
    if (!resolved.ok) return { ok: false, errorMessage: resolved.message };
    const { orgUrl, project } = resolved;

    const uploadedImages: { url: string; alt: string }[] = [];
    const baseOrg = orgUrl.replace(/\/+$/, '');
    for (const img of decodedImages) {
      const uploadUrl = `${baseOrg}/${encodeURIComponent(project)}/_apis/wit/attachments?fileName=${encodeURIComponent(img.fileName)}&api-version=7.1`;
      const uploaded = await fetchAdoWithAuth(uploadUrl, (token) => ({
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
        },
        body: new Uint8Array(img.bytes),
      }));
      if (!uploaded.ok) return { ok: false, errorMessage: uploaded.message };

      let parsedBody: unknown;
      try {
        parsedBody = await uploaded.response.json();
      } catch {
        return { ok: false, errorMessage: 'Azure DevOps attachment upload returned unreadable response.' };
      }
      const rawAttachmentUrl =
        parsedBody && typeof parsedBody === 'object'
          ? extractNonEmptyString((parsedBody as Record<string, unknown>).url)
          : undefined;
      const checkedUrl = rawAttachmentUrl ? validateAdoImageUrl(rawAttachmentUrl, { ...ticket, orgUrl }) : null;
      if (!checkedUrl || !checkedUrl.ok) {
        return { ok: false, errorMessage: 'Azure DevOps attachment upload did not return a valid attachment URL.' };
      }
      uploadedImages.push({ url: checkedUrl.url, alt: img.fileName });
    }

    const html = markdownToAdoCommentHtml(payload.markdown, {
      replyTo: payload.replyTo,
      uploadedImages,
    });

    const tmpJson = path.join(tmpDir, `use-ado-comment-${crypto.randomUUID()}.json`);
    try {
      fs.writeFileSync(tmpJson, JSON.stringify({ text: html }), 'utf8');
      const args = [
        'devops',
        'invoke',
        '--area',
        'wit',
        '--resource',
        'comments',
        '--route-parameters',
        `project=${project}`,
        `workItemId=${ticket.id}`,
        '--http-method',
        'POST',
        '--in-file',
        tmpJson,
        '--api-version',
        '7.1-preview',
        '-o',
        'json',
        '--org',
        orgUrl,
      ];
      const res = await runRemoteCliCommand(exec, 'az', args);
      if (res.code !== 0) {
        return { ok: false, errorMessage: classifyRemoteCliError('ado', res).message };
      }
      deps?.clearCommentCache?.('ado');
      return { ok: true };
    } finally {
      unlinkSilently(tmpJson);
    }
  }

  async function postJiraComment(
    payload: RemoteCommentPostPayload,
    ticket: RemoteTicketRef,
    parentId?: string
  ): Promise<RemoteCommentPostResult> {
    const decodedImages: DecodedPastedImage[] = [];
    for (const img of payload.images ?? []) {
      const decoded = decodeBase64Image(img);
      if (!decoded.ok) return { ok: false, errorMessage: decoded.message };
      decodedImages.push(decoded.value);
    }

    const uploadedImages: { filename: string; url?: string }[] = [];
    for (const img of decodedImages) {
      const tmpImg = path.join(tmpDir, `use-jira-upload-${crypto.randomUUID()}-${img.fileName}`);
      try {
        fs.writeFileSync(tmpImg, img.bytes);
        const uploadArgs = ['jira', 'workitem', 'attachment', 'upload', ticket.id, '--file', tmpImg, '-o', 'json'];
        if (ticket.site) uploadArgs.push('--site', ticket.site);
        const uploadRes = await runRemoteCliCommand(exec, 'twg', uploadArgs);
        if (uploadRes.code !== 0) {
          return {
            ok: false,
            imageUploadBlocked: true,
            errorMessage:
              'Jira attachment upload is not supported or blocked on this site. Remove the image to post text, or upload it in Jira.',
          };
        }
        const parsed = parseJsonSafely(uploadRes.stdout);
        const obj = parsed.ok && parsed.value && typeof parsed.value === 'object'
          ? (parsed.value as Record<string, unknown>)
          : undefined;
        const uploadedUrl = extractNonEmptyString(obj?.content) ?? extractNonEmptyString(obj?.url);
        uploadedImages.push({ filename: img.fileName, ...(uploadedUrl ? { url: uploadedUrl } : {}) });
      } finally {
        unlinkSilently(tmpImg);
      }
    }

    const bodyText = formatJiraReplyMarkdown(payload.markdown, uploadedImages);

    const tmpBody = path.join(tmpDir, `use-jira-comment-${crypto.randomUUID()}.md`);
    try {
      fs.writeFileSync(tmpBody, bodyText, 'utf8');
      const args = ['jira', 'workitem', 'comment', 'create', ticket.id, '--body-file', tmpBody, '-o', 'json'];
      if (parentId) args.push('--parent-id', parentId);
      if (ticket.site) args.push('--site', ticket.site);

      const res = await runRemoteCliCommand(exec, 'twg', args);
      if (res.code !== 0) {
        return { ok: false, errorMessage: classifyRemoteCliError('jira', res).message };
      }
      deps?.clearCommentCache?.('jira');
      return { ok: true };
    } finally {
      unlinkSilently(tmpBody);
    }
  }

  return {
    async fetchImage(req: RemoteImageFetchRequest): Promise<RemoteImageFetchResult> {
      const validated = validateRemoteTicket(req.ticket);
      if (!validated.ok) return { ok: false, errorMessage: validated.message };
      const ticket = validated.ticket;
      if (req.platform && req.platform !== ticket.platform) {
        return { ok: false, errorMessage: 'Image request platform does not match ticket platform.' };
      }
      return ticket.platform === 'ado' ? fetchAdoImage(req, ticket) : fetchJiraImage(req, ticket);
    },

    async postComment(payload: RemoteCommentPostPayload): Promise<RemoteCommentPostResult> {
      const validated = validateRemoteTicket(payload.ticket);
      if (!validated.ok) return { ok: false, errorMessage: validated.message };
      const ticket = validated.ticket;

      const hasText = typeof payload.markdown === 'string' && payload.markdown.trim().length > 0;
      const hasImages = Array.isArray(payload.images) && payload.images.length > 0;
      if (!hasText && !hasImages) {
        return { ok: false, errorMessage: 'Comment cannot be empty.' };
      }

      let parentId: string | undefined;
      if (payload.parentId !== undefined && payload.parentId !== '') {
        const trimmedParent = String(payload.parentId).trim();
        if (!PARENT_ID_RE.test(trimmedParent)) {
          return { ok: false, errorMessage: 'Invalid parent comment ID.' };
        }
        parentId = trimmedParent;
      }

      return ticket.platform === 'ado'
        ? postAdoComment(payload, ticket)
        : postJiraComment(payload, ticket, parentId);
    },

    clearCache(platform?: RemoteTrackerPlatform): void {
      if (!platform || platform === 'ado') {
        adoImageCache.clear();
        adoTokenCache = null;
      }
      if (!platform || platform === 'jira') {
        jiraImageCache.clear();
      }
    },
  };
}
