import {
  learnRemoteTrackerRule,
  resolveSpecRemoteReference,
  type RemoteCliAction,
  type RemoteCliActionResult,
  type RemoteCliErrorCode,
  type RemoteCliStatus,
  type RemoteCommentItem,
  type RemoteCommentsConfig,
  type RemoteCommentsFetchResult,
  type RemoteReferenceCandidate,
  type RemoteReferenceResolution,
  type RemoteTicketRef,
  type RemoteTrackerPlatform,
  type SpecReferenceInput,
} from '../../../shared/src/remoteComments.ts';
import type { RemoteCommentPostPayload, RemoteCommentPostResult, RemoteImageFetchRequest, RemoteImageFetchResult, RemotePastedImage } from '../../../shared/src/remoteCommentsReply.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { buildCommentsSectionHeader } from './commentsSectionHeader.ts';
import { iconSvg, type IconName } from './icons.ts';
import { placeBelow, watchPopup } from './popup.ts';
import { createRemoteCommentsComposer, type RemoteComposerTarget } from './remoteCommentsComposer.ts';
import { buildRemoteCommentRowEl, sanitizeRemoteCommentHtml } from './remoteCommentsInlineImages.ts';

export { sanitizeRemoteCommentHtml };

export interface RemoteCommentsSectionDeps {
  getConfig: () => RemoteCommentsConfig;
  saveConfig: (next: RemoteCommentsConfig) => void;
  checkStatus: (platform: RemoteTrackerPlatform) => Promise<RemoteCliStatus>;
  fetchComments: (ticket: RemoteTicketRef, options?: { forceRefresh?: boolean }) => Promise<RemoteCommentsFetchResult>;
  runAction: (platform: RemoteTrackerPlatform, action: RemoteCliAction) => Promise<RemoteCliActionResult>;
  fetchImage?: (req: RemoteImageFetchRequest) => Promise<RemoteImageFetchResult>;
  postComment?: (payload: RemoteCommentPostPayload) => Promise<RemoteCommentPostResult>;
  openExternalUrl: (url: string) => void;
  citeToAi: (text: string, specPath: string) => void;
  canSendToChat: () => boolean;
  onCountChange?: (count: number) => void;
}

export interface RemoteCommentsViewContext { specPath: string; specContent: string; siblingFiles: readonly { path: string; content: string }[]; }
export interface RemoteCommentsSectionController { update(host: HTMLElement | null, context: RemoteCommentsViewContext | null): void; onWindowFocus(): void; clear(): void; }
export interface RemoteCommentThread { root: RemoteCommentItem; replies: RemoteCommentItem[]; }
interface ActionFeedback { blocked?: boolean; message: string; installDocUrl?: string; }

interface RemoteSectionState {
  host: HTMLElement | null; context: RemoteCommentsViewContext | null; rootEl: HTMLElement | null;
  loadGen: number; lastContextSig: string; cliStatus: RemoteCliStatus | null;
  activeTicket: RemoteTicketRef | null; manualTicket: RemoteTicketRef | null;
  comments: RemoteCommentItem[] | null; loadedTicketKey: string; expandedThreads: Set<string>;
  isCheckingStatus: boolean; isFetchingComments: boolean; awaitingAuth: boolean;
  busyAction: RemoteCliAction | null; actionFeedback: ActionFeedback | null;
  fetchError: string | null; learnError: string | null; ruleUrlDraft: string;
  closeOverflowMenu: (() => void) | null;
  /** The user's own open or closed choice, kept while this spec is open. */
  userCollapsed: boolean | undefined; fetchingKey: string;
  composerOpen: boolean; composerTarget: RemoteComposerTarget | null; composerText: string;
  composerImages: RemotePastedImage[]; composerBusy: boolean; composerError: string | null;
  imageCache: Map<string, string | null>;
}

function remoteEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function remoteActionBtn(
  doc: Document,
  label: string,
  className: string,
  onClick: () => void,
  disabled = false,
  icon?: IconName
): HTMLButtonElement {
  const btn = remoteEl(doc, 'button', className);
  btn.type = 'button';
  btn.title = label;
  btn.disabled = disabled;
  if (icon) btn.innerHTML = `${iconSvg(icon, 12)}<span>${escapeHtml(label)}</span>`;
  else btn.textContent = label;
  btn.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return btn;
}

function remoteIconBtn(
  doc: Document,
  icon: IconName,
  label: string,
  onClick: (btn: HTMLButtonElement) => void,
  disabled = false
): HTMLButtonElement {
  const btn = remoteEl(doc, 'button', 'sb-icon-btn is-sm');
  btn.type = 'button';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  btn.disabled = disabled;
  btn.innerHTML = iconSvg(icon, 14);
  btn.addEventListener('click', (e) => { e.stopPropagation(); onClick(btn); });
  return btn;
}

function remotePlatformLabel(platform: RemoteTrackerPlatform | undefined): string {
  return platform === 'ado' ? 'Azure DevOps' : platform === 'jira' ? 'Jira' : 'Remote Backlog';
}

function remoteInstallGuideUrl(platform: RemoteTrackerPlatform, customUrl?: string): string {
  if (customUrl && /^https?:\/\//i.test(customUrl)) return customUrl;
  return platform === 'ado'
    ? 'https://learn.microsoft.com/cli/azure/install-azure-cli'
    : 'https://developer.atlassian.com/cloud/jira/platform/';
}

export function formatRemoteTicketKey(ticket: Pick<RemoteTicketRef, 'platform' | 'id'>): string {
  return ticket.platform === 'ado' ? `AB#${ticket.id}` : ticket.id;
}

export function groupRemoteCommentThreads(comments: readonly RemoteCommentItem[]): RemoteCommentThread[] {
  const byId = new Map<string, RemoteCommentItem>();
  for (const item of comments) {
    if (item.id) byId.set(item.id, item);
  }
  const resolveRootId = (item: RemoteCommentItem): string | null => {
    let pid: string | undefined = item.parentId;
    if (!pid || pid === item.id || !byId.has(pid)) return null;
    const seen = new Set<string>([item.id]);
    let rootId = pid;
    while (pid && byId.has(pid) && !seen.has(pid)) {
      seen.add(pid);
      rootId = pid;
      const next: string | undefined = byId.get(pid)?.parentId;
      if (!next || next === pid || !byId.has(next)) break;
      pid = next;
    }
    return rootId === item.id ? null : rootId;
  };

  const threads: RemoteCommentThread[] = [];
  const byRootId = new Map<string, RemoteCommentThread>();
  const orphanReplies: Array<{ rootId: string; item: RemoteCommentItem }> = [];

  for (const item of comments) {
    const rootId = resolveRootId(item);
    if (!rootId) {
      const thread: RemoteCommentThread = { root: item, replies: [] };
      threads.push(thread);
      if (item.id) byRootId.set(item.id, thread);
    } else {
      const existing = byRootId.get(rootId);
      if (existing) existing.replies.push(item);
      else orphanReplies.push({ rootId, item });
    }
  }
  for (const { rootId, item } of orphanReplies) {
    const target = byRootId.get(rootId);
    if (target) target.replies.push(item);
    else threads.push({ root: item, replies: [] });
  }
  return threads;
}

function isRemoteCliReady(status: RemoteCliStatus | null): boolean {
  if (!status || !status.installed || status.errorCode === 'cli_missing') return false;
  if (status.platform === 'ado' && (status.extensionInstalled === false || status.errorCode === 'ado_extension_missing')) return false;
  return Boolean(status.authenticated && status.errorCode !== 'not_authenticated');
}

function describeRemoteFetchError(code?: RemoteCliErrorCode): string {
  const map: Partial<Record<RemoteCliErrorCode, string>> = {
    not_found: 'Ticket was not found or you do not have access to it.',
    permission_denied: 'Permission denied while reading comments for this ticket.',
    timeout: 'Timed out while loading comments from the CLI.',
    not_authenticated: 'Your CLI session is not signed in.',
    cli_missing: 'The required backlog CLI is not installed.',
    ado_extension_missing: 'The azure-devops CLI extension is not installed.',
  };
  return (code && map[code]) || 'Could not load remote comments.';
}

function toSpecReferenceInput(context: RemoteCommentsViewContext): SpecReferenceInput {
  return { path: context.specPath, content: context.specContent, siblingFiles: context.siblingFiles };
}

function buildRemoteContextSignature(context: RemoteCommentsViewContext, config: RemoteCommentsConfig): string {
  const siblings = context.siblingFiles.map((s) => `${s.path}:${s.content}`).join('\n---\n');
  return JSON.stringify({ specPath: context.specPath, specContent: context.specContent, siblings, config });
}

function remoteTicketCacheKey(ticket: RemoteTicketRef): string {
  return `${ticket.platform}:${ticket.id}:${ticket.url}`;
}

function buildRemoteHeaderEl(doc: Document, opts: {
  platform: RemoteTrackerPlatform | undefined; collapsed: boolean; ticket: RemoteTicketRef | null;
  commentCount: number | null; busy: boolean;
  onToggleCollapse: () => void; onOpenExternal: (url: string) => void;
  onAdd: (() => void) | null; onOpenOverflowMenu: (anchor: HTMLButtonElement) => void;
}): HTMLElement {
  let link: HTMLAnchorElement | null = null;
  if (opts.ticket) {
    link = remoteEl(doc, 'a', 'sb-remote-ticket-link sb-truncate', formatRemoteTicketKey(opts.ticket));
    link.href = opts.ticket.url;
    link.title = `Open ${formatRemoteTicketKey(opts.ticket)} in ${remotePlatformLabel(opts.platform)}`;
    link.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); opts.onOpenExternal(opts.ticket!.url); });
  }
  const actions: HTMLElement[] = [];
  if (opts.busy) {
    const spinner = remoteEl(doc, 'span', 'sb-remote-spinner');
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-label', 'Loading');
    actions.push(spinner);
  }
  if (opts.platform) {
    const moreBtn = remoteIconBtn(doc, 'more', 'More actions', (btn) => opts.onOpenOverflowMenu(btn));
    moreBtn.setAttribute('aria-haspopup', 'menu'); moreBtn.setAttribute('aria-expanded', 'false');
    actions.push(moreBtn);
  }
  // Last, so it stays at the edge while the menu button is hidden.
  if (opts.onAdd) actions.push(remoteIconBtn(doc, 'plus', 'Add comment', opts.onAdd));
  return buildCommentsSectionHeader(doc, {
    label: remotePlatformLabel(opts.platform), collapsed: opts.collapsed, count: opts.commentCount,
    countLabel: `${opts.commentCount} remote comments`, onToggle: opts.onToggleCollapse, link, actions,
  });
}

function buildPlatformPickerCard(doc: Document, suggestedPlatform: RemoteTrackerPlatform | undefined, onSelect: (platform: RemoteTrackerPlatform) => void, onDisable: () => void): HTMLElement {
  const panel = remoteEl(doc, 'div', 'sb-remote-panel');
  const choices = remoteEl(doc, 'div', 'sb-remote-platform-choices');
  for (const item of [{ id: 'ado' as const, label: 'Azure DevOps', cli: 'az' }, { id: 'jira' as const, label: 'Jira', cli: 'twg' }]) {
    const btn = remoteEl(doc, 'button', 'sb-btn sb-remote-platform-btn'); btn.type = 'button';
    const left = remoteEl(doc, 'span', 'sb-remote-platform-btn-label');
    left.append(remoteEl(doc, 'span', undefined, item.label), remoteEl(doc, 'code', 'sb-remote-platform-cli', item.cli));
    btn.appendChild(left);
    if (suggestedPlatform === item.id) btn.appendChild(remoteEl(doc, 'span', 'sb-remote-detected-hint', 'Link found'));
    btn.addEventListener('click', () => onSelect(item.id));
    choices.appendChild(btn);
  }
  panel.append(
    remoteEl(doc, 'div', 'sb-remote-panel-title', 'Show comments from your backlog platform'),
    remoteEl(doc, 'p', 'sb-remote-panel-desc', 'Choose the tracker linked to specs in this workspace.'),
    choices, remoteActionBtn(doc, 'Disable for this workspace', 'sb-remote-quiet-btn', onDisable)
  );
  return panel;
}

function buildCliStatusCard(doc: Document, opts: {
  platform: RemoteTrackerPlatform; status: RemoteCliStatus; busyAction: RemoteCliAction | null;
  awaitingAuth: boolean; feedback: ActionFeedback | null;
  onRunAction: (action: RemoteCliAction) => void; onCheckAgain: () => void;
  onOpenGuide: (url: string) => void; onDisable: () => void;
}): HTMLElement {
  const missingCli = !opts.status.installed || opts.status.errorCode === 'cli_missing';
  const missingExt = opts.platform === 'ado' && (opts.status.extensionInstalled === false || opts.status.errorCode === 'ado_extension_missing');
  const notSignedIn = !opts.status.authenticated || opts.status.errorCode === 'not_authenticated';
  const busy = opts.busyAction !== null;
  const panel = remoteEl(doc, 'div', opts.feedback?.blocked ? 'sb-remote-panel is-warning' : opts.feedback ? 'sb-remote-panel is-error' : 'sb-remote-panel');
  const actions = remoteEl(doc, 'div', 'sb-remote-panel-actions');
  let titleText = `Could not check ${remotePlatformLabel(opts.platform)} CLI`;
  let descText = opts.status.message || 'Check your CLI setup and try again.';
  if (missingCli) {
    titleText = opts.platform === 'ado' ? 'Azure CLI (az) is not installed' : 'Atlassian TWG CLI (twg) is not installed';
    descText = opts.platform === 'ado' ? 'Install the Azure CLI (az) to read Azure DevOps work item comments.' : 'Install the Atlassian TWG CLI (twg) to read Jira ticket comments.';
    actions.append(
      remoteActionBtn(doc, opts.busyAction === 'install_cli' ? 'Installing...' : 'Install CLI', 'sb-btn sb-btn-compact primary', () => opts.onRunAction('install_cli'), busy),
      remoteActionBtn(doc, 'Install guide', 'sb-btn sb-btn-compact', () => opts.onOpenGuide(remoteInstallGuideUrl(opts.platform, opts.feedback?.installDocUrl)), false, 'external'),
      remoteActionBtn(doc, 'Check again', 'sb-btn sb-btn-compact', opts.onCheckAgain, busy)
    );
  } else if (missingExt) {
    titleText = 'Azure DevOps extension is missing';
    descText = 'Install the azure-devops CLI add-on so Azure CLI can fetch work item comments.';
    actions.append(
      remoteActionBtn(doc, opts.busyAction === 'install_ado_extension' ? 'Installing...' : 'Install extension', 'sb-btn sb-btn-compact primary', () => opts.onRunAction('install_ado_extension'), busy),
      remoteActionBtn(doc, 'Check again', 'sb-btn sb-btn-compact', opts.onCheckAgain, busy)
    );
  } else if (notSignedIn) {
    titleText = `Sign in to ${remotePlatformLabel(opts.platform)}`;
    descText = opts.awaitingAuth ? 'Finish signing in in the opened window or terminal, then return here or click Refresh.' : `Sign in with ${opts.platform === 'ado' ? 'az' : 'twg'} to load comments for linked tickets.`;
    actions.append(
      remoteActionBtn(doc, opts.busyAction === 'login' ? 'Signing in...' : 'Sign in', 'sb-btn sb-btn-compact primary', () => opts.onRunAction('login'), busy),
      remoteActionBtn(doc, 'Refresh', 'sb-btn sb-btn-compact', opts.onCheckAgain, busy)
    );
  } else {
    actions.appendChild(remoteActionBtn(doc, 'Check again', 'sb-btn sb-btn-compact primary', opts.onCheckAgain, busy));
  }
  panel.append(remoteEl(doc, 'div', 'sb-remote-panel-title', titleText), remoteEl(doc, 'p', 'sb-remote-panel-desc', descText));
  const noteMessage = opts.feedback?.message || (missingCli && opts.status.message ? opts.status.message : '');
  if (noteMessage) panel.appendChild(remoteEl(doc, 'div', opts.feedback?.blocked ? 'sb-remote-blocked-note' : 'sb-remote-error-note', noteMessage));
  panel.appendChild(actions);
  if (missingCli || missingExt) panel.appendChild(remoteActionBtn(doc, 'Disable for this workspace', 'sb-remote-quiet-btn', opts.onDisable));
  return panel;
}

function buildAmbiguousPickerCard(doc: Document, platform: RemoteTrackerPlatform, candidates: readonly RemoteReferenceCandidate[], onPick: (candidate: RemoteReferenceCandidate) => void): HTMLElement {
  const panel = remoteEl(doc, 'div', 'sb-remote-panel');
  const list = remoteEl(doc, 'div', 'sb-remote-picker-list');
  for (const candidate of candidates) {
    const btn = remoteEl(doc, 'button', 'sb-btn sb-remote-picker-item'); btn.type = 'button';
    btn.append(remoteEl(doc, 'span', 'sb-remote-picker-field', candidate.label), remoteEl(doc, 'span', 'sb-remote-picker-ticket', formatRemoteTicketKey(candidate.ref)));
    btn.addEventListener('click', () => onPick(candidate));
    list.appendChild(btn);
  }
  panel.append(remoteEl(doc, 'div', 'sb-remote-panel-title', 'Multiple ticket links found'), remoteEl(doc, 'p', 'sb-remote-panel-desc', `Choose which field owns this spec's ${remotePlatformLabel(platform)} ticket.`), list);
  return panel;
}

function buildRuleLearningCard(doc: Document, platform: RemoteTrackerPlatform, draftUrl: string, errorMessage: string | null, onDraftChange: (value: string) => void, onMatch: (url: string) => void): HTMLElement {
  const panel = remoteEl(doc, 'div', errorMessage ? 'sb-remote-panel is-error' : 'sb-remote-panel');
  const form = remoteEl(doc, 'form', 'sb-remote-rule-form');
  const row = remoteEl(doc, 'div', 'sb-remote-input-row');
  const input = remoteEl(doc, 'input', errorMessage ? 'sb-remote-input is-error' : 'sb-remote-input');
  input.type = 'url';
  input.placeholder = 'Paste one ticket URL for this spec';
  input.setAttribute('aria-label', 'Paste one ticket URL for this spec');
  input.value = draftUrl;
  input.addEventListener('input', () => onDraftChange(input.value));

  const submit = remoteEl(doc, 'button', 'sb-btn sb-btn-compact primary', 'Match');
  submit.type = 'submit';
  row.append(input, submit);
  form.appendChild(row);
  if (errorMessage) form.appendChild(remoteEl(doc, 'div', 'sb-remote-error-note', errorMessage));
  form.addEventListener('submit', (e) => { e.preventDefault(); onMatch(input.value.trim()); });
  panel.append(
    remoteEl(doc, 'div', 'sb-remote-panel-title', `Match a ${remotePlatformLabel(platform)} ticket`),
    remoteEl(doc, 'p', 'sb-remote-panel-desc', 'No ticket URL was found in this spec. Paste one ticket URL to teach this workspace how to match specs.'),
    form
  );
  return panel;
}

export function createRemoteCommentsSection(deps: RemoteCommentsSectionDeps): RemoteCommentsSectionController {
  const s: RemoteSectionState = {
    host: null, context: null, rootEl: null, loadGen: 0, lastContextSig: '',
    cliStatus: null, activeTicket: null, manualTicket: null, comments: null, loadedTicketKey: '',
    expandedThreads: new Set(), isCheckingStatus: false, isFetchingComments: false, awaitingAuth: false,
    busyAction: null, actionFeedback: null, fetchError: null, learnError: null, ruleUrlDraft: '',
    closeOverflowMenu: null, userCollapsed: undefined, fetchingKey: '',
    composerOpen: false, composerTarget: null, composerText: '', composerImages: [], composerBusy: false, composerError: null,
    imageCache: new Map(),
  };

  const resetSpecState = (keepCliStatus: boolean) => {
    s.expandedThreads.clear();
    Object.assign(s, { activeTicket: null, manualTicket: null, comments: null, loadedTicketKey: '', fetchError: null, learnError: null, ruleUrlDraft: '', isFetchingComments: false, userCollapsed: undefined, composerOpen: false, composerTarget: null, composerText: '', composerImages: [], composerBusy: false, composerError: null });
    if (!keepCliStatus) {
      s.imageCache.clear();
      Object.assign(s, { cliStatus: null, isCheckingStatus: false, awaitingAuth: false, busyAction: null, actionFeedback: null });
    }
  };

  const resolveForCurrent = (config: RemoteCommentsConfig): RemoteReferenceResolution => {
    if (!s.context) return { kind: 'unresolved' };
    const base = resolveSpecRemoteReference(toSpecReferenceInput(s.context), config);
    if (base.kind === 'ambiguous' && s.manualTicket && config.platform === s.manualTicket.platform) {
      return { kind: 'resolved', ref: s.manualTicket, candidates: base.candidates };
    }
    return base;
  };

  const fetchForTicket = async (ticket: RemoteTicketRef, forceRefresh: boolean, gen: number) => {
    s.activeTicket = ticket; s.isFetchingComments = true; s.fetchError = null; s.fetchingKey = remoteTicketCacheKey(ticket);
    render();
    try {
      const res = await deps.fetchComments(ticket, forceRefresh ? { forceRefresh: true } : undefined);
      if (gen !== s.loadGen) return;
      s.isFetchingComments = false;
      if (!res.ok) {
        if (res.errorCode === 'cli_missing' || res.errorCode === 'ado_extension_missing' || res.errorCode === 'not_authenticated') {
          s.cliStatus = {
            platform: ticket.platform,
            installed: res.errorCode !== 'cli_missing',
            extensionInstalled: ticket.platform === 'ado' ? res.errorCode !== 'ado_extension_missing' : undefined,
            authenticated: res.errorCode !== 'not_authenticated' && res.errorCode !== 'cli_missing',
            errorCode: res.errorCode, message: res.errorMessage,
          };
          s.comments = null; s.loadedTicketKey = '';
        } else s.fetchError = res.errorMessage || describeRemoteFetchError(res.errorCode);
      } else {
        s.activeTicket = res.ticket; s.comments = res.comments; s.loadedTicketKey = remoteTicketCacheKey(res.ticket); s.fetchError = null;
      }
      render();
    } catch (err) {
      if (gen !== s.loadGen) return;
      s.isFetchingComments = false;
      s.fetchError = err instanceof Error ? err.message : 'Could not load remote comments.';
      render();
    }
  };

  const ensureLoaded = async (forceRefresh = false) => {
    const config = deps.getConfig();
    if ((config.platform !== 'ado' && config.platform !== 'jira') || !s.context || (config.collapsed && !forceRefresh)) return;
    const platform = config.platform;
    // The panel is drawn again while a load runs (Board to Spec): let that load finish instead of asking twice.
    if (!forceRefresh && s.isCheckingStatus && !s.cliStatus) return;
    if (!forceRefresh && s.isFetchingComments) {
      const next = resolveForCurrent(config);
      if (next.kind === 'resolved' && remoteTicketCacheKey(next.ref) === s.fetchingKey) return;
    }
    const gen = ++s.loadGen;
    if (!s.cliStatus || s.cliStatus.platform !== platform || forceRefresh) {
      s.isCheckingStatus = true; render();
      try {
        const status = await deps.checkStatus(platform);
        if (gen !== s.loadGen) return;
        s.isCheckingStatus = false; s.cliStatus = status;
        if (isRemoteCliReady(status)) { s.awaitingAuth = false; s.actionFeedback = null; }
      } catch (err) {
        if (gen !== s.loadGen) return;
        s.isCheckingStatus = false;
        s.cliStatus = { platform, installed: true, authenticated: false, errorCode: 'unknown', message: err instanceof Error ? err.message : 'Failed to check CLI status.' };
      }
    }
    if (!isRemoteCliReady(s.cliStatus)) { render(); return; }
    const resolution = resolveForCurrent(deps.getConfig());
    if (resolution.kind !== 'resolved') { s.activeTicket = null; s.comments = null; s.loadedTicketKey = ''; render(); return; }
    if (!forceRefresh && s.comments !== null && s.loadedTicketKey === remoteTicketCacheKey(resolution.ref) && !s.fetchError) {
      s.activeTicket = resolution.ref; render(); return;
    }
    await fetchForTicket(resolution.ref, forceRefresh, gen);
  };

  const handleRunAction = async (platform: RemoteTrackerPlatform, action: RemoteCliAction) => {
    s.busyAction = action; s.actionFeedback = null;
    if (action === 'login') s.awaitingAuth = true;
    render();
    try {
      const res = await deps.runAction(platform, action);
      if (deps.getConfig().platform !== platform) return;
      s.busyAction = null;
      if (action === 'logout') {
        s.awaitingAuth = false; s.comments = null; s.loadedTicketKey = ''; s.fetchError = null;
        s.cliStatus = { platform, installed: true, extensionInstalled: platform === 'ado' ? true : undefined, authenticated: false };
        if (!res.ok && res.message) s.actionFeedback = { blocked: res.blocked, message: res.message, installDocUrl: res.installDocUrl };
        render(); return;
      }
      if (res.blocked || !res.ok) {
        if (action === 'login') s.awaitingAuth = false;
        s.actionFeedback = { blocked: res.blocked, message: res.message || 'Action could not be completed.', installDocUrl: res.installDocUrl };
        render(); return;
      }
      if (res.openedTerminal) {
        s.actionFeedback = {
          message: action === 'login' ? res.message || 'Finish signing in in the terminal, then return here or click Refresh.' : res.message || 'Started in terminal. Click Check again once installation finishes.',
          installDocUrl: res.installDocUrl,
        };
        render(); return;
      }
      await ensureLoaded(true);
    } catch (err) {
      if (deps.getConfig().platform !== platform) return;
      s.busyAction = null; if (action === 'login') s.awaitingAuth = false;
      s.actionFeedback = { message: err instanceof Error ? err.message : 'Action failed.' };
      render();
    }
  };

  const updateConfigAndRender = (patch: Partial<RemoteCommentsConfig>) => {
    const nextConfig: RemoteCommentsConfig = { ...deps.getConfig(), ...patch };
    deps.saveConfig(nextConfig);
    if (s.context) s.lastContextSig = buildRemoteContextSignature(s.context, nextConfig);
    render();
  };
  const disableWorkspace = () => { ++s.loadGen; resetSpecState(false); updateConfigAndRender({ platform: 'disabled' }); };

  const openOverflowMenu = (anchor: HTMLButtonElement, platform: RemoteTrackerPlatform, ticket: RemoteTicketRef | null, signedIn: boolean, busy: boolean) => {
    if (anchor.getAttribute('aria-expanded') === 'true') { s.closeOverflowMenu?.(); return; }
    s.closeOverflowMenu?.();
    const doc = anchor.ownerDocument;
    const menu = remoteEl(doc, 'div', 'sb-menu sb-remote-more-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Remote comments actions');
    let unwatch: (() => void) | null = null;
    const closeMenu = (restoreFocus = false) => {
      if (s.closeOverflowMenu !== closeMenu) return;
      s.closeOverflowMenu = null; unwatch?.(); menu.remove();
      anchor.setAttribute('aria-expanded', 'false');
      if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
    };
    const addItem = (label: string, icon: IconName, onSelect: () => void) => {
      const btn = remoteEl(doc, 'button', 'sb-menu-item');
      btn.type = 'button'; btn.setAttribute('role', 'menuitem');
      btn.innerHTML = `${iconSvg(icon, 14)}<span>${escapeHtml(label)}</span>`;
      btn.addEventListener('click', () => { closeMenu(false); onSelect(); });
      menu.appendChild(btn);
      return btn;
    };
    addItem('Refresh', 'refresh', () => void ensureLoaded(true)).disabled = busy;
    if (ticket?.url) addItem(`Open in ${remotePlatformLabel(platform)}`, 'external', () => deps.openExternalUrl(ticket.url));
    addItem('Switch platform', 'settings', () => { ++s.loadGen; resetSpecState(false); updateConfigAndRender({ platform: undefined, rule: undefined, preferredUrlField: undefined, collapsed: false }); });
    if (signedIn) addItem('Log out', 'arrow-right', () => void handleRunAction(platform, 'logout'));
    const sep = remoteEl(doc, 'div', 'sb-menu-sep'); sep.setAttribute('role', 'separator'); menu.appendChild(sep);
    addItem('Disable for this workspace', 'eye-off', disableWorkspace);

    (anchor.closest('.sb-root') ?? doc.body).appendChild(menu);
    anchor.setAttribute('aria-expanded', 'true');
    s.closeOverflowMenu = closeMenu;
    placeBelow(menu, anchor, 'right', { width: 196, height: 180 });
    const items = () => Array.from(menu.querySelectorAll<HTMLElement>('.sb-menu-item:not(:disabled)'));
    unwatch = watchPopup({ doc, inside: [menu, anchor], close: (rf) => closeMenu(rf), items, closeOnLeave: true });
    items()[0]?.focus({ preventScroll: true });
  };

  const openComposer = (target: RemoteComposerTarget) => {
    s.composerOpen = true; s.composerTarget = target; s.composerError = null; s.userCollapsed = false;
    if (deps.getConfig().collapsed) updateConfigAndRender({ collapsed: false }); else render();
    s.rootEl?.querySelector<HTMLElement>('textarea')?.focus();
  };

  const submitComposer = async (ticket: RemoteTicketRef, markdown: string, images: RemotePastedImage[]) => {
    if (!deps.postComment || s.composerBusy) return;
    s.composerBusy = true; s.composerError = null; s.composerText = markdown; s.composerImages = images;
    render();
    try {
      const t = s.composerTarget;
      const res = await deps.postComment({
        ticket, markdown,
        ...(t?.parentId ? { parentId: t.parentId } : {}),
        ...(t?.replyTo ? { replyTo: t.replyTo } : {}),
        ...(images.length > 0 ? { images } : {}),
      });
      if (!res.ok) {
        s.composerBusy = false; s.composerError = res.errorMessage || 'Could not post comment.'; render(); return;
      }
      s.composerOpen = false; s.composerTarget = null; s.composerText = ''; s.composerImages = []; s.composerBusy = false; s.composerError = null;
      await fetchForTicket(ticket, true, ++s.loadGen);
    } catch (err) {
      s.composerBusy = false; s.composerError = err instanceof Error ? err.message : String(err); render();
    }
  };

  const renderCommentsList = (doc: Document, ticket: RemoteTicketRef, allComments: readonly RemoteCommentItem[]): HTMLElement => {
    const list = remoteEl(doc, 'div', 'sb-remote-comments-list');
    const byId = new Map(allComments.map((c) => [c.id, c]));
    const now = Date.now(); const canSend = deps.canSendToChat(); const specPath = s.context?.specPath ?? '';
    const canPost = Boolean(deps.postComment);
    if (allComments.length === 0 && !s.composerOpen) {
      list.appendChild(remoteEl(doc, 'p', 'sb-side-empty', 'No comments yet.'));
    }
    for (const thread of groupRemoteCommentThreads(allComments)) {
      const makeReplyHandler = (c: RemoteCommentItem) => canPost
        ? () => openComposer({
            platform: ticket.platform,
            ...(ticket.platform === 'jira' ? { parentId: thread.root.id } : {}),
            replyTo: { name: c.author || 'Unknown', ...(c.authorId ? { accountId: c.authorId } : {}) },
          })
        : undefined;
      const row = buildRemoteCommentRowEl(doc, { comment: thread.root, ticket, specPath, canSendToChat: canSend, now, isReply: false, imageCache: s.imageCache, fetchImage: deps.fetchImage, onOpenExternal: deps.openExternalUrl, onCiteToAi: deps.citeToAi, onReply: makeReplyHandler(thread.root) });
      if (thread.replies.length > 0) {
        const repliesWrap = remoteEl(doc, 'div', 'sb-comment-replies sb-remote-comment-replies');
        const collapsible = thread.replies.length >= 3;
        const isExpanded = !collapsible || s.expandedThreads.has(thread.root.id);
        if (collapsible) {
          const toggleLabel = isExpanded ? `Hide ${thread.replies.length} replies` : `Show ${thread.replies.length} replies`;
          const toggleBtn = remoteActionBtn(doc, toggleLabel, 'sb-remote-replies-toggle', () => {
            if (isExpanded) s.expandedThreads.delete(thread.root.id); else s.expandedThreads.add(thread.root.id);
            render();
          }, false, isExpanded ? 'chevron-down' : 'chevron-right');
          toggleBtn.setAttribute('aria-expanded', String(isExpanded));
          repliesWrap.appendChild(toggleBtn);
        }
        if (isExpanded) {
          for (const reply of thread.replies) {
            const parentComment = (reply.parentId && byId.get(reply.parentId)) || thread.root;
            repliesWrap.appendChild(buildRemoteCommentRowEl(doc, { comment: reply, parentComment, ticket, specPath, canSendToChat: canSend, now, isReply: true, imageCache: s.imageCache, fetchImage: deps.fetchImage, onOpenExternal: deps.openExternalUrl, onCiteToAi: deps.citeToAi, onReply: makeReplyHandler(reply) }));
          }
        }
        row.appendChild(repliesWrap);
      }
      list.appendChild(row);
    }
    if (canPost) {
      if (s.composerOpen) {
        list.appendChild(createRemoteCommentsComposer(doc, {
          target: s.composerTarget ?? { platform: ticket.platform },
          initialText: s.composerText, initialImages: s.composerImages,
          errorMessage: s.composerError, busy: s.composerBusy,
          onDraftChange: (text, imgs) => { s.composerText = text; s.composerImages = imgs; },
          onClearReplyTarget: () => { s.composerTarget = { platform: ticket.platform }; render(); },
          onCancel: () => { s.composerOpen = false; s.composerTarget = null; s.composerError = null; render(); },
          onSubmit: (md, imgs) => void submitComposer(ticket, md, imgs),
        }));
      }
    }
    return list;
  };

  const renderBodyContent = (doc: Document, config: RemoteCommentsConfig): HTMLElement | null => {
    if (!config.platform) {
      const res = resolveForCurrent(config);
      const suggested = res.kind === 'resolved' ? res.ref.platform : res.kind === 'ambiguous' ? res.candidates[0]?.ref.platform : res.suggestedPlatform;
      return buildPlatformPickerCard(doc, suggested, (platform) => { resetSpecState(false); updateConfigAndRender({ platform, collapsed: false }); void ensureLoaded(true); }, disableWorkspace);
    }
    if (config.platform !== 'ado' && config.platform !== 'jira') return null;
    const platform = config.platform;
    if (s.isCheckingStatus && !s.cliStatus) {
      const loading = remoteEl(doc, 'div', 'sb-remote-loading');
      loading.innerHTML = `<span class="sb-remote-spinner" aria-hidden="true"></span><span>Checking ${escapeHtml(remotePlatformLabel(platform))} CLI...</span>`;
      return loading;
    }
    if (s.cliStatus && !isRemoteCliReady(s.cliStatus)) {
      return buildCliStatusCard(doc, {
        platform, status: s.cliStatus, busyAction: s.busyAction, awaitingAuth: s.awaitingAuth, feedback: s.actionFeedback,
        onRunAction: (action) => void handleRunAction(platform, action), onCheckAgain: () => void ensureLoaded(true),
        onOpenGuide: deps.openExternalUrl, onDisable: disableWorkspace,
      });
    }
    if (!s.cliStatus) return null;
    const resolution = resolveForCurrent(config);
    if (resolution.kind === 'ambiguous') {
      return buildAmbiguousPickerCard(doc, platform, resolution.candidates, (candidate) => {
        s.manualTicket = candidate.ref;
        if (candidate.fieldKey && s.context) updateConfigAndRender({ preferredUrlField: candidate.fieldKey });
        void fetchForTicket(candidate.ref, false, ++s.loadGen);
      });
    }
    if (resolution.kind === 'unresolved') {
      return buildRuleLearningCard(doc, platform, s.ruleUrlDraft, s.learnError, (v) => { s.ruleUrlDraft = v; }, (pastedUrl) => {
        if (!s.context) return;
        if (!pastedUrl) { s.learnError = 'Paste a ticket URL first.'; render(); return; }
        const learned = learnRemoteTrackerRule(toSpecReferenceInput(s.context), pastedUrl, platform);
        if (!learned.ok) { s.learnError = learned.reason === 'no_match' ? `${learned.message} No rule was saved.` : learned.message; render(); return; }
        s.learnError = null; s.ruleUrlDraft = '';
        updateConfigAndRender({ rule: learned.rule });
        void fetchForTicket(learned.ref, false, ++s.loadGen);
      });
    }
    if (s.isFetchingComments) {
      const loading = remoteEl(doc, 'div', 'sb-remote-loading');
      loading.innerHTML = '<span class="sb-remote-spinner" aria-hidden="true"></span><span>Loading comments...</span>';
      return loading;
    }
    if (s.fetchError) {
      const panel = remoteEl(doc, 'div', 'sb-remote-panel is-error');
      const actions = remoteEl(doc, 'div', 'sb-remote-panel-actions');
      actions.appendChild(remoteActionBtn(doc, 'Retry', 'sb-btn sb-btn-compact primary', () => void ensureLoaded(true)));
      panel.append(remoteEl(doc, 'div', 'sb-remote-error-note', s.fetchError), actions);
      return panel;
    }
    if (s.comments === null) return null;
    return renderCommentsList(doc, s.activeTicket ?? resolution.ref, s.comments);
  };

  const render = () => {
    if (!s.host || !s.context) return;
    s.closeOverflowMenu?.();
    const doc = s.host.ownerDocument;
    if (!s.rootEl || s.rootEl.ownerDocument !== doc) {
      s.rootEl?.remove();
      s.rootEl = remoteEl(doc, 'section', 'sb-remote-comments');
      s.rootEl.setAttribute('aria-label', 'Remote backlog comments');
    }
    if (s.rootEl.parentElement !== s.host) s.host.prepend(s.rootEl);
    s.rootEl.innerHTML = '';
    const config = deps.getConfig();
    if (config.platform === 'disabled') {
      deps.onCountChange?.(0);
      s.rootEl.classList.add('is-disabled');
      const bar = remoteEl(doc, 'div', 'sb-remote-disabled-bar');
      bar.append(remoteEl(doc, 'span', undefined, 'Remote backlog comments disabled'), remoteActionBtn(doc, 'Enable', 'sb-remote-link-btn', () => { resetSpecState(false); updateConfigAndRender({ platform: undefined, collapsed: false }); }));
      s.rootEl.appendChild(bar);
      return;
    }

    s.rootEl.classList.remove('is-disabled');
    const platform = config.platform === 'ado' || config.platform === 'jira' ? config.platform : undefined;
    const resolution = platform ? resolveForCurrent(config) : null;
    const headerTicket = s.activeTicket ?? (resolution?.kind === 'resolved' ? resolution.ref : null);
    const signedIn = Boolean(platform && (isRemoteCliReady(s.cliStatus) || s.comments !== null));
    const count = s.comments !== null ? s.comments.length : 0;
    deps.onCountChange?.(count);
    // Only a loaded ticket with nothing on it starts closed. Setup, sign-in, errors and loading stay open.
    const empty = resolution?.kind === 'resolved' && s.comments?.length === 0 && !s.fetchError && !s.composerOpen && isRemoteCliReady(s.cliStatus);
    const collapsed = s.userCollapsed ?? (Boolean(config.collapsed) || empty);
    const ticket = s.activeTicket;
    const canAdd = Boolean(deps.postComment && ticket && s.comments !== null && !s.fetchError && !s.isFetchingComments && isRemoteCliReady(s.cliStatus));
    const busy = s.isCheckingStatus || s.isFetchingComments || s.busyAction !== null;

    s.rootEl.appendChild(buildRemoteHeaderEl(doc, {
      platform, collapsed, ticket: headerTicket,
      commentCount: s.comments !== null ? s.comments.length : null,
      // The body already shows its own spinner while it loads the comments.
      busy: busy && (collapsed || !s.isFetchingComments),
      onToggleCollapse: () => {
        s.userCollapsed = !collapsed;
        updateConfigAndRender({ collapsed: !collapsed });
        s.rootEl?.querySelector<HTMLElement>('.sb-cs-toggle')?.focus({ preventScroll: true });
        if (collapsed && platform) void ensureLoaded(false);
      },
      onOpenExternal: deps.openExternalUrl,
      onAdd: canAdd ? () => openComposer({ platform: ticket!.platform }) : null,
      onOpenOverflowMenu: (anchor) => { if (platform) openOverflowMenu(anchor, platform, headerTicket, signedIn, busy); },
    }));
    const body = remoteEl(doc, 'div', 'sb-remote-comments-body');
    body.hidden = collapsed;
    if (!collapsed) { const content = renderBodyContent(doc, config); if (content) body.appendChild(content); }
    s.rootEl.appendChild(body);
  };

  return {
    update(host, context) {
      if (!host || !context) {
        s.closeOverflowMenu?.(); s.loadGen += 1; s.host = null; s.context = null; s.lastContextSig = '';
        resetSpecState(false); s.rootEl?.remove(); deps.onCountChange?.(0); return;
      }
      const config = deps.getConfig();
      const nextSig = buildRemoteContextSignature(context, config);
      if (nextSig === s.lastContextSig && s.host === host) {
        if (s.rootEl && s.rootEl.parentElement !== host) host.prepend(s.rootEl);
        return;
      }
      const prevPath = s.context?.specPath;
      const platformChanged = s.cliStatus !== null && config.platform !== s.cliStatus.platform;
      s.host = host; s.context = context; s.lastContextSig = nextSig;
      if (prevPath !== context.specPath || platformChanged) {
        s.loadGen += 1; resetSpecState(!platformChanged && isRemoteCliReady(s.cliStatus));
      }
      if (config.platform === 'ado' || config.platform === 'jira') {
        const resolution = resolveForCurrent(config);
        if (resolution.kind === 'resolved') {
          if (remoteTicketCacheKey(resolution.ref) !== s.loadedTicketKey) { s.activeTicket = resolution.ref; s.comments = null; s.fetchError = null; s.expandedThreads.clear(); }
        } else {
          s.activeTicket = null; s.comments = null; s.loadedTicketKey = ''; s.fetchError = null; s.expandedThreads.clear();
        }
      }
      render();
      if (config.platform === 'ado' || config.platform === 'jira') void ensureLoaded(false);
    },
    onWindowFocus() {
      const config = deps.getConfig();
      if (!s.awaitingAuth || !s.context) return;
      if (config.platform !== 'ado' && config.platform !== 'jira') return;
      s.awaitingAuth = false; void ensureLoaded(true);
    },
    clear() {
      s.closeOverflowMenu?.(); s.loadGen += 1; s.host = null; s.context = null; s.lastContextSig = '';
      resetSpecState(false); s.rootEl?.remove(); s.rootEl = null; deps.onCountChange?.(0);
    },
  };
}
