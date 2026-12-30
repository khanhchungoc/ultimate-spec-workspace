import {
  learnRemoteTrackerRule,
  resolveSpecRemoteReference,
  type RemoteCliAction,
  type RemoteCliStatus,
  type RemoteCommentItem,
  type RemoteCommentsConfig,
  type RemoteCommentsFetchResult,
  type RemoteReferenceCandidate,
  type RemoteReferenceResolution,
  type RemoteTicketRef,
  type RemoteTrackerChoice,
  type RemoteTrackerPlatform,
  type SpecReferenceInput,
} from '../../../shared/src/remoteComments.ts';
import type {
  RemoteCommentPostPayload,
  RemoteCommentPostResult,
  RemoteImageFetchRequest,
  RemoteImageFetchResult,
  RemotePastedImage,
} from '../../../shared/src/remoteCommentsReply.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import {
  buildAmbiguousPickerCard,
  buildCliStatusCard,
  buildPlatformPickerCard,
  buildRemoteCommentsList,
  buildRemoteHeaderEl,
  buildRuleLearningCard,
  describeRemoteFetchError,
  formatRemoteTicketKey,
  groupRemoteCommentThreads,
  isRemoteCliReady,
  openRemoteOverflowMenu,
  remoteActionBtn,
  remoteEl,
  remotePlatformLabel,
  type RemoteActionFeedback,
  type RemoteCommentThread,
} from './remoteCommentsCards.ts';
import { type RemoteComposerTarget } from './remoteCommentsComposer.ts';
import { sanitizeRemoteCommentHtml } from './remoteCommentsInlineImages.ts';

export { formatRemoteTicketKey, groupRemoteCommentThreads, sanitizeRemoteCommentHtml, type RemoteCommentThread };

export type RemoteCommentsHostId = 'panel' | 'doc-bottom';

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

import type { RemoteCliActionResult } from '../../../shared/src/remoteComments.ts';

export interface RemoteCommentsViewContext {
  specPath: string;
  specContent: string;
  siblingFiles: readonly { path: string; content: string }[];
}

export interface RemoteCommentsSectionController {
  setHost(id: RemoteCommentsHostId, host: HTMLElement | null, renderNow?: boolean): void;
  setContext(context: RemoteCommentsViewContext | null): void;
  syncConfig(): void;
  signOut(platform: RemoteTrackerPlatform): Promise<RemoteCliActionResult>;
  onWindowFocus(): void;
  clear(): void;
}

interface RemoteHostEntry {
  host: HTMLElement;
  rootEl: HTMLElement | null;
}

interface RemoteSectionState {
  hosts: Map<RemoteCommentsHostId, RemoteHostEntry>;
  collapsedChoice: Map<RemoteCommentsHostId, boolean | undefined>;
  context: RemoteCommentsViewContext | null;
  loadGen: number;
  lastContextSig: string;
  lastPlatform: RemoteTrackerChoice | undefined;
  cliStatus: RemoteCliStatus | null;
  activeTicket: RemoteTicketRef | null;
  manualTicket: RemoteTicketRef | null;
  comments: RemoteCommentItem[] | null;
  loadedTicketKey: string;
  expandedThreads: Set<string>;
  isCheckingStatus: boolean;
  isFetchingComments: boolean;
  awaitingAuth: boolean;
  busyAction: RemoteCliAction | null;
  actionFeedback: RemoteActionFeedback | null;
  fetchError: string | null;
  learnError: string | null;
  ruleUrlDraft: string;
  closeOverflowMenu: (() => void) | null;
  overflowHostId: RemoteCommentsHostId | null;
  fetchingKey: string;
  composerOpen: boolean;
  composerHostId: RemoteCommentsHostId | null;
  composerTarget: RemoteComposerTarget | null;
  composerText: string;
  composerImages: RemotePastedImage[];
  composerBusy: boolean;
  composerError: string | null;
  imageCache: Map<string, string | null>;
  inFlightImages: Map<string, Promise<string | null>>;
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

export function createRemoteCommentsSection(deps: RemoteCommentsSectionDeps): RemoteCommentsSectionController {
  const s: RemoteSectionState = {
    hosts: new Map(),
    collapsedChoice: new Map(),
    context: null,
    loadGen: 0,
    lastContextSig: '',
    lastPlatform: undefined,
    cliStatus: null,
    activeTicket: null,
    manualTicket: null,
    comments: null,
    loadedTicketKey: '',
    expandedThreads: new Set(),
    isCheckingStatus: false,
    isFetchingComments: false,
    awaitingAuth: false,
    busyAction: null,
    actionFeedback: null,
    fetchError: null,
    learnError: null,
    ruleUrlDraft: '',
    closeOverflowMenu: null,
    overflowHostId: null,
    fetchingKey: '',
    composerOpen: false,
    composerHostId: null,
    composerTarget: null,
    composerText: '',
    composerImages: [],
    composerBusy: false,
    composerError: null,
    imageCache: new Map(),
    inFlightImages: new Map(),
  };

  const resetSpecState = (keepCliStatus: boolean) => {
    s.expandedThreads.clear();
    s.collapsedChoice.clear();
    Object.assign(s, {
      activeTicket: null,
      manualTicket: null,
      comments: null,
      loadedTicketKey: '',
      fetchError: null,
      learnError: null,
      ruleUrlDraft: '',
      isFetchingComments: false,
      composerOpen: false,
      composerHostId: null,
      composerTarget: null,
      composerText: '',
      composerImages: [],
      composerBusy: false,
      composerError: null,
    });
    if (!keepCliStatus) {
      s.imageCache.clear();
      s.inFlightImages.clear();
      Object.assign(s, {
        cliStatus: null,
        isCheckingStatus: false,
        awaitingAuth: false,
        busyAction: null,
        actionFeedback: null,
      });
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

  const isHostCollapsed = (
    hostId: RemoteCommentsHostId,
    config: RemoteCommentsConfig,
    resolution: RemoteReferenceResolution | null
  ): boolean => {
    const choice = s.collapsedChoice.get(hostId);
    if (choice !== undefined) return choice;
    if (hostId === 'doc-bottom') return false;
    const composerOpenHere = s.composerOpen && s.composerHostId === hostId;
    const empty = Boolean(
      resolution?.kind === 'resolved' &&
      s.comments?.length === 0 &&
      !s.fetchError &&
      !composerOpenHere &&
      isRemoteCliReady(s.cliStatus)
    );
    return Boolean(config.collapsed) || empty;
  };

  const anyHostExpanded = (config: RemoteCommentsConfig): boolean => {
    const res = config.platform === 'ado' || config.platform === 'jira' ? resolveForCurrent(config) : null;
    for (const hostId of s.hosts.keys()) {
      if (!isHostCollapsed(hostId, config, res)) return true;
    }
    return false;
  };

  const fetchForTicket = async (ticket: RemoteTicketRef, forceRefresh: boolean, gen: number) => {
    s.activeTicket = ticket;
    s.isFetchingComments = true;
    s.fetchError = null;
    s.fetchingKey = remoteTicketCacheKey(ticket);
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
            errorCode: res.errorCode,
            message: res.errorMessage,
          };
          s.comments = null;
          s.loadedTicketKey = '';
        } else {
          s.fetchError = res.errorMessage || describeRemoteFetchError(res.errorCode);
        }
      } else {
        s.activeTicket = res.ticket;
        s.comments = res.comments;
        s.loadedTicketKey = remoteTicketCacheKey(res.ticket);
        s.fetchError = null;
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
    if ((config.platform !== 'ado' && config.platform !== 'jira') || !s.context) return;
    if (!forceRefresh && !anyHostExpanded(config)) return;
    const platform = config.platform;
    // The panel is drawn again while a load runs (Board to Spec): let that load finish instead of asking twice.
    if (!forceRefresh && s.isCheckingStatus && !s.cliStatus) return;
    if (!forceRefresh && s.isFetchingComments) {
      const next = resolveForCurrent(config);
      if (next.kind === 'resolved' && remoteTicketCacheKey(next.ref) === s.fetchingKey) return;
    }
    const gen = ++s.loadGen;
    if (!s.cliStatus || s.cliStatus.platform !== platform || forceRefresh) {
      s.isCheckingStatus = true;
      render();
      try {
        const status = await deps.checkStatus(platform);
        if (gen !== s.loadGen) return;
        s.isCheckingStatus = false;
        s.cliStatus = status;
        if (isRemoteCliReady(status)) {
          s.awaitingAuth = false;
          s.actionFeedback = null;
        }
      } catch (err) {
        if (gen !== s.loadGen) return;
        s.isCheckingStatus = false;
        s.cliStatus = {
          platform,
          installed: true,
          authenticated: false,
          errorCode: 'unknown',
          message: err instanceof Error ? err.message : 'Failed to check CLI status.',
        };
      }
    }
    if (!isRemoteCliReady(s.cliStatus)) {
      render();
      return;
    }
    const resolution = resolveForCurrent(deps.getConfig());
    if (resolution.kind !== 'resolved') {
      s.activeTicket = null;
      s.comments = null;
      s.loadedTicketKey = '';
      render();
      return;
    }
    if (!forceRefresh && s.comments !== null && s.loadedTicketKey === remoteTicketCacheKey(resolution.ref) && !s.fetchError) {
      s.activeTicket = resolution.ref;
      render();
      return;
    }
    await fetchForTicket(resolution.ref, forceRefresh, gen);
  };

  const runLogout = async (platform: RemoteTrackerPlatform): Promise<RemoteCliActionResult> => {
    s.loadGen += 1;
    if (deps.getConfig().platform === platform) {
      s.busyAction = 'logout';
      s.actionFeedback = null;
      if (s.context) render();
    }
    let res: RemoteCliActionResult;
    try {
      res = await deps.runAction(platform, 'logout');
    } catch (err) {
      res = { ok: false, message: err instanceof Error ? err.message : 'Could not sign out.' };
    }
    if (deps.getConfig().platform === platform) {
      s.busyAction = null;
      s.awaitingAuth = false;
      s.comments = null;
      s.loadedTicketKey = '';
      s.fetchError = null;
      s.cliStatus = { platform, installed: true, extensionInstalled: platform === 'ado' ? true : undefined, authenticated: false };
      s.actionFeedback = !res.ok && res.message ? { blocked: res.blocked, message: res.message, installDocUrl: res.installDocUrl } : null;
      render();
    }
    return res;
  };

  const handleRunAction = async (platform: RemoteTrackerPlatform, action: RemoteCliAction) => {
    if (action === 'logout') {
      await runLogout(platform);
      return;
    }
    s.busyAction = action;
    s.actionFeedback = null;
    if (action === 'login') s.awaitingAuth = true;
    render();
    try {
      const res = await deps.runAction(platform, action);
      if (deps.getConfig().platform !== platform) return;
      s.busyAction = null;
      if (res.blocked || !res.ok) {
        if (action === 'login') s.awaitingAuth = false;
        s.actionFeedback = { blocked: res.blocked, message: res.message || 'Action could not be completed.', installDocUrl: res.installDocUrl };
        render();
        return;
      }
      if (res.openedTerminal) {
        s.actionFeedback = {
          message: action === 'login'
            ? res.message || 'Finish signing in in the terminal, then return here or click Refresh.'
            : res.message || 'Started in terminal. Click Check again once installation finishes.',
          installDocUrl: res.installDocUrl,
        };
        render();
        return;
      }
      await ensureLoaded(true);
    } catch (err) {
      if (deps.getConfig().platform !== platform) return;
      s.busyAction = null;
      if (action === 'login') s.awaitingAuth = false;
      s.actionFeedback = { message: err instanceof Error ? err.message : 'Action failed.' };
      render();
    }
  };

  const updateConfigAndRender = (patch: Partial<RemoteCommentsConfig>) => {
    const nextConfig: RemoteCommentsConfig = { ...deps.getConfig(), ...patch };
    deps.saveConfig(nextConfig);
    s.lastPlatform = nextConfig.platform;
    if (s.context) s.lastContextSig = buildRemoteContextSignature(s.context, nextConfig);
    render();
  };

  const disableWorkspace = () => {
    ++s.loadGen;
    resetSpecState(false);
    updateConfigAndRender({ platform: 'disabled' });
  };

  const openOverflowMenu = (
    hostId: RemoteCommentsHostId,
    anchor: HTMLButtonElement,
    platform: RemoteTrackerPlatform,
    ticket: RemoteTicketRef | null,
    signedIn: boolean,
    busy: boolean
  ) => {
    if (anchor.getAttribute('aria-expanded') === 'true') {
      s.closeOverflowMenu?.();
      return;
    }
    s.closeOverflowMenu?.();
    const closeMenu = openRemoteOverflowMenu({
      anchor,
      platform,
      ticket,
      signedIn,
      busy,
      onRefresh: () => void ensureLoaded(true),
      onOpenExternal: deps.openExternalUrl,
      onSwitchPlatform: () => {
        ++s.loadGen;
        resetSpecState(false);
        updateConfigAndRender({ platform: undefined, rule: undefined, preferredUrlField: undefined, collapsed: false });
      },
      onLogout: () => void handleRunAction(platform, 'logout'),
      onDisable: disableWorkspace,
      onClose: () => {
        s.closeOverflowMenu = null;
        s.overflowHostId = null;
      },
    });
    s.overflowHostId = hostId;
    s.closeOverflowMenu = () => closeMenu(false);
  };

  const openComposer = (hostId: RemoteCommentsHostId, target: RemoteComposerTarget) => {
    s.composerOpen = true;
    s.composerHostId = hostId;
    s.composerTarget = target;
    s.composerError = null;
    s.collapsedChoice.set(hostId, false);
    if (hostId === 'panel' && deps.getConfig().collapsed) updateConfigAndRender({ collapsed: false });
    else render();
    s.hosts.get(hostId)?.rootEl?.querySelector<HTMLElement>('textarea')?.focus();
  };

  const submitComposer = async (ticket: RemoteTicketRef, markdown: string, images: RemotePastedImage[]) => {
    if (!deps.postComment || s.composerBusy) return;
    s.composerBusy = true;
    s.composerError = null;
    s.composerText = markdown;
    s.composerImages = images;
    render();
    try {
      const t = s.composerTarget;
      const res = await deps.postComment({
        ticket,
        markdown,
        ...(t?.parentId ? { parentId: t.parentId } : {}),
        ...(t?.replyTo ? { replyTo: t.replyTo } : {}),
        ...(images.length > 0 ? { images } : {}),
      });
      if (!res.ok) {
        s.composerBusy = false;
        s.composerError = res.errorMessage || 'Could not post comment.';
        render();
        return;
      }
      s.composerOpen = false;
      s.composerHostId = null;
      s.composerTarget = null;
      s.composerText = '';
      s.composerImages = [];
      s.composerBusy = false;
      s.composerError = null;
      await fetchForTicket(ticket, true, ++s.loadGen);
    } catch (err) {
      s.composerBusy = false;
      s.composerError = err instanceof Error ? err.message : String(err);
      render();
    }
  };

  const renderCommentsList = (
    doc: Document,
    hostId: RemoteCommentsHostId,
    ticket: RemoteTicketRef,
    allComments: readonly RemoteCommentItem[]
  ): HTMLElement => buildRemoteCommentsList(doc, {
    ticket,
    allComments,
    specPath: s.context?.specPath ?? '',
    canSendToChat: deps.canSendToChat(),
    canPost: Boolean(deps.postComment),
    expandedThreads: s.expandedThreads,
    imageCache: s.imageCache,
    inFlightImages: s.inFlightImages,
    fetchImage: deps.fetchImage,
    onOpenExternal: deps.openExternalUrl,
    onCiteToAi: deps.citeToAi,
    onOpenReply: (target) => openComposer(hostId, target),
    onToggleThread: (rootId, expand) => {
      if (expand) s.expandedThreads.add(rootId);
      else s.expandedThreads.delete(rootId);
      render();
    },
    composer: {
      open: s.composerOpen && s.composerHostId === hostId,
      target: s.composerTarget,
      text: s.composerText,
      images: s.composerImages,
      error: s.composerError,
      busy: s.composerBusy,
      onDraftChange: (text, imgs) => {
        s.composerText = text;
        s.composerImages = imgs;
      },
      onClearReplyTarget: () => {
        s.composerTarget = { platform: ticket.platform };
        render();
      },
      onCancel: () => {
        s.composerOpen = false;
        s.composerHostId = null;
        s.composerTarget = null;
        s.composerError = null;
        render();
      },
      onSubmit: (md, imgs) => void submitComposer(ticket, md, imgs),
    },
  });

  const renderBodyContent = (doc: Document, hostId: RemoteCommentsHostId, config: RemoteCommentsConfig): HTMLElement | null => {
    if (!config.platform) {
      const res = resolveForCurrent(config);
      const suggested = res.kind === 'resolved' ? res.ref.platform : res.kind === 'ambiguous' ? res.candidates[0]?.ref.platform : res.suggestedPlatform;
      return buildPlatformPickerCard(doc, suggested, (platform) => {
        resetSpecState(false);
        updateConfigAndRender({ platform, collapsed: false });
        void ensureLoaded(true);
      }, disableWorkspace);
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
        platform,
        status: s.cliStatus,
        busyAction: s.busyAction,
        awaitingAuth: s.awaitingAuth,
        feedback: s.actionFeedback,
        onRunAction: (action) => void handleRunAction(platform, action),
        onCheckAgain: () => void ensureLoaded(true),
        onOpenGuide: deps.openExternalUrl,
        onDisable: disableWorkspace,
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
      return buildRuleLearningCard(doc, platform, s.ruleUrlDraft, s.learnError, (v) => {
        s.ruleUrlDraft = v;
      }, (pastedUrl) => {
        if (!s.context) return;
        if (!pastedUrl) {
          s.learnError = 'Paste a ticket URL first.';
          render();
          return;
        }
        const learned = learnRemoteTrackerRule(toSpecReferenceInput(s.context), pastedUrl, platform);
        if (!learned.ok) {
          s.learnError = learned.reason === 'no_match' ? `${learned.message} No rule was saved.` : learned.message;
          render();
          return;
        }
        s.learnError = null;
        s.ruleUrlDraft = '';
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
    return renderCommentsList(doc, hostId, s.activeTicket ?? resolution.ref, s.comments);
  };

  const renderHost = (hostId: RemoteCommentsHostId, entry: RemoteHostEntry, config: RemoteCommentsConfig) => {
    const doc = entry.host.ownerDocument;
    if (!entry.rootEl || entry.rootEl.ownerDocument !== doc) {
      entry.rootEl?.remove();
      entry.rootEl = remoteEl(doc, 'section', 'sb-remote-comments');
      entry.rootEl.setAttribute('aria-label', 'Remote backlog comments');
    }
    if (entry.rootEl.parentElement !== entry.host) entry.host.prepend(entry.rootEl);
    entry.rootEl.innerHTML = '';
    if (config.platform === 'disabled') {
      entry.rootEl.classList.add('is-disabled');
      const bar = remoteEl(doc, 'div', 'sb-remote-disabled-bar');
      bar.append(
        remoteEl(doc, 'span', undefined, 'Remote backlog comments disabled'),
        remoteActionBtn(doc, 'Enable', 'sb-remote-link-btn', () => {
          resetSpecState(false);
          updateConfigAndRender({ platform: undefined, collapsed: false });
        })
      );
      entry.rootEl.appendChild(bar);
      return;
    }

    entry.rootEl.classList.remove('is-disabled');
    const platform = config.platform === 'ado' || config.platform === 'jira' ? config.platform : undefined;
    const resolution = platform ? resolveForCurrent(config) : null;
    const headerTicket = s.activeTicket ?? (resolution?.kind === 'resolved' ? resolution.ref : null);
    const signedIn = Boolean(platform && (isRemoteCliReady(s.cliStatus) || s.comments !== null));
    const collapsed = isHostCollapsed(hostId, config, resolution);
    const ticket = s.activeTicket;
    const canAdd = Boolean(deps.postComment && ticket && s.comments !== null && !s.fetchError && !s.isFetchingComments && isRemoteCliReady(s.cliStatus));
    const busy = s.isCheckingStatus || s.isFetchingComments || s.busyAction !== null;

    entry.rootEl.appendChild(buildRemoteHeaderEl(doc, {
      platform,
      collapsed,
      ticket: headerTicket,
      commentCount: s.comments !== null ? s.comments.length : null,
      // The body already shows its own spinner while it loads the comments.
      busy: busy && (collapsed || !s.isFetchingComments),
      onToggleCollapse: () => {
        const nextCollapsed = !collapsed;
        s.collapsedChoice.set(hostId, nextCollapsed);
        if (hostId === 'panel') updateConfigAndRender({ collapsed: nextCollapsed });
        else render();
        s.hosts.get(hostId)?.rootEl?.querySelector<HTMLElement>('.sb-cs-toggle')?.focus({ preventScroll: true });
        if (collapsed && platform) void ensureLoaded(false);
      },
      onOpenExternal: deps.openExternalUrl,
      onAdd: canAdd ? () => openComposer(hostId, { platform: ticket!.platform }) : null,
      onOpenOverflowMenu: (anchor) => {
        if (platform) openOverflowMenu(hostId, anchor, platform, headerTicket, signedIn, busy);
      },
    }));
    const body = remoteEl(doc, 'div', 'sb-remote-comments-body');
    body.hidden = collapsed;
    if (!collapsed) {
      const content = renderBodyContent(doc, hostId, config);
      if (content) body.appendChild(content);
    }
    entry.rootEl.appendChild(body);
  };

  const render = () => {
    if (!s.context) return;
    s.closeOverflowMenu?.();
    const config = deps.getConfig();
    const count = config.platform === 'disabled' || s.comments === null ? 0 : s.comments.length;
    deps.onCountChange?.(count);
    for (const [hostId, entry] of s.hosts) {
      renderHost(hostId, entry, config);
    }
  };

  const clearContext = (dropHosts: boolean) => {
    s.closeOverflowMenu?.();
    s.loadGen += 1;
    s.context = null;
    s.lastContextSig = '';
    s.lastPlatform = undefined;
    resetSpecState(false);
    for (const entry of s.hosts.values()) {
      entry.rootEl?.remove();
      entry.rootEl = null;
    }
    if (dropHosts) s.hosts.clear();
    deps.onCountChange?.(0);
  };

  const applyContext = (context: RemoteCommentsViewContext) => {
    const config = deps.getConfig();
    const nextSig = buildRemoteContextSignature(context, config);
    if (nextSig === s.lastContextSig) {
      for (const [hostId, entry] of s.hosts) {
        if (!entry.rootEl) renderHost(hostId, entry, config);
        else if (entry.rootEl.parentElement !== entry.host) entry.host.prepend(entry.rootEl);
      }
      return;
    }
    const prevPath = s.context?.specPath;
    const platformChanged = config.platform !== s.lastPlatform || (s.cliStatus !== null && config.platform !== s.cliStatus.platform);
    s.context = context;
    s.lastContextSig = nextSig;
    s.lastPlatform = config.platform;
    if (prevPath !== context.specPath || platformChanged) {
      s.loadGen += 1;
      resetSpecState(!platformChanged && isRemoteCliReady(s.cliStatus));
    }
    if (config.platform === 'ado' || config.platform === 'jira') {
      const resolution = resolveForCurrent(config);
      if (resolution.kind === 'resolved') {
        if (remoteTicketCacheKey(resolution.ref) !== s.loadedTicketKey) {
          s.activeTicket = resolution.ref;
          s.comments = null;
          s.fetchError = null;
          s.expandedThreads.clear();
        }
      } else {
        s.activeTicket = null;
        s.comments = null;
        s.loadedTicketKey = '';
        s.fetchError = null;
        s.expandedThreads.clear();
      }
    }
    render();
    if (config.platform === 'ado' || config.platform === 'jira') void ensureLoaded(false);
  };

  return {
    setHost(id, host, renderNow = true) {
      const prev = s.hosts.get(id);
      if (!host) {
        if (!prev) return;
        if (s.overflowHostId === id) s.closeOverflowMenu?.();
        prev.rootEl?.remove();
        s.hosts.delete(id);
        return;
      }
      if (prev && prev.host === host) {
        if (prev.rootEl && prev.rootEl.parentElement !== host) host.prepend(prev.rootEl);
        return;
      }
      if (s.overflowHostId === id) s.closeOverflowMenu?.();
      prev?.rootEl?.remove();
      const entry: RemoteHostEntry = { host, rootEl: null };
      s.hosts.set(id, entry);
      if (renderNow && s.context) {
        const config = deps.getConfig();
        renderHost(id, entry, config);
        if (config.platform === 'ado' || config.platform === 'jira') void ensureLoaded(false);
      }
    },
    setContext(context) {
      if (!context) {
        clearContext(false);
        return;
      }
      applyContext(context);
    },
    syncConfig() {
      if (!s.context) return;
      applyContext(s.context);
    },
    signOut: runLogout,
    onWindowFocus() {
      const config = deps.getConfig();
      if (!s.awaitingAuth || !s.context) return;
      if (config.platform !== 'ado' && config.platform !== 'jira') return;
      s.awaitingAuth = false;
      void ensureLoaded(true);
    },
    clear() {
      clearContext(true);
    },
  };
}
