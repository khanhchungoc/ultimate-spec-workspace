/**
 * Helpers for opening AI chat Markdown file changes in Spec Browser's track-changes diff view,
 * including when the file is already open in a Spec Browser tab.
 */

const DEFAULT_EXTERNAL_CHANGE_TTL_MS = 10 * 60 * 1000;

/** Returns true for VS Code AI chat diff original-document URI schemes (never `git:` or `file:`). */
export function isChatEditingDiffScheme(scheme: string | undefined | null): boolean {
  if (!scheme) return false;
  const lower = scheme.toLowerCase();
  return lower.startsWith('chat-editing-') || lower === 'vscode-chat-code-block';
}

export interface ExternalChangeTracker {
  markChanged(fsKey: string, now?: number): void;
  clear(fsKey: string): void;
  /** Returns true and clears the mark if `fsKey` was externally changed within the TTL window. */
  consume(fsKey: string, now?: number): boolean;
  has(fsKey: string, now?: number): boolean;
}

/**
 * Tracks Markdown files recently modified outside Spec Browser (for example by AI chat)
 * so re-opening an already-open tab enters compare mode instead of only revealing the regular view.
 */
export function createExternalChangeTracker(
  ttlMs: number = DEFAULT_EXTERNAL_CHANGE_TTL_MS
): ExternalChangeTracker {
  const changedAt = new Map<string, number>();

  function isFresh(key: string, now: number): boolean {
    const ts = changedAt.get(key);
    if (ts === undefined) return false;
    if (now - ts > ttlMs) {
      changedAt.delete(key);
      return false;
    }
    return true;
  }

  return {
    markChanged(fsKey: string, now = Date.now()) {
      if (!fsKey) return;
      changedAt.set(fsKey, now);
    },
    clear(fsKey: string) {
      if (!fsKey) return;
      changedAt.delete(fsKey);
    },
    consume(fsKey: string, now = Date.now()): boolean {
      if (!fsKey || !isFresh(fsKey, now)) return false;
      changedAt.delete(fsKey);
      return true;
    },
    has(fsKey: string, now = Date.now()): boolean {
      if (!fsKey) return false;
      return isFresh(fsKey, now);
    },
  };
}
