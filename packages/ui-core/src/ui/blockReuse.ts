export interface BlockRenderKeyInput {
  id: string;
  type: string;
  raw: string;
  startLine: number;
  endLine: number;
  depth?: number;
  details?: string;
  startsOpen?: boolean;
  detailsEndLine?: number;
  isCollapsed: boolean;
  hasDiff: boolean;
  isEditing: boolean;
}

/**
 * Computes a deterministic cache key for whether a rendered block DOM node
 * can be reused verbatim on same-file re-renders.
 */
export function computeBlockRenderKey(input: BlockRenderKeyInput): string {
  return JSON.stringify([
    input.id,
    input.type,
    input.raw,
    input.startLine,
    input.endLine,
    input.depth ?? 0,
    input.details ?? '',
    input.startsOpen ?? false,
    input.detailsEndLine ?? 0,
    input.isCollapsed,
    input.hasDiff,
    input.isEditing,
  ]);
}
