import { SPEC_PAGE_VIEWS, type SpecPageView } from '../../shared/src/specs.ts';
import { mountSpecBrowser, showConfirmDialog } from '../../ui-core/src/index.ts';
import type { FolderStore } from './folderStore.ts';
import { createWebAdapter, type WebHostEnv } from './webAdapter.ts';
import { createWebOpenTabs } from './openTabs.ts';
import { createRescanner } from './rescanner.ts';
import { forgetAllFolders, reviewedCopies } from './savedFolder.ts';

const SETTINGS_KEY = 'ultimate-spec-browser.settings';
const ACCESS_HISTORY_PREFIX = 'sb-access-history:';
const MIME: Record<string, string> = {
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', pdf: 'application/pdf',
  md: 'text/plain', markdown: 'text/plain', mmd: 'text/plain', mermaid: 'text/plain', html: 'text/plain',
  txt: 'text/plain', csv: 'text/plain', tsv: 'text/plain', json: 'text/plain',
};

function readAddress(): { path: string; heading: string | null; view: SpecPageView | undefined } {
  const params = new URLSearchParams(location.hash.slice(1));
  return { path: params.get('file') ?? '', heading: params.get('h'), view: SPEC_PAGE_VIEWS.find((v) => v === params.get('tab')) };
}

function addressFor(path: string, heading?: string | null, view?: SpecPageView): string {
  const params = new URLSearchParams();
  if (path) params.set('file', path);
  if (heading) params.set('h', heading);
  if (view) params.set('tab', view);
  const hash = params.toString();
  return `${location.pathname}${location.search}${hash ? `#${hash}` : ''}`;
}

function blobUrl(name: string, bytes: Uint8Array, rawTab = false): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const type = rawTab && ext === 'svg' ? 'text/plain' : (MIME[ext] ?? 'application/octet-stream');
  return URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type }));
}

const dark = matchMedia('(prefers-color-scheme: dark)');
const assetUrls = new Map<string, string>();

export interface BrowserPage {
  store: FolderStore;
  /** Keeps what the browser remembers of one folder apart from other folders. */
  workspaceKey: string;
  readOnly?: boolean;
  /** Sample files: opens this file first, and remembers nothing outside its own settings. */
  demoStart?: string;
}

/** Shows the spec browser on this page, with the files of `store`. */
export function startBrowser(appEl: HTMLElement, { store, workspaceKey, readOnly = false, demoStart }: BrowserPage) {
  const isDemo = demoStart !== undefined;
  const settingsKey = isDemo ? `${SETTINGS_KEY}.demo` : SETTINGS_KEY;
  appEl.hidden = false;
  const { path, heading, view } = readAddress();
  const env: WebHostEnv = {
    initialPath: path || demoStart || '',
    initialHeading: heading,
    initialView: view,
    readOnly,
    workspaceKey,
    loadSettings: () => {
      try {
        return localStorage.getItem(settingsKey);
      } catch {
        return null;
      }
    },
    storeSettings: (json) => {
      try {
        localStorage.setItem(settingsKey, json);
      } catch {
        // Private window or blocked storage: settings last for this visit only.
      }
    },
    loadAccessHistory: (workspaceKey) => {
      try {
        return localStorage.getItem(`${ACCESS_HISTORY_PREFIX}${workspaceKey}`);
      } catch {
        return null;
      }
    },
    storeAccessHistory: (workspaceKey, value) => {
      try {
        localStorage.setItem(`${ACCESS_HISTORY_PREFIX}${workspaceKey}`, value);
      } catch {
        // Private window or blocked storage: history lasts for this visit only.
      }
    },
    clearLocalStorage: () => {
      try {
        localStorage.removeItem(settingsKey);
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (isDemo ? k === ACCESS_HISTORY_PREFIX + workspaceKey : k.startsWith(ACCESS_HISTORY_PREFIX))) toRemove.push(k);
        }
        for (const k of toRemove) localStorage.removeItem(k);
      } catch {
        // Private window or blocked storage.
      }
    },
    ...(isDemo ? {} : { forgetFolder: forgetAllFolders, reviewedCopies }),
    getTheme: () => (dark.matches ? 'dark' : 'light'),
    onThemeChange: (cb) => dark.addEventListener('change', () => cb(dark.matches ? 'dark' : 'light')),
    copyText: (text) => navigator.clipboard.writeText(text),
    showingFile: (file) => {
      document.title = file ? `${file.split('/').pop()} · Ultimate Spec Explorer` : 'Ultimate Spec Explorer';
      if (readAddress().path !== file) history.pushState(null, '', addressFor(file));
      openTabs.setActivePath(file);
    },
    openTab: (file, slug, tab) => {
      const ref = window.open(addressFor(file, slug, tab), '_blank');
      openTabs.registerOpenedWindow(file, ref);
    },
    getOpenTabs: () => openTabs.getTabs(),
    switchToTab: (tabId) => openTabs.switchToTab(tabId),
    closeTab: (tabId) => openTabs.closeTab(tabId),
    onDirtyChange: (path, dirty) => openTabs.setDirty(path, dirty),
    onOpenTabsChanged: (cb) => openTabs.onChanged(cb),
    announceReviewed: (file) => openTabs.announceReviewed(file),
    onReviewedElsewhere: (cb) => openTabs.onReviewed(cb),
    openRaw: (name, bytes) => {
      const url = blobUrl(name, bytes, true);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    openExternalUrl: (url) => {
      const trimmed = url.trim();
      if (!/^(?:https?:\/\/|mailto:)/i.test(trimmed)) return;
      window.open(trimmed, '_blank', 'noopener,noreferrer');
    },
    assetUrl: (name, bytes, file) => {
      // One live address per file path; the old one is released.
      const old = assetUrls.get(file);
      if (old) URL.revokeObjectURL(old);
      const url = blobUrl(name, bytes);
      assetUrls.set(file, url);
      return url;
    },
    confirm: (req) => showConfirmDialog(appEl, req),
    pickImportFiles: async () => {
      if ('showOpenFilePicker' in window) {
        try {
          const handles = await (
            window as unknown as {
              showOpenFilePicker(opts: { multiple: boolean }): Promise<FileSystemFileHandle[]>;
            }
          ).showOpenFilePicker({ multiple: true });
          return Promise.all(
            handles.map(async (h) => {
              const f = await h.getFile();
              return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
            })
          );
        } catch (err) {
          if ((err as DOMException)?.name === 'AbortError') return [];
          throw err;
        }
      }
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.addEventListener('change', async () => {
          const files = Array.from(input.files ?? []);
          resolve(
            await Promise.all(
              files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
            )
          );
        });
        input.addEventListener('cancel', () => resolve([]));
        input.click();
      });
    },
    showError: (message) => {
      void showConfirmDialog(appEl, {
        title: 'File operation failed',
        message,
        buttons: [{ id: 'ok', label: 'OK', primary: true }],
      });
    },
  };
  const openTabs = createWebOpenTabs({
    onNavigate: (path) => adapter.navigate(path, null),
    scope: workspaceKey,
    startsOnHome: !readAddress().path,
    onNotice: (message) => {
      void showConfirmDialog(appEl, {
        title: 'Open in another tab',
        message,
        buttons: [{ id: 'ok', label: 'OK', primary: true }],
      });
    },
  });
  window.addEventListener('pagehide', () => openTabs.destroy());
  const adapter = createWebAdapter(store, env);
  mountSpecBrowser(appEl, adapter);

  window.addEventListener('popstate', () => {
    const next = readAddress();
    adapter.navigate(next.path, next.heading);
  });
  // Browsers cannot watch files. The open file is checked every 2 seconds while
  // the page is visible (agents edit it beside the browser); the whole file list
  // when the tab comes back and every 20 seconds or more, as large folders are slow to re-read.
  const rescanner = createRescanner({
    check: async (withTree) => {
      try {
        await adapter.checkForChanges(withTree);
      } catch (err) {
        console.warn('Could not check the folder for changes', err);
      }
    },
    isVisible: () => document.visibilityState === 'visible',
    treeEveryMs: 20000,
  });
  window.addEventListener('focus', () => void rescanner.request());
  document.addEventListener('visibilitychange', () => void rescanner.request());
  setInterval(() => void rescanner.tick(), 2000);
}
