/**
 * Compare mode (Version History): the diff engine runs against an older commit's text
 * instead of the AI-review snapshot (`lastReviewedText`), which keeps its own meaning.
 */
export interface CompareSession {
  hash: string;
  shortHash: string;
  /** Banner text, e.g. "docs: tighten rules · Ana · 3 days ago". */
  label: string;
  /** The old version; "Hide" on a change moves this base towards the current text. */
  baseText: string;
}

/**
 * Whether outside changes get highlighted. With highlights Off they are taken as reviewed at once;
 * Version History compare still shows its differences (the user asked for them).
 */
export function highlightsOutsideChanges(diffMode: 'sticky' | 'flash' | 'off', session: CompareSession | null): boolean {
  return diffMode !== 'off' || session !== null;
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
