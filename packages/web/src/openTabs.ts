import type { OpenTabItem } from '../../ui-core/src/adapter.ts';

export interface WebOpenTabsOptions {
  /** Navigate the current browser tab to `path` (empty string for Home). */
  onNavigate: (path: string) => void;
  /** Optional BroadcastChannel constructor override for tests. */
  createChannel?: (name: string) => BroadcastChannelLike | null;
  /** Stable id of the opened folder: tabs showing other folders are not listed. */
  scope?: string;
  /** The page starts on Home, which is not recorded as a path: list it until a path is. */
  startsOnHome?: boolean;
  /** Tell the user about something this tab cannot do. */
  onNotice?: (message: string) => void;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
  close(): void;
}

interface RemoteTabState {
  id: string;
  path: string;
  dirty: boolean;
}

type ChannelMessage =
  | { type: 'hello'; tab: RemoteTabState }
  | { type: 'state'; tab: RemoteTabState }
  | { type: 'bye'; id: string }
  | { type: 'reviewed'; path: string };

const CHANNEL_NAME = 'sb-open-tabs';
/** Limits for messages from other tabs, which are not trusted. */
const MAX_MESSAGE_CHARS = 4096;
const MAX_REMOTE_TABS = 200;

function isShortString(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_MESSAGE_CHARS;
}

function titleForPath(path: string): string {
  if (!path) return 'Home';
  const sep = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return sep >= 0 ? path.slice(sep + 1) : path;
}

function makeSelfId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web-${crypto.randomUUID()}`;
  }
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Tracks open tabs for the web app:
 * - Session files opened in the current tab (stay listed until closed)
 * - Live sibling browser tabs on the same origin discovered via BroadcastChannel
 */
export function createWebOpenTabs(opts: WebOpenTabsOptions) {
  const selfId = makeSelfId();
  let activePath = '';
  const dirtyByPath = new Map<string, boolean>();
  // Ordered list of paths opened in this browser tab session.
  const sessionPaths: string[] = [];
  // Live sibling browser tabs keyed by remote tab id.
  const remoteTabs = new Map<string, RemoteTabState>();
  // Window references for tabs we opened via window.open so we can focus/close them.
  const windowRefs = new Map<string, Window>();

  const tabListeners = new Set<() => void>();
  const reviewedListeners = new Set<(path: string) => void>();
  const changed = () => tabListeners.forEach((cb) => cb());

  const channelName = opts.scope ? `${CHANNEL_NAME}:${opts.scope}` : CHANNEL_NAME;
  let channel: BroadcastChannelLike | null = null;
  if (opts.createChannel) {
    channel = opts.createChannel(channelName);
  } else if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(channelName);
    } catch {
      channel = null;
    }
  }

  function selfState(): RemoteTabState {
    return {
      id: selfId,
      path: activePath,
      dirty: dirtyByPath.get(activePath) === true,
    };
  }

  function broadcast(msg: ChannelMessage): void {
    try {
      channel?.postMessage(msg);
    } catch {
      // Channel closed or unsupported.
    }
  }

  if (channel) {
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as ChannelMessage | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'reviewed') {
        const { path } = data;
        if (isShortString(path) && path) reviewedListeners.forEach((cb) => cb(path));
        return;
      }
      if (data.type === 'bye') {
        if (isShortString(data.id) && remoteTabs.delete(data.id)) changed();
        return;
      }
      if (data.type !== 'hello' && data.type !== 'state') return;
      const tab = data.tab;
      if (!tab || !isShortString(tab.id) || !isShortString(tab.path) || tab.id === selfId) return;
      if (!remoteTabs.has(tab.id) && remoteTabs.size >= MAX_REMOTE_TABS) return;
      remoteTabs.set(tab.id, { id: tab.id, path: tab.path, dirty: tab.dirty === true });
      if (data.type === 'hello') {
        broadcast({ type: 'state', tab: selfState() });
      }
      changed();
    };
    broadcast({ type: 'hello', tab: selfState() });
  }

  function recordPath(path: string): void {
    const normalized = path.trim();
    if (!sessionPaths.includes(normalized)) {
      sessionPaths.push(normalized);
    }
  }

  function pruneClosedWindows(): void {
    for (const [key, ref] of windowRefs) {
      if (ref.closed) windowRefs.delete(key);
    }
  }

  return {
    selfId,

    setActivePath(path: string): void {
      activePath = path.trim();
      recordPath(activePath);
      broadcast({ type: 'state', tab: selfState() });
      changed();
    },

    setDirty(path: string, dirty: boolean): void {
      const normalized = path.trim();
      if (dirty) dirtyByPath.set(normalized, true);
      else dirtyByPath.delete(normalized);
      if (normalized === activePath) {
        broadcast({ type: 'state', tab: selfState() });
      }
      changed();
    },

    /** Called when the list of tabs or an unsaved marker changes. */
    onChanged(cb: () => void): () => void {
      tabListeners.add(cb);
      return () => void tabListeners.delete(cb);
    },

    /** Tell other tabs of this folder that a file's reviewed copy was saved or forgotten. */
    announceReviewed(path: string): void {
      broadcast({ type: 'reviewed', path });
    },

    onReviewed(cb: (path: string) => void): () => void {
      reviewedListeners.add(cb);
      return () => void reviewedListeners.delete(cb);
    },

    registerOpenedWindow(path: string, ref: Window | null): void {
      const normalized = path.trim();
      recordPath(normalized);
      if (ref) {
        windowRefs.set(`path:${normalized}`, ref);
      }
      changed();
    },

    getTabs(): OpenTabItem[] {
      pruneClosedWindows();
      const items: OpenTabItem[] = [];
      const byPath = new Map<string, OpenTabItem>();
      const add = (item: OpenTabItem) => {
        byPath.set(item.path, item);
        items.push(item);
      };

      if (opts.startsOnHome && sessionPaths.length === 0) add({ id: 'path:', path: '', title: 'Home', active: true, canClose: false });

      for (const path of sessionPaths) {
        add({
          id: `path:${path}`,
          path,
          title: titleForPath(path),
          active: path === activePath,
          dirty: dirtyByPath.get(path) === true,
        });
      }

      for (const tab of remoteTabs.values()) {
        const listed = byPath.get(tab.path);
        if (listed) {
          if (tab.dirty) listed.dirty = true;
          continue;
        }
        add({
          id: `remote:${tab.id}`,
          path: tab.path,
          // Switching opens the file here: a page cannot focus or close another browser tab.
          title: `${titleForPath(tab.path)} (other tab)`,
          active: false,
          dirty: tab.dirty,
          canClose: false,
        });
      }

      return items;
    },

    switchToTab(tabId: string): void {
      pruneClosedWindows();
      if (tabId.startsWith('path:')) {
        const targetPath = tabId.slice(5);
        if (targetPath === activePath) return;
        const ref = windowRefs.get(tabId);
        if (ref && !ref.closed) {
          try {
            ref.focus();
            return;
          } catch {
            // Fall back to in-tab navigation.
          }
        }
        opts.onNavigate(targetPath);
        return;
      }
      if (tabId.startsWith('remote:')) {
        const remoteId = tabId.slice(7);
        const remote = remoteTabs.get(remoteId);
        if (remote) opts.onNavigate(remote.path);
      }
    },

    closeTab(tabId: string): void {
      pruneClosedWindows();
      if (tabId.startsWith('path:')) {
        const targetPath = tabId.slice(5);
        const ref = windowRefs.get(tabId);
        if (ref && !ref.closed) {
          try {
            ref.close();
          } catch {
            // Ignore browser close restrictions.
          }
        }
        windowRefs.delete(tabId);
        dirtyByPath.delete(targetPath);

        const idx = sessionPaths.indexOf(targetPath);
        if (idx >= 0) {
          sessionPaths.splice(idx, 1);
          if (targetPath === activePath) {
            const nextPath = sessionPaths[Math.min(idx, sessionPaths.length - 1)] ?? '';
            opts.onNavigate(nextPath);
          }
        }
        changed();
        return;
      }
      if (tabId.startsWith('remote:')) {
        // Still open over there, so it stays listed.
        opts.onNotice?.('That file is open in another browser tab. Close it there.');
      }
    },

    destroy(): void {
      broadcast({ type: 'bye', id: selfId });
      try {
        channel?.close();
      } catch {
        // Ignore.
      }
      channel = null;
      windowRefs.clear();
    },
  };
}
