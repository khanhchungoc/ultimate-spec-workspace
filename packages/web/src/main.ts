import { createFsAccessStore } from './fsAccessStore.ts';
import { startBrowser } from './browserPage.ts';
import { folderId, forgetFolder, loadFolder, saveFolder } from './savedFolder.ts';

const appEl = document.getElementById('app')!;
const startEl = document.getElementById('start')!;
const reopenBtn = document.getElementById('reopen') as HTMLButtonElement;
const openBtn = document.getElementById('open') as HTMLButtonElement;
const messageEl = document.getElementById('message')!;

async function openInPage(folder: FileSystemDirectoryHandle, readOnly = false) {
  const workspaceKey = await folderId(folder);
  startEl.hidden = true;
  startBrowser(appEl, { store: createFsAccessStore(folder), workspaceKey, readOnly });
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
        await openInPage(folder, false);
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
  await openInPage(folder, true);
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
      await openInPage(saved, false);
      return;
    }
  } catch {
    // Corporate policy may block readwrite queries; try read-only below.
  }
  try {
    if ((await saved.queryPermission({ mode: 'read' })) === 'granted') {
      await openInPage(saved, true);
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
