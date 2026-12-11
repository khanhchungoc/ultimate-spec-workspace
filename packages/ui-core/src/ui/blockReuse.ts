export interface BlockRenderKeyInput {
  id: string;
  type: string;
  raw: string;
  startLine?: number;
  endLine?: number;
  depth?: number;
  details?: string;
  startsOpen?: boolean;
  detailsEndLine?: number;
  isCollapsed: boolean;
  hasDiff: boolean;
  isEditing: boolean;
  extraKey?: string;
}

/**
 * Computes a deterministic cache key for whether a rendered block DOM node
 * can be reused verbatim on same-file re-renders.
 */
export function computeBlockRenderKey(input: BlockRenderKeyInput): string {
  const detailsSpan =
    input.detailsEndLine && input.startLine != null
      ? input.detailsEndLine - input.startLine
      : (input.detailsEndLine ?? 0);
  return JSON.stringify([
    input.id,
    input.type,
    input.raw,
    input.depth ?? 0,
    input.details ?? '',
    input.startsOpen ?? false,
    detailsSpan,
    input.isCollapsed,
    input.hasDiff,
    input.isEditing,
    input.extraKey ?? '',
  ]);
}

export interface ReconcilableNode {
  readonly parentNode: unknown;
  readonly nextSibling?: ReconcilableNode | null;
}

export interface ReconcilableContainer<TNode extends ReconcilableNode> {
  readonly firstChild?: TNode | null;
  appendChild(node: TNode): TNode;
  insertBefore?(node: TNode, ref: TNode | null): TNode;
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
  const nextChildrenSet = new Set<ReconcilableNode>(nextChildren);
  if (typeof container.insertBefore === 'function' && 'firstChild' in container) {
    let cursor: ReconcilableNode | null = container.firstChild ?? null;
    for (const child of nextChildren) {
      while (cursor && !nextChildrenSet.has(cursor)) {
        cursor = cursor.nextSibling ?? null;
      }
      if (cursor === child) {
        cursor = cursor.nextSibling ?? null;
      } else {
        container.insertBefore(child, cursor as TNode | null);
      }
    }
  } else {
    for (const child of nextChildren) {
      container.appendChild(child);
    }
  }
  beforeRemoveObsolete?.();
  for (const oldChild of oldChildren) {
    if (!nextChildrenSet.has(oldChild) && oldChild.parentNode === container) {
      container.removeChild(oldChild);
    }
  }
}

