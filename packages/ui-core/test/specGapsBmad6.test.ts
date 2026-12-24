import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs } from '../src/specBoard.ts';

const toFiles = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, text }));
/** `level id "title" < parent [status]`, in a stable order. */
const cards = (files: Record<string, string>) => {
  const items = detectSpecs(toFiles(files));
  const byKey = new Map(items.map((item) => [item.key, item]));
  return items
    .map((item) => {
      const parent = item.parent === null ? '' : ` < ${byKey.get(item.parent)!.title}`;
      return `${item.level} ${item.id || '-'} "${item.title}"${parent}${item.status ? ` [${item.status}]` : ''}`;
    })
    .sort();
};

const epics = (name = 'Lending') =>
  `# Library - Epic Breakdown\n\n## Epic List\n\n### Epic 1: ${name}\nShort.\n\n## Epic 1: ${name}\n\n### Story 1.1: Borrow a book\n\n### Story 1.2: Return a book\n`;
const EPICS = '_bmad-output/planning-artifacts/epics.md';
const WORK = '_bmad-output/implementation-artifacts';
const PLAIN = ['epic 1 "Lending"', 'story 1.1 "Borrow a book" < Lending', 'story 1.2 "Return a book" < Lending'];

const build = (title: string, status: string, type = 'feature') =>
  `---\ntitle: '${title}'\ntype: '${type}'\nstatus: '${status}'\nroute: 'dispatch'\n---\n\n## Intent\n\nx\n`;
const story = (id: string, title: string, status: string) => `# Story ${id}: ${title}\n\nStatus: ${status}\n`;

test('W3: the epic list and the epic section are one epic', () => {
  assert.deepEqual(cards({ [EPICS]: epics() }), PLAIN);
});

test('W3: an epic that is only in the list stays', () => {
  const text = '## Epic List\n\n### Epic 1: Lending\n\n### Epic 2: Members\n\n## Epic 1: Lending\n\n### Story 1.1: Borrow a book\n';
  assert.deepEqual(cards({ [EPICS]: text }), ['epic 1 "Lending"', 'epic 2 "Members"', 'story 1.1 "Borrow a book" < Lending']);
});

test('W4: a plan without a story file is a story, not a feature', () => {
  const plan = "---\ntitle: 'Borrow a book'\ntype: feature\nticket: '1'\nstatus: in-progress\n---\n";
  assert.deepEqual(cards({ '_bmad-output/tickets/story-borrow-plan.md': plan }), ['story - "Borrow a book" [in-progress]']);
  assert.deepEqual(cards({ [EPICS]: epics(), [`${WORK}/1-1-borrow-a-book-plan.md`]: plan }), [
    'epic 1 "Lending"', 'story 1.1 "Borrow a book" < Lending [in-progress]', 'story 1.2 "Return a book" < Lending',
  ]);
});

test('W4: a feature without BMAD build fields stays a feature', () => {
  const text = "---\ntitle: 'Loans'\ntype: feature\nstatus: draft\n---\n";
  assert.deepEqual(cards({ 'docs/loans-plan.md': text }), ['feature - "Loans" [draft]']);
});

test('W5: retrospective, epic context and archive-v6 give no card', () => {
  const files = {
    [EPICS]: epics(),
    [`${WORK}/epic-1-context.md`]: '# Epic 1 Context: Lending\n\n## Stories\n\n### Story 1.1: Borrow a book\n',
    [`${WORK}/epic-1-retro-2026-01-01.md`]: '---\nepic: 1\n---\n\n# Epic 1 Retrospective\n\n## Story 1.1 review\n',
    '_bmad-output/initiative-library/archive-v6/epics.md': epics('Old'),
    [`_bmad-output/initiative-library/archive-v6/1-3-old.md`]: story('1.3', 'Old', 'done'),
  };
  assert.deepEqual(cards(files), PLAIN);
});

test('W5: an epic whose name ends in "context" stays', () => {
  assert.deepEqual(cards({ 'docs/epics/epic-2-context.md': '# Epic 2: Context' }), ['epic epic-2 "Context"']);
});

test('W6: each story joins the epic of its project', () => {
  const files = {
    [`apps/shop/${EPICS}`]: epics('Shop lending'),
    [`apps/shop/${WORK}/1-1-borrow-a-book.md`]: story('1.1', 'Borrow a book', 'done'),
    [`apps/admin/${EPICS}`]: epics('Admin lending'),
    [`apps/admin/${WORK}/1-2-return-a-book.md`]: story('1.2', 'Return a book', 'review'),
  };
  assert.deepEqual(cards(files), [
    'epic 1 "Admin lending"', 'epic 1 "Shop lending"',
    'story 1.1 "Borrow a book" < Admin lending', 'story 1.1 "Borrow a book" < Shop lending [done]',
    'story 1.2 "Return a book" < Admin lending [review]', 'story 1.2 "Return a book" < Shop lending',
  ]);
});

test('W6: a story file never joins the epic of another project', () => {
  const files = {
    [`apps/shop/${EPICS}`]: epics(),
    [`apps/admin/${WORK}/1-1-borrow-a-book.md`]: story('1.1', 'Borrow a book', 'done'),
  };
  assert.deepEqual(cards(files), [...PLAIN, 'story 1.1 "Borrow a book" [done]'].sort());
});

test('W7: build files are part of their story', () => {
  const files = {
    [EPICS]: epics(),
    [`${WORK}/spec-1-1-borrow-a-book.md`]: build('Borrow a book', 'done'),
    [`${WORK}/1-2-return-a-book.md`]: build('Return a book', 'in-review', 'bugfix'),
  };
  assert.deepEqual(cards(files), [
    'epic 1 "Lending"', 'story 1.1 "Borrow a book" < Lending [done]', 'story 1.2 "Return a book" < Lending [in-review]',
  ]);
});

test('W7: a build file next to the story file, or an older build file, adds no card', () => {
  const files = {
    [EPICS]: epics(),
    [`${WORK}/1-1-borrow-a-book.md`]: story('1.1', 'Borrow a book', 'review'),
    [`${WORK}/spec-1-1-borrow-a-book.md`]: build('Borrow a book', 'done'),
    [`${WORK}/spec-1-2-return-a-book.md`]: build('Return a book', 'draft'),
    [`${WORK}/spec-1-2-return-a-book-2.md`]: build('Return a book', 'done'),
  };
  assert.deepEqual(cards(files), [
    'epic 1 "Lending"', 'story 1.1 "Borrow a book" < Lending [review]', 'story 1.2 "Return a book" < Lending [done]',
  ]);
});
