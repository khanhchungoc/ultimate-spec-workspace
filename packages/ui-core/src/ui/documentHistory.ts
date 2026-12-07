export interface DocumentHistorySnapshot {
  entries: string[];
  index: number;
}

export type HistoryEditKind = 'insert' | 'delete' | 'discrete';

export interface HistoryPushOptions {
  coalesce?: boolean;
  kind?: HistoryEditKind;
  now?: number;
}

export interface DocumentHistory {
  reset: (initialContent: string) => void;
  push: (content: string, options?: HistoryPushOptions) => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  undo: () => string | null;
  redo: () => string | null;
  current: () => string | null;
  exportSnapshot: () => DocumentHistorySnapshot;
  restoreSnapshot: (snapshot: DocumentHistorySnapshot | null | undefined, currentText: string) => boolean;
}

const COALESCE_WINDOW_MS = 1000;

/**
 * Maintains per-document undo/redo text snapshots for editable spec files.
 */
export function createDocumentHistory(maxEntries = 50): DocumentHistory {
  const entries: string[] = [];
  let index = -1;
  let lastCoalesceKind: 'insert' | 'delete' | null = null;
  let lastCoalesceAt = 0;

  return {
    reset(initialContent: string) {
      entries.length = 0;
      entries.push(initialContent);
      index = 0;
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
    },
    push(content: string, options?: HistoryPushOptions) {
      if (index >= 0 && entries[index] === content) return false;
      const now = options?.now ?? Date.now();
      const kind = options?.kind ?? 'discrete';
      const canMerge =
        Boolean(options?.coalesce) &&
        (kind === 'insert' || kind === 'delete') &&
        lastCoalesceKind === kind &&
        index > 0 &&
        index === entries.length - 1 &&
        now - lastCoalesceAt <= COALESCE_WINDOW_MS;

      if (canMerge) {
        entries[index] = content;
        lastCoalesceAt = now;
        return true;
      }

      if (index < entries.length - 1) {
        entries.splice(index + 1);
      }
      entries.push(content);
      if (entries.length > maxEntries) {
        entries.shift();
      }
      index = entries.length - 1;
      if (options?.coalesce && (kind === 'insert' || kind === 'delete')) {
        lastCoalesceKind = kind;
        lastCoalesceAt = now;
      } else {
        lastCoalesceKind = null;
        lastCoalesceAt = 0;
      }
      return true;
    },
    canUndo() {
      return index > 0;
    },
    canRedo() {
      return index >= 0 && index < entries.length - 1;
    },
    undo() {
      if (index <= 0) return null;
      index -= 1;
      return entries[index] ?? null;
    },
    redo() {
      if (index < 0 || index >= entries.length - 1) return null;
      index += 1;
      return entries[index] ?? null;
    },
    current() {
      return index >= 0 ? (entries[index] ?? null) : null;
    },
    exportSnapshot() {
      return {
        entries: [...entries],
        index,
      };
    },
    restoreSnapshot(snapshot: DocumentHistorySnapshot | null | undefined, currentText: string) {
      if (!snapshot || typeof snapshot !== 'object') return false;
      if (!Array.isArray(snapshot.entries) || snapshot.entries.length === 0) return false;
      if (!Number.isInteger(snapshot.index)) return false;
      if (snapshot.index < 0 || snapshot.index >= snapshot.entries.length) return false;
      if (!snapshot.entries.every((entry) => typeof entry === 'string')) return false;
      if (snapshot.entries[snapshot.index] !== currentText) return false;

      const limit = Math.max(1, maxEntries);
      let start = 0;
      let end = snapshot.entries.length;
      if (end > limit) {
        if (snapshot.index >= end - limit) {
          start = end - limit;
        } else {
          end = Math.max(limit, snapshot.index + 1);
          start = end - limit;
        }
      }

      const trimmed = snapshot.entries.slice(start, end);
      entries.length = 0;
      entries.push(...trimmed);
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
      index = snapshot.index - start;
      return true;
    },
  };
}
