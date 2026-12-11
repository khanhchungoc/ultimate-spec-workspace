import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBlockRenderKey,
  reconcileContainerChildren,
  type BlockRenderKeyInput,
  type ReconcilableContainer,
  type ReconcilableNode,
} from '../src/ui/blockReuse.ts';

class FakeNode implements ReconcilableNode {
  readonly id: string;
  parentNode: FakeContainer | FakeInPlaceContainer | null = null;
  nextSibling: FakeNode | null = null;

  constructor(id: string) {
    this.id = id;
  }
}

class FakeContainer implements ReconcilableContainer<FakeNode> {
  readonly childNodes: FakeNode[] = [];

  appendChild(node: FakeNode): FakeNode {
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  removeChild(node: FakeNode): FakeNode {
    const idx = this.childNodes.indexOf(node);
    if (idx < 0) {
      throw new Error(`Node ${node.id} is not a child of container`);
    }
    this.childNodes.splice(idx, 1);
    node.parentNode = null;
    return node;
  }
}

class FakeInPlaceContainer implements ReconcilableContainer<FakeNode> {
  readonly childNodes: FakeNode[] = [];
  insertBeforeCalls = 0;
  appendChildCalls = 0;

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  private syncSiblings(): void {
    for (let i = 0; i < this.childNodes.length; i++) {
      this.childNodes[i].nextSibling = this.childNodes[i + 1] ?? null;
    }
  }

  appendChild(node: FakeNode): FakeNode {
    this.appendChildCalls++;
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    this.childNodes.push(node);
    this.syncSiblings();
    return node;
  }

  insertBefore(node: FakeNode, ref: FakeNode | null): FakeNode {
    this.insertBeforeCalls++;
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    if (!ref) {
      this.childNodes.push(node);
    } else {
      const refIdx = this.childNodes.indexOf(ref);
      if (refIdx < 0) {
        throw new Error(`Reference node ${ref.id} is not a child of container`);
      }
      this.childNodes.splice(refIdx, 0, node);
    }
    this.syncSiblings();
    return node;
  }

  removeChild(node: FakeNode): FakeNode {
    const idx = this.childNodes.indexOf(node);
    if (idx < 0) {
      throw new Error(`Node ${node.id} is not a child of container`);
    }
    this.childNodes.splice(idx, 1);
    node.parentNode = null;
    node.nextSibling = null;
    this.syncSiblings();
    return node;
  }
}

function baseInput(overrides: Partial<BlockRenderKeyInput> = {}): BlockRenderKeyInput {
  return {
    id: 'block-1',
    type: 'paragraph',
    raw: 'Hello world',
    startLine: 1,
    endLine: 1,
    isCollapsed: false,
    hasDiff: false,
    isEditing: false,
    ...overrides,
  };
}

describe('computeBlockRenderKey', () => {
  it('returns identical keys for identical inputs', () => {
    const a = computeBlockRenderKey(baseInput());
    const b = computeBlockRenderKey(baseInput());
    assert.equal(a, b);
  });

  it('normalizes undefined optional fields to defaults', () => {
    const a = computeBlockRenderKey(baseInput());
    const b = computeBlockRenderKey(
      baseInput({
        startLine: undefined,
        endLine: undefined,
        depth: 0,
        details: '',
        startsOpen: false,
        detailsEndLine: 0,
        extraKey: '',
      }),
    );
    assert.equal(a, b);
  });

  it('produces the same key when startLine, endLine, and detailsEndLine shift by the same offset', () => {
    const plainA = computeBlockRenderKey(baseInput({ startLine: 5, endLine: 7 }));
    const plainB = computeBlockRenderKey(baseInput({ startLine: 45, endLine: 47 }));
    assert.equal(plainA, plainB);

    const detailsA = computeBlockRenderKey(
      baseInput({
        type: 'paragraph',
        startLine: 10,
        endLine: 14,
        details: 'Summary',
        startsOpen: true,
        detailsEndLine: 18,
      }),
    );
    const detailsB = computeBlockRenderKey(
      baseInput({
        type: 'paragraph',
        startLine: 30,
        endLine: 34,
        details: 'Summary',
        startsOpen: true,
        detailsEndLine: 38,
      }),
    );
    assert.equal(detailsA, detailsB);

    const detailsDifferentSpan = computeBlockRenderKey(
      baseInput({
        type: 'paragraph',
        startLine: 30,
        endLine: 34,
        details: 'Summary',
        startsOpen: true,
        detailsEndLine: 40,
      }),
    );
    assert.notEqual(detailsA, detailsDifferentSpan);
  });

  it('changes when any structural, state, or extraKey field changes', () => {
    const base = computeBlockRenderKey(baseInput());
    assert.notEqual(base, computeBlockRenderKey(baseInput({ id: 'block-2' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ type: 'heading' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ raw: 'Changed' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ depth: 2 })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ details: 'summary' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ startsOpen: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ detailsEndLine: 5 })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ isCollapsed: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ hasDiff: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ isEditing: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ extraKey: 'cols=120,freeze=1' })));
  });
});

describe('reconcileContainerChildren', () => {
  it('keeps reused nodes connected in order, mounts inserted nodes, and removes obsolete nodes across consecutive re-renders', () => {
    const container = new FakeContainer();
    const top1 = new FakeNode('top-1');
    const b1 = new FakeNode('block-1');
    const b2 = new FakeNode('block-2');
    const b3 = new FakeNode('block-3');

    // Initial render
    reconcileContainerChildren(container, [], [top1, b1, b2, b3]);
    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['top-1', 'block-1', 'block-2', 'block-3'],
    );

    // Re-render 1: insert a new block after block-1; block-1 is reused, block-2 & block-3 are replaced
    const top2 = new FakeNode('top-2');
    const inserted = new FakeNode('block-inserted');
    const b2Next = new FakeNode('block-2-shifted');
    const b3Next = new FakeNode('block-3-shifted');
    reconcileContainerChildren(
      container,
      [...container.childNodes],
      [top2, b1, inserted, b2Next, b3Next],
    );

    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['top-2', 'block-1', 'block-inserted', 'block-2-shifted', 'block-3-shifted'],
    );
    assert.equal(b1.parentNode, container);
    assert.equal(top1.parentNode, null);
    assert.equal(b2.parentNode, null);
    assert.equal(b3.parentNode, null);

    // Re-render 2: reuse block-1 and block-inserted, drop block-2-shifted, insert another block at end
    const top3 = new FakeNode('top-3');
    const appended = new FakeNode('block-appended');
    reconcileContainerChildren(
      container,
      [...container.childNodes],
      [top3, b1, inserted, b3Next, appended],
    );

    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['top-3', 'block-1', 'block-inserted', 'block-3-shifted', 'block-appended'],
    );
    assert.equal(b1.parentNode, container);
    assert.equal(inserted.parentNode, container);
    assert.equal(b3Next.parentNode, container);
    assert.equal(top2.parentNode, null);
    assert.equal(b2Next.parentNode, null);
  });

  it('runs beforeRemoveObsolete after nextChildren are mounted and before obsolete nodes are detached', () => {
    const container = new FakeContainer();
    const oldDiagram = new FakeNode('diagram-old');
    const reusedBlock = new FakeNode('block-reused');
    reconcileContainerChildren(container, [], [reusedBlock, oldDiagram]);

    const newDiagram = new FakeNode('diagram-new');
    let hookObservedBothConnected = false;
    reconcileContainerChildren(
      container,
      [...container.childNodes],
      [reusedBlock, newDiagram],
      () => {
        hookObservedBothConnected =
          oldDiagram.parentNode === container && newDiagram.parentNode === container;
      },
    );

    assert.equal(hookObservedBothConnected, true);
    assert.equal(oldDiagram.parentNode, null);
    assert.equal(reusedBlock.parentNode, container);
    assert.equal(newDiagram.parentNode, container);
    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['block-reused', 'diagram-new'],
    );
  });

  it('leaves already-ordered reused nodes untouched (zero moves) when insertBefore is available', () => {
    const container = new FakeInPlaceContainer();
    const b1 = new FakeNode('block-1');
    const b2 = new FakeNode('block-2');
    const b3 = new FakeNode('block-3');

    reconcileContainerChildren(container, [], [b1, b2, b3]);
    assert.equal(container.insertBeforeCalls, 3);
    assert.equal(container.appendChildCalls, 0);

    // Exact same children in same order: zero DOM moves
    container.insertBeforeCalls = 0;
    reconcileContainerChildren(container, [...container.childNodes], [b1, b2, b3]);
    assert.equal(container.insertBeforeCalls, 0);
    assert.equal(container.appendChildCalls, 0);
    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['block-1', 'block-2', 'block-3'],
    );

    // Insert one node between b1 and b3 while dropping b2: only inserted node is moved
    const inserted = new FakeNode('block-inserted');
    container.insertBeforeCalls = 0;
    reconcileContainerChildren(container, [...container.childNodes], [b1, inserted, b3]);
    assert.equal(container.insertBeforeCalls, 1);
    assert.equal(container.appendChildCalls, 0);
    assert.equal(b2.parentNode, null);
    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['block-1', 'block-inserted', 'block-3'],
    );

    // Reorder b3 before b1: only b3 is moved
    container.insertBeforeCalls = 0;
    reconcileContainerChildren(container, [...container.childNodes], [b3, b1, inserted]);
    assert.equal(container.insertBeforeCalls, 1);
    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['block-3', 'block-1', 'block-inserted'],
    );
  });

  it('honors beforeRemoveObsolete during in-place insertBefore reconciliation', () => {
    const container = new FakeInPlaceContainer();
    const reusedBlock = new FakeNode('block-reused');
    const oldDiagram = new FakeNode('diagram-old');
    reconcileContainerChildren(container, [], [reusedBlock, oldDiagram]);

    const newDiagram = new FakeNode('diagram-new');
    let hookObservedBothConnected = false;
    container.insertBeforeCalls = 0;
    reconcileContainerChildren(
      container,
      [...container.childNodes],
      [reusedBlock, newDiagram],
      () => {
        hookObservedBothConnected =
          oldDiagram.parentNode === container && newDiagram.parentNode === container;
      },
    );

    assert.equal(hookObservedBothConnected, true);
    assert.equal(container.insertBeforeCalls, 1);
    assert.equal(oldDiagram.parentNode, null);
    assert.equal(reusedBlock.parentNode, container);
    assert.equal(newDiagram.parentNode, container);
    assert.deepEqual(
      container.childNodes.map((n) => n.id),
      ['block-reused', 'diagram-new'],
    );
  });
});

