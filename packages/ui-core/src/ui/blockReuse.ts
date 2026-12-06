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

export interface ReconcilableNode {
  readonly parentNode: unknown;
}

export interface ReconcilableContainer<TNode extends ReconcilableNode> {
  appendChild(node: TNode): TNode;
  removeChild(node: TNode): TNode;
}

/**
 * Reconciles a container's children to match `nextChildren` in order while
 * keeping reused nodes connected and removing only obsolete `oldChildren`.
 * `beforeRemoveObsolete` runs after `nextChildren` are mounted and before
 * obsolete nodes are removed so stateful descendants (e.g. diagram iframes)
 * can be moved while both old and new parents remain connected.
 */
export function reconcileContainerChildren<TNode extends ReconcilableNode>(
  container: ReconcilableContainer<TNode>,
  oldChildren: readonly TNode[],
  nextChildren: readonly TNode[],
  beforeRemoveObsolete?: () => void,
): void {
  for (const child of nextChildren) {
    container.appendChild(child);
  }
  beforeRemoveObsolete?.();
  const nextChildrenSet = new Set(nextChildren);
  for (const oldChild of oldChildren) {
    if (!nextChildrenSet.has(oldChild) && oldChild.parentNode === container) {
      container.removeChild(oldChild);
    }
  }
}

