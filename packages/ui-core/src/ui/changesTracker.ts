import type { FileChangeSummary } from '../diff/changeSummary.ts';
import { UPDATING_WINDOW_MS } from './fileActivity.ts';

export interface ChangesListItem {
  summary: FileChangeSummary;
  changing: boolean;
  open: boolean;
}

export interface ChangesTracker {
  /** Store the latest summary for a file; null removes it. */
  update(path: string, summary: FileChangeSummary | null): void;
  /** An outside write to this file just happened (at = ms, default now). */
  noteWrite(path: string, at?: number): void;
  /** True while writes keep arriving: last write less than UPDATING_WINDOW_MS ago. */
  isChanging(path: string): boolean;
  get(path: string): FileChangeSummary | undefined;
  /** Open files first (in the given order), then the rest sorted by folder path then file name. */
  list(openPaths: string[]): ChangesListItem[];
  count(): number;
  anyChanging(): boolean;
  /** Earliest time (ms) a currently-changing file becomes settled, or null. */
  nextSettleAt(): number | null;
  /** Rename/move: the entry follows (file key or folder prefix `from/`). */
  move(from: string, to: string): void;
  clear(): void;
}

function splitPath(path: string): { dir: string; name: string } {
  const i = path.lastIndexOf('/');
  return i < 0 ? { dir: '', name: path } : { dir: path.slice(0, i), name: path.slice(i + 1) };
}

function cmp(a: string, b: string): number {
  return a.toLowerCase().localeCompare(b.toLowerCase());
}

export function createChangesTracker(now: () => number = Date.now): ChangesTracker {
  let summaries = new Map<string, FileChangeSummary>();
  let writes = new Map<string, number>();

  const changing = (path: string): boolean => {
    const t = writes.get(path);
    return t !== undefined && now() - t < UPDATING_WINDOW_MS;
  };

  const remap = <T>(map: Map<string, T>, from: string, to: string, fix?: (v: T, p: string) => T) => {
    const next = new Map<string, T>();
    const prefix = from + '/';
    for (const [k, v] of map) {
      let nk = k;
      if (k === from) nk = to;
      else if (k.startsWith(prefix)) nk = to + '/' + k.slice(prefix.length);
      next.set(nk, nk !== k && fix ? fix(v, nk) : v);
    }
    return next;
  };

  return {
    update(path, summary) {
      if (summary === null) summaries.delete(path);
      else summaries.set(path, summary);
    },
    noteWrite(path, at = now()) {
      writes.set(path, at);
    },
    isChanging: changing,
    get: (path) => summaries.get(path),
    list(openPaths) {
      const openSet = new Set(openPaths);
      const items: ChangesListItem[] = [];
      for (const p of openPaths) {
        const summary = summaries.get(p);
        if (summary && !items.some((i) => i.summary.path === p)) {
          items.push({ summary, changing: changing(p), open: true });
        }
      }
      const rest = [...summaries.keys()].filter((p) => !openSet.has(p));
      rest.sort((a, b) => {
        const x = splitPath(a);
        const y = splitPath(b);
        return cmp(x.dir, y.dir) || cmp(x.name, y.name);
      });
      for (const p of rest) items.push({ summary: summaries.get(p)!, changing: changing(p), open: false });
      return items;
    },
    count: () => summaries.size,
    anyChanging() {
      for (const p of writes.keys()) if (changing(p)) return true;
      return false;
    },
    nextSettleAt() {
      let best: number | null = null;
      for (const [p, t] of writes) {
        if (!changing(p)) continue;
        const at = t + UPDATING_WINDOW_MS;
        if (best === null || at < best) best = at;
      }
      return best;
    },
    move(from, to) {
      summaries = remap(summaries, from, to, (s, p) => ({ ...s, path: p }));
      writes = remap(writes, from, to);
    },
    clear() {
      summaries.clear();
      writes.clear();
    },
  };
}
