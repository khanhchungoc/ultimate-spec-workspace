/**
 * In a host with its own file list (VS Code): no list is drawn in the page. This keeps the change
 * marks for the toolbar, the board and the columns, and reads the tree again when files change.
 */
import type { GitSetupState, GitWorkingChange, StorageAdapter } from '../adapter.ts';
import type { AppSession } from './appSession.ts';
import { createFileActivityTracker, UPDATING_WINDOW_MS } from './fileActivity.ts';
import type { FileBrowserController, FileRowRules } from './fileBrowser.ts';
import { changeMarkerHtml } from './fileBrowserChrome.ts';
import { parentDir } from './fileManage.ts';
import { fileChangeState, isInGitRepo } from './fileTreeFilter.ts';

/** What the app uses of the file list, which may be this or the real one. */
export type AppFileBrowser = Omit<FileBrowserController, 'el' | 'headerActionsEl' | 'searchEl' | 'runMenuAction'>;

export interface HostFileListDeps {
  adapter: StorageAdapter;
  refreshTree(): Promise<unknown>;
  isPageHidden(): boolean;
  markTreeStale(): void;
  updateUi(): void;
}

export function createHostFileList(session: AppSession, host: HostFileListDeps): AppFileBrowser {
  const activity = createFileActivityTracker();
  const activityTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let treeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleTreeRefresh = () => {
    host.markTreeStale();
    if (host.isPageHidden()) return;
    if (treeRefreshTimer) clearTimeout(treeRefreshTimer);
    treeRefreshTimer = setTimeout(() => {
      treeRefreshTimer = null;
      if (host.isPageHidden()) return;
      void host.refreshTree().catch(() => {});
    }, 300);
  };
  const scheduleActivityClear = (path: string, delayMs: number) => {
    clearTimeout(activityTimers.get(path));
    activityTimers.set(
      path,
      setTimeout(() => {
        activityTimers.delete(path);
        host.updateUi();
      }, delayMs)
    );
  };
  const noop = () => {};
  // The host's sidebar has its own copy. This one is for the marks on the board.
  let gitChanges = new Map<string, GitWorkingChange>();
  let gitSetup: GitSetupState | null = null;
  const applyGitChanges = (changes: readonly GitWorkingChange[]) => {
    gitChanges = new Map(changes.map((c) => [c.path, c]));
    host.updateUi();
  };
  let gitAsked = false;
  const askGit = () => {
    if (gitAsked) return;
    gitAsked = true;
    host.adapter.git?.onStatusChanged?.(applyGitChanges);
    void host.adapter.git?.getSetupState?.().then((state) => {
      gitSetup = state;
      host.updateUi();
    }).catch(noop);
    void host.adapter.git?.getStatus?.().then(applyGitChanges).catch(noop);
  };
  const changeOf = (path: string) => fileChangeState(activity.stateOf(path), gitChanges.get(path), isInGitRepo(parentDir(path), gitSetup));
  const rows: FileRowRules = {
    isHidden: (node) => node.hidden === true || Boolean(session.settings.hiddenPaths?.includes(node.path)),
    marker(path, isDir) {
      askGit();
      if (!isDir) return changeMarkerHtml(false, changeOf(path));
      return changeMarkerHtml(true, isInGitRepo(path, gitSetup) ? null : activity.stateUnder(path));
    },
    toggleHidden(path) {
      const hidden = new Set(session.settings.hiddenPaths ?? []);
      if (!hidden.delete(path)) hidden.add(path);
      session.settings = { ...session.settings, hiddenPaths: [...hidden] };
      void host.adapter.saveSettings(session.settings);
    },
  };
  return {
    rows,
    async reload() {
      if (host.isPageHidden()) {
        host.markTreeStale();
        return;
      }
      await host.refreshTree().catch(() => {});
    },
    render: noop,
    setActivePath(path) {
      if (path) activity.markSeen(path);
      host.updateUi();
    },
    setBookmarksData: noop,
    setBookmarksState: noop,
    revealFolder: noop,
    setExpandedDirs: () => false,
    recordActivity(path, kind = 'changed', ageMs = 0) {
      activity.record(path, session.activePath, kind, Date.now() - ageMs);
      host.updateUi();
      if (kind === 'created' || kind === 'deleted') scheduleTreeRefresh();
      if (ageMs < UPDATING_WINDOW_MS) {
        scheduleActivityClear(path, UPDATING_WINDOW_MS + 50 - ageMs);
      }
    },
    recordActivityBatch(events) {
      const now = Date.now();
      let treeMutated = false;
      for (const ev of events) {
        activity.record(ev.path, session.activePath, ev.kind, now);
        scheduleActivityClear(ev.path, UPDATING_WINDOW_MS + 50);
        if (ev.kind === 'created' || ev.kind === 'deleted') treeMutated = true;
      }
      if (treeMutated) scheduleTreeRefresh();
      if (events.length > 0) host.updateUi();
    },
    isUpdating: (path) => activity.isUpdating(path),
    changeOf(path) {
      askGit(); // Only the board, Home and the columns ask, so other pages do not run Git.
      return changeOf(path);
    },
    markSeen(path) {
      activity.markSeen(path);
      host.updateUi();
    },
    setReviewState: noop,
  };
}
