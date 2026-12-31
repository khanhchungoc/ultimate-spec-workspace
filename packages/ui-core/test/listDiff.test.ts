import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  acceptBlockDiff,
  acceptListItemDiff,
  computeSpecDiff,
  rejectBlockDiff,
  rejectListItemDiff,
} from '../src/diff/diffEngine.ts';
import { renderDiffBlockHtml } from '../src/diff/diffUi.ts';
import { renderInlineMarkdown } from '../src/markdown/renderer.ts';

const doc = (...lines: string[]) => lines.join('\n') + '\n';
const changed = (oldMd: string, newMd: string) =>
  computeSpecDiff(oldMd, newMd).flatMap((e) =>
    (e.listRows ?? []).filter((r) => r.kind !== 'unchanged').map((r) => ({ entry: e, row: r }))
  );

/** Accepts or restores one changed bullet at a time until no change is left. */
function drain(oldMd: string, newMd: string, mode: 'accept' | 'restore'): string {
  let text = mode === 'accept' ? oldMd : newMd;
  for (let n = 0; n < 50; n++) {
    const args: [string, string] = mode === 'accept' ? [text, newMd] : [oldMd, text];
    const entry = computeSpecDiff(...args).at(-1);
    if (!entry) return text;
    const row = entry.listRows?.filter((r) => r.kind !== 'unchanged').at(-1);
    const itemOp = mode === 'accept' ? acceptListItemDiff : rejectListItemDiff;
    const blockOp = mode === 'accept' ? acceptBlockDiff : rejectBlockDiff;
    const next = row ? itemOp(...args, entry.id, row.rowIndex) : blockOp(...args, entry.id);
    assert.notEqual(next, text, `no progress on ${entry.id}`);
    text = next;
  }
  throw new Error('changes remain');
}

test('a removed, an edited and an added bullet are three separate changes', () => {
  const rows = changed(doc('- one a b', '- two c d', '- three e f'), doc('- one a b', '- two c X', '- four g h'));
  assert.deepEqual(rows.map((r) => r.row.kind).sort(), ['added', 'modified', 'removed']);
});

test('accept and restore of one bullet change only its own line', () => {
  const oldMd = doc('# T', '', '*  keep  one', '*  old words here', '*  keep two', '', '<!-- note -->');
  const newMd = doc('# T', '', '*  keep  one', '*  old words there', '*  keep two', '', '<!-- note -->');
  const [{ entry, row }] = changed(oldMd, newMd);
  assert.equal(acceptListItemDiff(oldMd, newMd, entry.id, row.rowIndex), newMd);
  assert.equal(rejectListItemDiff(oldMd, newMd, entry.id, row.rowIndex), oldMd);
});

test('one of two new bullets can be accepted or restored alone', () => {
  const oldMd = doc('- a', '- d');
  const newMd = doc('- a', '- bee', '- cee', '- d');
  const [bee, cee] = changed(oldMd, newMd);
  assert.equal(acceptListItemDiff(oldMd, newMd, cee.entry.id, cee.row.rowIndex), doc('- a', '- cee', '- d'));
  assert.equal(rejectListItemDiff(oldMd, newMd, bee.entry.id, bee.row.rowIndex), doc('- a', '- cee', '- d'));
});

test('numbered lists: a moved number alone is not a change, and one item is accepted alone', () => {
  const oldMd = doc('1. alpha', '2. gamma');
  const newMd = doc('1. alpha', '2. beta', '3. gamma');
  const rows = changed(oldMd, newMd);
  assert.deepEqual(rows.map((r) => r.row.kind), ['added']);
  const accepted = acceptListItemDiff(oldMd, newMd, rows[0].entry.id, rows[0].row.rowIndex);
  assert.equal(accepted, doc('1. alpha', '2. beta', '2. gamma'));
  assert.deepEqual(computeSpecDiff(accepted, newMd), []);
});

test('checklists: ticking one box is one change on that line', () => {
  const oldMd = doc('- [ ] ship it now', '- [ ] tell the team');
  const newMd = doc('- [x] ship it now', '- [ ] tell the team');
  const rows = changed(oldMd, newMd);
  assert.deepEqual(rows.map((r) => r.row.kind), ['modified']);
  assert.equal(rejectListItemDiff(oldMd, newMd, rows[0].entry.id, rows[0].row.rowIndex), oldMd);
});

test('a bullet and its sub-items are one unit', () => {
  const oldMd = doc('- parent item', '  - child one', '- other item');
  const newMd = doc('- parent item', '  - child one', '  - child two', '- other item');
  const rows = changed(oldMd, newMd);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].row.newUnit?.raw, '- parent item\n  - child one\n  - child two');
  assert.equal(rejectListItemDiff(oldMd, newMd, rows[0].entry.id, rows[0].row.rowIndex), oldMd);
});

// The reported case: a list loses its last bullet and two other lists are added after it.
const before = doc('## G', '', '- alpha one', '- beta two', '- delta gone', '', '## N', '', 'Tail.');
const after = doc(
  '## G', '', '- alpha one', '- beta two', '', '## New', '', 'Added text.', '', '- small one', '- small two',
  '', 'Between.', '', '- five apples', '- five dates', '', '## N', '', 'Tail.'
);

test('lists added after a list stay separate entries, with no false changes on the old list', () => {
  const lists = computeSpecDiff(before, after).filter((e) => e.listRows);
  assert.deepEqual(
    lists.map((e) => [e.status, e.listRows!.filter((r) => r.kind !== 'unchanged').length]),
    [['modified', 1], ['added', 2], ['added', 2]]
  );
});

test('accepting a whole added list first leaves every other change as it was', () => {
  const [, small] = computeSpecDiff(before, after).filter((e) => e.listRows);
  const base = acceptBlockDiff(before, after, small.id);
  const rows = changed(base, after);
  assert.deepEqual(rows.map((r) => r.row.kind).sort(), ['added', 'added', 'removed']);
});

test('accepting or restoring everything bullet by bullet ends at the new or old text', () => {
  assert.deepEqual(computeSpecDiff(drain(before, after, 'accept'), after), []);
  assert.equal(drain(before, after, 'restore'), before);
});

test('restoring a removed list beside another list goes where it does not join it', () => {
  const oldMd = doc('- left a', '', 'Gone text.', '', '- right b', '- right c', '', '## End');
  const newMd = doc('- left a', '', '## End');
  const removedList = computeSpecDiff(oldMd, newMd).filter((e) => e.listRows).at(-1)!;
  const restored = rejectBlockDiff(oldMd, newMd, removedList.id);
  assert.ok(restored.includes('- right b\n- right c\n\n## End'), restored);
});

test('each changed bullet has its own buttons; history view has none', () => {
  const [entry] = computeSpecDiff(doc('- a', '- b'), doc('- a', '- b', '- c'));
  const html = renderDiffBlockHtml(entry, renderInlineMarkdown);
  assert.equal(html.split('data-diff-item-act="accept"').length - 1, 1);
  assert.ok(!html.includes('data-diff-act='));
  assert.ok(!renderDiffBlockHtml(entry, renderInlineMarkdown, 'history').includes('data-diff-item-act'));
});

test('only the Accept buttons accept one change: no click or selection path calls it', () => {
  const app = readFileSync(new URL('../src/ui/app.ts', import.meta.url), 'utf8');
  assert.equal(app.split('compare.acceptEntry(').length - 1, 1);
  assert.match(app, /blockAct === 'accept'\) \{\s*e\.stopPropagation\(\);\s*compare\.acceptEntry\(/);
});
