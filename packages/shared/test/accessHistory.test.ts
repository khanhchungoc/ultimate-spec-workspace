import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followMovesInAccessHistory } from '../src/accessHistory.ts';
import { makeMover } from '../src/linkRewrite.ts';

const mover = makeMover([{ from: 'docs', to: 'old/docs' }]);

test('visits follow a moved folder and keep their other fields', () => {
  const entries = [
    { id: '1', path: 'docs/a.md', headingSlug: 'goals', visitedAt: 2, edited: true },
    { id: '2', path: 'spec.md', visitedAt: 1 },
  ];
  assert.deepEqual(followMovesInAccessHistory(entries, mover), [{ ...entries[0], path: 'old/docs/a.md' }, entries[1]]);
});

test('an entry saved with backslashes still follows its file', () => {
  const next = followMovesInAccessHistory([{ id: '1', path: 'docs\\a.md', visitedAt: 1 }], mover);
  assert.equal(next?.[0].path, 'old/docs/a.md');
});

test('nothing changes without a moved entry', () => {
  assert.equal(followMovesInAccessHistory([], mover), null);
  assert.equal(followMovesInAccessHistory([{ id: '1', path: 'spec.md', visitedAt: 1 }], mover), null);
});
