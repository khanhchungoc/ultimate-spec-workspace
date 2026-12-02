export interface DocumentHistory {
  reset: (initialContent: string) => void;
  push: (content: string) => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  undo: () => string | null;
  redo: () => string | null;
  current: () => string | null;
}

/**
 * Maintains per-document undo/redo text snapshots for editable spec files.
 */
export function createDocumentHistory(maxEntries = 100): DocumentHistory {
  const entries: string[] = [];
  let index = -1;

  return {
    reset(initialContent: string) {
      entries.length = 0;
      entries.push(initialContent);
      index = 0;
    },
    push(content: string) {
      if (index >= 0 && entries[index] === content) return false;
      if (index < entries.length - 1) {
        entries.splice(index + 1);
      }
      entries.push(content);
      if (entries.length > maxEntries) {
        entries.shift();
      }
      index = entries.length - 1;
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
  };
}
