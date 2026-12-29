import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeferredTabSwap } from '../src/ui/deferredTabSwap.ts';
import { BOARD_VIEW_PATH } from '../src/specView.ts';

test('createDeferredTabSwap commits openFile without deferTabSwap when activePath matches target', () => {
  const calls: Array<{ path: string; opts: unknown }> = [];
  let activePath = 'docs/b.md';
  const ctrl = createDeferredTabSwap(
    {
      openFile: async (path, opts) => {
        calls.push({ path, opts });
      },
    },
    () => activePath
  );

  ctrl.set({ path: 'docs/b.md', headingSlug: null, boardScope: undefined });
  ctrl.updateHeading('docs/b.md', 'goals');
  ctrl.flush();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, 'docs/b.md');
  assert.deepEqual(calls[0].opts, {
    headingSlug: 'goals',
    line: undefined,
    boardScope: undefined,
    view: undefined,
    from: undefined,
  });

  // Second flush is a no-op.
  ctrl.flush();
  assert.equal(calls.length, 1);
});

test('createDeferredTabSwap skips flush if activePath changed or became special view or was cleared', () => {
  const calls: string[] = [];
  let activePath = 'docs/b.md';
  const ctrl = createDeferredTabSwap(
    {
      openFile: async (path) => {
        calls.push(path);
      },
    },
    () => activePath
  );

  ctrl.set({ path: 'docs/b.md' });
  activePath = BOARD_VIEW_PATH;
  ctrl.flush();
  assert.equal(calls.length, 0);

  ctrl.set({ path: 'docs/b.md' });
  activePath = 'docs/c.md';
  ctrl.flush();
  assert.equal(calls.length, 0);

  ctrl.set({ path: 'docs/b.md' });
  ctrl.set(null);
  activePath = 'docs/b.md';
  ctrl.flush();
  assert.equal(calls.length, 0);
});
