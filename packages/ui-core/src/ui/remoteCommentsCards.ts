import type {
  RemoteCliAction,
  RemoteCliErrorCode,
  RemoteCliStatus,
  RemoteCommentItem,
  RemoteReferenceCandidate,
  RemoteTicketRef,
  RemoteTrackerPlatform,
} from '../../../shared/src/remoteComments.ts';
import type {
  RemoteImageFetchRequest,
  RemoteImageFetchResult,
  RemotePastedImage,
} from '../../../shared/src/remoteCommentsReply.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { buildCommentsSectionHeader } from './commentsSectionHeader.ts';
import { iconSvg, type IconName } from './icons.ts';
import { placeBelow, watchPopup } from './popup.ts';
import { createRemoteCommentsComposer, type RemoteComposerTarget } from './remoteCommentsComposer.ts';
import { buildRemoteCommentRowEl } from './remoteCommentsInlineImages.ts';

export interface RemoteCommentThread {
  root: RemoteCommentItem;
  replies: RemoteCommentItem[];
}

export interface RemoteActionFeedback {
  blocked?: boolean;
  message: string;
  installDocUrl?: string;
}

export function remoteEl<K extends keyof HTMLElementTagNameMap>(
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

export function remoteActionBtn(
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
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function remoteIconBtn(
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
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick(btn);
  });
  return btn;
}

export function remotePlatformLabel(platform: RemoteTrackerPlatform | undefined): string {
  return platform === 'ado' ? 'Azure DevOps' : platform === 'jira' ? 'Jira' : 'Remote Backlog';
}

export function remoteInstallGuideUrl(platform: RemoteTrackerPlatform, customUrl?: string): string {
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

export function isRemoteCliReady(status: RemoteCliStatus | null): boolean {
  if (!status || !status.installed || status.errorCode === 'cli_missing') return false;
  if (status.platform === 'ado' && (status.extensionInstalled === false || status.errorCode === 'ado_extension_missing')) return false;
  return Boolean(status.authenticated && status.errorCode !== 'not_authenticated');
}

export function describeRemoteFetchError(code?: RemoteCliErrorCode): string {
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

export function buildRemoteHeaderEl(doc: Document, opts: {
  platform: RemoteTrackerPlatform | undefined;
  collapsed: boolean;
  ticket: RemoteTicketRef | null;
  commentCount: number | null;
  busy: boolean;
  onToggleCollapse: () => void;
  onOpenExternal: (url: string) => void;
  onAdd: (() => void) | null;
  onOpenOverflowMenu: (anchor: HTMLButtonElement) => void;
}): HTMLElement {
  let link: HTMLAnchorElement | null = null;
  if (opts.ticket) {
    link = remoteEl(doc, 'a', 'sb-remote-ticket-link sb-truncate', formatRemoteTicketKey(opts.ticket));
    link.href = opts.ticket.url;
    link.title = `Open ${formatRemoteTicketKey(opts.ticket)} in ${remotePlatformLabel(opts.platform)}`;
    link.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      opts.onOpenExternal(opts.ticket!.url);
    });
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
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.setAttribute('aria-expanded', 'false');
    actions.push(moreBtn);
  }
  // Last, so it stays at the edge while the menu button is hidden.
  if (opts.onAdd) actions.push(remoteIconBtn(doc, 'plus', 'Add comment', opts.onAdd));
  return buildCommentsSectionHeader(doc, {
    label: remotePlatformLabel(opts.platform),
    collapsed: opts.collapsed,
    count: opts.commentCount,
    countLabel: `${opts.commentCount} remote comments`,
    onToggle: opts.onToggleCollapse,
    link,
    actions,
  });
}

export function buildPlatformPickerCard(
  doc: Document,
  suggestedPlatform: RemoteTrackerPlatform | undefined,
  onSelect: (platform: RemoteTrackerPlatform) => void,
  onDisable: () => void
): HTMLElement {
  const panel = remoteEl(doc, 'div', 'sb-remote-panel');
  const choices = remoteEl(doc, 'div', 'sb-remote-platform-choices');
  for (const item of [{ id: 'ado' as const, label: 'Azure DevOps', cli: 'az' }, { id: 'jira' as const, label: 'Jira', cli: 'twg' }]) {
    const btn = remoteEl(doc, 'button', 'sb-btn sb-remote-platform-btn');
    btn.type = 'button';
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
    choices,
    remoteActionBtn(doc, 'Disable for this workspace', 'sb-remote-quiet-btn', onDisable)
  );
  return panel;
}

export function buildCliStatusCard(doc: Document, opts: {
  platform: RemoteTrackerPlatform;
  status: RemoteCliStatus;
  busyAction: RemoteCliAction | null;
  awaitingAuth: boolean;
  feedback: RemoteActionFeedback | null;
  onRunAction: (action: RemoteCliAction) => void;
  onCheckAgain: () => void;
  onOpenGuide: (url: string) => void;
  onDisable: () => void;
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

export function buildAmbiguousPickerCard(
  doc: Document,
  platform: RemoteTrackerPlatform,
  candidates: readonly RemoteReferenceCandidate[],
  onPick: (candidate: RemoteReferenceCandidate) => void
): HTMLElement {
  const panel = remoteEl(doc, 'div', 'sb-remote-panel');
  const list = remoteEl(doc, 'div', 'sb-remote-picker-list');
  for (const candidate of candidates) {
    const btn = remoteEl(doc, 'button', 'sb-btn sb-remote-picker-item');
    btn.type = 'button';
    btn.append(remoteEl(doc, 'span', 'sb-remote-picker-field', candidate.label), remoteEl(doc, 'span', 'sb-remote-picker-ticket', formatRemoteTicketKey(candidate.ref)));
    btn.addEventListener('click', () => onPick(candidate));
    list.appendChild(btn);
  }
  panel.append(remoteEl(doc, 'div', 'sb-remote-panel-title', 'Multiple ticket links found'), remoteEl(doc, 'p', 'sb-remote-panel-desc', `Choose which field owns this spec's ${remotePlatformLabel(platform)} ticket.`), list);
  return panel;
}

export function buildRuleLearningCard(
  doc: Document,
  platform: RemoteTrackerPlatform,
  draftUrl: string,
  errorMessage: string | null,
  onDraftChange: (value: string) => void,
  onMatch: (url: string) => void
): HTMLElement {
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
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    onMatch(input.value.trim());
  });
  panel.append(
    remoteEl(doc, 'div', 'sb-remote-panel-title', `Match a ${remotePlatformLabel(platform)} ticket`),
    remoteEl(doc, 'p', 'sb-remote-panel-desc', 'No ticket URL was found in this spec. Paste one ticket URL to teach this workspace how to match specs.'),
    form
  );
  return panel;
}

export function openRemoteOverflowMenu(opts: {
  anchor: HTMLButtonElement;
  platform: RemoteTrackerPlatform;
  ticket: RemoteTicketRef | null;
  signedIn: boolean;
  busy: boolean;
  onRefresh: () => void;
  onOpenExternal: (url: string) => void;
  onSwitchPlatform: () => void;
  onLogout: () => void;
  onDisable: () => void;
  onClose?: () => void;
}): (restoreFocus?: boolean) => void {
  const { anchor, platform, ticket, signedIn, busy } = opts;
  const doc = anchor.ownerDocument;
  const menu = remoteEl(doc, 'div', 'sb-menu sb-remote-more-menu');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Remote comments actions');
  let unwatch: (() => void) | null = null;
  let closed = false;
  const closeMenu = (restoreFocus = false) => {
    if (closed) return;
    closed = true;
    opts.onClose?.();
    unwatch?.();
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
  };
  const addItem = (label: string, icon: IconName, onSelect: () => void) => {
    const btn = remoteEl(doc, 'button', 'sb-menu-item');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.innerHTML = `${iconSvg(icon, 14)}<span>${escapeHtml(label)}</span>`;
    btn.addEventListener('click', () => {
      closeMenu(false);
      onSelect();
    });
    menu.appendChild(btn);
    return btn;
  };
  addItem('Refresh', 'refresh', opts.onRefresh).disabled = busy;
  if (ticket?.url) addItem(`Open in ${remotePlatformLabel(platform)}`, 'external', () => opts.onOpenExternal(ticket.url));
  addItem('Switch platform', 'settings', opts.onSwitchPlatform);
  if (signedIn) addItem('Log out', 'arrow-right', opts.onLogout);
  const sep = remoteEl(doc, 'div', 'sb-menu-sep');
  sep.setAttribute('role', 'separator');
  menu.appendChild(sep);
  addItem('Disable for this workspace', 'eye-off', opts.onDisable);

  (anchor.closest('.sb-root') ?? doc.body).appendChild(menu);
  anchor.setAttribute('aria-expanded', 'true');
  placeBelow(menu, anchor, 'right', { width: 196, height: 180 });
  const items = () => Array.from(menu.querySelectorAll<HTMLElement>('.sb-menu-item:not(:disabled)'));
  unwatch = watchPopup({ doc, inside: [menu, anchor], close: (rf) => closeMenu(rf), items, closeOnLeave: true });
  items()[0]?.focus({ preventScroll: true });
  return closeMenu;
}

export function buildRemoteCommentsList(doc: Document, opts: {
  ticket: RemoteTicketRef;
  allComments: readonly RemoteCommentItem[];
  specPath: string;
  canSendToChat: boolean;
  canPost: boolean;
  expandedThreads: ReadonlySet<string>;
  imageCache: Map<string, string | null>;
  inFlightImages: Map<string, Promise<string | null>>;
  fetchImage?: (req: RemoteImageFetchRequest) => Promise<RemoteImageFetchResult>;
  onOpenExternal: (url: string) => void;
  onCiteToAi: (text: string, specPath: string) => void;
  onOpenReply: (target: RemoteComposerTarget) => void;
  onToggleThread: (rootId: string, expand: boolean) => void;
  composer: {
    open: boolean;
    target: RemoteComposerTarget | null;
    text: string;
    images: RemotePastedImage[];
    error: string | null;
    busy: boolean;
    onDraftChange: (text: string, images: RemotePastedImage[]) => void;
    onClearReplyTarget: () => void;
    onCancel: () => void;
    onSubmit: (markdown: string, images: RemotePastedImage[]) => void;
  };
}): HTMLElement {
  const { ticket, allComments } = opts;
  const list = remoteEl(doc, 'div', 'sb-remote-comments-list');
  const byId = new Map(allComments.map((c) => [c.id, c]));
  const now = Date.now();
  if (allComments.length === 0 && !opts.composer.open) {
    list.appendChild(remoteEl(doc, 'p', 'sb-side-empty', 'No comments yet.'));
  }
  for (const thread of groupRemoteCommentThreads(allComments)) {
    const makeReplyHandler = (c: RemoteCommentItem) => opts.canPost
      ? () => opts.onOpenReply({
          platform: ticket.platform,
          ...(ticket.platform === 'jira' ? { parentId: thread.root.id } : {}),
          replyTo: { name: c.author || 'Unknown', ...(c.authorId ? { accountId: c.authorId } : {}) },
        })
      : undefined;
    const row = buildRemoteCommentRowEl(doc, {
      comment: thread.root,
      ticket,
      specPath: opts.specPath,
      canSendToChat: opts.canSendToChat,
      now,
      isReply: false,
      imageCache: opts.imageCache,
      inFlightImages: opts.inFlightImages,
      fetchImage: opts.fetchImage,
      onOpenExternal: opts.onOpenExternal,
      onCiteToAi: opts.onCiteToAi,
      onReply: makeReplyHandler(thread.root),
    });
    if (thread.replies.length > 0) {
      const repliesWrap = remoteEl(doc, 'div', 'sb-comment-replies sb-remote-comment-replies');
      const collapsible = thread.replies.length >= 3;
      const isExpanded = !collapsible || opts.expandedThreads.has(thread.root.id);
      if (collapsible) {
        const toggleLabel = isExpanded ? `Hide ${thread.replies.length} replies` : `Show ${thread.replies.length} replies`;
        const toggleBtn = remoteActionBtn(doc, toggleLabel, 'sb-remote-replies-toggle', () => {
          opts.onToggleThread(thread.root.id, !isExpanded);
        }, false, isExpanded ? 'chevron-down' : 'chevron-right');
        toggleBtn.setAttribute('aria-expanded', String(isExpanded));
        repliesWrap.appendChild(toggleBtn);
      }
      if (isExpanded) {
        for (const reply of thread.replies) {
          const parentComment = (reply.parentId && byId.get(reply.parentId)) || thread.root;
          repliesWrap.appendChild(buildRemoteCommentRowEl(doc, {
            comment: reply,
            parentComment,
            ticket,
            specPath: opts.specPath,
            canSendToChat: opts.canSendToChat,
            now,
            isReply: true,
            imageCache: opts.imageCache,
            inFlightImages: opts.inFlightImages,
            fetchImage: opts.fetchImage,
            onOpenExternal: opts.onOpenExternal,
            onCiteToAi: opts.onCiteToAi,
            onReply: makeReplyHandler(reply),
          }));
        }
      }
      row.appendChild(repliesWrap);
    }
    list.appendChild(row);
  }
  if (opts.canPost && opts.composer.open) {
    list.appendChild(createRemoteCommentsComposer(doc, {
      target: opts.composer.target ?? { platform: ticket.platform },
      initialText: opts.composer.text,
      initialImages: opts.composer.images,
      errorMessage: opts.composer.error,
      busy: opts.composer.busy,
      onDraftChange: opts.composer.onDraftChange,
      onClearReplyTarget: opts.composer.onClearReplyTarget,
      onCancel: opts.composer.onCancel,
      onSubmit: opts.composer.onSubmit,
    }));
  }
  return list;
}
