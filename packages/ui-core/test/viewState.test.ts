import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildViewState,
  decideDirtyRestore,
  hashText,
  layoutFor,
  parseViewState,
  type ViewStateInput,
} from '../src/ui/viewState.ts';

const note = { id: 'rn-1', path: 'a.md', kind: 'text' as const, snippet: 'hi', comment: 'fix', startLine: 3, endLine: 4 };

const input = (over: Partial<ViewStateInput> = {}): ViewStateInput => ({
  path: 'a.md',
  isDirty: true,
  currentText: 'mine',
  savedText: 'base',
  review: { active: true, notes: [note], snipSeq: 2 },
  scroll: { blockId: 'block-5-6', offset: 40, y: 900 },
  collapsed: new Set(['block-1-1']),
  details: ['block-9-9'],
  raw: true,
  ...over,
});

test('state survives a JSON round trip unchanged', () => {
  const state = buildViewState(input({ heading: 'intro' }));
  const back = parseViewState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(back, state);
  assert.deepEqual(back?.dirty, { text: 'mine', baseText: 'base' });
  assert.deepEqual(back?.review?.notes, [note]);
  assert.equal(back?.heading, 'intro');
  assert.deepEqual(back?.layout?.collapsed, ['block-1-1']);
});

test('a clean file saves no dirty buffer, and no review when review is off', () => {
  const state = buildViewState(input({ isDirty: false, currentText: 'base', review: { active: false, notes: [note], snipSeq: 0 } }));
  assert.equal(state.dirty, undefined);
  assert.equal(state.review, undefined);
});

test('the home page only remembers that home was open', () => {
  assert.deepEqual(buildViewState(input({ path: '' })), { v: 1, path: '' });
});

test('junk and other versions are ignored', () => {
  for (const junk of [null, undefined, 5, 'x', [], {}, { v: 2, path: 'a.md' }, { v: 1 }, { v: 1, path: 3 }]) {
    assert.equal(parseViewState(junk), null);
  }
});

test('a wrongly typed field is dropped without losing the others', () => {
  const state = parseViewState({
    v: 1,
    path: 'a.md',
    heading: 7,
    dirty: { text: 'x' },
    review: { active: true, notes: [note, { id: 1 }, null, { ...note, kind: 'bogus' }], snipSeq: 'no' },
    layout: { textHash: hashText('t'), collapsed: 'nope', details: ['d', 4], raw: 'yes', scroll: { blockId: 'b', offset: 'x', y: 1 } },
  });
  assert.equal(state?.path, 'a.md');
  assert.equal(state?.heading, undefined);
  assert.equal(state?.dirty, undefined);
  assert.deepEqual(state?.review, { active: true, notes: [note], snipSeq: 0 });
  assert.deepEqual(state?.layout, { textHash: hashText('t'), collapsed: [], details: [], raw: false });
});

test('dirty restore: disk still equals the base, so the edits come back', () => {
  const state = buildViewState(input());
  assert.deepEqual(decideDirtyRestore(state, 'a.md', 'base'), { kind: 'reapply', text: 'mine' });
});

test('dirty restore: disk changed meanwhile, so it is an outside-change conflict', () => {
  const state = buildViewState(input());
  assert.deepEqual(decideDirtyRestore(state, 'a.md', 'theirs'), {
    kind: 'conflict',
    text: 'mine',
    baseText: 'base',
    diskText: 'theirs',
  });
});

test('dirty restore after a move: edits come back only onto the same text, never as a conflict', () => {
  const state = { ...buildViewState(input())!, path: 'moved/a.md' };
  assert.deepEqual(decideDirtyRestore(state, 'moved/a.md', 'base', true), { kind: 'reapply', text: 'mine' });
  // Different text at the new path may be another file: do not offer to overwrite it.
  assert.deepEqual(decideDirtyRestore(state, 'moved/a.md', 'other file', true), { kind: 'none' });
});

test('dirty restore: nothing to do for another file, no edits, or edits already on disk', () => {
  const state = buildViewState(input());
  assert.deepEqual(decideDirtyRestore(state, 'b.md', 'base'), { kind: 'none' });
  assert.deepEqual(decideDirtyRestore(state, 'a.md', 'mine'), { kind: 'none' });
  assert.deepEqual(decideDirtyRestore(buildViewState(input({ isDirty: false })), 'a.md', 'base'), { kind: 'none' });
  assert.deepEqual(decideDirtyRestore(null, 'a.md', 'base'), { kind: 'none' });
});

test('layout only applies to the text it was taken on', () => {
  const state = buildViewState(input());
  assert.ok(layoutFor(state, 'a.md', 'mine'));
  assert.equal(layoutFor(state, 'a.md', 'other text'), null);
  assert.equal(layoutFor(state, 'b.md', 'mine'), null);
  assert.equal(layoutFor(null, 'a.md', 'mine'), null);
});

test('dirty state tracks whether unsaved edits match review baseline across tab switches', () => {
  const synced = buildViewState(input({ reviewInSync: true, reviewedText: 'mine' }));
  const syncedParsed = parseViewState(JSON.parse(JSON.stringify(synced)));
  assert.equal(syncedParsed?.dirty?.reviewInSync, true);
  assert.equal(syncedParsed?.dirty?.reviewedText, undefined);
  assert.deepEqual(decideDirtyRestore(syncedParsed, 'a.md', 'base'), {
    kind: 'reapply',
    text: 'mine',
    reviewInSync: true,
  });

  const diverged = buildViewState(input({ reviewInSync: false, reviewedText: 'earlier-review' }));
  const divergedParsed = parseViewState(JSON.parse(JSON.stringify(diverged)));
  assert.deepEqual(decideDirtyRestore(divergedParsed, 'a.md', 'changed-on-disk'), {
    kind: 'conflict',
    text: 'mine',
    baseText: 'base',
    diskText: 'changed-on-disk',
    reviewInSync: false,
    reviewedText: 'earlier-review',
  });
});

