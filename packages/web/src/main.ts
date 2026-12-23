import { mountSpecBrowser, showConfirmDialog } from '../../ui-core/src/index.ts';
import { createFsAccessStore } from './fsAccessStore.ts';
import { createWebAdapter, type WebHostEnv } from './webAdapter.ts';
import { createWebOpenTabs } from './openTabs.ts';
import { createRescanner } from './rescanner.ts';
import {
  folderId,
  forgetAllFolders,
  forgetFolder,
  loadFolder,
  reviewedCopies,
  saveFolder,
} from './savedFolder.ts';

const SETTINGS_KEY = 'ultimate-spec-browser.settings';
const ACCESS_HISTORY_PREFIX = 'sb-access-history:';
const MIME: Record<string, string> = {
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', pdf: 'application/pdf',
  md: 'text/plain', markdown: 'text/plain', mmd: 'text/plain', mermaid: 'text/plain', html: 'text/plain',
  txt: 'text/plain', csv: 'text/plain', tsv: 'text/plain', json: 'text/plain',
};

const appEl = document.getElementById('app')!;
const startEl = document.getElementById('start')!;
const reopenBtn = document.getElementById('reopen') as HTMLButtonElement;
const openBtn = document.getElementById('open') as HTMLButtonElement;
const messageEl = document.getElementById('message')!;

function readAddress(): { path: string; heading: string | null } {
  const params = new URLSearchParams(location.hash.slice(1));
  return { path: params.get('file') ?? '', heading: params.get('h') };
}

function addressFor(path: string, heading?: string | null): string {
  const params = new URLSearchParams();
  if (path) params.set('file', path);
  if (heading) params.set('h', heading);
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

async function startBrowser(folder: FileSystemDirectoryHandle, readOnly = false) {
  const workspaceKey = await folderId(folder);
  startEl.hidden = true;
  appEl.hidden = false;
  const { path, heading } = readAddress();
  const env: WebHostEnv = {
    initialPath: path,
    initialHeading: heading,
    readOnly,
    workspaceKey,
    loadSettings: () => {
      try {
        return localStorage.getItem(SETTINGS_KEY);
      } catch {
        return null;
      }
    },
    storeSettings: (json) => {
      try {
        localStorage.setItem(SETTINGS_KEY, json);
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
        localStorage.removeItem(SETTINGS_KEY);
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(ACCESS_HISTORY_PREFIX)) toRemove.push(k);
        }
        for (const k of toRemove) localStorage.removeItem(k);
      } catch {
        // Private window or blocked storage.
      }
    },
    forgetFolder: forgetAllFolders,
    getTheme: () => (dark.matches ? 'dark' : 'light'),
    onThemeChange: (cb) => dark.addEventListener('change', () => cb(dark.matches ? 'dark' : 'light')),
    copyText: (text) => navigator.clipboard.writeText(text),
    showingFile: (file) => {
      document.title = file ? `${file.split('/').pop()} · Ultimate Spec Browser` : 'Ultimate Spec Browser';
      if (readAddress().path !== file) history.pushState(null, '', addressFor(file));
      openTabs.setActivePath(file);
    },
    openTab: (file, slug) => {
      const ref = window.open(addressFor(file, slug), '_blank');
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
    reviewedCopies,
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
    onNotice: (message) => {
      void showConfirmDialog(appEl, {
        title: 'Open in another tab',
        message,
        buttons: [{ id: 'ok', label: 'OK', primary: true }],
      });
    },
  });
  window.addEventListener('pagehide', () => openTabs.destroy());
  const adapter = createWebAdapter(createFsAccessStore(folder), env);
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

function isPermissionOrSecurityError(err: unknown): boolean {
  const name = (err as DOMException)?.name;
  return name === 'SecurityError' || name === 'NotAllowedError';
}

async function useFolder(folder: FileSystemDirectoryHandle, readOnlyFallback = false) {
  if (!readOnlyFallback) {
    try {
      const rw = await folder.requestPermission({ mode: 'readwrite' });
      if (rw === 'granted') {
        await saveFolder(folder);
        await startBrowser(folder, false);
        return;
      }
    } catch (err) {
      if (!isPermissionOrSecurityError(err)) throw err;
    }
  }

  const ro = await folder.requestPermission({ mode: 'read' });
  if (ro !== 'granted') {
    messageEl.textContent = 'The browser needs permission to read files in that folder.';
    return;
  }
  await saveFolder(folder);
  await startBrowser(folder, true);
}

async function showStart() {
  if (!('showDirectoryPicker' in window)) {
    openBtn.hidden = true;
    messageEl.textContent =
      'This browser cannot open folders from your computer. Please use Chrome or Edge on a desktop computer.';
    return;
  }
  openBtn.addEventListener('click', async () => {
    try {
      let folder: FileSystemDirectoryHandle;
      let preferReadOnly = false;
      try {
        folder = await window.showDirectoryPicker({ id: 'spec-folder', mode: 'readwrite' });
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
        if (isPermissionOrSecurityError(err)) {
          folder = await window.showDirectoryPicker({ id: 'spec-folder', mode: 'read' });
          preferReadOnly = true;
        } else {
          throw err;
        }
      }
      await useFolder(folder, preferReadOnly);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') messageEl.textContent = String(err);
    }
  });

  const saved = await loadFolder();
  if (!saved) return;
  // Another tab of this site may already have permission: open straight away.
  try {
    if ((await saved.queryPermission({ mode: 'readwrite' })) === 'granted') {
      await startBrowser(saved, false);
      return;
    }
  } catch {
    // Corporate policy may block readwrite queries; try read-only below.
  }
  try {
    if ((await saved.queryPermission({ mode: 'read' })) === 'granted') {
      await startBrowser(saved, true);
      return;
    }
  } catch {
    // Fall through to Reopen button.
  }
  reopenBtn.hidden = false;
  openBtn.classList.remove('primary');
  reopenBtn.textContent = `Reopen “${saved.name}”`;
  reopenBtn.addEventListener('click', () =>
    useFolder(saved).catch(async (err) => {
      // The folder was moved or deleted since last time.
      await forgetFolder();
      reopenBtn.hidden = true;
      openBtn.classList.add('primary');
      messageEl.textContent = `Could not reopen that folder (${String(err)}). Please open it again.`;
    })
  );
}

void showStart();
