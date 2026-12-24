/** One test for each layout that the board must find, and one for each rule where it must find nothing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { columnOf, detectSpecs, type SpecFolderSetup, type SpecItem } from '../src/specBoard.ts';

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
