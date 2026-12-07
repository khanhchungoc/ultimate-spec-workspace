import type { AuthorUncertainty } from '../adapter.ts';

/**
 * Compare mode (Version History): the diff engine runs against an older commit's text
 * instead of the AI-review snapshot (`lastReviewedText`), which keeps its own meaning.
 */
export interface CompareSession {
  hash: string;
  shortHash: string;
  /** Banner text, e.g. "docs: tighten rules · Ana · 3 days ago". */
  label: string;
  /** The "before" version (previous commit, or HEAD when comparing uncommitted changes). */
  baseText: string;
  /** The "after" version when viewing a historical commit (`Prev → Selected`); absent for `HEAD → Current`. */
  targetText?: string;
  /** True when inspecting a historical commit (`Prev → Selected`) rather than live `HEAD → Current`. */
  isCommitCompare?: boolean;
  scopeLabel?: string;
  authorUncertainty?: AuthorUncertainty;
}

/** The text the diff engine compares the document with. */
export function diffBaseText(session: CompareSession | null, lastReviewedText: string): string {
  return session ? session.baseText : lastReviewedText;
}

/**
 * Should a user edit also move the AI-review snapshot (so the edit is not shown as an outside change)?
 * Normally: when no changes are on screen. While comparing, the screen shows the old-version
 * diff, so look at the AI-review state itself: in sync only if nothing was waiting for review.
 */
export function editKeepsReviewInSync(
  session: CompareSession | null,
  lastReviewedText: string,
  currentText: string,
  shownDiffCount: number
): boolean {
  return session ? lastReviewedText === currentText : shownDiffCount === 0;
}
