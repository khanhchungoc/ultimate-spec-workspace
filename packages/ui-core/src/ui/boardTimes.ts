/** When the Markdown files last changed, for Home and for the sort by last update of the board. */
import type { StorageAdapter } from '../adapter.ts';
import { BOARD_VIEW_PATH } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import { isMarkdownFile } from './fileBrowser.ts';

export interface BoardTimesDeps {
  adapter: StorageAdapter;
  renderBoard(): void;
  updateHome(): void;
}

export function createBoardTimes(session: AppSession, deps: BoardTimesDeps) {
  const { adapter } = deps;
  /** A new map only if a time changed. */
  let times: ReadonlyMap<string, number> = new Map();
  let loading = false;
  let stale = false;
  /** The times were read once, or cannot be read. */
  let ready = false;

  /** Reads the times only while Home or the board uses them. Calls during a read lead to one more read. */
  async function refresh(): Promise<void> {
    stale = true;
    if (loading) return;
    loading = true;
    try {
      while (stale && adapter.getFileMtimes && (!session.activePath || (session.activePath === BOARD_VIEW_PATH && session.settings.specSort === 'updated'))) {
        stale = false;
        const found = Object.entries(await adapter.getFileMtimes()).filter(([path, time]) => isMarkdownFile(path) && Number.isFinite(time));
        if (found.length === times.size && found.every(([path, time]) => times.get(path) === time)) continue;
        times = new Map(found);
        if (session.activePath === BOARD_VIEW_PATH) deps.renderBoard();
        else if (ready) deps.updateHome();
      }
    } catch {
      // The last known times stay. Without any, the board uses the ID order.
    } finally {
      loading = false;
      if (!ready) {
        ready = true;
        deps.updateHome();
      }
    }
  }

  return { all: () => times, isReady: () => ready, refresh };
}
