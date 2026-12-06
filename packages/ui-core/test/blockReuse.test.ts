import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeBlockRenderKey, type BlockRenderKeyInput } from '../src/ui/blockReuse.ts';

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
        depth: 0,
        details: '',
        startsOpen: false,
        detailsEndLine: 0,
      }),
    );
    assert.equal(a, b);
  });

  it('changes when any structural or state field changes', () => {
    const base = computeBlockRenderKey(baseInput());
    assert.notEqual(base, computeBlockRenderKey(baseInput({ id: 'block-2' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ type: 'heading' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ raw: 'Changed' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ startLine: 2 })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ endLine: 2 })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ depth: 2 })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ details: 'summary' })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ startsOpen: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ detailsEndLine: 5 })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ isCollapsed: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ hasDiff: true })));
    assert.notEqual(base, computeBlockRenderKey(baseInput({ isEditing: true })));
  });
});
