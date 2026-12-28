import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SpecItem } from '../src/specBoard.ts';
import { buildSpecModel } from '../src/specView.ts';
import {
  extractCompactFactsFromMarkdown,
  extractHeaderMetadata,
  isDuplicateTitleHeading,
  renderCompactFrontmatterHtml,
  withoutParentFacts,
} from '../src/ui/specFileHeader.ts';
import { specRefLabel } from '../src/ui/specHeaderExtras.ts';

const names = (facts: readonly { key: string }[]) => facts.map((fact) => fact.key);

test('header fields leave the list, the rest keep their order, and the first of a repeated key counts', () => {
  const meta = extractHeaderMetadata(
    'type: story\nowner: Ann\nid: US-1\ntitle: Pay\nepic: Booking\nstatus: done\nOwner: Bob\npriority: high\nempty:\ndescription: Pay online\nupdated: 2026-01-02'
  );
  assert.deepEqual(names(meta.allFacts), ['owner', 'epic', 'updated']);
  assert.equal(meta.allFacts[0].value, 'Ann');
  assert.deepEqual([meta.id, meta.title, meta.status, meta.priority, meta.description], ['US-1', 'Pay', 'done', 'high', 'Pay online']);
});

test('a summary stands for a missing description, and only then leaves the list', () => {
  assert.deepEqual(names(extractHeaderMetadata('summary: Short\nowner: Ann').allFacts), ['owner']);
  assert.deepEqual(names(extractHeaderMetadata('description: Long\nsummary: Short').allFacts), ['summary']);
});

test('the first heading repeats the title also with the ID before it', () => {
  assert.ok(isDuplicateTitleHeading('Book a  room', 'book a room'));
  assert.ok(isDuplicateTitleHeading('002 - Book a room', 'Book a room', '002'));
  assert.ok(isDuplicateTitleHeading('US-2: Book a room', 'Book a room'));
  assert.equal(isDuplicateTitleHeading('Book a room today', 'Book a room'), false);
  assert.equal(isDuplicateTitleHeading('', 'Book a room'), false);
});

test('parent fields can be left out of a header that shows the parent', () => {
  const meta = extractHeaderMetadata('epic: Booking\nEpic-ID: E1\nparent: x\nparent-id: y\nowner: Ann');
  assert.deepEqual(names(withoutParentFacts(meta.allFacts)), ['owner']);
});

test('the header of a preview shows every field, also the parent, and has no buttons', () => {
  const html = renderCompactFrontmatterHtml('title: Pay\nepic: Booking\na: 1\nb: 2\nc: 3\nd: 4', (entry) => entry.text ?? '');
  for (const key of ['epic', 'a', 'b', 'c', 'd']) assert.ok(html.includes(`data-spec-key="${key}"`), key);
  assert.equal(html.includes('<button'), false);
  assert.equal(html.includes('hidden'), false);
});

function item(path: string, id: string, title: string): SpecItem {
  return { key: path, path, heading: null, level: 'story', id, title, status: '', priority: '', kind: null, parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null };
}
const model = buildSpecModel([item('e/s1/s1.us.md', '001', 'Search'), item('e/s2/s2.us.md', '', 'Book'), item('e/s3/s3.us.md', 'US-3', 'US-3 Pay')]);
const files = ['e/s1/s1.us.md', 'e/s2/s2.us.md', 'e/s3/s3.us.md', 'e/notes.md', 'e/s4/s4.us.md'];
const label = (text: string, key = 'after') => specRefLabel(model, 'e/s4/s4.us.md', files, key, text);

test('a path to a spec reads as its ID and title, and every other value keeps its text', () => {
  assert.equal(label('../s1/s1.us.md'), '001 Search');
  assert.equal(label('e/s2/s2.us.md'), 'Book', 'without an ID, the title only');
  assert.equal(label('../s3/s3.us.md'), 'US-3 Pay', 'the ID is not repeated');
  assert.equal(label('../notes.md'), null, 'not a spec');
  assert.equal(label('../missing.md'), null);
  assert.equal(label('https://example.com/a.md'), null);
  assert.equal(label('Search'), null);
  assert.equal(label('../s1/s1.us.md', 'title'), null, 'a title is never a reference');
});

test('board facts show spec names, with the written value as the hint', () => {
  const markdown = '---\nafter: [../s1/s1.us.md, ../notes.md]\nowner: Ann\n---\n';
  const facts = extractCompactFactsFromMarkdown(markdown, (key, text) => specRefLabel(model, 'e/s4/s4.us.md', files, key, text));
  assert.deepEqual(facts, [
    { name: 'After', value: '001 Search, ../notes.md', hint: '../s1/s1.us.md, ../notes.md' },
    { name: 'Owner', value: 'Ann' },
  ]);
});
