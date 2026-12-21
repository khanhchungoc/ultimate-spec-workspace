import type { OpenTabItem } from '../../ui-core/src/adapter.ts';

export interface WebOpenTabsOptions {
  /** Navigate the current browser tab to `path` (empty string for Home). */
  onNavigate: (path: string) => void;
  /** Optional BroadcastChannel constructor override for tests. */
  createChannel?: (name: string) => BroadcastChannelLike | null;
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
  | { type: 'bye'; id: string };

const CHANNEL_NAME = 'sb-open-tabs';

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

  let channel: BroadcastChannelLike | null = null;
  if (opts.createChannel) {
    channel = opts.createChannel(CHANNEL_NAME);
  } else if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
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
      if (data.type === 'bye') {
        remoteTabs.delete(data.id);
        return;
      }
      const tab = data.tab;
      if (!tab || typeof tab.id !== 'string' || tab.id === selfId) return;
      remoteTabs.set(tab.id, {
        id: tab.id,
        path: typeof tab.path === 'string' ? tab.path : '',
        dirty: tab.dirty === true,
      });
      if (data.type === 'hello') {
        broadcast({ type: 'state', tab: selfState() });
      }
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
    },

    setDirty(path: string, dirty: boolean): void {
      const normalized = path.trim();
      if (dirty) dirtyByPath.set(normalized, true);
      else dirtyByPath.delete(normalized);
      if (normalized === activePath) {
        broadcast({ type: 'state', tab: selfState() });
      }
    },

    registerOpenedWindow(path: string, ref: Window | null): void {
      const normalized = path.trim();
      recordPath(normalized);
      if (ref) {
        windowRefs.set(`path:${normalized}`, ref);
      }
    },

    getTabs(): OpenTabItem[] {
      pruneClosedWindows();
      const items: OpenTabItem[] = [];
      const seenPaths = new Set<string>();

      for (const path of sessionPaths) {
        seenPaths.add(path);
        items.push({
          id: `path:${path}`,
          path,
          title: titleForPath(path),
          active: path === activePath,
          dirty: dirtyByPath.get(path) === true,
        });
      }

      for (const tab of remoteTabs.values()) {
        if (seenPaths.has(tab.path)) continue;
        seenPaths.add(tab.path);
        items.push({
          id: `remote:${tab.id}`,
          path: tab.path,
          title: titleForPath(tab.path),
          active: false,
          dirty: tab.dirty,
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
        return;
      }
      if (tabId.startsWith('remote:')) {
        remoteTabs.delete(tabId.slice(7));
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
