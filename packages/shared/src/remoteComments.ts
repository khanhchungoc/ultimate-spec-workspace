import {
  decodeRemoteHtmlEntities,
  escapeRemoteHtmlAttr,
  extractAdoImagesFromHtml,
  extractJiraImagesFromAdfOrMarkdown,
  readRemoteHtmlAttr,
  resolveJiraImageUrl,
  sanitizeRemoteHref,
  type RemoteImageAttachment,
} from './remoteCommentsReply.ts';

export type RemoteTrackerPlatform = 'ado' | 'jira';
export type RemoteTrackerChoice = RemoteTrackerPlatform | 'disabled';

export interface RemoteTrackerRule {
  platform: RemoteTrackerPlatform;
  baseUrl: string;
  matchKind: 'frontmatter' | 'header' | 'filename' | 'title';
  fieldKey?: string;
}

export interface RemoteCommentsConfig {
  platform?: RemoteTrackerChoice;
  rule?: RemoteTrackerRule;
  preferredUrlField?: string;
  collapsed?: boolean;
}

export interface RemoteTicketRef {
  platform: RemoteTrackerPlatform;
  id: string;
  url: string;
  orgUrl?: string;
  project?: string;
  site?: string;
  source?: string;
}

export interface RemoteCommentItem {
  id: string;
  parentId?: string;
  author: string;
  authorId?: string;
  createdAt: string;
  updatedAt?: string;
  bodyHtml: string;
  bodyText: string;
  url?: string;
  images?: RemoteImageAttachment[];
}

export type RemoteCliErrorCode =
  | 'cli_missing'
  | 'ado_extension_missing'
  | 'not_authenticated'
  | 'permission_denied'
  | 'not_found'
  | 'install_blocked'
  | 'timeout'
  | 'unknown';

export interface RemoteCliStatus {
  platform: RemoteTrackerPlatform;
  installed: boolean;
  extensionInstalled?: boolean;
  authenticated: boolean;
  account?: string;
  errorCode?: RemoteCliErrorCode;
  message?: string;
}

export interface RemoteCommentsFetchResult {
  ok: boolean;
  ticket: RemoteTicketRef;
  comments: RemoteCommentItem[];
  fetchedAt: string;
  errorCode?: RemoteCliErrorCode;
  errorMessage?: string;
}

export type RemoteCliAction =
  | 'login'
  | 'logout'
  | 'install_cli'
  | 'install_ado_extension';

export interface RemoteCliActionResult {
  ok: boolean;
  openedTerminal?: boolean;
  blocked?: boolean;
  message?: string;
  installDocUrl?: string;
}

export interface SpecReferenceInput {
  path: string;
  content: string;
  siblingFiles?: readonly { path: string; content: string }[];
}

export interface RemoteReferenceCandidate {
  ref: RemoteTicketRef;
  fieldKey?: string;
  label: string;
}

export type RemoteReferenceResolution =
  | { kind: 'resolved'; ref: RemoteTicketRef; candidates: RemoteReferenceCandidate[] }
  | { kind: 'ambiguous'; candidates: RemoteReferenceCandidate[] }
  | { kind: 'unresolved'; suggestedPlatform?: RemoteTrackerPlatform };

export type LearnRuleResult =
  | { ok: true; rule: RemoteTrackerRule; ref: RemoteTicketRef }
  | { ok: false; reason: 'invalid_url' | 'wrong_platform' | 'no_match'; parsedRef?: RemoteTicketRef; message: string };

const EXCLUDED_RELATION_KEYS = new Set([
  'depends_on', 'blocks', 'blocked_by', 'related', 'related_to',
  'parent', 'parent_id', 'epic', 'epic_id', 'children', 'child',
  'subtasks', 'dependencies',
]);

const JIRA_KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const JIRA_KEY_SEARCH_RE = /\b([A-Za-z][A-Za-z0-9_]*-\d+)\b/g;
const ADO_EXPLICIT_ID_RE = /(?:\bAB#|\bWI#|\bADO[-#]|#)(\d+)\b/i;
const SAFE_ADO_TAGS = new Set([
  'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'code', 'pre',
  'blockquote', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);

function normalizeRemoteKey(key: string): string {
  return key.trim().toLowerCase().replace(/[-\s]+/g, '_').replace(/^links\./, '');
}
function isExcludedRelationKey(key: string | undefined): boolean {
  if (!key) return false;
  const norm = normalizeRemoteKey(key);
  return EXCLUDED_RELATION_KEYS.has(norm) || norm.split('.').some((s) => s && s !== 'links' && EXCLUDED_RELATION_KEYS.has(s));
}
function extractRemoteHttpUrls(raw: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string) => {
    let clean = candidate.trim().replace(/[.,;:!?'"\]>]+$/, '');
    while (clean.endsWith(')') && (clean.match(/\)/g)?.length ?? 0) > (clean.match(/\(/g)?.length ?? 0)) {
      clean = clean.slice(0, -1).replace(/[.,;:!?'"\]>]+$/, '');
    }
    if (clean && !seen.has(clean)) { seen.add(clean); urls.push(clean); }
  };
  for (const m of raw.matchAll(/\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/gi)) add(m[1]);
  for (const m of raw.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) add(m[0]);
  return urls;
}
interface ParsedHttpUrl { protocol: string; hostname: string; origin: string; pathname: string; searchParams: [string, string][]; }
function parseHttpUrlParts(raw: string): ParsedHttpUrl | null {
  const m = /^(https?:)\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?/i.exec(raw.trim());
  if (!m) return null;
  const protocol = m[1].toLowerCase();
  const host = m[2];
  const hostname = host.replace(/:\d+$/, '');
  const pathname = m[3] ?? '/';
  const searchParams: [string, string][] = [];
  if (m[4]) {
    for (const part of m[4].split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const k = eq >= 0 ? part.slice(0, eq) : part;
      const v = eq >= 0 ? part.slice(eq + 1) : '';
      try { searchParams.push([decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, ' '))]); }
      catch { searchParams.push([k, v]); }
    }
  }
  return { protocol, hostname, origin: `${protocol}//${host}`, pathname, searchParams };
}
function parseAdoFromParsedUrl(parsed: ParsedHttpUrl): RemoteTicketRef | null {
  const segs = parsed.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  let prefix: string[] = [];
  const wiIdx = segs.findIndex((s) => s.toLowerCase() === '_workitems');
  if (wiIdx >= 0 && /^(edit|view)$/i.test(segs[wiIdx + 1] ?? '') && /^\d+$/.test(segs[wiIdx + 2] ?? '')) {
    id = segs[wiIdx + 2];
    prefix = segs.slice(0, wiIdx);
  } else {
    for (const [k, v] of parsed.searchParams) {
      if (k.toLowerCase() === 'workitem' && /^\d+$/.test(v.trim())) {
        id = v.trim();
        const underIdx = segs.findIndex((s) => s.startsWith('_'));
        prefix = underIdx >= 0 ? segs.slice(0, underIdx) : segs;
        break;
      }
    }
  }
  if (!id) return null;
  let orgUrl = parsed.origin;
  let rawProject: string | undefined;
  if (parsed.hostname.toLowerCase() === 'dev.azure.com') {
    if (prefix.length >= 1) orgUrl = `${parsed.origin}/${prefix[0]}`;
    if (prefix.length >= 2) rawProject = prefix[1];
  } else if (prefix.length >= 2) {
    orgUrl = `${parsed.origin}/${prefix.slice(0, -1).join('/')}`;
    rawProject = prefix[prefix.length - 1];
  } else if (prefix.length === 1) {
    if (prefix[0].toLowerCase() === 'defaultcollection') orgUrl = `${parsed.origin}/${prefix[0]}`;
    else rawProject = prefix[0];
  }
  let project: string | undefined;
  if (rawProject) { try { project = decodeURIComponent(rawProject); } catch { project = rawProject; } }
  const url = project ? `${orgUrl}/${encodeURIComponent(project)}/_workitems/edit/${id}` : `${orgUrl}/_workitems/edit/${id}`;
  return { platform: 'ado', id, url, orgUrl, ...(project ? { project } : {}) };
}
function parseJiraFromParsedUrl(parsed: ParsedHttpUrl): RemoteTicketRef | null {
  const segs = parsed.pathname.split('/').filter(Boolean);
  let key: string | null = null;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i].toLowerCase();
    if ((s === 'browse' || s === 'issues') && JIRA_KEY_RE.test(segs[i + 1])) { key = segs[i + 1].toUpperCase(); break; }
  }
  if (!key) {
    for (const [k, v] of parsed.searchParams) {
      if (k.toLowerCase() === 'selectedissue' && JIRA_KEY_RE.test(v.trim())) { key = v.trim().toUpperCase(); break; }
    }
  }
  return key ? { platform: 'jira', id: key, url: `${parsed.origin}/browse/${key}`, site: parsed.hostname } : null;
}
export function parseRemoteTicketUrl(raw: string): RemoteTicketRef | null {
  if (!raw || typeof raw !== 'string') return null;
  for (const candidate of extractRemoteHttpUrls(raw)) {
    const parsed = parseHttpUrlParts(candidate);
    if (!parsed) continue;
    const ref = parseAdoFromParsedUrl(parsed) ?? parseJiraFromParsedUrl(parsed);
    if (ref) return ref;
  }
  return null;
}
interface ParsedFieldEntry { fieldKey?: string; value: string; }
interface ParsedSpecMetadata { frontmatter: ParsedFieldEntry[]; headers: ParsedFieldEntry[]; title?: string; }

function stripRemoteYamlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < line.length) i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line;
}

function unquoteRemoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try { return JSON.parse(trimmed) as string; } catch { return trimmed.slice(1, -1); }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function splitRemoteInlineYamlList(raw: string): string[] {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < inner.length) cur += ch + inner[++i];
      else { if (ch === quote) quote = null; cur += ch; }
    } else if (ch === '"' || ch === "'") { quote = ch; cur += ch; }
    else if (ch === ',') { if (cur.trim()) items.push(unquoteRemoteYamlScalar(cur)); cur = ''; }
    else cur += ch;
  }
  if (cur.trim()) items.push(unquoteRemoteYamlScalar(cur));
  return items;
}

function parseRemoteFrontmatterLines(fmLines: readonly string[]): ParsedFieldEntry[] {
  const entries: ParsedFieldEntry[] = [];
  const stack: { indent: number; key: string }[] = [];
  for (const rawLine of fmLines) {
    const cleaned = stripRemoteYamlComment(rawLine);
    if (!cleaned.trim()) continue;
    const expanded = cleaned.replace(/^\t+/, (tabs) => '  '.repeat(tabs.length));
    const indent = expanded.length - expanded.trimStart().length;
    const trimmed = expanded.trim();
    if (trimmed.startsWith('- ')) {
      while (stack.length > 0 && stack[stack.length - 1].indent > indent) stack.pop();
      const parentKey = stack.map((s) => s.key).join('.');
      if (!parentKey) continue;
      const body = trimmed.slice(2).trim();
      const nested = /^([A-Za-z0-9_.-]+):(?!\/\/)\s*(.+)$/.exec(body);
      if (nested) entries.push({ fieldKey: `${parentKey}.${nested[1]}`, value: unquoteRemoteYamlScalar(nested[2]) });
      else if (body) entries.push({ fieldKey: parentKey, value: unquoteRemoteYamlScalar(body) });
      continue;
    }
    const kv = /^([A-Za-z0-9_ .'"-]+?):(?!\/\/)\s*(.*)$/.exec(trimmed);
    if (!kv) continue;
    const keyPart = unquoteRemoteYamlScalar(kv[1]);
    const rest = kv[2].trim();
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const fullKey = stack.length > 0 ? `${stack.map((s) => s.key).join('.')}.${keyPart}` : keyPart;
    if (!rest || rest === '|' || rest === '>') stack.push({ indent, key: keyPart });
    else if (rest.startsWith('[') && rest.endsWith(']')) {
      for (const item of splitRemoteInlineYamlList(rest)) entries.push({ fieldKey: fullKey, value: item });
    } else entries.push({ fieldKey: fullKey, value: unquoteRemoteYamlScalar(rest) });
  }
  return entries;
}

function parseRemoteSpecMetadata(content: string): ParsedSpecMetadata {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  let bodyStart = 0;
  let frontmatter: ParsedFieldEntry[] = [];
  if (lines[0]?.trim() === '---') {
    const endIdx = lines.findIndex((line, idx) => idx > 0 && line.trim() === '---');
    if (endIdx > 0) {
      frontmatter = parseRemoteFrontmatterLines(lines.slice(1, endIdx));
      bodyStart = endIdx + 1;
    }
  }
  const headers: ParsedFieldEntry[] = [];
  let title: string | undefined;
  let inFence = false;
  let inHeaderRegion = true;
  for (let i = bodyStart; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^(```|~~~)/.test(trimmed)) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (/^##(?:\s|$)/.test(trimmed)) { inHeaderRegion = false; if (title) break; continue; }
    const h1 = /^#\s+(.+)$/.exec(trimmed);
    if (h1) { if (!title) title = h1[1].trim(); continue; }
    if (!inHeaderRegion || !trimmed) continue;
    const boldKv = /^(?:[-*>]\s+)?\*\*([^*:\n]+?):?\*\*\s*:?\s*(.+)$/.exec(trimmed);
    if (boldKv) { headers.push({ fieldKey: boldKv[1].trim(), value: boldKv[2].trim() }); continue; }
    const plainKv = /^(?:[-*>]\s+)?([A-Za-z][A-Za-z0-9 _.-]{0,40}):(?!\/\/)\s*(.+)$/.exec(trimmed);
    if (plainKv) { headers.push({ fieldKey: plainKv[1].trim(), value: plainKv[2].trim() }); continue; }
    headers.push({ value: trimmed });
  }
  return { frontmatter, headers, title };
}

function collectRemoteCandidates(
  entries: readonly ParsedFieldEntry[],
  sourceName: string,
  labelPrefix: string,
  platformFilter?: RemoteTrackerPlatform
): RemoteReferenceCandidate[] {
  const out: RemoteReferenceCandidate[] = [];
  for (const entry of entries) {
    if (isExcludedRelationKey(entry.fieldKey)) continue;
    for (const url of extractRemoteHttpUrls(entry.value)) {
      const parsed = parseRemoteTicketUrl(url);
      if (!parsed || (platformFilter && parsed.platform !== platformFilter)) continue;
      const ref: RemoteTicketRef = { ...parsed, source: sourceName };
      const label = entry.fieldKey ? (labelPrefix ? `${labelPrefix}: ${entry.fieldKey}` : entry.fieldKey) : (labelPrefix || sourceName);
      out.push({ ref, ...(entry.fieldKey ? { fieldKey: entry.fieldKey } : {}), label });
    }
  }
  return out;
}

function resolveRemoteCandidateList(
  rawCandidates: readonly RemoteReferenceCandidate[],
  preferredUrlField?: string
): RemoteReferenceResolution | null {
  if (rawCandidates.length === 0) return null;
  const target = preferredUrlField ? normalizeRemoteKey(preferredUrlField) : undefined;
  const preferred = target
    ? rawCandidates.find((c) => c.fieldKey && (c.fieldKey === preferredUrlField || normalizeRemoteKey(c.fieldKey) === target))
    : undefined;
  const seen = new Set<string>();
  const deduped: RemoteReferenceCandidate[] = [];
  for (const item of rawCandidates) {
    const key = `${item.ref.platform}:${item.ref.id}:${item.ref.url}`;
    if (!seen.has(key)) { seen.add(key); deduped.push(item); }
  }
  if (preferred) return { kind: 'resolved', ref: preferred.ref, candidates: deduped };
  if (deduped.length === 1) return { kind: 'resolved', ref: deduped[0].ref, candidates: deduped };
  return { kind: 'ambiguous', candidates: deduped };
}

function extractRemoteIdForPlatform(text: string, platform: RemoteTrackerPlatform): string | null {
  if (!text) return null;
  if (platform === 'jira') {
    for (const match of text.matchAll(JIRA_KEY_SEARCH_RE)) return match[1].toUpperCase();
    return null;
  }
  const explicit = ADO_EXPLICIT_ID_RE.exec(text);
  if (explicit) return explicit[1];
  const digits = /(?:^|[^A-Za-z0-9])(\d+)(?!\d)/.exec(text.trim());
  return digits ? digits[1] : null;
}

function applySavedRemoteRule(
  input: SpecReferenceInput,
  meta: ParsedSpecMetadata,
  rule: RemoteTrackerRule
): RemoteReferenceResolution | null {
  const targetField = rule.fieldKey ? normalizeRemoteKey(rule.fieldKey) : undefined;
  let id: string | null = null;
  const scan = (entries: readonly ParsedFieldEntry[]) => {
    for (const entry of entries) {
      if (isExcludedRelationKey(entry.fieldKey)) continue;
      if (targetField && (!entry.fieldKey || normalizeRemoteKey(entry.fieldKey) !== targetField)) continue;
      id = extractRemoteIdForPlatform(entry.value, rule.platform);
      if (id) break;
    }
  };
  if (rule.matchKind === 'frontmatter') scan(meta.frontmatter);
  else if (rule.matchKind === 'header') scan(meta.headers);
  else if (rule.matchKind === 'title' && meta.title) id = extractRemoteIdForPlatform(meta.title, rule.platform);
  else if (rule.matchKind === 'filename') {
    const base = input.path.split(/[\\/]/).pop() ?? input.path;
    id = extractRemoteIdForPlatform(base, rule.platform) ?? extractRemoteIdForPlatform(input.path, rule.platform);
  }
  if (!id) return null;
  const cleanBase = rule.baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) return null;
  const rawUrl = rule.platform === 'ado' ? `${cleanBase}/_workitems/edit/${id}` : `${cleanBase}/browse/${id.toUpperCase()}`;
  const parsed = parseRemoteTicketUrl(rawUrl);
  if (!parsed) return null;
  const ref: RemoteTicketRef = { ...parsed, source: 'rule' };
  return { kind: 'resolved', ref, candidates: [{ ref, ...(rule.fieldKey ? { fieldKey: rule.fieldKey } : {}), label: rule.fieldKey ?? rule.matchKind }] };
}

function detectSuggestedRemotePlatform(input: SpecReferenceInput, meta: ParsedSpecMetadata): RemoteTrackerPlatform | undefined {
  let hasAdo = false;
  let hasJira = false;
  const check = (text: string, key?: string) => {
    const nk = key ? normalizeRemoteKey(key) : '';
    if (nk === 'ado' || nk === 'azure_devops' || nk === 'work_item' || nk === 'workitem') hasAdo = true;
    if (nk === 'jira' || nk === 'jira_key' || nk === 'jira_id') hasJira = true;
    if (/\bAB#\d+\b/i.test(text) || /dev\.azure\.com|\.visualstudio\.com/i.test(text)) hasAdo = true;
    if (JIRA_KEY_SEARCH_RE.test(text) || /atlassian\.net/i.test(text)) hasJira = true;
    JIRA_KEY_SEARCH_RE.lastIndex = 0;
  };
  for (const e of meta.frontmatter) if (!isExcludedRelationKey(e.fieldKey)) check(e.value, e.fieldKey);
  for (const e of meta.headers) if (!isExcludedRelationKey(e.fieldKey)) check(e.value, e.fieldKey);
  if (meta.title) check(meta.title);
  check(input.path);
  return hasAdo && !hasJira ? 'ado' : hasJira && !hasAdo ? 'jira' : hasAdo ? 'ado' : hasJira ? 'jira' : undefined;
}

export function resolveSpecRemoteReference(
  input: SpecReferenceInput,
  config?: RemoteCommentsConfig
): RemoteReferenceResolution {
  if (config?.platform === 'disabled') return { kind: 'unresolved' };
  const platformFilter = config?.platform === 'ado' || config?.platform === 'jira' ? config.platform : undefined;
  const meta = parseRemoteSpecMetadata(input.content);
  const fmResult = resolveRemoteCandidateList(collectRemoteCandidates(meta.frontmatter, 'frontmatter', '', platformFilter), config?.preferredUrlField);
  if (fmResult) return fmResult;
  const headerEntries = meta.title ? [...meta.headers, { value: meta.title }] : meta.headers;
  const headerResult = resolveRemoteCandidateList(collectRemoteCandidates(headerEntries, 'header', 'Header', platformFilter), config?.preferredUrlField);
  if (headerResult) return headerResult;
  if (input.siblingFiles?.length) {
    const sibCandidates: RemoteReferenceCandidate[] = [];
    for (const sib of input.siblingFiles) {
      if (sib.path === input.path) continue;
      const sibMeta = parseRemoteSpecMetadata(sib.content);
      const sibName = sib.path.split(/[\\/]/).pop() ?? sib.path;
      sibCandidates.push(
        ...collectRemoteCandidates(sibMeta.frontmatter, 'sibling', sibName, platformFilter),
        ...collectRemoteCandidates(sibMeta.headers, 'sibling', sibName, platformFilter)
      );
    }
    const sibResult = resolveRemoteCandidateList(sibCandidates, config?.preferredUrlField);
    if (sibResult) return sibResult;
  }
  if (config?.rule && (!platformFilter || config.rule.platform === platformFilter)) {
    const ruleResult = applySavedRemoteRule(input, meta, config.rule);
    if (ruleResult) return ruleResult;
  }
  return { kind: 'unresolved', ...(!platformFilter ? { suggestedPlatform: detectSuggestedRemotePlatform(input, meta) } : {}) };
}

function containsExactRemoteTicketId(text: string, ref: RemoteTicketRef): boolean {
  if (!text) return false;
  const escaped = ref.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return ref.platform === 'jira'
    ? new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_-])`, 'i').test(text)
    : new RegExp(`(?<!\\d)${escaped}(?!\\d)`).test(text);
}

function deriveRemoteRuleBaseUrl(ref: RemoteTicketRef): string {
  if (ref.platform === 'ado') {
    const org = (ref.orgUrl ?? '').replace(/\/+$/, '');
    return ref.project ? `${org}/${encodeURIComponent(ref.project)}` : org;
  }
  const parsed = parseHttpUrlParts(ref.url);
  return parsed ? parsed.origin : (ref.site ? `https://${ref.site}` : '');
}

export function learnRemoteTrackerRule(
  input: SpecReferenceInput,
  pastedUrl: string,
  expectedPlatform?: RemoteTrackerPlatform
): LearnRuleResult {
  const parsedRef = parseRemoteTicketUrl(pastedUrl);
  if (!parsedRef) return { ok: false, reason: 'invalid_url', message: 'Could not recognize a valid Azure DevOps or Jira ticket URL.' };
  if (expectedPlatform && parsedRef.platform !== expectedPlatform) {
    return { ok: false, reason: 'wrong_platform', parsedRef, message: `Expected a ${expectedPlatform.toUpperCase()} URL, but got a ${parsedRef.platform.toUpperCase()} URL.` };
  }
  const baseUrl = deriveRemoteRuleBaseUrl(parsedRef);
  const meta = parseRemoteSpecMetadata(input.content);
  for (const [matchKind, entries] of [['frontmatter', meta.frontmatter], ['header', meta.headers]] as const) {
    for (const entry of entries) {
      if (!isExcludedRelationKey(entry.fieldKey) && containsExactRemoteTicketId(entry.value, parsedRef)) {
        return { ok: true, ref: parsedRef, rule: { platform: parsedRef.platform, baseUrl, matchKind, ...(entry.fieldKey ? { fieldKey: entry.fieldKey } : {}) } };
      }
    }
  }
  if (meta.title && containsExactRemoteTicketId(meta.title, parsedRef)) {
    return { ok: true, ref: parsedRef, rule: { platform: parsedRef.platform, baseUrl, matchKind: 'title' } };
  }
  if (containsExactRemoteTicketId(input.path, parsedRef)) {
    return { ok: true, ref: parsedRef, rule: { platform: parsedRef.platform, baseUrl, matchKind: 'filename' } };
  }
  return { ok: false, reason: 'no_match', parsedRef, message: `Ticket ID ${parsedRef.id} was not found in the spec frontmatter, header, title, or file path.` };
}

function remoteHtmlToPlainText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|blockquote|tr|pre)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeRemoteHtmlEntities(withBreaks).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function formatAdoCommentBody(rawHtmlOrText: string): { bodyHtml: string; bodyText: string; images: RemoteImageAttachment[] } {
  const raw = (rawHtmlOrText ?? '').trim();
  if (!raw) return { bodyHtml: '', bodyText: '', images: [] };
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    const paragraphs = raw.split(/\r?\n\r?\n+/).map((p) => `<p>${escapeRemoteHtmlAttr(p).replace(/\r?\n/g, '<br>')}</p>`);
    return { bodyHtml: paragraphs.join(''), bodyText: raw.replace(/\r\n/g, '\n').trim(), images: [] };
  }

  const images = extractAdoImagesFromHtml(raw);
  let imgIdx = 0;
  let cleaned = raw
    .replace(/\bdata-sb-remote-img\b/gi, 'data-blocked')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg)\b[^>]*\/?>/gi, '')
    .replace(/<img\b([^>]*)\/?>/gi, (_, attrs: string) => {
      const src = readRemoteHtmlAttr(attrs, 'src');
      const alt = readRemoteHtmlAttr(attrs, 'alt')?.trim();
      const safeSrc = src ? sanitizeRemoteHref(src, false) : null;
      const label = alt ? `View image in Azure DevOps (${alt})` : 'View image in Azure DevOps';
      if (safeSrc) {
        const token = images[imgIdx]?.token ?? `ado-img-${imgIdx}`;
        imgIdx += 1;
        return `<a href="${escapeRemoteHtmlAttr(safeSrc)}" data-sb-remote-img="${escapeRemoteHtmlAttr(token)}">${escapeRemoteHtmlAttr(label)}</a>`;
      }
      return alt ? `[Image: ${escapeRemoteHtmlAttr(alt)}]` : '[Image]';
    })
    .replace(/<div\b[^>]*>/gi, '<p>')
    .replace(/<\/div>/gi, '</p>');

  cleaned = cleaned.replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (full, tagRaw: string, attrs: string) => {
    const tag = tagRaw.toLowerCase();
    if (!SAFE_ADO_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return `</${tag}>`;
    if (tag === 'br') return '<br>';
    if (tag === 'a') {
      const href = readRemoteHtmlAttr(attrs, 'href');
      const safeHref = href ? sanitizeRemoteHref(href, true) : null;
      const imgToken = readRemoteHtmlAttr(attrs, 'data-sb-remote-img');
      const imgAttr = imgToken && /^ado-img-\d+$/.test(imgToken) ? ` data-remote-img="${imgToken}"` : '';
      return safeHref ? `<a href="${escapeRemoteHtmlAttr(safeHref)}" target="_blank" rel="noopener noreferrer"${imgAttr}>` : '<a>';
    }
    return `<${tag}>`;
  });

  cleaned = cleaned.replace(/<p>\s*<\/p>/gi, '').trim();
  return { bodyHtml: cleaned, bodyText: remoteHtmlToPlainText(cleaned), images };
}

interface AdfMark { type?: string; attrs?: Record<string, unknown>; }
interface AdfNode { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: AdfMark[]; content?: AdfNode[]; }
interface JiraFormatCtx { ticketUrl?: string; imgIdx: number; }

function applyRemoteAdfMarks(escapedText: string, marks?: readonly AdfMark[]): string {
  if (!marks?.length) return escapedText;
  let out = escapedText;
  for (const mark of marks) {
    if (mark.type === 'strong') out = `<strong>${out}</strong>`;
    else if (mark.type === 'em') out = `<em>${out}</em>`;
    else if (mark.type === 'code') out = `<code>${out}</code>`;
    else if (mark.type === 'link') {
      const href = typeof mark.attrs?.href === 'string' ? sanitizeRemoteHref(mark.attrs.href, true) : null;
      if (href) out = `<a href="${escapeRemoteHtmlAttr(href)}" target="_blank" rel="noopener noreferrer">${out}</a>`;
    }
  }
  return out;
}

function collectRemoteAdfText(node: AdfNode): string {
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  return (node.content ?? []).map(collectRemoteAdfText).join('');
}

function renderRemoteAdfNode(node: AdfNode, ctx: JiraFormatCtx): { html: string; text: string } {
  const children = (node.content ?? []).map((child) => renderRemoteAdfNode(child, ctx));
  const ch = children.map((c) => c.html).join('');
  const ct = children.map((c) => c.text).join('');
  switch (node.type) {
    case 'doc': return { html: ch, text: ct.replace(/\n{3,}/g, '\n\n').trim() };
    case 'paragraph': return { html: `<p>${ch}</p>`, text: `${ct}\n` };
    case 'text': {
      const raw = typeof node.text === 'string' ? node.text : '';
      return { html: applyRemoteAdfMarks(escapeRemoteHtmlAttr(raw), node.marks), text: raw };
    }
    case 'hardBreak': return { html: '<br>', text: '\n' };
    case 'heading': {
      const lvl = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 3) || 3));
      return { html: `<h${lvl}>${ch}</h${lvl}>`, text: `${ct}\n` };
    }
    case 'bulletList': return { html: `<ul>${ch}</ul>`, text: ct };
    case 'orderedList': return { html: `<ol>${ch}</ol>`, text: ct };
    case 'listItem': return { html: `<li>${ch}</li>`, text: `- ${ct.trim()}\n` };
    case 'codeBlock': {
      const code = collectRemoteAdfText(node);
      return { html: `<pre><code>${escapeRemoteHtmlAttr(code)}</code></pre>`, text: `${code}\n` };
    }
    case 'blockquote':
      return { html: `<blockquote>${ch}</blockquote>`, text: `${ct.trim().split('\n').map((l) => `> ${l}`).join('\n')}\n` };
    case 'mention': {
      const raw = typeof node.attrs?.text === 'string' ? node.attrs.text : `@${String(node.attrs?.id ?? 'user')}`;
      const m = raw.startsWith('@') ? raw : `@${raw}`;
      return { html: `<strong>${escapeRemoteHtmlAttr(m)}</strong>`, text: m };
    }
    case 'inlineCard': {
      const rawUrl = typeof node.attrs?.url === 'string' ? node.attrs.url : '';
      const safe = sanitizeRemoteHref(rawUrl, false);
      return safe
        ? { html: `<a href="${escapeRemoteHtmlAttr(safe)}" target="_blank" rel="noopener noreferrer">${escapeRemoteHtmlAttr(safe)}</a>`, text: safe }
        : { html: escapeRemoteHtmlAttr(rawUrl), text: rawUrl };
    }
    case 'mediaSingle':
    case 'mediaGroup': return { html: `<p>${ch}</p>`, text: `${ct.trim()}\n` };
    case 'media': {
      const mediaUrl = typeof node.attrs?.url === 'string' ? resolveJiraImageUrl(node.attrs.url, ctx.ticketUrl) : null;
      const mediaId = typeof node.attrs?.id === 'string' ? node.attrs.id.trim() : '';
      const safe = mediaUrl ?? (ctx.ticketUrl ? sanitizeRemoteHref(ctx.ticketUrl, false) : null);
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt.trim() : '';
      const label = alt ? `View attachment in Jira (${alt})` : 'View attachment in Jira';
      const imgAttr = mediaUrl || mediaId ? ` data-remote-img="jira-img-${ctx.imgIdx++}"` : '';
      return safe
        ? { html: `<a href="${escapeRemoteHtmlAttr(safe)}" target="_blank" rel="noopener noreferrer"${imgAttr}>${escapeRemoteHtmlAttr(label)}</a>`, text: label }
        : { html: `<span${imgAttr}>${escapeRemoteHtmlAttr(label)}</span>`, text: label };
    }
    case 'rule': return { html: '<hr>', text: '---\n' };
    default: return typeof node.text === 'string' ? { html: escapeRemoteHtmlAttr(node.text), text: node.text } : { html: ch, text: ct };
  }
}

function formatJiraInlineMarkdown(line: string, ctx: JiraFormatCtx): { html: string; text: string } {
  const codeTokens: string[] = [];
  const linkTokens: string[] = [];
  let textVersion = line;
  const pushLink = (urlRaw: string, label: string, allowMailto: boolean, imgToken?: string) => {
    const safeUrl = sanitizeRemoteHref(urlRaw, allowMailto);
    const imgAttr = imgToken ? ` data-remote-img="${escapeRemoteHtmlAttr(imgToken)}"` : '';
    const fallback = imgAttr ? `<span${imgAttr}>${escapeRemoteHtmlAttr(label)}</span>` : escapeRemoteHtmlAttr(label);
    linkTokens.push(safeUrl ? `<a href="${escapeRemoteHtmlAttr(safeUrl)}" target="_blank" rel="noopener noreferrer"${imgAttr}>${escapeRemoteHtmlAttr(label)}</a>` : fallback);
    return `\u0000LINK${linkTokens.length - 1}\u0000`;
  };
  let working = line.replace(/`([^`]+)`/g, (_, code: string) => {
    codeTokens.push(`<code>${escapeRemoteHtmlAttr(code)}</code>`);
    return `\u0000CODE${codeTokens.length - 1}\u0000`;
  });
  working = working.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, altRaw: string, urlRaw: string) => {
    const alt = altRaw.trim();
    const label = alt ? `View attachment in Jira (${alt})` : 'View attachment in Jira';
    const resolvedImg = resolveJiraImageUrl(urlRaw, ctx.ticketUrl);
    const target = resolvedImg ?? (ctx.ticketUrl ?? '');
    const imgToken = resolvedImg ? `jira-img-${ctx.imgIdx++}` : undefined;
    textVersion = textVersion.replace(`![${altRaw}](${urlRaw})`, label);
    return pushLink(target, label, false, imgToken);
  });
  working = working.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, labelRaw: string, urlRaw: string) => {
    textVersion = textVersion.replace(`[${labelRaw}](${urlRaw})`, labelRaw);
    return pushLink(urlRaw, labelRaw, true);
  });
  working = working.replace(/(^|[\s(])(https?:\/\/[^\s<>"'`)]+)/gi, (_, lead: string, urlRaw: string) => {
    return sanitizeRemoteHref(urlRaw, false) ? `${lead}${pushLink(urlRaw, urlRaw, false)}` : `${lead}${urlRaw}`;
  });
  const html = escapeRemoteHtmlAttr(working)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|\W)_([^_\n]+)_(?=$|\W)/g, '$1<em>$2</em>')
    .replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] ?? '')
    .replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)] ?? '');
  textVersion = textVersion
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2').replace(/(^|\W)_([^_\n]+)_(?=$|\W)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1');
  return { html, text: textVersion };
}

function formatJiraMarkdownString(raw: string, ticketUrl?: string): { bodyHtml: string; bodyText: string; images: RemoteImageAttachment[] } {
  const trimmed = raw.trim();
  if (!trimmed) return { bodyHtml: '', bodyText: '', images: [] };
  const lines = trimmed.split(/\r?\n/);
  const htmlParts: string[] = [];
  const textParts: string[] = [];
  const ctx: JiraFormatCtx = { ticketUrl, imgIdx: 0 };
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (/^```/.test(line.trim())) {
      const codeLines: string[] = [];
      for (i += 1; i < lines.length && !/^```/.test(lines[i].trim()); i++) codeLines.push(lines[i]);
      if (i < lines.length) i += 1;
      const code = codeLines.join('\n');
      htmlParts.push(`<pre><code>${escapeRemoteHtmlAttr(code)}</code></pre>`);
      textParts.push(code);
    } else if (/^(#{1,6})\s+(.+)$/.test(line.trim())) {
      const [, hashes, rest] = /^(#{1,6})\s+(.+)$/.exec(line.trim())!;
      const inline = formatJiraInlineMarkdown(rest, ctx);
      htmlParts.push(`<h${hashes.length}>${inline.html}</h${hashes.length}>`);
      textParts.push(inline.text);
      i += 1;
    } else if (/^\s*>\s?/.test(line)) {
      const qHtml: string[] = [];
      for (; i < lines.length && /^\s*>\s?/.test(lines[i]); i++) {
        const inline = formatJiraInlineMarkdown(lines[i].replace(/^\s*>\s?/, ''), ctx);
        qHtml.push(inline.html); textParts.push(`> ${inline.text}`);
      }
      htmlParts.push(`<blockquote><p>${qHtml.join('<br>')}</p></blockquote>`);
    } else if (/^\s*(?:[-+*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const re = ordered ? /^\s*\d+\.\s+/ : /^\s*[-+*]\s+/;
      const itemsHtml: string[] = [];
      for (let num = 1; i < lines.length && re.test(lines[i]); i++, num++) {
        const inline = formatJiraInlineMarkdown(lines[i].replace(re, ''), ctx);
        itemsHtml.push(`<li>${inline.html}</li>`);
        textParts.push(`${ordered ? `${num}.` : '-'} ${inline.text}`);
      }
      htmlParts.push(ordered ? `<ol>${itemsHtml.join('')}</ol>` : `<ul>${itemsHtml.join('')}</ul>`);
    } else {
      const pHtml: string[] = [];
      const pText: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(?:```|#{1,6}\s|\s*>\s?|\s*(?:[-+*]|\d+\.)\s)/.test(lines[i])) {
        const inline = formatJiraInlineMarkdown(lines[i], ctx);
        pHtml.push(inline.html); pText.push(inline.text); i += 1;
      }
      htmlParts.push(`<p>${pHtml.join('<br>')}</p>`);
      textParts.push(pText.join('\n'));
    }
  }
  return { bodyHtml: htmlParts.join(''), bodyText: textParts.join('\n').trim(), images: extractJiraImagesFromAdfOrMarkdown(raw, ticketUrl) };
}

export function formatJiraCommentBody(rawBody: unknown, ticketUrl?: string): { bodyHtml: string; bodyText: string; images: RemoteImageAttachment[] } {
  if (rawBody === null || rawBody === undefined) return { bodyHtml: '', bodyText: '', images: [] };
  if (typeof rawBody === 'string') return formatJiraMarkdownString(rawBody, ticketUrl);
  if (typeof rawBody === 'object') {
    const rendered = renderRemoteAdfNode(rawBody as AdfNode, { ticketUrl, imgIdx: 0 });
    return { bodyHtml: rendered.html.trim(), bodyText: rendered.text.trim(), images: extractJiraImagesFromAdfOrMarkdown(rawBody, ticketUrl) };
  }
  return formatJiraMarkdownString(String(rawBody), ticketUrl);
}

export function formatRemoteCommentForChat(
  specPath: string,
  ticket: RemoteTicketRef,
  comment: RemoteCommentItem,
  parentComment?: RemoteCommentItem
): string {
  const cleanSpecPath = specPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const platformLabel = ticket.platform === 'ado' ? 'Azure DevOps' : 'Jira';
  const ticketLabel = ticket.platform === 'ado' ? `#${ticket.id}` : ticket.id;
  const quoteLines = (text: string) => (text || '').trim().split(/\r?\n/).map((line) => (line === '' ? '>' : `> ${line}`));
  const lines = [
    `@${cleanSpecPath}`,
    `Remote comment from ${platformLabel} ${ticketLabel} (${ticket.url})`,
    ...(comment.url && comment.url !== ticket.url ? [`Comment link: ${comment.url}`] : []),
  ];
  if (parentComment) {
    lines.push(`In reply to ${parentComment.author}:`, ...quoteLines(parentComment.bodyText), '');
  }
  lines.push(`Author: ${comment.author} | Date: ${comment.createdAt}`, ...quoteLines(comment.bodyText));
  return lines.join('\n');
}
