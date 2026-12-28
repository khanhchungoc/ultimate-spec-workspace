import { BOARD_VIEW_PATH } from '../specView.ts';
import type { SpecTab } from './specTabs.ts';

export interface NavigationEntry {
  path: string;
  headingSlug?: string | null;
  /** The tab of a spec page. `headingSlug` then names the item of that page. */
  view?: SpecTab | 'auto';
}

export interface NavigationHistory {
  push: (path: string, headingSlug?: string | null, view?: NavigationEntry['view']) => void;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  back: () => NavigationEntry | null;
  forward: () => NavigationEntry | null;
  peekBack: () => NavigationEntry | null;
  peekForward: () => NavigationEntry | null;
  current: () => NavigationEntry | null;
  getBackList: () => { index: number; entry: NavigationEntry }[];
  getForwardList: () => { index: number; entry: NavigationEntry }[];
  goTo: (index: number) => NavigationEntry | null;
  clear: () => void;
}

/**
 * Maintains browser-style back/forward navigation history across opened spec files.
 * An empty path is the Home page.
 */
export function createNavigationHistory(maxEntries = 100): NavigationHistory {
  const entries: NavigationEntry[] = [];
  let index = -1;

  return {
    push(path: string, headingSlug?: string | null, view?: NavigationEntry['view']) {
      const currentEntry = index >= 0 ? entries[index] : null;
      // Each item's board or spec page is a page of its own; `headingSlug` carries the item.
      const otherBoard = (path === BOARD_VIEW_PATH || view !== undefined) && currentEntry?.headingSlug !== (headingSlug ?? null);
      if (currentEntry && currentEntry.path === path && !otherBoard) {
        if (headingSlug !== undefined) {
          currentEntry.headingSlug = headingSlug ?? null;
        }
        if (view) currentEntry.view = view;
        return;
      }
      if (index < entries.length - 1) {
        entries.splice(index + 1);
      }
      entries.push({ path, headingSlug: headingSlug ?? null, ...(view ? { view } : {}) });
      if (entries.length > maxEntries) {
        entries.shift();
      }
      index = entries.length - 1;
    },
    canGoBack() {
      return index > 0;
    },
    canGoForward() {
      return index >= 0 && index < entries.length - 1;
    },
    back() {
      if (index <= 0) return null;
      index -= 1;
      return entries[index] ?? null;
    },
    forward() {
      if (index < 0 || index >= entries.length - 1) return null;
      index += 1;
      return entries[index] ?? null;
    },
    peekBack() {
      return index > 0 ? entries[index - 1] : null;
    },
    peekForward() {
      return index >= 0 && index < entries.length - 1 ? entries[index + 1] : null;
    },
    current() {
      return index >= 0 ? entries[index] : null;
    },
    getBackList() {
      const list: { index: number; entry: NavigationEntry }[] = [];
      for (let i = index - 1; i >= 0; i--) {
        list.push({ index: i, entry: entries[i] });
      }
      return list;
    },
    getForwardList() {
      const list: { index: number; entry: NavigationEntry }[] = [];
      if (index < 0) return list;
      for (let i = index + 1; i < entries.length; i++) {
        list.push({ index: i, entry: entries[i] });
      }
      return list;
    },
    goTo(targetIndex: number) {
      if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= entries.length) {
        return null;
      }
      index = targetIndex;
      return entries[index] ?? null;
    },
    clear() {
      entries.length = 0;
      index = -1;
    },
  };
}
