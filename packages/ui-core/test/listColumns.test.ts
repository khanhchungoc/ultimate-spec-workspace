import test from 'node:test';
import assert from 'node:assert/strict';
import { moveBorder } from '../src/ui/listColumns.ts';

test('a moved border keeps the table width, and stops at the least widths', () => {
  assert.deepEqual(moveBorder([500, 120, 100, 200], 1, 40), [540, 80, 100, 200]);
  assert.deepEqual(moveBorder([500, 120, 100, 200], 1, -100), [400, 220, 100, 200]);
  assert.deepEqual(moveBorder([500, 120, 100, 200], 1, 70), [570, 64, 86, 200], 'the next column gives the rest');
  assert.deepEqual(moveBorder([500, 120, 100, 200], 1, 9999), [728, 64, 64, 64]);
  assert.deepEqual(moveBorder([500, 120, 100, 200], 3, -9999), [160, 64, 64, 632]);
});
