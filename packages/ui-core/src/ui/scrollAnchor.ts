export interface BlockRect {
  id: string;
  top: number;
  bottom: number;
}

export interface ScrollAnchor {
  id: string;
  offsetTop: number;
  followingIds: string[];
}

export interface DiagramCacheKeyInput {
  kind: string;
  source: string;
  path?: string;
  title?: string;
  content?: string;
  theme?: string;
}

/**
 * Picks the first visible block whose top edge sits inside the viewport
 * (falling back to the first block intersecting the viewport when a single
 * tall block spans past both edges), along with its viewport offset and the
 * ordered IDs of following blocks.
 */
export function captureScrollAnchor(
  blocks: readonly BlockRect[],
  viewportHeight: number
): ScrollAnchor | null {
  if (blocks.length === 0 || viewportHeight <= 0) return null;

  let anchorIdx = blocks.findIndex((b) => b.top >= 0 && b.top < viewportHeight);
  if (anchorIdx < 0) {
    anchorIdx = blocks.findIndex((b) => b.bottom > 0 && b.top < viewportHeight);
  }
  if (anchorIdx < 0) return null;

  const anchor = blocks[anchorIdx];
  return {
    id: anchor.id,
    offsetTop: anchor.top,
    followingIds: blocks.slice(anchorIdx + 1).map((b) => b.id),
  };
}

/**
 * Finds the matching anchor block in the rebuilt list, falling back to the
 * nearest surviving following block when the anchor block was removed.
 */
export function findRestoreTarget(
  anchor: ScrollAnchor | null,
  blocks: readonly BlockRect[]
): BlockRect | null {
  if (!anchor || blocks.length === 0) return null;

  const exact = blocks.find((b) => b.id === anchor.id);
  if (exact) return exact;

  if (anchor.followingIds.length > 0) {
    const byId = new Map(blocks.map((b) => [b.id, b]));
    for (const nextId of anchor.followingIds) {
      const fallback = byId.get(nextId);
      if (fallback) return fallback;
    }
  }

  return null;
}

/**
 * Builds a collision-free cache key for a rendered diagram card so unchanged
 * diagrams can be reused across `renderDocument()` rebuilds.
 */
export function computeDiagramCacheKey(input: DiagramCacheKeyInput): string {
  return JSON.stringify([
    input.kind,
    input.source,
    input.path ?? '',
    input.title ?? '',
    input.theme ?? '',
    input.content ?? null,
  ]);
}
