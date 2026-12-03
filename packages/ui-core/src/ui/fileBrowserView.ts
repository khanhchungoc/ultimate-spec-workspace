import type { FileTreeNode, UserSettings } from '../adapter.ts';
import { createFileBrowser, type FileBrowserController } from './fileBrowser.ts';
import type { FileActivityKind } from './fileActivity.ts';
import { applyRootTheme } from './rootTheme.ts';

/** What a host (the VS Code sidebar view) provides to the standalone file browser. */
export interface FileBrowserViewHost {
  listTree(): Promise<FileTreeNode[]>;
  readFile(relativePath: string): Promise<string>;
  /** Open the file in the spec browser (optionally at a heading). */
  open(relativePath: string, headingSlug: string | null): void;
  getSettings(): Promise<UserSettings>;
  getTheme?(): Promise<'light' | 'dark'>;
  onThemeChanged?(callback: (theme: 'light' | 'dark') => void): () => void;
  onSettingsChanged?(callback: (settings: UserSettings) => void): () => void;
  onFileActivity(callback: (relativePath: string, kind?: FileActivityKind) => void): () => void;
  /** The file currently open in the spec browser. */
  onActiveFile(callback: (relativePath: string) => void): () => void;
  /** Expanded folders for this view (kept separate from the drawer's). */
  getExpandedDirs(): string[];
  saveExpandedDirs(dirs: string[]): void;
}

/**
 * Mounts the shared file browser on its own (VS Code sidebar view). It is the
 * exact component the Files drawer uses; only the drawer chrome is absent.
 */
export function mountFileBrowserView(container: HTMLElement, host: FileBrowserViewHost): FileBrowserController {
  container.innerHTML = '<div class="sb-root sb-file-browser-view" data-font-size="medium"></div>';
  const rootEl = container.firstElementChild as HTMLElement;

  const browser = createFileBrowser(document, {
    listTree: () => host.listTree(),
    readText: (path) => host.readFile(path),
    open: (path, headingSlug) => host.open(path, headingSlug),
    saveExpandedDirs: (dirs) => host.saveExpandedDirs(dirs),
  });
  rootEl.appendChild(browser.el);
  browser.setExpandedDirs(host.getExpandedDirs());

  let settings: UserSettings = { fontSize: 'medium' };
  let ideTheme: 'light' | 'dark' = 'light';
  const applyTheme = () => applyRootTheme(rootEl, settings, ideTheme);

  host.onFileActivity((path, kind) => browser.recordActivity(path, kind));
  host.onActiveFile((path) => browser.setActivePath(path));
  host.onThemeChanged?.((theme) => {
    ideTheme = theme;
    settings = { ...settings, ideTheme: theme };
    applyTheme();
  });
  host.onSettingsChanged?.((next) => {
    settings = { ...next, ideTheme };
    applyTheme();
  });

  void (async () => {
    if (host.getTheme) ideTheme = await host.getTheme();
    settings = { ...(await host.getSettings()), ideTheme };
    applyTheme();
    await browser.reload();
  })();

  return browser;
}
