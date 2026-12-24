import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs } from '../src/specBoard.ts';

// Plan 0.3: `.workspace/<work-stream>/specs/`. All content is invented.
const specs = '.workspace/garden-tools/specs';
const doc = (path: string, fields: string, body = '') => ({ path: `${specs}/${path}`, text: `---\n${fields}\n---\n\n${body}\n` });

const docs = [
  doc('epics/tool-lending.md', 'id: GT-10\ntitle: Tool lending\nstatus: In Progress'),
  doc('lending/published/001-borrow-a-tool/001-borrow-a-tool.md', 'type: story\nid: GT-11\ntitle: Borrow a tool\nstatus: Done\nepic_id: GT-10'),
  doc('lending/published/001-borrow-a-tool/002-return-a-tool.md', 'type: story\nid: GT-12\ntitle: Return a tool\nstatus: In Progress\nepic_id: GT-10'),
  doc('lending/drafts/002-remind-borrowers/001-send-a-reminder.md', 'type: story\nid: GT-13\ntitle: Send a reminder\nstatus: Draft\nepic: Tool lending'),
  // Not cards.
  doc('index.md', 'title: Specs index', '- [Tool lending](epics/tool-lending.md)'),
  doc('lending/index.md', 'title: Lending index'),
  doc('lending/published/001-borrow-a-tool/index.md', 'title: Borrow a tool index'),
  doc('lending/published/001-borrow-a-tool/history.md', 'title: History', '- First version.'),
  doc('lending/published/001-borrow-a-tool/wireframes/borrow.md', 'title: Borrow screen'),
  // A component file in a subfolder of a feature folder is not a card (current behaviour, kept on purpose).
  doc('lending/published/001-borrow-a-tool/components/tool-picker.md', 'title: Tool picker', 'Shows the free tools.'),
];

test('a work stream gives its epic and its published and draft stories', () => {
  const found = detectSpecs(docs);
  const items = found.map((item) => [item.title, item.level, item.status, item.parent]);
  const epic = `${specs}/epics/tool-lending.md`;
  assert.deepEqual(items.sort(), [
    ['Borrow a tool', 'story', 'Done', epic],
    ['Return a tool', 'story', 'In Progress', epic],
    ['Send a reminder', 'story', 'Draft', epic],
    ['Tool lending', 'epic', 'In Progress', null],
  ]);
});
