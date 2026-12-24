/** One test for each layout that the board must find, and one for each rule where it must find nothing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { columnOf, detectSpecs, type SpecFolderSetup, type SpecItem } from '../src/specBoard.ts';
import { headingSections } from '../src/specFile.ts';

const md = (front: string, body = ''): string => `${front ? `---\n${front}\n---\n` : ''}${body}`;
function detect(files: Record<string, string>, setup?: SpecFolderSetup): Record<string, SpecItem> {
  const items = detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })), setup);
  return Object.fromEntries(items.map((item) => [item.key, item]));
}
/** Level and parent of each item. */
const tree = (files: Record<string, string>) =>
  Object.fromEntries(Object.values(detect(files)).map((item) => [item.key, [item.level, item.parent]]));
const keys = (files: Record<string, string>, setup?: SpecFolderSetup) => Object.keys(detect(files, setup)).sort();

test('status, priority and epic written as normal text are read', () => {
  const items = detect({
    'docs/epics/EP-01-auth.md': '# EP-01 Auth\n**Status:** In Progress',
    'docs/stories/US-01-login.md': '# US-01 Login\n**Epic:** EP-01 | **Status**: Done\n\n| Priority | High |\n',
  });
  const story = items['docs/stories/US-01-login.md'];
  assert.deepEqual([story.parent, story.status, story.priority], ['docs/epics/EP-01-auth.md', 'Done', 'High']);
  assert.equal(items['docs/epics/EP-01-auth.md'].status, 'In Progress');
});

test('text labels below "##", in code or comments, and template values are not read', () => {
  for (const body of [
    '## Notes\nStatus: Done',
    '```\nStatus: Done\n```',
    '<!--\nStatus: Done\n-->',
    'Status: [Draft]',
    'Status: {{status}}',
    'Status: Draft | Approved | Done',
    '| Status | Meaning |\n|---|---|',
    'Type: bug',
  ]) {
    const story = detect({ 'stories/a.md': body })['stories/a.md'];
    assert.deepEqual([story.status, story.kind], ['', null], body);
  }
  const story = detect({ 'epics/none.md': '# None', 'stories/a.md': 'Epic: N/A' })['stories/a.md'];
  assert.equal(story.parent, null);
});

test('front matter wins over the same label in the text', () => {
  const story = detect({ 'stories/a.md': md('status: Done', 'Status: Draft') })['stories/a.md'];
  assert.equal(story.status, 'Done');
});

test('IDs at the start of file names make cards when the folder has more of them', () => {
  assert.deepEqual(tree({ 'reqs/EP-01-auth.md': '# Auth', 'reqs/FT-01-login.md': '# Login', 'reqs/US-01-sso.md': '# SSO' }), {
    'reqs/EP-01-auth.md': ['epic', null],
    'reqs/FT-01-login.md': ['feature', 'reqs/EP-01-auth.md'],
    'reqs/US-01-sso.md': ['story', 'reqs/FT-01-login.md'],
  });
});

test('one file with an ID in its name and nothing else is not a card', () => {
  assert.deepEqual(keys({ 'docs/US-01-meeting.md': '# Notes', 'docs/other.md': '' }), []);
  assert.deepEqual(keys({ 'docs/epic-migration.md': '# Epic migration plan', 'docs/flags.md': '# Feature flags' }), []);
});

test('an epic.md file is the main file of its folder, and gives the folder name as the ID', () => {
  const files = { 'epics/01-auth/epic.md': '# Auth', 'epics/01-auth/stories/01-login.md': '# Login', 'epics/01-auth/stories/02-out.md': '# Logout' };
  assert.deepEqual(tree(files), {
    'epics/01-auth/epic.md': ['epic', null],
    'epics/01-auth/stories/01-login.md': ['story', 'epics/01-auth/epic.md'],
    'epics/01-auth/stories/02-out.md': ['story', 'epics/01-auth/epic.md'],
  });
  assert.deepEqual([detect(files)['epics/01-auth/epic.md'].id, detect(files)['epics/01-auth/epic.md'].title], ['01', 'Auth']);
  assert.deepEqual(keys({ 'docs/auth/epic.md': '# Auth' }), [], 'only inside a level folder');
});

test('README.md is the main file of an epic folder with stories', () => {
  const files = { 'epics/01-auth/README.md': '# Auth', 'epics/01-auth/story-01-login.md': '# Login', 'epics/01-auth/story-02-out.md': '# Out' };
  assert.deepEqual(tree(files), {
    'epics/01-auth/README.md': ['epic', null],
    'epics/01-auth/story-01-login.md': ['story', 'epics/01-auth/README.md'],
    'epics/01-auth/story-02-out.md': ['story', 'epics/01-auth/README.md'],
  });
  assert.deepEqual(keys({ 'epics/README.md': '# All epics', 'epics/ideas/README.md': '# Ideas' }), []);
});

test('index.md files make three levels', () => {
  assert.deepEqual(tree({ 'epics/auth/index.md': '# Auth', 'epics/auth/features/login/index.md': '# Login', 'epics/auth/features/login/stories/sso.md': '# SSO' }), {
    'epics/auth/index.md': ['epic', null],
    'epics/auth/features/login/index.md': ['feature', 'epics/auth/index.md'],
    'epics/auth/features/login/stories/sso.md': ['story', 'epics/auth/features/login/index.md'],
  });
});

test('Jira and ADO field names work', () => {
  const items = detect({
    't/SHOP-1.md': md('key: SHOP-1\nissue_type: Epic\nsummary: Auth'),
    't/SHOP-2.md': md('key: SHOP-2\nwork_item_type: Story\nsummary: Login\nepic_link: SHOP-1'),
  });
  const story = items['t/SHOP-2.md'];
  assert.deepEqual([story.id, story.title, story.parent], ['SHOP-2', 'Login', 't/SHOP-1.md']);
  assert.deepEqual(keys({ 'a.md': md('kind: Deployment'), 'b.md': md('type: guide') }), []);
});

test('field names ignore "_", "-" and letter case', () => {
  const items = detect({
    's/e.md': md('type: epic\nid: E1'),
    's/a.md': md('Type: story\nid: S1\nepicId: E1'),
    's/b.md': md('type: story\nid: S2\nepic_id: E1\ndepends_on: [S1]'),
  });
  assert.equal(items['s/a.md'].parent, 's/e.md');
  assert.deepEqual(items['s/b.md'].dependsOn, ['s/a.md']);
});

test('the epic field can hold an ID, and a parent can be a file or folder name', () => {
  const epics = { 'x/epics/e.md': md('type: epic\nid: EP-01'), 'x/epics/pay/epic.md': md('title: Money') };
  const items = detect({ ...epics, 'x/stories/a.md': md('type: story\nepic: EP-01'), 'x/stories/b.md': md('type: story\nparent: pay') });
  assert.equal(items['x/stories/a.md'].parent, 'x/epics/e.md');
  assert.equal(items['x/stories/b.md'].parent, 'x/epics/pay/epic.md');
  assert.equal(detect({ ...epics, 'x/stories/c.md': md('type: story\nparent: other') })['x/stories/c.md'].parent, null);
});

test('a status folder gives the status', () => {
  const items = detect({ 'stories/done/US-01.md': '# Login', 'stories/in-progress/US-02.md': '# Logout' });
  assert.deepEqual(Object.values(items).map((item) => columnOf(item.status)), ['closed', 'progress']);
  assert.deepEqual(keys({ 'docs/done/notes.md': '# Notes' }), []);
});

test('checkboxes give a status only to a story without one', () => {
  const statusOf = (body: string, key = 'stories/a.md') => detect({ [key]: body })[key].status;
  assert.equal(statusOf('- [ ] a\n- [ ] b'), 'To Do');
  assert.equal(statusOf('- [x] a\n- [ ] b'), 'In Progress');
  assert.equal(statusOf('- [x] a\n- [X] b'), 'Done');
  assert.equal(statusOf('Status: Draft\n- [x] a'), 'Draft');
  assert.equal(statusOf('```\n- [x] a\n```'), '');
  assert.equal(statusOf('- [x] a', 'epics/a.md'), '');
});

test('a written "Merged" wins over checked task boxes of a framework', () => {
  const proposal = 'openspec/changes/add-cart/proposal.md';
  const items = detect({ [proposal]: '# Add a cart\nStatus: Merged\n', 'openspec/changes/add-cart/tasks.md': '- [x] a\n- [x] b\n' });
  assert.equal(items[proposal].status, 'Merged');
  assert.equal(columnOf(items[proposal].status), 'progress');
});

test('a folder with the name of a newer status word is still an item', () => {
  const items = detect({ 'features/discovery/index.md': '---\nid: FT-1\n---\n# Discovery\n', 'features/done/old.md': '---\nid: FT-2\n---\n# Old\n' });
  assert.equal(items['features/discovery/index.md']?.level, 'feature');
  assert.equal(items['features/done/old.md'].status, 'done');
});

test('emoji and text in brackets at the end do not change a status', () => {
  assert.equal(columnOf('✅ Done (2026-01-01)'), 'closed');
  assert.equal(columnOf('ready-for-dev'), 'open');
  assert.equal(columnOf('(Done) later'), null);
});

test('a BMAD result or plan file gives the status, but only with a ticket field', () => {
  const story = { 'stories/story-add.md': md('type: story') };
  const statusOf = (files: Record<string, string>) => detect(files)['stories/story-add.md'].status;
  const plan = md('ticket: "1"\nstatus: ready-for-dev');
  const result = md('ticket: "1"\nstatus: done');
  assert.equal(statusOf({ ...story, 'stories/story-add-plan.md': plan }), 'ready-for-dev');
  assert.equal(statusOf({ ...story, 'stories/story-add-plan.md': plan, 'stories/story-add-result.md': result }), 'done');
  assert.equal(statusOf({ ...story, 'stories/story-add-result.md': md('status: done') }), '');
  assert.deepEqual(keys({ ...story, 'stories/story-add-result.md': result }), ['stories/story-add.md']);
});

test('BMAD v4: heading numbers give the ID, title, parent and status', () => {
  const items = detect({
    'docs/prd/epic-1-foundation.md': '# Epic 1 Foundation\n## Story 1.1 Setup',
    'docs/stories/1.1.setup.md': '# Story 1.1: Setup\n\n## Status\nDone\n',
    'docs/stories/1.2.ci.md': '# Story 1.2: CI\n\n## Status\n\nInProgress\n',
  });
  const setup = items['docs/stories/1.1.setup.md'];
  assert.deepEqual([setup.id, setup.title, setup.status], ['1.1', 'Setup', 'Done']);
  assert.deepEqual([setup.parent, setup.parentReason], ['docs/prd/epic-1-foundation.md', 'number']);
  assert.equal(items['docs/stories/1.2.ci.md'].status, 'InProgress');
  assert.equal(items['docs/prd/epic-1-foundation.md'].title, 'Foundation');
});

test('the story number names no parent when two epics have it or a stronger clue exists', () => {
  const story = { 'docs/stories/1.1.a.md': '# Story 1.1: A\nStatus: Done' };
  const two = { ...story, 'docs/epics/epic-1-a.md': '# Epic 1 A', 'docs/epics/epic-1-b.md': '# Epic 1 B' };
  assert.equal(detect(two)['docs/stories/1.1.a.md'].parent, null);
  const named = detect({ 'docs/epics/epic-1-a.md': '', 'docs/epics/epic-2-b.md': '', 'docs/stories/1.1.a.md': md('epic-id: epic-2') });
  const item = named['docs/stories/1.1.a.md'];
  assert.deepEqual([item.parent, item.parentReason, item.conflict], ['docs/epics/epic-2-b.md', 'field', null]);
});

test('CCPM: numbered files next to an epic are stories when they have a status', () => {
  const files = {
    '.claude/epics/pay/epic.md': md('name: pay\nstatus: in-progress'),
    '.claude/epics/pay/001.md': md('name: Add API\nstatus: closed\ndepends_on: []'),
    '.claude/epics/pay/002.md': md('name: Add UI\nstatus: open\ndepends_on: [001]'),
    '.claude/epics/pay/003.md': md('name: Draft'),
    '.claude/epics/pay/001-analysis.md': '# x',
  };
  const items = detect(files);
  assert.deepEqual(Object.keys(items), ['.claude/epics/pay/epic.md', '.claude/epics/pay/001.md', '.claude/epics/pay/002.md']);
  assert.deepEqual([items['.claude/epics/pay/002.md'].title, items['.claude/epics/pay/002.md'].parent], ['Add UI', '.claude/epics/pay/epic.md']);
  assert.deepEqual(items['.claude/epics/pay/002.md'].dependsOn, ['.claude/epics/pay/001.md']);
  assert.deepEqual(keys({ 'docs/pay/001.md': md('status: open') }), [], 'no epic main file');
});

test('bugs, spikes and tasks are work items with a type, only next to a real spec', () => {
  const work = { 'epics/e/b.md': md('type: bug'), 'epics/e/s.md': md('type: spike'), 'x/t.md': md('type: task') };
  assert.deepEqual(keys(work), []);
  const items = detect({ ...work, 'epics/e/e.md': md('type: epic'), 'epics/x/x.md': md('type: bug'), 'epics/x/y.us.md': '' });
  assert.deepEqual([items['epics/e/b.md'].level, items['epics/e/b.md'].kind, items['epics/e/b.md'].parent], ['story', 'bug', 'epics/e/e.md']);
  assert.equal(items['epics/e/e.md'].kind, null);
  assert.deepEqual([items['epics/x/x.md'].level, items['epics/x/y.us.md'].parent], ['story', null], 'a bug is never a parent');
});

test('program is an initiative and capability is a feature', () => {
  const items = detect({ 'a.md': md('type: program'), 'b.md': md('type: capability') });
  assert.deepEqual([items['a.md'].level, items['b.md'].level], ['initiative', 'feature']);
});

test('"type: feature" is a kind of work next to bugs or chores, unless there are stories', () => {
  const backlog = { 'tasks/a.md': md('type: feature'), 'tasks/b.md': md('type: chore') };
  assert.deepEqual(keys(backlog), []);
  assert.deepEqual(keys({ ...backlog, 'tasks/c.md': md('type: story') }), ['tasks/a.md', 'tasks/b.md', 'tasks/c.md']);
});

test('a user guide in "features/" is not a feature', () => {
  assert.deepEqual(keys({ 'docs/features/dark-mode.md': '# Dark mode\nHow to use it.', 'docs/features/search.md': '# Search' }), []);
  const page = 'docs/features/login.md';
  for (const files of [
    { [page]: 'Status: Done' },
    { [page]: '## Acceptance criteria' },
    { [page]: 'As a member\nI want to sign in.' },
    { [page]: '[Epic](../epics/a.md)', 'docs/epics/a.md': '' },
    { [page]: '', 'docs/features/login/stories/a.md': '' },
    { [page]: '', 'docs/stories/a.md': md('feature: login') },
  ] as Record<string, string>[]) {
    assert.ok(detect(files)[page], JSON.stringify(files));
  }
});

test('lists of many stories and files that belong to a story are not cards', () => {
  assert.deepEqual(
    keys({
      'aidlc-docs/user-stories/stories.md': '# User Stories',
      'aidlc-docs/user-stories/personas.md': '# Personas',
      'aidlc-docs/user-stories/user-stories-overview.md': '',
      'stories/login.md': '',
      'stories/login-plan.md': '',
      'stories/login-review.md': '',
      'stories/release-notes.md': '',
    }),
    ['stories/login.md', 'stories/release-notes.md']
  );
});

test('folders of the tools have no cards, unless the user chose one', () => {
  const files = {
    '.specify/specs/a.feature.md': '',
    '.claude/commands/x/b.us.md': '',
    '.kiro/steering/c.us.md': '',
    '_bmad/epics/d.md': '',
    'templates/e.us.md': '',
    'docs/commands/f.us.md': '',
  };
  assert.deepEqual(keys(files), ['docs/commands/f.us.md']);
  assert.ok(keys(files, { levels: { '_bmad/epics': 'epic' } }).includes('_bmad/epics/d.md'));
});

test('very long lines do not slow down detection', () => {
  const long = [' '.repeat(100_000), '['.repeat(100_000), `# Story 1${' '.repeat(100_000)}x`].join('\n');
  const started = Date.now();
  detect({ 'stories/a.md': long, 'features/US-01-b.md': `Status${long}` });
  assert.ok(Date.now() - started < 2000);
});

// Items inside one file.

/** `level id title` and the parent's ID or title, in a stable order. */
const inside = (files: Record<string, string>) => {
  const items = detect(files);
  return Object.values(items)
    .map((item) => {
      const parent = item.parent === null ? '' : items[item.parent].id || items[item.parent].title;
      return `${item.level} ${item.id || '-'} "${item.title}"${parent ? ` < ${parent}` : ''}${item.status ? ` [${item.status}]` : ''}`;
    })
    .sort();
};

test('A8: stories as headings below their epic', () => {
  const files = { 'docs/epics/auth.md': '# Epic 1: Auth\n## Story 1.1: Login\n## Story 1.2: Logout' };
  assert.deepEqual(inside(files), ['epic 1 "Auth"', 'story 1.1 "Login" < 1', 'story 1.2 "Logout" < 1']);
  const login = detect(files)['docs/epics/auth.md#story-11-login'];
  assert.deepEqual([login.path, login.heading, login.kind], ['docs/epics/auth.md', 'story-11-login', null]);
});

test('A9: a table below "User Stories", with status and priority', () => {
  const table = '| ID | Story | Status | Priority |\n|---|---|---|---|\n| US-01 | Login | Done | High |\n| US-02 | Logout | To Do | |';
  const items = detect({ 'docs/epics/auth.md': `# Epic 1: Auth\n## User Stories\n${table}` });
  const row = items['docs/epics/auth.md#user-stories:US-01'];
  assert.deepEqual([row.title, row.status, row.priority, row.heading, row.parent], ['Login', 'Done', 'High', 'user-stories', 'docs/epics/auth.md']);
  assert.equal(Object.keys(items).length, 3);
  // Without the heading, or with a link to a story file, a row is not an item.
  assert.deepEqual(keys({ 'docs/epics/auth.md': `# Auth\n## Traceability\n${table}` }), ['docs/epics/auth.md']);
  assert.deepEqual(
    keys({ 'docs/epics/auth.md': '# Auth\n## User Stories\n| ID | Story |\n|---|---|\n| US-01 | [Login](../x/login.md) |' }),
    ['docs/epics/auth.md']
  );
});

test('A10: one backlog file with epics and stories', () => {
  const text = '# Shop\n## Epic 1: Accounts\n### Story 1.1: Sign up\n### Story 1.2: Log in\n## Epic 2: Cart\n### Story 2.1: Add item\n## Notes\n';
  assert.deepEqual(inside({ 'docs/backlog.md': text }), [
    'epic 1 "Accounts"', 'epic 2 "Cart"', 'story 1.1 "Sign up" < 1', 'story 1.2 "Log in" < 1', 'story 2.1 "Add item" < 2',
  ]);
});

const SPEC_KIT = {
  'specs/001-albums/spec.md':
    '# Feature Specification: Albums\n\n**Status**: Draft\n\n## User Scenarios\n\n### User Story 1 - Create (Priority: P1)\n\n### User Story 2 - Share (Priority: P2)\n\n### User Story 3 - Delete\n',
  'specs/001-albums/plan.md': '# Implementation Plan: Albums\n## User Story 1 - Not a story',
  'specs/001-albums/tasks.md':
    '# Tasks\n## Phase 3: User Story 1 - Create\n- [x] T001 [US1] a\n- [x] T002 [P] [US1] b\n- [x] T003 [US2] c\n- [ ] T004 [US2] d\n',
};

test('B1: Spec Kit: the spec is a feature, tasks.md gives the story statuses', () => {
  assert.deepEqual(inside(SPEC_KIT), [
    'feature 001 "Albums" [In Progress]', 'story US1 "Create" < 001 [Done]', 'story US2 "Share" < 001 [In Progress]', 'story US3 "Delete" < 001',
  ]);
  const story = detect(SPEC_KIT)['specs/001-albums/spec.md#user-story-1---create-priority-p1'];
  assert.equal(story.priority, 'P1');
});

test('B2: Kiro: requirements are stories only next to a design or a task list', () => {
  const requirements =
    '# Requirements Document\n## Requirements\n### Requirement 1: Albums\n#### Acceptance Criteria\n### Requirement 2\n### Requirement 3: Share\n';
  const tasks =
    '- [ ] 1. Albums\n- [x] 1.1 Model\n  - detail\n  - _Requirements: 1.1, 1.2_\n- [x] 1.2 Page\n  - _Requirements: 2.1_\n- [ ] 2. Other\n  - _Requirements: 2.2, 3.1_\n';
  assert.deepEqual(inside({ '.kiro/specs/albums/requirements.md': requirements, '.kiro/specs/albums/tasks.md': tasks }), [
    'feature - "albums"',
    'story 1 "Albums" < albums [Done]',
    'story 2 "Requirement 2" < albums [In Progress]',
    'story 3 "Share" < albums [To Do]',
  ]);
  assert.deepEqual(keys({ 'docs/requirements.md': requirements }), []);
});

test('B4: BMAD v6: a story file and its heading are one card', () => {
  const files = {
    '_bmad-output/planning-artifacts/epics.md': '# Shop\n## Epic 1: Accounts\n### Story 1.1: Sign up\n### Story 1.2: Log in\n',
    '_bmad-output/implementation-artifacts/1-1-sign-up.md': '# Story 1.1: Sign up\n\nStatus: review\n\n### Story 1.1 Tasks\n',
  };
  assert.deepEqual(inside(files), ['epic 1 "Accounts"', 'story 1.1 "Sign up" < 1 [review]', 'story 1.2 "Log in" < 1']);
  assert.ok(detect(files)['_bmad-output/implementation-artifacts/1-1-sign-up.md']);
});

test('B5: BMAD v4: stories of the epic file join the story files, and the whole PRD next to its parts is left out', () => {
  const files = {
    'docs/prd.md': '# PRD\n## Epic 1 Foundation\n### Story 1.1 Setup\n',
    'docs/prd/epic-1-foundation.md': '# Epic 1 Foundation\n## Story 1.1 Setup\n## Story 1.2 CI\n## Story 1.3 Docs\n',
    'docs/stories/1.1.setup.md': '# Story 1.1: Setup\n\n## Status\nDone\n',
  };
  assert.deepEqual(inside(files), [
    'epic epic-1 "Foundation"', 'story 1.1 "Setup" < epic-1 [Done]', 'story 1.2 "CI" < epic-1', 'story 1.3 "Docs" < epic-1',
  ]);
});

test('one story in two places: no merge when more than one fits', () => {
  const epic = (n: number) => `# Epic ${n}: E${n}\n## Story 1.1: Setup\n`;
  const two = { 'a/epics/x.md': epic(1), 'b/epics/y.md': epic(1), 'stories/1.1.setup.md': '# Story 1.1: Setup\nStatus: Done' };
  assert.equal(Object.keys(detect(two)).length, 5);
  // The same ID in another epic is another story.
  const other = { 'docs/epics/epic-2.md': '# Epic 2: B\n## Story 1.1: Setup', 'docs/epics/epic-1.md': '# Epic 1: A', 'docs/epics/1/stories/1.1.md': '# Story 1.1: Setup\nStatus: Done' };
  assert.equal(Object.keys(detect({ ...other, 'docs/epics/1/epic-1.md': '# Epic 1: A' })).filter((key) => key.includes('#')).length, 1);
});

test('B6: AI-DLC v1: epics and US IDs in stories.md, nothing for personas and the story map', () => {
  const files = {
    'aidlc-docs/inception/user-stories/stories.md':
      '# User Stories\n## Epic 1: Catalog\n### US-CAT-001: Add a book\n**As a** librarian, **I want** to add.\n\n**Acceptance Criteria:**\n### US-CAT-002: Change a book\n## Epic 2: Members\n### US-AUTH-001: Register\n## Story to persona map\n| Story | Persona |\n|---|---|\n| US-CAT-001 | Librarian |\n',
    'aidlc-docs/inception/user-stories/personas.md': '# Personas\n## Persona 1: Librarian\n',
    'aidlc-docs/inception/application-design/unit-of-work-story-map.md':
      '# Story map\n## User Stories\n| ID | Story |\n|---|---|\n| US-CAT-001 | Add a book |\n',
  };
  assert.deepEqual(inside(files), [
    'epic 1 "Catalog"', 'epic 2 "Members"', 'story US-AUTH-001 "Register" < 2', 'story US-CAT-001 "Add a book" < 1',
    'story US-CAT-002 "Change a book" < 1',
  ]);
});

test('B7: AI-DLC v2: the intent is an epic, and a unit is a feature', () => {
  const at = 'aidlc/spaces/default/intents/261013-shop-api/inception';
  const files: Record<string, string> = {
    [`${at}/user-stories/stories.md`]: '# User Stories\n### US1.1: Add item\nAs a clerk, I want x\n### US1.2: List items\n### US2.1: Report\n',
  };
  assert.deepEqual(inside(files), [
    'epic - "shop-api"', 'story US1.1 "Add item" < shop-api', 'story US1.2 "List items" < shop-api', 'story US2.1 "Report" < shop-api',
  ]);
  files[`${at}/application-design/unit-of-work.md`] = '# Units\n## Units\n| Unit ID | Directory |\n|---|---|\n| U1 | u1-ledger |\n| U2 | u2-web |\n';
  files[`${at}/application-design/unit-of-work-story-map.md`] =
    '# Map\n| Story | Unit | Directory |\n|---|---|---|\n| US1.1 | U1 | u1-ledger |\n| US1.2 | U1; U2 | both |\n';
  assert.deepEqual(inside(files), [
    'epic - "shop-api"', 'feature U1 "ledger" < shop-api', 'story US1.1 "Add item" < U1', 'story US1.2 "List items" < shop-api',
    'story US2.1 "Report" < shop-api',
  ]);
});

test('B14: a Ralph PRD is a feature with stories, and its checkboxes give the status', () => {
  const text = '# PRD: Priority\n## User Stories\n### US-001: Add a field\n- [ ] a\n- [ ] b\n### US-002: Show a badge\n- [x] a\n';
  assert.deepEqual(inside({ 'tasks/prd-priority.md': text }), [
    'feature - "Priority"', 'story US-001 "Add a field" < Priority [To Do]', 'story US-002 "Show a badge" < Priority [Done]',
  ]);
});

test('a label below the heading wins over checkboxes, and can name the type of work', () => {
  const items = detect({ 'docs/backlog.md': '## Story 1.1: A\n**Status:** Blocked\nType: bug\n- [x] a\n' });
  const item = items['docs/backlog.md#story-11-a'];
  assert.deepEqual([item.status, item.kind], ['Blocked', 'bug']);
});

test('equal headings give different keys and the anchor that the viewer can find', () => {
  const items = detect({ 'docs/backlog.md': '## Story 1.1: Same\n## Story 1.1: Same\n' });
  assert.deepEqual(Object.keys(items).sort(), ['docs/backlog.md#story-11-same', 'docs/backlog.md#story-11-same~2']);
  assert.deepEqual(Object.values(items).map((item) => item.heading), ['story-11-same', 'story-11-same']);
});

test('headings in code, comments, quotes and templates are not items', () => {
  const body = [
    '# Backlog', '```', '## Story 1.1: In code', '```', '<!--', '## Story 1.2: In a comment', '-->', '> ## Story 1.3: In a quote',
    '## Story 1.4: [Title]', '## Story 1.5: {{story_title}}', '## User Story 6 - [Brief Title] (Priority: P1)', '## Story: no number',
    '## Story 1.7 tasks', '## Epic {{N}}: {{title}}', '## [Story 1.8: Linked](../x.md)',
  ].join('\n');
  assert.deepEqual(keys({ 'docs/backlog.md': body }), []);
});

test('texts which only talk about stories have no cards', () => {
  const talk = '# About\n## Epic 1: Accounts\n### Story 1.1: Sign up\nIt went well.\n### Story 1.2: Log in\n';
  const clued = '### Story 1.1: A\nStatus: Done\n### Story 1.2: B\nStatus: Done\n';
  for (const path of ['docs/how-we-work.md', 'docs/architecture.md']) assert.deepEqual(keys({ [path]: talk }), [], path);
  // A file in `epics/` is a card as before, but a report there has no stories.
  assert.deepEqual(keys({ 'docs/epics/sprint-report.md': clued }), ['docs/epics/sprint-report.md']);
  assert.deepEqual(keys({ 'docs/epic-1.md': '# Epic 1\nStatus: Done', 'docs/epic-1-plan.md': clued }), ['docs/epic-1-plan.md', 'docs/epic-1.md']);
  for (const path of [
    'README.md', 'docs/epic-1-retrospective.md',
    'docs/backlog-plan.md', 'docs/stories-review.md', 'docs/writing-user-stories.md', 'docs/sprint-status.md',
    'docs/guides/stories.md', 'docs/plans/epics.md', '.claude/commands/stories.md', 'templates/backlog.md',
  ]) {
    assert.deepEqual(keys({ [path]: talk }), [], path);
    assert.deepEqual(keys({ [path]: clued }), [], path);
  }
  // Two headings that each have something below them count in any other file.
  assert.equal(keys({ 'docs/sprint.md': clued }).length, 0);
  assert.equal(keys({ 'docs/release.md': clued }).length, 2);
  assert.equal(keys({ 'docs/release.md': '### Story 1.1: A\nStatus: Done\n' }).length, 0);
});

test('a story file has no items inside it', () => {
  const text = '# Story 1.1: Login\nStatus: Done\n## Epic 1 context\n### Story 1.2: Other\nStatus: Done\n### Story 1.3: More\nStatus: Done\n';
  assert.deepEqual(keys({ 'docs/stories/1.1.login.md': text }), ['docs/stories/1.1.login.md']);
  assert.deepEqual(keys({ 'docs/login.md': text }), ['docs/login.md']);
});

test('a feature file in features/ with stories inside is a card', () => {
  const files = { 'docs/features/checkout.md': '# Checkout\n## Story 1.1: Pay\n' };
  assert.deepEqual(keys(files), ['docs/features/checkout.md', 'docs/features/checkout.md#story-11-pay']);
});

test('a picked folder keeps the items inside its files', () => {
  const files = { 'a/epics/x.md': '# Epic 1: X\n## Story 1.1: A', 'b/epics/y.md': '# Epic 2: Y\n## Story 2.1: B' };
  assert.deepEqual(keys(files, { roots: ['a'] }), ['a/epics/x.md', 'a/epics/x.md#story-11-a']);
});

test('a file name with "#" is not cut', () => {
  const items = detect({ 'docs/c#/epics/x.md': '# Epic 1: X\n## Story 1.1: A' });
  assert.equal(items['docs/c#/epics/x.md#story-11-a'].path, 'docs/c#/epics/x.md');
});

test('very long headings and many headings stay fast', () => {
  const long = [`## Story 1.1: ${'a'.repeat(100_000)}`, `## US-1 ${' '.repeat(100_000)}`, `## Requirement ${'1.'.repeat(50_000)}`].join('\n');
  const many = Array.from({ length: 3000 }, (_, i) => `## Story 1.${i}: T`).join('\n');
  const started = Date.now();
  detect({ 'docs/backlog.md': long, 'docs/stories.md': many });
  assert.ok(Date.now() - started < 2000);
});

test('the text below each heading, for the visuals of one item', () => {
  const text = '# T\n## Story 1.1: A\nfirst\n### Sub\n```\n## not a heading\n```\n## Story 1.2: B\nsecond\n## Story 1.2: B\nthird\n';
  const sections = headingSections(text);
  assert.ok(sections.get('story-11-a')!.includes('first') && sections.get('story-11-a')!.includes('not a heading'));
  assert.equal(sections.get('story-11-a')!.includes('second'), false);
  assert.equal(sections.get('story-12-b'), '## Story 1.2: B\nsecond');
});
