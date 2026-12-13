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

test('documentHistory defaults maxEntries to 50', () => {
  const history = createDocumentHistory();
  history.reset('v0');
  for (let i = 1; i <= 60; i++) {
    history.push(`v${i}`);
  }

  const snapshot = history.exportSnapshot();
  assert.equal(snapshot.entries.length, 50);
  assert.equal(snapshot.index, 49);
  assert.equal(snapshot.entries[0], 'v11');
  assert.equal(snapshot.entries[49], 'v60');
});

test('documentHistory exportSnapshot returns a defensive copy and restoreSnapshot restores valid history', () => {
  const history = createDocumentHistory(10);
  history.reset('v0');
  history.push('v1');
  history.push('v2');
  history.undo();

  const exported = history.exportSnapshot();
  assert.deepEqual(exported, { entries: ['v0', 'v1', 'v2'], index: 1 });

  // Mutating exported entries must not mutate internal history
  exported.entries.push('tampered');
  assert.deepEqual(history.exportSnapshot(), { entries: ['v0', 'v1', 'v2'], index: 1 });

  const restored = createDocumentHistory(10);
  restored.reset('v1');
  assert.equal(restored.restoreSnapshot({ entries: ['v0', 'v1', 'v2'], index: 1 }, 'v1'), true);
  assert.equal(restored.current(), 'v1');
  assert.equal(restored.canUndo(), true);
  assert.equal(restored.canRedo(), true);
  assert.equal(restored.undo(), 'v0');
  assert.equal(restored.redo(), 'v1');
  assert.equal(restored.redo(), 'v2');
});

test('documentHistory restoreSnapshot rejects invalid snapshots without mutating existing history', () => {
  const history = createDocumentHistory(10);
  history.reset('keep0');
  history.push('keep1');

  // Null / undefined / empty entries
  assert.equal(history.restoreSnapshot(null, 'keep1'), false);
  assert.equal(history.restoreSnapshot(undefined, 'keep1'), false);
  assert.equal(history.restoreSnapshot({ entries: [], index: 0 }, 'keep1'), false);

  // Mismatched currentText
  assert.equal(history.restoreSnapshot({ entries: ['a', 'b'], index: 1 }, 'different'), false);

  // Out-of-bounds or non-integer index
  assert.equal(history.restoreSnapshot({ entries: ['a', 'b'], index: -1 }, 'a'), false);
  assert.equal(history.restoreSnapshot({ entries: ['a', 'b'], index: 2 }, 'b'), false);
  assert.equal(history.restoreSnapshot({ entries: ['a', 'b'], index: 0.5 }, 'a'), false);

  // Non-string entry
  assert.equal(
    history.restoreSnapshot({ entries: ['a', 123 as unknown as string], index: 0 }, 'a'),
    false
  );

  // Original history remains intact
  assert.deepEqual(history.exportSnapshot(), { entries: ['keep0', 'keep1'], index: 1 });
});

test('documentHistory restoreSnapshot trims oversized snapshots to maxEntries while preserving index', () => {
  // Index near end: keeps latest maxEntries including redo branch
  const tailHistory = createDocumentHistory(3);
  assert.equal(
    tailHistory.restoreSnapshot({ entries: ['v0', 'v1', 'v2', 'v3', 'v4'], index: 3 }, 'v3'),
    true
  );
  assert.deepEqual(tailHistory.exportSnapshot(), { entries: ['v2', 'v3', 'v4'], index: 1 });
  assert.equal(tailHistory.current(), 'v3');
  assert.equal(tailHistory.undo(), 'v2');
  assert.equal(tailHistory.redo(), 'v3');
  assert.equal(tailHistory.redo(), 'v4');

  // Index earlier in history: keeps maxEntries window covering index
  const midHistory = createDocumentHistory(3);
  assert.equal(
    midHistory.restoreSnapshot({ entries: ['v0', 'v1', 'v2', 'v3', 'v4', 'v5'], index: 2 }, 'v2'),
    true
  );
  assert.deepEqual(midHistory.exportSnapshot(), { entries: ['v0', 'v1', 'v2'], index: 2 });
  assert.equal(midHistory.current(), 'v2');
  assert.equal(midHistory.canRedo(), false);
  assert.equal(midHistory.undo(), 'v1');
});

test('documentHistory coalesces same-kind typing within 1s and breaks on pause, kind switch, or discrete paste', () => {
  const history = createDocumentHistory(20);
  history.reset('');

  // Typing burst within 1s merges into one undo step
  history.push('h', { coalesce: true, kind: 'insert', now: 1000 });
  history.push('he', { coalesce: true, kind: 'insert', now: 1200 });
  history.push('hel', { coalesce: true, kind: 'insert', now: 1500 });
  history.push('hello', { coalesce: true, kind: 'insert', now: 1900 });
  assert.deepEqual(history.exportSnapshot().entries, ['', 'hello']);

  // Pause > 1s starts a new undo step
  history.push('hello world', { coalesce: true, kind: 'insert', now: 3000 });
  assert.deepEqual(history.exportSnapshot().entries, ['', 'hello', 'hello world']);

  // Discrete paste never merges with typing before or after it
  history.push('hello world pasted', { coalesce: false, kind: 'discrete', now: 3100 });
  history.push('hello world pasted!', { coalesce: true, kind: 'insert', now: 3200 });
  assert.deepEqual(history.exportSnapshot().entries, [
    '',
    'hello',
    'hello world',
    'hello world pasted',
    'hello world pasted!',
  ]);

  assert.equal(history.undo(), 'hello world pasted');
  assert.equal(history.undo(), 'hello world');
  assert.equal(history.undo(), 'hello');
  assert.equal(history.undo(), '');
});

test('documentHistory keeps only maxRamEntries in RAM while tracking total steps for disk paging', () => {
  const history = createDocumentHistory(50, { maxRamEntries: 3 });
  history.reset('v0');
  for (let i = 1; i <= 5; i++) {
    history.push(`v${i}`);
  }

  assert.equal(history.total(), 6);
  assert.equal(history.globalIndex(), 5);
  assert.deepEqual(history.exportWindow(), {
    entries: ['v3', 'v4', 'v5'],
    startIndex: 3,
    index: 5,
    total: 6,
  });

  // Inside RAM window -> synchronous undo
  assert.equal(history.undo(), 'v4');
  assert.equal(history.undo(), 'v3');
  assert.equal(history.canUndo(), true);

  // Crossing RAM boundary returns null so caller can page from disk
  assert.equal(history.undo(), null);
  assert.equal(history.globalIndex(), 3);

  // Applying a paged disk window restores earlier entries while staying capped at 3 in RAM
  assert.equal(
    history.applyWindow({
      entries: ['v0', 'v1', 'v2'],
      startIndex: 0,
      index: 2,
      total: 6,
    }),
    true
  );
  assert.equal(history.current(), 'v2');
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), true);
  assert.equal(history.undo(), 'v1');
  assert.equal(history.undo(), 'v0');
  assert.equal(history.canUndo(), false);

  // Disk byte eviction reconciles logical total and globalIndex cleanly
  history.applyWindow({ entries: ['v3', 'v4', 'v5'], startIndex: 3, index: 5, total: 6 });
  history.reconcileDiskBounds(4, 3);
  assert.equal(history.total(), 4);
  assert.equal(history.globalIndex(), 3);
});

test('documentHistory applyWindow and reconcileDiskBounds preserve bounds and trim stale redo entries after disk truncation', () => {
  const history = createDocumentHistory(4, { maxRamEntries: 3 });
  history.reset('v0');
  assert.equal(
    history.applyWindow(
      { entries: ['v2', 'v3', 'v4'], startIndex: 2, index: 3, total: 6 },
      'v3'
    ),
    true
  );
  assert.ok(history.total() <= 4);
  assert.ok(history.globalIndex() >= 0 && history.globalIndex() < history.total());

  history.applyWindow({ entries: ['v1', 'v2', 'v3'], startIndex: 1, index: 1, total: 4 }, 'v1');
  history.reconcileDiskBounds(2, 1);
  assert.equal(history.total(), 2);
  assert.equal(history.globalIndex(), 1);
  assert.equal(history.canRedo(), false);
});
