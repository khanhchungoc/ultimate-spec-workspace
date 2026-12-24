import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPaneHeight, paneLimits } from '../src/ui/paneResize.ts';

test('a pane and its list both keep a minimum, unless the pane names the list minimum', () => {
  assert.deepEqual(paneLimits(600), { min: 110, max: 490 });
  assert.deepEqual(paneLimits(600, 0), { min: 110, max: 600 });
  assert.deepEqual(paneLimits(600, 40), { min: 110, max: 560 });
  assert.deepEqual(paneLimits(150, 0), { min: 75, max: 150 });
  assert.equal(clampPaneHeight(1000, 600), 490);
  assert.equal(clampPaneHeight(1000, 600, 0), 600);
});

test('no part of a row stays visible, and one arrow step leaves the full height', () => {
  assert.equal(clampPaneHeight(590, 600, 0), 600);
  assert.equal(clampPaneHeight(576, 600, 0), 576);
  // Other panes keep their exact height.
  assert.equal(clampPaneHeight(480, 600), 480);
});
