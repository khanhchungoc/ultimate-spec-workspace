/** Feature bridge connecting the Remote Comments UI section into the Comments side panel in Spec mode. */
import type { RemoteCommentsConfig, RemoteTrackerChoice } from '../../../shared/src/remoteComments.ts';
import type { StorageAdapter } from '../adapter.ts';
import type { SpecModel } from '../specView.ts';
import { specFilePath } from '../specView.ts';
import type { SpecCommentItem } from '../markdown/comments.ts';
import type { AppSession } from './appSession.ts';
import { buildCommentsSectionHeader } from './commentsSectionHeader.ts';
import {
  createRemoteCommentsSection,
  type RemoteCommentsSectionController,
} from './remoteCommentsSection.ts';
import { ticketStatusStore } from './ticketStatus.ts';

export interface RemoteCommentsFeatureDeps {
  adapter: StorageAdapter;
  rightPanelBtnEl: HTMLButtonElement;
  rightPanelEl: HTMLElement;
  getSpecModel: () => SpecModel | null;
  readSiblingText: (path: string) => string | null;
  isDocBottomEligible?: () => boolean;
  saveSettings: () => void;
  showStatus: (message: string) => void;
  onConfigChange?: () => void;
}

export interface RemoteCommentsFeature {
  /** Prepares the Comments pane with a Remote Comments host above the local Markdown comments host. */
  mountHosts(paneEl: HTMLElement): void;
  /** Returns the stable bottom-of-document host element when in Spec mode and eligible, else null. */
  docHost(canShow: boolean): HTMLElement | null;
  /** Syncs visibility and mounting of the doc-bottom host when switching Spec/Board/List/Files tabs. */
  syncDocBottom(): void;
  /** Detaches active remote comment hosts when the document view or right panel is cleared. */
  clearDocBottom(): void;
  /** Updates local Markdown comments in their host and syncs remote comments for Spec mode. */
  syncWithLocal(
    updateLocal: (host: HTMLElement | null) => void,
    fallbackHost: HTMLElement | null,
    comments: readonly SpecCommentItem[]
  ): void;
  /** Binds the Backlog tracker controls in the Settings submenu. */
  bindSettingsMenu(menuEl: HTMLElement): void;
  /** Syncs remote comments state and Settings submenu controls with session.settings.remoteComments. */
  syncSettings(): void;
  /** Opens the file's comments, before one of them is shown to the user. */
  revealLocal(): void;
  /** Cleans up listeners when the app unmounts. */
  destroy(): void;
}

function parentFolderOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(0, idx) : '';
}

function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

/** The files beside a spec that can name its ticket. */
export function siblingSpecPaths(knownFiles: readonly string[], specPath: string): string[] {
  const dir = parentFolderOf(specPath);
  if (!dir) return [];
  const prefix = `${dir}/`;
  return knownFiles
    .filter((p) => p !== specPath && p.startsWith(prefix) && !p.slice(prefix.length).includes('/') && isMarkdownPath(p))
    .slice(0, 8);
}

/** Opens a ticket, or a link of its comments, outside the app. */
export function openRemoteUrl(adapter: StorageAdapter, url: string): void {
  if (adapter.openExternalUrl) void adapter.openExternalUrl(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

function formatBadgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export function createRemoteCommentsFeature(
  session: AppSession,
  deps: RemoteCommentsFeatureDeps
): RemoteCommentsFeature {
  const { adapter, rightPanelBtnEl, rightPanelEl } = deps;
  const supported = Boolean(adapter.capabilities.remoteComments && adapter.remoteComments);

  let remoteHostEl: HTMLElement | null = null;
  let docBottomEl: HTMLElement | null = null;
  let localHeaderEl: HTMLElement | null = null;
  let localHostEl: HTMLElement | null = null;
  let section: RemoteCommentsSectionController | null = null;
  let settingsMenuEl: HTMLElement | null = null;
  let signOutBusy = false;
  let syncSeq = 0;
  let lastSyncedPath = '';
  let localCount = 0;
  let localTotal = 0;
  let remoteCount = 0;
  /** The user's own open or closed choice for the file comments, kept while that file is open. */
  let localChoice: { path: string; collapsed: boolean } | null = null;

  const localCollapsed = () => (localChoice?.path === session.activePath ? localChoice.collapsed : localTotal === 0);

  function syncSettingsMenu(): void {
    if (!settingsMenuEl) return;
    const platform = session.settings.remoteComments?.platform;
    settingsMenuEl.querySelectorAll('[data-remote-tracker-opt]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-remote-tracker-opt') === platform));
    });
    const accountRowEl = settingsMenuEl.querySelector('#sb-remote-account-row') as HTMLElement | null;
    if (accountRowEl) {
      accountRowEl.hidden = platform !== 'ado' && platform !== 'jira';
    }
  }

  function renderLocalHeader(): void {
    if (!localHeaderEl || !localHostEl) return;
    if (localHeaderEl.hidden) {
      localHostEl.hidden = false;
      return;
    }
    const collapsed = localCollapsed();
    localHostEl.hidden = collapsed;
    localHeaderEl.replaceChildren(buildCommentsSectionHeader(localHeaderEl.ownerDocument, {
      label: 'File comments',
      collapsed,
      count: localCount,
      countLabel: `${localCount} open file comments`,
      onToggle: () => {
        localChoice = { path: session.activePath, collapsed: !collapsed };
        renderLocalHeader();
        localHeaderEl?.querySelector<HTMLElement>('.sb-cs-toggle')?.focus({ preventScroll: true });
      },
    }));
  }

  function revealLocal(): void {
    if (!localHeaderEl || localHeaderEl.hidden || !localCollapsed()) return;
    localChoice = { path: session.activePath, collapsed: false };
    renderLocalHeader();
  }

  function syncCommentBadges(): void {
    const total = Math.max(0, localCount) + Math.max(0, remoteCount);
    const label = total > 0 ? formatBadgeCount(total) : '';

    // 1. Right sidebar toggle button badge
    let btnBadge = rightPanelBtnEl.querySelector<HTMLElement>('.sb-right-panel-btn-badge');
    if (total > 0) {
      if (!btnBadge) {
        btnBadge = document.createElement('span');
        btnBadge.className = 'sb-right-panel-btn-badge';
        btnBadge.setAttribute('aria-hidden', 'true');
        rightPanelBtnEl.appendChild(btnBadge);
      }
      btnBadge.textContent = label;
      const suffix = total === 1 ? '1 comment' : `${total} comments`;
      rightPanelBtnEl.title = `Show/hide file info and comments (${suffix})`;
      rightPanelBtnEl.setAttribute('aria-label', `File info and comments panel (${suffix})`);
    } else {
      btnBadge?.remove();
      rightPanelBtnEl.title = 'Show/hide file info and comments';
      rightPanelBtnEl.setAttribute('aria-label', 'File info and comments panel');
    }

    // 2. Comments tab header count badge
    const tabBtn = rightPanelEl.querySelector<HTMLElement>('#sb-rp-tab-comments');
    if (tabBtn) {
      let tabBadge = tabBtn.querySelector<HTMLElement>('.sb-right-panel-tab-count');
      if (total > 0) {
        if (!tabBadge) {
          tabBadge = document.createElement('span');
          tabBadge.className = 'sb-right-panel-tab-count';
          tabBtn.appendChild(tabBadge);
        }
        tabBadge.textContent = label;
      } else {
        tabBadge?.remove();
      }
    }
  }

  if (supported && adapter.remoteComments) {
    const remote = adapter.remoteComments;
    section = createRemoteCommentsSection({
      getConfig: () => session.settings.remoteComments ?? {},
      saveConfig: (next: RemoteCommentsConfig) => {
        const prev = session.settings.remoteComments;
        session.settings = { ...session.settings, remoteComments: next };
        deps.saveSettings();
        syncSettingsMenu();
        if (
          prev?.platform !== next.platform ||
          prev?.rule !== next.rule ||
          prev?.preferredUrlField !== next.preferredUrlField
        ) {
          deps.onConfigChange?.();
        }
      },
      checkStatus: (platform) => remote.checkStatus(platform),
      fetchComments: (ticket, opts) => remote.fetchComments(ticket, opts),
      // A sign in or out changes what the tickets answer.
      runAction: (platform, action) => remote.runAction(platform, action).finally(() => ticketStatusStore(remote)?.clear()),
      ...(remote.fetchImage ? { fetchImage: (req) => remote.fetchImage!(req) } : {}),
      ...(remote.postComment ? { postComment: (payload) => remote.postComment!(payload) } : {}),
      openExternalUrl: (url) => openRemoteUrl(adapter, url),
      citeToAi: (text, specPath) => {
        void adapter.copyToClipboard(text, 'Remote comment');
        if (session.canSendToChat && adapter.sendToChat) {
          void adapter.sendToChat({ text, filePaths: [specPath], preserveFocus: false }).then(
            (outcome) => {
              deps.showStatus(
                outcome === 'prefilled' ? 'Sent comment to AI chat' : 'Copied comment for AI chat'
              );
            },
            () => deps.showStatus('Copied comment for AI chat')
          );
        } else {
          deps.showStatus('Copied comment for AI chat');
        }
      },
      canSendToChat: () => session.canSendToChat,
      onCountChange: (count) => {
        if (remoteCount === count) return;
        remoteCount = count;
        syncCommentBadges();
      },
    });
  }

  const onFocus = () => {
    section?.onWindowFocus();
  };
  if (supported && typeof window !== 'undefined') {
    window.addEventListener('focus', onFocus);
  }

  function isInSpecMode(path: string): boolean {
    if (!path || !isMarkdownPath(path)) return false;
    const model = deps.getSpecModel();
    if (!model) return false;
    return specFilePath(model, path).length > 0;
  }

  function isDocBottomVisible(path: string): boolean {
    return (
      Boolean(docBottomEl && docBottomEl.isConnected) &&
      isInSpecMode(path) &&
      (deps.isDocBottomEligible?.() ?? true)
    );
  }

  async function collectSiblings(activePath: string): Promise<{ path: string; content: string }[]> {
    const candidatePaths = siblingSpecPaths(session.knownFiles, activePath);
    if (candidatePaths.length === 0) return [];

    const out: { path: string; content: string }[] = [];
    const missing: string[] = [];
    for (const p of candidatePaths) {
      const cached = deps.readSiblingText(p);
      if (cached !== null) out.push({ path: p, content: cached });
      else missing.push(p);
    }
    if (missing.length > 0 && adapter.readMarkdownFiles) {
      try {
        const loaded = await adapter.readMarkdownFiles(missing);
        for (const file of loaded) {
          if (typeof file.text === 'string') out.push({ path: file.path, content: file.text });
        }
      } catch {
        // Ignore sibling read errors; active file matching still runs.
      }
    }
    return out;
  }

  function mountHosts(paneEl: HTMLElement): void {
    if (!supported) {
      remoteHostEl = null;
      localHeaderEl = null;
      localHostEl = paneEl;
      return;
    }
    paneEl.innerHTML = '';
    const rHost = document.createElement('div');
    rHost.id = 'sb-rp-remote-comments';
    rHost.className = 'sb-remote-comments-slot';

    const localLabel = document.createElement('div');
    localLabel.hidden = true;

    const lHost = document.createElement('div');
    lHost.id = 'sb-rp-local-comments';
    lHost.className = 'sb-local-comments-slot';

    paneEl.append(rHost, localLabel, lHost);
    remoteHostEl = rHost;
    localHeaderEl = localLabel;
    localHostEl = lHost;
    section?.setHost('panel', rHost, lastSyncedPath === session.activePath);
  }

  function docHost(canShow: boolean): HTMLElement | null {
    if (!supported || !canShow || !isInSpecMode(session.activePath)) return null;
    if (!docBottomEl) {
      docBottomEl = document.createElement('div');
      docBottomEl.className = 'sb-doc-remote-comments';
    }
    return docBottomEl;
  }

  function syncDocBottom(): void {
    if (!supported || !section) return;
    const showBottom = isDocBottomVisible(session.activePath);
    if (docBottomEl) docBottomEl.hidden = !showBottom;
    section.setHost('doc-bottom', showBottom ? docBottomEl : null);
  }

  function clearDocBottom(): void {
    if (!supported || !section) return;
    if (docBottomEl) docBottomEl.hidden = true;
    section.setHost('doc-bottom', null);
    section.setHost('panel', null);
  }

  function syncWithLocal(
    updateLocal: (host: HTMLElement | null) => void,
    fallbackHost: HTMLElement | null,
    comments: readonly SpecCommentItem[]
  ): void {
    localCount = comments.filter((c) => c.status === 'open').length;
    localTotal = comments.length;
    if (localChoice && localChoice.path !== session.activePath) localChoice = null;
    updateLocal(localHostEl && localHostEl.isConnected ? localHostEl : fallbackHost);
    if (!supported || !section || !remoteHostEl) {
      remoteCount = 0;
      syncCommentBadges();
      return;
    }
    const activePath = session.activePath;
    const specContent = session.currentText;
    if (!isInSpecMode(activePath)) {
      lastSyncedPath = '';
      if (localHeaderEl) localHeaderEl.hidden = true;
      renderLocalHeader();
      remoteCount = 0;
      if (docBottomEl) docBottomEl.hidden = true;
      section.setHost('doc-bottom', null);
      section.setContext(null);
      remoteHostEl.innerHTML = '';
      syncCommentBadges();
      return;
    }
    lastSyncedPath = activePath;
    if (localHeaderEl) localHeaderEl.hidden = false;
    renderLocalHeader();
    syncCommentBadges();
    const seq = ++syncSeq;
    const showBottom = isDocBottomVisible(activePath);
    if (docBottomEl) docBottomEl.hidden = !showBottom;
    section.setHost('panel', remoteHostEl, false);
    section.setHost('doc-bottom', showBottom ? docBottomEl : null, false);
    section.setContext({ specPath: activePath, specContent, siblingFiles: [] });
    void collectSiblings(activePath).then((siblingFiles) => {
      if (seq !== syncSeq || session.activePath !== activePath || siblingFiles.length === 0) return;
      section?.setContext({ specPath: activePath, specContent: session.currentText, siblingFiles });
    });
  }

  function bindSettingsMenu(menuEl: HTMLElement): void {
    settingsMenuEl = menuEl;
    menuEl.querySelectorAll('[data-remote-tracker-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPlatform = btn.getAttribute('data-remote-tracker-opt') as RemoteTrackerChoice | null;
        if (nextPlatform !== 'ado' && nextPlatform !== 'jira' && nextPlatform !== 'disabled') return;
        const config = session.settings.remoteComments ?? {};
        if (nextPlatform === config.platform) return;
        const nextConfig: RemoteCommentsConfig = nextPlatform === 'disabled'
          ? { ...config, platform: 'disabled' }
          : { ...config, platform: nextPlatform, rule: undefined, preferredUrlField: undefined, collapsed: false };
        session.settings = { ...session.settings, remoteComments: nextConfig };
        deps.saveSettings();
        section?.syncConfig();
        syncSettingsMenu();
        deps.onConfigChange?.();
      });
    });
    const signOutBtn = menuEl.querySelector('#sb-remote-signout-btn') as HTMLButtonElement | null;
    signOutBtn?.addEventListener('click', () => {
      if (signOutBusy || !section) return;
      const platform = session.settings.remoteComments?.platform;
      if (platform !== 'ado' && platform !== 'jira') return;
      signOutBusy = true;
      const prevLabel = signOutBtn.textContent ?? 'Sign out';
      signOutBtn.disabled = true;
      signOutBtn.textContent = 'Signing out...';
      void section.signOut(platform).then(
        (res) => {
          signOutBusy = false;
          signOutBtn.disabled = false;
          signOutBtn.textContent = prevLabel;
          const fallbackOk = platform === 'ado' ? 'Signed out from Azure DevOps' : 'Signed out from Jira';
          deps.showStatus(res.message || (res.ok ? fallbackOk : 'Could not sign out'));
        },
        () => {
          signOutBusy = false;
          signOutBtn.disabled = false;
          signOutBtn.textContent = prevLabel;
          deps.showStatus('Could not sign out');
        }
      );
    });
    syncSettingsMenu();
  }

  function syncSettings(): void {
    section?.syncConfig();
    syncSettingsMenu();
  }

  function destroy(): void {
    if (supported && typeof window !== 'undefined') {
      window.removeEventListener('focus', onFocus);
    }
    settingsMenuEl = null;
    signOutBusy = false;
    section?.clear();
  }

  return { mountHosts, docHost, syncDocBottom, clearDocBottom, syncWithLocal, bindSettingsMenu, syncSettings, revealLocal, destroy };
}
