import assert from 'node:assert/strict';
import test from 'node:test';
import { createRescanner } from '../src/rescanner.ts';

test('file-list reads wait 10 times their cost, never overlap, and pause while hidden', async () => {
  let t = 0;
  let cost = 0;
  let visible = true;
  const runs: boolean[] = [];
  const rescanner = createRescanner({
    check: async (withTree) => {
      runs.push(withTree);
      if (withTree) t += cost;
    },
    isVisible: () => visible,
    treeEveryMs: 20000,
    now: () => t,
  });
  t = 20000;
  cost = 5000;
  await rescanner.tick();
  t += 49999;
  await rescanner.tick();
  t += 1;
  await rescanner.tick();
  assert.deepEqual(runs, [true, false, true]);

  runs.length = 0;
  visible = false;
  t += 100000;
  await rescanner.tick();
  await rescanner.request();
  assert.deepEqual(runs, []);
  visible = true;
  cost = 0;
  await Promise.all([rescanner.request(), rescanner.request(), rescanner.tick()]);
  assert.deepEqual(runs, [true]);
});
