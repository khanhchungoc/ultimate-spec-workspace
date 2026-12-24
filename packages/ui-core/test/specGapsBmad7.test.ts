import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs } from '../src/specBoard.ts';
import { isSpecInput, tomlTables } from '../src/specSidecars.ts';

const toFiles = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, text }));
/** `level id "title" < parent [status] (kind)`, in a stable order. */
const cards = (files: Record<string, string>) => {
  const items = detectSpecs(toFiles(files));
  const byKey = new Map(items.map((item) => [item.key, item]));
  return items
    .map((item) => {
      const parent = item.parent === null ? '' : ` < ${byKey.get(item.parent)!.title}`;
      return `${item.level} ${item.id || '-'} "${item.title}"${parent}${item.status ? ` [${item.status}]` : ''}${item.kind ? ` (${item.kind})` : ''}`;
    })
    .sort();
};

const container = (type: string, title: string, status = '') =>
  `---\ntype: ${type}\ntitle: "${title}"\n${status ? `status: ${status}\n` : ''}---\n\n# ${title}\n`;
const leaf = (id: number, title: string, type = 'story') => `---\nid: ${id}\ntype: ${type}\ntitle: "${title}"\nrefined: true\n---\n\n# ${title}\n`;
const result = (ticket: string, status: string, title = 'x') => `---\ntitle: '${title}'\nticket: '${ticket}'\nstatus: ${status}\n---\n\n# ${title}\n`;
const entry = (id: number, title: string, type = 'story') => `[[entry]]\nid = ${id}\ntype = "${type}"\ntitle = "${title}"\n`;

const ROOT = '_bmad-output/initiative-library';
const EPIC = `${ROOT}/tickets/epic-loans`;
const TICKETS = `${EPIC}/tickets`;
const BASE = {
  [`${ROOT}/initiative-library.md`]: container('initiative', 'Library'),
  [`${EPIC}/epic-loans.md`]: container('epic', 'Loans', 'in-progress'),
};
const TOP = ['epic - "Loans" < Library [in-progress]', 'initiative - "Library"'];

test('a planned story that is only in tickets.toml is a card', () => {
  const files = {
    ...BASE,
    [`${TICKETS}/tickets.toml`]: `next_id = 4\n\n${entry(1, 'Borrow a book')}after = [] # none\n\n${entry(2, 'Fine is wrong', 'bug')}\n${entry(3, 'Try the scanner', 'spike')}`,
  };
  assert.deepEqual(cards(files), [
    ...TOP,
    'story 1 "Borrow a book" < Loans',
    'story 2 "Fine is wrong" < Loans (bug)',
    'story 3 "Try the scanner" < Loans (spike)',
  ]);
});

test('a result file joins its story by the ticket value, and wins over the story file', () => {
  const files = {
    ...BASE,
    [`${TICKETS}/tickets.toml`]: entry(1, 'Borrow a book') + entry(2, 'Return a book') + entry(3, 'Renew a loan'),
    [`${TICKETS}/story-borrow.md`]: leaf(1, 'Borrow a book').replace('refined', 'status: draft\nrefined'),
    [`${TICKETS}/story-borrow-result.md`]: result('1', 'built'),
    // The name is taken, so the result file has the ID in its name.
    [`${TICKETS}/story-return.md`]: leaf(2, 'Return a book'),
    [`${TICKETS}/story-return-2-result.md`]: result('2', 'done'),
    [`${TICKETS}/story-renew-result.md`]: result('3', 'blocked', 'Renew a loan'),
    // Names no entry: skipped, as upstream does.
    [`${TICKETS}/story-gone-result.md`]: result('9', 'done'),
  };
  assert.deepEqual(cards(files), [
    ...TOP,
    'story 1 "Borrow a book" < Loans [built]',
    'story 2 "Return a book" < Loans [done]',
    'story 3 "Renew a loan" < Loans [blocked]',
  ]);
});

test('an older plan file gives the status, without a second card', () => {
  const plan = result('1', 'in-review', 'Borrow a book').replace('ticket', 'type: feature\nticket');
  const files = { ...BASE, [`${TICKETS}/tickets.toml`]: entry(1, 'Borrow a book'), [`${TICKETS}/story-borrow-plan.md`]: plan };
  assert.deepEqual(cards(files), [...TOP, 'story 1 "Borrow a book" < Loans [in-review]']);
});

test('a backlog ticket takes the result that names its file', () => {
  const files = {
    ...BASE,
    '_bmad-output/backlog/bug-login.md': leaf(1, 'Login fails', 'bug'),
    '_bmad-output/backlog/bug-login-result.md': result('bug-login', 'done'),
  };
  assert.deepEqual(cards(files), [...TOP, 'story 1 "Login fails" [done] (bug)']);
});

test('planned epics and child initiatives come from the breakdown, below their program', () => {
  const program = '_bmad-output/program-city';
  const child = `${program}/tickets/initiative-library`;
  const files = {
    [`${program}/program-city.md`]: container('program', 'City'),
    [`${program}/tickets/tickets.toml`]:
      '[[initiative]]\nid = 1\nslug = "initiative-library"\ntitle = "Library"\n\n[[initiative]]\nid = 2\nslug = "initiative-museum"\ntitle = "Museum"\nafter = [{ initiative = 1, needs = "cards" }]\n',
    [`${child}/initiative-library.md`]: container('initiative', 'Library'),
    [`${child}/tickets/tickets.toml`]: '[[epic]]\nid = 1\nslug = "epic-loans"\ntitle = "Loans"\n\n[[epic]]\nid = 2\nslug = "epic-fines"\ntitle = "Fines"\n',
    [`${child}/tickets/epic-loans/epic-loans.md`]: container('epic', 'Loans'),
    [`${child}/tickets/epic-loans/tickets/tickets.toml`]: entry(1, 'Borrow a book'),
    [`${child}/tickets/epic-loans/epic-loans-result.md`]: result('1', 'built'),
  };
  assert.deepEqual(cards(files), [
    'epic - "Fines" < Library',
    // An orchestrated epic has its own result file.
    'epic - "Loans" < Library [built]',
    'initiative - "City"',
    'initiative - "Library" < City',
    'initiative - "Museum" < City',
    'story 1 "Borrow a book" < Loans',
  ]);
});

test('a spec without a ticket is a story', () => {
  const spec = "---\ntitle: 'Dark mode'\n---\n\n## Intent & Invariants\n\nx\n";
  const files = {
    ...BASE,
    [`${ROOT}/spec-dark-mode.md`]: spec,
    [`${ROOT}/dark-mode-result.md`]: `---\nsource: '{project-root}/${ROOT}/spec-dark-mode.md'\nstatus: built\n---\n`,
    '_bmad-output/spec-export.md': spec.replace('Dark mode', 'Export'),
    'docs/spec-other.md': spec,
    // An epic folder of another method.
    'docs/epics/payments/payments.md': container('epic', 'Payments'),
    'docs/epics/payments/spec-api.md': spec,
  };
  assert.deepEqual(cards(files), ['epic - "Payments"', ...TOP, 'story - "Dark mode" < Library [built]', 'story - "Export"'].sort());
});

test('a broken tickets.toml is skipped', () => {
  for (const text of ['[[entry]]', 'id = ', '[[entry]]\nid = 1\ntitle = "open', '[[entry]]\nid = 1\nafter = [ {', '\0[[', '[[epic]]\nslug = 3']) {
    assert.doesNotThrow(() => cards({ ...BASE, [`${TICKETS}/tickets.toml`]: text }));
  }
});

test('the TOML subset: comments, arrays over lines, inline tables, long strings', () => {
  const text = `# [[entry]]\nnext_id = 3\n[[entry]] # one\nid = 1\ntitle = "A \\"quoted\\" # title"\ndescription = """\n[[entry]]\nid = 9\n"""\nafter = [\n  1, # sibling\n  "1.3",\n]\nnotes = [{ a = "]" }]\nhitl = true\n[[epic]]\nid = 2\nslug = 'epic-a'\n`;
  assert.deepEqual(
    tomlTables(text).map(({ name, values }) => `${name} ${values.id} ${values.title ?? values.slug}`),
    ['entry 1 A "quoted" # title', 'epic 2 epic-a']
  );
});

const PLAN = '_bmad-output/planning-artifacts/epics.md';
const WORK = '_bmad-output/implementation-artifacts';
const EPICS = '# Epic Breakdown\n\n## Epic 1: Loans\n\n### Story 1.1: Borrow a book\n\n### Story 1.2: Return a book\n\n### Story 1.3: Renew a loan\n';
const SPRINT = `# STATUS DEFINITIONS:\n#   - done: Story completed\ngenerated: 05-06-2025 21:30\ndevelopment_status:\n  epic-1: in-progress # comment\n  1-1-borrow-a-book: review\n\n  1-2-return-a-book: drafted\n  "1-3-renew-a-loan": backlog\n  epic-1-retrospective: optional\naction_items:\n  - epic: 1\n    status: open\n`;

test('BMAD 6: sprint-status.yaml gives the status of stories and epics', () => {
  const files = {
    [PLAN]: EPICS,
    [`${WORK}/sprint-status.yaml`]: SPRINT,
    [`${WORK}/1-1-borrow-a-book.md`]: '# Story 1.1: Borrow a book\n\nStatus: ready-for-dev\n',
    [`${WORK}/1-3-renew-a-loan.md`]: '# Story 1.3: Renew a loan\n\nStatus: done\n',
  };
  assert.deepEqual(cards(files), [
    'epic 1 "Loans" [in-progress]',
    'story 1.1 "Borrow a book" < Loans [review]',
    'story 1.2 "Return a book" < Loans [ready-for-dev]',
    'story 1.3 "Renew a loan" < Loans [done]',
  ]);
  assert.equal(isSpecInput(`${WORK}/sprint-status.yaml`), true);
});

test('BMAD 6: a sprint status speaks only for its project, and a broken one is skipped', () => {
  const one = 'development_status:\n  1-1-borrow-a-book: done\n';
  const files = {
    [`apps/a/${PLAN}`]: '## Epic 1: Loans\n\n### Story 1.1: Borrow a book\n',
    [`apps/b/${PLAN}`]: '## Epic 1: Fines\n\n### Story 1.1: Pay a fine\n',
    [`apps/a/${WORK}/sprint-status.yaml`]: one,
    [`apps/b/${WORK}/sprint-status.yaml`]: '{ not: [yaml',
    '_bmad-output/initiative-x/archive-v6/sprint-status.yaml': one,
  };
  assert.deepEqual(cards(files), [
    'epic 1 "Fines"', 'epic 1 "Loans"', 'story 1.1 "Borrow a book" < Loans [done]', 'story 1.1 "Pay a fine" < Fines',
  ]);
});

test('BMAD 4: sharded epics and story files stay', () => {
  const files = {
    'docs/prd/epic-1-loans.md': '# Epic 1 Loans\n\n## Story 1.1 Borrow a book\n\nAs a reader, I want to borrow.\n',
    'docs/stories/1.1.borrow-a-book.md': '# Story 1.1: Borrow a book\n\n## Status\n\nReady for Review\n',
  };
  assert.deepEqual(cards(files), ['epic epic-1 "Loans"', 'story 1.1 "Borrow a book" < Loans [Ready for Review]']);
});
