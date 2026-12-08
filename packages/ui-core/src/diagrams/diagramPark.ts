import type { DiagramMountHandle } from './diagramRouter.ts';

export interface ParkedDiagramEntry {
  key: string;
  path?: string;
  content?: string;
  card: HTMLElement;
  handle: DiagramMountHandle;
}

export interface ParkedPageDiagrams {
  entries: ParkedDiagramEntry[];
  htmlDiagrams: Record<string, string>;
}

export interface NavWindowItem {
  entry: { path: string };
}

/**
 * Returns the set of non-empty document paths within `±radius` steps of `current`
 * in navigation history (`backList` is newest-first, `forwardList` is oldest-first).
 */
export function getNavWindowPaths(
  backList: readonly NavWindowItem[],
  current: { path: string } | null,
  forwardList: readonly NavWindowItem[],
  radius = 1
): Set<string> {
  const out = new Set<string>();
  if (current?.path) out.add(current.path);
  const limit = Math.max(0, Math.floor(radius));
  for (let i = 0; i < limit && i < backList.length; i++) {
    const p = backList[i]?.entry.path;
    if (p) out.add(p);
  }
  for (let i = 0; i < limit && i < forwardList.length; i++) {
    const p = forwardList[i]?.entry.path;
    if (p) out.add(p);
  }
  return out;
}

export interface DiagramPark {
  park(
    path: string,
    entries: readonly ParkedDiagramEntry[],
    htmlDiagrams: Record<string, string>,
    isMounted?: (handle: DiagramMountHandle) => boolean
  ): void;
  peekHtmlDiagrams(path: string): Record<string, string> | null;
  take(path: string): ParkedPageDiagrams | null;
  evict(path: string): void;
  prune(allowedPaths: ReadonlySet<string>): void;
  clear(): void;
  size(): number;
  totalMounted(): number;
}

const DEFAULT_MAX_PARKED_MOUNTED = 8;

function destroyEntries(entries: readonly ParkedDiagramEntry[], parkHost: HTMLElement): void {
  for (const entry of entries) {
    entry.handle.destroy();
    if (entry.card.parentNode === parkHost) {
      entry.card.remove();
    }
  }
}

/**
 * Parks live mounted diagram cards in a hidden DOM container across nearby
 * navigation history pages so Back/Forward returns without reloading iframes.
 */
export function createDiagramPark(opts: {
  parkHost: HTMLElement;
  moveNode: (parent: HTMLElement, node: HTMLElement, before: Node | null) => void;
  maxMounted?: number;
}): DiagramPark {
  const { parkHost, moveNode } = opts;
  const maxMounted = Math.max(0, opts.maxMounted ?? DEFAULT_MAX_PARKED_MOUNTED);
  // Insertion-ordered map: oldest parked page sits first for LRU eviction.
  const pages = new Map<string, ParkedPageDiagrams>();

  const countMounted = (): number => {
    let total = 0;
    for (const p of pages.values()) total += p.entries.length;
    return total;
  };

  const evictPage = (path: string) => {
    const existing = pages.get(path);
    if (!existing) return;
    pages.delete(path);
    destroyEntries(existing.entries, parkHost);
  };

  const enforceCap = (newestPath: string) => {
    if (maxMounted === 0) {
      for (const path of Array.from(pages.keys())) evictPage(path);
      return;
    }
    for (const path of Array.from(pages.keys())) {
      if (countMounted() <= maxMounted) break;
      if (path === newestPath) continue;
      evictPage(path);
    }
    const newest = pages.get(newestPath);
    if (newest && countMounted() > maxMounted) {
      const overflow = countMounted() - maxMounted;
      const dropped = newest.entries.splice(newest.entries.length - overflow, overflow);
      destroyEntries(dropped, parkHost);
      if (newest.entries.length === 0) pages.delete(newestPath);
    }
  };

  return {
    park(path, entries, htmlDiagrams, isMounted) {
      evictPage(path);
      if (!path || entries.length === 0 || maxMounted === 0) {
        destroyEntries(entries, parkHost);
        return;
      }

      const kept: ParkedDiagramEntry[] = [];
      const discarded: ParkedDiagramEntry[] = [];
      for (const entry of entries) {
        const card = entry.handle.getCard();
        entry.card = card;
        const mounted = !isMounted || isMounted(entry.handle);
        if (mounted && card.isConnected) {
          kept.push(entry);
        } else {
          discarded.push(entry);
        }
      }
      destroyEntries(discarded, parkHost);
      if (kept.length === 0) return;

      for (const entry of kept) {
        moveNode(parkHost, entry.card, null);
      }
      pages.set(path, {
        entries: kept,
        htmlDiagrams: { ...htmlDiagrams },
      });
      enforceCap(path);
    },

    peekHtmlDiagrams(path) {
      const entry = pages.get(path);
      return entry ? { ...entry.htmlDiagrams } : null;
    },

    take(path) {
      const entry = pages.get(path);
      if (!entry) return null;
      pages.delete(path);
      return entry;
    },

    evict: evictPage,

    prune(allowedPaths) {
      for (const path of Array.from(pages.keys())) {
        if (!allowedPaths.has(path)) {
          evictPage(path);
        }
      }
    },

    clear() {
      for (const path of Array.from(pages.keys())) {
        evictPage(path);
      }
    },

    size: () => pages.size,
    totalMounted: countMounted,
  };
}
