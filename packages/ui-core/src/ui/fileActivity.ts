/**
 * Tracks which files are being written to outside the browser (an agent, a
 * script, another editor). The host only reports "this file was written", so
 * "being updated" means "written within the last UPDATING_WINDOW_MS".
 * Files changed while not open stay flagged as unseen until opened.
 */
export const UPDATING_WINDOW_MS = 8000;

export interface FileActivityTracker {
  /** Record a write. Files other than the open one become unseen. */
  record(path: string, activePath: string): void;
  isUpdating(path: string): boolean;
  hasUnseenChange(path: string): boolean;
  markSeen(path: string): void;
  /** Folder variants: true when any file inside the folder matches. */
  isUpdatingUnder(dir: string): boolean;
  hasUnseenChangeUnder(dir: string): boolean;
}

export function createFileActivityTracker(now: () => number = Date.now): FileActivityTracker {
  const lastWrite = new Map<string, number>();
  const unseen = new Set<string>();
  const isUpdating = (path: string) => {
    const t = lastWrite.get(path);
    return t !== undefined && now() - t < UPDATING_WINDOW_MS;
  };
  const inside = (dir: string) => (path: string) => path.startsWith(`${dir}/`);
  return {
    record(path, activePath) {
      lastWrite.set(path, now());
      if (path !== activePath) unseen.add(path);
    },
    isUpdating,
    hasUnseenChange(path) {
      return unseen.has(path);
    },
    markSeen(path) {
      unseen.delete(path);
    },
    isUpdatingUnder(dir) {
      return [...lastWrite.keys()].filter(inside(dir)).some(isUpdating);
    },
    hasUnseenChangeUnder(dir) {
      return [...unseen].some(inside(dir));
    },
  };
}
