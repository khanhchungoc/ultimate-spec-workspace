import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_FOCUS_STATE,
  injectDiagramHostScript,
  nextFocusState,
  type DiagramFocusEvent,
} from '../src/diagrams/diagramInteraction.ts';

const run = (...events: DiagramFocusEvent[]) =>
  events.reduce(nextFocusState, INITIAL_FOCUS_STATE);

test('starts inactive and activates on click', () => {
  assert.equal(INITIAL_FOCUS_STATE.active, false);
  assert.equal(run('pointer-enter', 'activate').active, true);
});

test('deactivates on outside click and Esc', () => {
  assert.equal(run('pointer-enter', 'activate', 'outside-click').active, false);
  assert.equal(run('pointer-enter', 'activate', 'escape').active, false);
});

test('stays active while pointer leaves but focus remains inside', () => {
  assert.equal(run('pointer-enter', 'activate', 'pointer-leave').active, true);
});

test('deactivates when pointer left and focus moved elsewhere', () => {
  assert.equal(run('pointer-enter', 'activate', 'pointer-leave', 'focus-out').active, false);
});

test('stays active while pointer is inside and focus moves', () => {
  assert.equal(run('pointer-enter', 'activate', 'focus-out').active, true);
});

test('never deactivates mid-drag, then releases after drag ends', () => {
  const s = run('pointer-enter', 'activate', 'drag-start', 'outside-click', 'pointer-leave');
  assert.equal(s.active, true);
  assert.equal(nextFocusState(s, 'drag-end').active, false);
});

test('injectDiagramHostScript inserts before the last closing body tag', () => {
  const out = injectDiagramHostScript('<html><body><p>x</p></body></html>');
  assert.match(out, /<p>x<\/p><script data-sb-host-script>[\s\S]*<\/script><\/body><\/html>$/);
  assert.ok(out.includes('btn-present'));
});

test('injectDiagramHostScript removes the exit toast right after the automatic Present switch', () => {
  const out = injectDiagramHostScript('<body></body>');
  assert.match(out, /b\.click\(\);document\.querySelectorAll\('\.toast'\)\.forEach\(function\(n\)\{n\.remove\(\);\}\)/);
});

test('injectDiagramHostScript appends when there is no body tag', () => {
  assert.ok(injectDiagramHostScript('<svg></svg>').startsWith('<svg></svg><script'));
});
