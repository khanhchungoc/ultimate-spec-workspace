import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentHistory } from '../src/ui/documentHistory.ts';

test('documentHistory tracks snapshots, supports undo/redo, and deduplicates consecutive states', () => {
  const history = createDocumentHistory();
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
  assert.equal(history.current(), null);

  history.reset('v0');
  assert.equal(history.current(), 'v0');
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);

  assert.equal(history.push('v0'), false);
  assert.equal(history.canUndo(), false);

  assert.equal(history.push('v1'), true);
  assert.equal(history.push('v2'), true);
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), false);

  assert.equal(history.undo(), 'v1');
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), true);

  assert.equal(history.undo(), 'v0');
  assert.equal(history.canUndo(), false);
  assert.equal(history.undo(), null);

  assert.equal(history.redo(), 'v1');
  assert.equal(history.canRedo(), true);

  // Pushing a new edit mid-history truncates the redo branch
  assert.equal(history.push('v1b'), true);
  assert.equal(history.canRedo(), false);
  assert.equal(history.redo(), null);
  assert.equal(history.undo(), 'v1');
});

test('documentHistory caps stored snapshots at maxEntries', () => {
  const history = createDocumentHistory(3);
  history.reset('v0');
  history.push('v1');
  history.push('v2');
  history.push('v3');

  assert.equal(history.undo(), 'v2');
  assert.equal(history.undo(), 'v1');
  assert.equal(history.undo(), null);
});
