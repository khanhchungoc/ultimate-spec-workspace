import test from 'node:test';
import assert from 'node:assert/strict';
import { specSummary } from '../src/specSummary.ts';

test('a field wins, then a section or label about the purpose, then the first paragraph', () => {
  const body = '# Rooms\n\nFirst text.\n\n## 1. Epic Goal\n\nBook a **room**\nin [one step](a.md).\n';
  assert.equal(specSummary(`---\ndescription: "From the field"\nsummary: Other\n---\n${body}`), 'From the field');
  assert.equal(specSummary(`---\ndescription: >\n  Two\n  lines\n---\n${body}`), 'Two lines');
  assert.equal(specSummary(`---\ndescription: TBD\n---\n${body}`), 'Book a room in one step.');
  assert.equal(specSummary('# Rooms\n\nFirst text.\n\n**Goal:** Book fast.\n'), 'Book fast.');
  assert.equal(specSummary('Rooms\n=====\n\nFirst text.\n'), 'First text.');
  assert.equal(specSummary('# Rooms\n\n**Employees** book rooms.\n'), 'Employees book rooms.');
});

test('labels, templates, tables, lists, code and comments are not a summary', () => {
  const noise = [
    '**Status**: Draft\n**Owner**: Bob', 'Milestone: Rooms', '[Describe the feature here]', 'N/A', '_No text yet._', '> A note',
    '| A | B |\n|---|---|\n| 1 | 2 |', '- One\n- Two', '```\nSome code here\n```', '<!-- Say what\n\nit is for -->', '![Plan](a.png)', '    indented code',
  ].join('\n\n');
  assert.equal(specSummary(`# Rooms\n\n${noise}\n`), '');
  assert.equal(specSummary(`# Rooms\n\n${noise}\n\nReal text.\n`), 'Real text.');
  assert.equal(specSummary(''), '');
});

test('the text of a story inside the file is not the summary of its epic', () => {
  const text = '## Epic 1\n\n### Story 1.1: A\n\nAbout A.\n\n#### Goal\n\nGoal of A.\n\n### Notes\n\nLate text.\n';
  const inside = new Set(['story-11-a']);
  assert.equal(specSummary(text, inside), '');
  assert.equal(specSummary(`${text}\n### Overview\n\nAbout the epic.\n`, inside), 'About the epic.');
  assert.equal(specSummary(text.replace('## Epic 1\n', '## Epic 1\n\nBefore the stories.\n'), inside), 'Before the stories.');
});

test('a long text is cut between words', () => {
  const text = specSummary(`# A\n\n${'word '.repeat(200)}\n`);
  assert.ok(text.length <= 401 && text.endsWith('word…'));
});
