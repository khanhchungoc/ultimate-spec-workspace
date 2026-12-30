export interface DocumentHistorySnapshot {
  entries: string[];
  index: number;
}

export interface DocumentHistoryWindow {
  entries: string[];
  startIndex: number;
  index: number;
  total: number;
}

export type HistoryEditKind = 'insert' | 'delete' | 'discrete';

export interface HistoryPushOptions {
  coalesce?: boolean;
  kind?: HistoryEditKind;
  /** Starts a new step even without a pause, for example in another table cell. */
  newRun?: boolean;
  now?: number;
}

export interface DocumentHistoryOptions {
  maxRamEntries?: number;
}

export interface DocumentHistory {
  reset: (initialContent: string) => void;
  push: (content: string, options?: HistoryPushOptions) => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  undo: () => string | null;
  redo: () => string | null;
  current: () => string | null;
  globalIndex: () => number;
  total: () => number;
  exportSnapshot: () => DocumentHistorySnapshot;
  restoreSnapshot: (snapshot: DocumentHistorySnapshot | null | undefined, currentText: string) => boolean;
  exportWindow: () => DocumentHistoryWindow;
  applyWindow: (win: DocumentHistoryWindow | null | undefined, expectedCurrentText?: string) => boolean;
  reconcileDiskBounds: (diskTotal: number, diskIndex: number) => void;
}

/** A pause of this length between two keys starts a new undo step. */
const COALESCE_WINDOW_MS = 1000;

/** How one input event joins the history: a run of typing or of deleting is one step, a paste is its own. */
export function historyMetaForInput(e?: Event): HistoryPushOptions {
  const inputType = (e as InputEvent | undefined)?.inputType ?? '';
  if (
    inputType === 'insertFromPaste' ||
    inputType === 'insertFromDrop' ||
    inputType === 'insertParagraph' ||
    inputType === 'deleteByCut'
  ) {
    return { coalesce: false, kind: 'discrete' };
  }
  if (inputType.startsWith('delete')) {
    return { coalesce: true, kind: 'delete' };
  }
  if (inputType.startsWith('insert') || inputType === '') {
    return { coalesce: true, kind: 'insert' };
  }
  return { coalesce: false, kind: 'discrete' };
}

/**
 * Maintains per-document undo/redo text snapshots for editable spec files.
 * When `maxRamEntries` is smaller than `maxEntries`, keeps only a sliding window in RAM
 * while tracking total logical steps for on-demand disk paging.
 */
export function createDocumentHistory(
  maxEntries = 50,
  opts?: DocumentHistoryOptions
): DocumentHistory {
  const limit = Math.max(1, maxEntries);
  const ramLimit =
    typeof opts?.maxRamEntries === 'number' && Number.isFinite(opts.maxRamEntries)
      ? Math.max(1, Math.min(limit, Math.floor(opts.maxRamEntries)))
      : limit;

  const entries: string[] = [];
  let index = -1;
  let ramStart = 0;
  let totalEntries = 0;
  let lastCoalesceKind: 'insert' | 'delete' | null = null;
  let lastCoalesceAt = 0;

  function trimRamWindow(): void {
    while (entries.length > ramLimit) {
      if (index > 0) {
        entries.shift();
        ramStart++;
        index--;
      } else {
        entries.pop();
      }
    }
  }

  return {
    reset(initialContent: string) {
      entries.length = 0;
      entries.push(initialContent);
      index = 0;
      ramStart = 0;
      totalEntries = 1;
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
    },
    push(content: string, options?: HistoryPushOptions) {
      if (index >= 0 && entries[index] === content) return false;
      const now = options?.now ?? Date.now();
      const kind = options?.kind ?? 'discrete';
      const atTip = ramStart + index === totalEntries - 1;
      const canMerge =
        Boolean(options?.coalesce) &&
        !options?.newRun &&
        (kind === 'insert' || kind === 'delete') &&
        lastCoalesceKind === kind &&
        ramStart + index > 0 &&
        atTip &&
        now - lastCoalesceAt < COALESCE_WINDOW_MS;

      if (canMerge) {
        entries[index] = content;
        lastCoalesceAt = now;
        return true;
      }

      if (index < entries.length - 1) {
        entries.splice(index + 1);
      }
      totalEntries = ramStart + index + 1;
      entries.push(content);
      index += 1;
      totalEntries += 1;

      if (totalEntries > limit) {
        const dropGlobal = totalEntries - limit;
        totalEntries = limit;
        if (ramStart >= dropGlobal) {
          ramStart -= dropGlobal;
        } else {
          const shiftRam = dropGlobal - ramStart;
          ramStart = 0;
          if (shiftRam > 0) {
            entries.splice(0, shiftRam);
            index = Math.max(0, index - shiftRam);
          }
        }
      }
      trimRamWindow();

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
      return ramStart + index > 0;
    },
    canRedo() {
      return index >= 0 && ramStart + index < totalEntries - 1;
    },
    undo() {
      if (index <= 0) return null;
      index -= 1;
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
      return entries[index] ?? null;
    },
    redo() {
      if (index < 0 || index >= entries.length - 1) return null;
      index += 1;
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
      return entries[index] ?? null;
    },
    current() {
      return index >= 0 ? (entries[index] ?? null) : null;
    },
    globalIndex() {
      return index >= 0 ? ramStart + index : -1;
    },
    total() {
      return totalEntries;
    },
    exportSnapshot() {
      return {
        entries: [...entries],
        index,
      };
    },
    exportWindow() {
      return {
        entries: [...entries],
        startIndex: ramStart,
        index: index >= 0 ? ramStart + index : -1,
        total: totalEntries,
      };
    },
    restoreSnapshot(snapshot: DocumentHistorySnapshot | null | undefined, currentText: string) {
      if (!snapshot || typeof snapshot !== 'object') return false;
      if (!Array.isArray(snapshot.entries) || snapshot.entries.length === 0) return false;
      if (!Number.isInteger(snapshot.index)) return false;
      if (snapshot.index < 0 || snapshot.index >= snapshot.entries.length) return false;
      if (!snapshot.entries.every((entry) => typeof entry === 'string')) return false;
      if (snapshot.entries[snapshot.index] !== currentText) return false;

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
      const localIndex = snapshot.index - start;
      let ramSliceStart = 0;
      let ramSliceEnd = trimmed.length;
      if (ramSliceEnd > ramLimit) {
        if (localIndex >= ramSliceEnd - ramLimit) {
          ramSliceStart = ramSliceEnd - ramLimit;
        } else {
          ramSliceEnd = Math.max(ramLimit, localIndex + 1);
          ramSliceStart = ramSliceEnd - ramLimit;
        }
      }

      entries.length = 0;
      entries.push(...trimmed.slice(ramSliceStart, ramSliceEnd));
      ramStart = ramSliceStart;
      totalEntries = trimmed.length;
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
      index = localIndex - ramSliceStart;
      return true;
    },
    applyWindow(win: DocumentHistoryWindow | null | undefined, expectedCurrentText?: string) {
      if (!win || typeof win !== 'object') return false;
      if (!Array.isArray(win.entries) || win.entries.length === 0) return false;
      if (!Number.isInteger(win.startIndex) || win.startIndex < 0) return false;
      if (!Number.isInteger(win.total) || win.total < win.startIndex + win.entries.length) return false;
      if (!Number.isInteger(win.index)) return false;
      const localIdx = win.index - win.startIndex;
      if (localIdx < 0 || localIdx >= win.entries.length) return false;
      if (!win.entries.every((entry) => typeof entry === 'string')) return false;
      if (expectedCurrentText !== undefined && win.entries[localIdx] !== expectedCurrentText) return false;

      const cappedTotal = Math.min(limit, win.total);
      let ramSliceStart = 0;
      let ramSliceEnd = win.entries.length;
      if (ramSliceEnd > ramLimit) {
        if (localIdx >= ramSliceEnd - ramLimit) {
          ramSliceStart = ramSliceEnd - ramLimit;
        } else {
          ramSliceEnd = Math.max(ramLimit, localIdx + 1);
          ramSliceStart = ramSliceEnd - ramLimit;
        }
      }

      let nextRamStart = win.startIndex + ramSliceStart;
      if (nextRamStart + (ramSliceEnd - ramSliceStart) > cappedTotal) {
        const overflow = nextRamStart + (ramSliceEnd - ramSliceStart) - cappedTotal;
        if (nextRamStart + (localIdx - ramSliceStart) >= cappedTotal) {
          nextRamStart = Math.max(0, nextRamStart - overflow);
        } else {
          ramSliceEnd = Math.max(localIdx + 1, cappedTotal - win.startIndex);
          if (ramSliceEnd - ramSliceStart > ramLimit) {
            ramSliceStart = ramSliceEnd - ramLimit;
          }
          nextRamStart = win.startIndex + ramSliceStart;
        }
      }

      entries.length = 0;
      entries.push(...win.entries.slice(ramSliceStart, ramSliceEnd));
      ramStart = nextRamStart;
      totalEntries = Math.max(ramStart + entries.length, cappedTotal);
      if (totalEntries > limit) {
        const excess = totalEntries - limit;
        ramStart = Math.max(0, ramStart - excess);
        totalEntries = limit;
        if (ramStart + entries.length > totalEntries) {
          entries.length = Math.max(1, totalEntries - ramStart);
        }
      }
      index = Math.min(entries.length - 1, localIdx - ramSliceStart);
      lastCoalesceKind = null;
      lastCoalesceAt = 0;
      return true;
    },
    reconcileDiskBounds(diskTotal: number, diskIndex: number) {
      if (!Number.isInteger(diskTotal) || !Number.isInteger(diskIndex) || diskTotal < 0 || index < 0) return;
      if (diskTotal === 0) {
        entries.length = 0;
        index = -1;
        ramStart = 0;
        totalEntries = 0;
        return;
      }
      const cappedTotal = Math.min(limit, diskTotal);
      const targetIndex = Math.max(0, Math.min(cappedTotal - 1, diskIndex));
      const curGlobal = ramStart + index;
      const droppedFromFront = curGlobal - targetIndex;
      if (droppedFromFront > 0) {
        ramStart -= droppedFromFront;
        if (ramStart < 0) {
          const dropRam = -ramStart;
          entries.splice(0, dropRam);
          index = Math.max(0, index - dropRam);
          ramStart = 0;
        }
      }
      const maxFromRamStart = Math.max(1, cappedTotal - ramStart);
      if (entries.length > maxFromRamStart) {
        entries.length = maxFromRamStart;
        if (index >= entries.length) index = entries.length - 1;
      }
      totalEntries = Math.max(ramStart + entries.length, cappedTotal);
    },
  };
}
