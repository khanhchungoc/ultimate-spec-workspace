import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSaveUiState,
  leavingDirtyReport,
  settleSave,
  shouldPromptBeforeUnload,
} from '../src/ui/app.ts';
import { dominantLineEnding, keepLineEndings } from '../src/ui/codeFileView.ts';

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

test('shouldPromptBeforeUnload is false when all edit sources are clean', () => {
  assert.equal(
    shouldPromptBeforeUnload({
      isDirty: false,
      activeEditorDirty: false,
      hasDirtyDiagrams: false,
    }),
    false
  );
});

test('shouldPromptBeforeUnload is true for document, inline editor, or diagram unsaved edits', () => {
  assert.equal(
    shouldPromptBeforeUnload({
      isDirty: true,
      activeEditorDirty: false,
      hasDirtyDiagrams: false,
    }),
    true
  );
  assert.equal(
    shouldPromptBeforeUnload({
      isDirty: false,
      activeEditorDirty: true,
      hasDirtyDiagrams: false,
    }),
    true
  );
  assert.equal(
    shouldPromptBeforeUnload({
      isDirty: false,
      activeEditorDirty: false,
      hasDirtyDiagrams: true,
    }),
    true
  );
});

test('settleSave keeps text typed during a save unsaved and ignores a file opened meanwhile', () => {
  assert.equal(settleSave('a.md', 'one', 'a.md', 'one'), 'saved');
  assert.equal(settleSave('a.md', 'one two', 'a.md', 'one'), 'edited-since');
  assert.equal(settleSave('b.md', 'other', 'a.md', 'one'), 'other-file');
});

test('leavingDirtyReport reports the left file clean once, only when it was reported dirty', () => {
  assert.deepEqual(leavingDirtyReport(true, 'a.md', 'b.md'), {
    dirty: false,
    path: 'a.md',
    content: null,
    baseText: null,
  });
  assert.equal(leavingDirtyReport(false, 'a.md', 'b.md'), null);
  assert.equal(leavingDirtyReport(true, 'a.md', 'a.md'), null);
});

test('keepLineEndings: a one-character edit changes one line, mixed endings survive', () => {
  assert.equal(keepLineEndings('a\r\nb\r\nc\r\n', 'a\nbx\nc\n'), 'a\r\nbx\r\nc\r\n');
  assert.equal(keepLineEndings('a\r\nb\nc\r\nd', 'a\nbx\nc\nd'), 'a\r\nbx\nc\r\nd');
  // Inserted and removed lines: the rest keep their endings, new lines take the dominant one.
  assert.equal(keepLineEndings('a\r\nb\nc\r\nd', 'a\nnew\nb\nc\nd'), 'a\r\nnew\r\nb\nc\r\nd');
  assert.equal(keepLineEndings('a\nb\r\nc\r\n', 'b\nc\n'), 'b\r\nc\r\n');
  assert.equal(keepLineEndings('a\nb\n', 'a\nb\nc\n'), 'a\nb\nc\n');
  assert.equal(keepLineEndings('only', 'only\nnext', '\r\n'), 'only\r\nnext');
  assert.equal(dominantLineEnding('a\r\nb\r\nc\n'), '\r\n');
});
