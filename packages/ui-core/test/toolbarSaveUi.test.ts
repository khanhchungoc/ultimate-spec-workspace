import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSaveUiState } from '../src/ui/app.ts';

test('computeSaveUiState hides Save and Discard when clean', () => {
  const clean = computeSaveUiState({
    activePath: 'docs/spec.md',
    isMarkdown: true,
    effectiveDirty: false,
    hasActiveEditor: false,
    canUndo: false,
    canRedo: false,
  });
  assert.equal(clean.canSave, false);
  assert.equal(clean.canDiscard, false);
  assert.equal(clean.showSaveDot, false);
  assert.equal(clean.showHistory, false);
  assert.equal(clean.dirtyStatusText, '');
});

test('computeSaveUiState shows Save dot, Discard, and screen-reader status when dirty', () => {
  const dirty = computeSaveUiState({
    activePath: 'docs/spec.md',
    isMarkdown: true,
    effectiveDirty: true,
    hasActiveEditor: true,
    canUndo: true,
    canRedo: false,
  });
  assert.equal(dirty.canSave, true);
  assert.equal(dirty.canDiscard, true);
  assert.equal(dirty.showSaveDot, true);
  assert.equal(dirty.showHistory, true);
  assert.equal(dirty.canUndo, true);
  assert.equal(dirty.canRedo, false);
  assert.equal(dirty.dirtyStatusText, 'Unsaved changes');
});
