import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureScrollAnchor,
  computeDiagramCacheKey,
  findRestoreTarget,
} from '../src/ui/scrollAnchor.ts';

test('captureScrollAnchor picks the first block whose top edge is visible', () => {
  const blocks = [
    { id: 'b1', top: -120, bottom: 40 },
    { id: 'b2', top: 48, bottom: 180 },
    { id: 'b3', top: 190, bottom: 320 },
  ];
  assert.deepEqual(captureScrollAnchor(blocks, 900), {
    id: 'b2',
    offsetTop: 48,
    followingIds: ['b3'],
  });
});

test('captureScrollAnchor falls back to an intersecting tall block when none has top >= 0', () => {
  const blocks = [
    { id: 'b1', top: -300, bottom: 1100 },
    { id: 'b2', top: 1120, bottom: 1200 },
  ];
  assert.deepEqual(captureScrollAnchor(blocks, 900), {
    id: 'b1',
    offsetTop: -300,
    followingIds: ['b2'],
  });
});

test('captureScrollAnchor returns null for an empty document or offscreen blocks', () => {
  assert.equal(captureScrollAnchor([], 900), null);
  assert.equal(captureScrollAnchor([{ id: 'b1', top: 0, bottom: 100 }], 0), null);
  assert.equal(
    captureScrollAnchor([{ id: 'b1', top: -200, bottom: -10 }], 900),
    null
  );
  assert.equal(
    captureScrollAnchor([{ id: 'b1', top: 920, bottom: 1000 }], 900),
    null
  );
});

test('findRestoreTarget returns the same block when still present', () => {
  const anchor = { id: 'b2', offsetTop: 48, followingIds: ['b3', 'b4'] };
  const rebuilt = [
    { id: 'b1', top: -100, bottom: 60 },
    { id: 'b2', top: 92, bottom: 224 },
    { id: 'b3', top: 234, bottom: 364 },
  ];
  assert.deepEqual(findRestoreTarget(anchor, rebuilt), {
    id: 'b2',
    top: 92,
    bottom: 224,
  });
});

test('findRestoreTarget falls back to the nearest surviving following block when anchor is removed', () => {
  const anchor = { id: 'b2', offsetTop: 48, followingIds: ['b3', 'b4'] };
  assert.deepEqual(
    findRestoreTarget(anchor, [
      { id: 'b1', top: -100, bottom: 40 },
      { id: 'b3', top: 50, bottom: 180 },
      { id: 'b4', top: 190, bottom: 300 },
    ]),
    { id: 'b3', top: 50, bottom: 180 }
  );
  assert.deepEqual(
    findRestoreTarget(anchor, [
      { id: 'b1', top: -100, bottom: 40 },
      { id: 'b4', top: 50, bottom: 180 },
    ]),
    { id: 'b4', top: 50, bottom: 180 }
  );
});

test('findRestoreTarget returns null when document is empty or no anchor/following block remains', () => {
  const anchor = { id: 'b2', offsetTop: 48, followingIds: ['b3'] };
  assert.equal(findRestoreTarget(anchor, []), null);
  assert.equal(findRestoreTarget(null, [{ id: 'b1', top: 10, bottom: 80 }]), null);
  assert.equal(findRestoreTarget(anchor, [{ id: 'b1', top: 10, bottom: 80 }]), null);
});

test('computeDiagramCacheKey matches identical inputs and distinguishes changed source, path, theme, or content', () => {
  const base = {
    kind: 'mermaid',
    source: 'fence',
    path: '',
    title: 'Mermaid Diagram',
    theme: 'light',
    content: 'flowchart TD\n  A --> B',
  };
  assert.equal(computeDiagramCacheKey(base), computeDiagramCacheKey({ ...base }));
  assert.notEqual(
    computeDiagramCacheKey(base),
    computeDiagramCacheKey({ ...base, content: 'flowchart TD\n  A --> C' })
  );
  assert.notEqual(
    computeDiagramCacheKey(base),
    computeDiagramCacheKey({ ...base, source: 'embed', path: 'diagrams/flow.mmd' })
  );
  assert.notEqual(
    computeDiagramCacheKey(base),
    computeDiagramCacheKey({ ...base, theme: 'dark' })
  );
  assert.notEqual(
    computeDiagramCacheKey({ ...base, content: undefined }),
    computeDiagramCacheKey({ ...base, content: '' })
  );
});
