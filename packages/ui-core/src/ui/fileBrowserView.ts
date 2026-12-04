import type { FileOp, FileOpResult, FileTreeNode, ReviewSyncState, UserSettings } from '../adapter.ts';
import { createFileBrowser, type FileBrowserController, type FileMenuAction } from './fileBrowser.ts';
export type { FileMenuAction };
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
  /**
   * Activity from before this view existed, oldest first: outside changes, and
   * files opened in the spec browser (`seen`). `ageMs` is how long ago.
   */
  getActivityLog?(): Promise<ActivityLogEntry[]>;
  /** The file currently open in the spec browser. */
  onActiveFile(callback: (relativePath: string, shown?: boolean) => void): () => void;
  /** Expanded folders are shared with the Files drawer (settings.expandedDirs). */
  saveExpandedDirs(dirs: string[]): void;
  onExpandedDirsChanged?(callback: (dirs: string[]) => void): () => void;
  /** Outline pane open/closed and height (settings.outlineOpen / outlineHeight). Not saved when absent. */
  saveOutline?(state: { open: boolean; height?: number }): void;
  /** Review mode state of the spec browser (note counts + whole-file note button). */
  getReviewState?(): Promise<ReviewSyncState>;
  onReviewState?(callback: (state: ReviewSyncState) => void): () => void;
  /** Ask the spec browser in review mode to add a whole-file note. */
  addFileNote?(relativePath: string): void;
  /** File management (same as the Files drawer). */
  fileOp?(op: FileOp): Promise<FileOpResult>;
  /** Delegate right-click menu to VS Code's native `webview/context` menu. */
  nativeContextMenu?: boolean;
  addWorkspaceFolder?(): Promise<void>;
  removeWorkspaceFolder?(): Promise<void>;
}

export interface ActivityLogEntry {
  path: string;
  kind: FileActivityKind | 'seen';
  ageMs: number;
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
    saveOutline: host.saveOutline ? (state) => host.saveOutline?.(state) : undefined,
    onAddFileNote: host.addFileNote ? (path) => host.addFileNote?.(path) : undefined,
    fileOp: host.fileOp ? (op) => host.fileOp!(op) : undefined,
    nativeContextMenu: host.nativeContextMenu,
    addWorkspaceFolder: host.addWorkspaceFolder,
    removeWorkspaceFolder: host.removeWorkspaceFolder,
  });
  const applyReviewState = (state: ReviewSyncState | undefined) =>
    browser.setReviewState({
      active: Boolean(state?.active),
      counts: new Map(Object.entries(state?.counts ?? {})),
    });
  rootEl.appendChild(browser.el);

  let settings: UserSettings = { fontSize: 'medium' };
  let ideTheme: 'light' | 'dark' = 'light';
  // Keep the VS Code sidebar in the IDE's native UI font so it matches the default Explorer crispness.
  const applyTheme = () => applyRootTheme(rootEl, { ...settings, fontFamily: 'vscode' }, ideTheme);

  host.onFileActivity((path, kind) => browser.recordActivity(path, kind));
  host.onActiveFile((path) => browser.setActivePath(path));
  host.onReviewState?.(applyReviewState);
  host.onExpandedDirsChanged?.((dirs) => {
    browser.setExpandedDirs(dirs);
    browser.render();
  });
  host.onThemeChanged?.((theme) => {
    ideTheme = theme;
    settings = { ...settings, ideTheme: theme };
    applyTheme();
  });
  host.onSettingsChanged?.((next) => {
    settings = { ...next, ideTheme };
    applyTheme();
    browser.setOutlineState({ open: next.outlineOpen, height: next.outlineHeight });
  });

  void (async () => {
    if (host.getTheme) ideTheme = await host.getTheme();
    settings = { ...(await host.getSettings()), ideTheme };
    applyTheme();
    browser.setExpandedDirs(settings.expandedDirs);
    browser.setOutlineState({ open: settings.outlineOpen, height: settings.outlineHeight });
    await browser.reload();
    for (const entry of (await host.getActivityLog?.()) ?? []) {
      if (entry.kind === 'seen') browser.setActivePath(entry.path);
      else browser.recordActivity(entry.path, entry.kind, entry.ageMs);
    }
    if (host.getReviewState) applyReviewState(await host.getReviewState());
    browser.render();
  })();

  return browser;
}
