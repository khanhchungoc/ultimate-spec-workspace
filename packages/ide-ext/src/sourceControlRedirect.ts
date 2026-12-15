/**
 * State tracker for redirecting VS Code Source Control diff opens (`git:` URI scheme)
 * out of VS Code's broken side-by-side custom editor diff and into a dedicated Spec Explorer tab.
 */

const DEFAULT_STALE_MS = 5000;

export function isGitUriScheme(scheme: string | undefined | null): boolean {
  return Boolean(scheme && scheme.toLowerCase() === 'git');
}

/**
 * Extracts the underlying workspace file path from a VS Code `git:` URI.
 * VS Code's built-in Git extension encodes `{ path, ref }` in `uri.query`.
 */
export function resolveGitUriTargetPath(uri: { fsPath: string; query?: string }): string {
  if (uri.query) {
    try {
      const parsed = JSON.parse(uri.query) as { path?: unknown };
      if (typeof parsed?.path === 'string' && parsed.path.trim().length > 0) {
        return parsed.path;
      }
    } catch {
      // Non-JSON query; fall back to uri.fsPath.
    }
  }
  return uri.fsPath;
}

type RedirectPhase = 'closingDiff' | 'openingTarget';

interface RedirectEntry {
  phase: RedirectPhase;
  at: number;
}

export interface SourceControlRedirectTracker {
  /**
   * Starts closing a Source Control side-by-side custom diff for `fsKey`.
   * Returns `false` if a close/redirect for `fsKey` is already in progress.
   */
  beginClosingDiff(fsKey: string, now?: number): boolean;
  /** True while a broken side-by-side diff for `fsKey` is being closed. */
  isClosingDiff(fsKey: string, now?: number): boolean;
  /** Marks `fsKey` as intentionally opening in a new Spec Explorer tab from Source Control. */
  beginOpeningTarget(fsKey: string, now?: number): void;
  /** Consumes the Source Control open marker when `resolveCustomTextEditor` creates the new tab. */
  consumeOpeningTarget(fsKey: string, now?: number): boolean;
  /** Clears any tracked phase for `fsKey`. */
  clear(fsKey: string): void;
}

export function createSourceControlRedirectTracker(
  staleMs: number = DEFAULT_STALE_MS
): SourceControlRedirectTracker {
  const entries = new Map<string, RedirectEntry>();

  function getFresh(fsKey: string, now: number): RedirectEntry | undefined {
    if (!fsKey) return undefined;
    const entry = entries.get(fsKey);
    if (!entry) return undefined;
    if (now - entry.at > staleMs) {
      entries.delete(fsKey);
      return undefined;
    }
    return entry;
  }

  return {
    beginClosingDiff(fsKey: string, now = Date.now()): boolean {
      if (!fsKey) return false;
      const existing = getFresh(fsKey, now);
      if (existing?.phase === 'closingDiff') return false;
      entries.set(fsKey, { phase: 'closingDiff', at: now });
      return true;
    },

    isClosingDiff(fsKey: string, now = Date.now()): boolean {
      return getFresh(fsKey, now)?.phase === 'closingDiff';
    },

    beginOpeningTarget(fsKey: string, now = Date.now()): void {
      if (!fsKey) return;
      entries.set(fsKey, { phase: 'openingTarget', at: now });
    },

    consumeOpeningTarget(fsKey: string, now = Date.now()): boolean {
      const existing = getFresh(fsKey, now);
      if (existing?.phase !== 'openingTarget') return false;
      entries.delete(fsKey);
      return true;
    },

    clear(fsKey: string): void {
      if (!fsKey) return;
      entries.delete(fsKey);
    },
  };
}
