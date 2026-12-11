import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countReviewNotesByPath,
  addReviewNote,
  createReviewNoteId,
  formatReviewNoteLocation,
  formatReviewNotesForChat,
  formatReviewNoteParts,
  type ReviewNote,
} from '../src/markdown/reviewNotes.ts';

const mk = (over: Partial<ReviewNote> = {}): ReviewNote => ({
  id: 'a',
  path: 'specs/a.md',
  kind: 'text',
  startLine: 12,
  endLine: 20,
  snippet: 'hello',
  comment: '',
  ...over,
});

test('createReviewNoteId is unique', () => {
  assert.notEqual(createReviewNoteId(), createReviewNoteId());
});

test('addReviewNote is immutable', () => {
  const orig: readonly ReviewNote[] = [mk()];
  const added = addReviewNote(orig, mk({ id: 'b' }));
  assert.equal(orig.length, 1);
  assert.deepEqual(added.map((n) => n.id), ['a', 'b']);
});

test('location variants', () => {
  assert.equal(formatReviewNoteLocation(mk()), '@specs/a.md:L12-L20');
  assert.equal(formatReviewNoteLocation(mk({ endLine: 12 })), '@specs/a.md:L12');
  assert.equal(formatReviewNoteLocation(mk({ endLine: undefined })), '@specs/a.md:L12');
  assert.equal(formatReviewNoteLocation(mk({ startLine: undefined, endLine: undefined })), '@specs/a.md');
  assert.equal(formatReviewNoteLocation(mk({ kind: 'file' })), '@specs/a.md');
  assert.equal(formatReviewNoteLocation(mk({ context: 'table "Fee"' })), '@specs/a.md:L12-L20 (table "Fee")');
  assert.equal(formatReviewNoteLocation(mk({ path: 'specs\\sub\\a.md' })), '@specs/sub/a.md:L12-L20');
});

test('empty list', () => {
  assert.equal(formatReviewNotesForChat([]), '');
});

test('full format with text and table, pluralisation', () => {
  const out = formatReviewNotesForChat([
    mk({ path: 'specs/payments.md', startLine: 42, endLine: 44, snippet: 'Refunds MUST be processed within 5 days', comment: 'change to 3 business days' }),
    mk({
      id: 'b',
      path: 'specs\\payments.md',
      kind: 'table',
      startLine: 88,
      endLine: 88,
      context: 'table "Fee matrix"',
      tableHeaderMd: '| Currency | Fee | Cap |\n| :--- | :--- | :--- |',
      snippet: '| EUR | 1.2% | 50 |',
      comment: 'cap should be 40',
    }),
  ]);
  assert.equal(
    out,
    [
      'Cited for chat (2 items, 1 file)',
      '',
      '@specs/payments.md',
      '1. L42-L44',
      '   > Refunds MUST be processed within 5 days',
      '   Note: change to 3 business days',
      '',
      '2. L88 (table "Fee matrix")',
      '   | Currency | Fee | Cap |',
      '   | :--- | :--- | :--- |',
      '   | EUR | 1.2% | 50 |',
      '   Note: cap should be 40',
    ].join('\n'),
  );
});

test('groups interleaved notes by normalized file path in first-seen order', () => {
  const out = formatReviewNotesForChat([
    mk({ id: 'n1', path: 'specs/a.md', startLine: 10, endLine: 10, snippet: 'first', comment: 'one' }),
    mk({ id: 'n2', path: 'specs/b.md', startLine: 5, endLine: 5, snippet: 'middle', comment: 'two' }),
    mk({ id: 'n3', path: 'specs\\a.md', startLine: 30, endLine: 32, snippet: 'third', comment: 'three' }),
  ]);
  assert.equal(
    out,
    [
      'Cited for chat (3 items, 2 files)',
      '',
      '@specs/a.md',
      '1. L10',
      '   > first',
      '   Note: one',
      '',
      '2. L30-L32',
      '   > third',
      '   Note: three',
      '',
      '@specs/b.md',
      '3. L5',
      '   > middle',
      '   Note: two',
    ].join('\n'),
  );
});

test('pluralisation: 1 item, 3 files', () => {
  assert.ok(formatReviewNotesForChat([mk()]).startsWith('Cited for chat (1 item, 1 file)'));
  const three = formatReviewNotesForChat([mk({ path: 'a.md' }), mk({ path: 'b.md' }), mk({ path: 'c.md' })]);
  assert.ok(three.startsWith('Cited for chat (3 items, 3 files)'));
});

test('file kind, empty comment omitted, blank snippet lines, multi-line comment', () => {
  const file = formatReviewNotesForChat([mk({ kind: 'file', startLine: undefined, endLine: undefined, snippet: '', comment: 'split it' })]);
  assert.equal(file, 'Cited for chat (1 item, 1 file)\n\n@specs/a.md\n1. Whole file\n   Note: split it');
  const out = formatReviewNotesForChat([mk({ snippet: 'a\n\nb', comment: '  \n' })]);
  assert.equal(out, 'Cited for chat (1 item, 1 file)\n\n@specs/a.md\n1. L12-L20\n   > a\n   >\n   > b');
  const multi = formatReviewNotesForChat([mk({ snippet: 'x', comment: 'one\ntwo' })]);
  assert.ok(multi.endsWith('   Note: one\n   two'));
});

test('snippet cap', () => {
  const snippet = Array.from({ length: 35 }, (_, i) => `l${i + 1}`).join('\n');
  const out = formatReviewNotesForChat([mk({ snippet })]).split('\n');
  assert.ok(out.includes('   > l30'));
  assert.ok(!out.includes('   > l31'));
  assert.equal(out[out.length - 1], '   > … (5 more lines)');
  const table = formatReviewNotesForChat([mk({ kind: 'table', snippet })]).split('\n');
  assert.equal(table[table.length - 1], '   … (5 more lines)');
});

test('countReviewNotesByPath counts notes per normalised path', () => {
  const base = { kind: 'text' as const, snippet: 's', comment: '' };
  const counts = countReviewNotesByPath([
    { ...base, id: 'a', path: 'specs/a.md' },
    { ...base, id: 'b', path: 'specs\\a.md' },
    { ...base, id: 'c', path: 'specs/b.md', kind: 'file' as const, snippet: '' },
  ]);
  assert.equal(counts.get('specs/a.md'), 2);
  assert.equal(counts.get('specs/b.md'), 1);
  assert.equal(counts.size, 2);
});

test('snip note: path, lines, context and region', () => {
  const n = {
    id: 's1', path: 'specs/a.md', kind: 'snip' as const, startLine: 20, endLine: 35, snippet: '',
    context: 'diagram "Checkout"', snipPath: '.spec-review/snips/03-wireframe.png',
    region: { x: 10, y: 0, width: 300, height: 120 }, comment: 'Fix arrow',
  };
  assert.equal(formatReviewNoteLocation(n), '@specs/a.md:L20-L35 (diagram "Checkout", region x=10 y=0 w=300 h=120)');
  assert.equal(
    formatReviewNotesForChat([n]),
    'Cited for chat (1 item, 1 file)\n\n@specs/a.md\n1. L20-L35 (diagram "Checkout", region x=10 y=0 w=300 h=120)\n   Snip: @.spec-review/snips/03-wireframe.png\n   Note: Fix arrow'
  );
});

test('snip note: image path with region only, not saved', () => {
  const n = {
    id: 's2', path: 'assets/login.png', kind: 'snip' as const, snippet: '',
    region: { x: 120, y: 340, width: 400, height: 180 }, comment: '',
  };
  assert.equal(formatReviewNoteLocation(n), '@assets/login.png (region x=120 y=340 w=400 h=180)');
  assert.equal(
    formatReviewNotesForChat([n]),
    'Cited for chat (1 item, 1 file)\n\n@assets/login.png\n1. region x=120 y=340 w=400 h=180\n   Snip: not saved — copy it from the review tray and paste it separately'
  );
});

test('snip note without region; counts by path; non-snip unchanged', () => {
  const n = { id: 's3', path: 'a.png', kind: 'snip' as const, snippet: '', comment: '' };
  assert.equal(formatReviewNoteLocation(n), '@a.png');
  assert.equal(countReviewNotesByPath([n]).get('a.png'), 1);
  const t = { id: 't', path: 'a.md', kind: 'text' as const, startLine: 1, snippet: 'hi', context: 'ctx', region: { x: 1, y: 2, width: 3, height: 4 }, comment: 'c' };
  assert.equal(formatReviewNoteLocation(t), '@a.md:L1 (ctx)');
  assert.equal(formatReviewNotesForChat([t]), 'Cited for chat (1 item, 1 file)\n\n@a.md\n1. L1 (ctx)\n   > hi\n   Note: c');
});

test('formatReviewNoteParts splits the copied text into a header and file-path groups', () => {
  const notes = [
    { id: 'a', path: 'specs/a.md', kind: 'text' as const, startLine: 3, endLine: 3, snippet: 'MUST', comment: 'x' },
    { id: 'b', path: 'specs/b.md', kind: 'file' as const, snippet: '', comment: 'y' },
    { id: 'c', path: 'specs/a.md', kind: 'text' as const, startLine: 9, endLine: 9, snippet: 'SHOULD', comment: 'z' },
  ];
  const parts = formatReviewNoteParts(notes);
  assert.equal(parts.header, 'Cited for chat (3 items, 2 files)');
  assert.deepEqual(parts.groups.map((g) => g.header), ['@specs/a.md', '@specs/b.md']);
  assert.deepEqual(parts.groups[0].items.map((i) => i.id), ['a', 'c']);
  assert.deepEqual(parts.groups[1].items.map((i) => i.id), ['b']);
  assert.deepEqual(parts.items.map((i) => i.id), ['a', 'c', 'b']);
  assert.equal(
    formatReviewNotesForChat(notes),
    [parts.header, ...parts.groups.map((g) => [g.header, g.items.map((i) => i.text).join('\n\n')].join('\n'))].join('\n\n')
  );
  assert.deepEqual(formatReviewNoteParts([]), { header: '', groups: [], items: [] });
});

test('itemLabel prints inside the brackets before context and region', () => {
  const n = { id: 'i', path: 'flow.html', kind: 'snip' as const, snippet: '', itemLabel: 'node "Approve order", id n12', region: { x: 1, y: 2, width: 3, height: 4 }, comment: '' };
  assert.equal(formatReviewNoteLocation(n), '@flow.html (node "Approve order", id n12, region x=1 y=2 w=3 h=4)');
  const f = { id: 'j', path: 'flow.html', kind: 'file' as const, snippet: '', itemLabel: 'node "A", id n1', comment: '' };
  assert.equal(formatReviewNoteLocation(f), '@flow.html (node "A", id n1)');
});
