import test from 'node:test';
import assert from 'node:assert/strict';
import { columnOf, commonFolder, detectSpecs, mergeStatuses, openDependencies, statusRows, type SpecFolderSetup, type SpecItem, type StatusSetup } from '../src/specBoard.ts';

/** `front` holds the YAML lines, without the `---` markers. */
const md = (front: string, body = ''): string => `${front ? `---\n${front}\n---\n` : ''}${body}`;

function detect(files: Record<string, string>, setup?: SpecFolderSetup): Record<string, SpecItem> {
  const items = detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })), setup);
  return Object.fromEntries(items.map((item) => [item.key, item]));
}
const levelsOf = (files: Record<string, string>, setup?: SpecFolderSetup) =>
  Object.fromEntries(Object.values(detect(files, setup)).map((item) => [item.key, item.level]));
const parentOf = (files: Record<string, string>, key: string, setup?: SpecFolderSetup) => {
  const item = detect(files, setup)[key];
  assert.ok(item, `${key} was not detected`);
  return [item.parent, item.parentReason];
};

test('the type field sets the level, in any letter case and with a "Requirement" prefix', () => {
  assert.deepEqual(
    levelsOf({
      'a.md': md('type: initiative'),
      'b.md': md('type: Requirement Epic'),
      'c.md': md('type: FEATURE'),
      'd.md': md('type: user-story'),
      'e.md': md('type: Requirement Story'),
      'f.md': md('type: story/progress'),
      'g.md': md('type: guide'),
      'h.md': '# Epic story',
    }),
    { 'a.md': 'initiative', 'b.md': 'epic', 'c.md': 'feature', 'd.md': 'story', 'e.md': 'story' }
  );
});

const STORY = '# Look up an order\n\nAs a clerk, I want to look up an order, so that I can pay it.\n';
const CRITERIA = '\n## Acceptance Criteria\n\n- It works\n';

test('a type that ends in "story" or "epic" sets the level', () => {
  assert.deepEqual(
    levelsOf({
      'a.md': md('type: Technical User Story'),
      'b.md': md('type: Data Story'),
      'c.md': md('type: Business Epic'),
      'd.md': md('type: Technical Specification'),
      'e.md': md('type: User Story Map'),
    }),
    { 'a.md': 'story', 'b.md': 'story', 'c.md': 'epic' }
  );
});

test('the file name ending also counts next to an unknown type', () => {
  assert.deepEqual(
    levelsOf({
      'a.us.md': md('type: Requirement'), 'b.epic.md': md('type: Requirement'), 'c.story.md': '', 'd.user-story.md': '',
      'e.gui.md': md('type: Requirement'),
    }),
    { 'a.us.md': 'story', 'b.epic.md': 'epic', 'c.story.md': 'story', 'd.user-story.md': 'story' }
  );
});

test('an ID counts with any separator, and an epic folder is its second clue', () => {
  assert.deepEqual(
    levelsOf({
      'a/US001-look.md': STORY,
      'b/us_002.md': STORY,
      'c/look.md': STORY.replace('# ', '# US-003: '),
      'out/epic-01-pay/epic.md': '# Payments',
      'out/epic-01-pay/us-001-look/us-001-look.md': '# Look',
      'out/epic-02-ship/epic-02-ship.md': '# Shipping',
      'd/us-004-look.md': '# Look',
      'd2/epic-05-pay.md': '# Pay',
    }),
    {
      'a/US001-look.md': 'story', 'b/us_002.md': 'story', 'c/look.md': 'story', 'out/epic-01-pay/epic.md': 'epic',
      'out/epic-01-pay/us-001-look/us-001-look.md': 'story', 'out/epic-02-ship/epic-02-ship.md': 'epic',
    }
  );
});

test('a level word at the start or end of a name counts with a second clue', () => {
  assert.deepEqual(
    levelsOf({
      'a/pay-us.md': STORY, 'a/us-pay.md': `# Pay${CRITERIA}`, 'a/pay_us.md': STORY, 'a/us_pay.md': md('type: Requirement', STORY),
      'a/pay-story.md': STORY, 'a/[US] pay.md': STORY,
      'b/pay-user-story.md': '# Pay', 'b/user_story_pay.md': '# Pay', 'b/pay (user story).md': '# Pay',
      'c/pay-epic.md': '# Pay\n\nStatus: Draft\n', 'c/epic_ship.md': md('status: draft'),
      'd/epic-pay/epic.md': '# Pay', 'd/epic-pay/us-look.md': '# Look',
    }),
    {
      'a/pay-us.md': 'story', 'a/us-pay.md': 'story', 'a/pay_us.md': 'story', 'a/us_pay.md': 'story',
      'a/pay-story.md': 'story', 'a/[US] pay.md': 'story',
      'b/pay-user-story.md': 'story', 'b/user_story_pay.md': 'story', 'b/pay (user story).md': 'story',
      'c/pay-epic.md': 'epic', 'c/epic_ship.md': 'epic',
      'd/epic-pay/epic.md': 'epic', 'd/epic-pay/us-look.md': 'story',
    }
  );
  assert.deepEqual(
    levelsOf({
      'about-us.md': md('status: published', '# About us'), 'us-market.md': '# US market', 'success-story.md': md('status: published'),
      'virus.md': STORY, 'epic-pay.md': '# Pay', 'epic-design-rules.md': md('type: Architecture\nstatus: draft'),
      'user-story-guide.md': '# Guide', 'user-story-template.md': STORY + CRITERIA,
    }),
    {}
  );
});

test('features follow the same rules', () => {
  assert.deepEqual(
    levelsOf({
      'a.md': md('type: Business Feature'), 'b.feature.md': md('type: Requirement'),
      'c/feature_01.md': STORY, 'd/find.md': '# Feature: Find\n\nStatus: Draft\n',
      'e/pay-feature.md': `# Pay${CRITERIA}`, 'e/feature_ship.md': STORY,
      'out/epic-01-pay/feature-refund.md': '# Refund',
      'out/feature-02-find/feature-02-find.md': '# Find', 'out/feature-02-find/us-look.md': '# Look',
      'out/feature-sort/feature.md': '# Sort',
    }),
    {
      'a.md': 'feature', 'b.feature.md': 'feature', 'c/feature_01.md': 'feature', 'd/find.md': 'feature',
      'e/pay-feature.md': 'feature', 'e/feature_ship.md': 'feature', 'out/epic-01-pay/feature-refund.md': 'feature',
      'out/feature-02-find/feature-02-find.md': 'feature', 'out/feature-02-find/us-look.md': 'story',
      'out/feature-sort/feature.md': 'feature',
    }
  );
  assert.deepEqual(
    levelsOf({
      'feature-flags.md': md('status: published', '# Feature flags'), 'feature-flags/feature-flags.md': '# Feature flags',
      'x/find.md': '# Feature: Find\n\nSome text.\n', 'x/feature-comparison.md': md('type: Guide\nstatus: draft'),
      // Next to bugs, a feature is a kind of work.
      'work/a.md': md('type: bug'), 'work/b.md': md('type: New Feature'), 's/s.md': md('type: story'),
    }),
    { 'work/a.md': 'story', 's/s.md': 'story' }
  );
});

test('the text shows a story or an epic without a type, ID or name ending', () => {
  assert.deepEqual(
    levelsOf({
      'docs/look.md': STORY + CRITERIA,
      'docs/typed.md': md('type: Requirement', STORY + CRITERIA),
      'out/pay/pay.epic.md': '# Pay',
      'out/pay/001-look.md': STORY,
      'docs/pay.md': '# Epic: Payments\n\nStatus: Draft\n',
    }),
    { 'docs/look.md': 'story', 'docs/typed.md': 'story', 'out/pay/pay.epic.md': 'epic', 'out/pay/001-look.md': 'story', 'docs/pay.md': 'epic' }
  );
});

test('a text that quotes stories is not a story', () => {
  assert.deepEqual(
    levelsOf({
      'docs/look.md': STORY,
      'docs/many.md': `${STORY}\nAs a buyer, I want to pay, so that I get it.\n${CRITERIA}`,
      'docs/pay.gui.md': STORY + CRITERIA,
      'docs/writing-guide.md': STORY + CRITERIA,
      'docs/examples/look.md': STORY + CRITERIA,
      'docs/prd.md': STORY + CRITERIA,
      'docs/epic.md': '# Epic: Payments\n\nSome text.\n',
      'docs/progress.md': md('type: story/progress', STORY + CRITERIA),
    }),
    {}
  );
});

test('the file name ending sets the level when there is no type', () => {
  assert.deepEqual(
    levelsOf({ 'x/a.initiative.md': '', 'x/b.epic.md': '', 'x/c.feature.md': '', 'x/d.us.md': '', 'x/e.gui.md': '', 'x/us.md': '' }),
    { 'x/a.initiative.md': 'initiative', 'x/b.epic.md': 'epic', 'x/c.feature.md': 'feature', 'x/d.us.md': 'story' }
  );
});

test('the folder name sets the level for direct files and for the main file of an item folder', () => {
  assert.deepEqual(
    levelsOf({
      'specs/epics/one.md': '',
      'specs/epics/index.md': '',
      'specs/epics/README.md': '',
      'specs/User_Stories/published/10-a/10-a.md': '',
      'specs/User_Stories/published/10-a/dev-plan.md': '',
      'specs/User_Stories/published/10-a/10-progress.md': md('type: story/progress'),
      'specs/user-stories/notes.md': md('type: guide'),
      'specs/other/one.md': '',
    }),
    { 'specs/epics/one.md': 'epic', 'specs/User_Stories/published/10-a/10-a.md': 'story' }
  );
});

test('templates and texts about epics are not cards', () => {
  assert.deepEqual(
    levelsOf({
      'assets/epic-template.md': md('type: epic'),
      'epics/template.md': '',
      'rules/epic/standards.md': '',
      'rules/user-story/priority.md': '',
      'epics/template-editor.md': '',
    }),
    { 'epics/template-editor.md': 'epic' }
  );
});

test('a file inside an epic folder is not an epic only because "epics" is above it', () => {
  assert.deepEqual(levelsOf({ 'epics/pay/pay.md': '', 'epics/pay/001-card/001-card.md': '', 'epics/pay/002-cash/002-cash.us.md': '' }), {
    'epics/pay/pay.md': 'epic',
    'epics/pay/002-cash/002-cash.us.md': 'story',
  });
});

test('the folder setup wins over the detected level, and can ignore a folder', () => {
  const files = { 'work/a.md': md('type: epic'), 'work/b.md': '', 'work/c.md': md('type: story/progress'), 'old/d.us.md': '' };
  assert.deepEqual(levelsOf(files, { levels: { work: 'feature', old: 'ignore' } }), { 'work/a.md': 'feature', 'work/b.md': 'feature' });
});

test('folder names that match JavaScript built-ins do nothing special', () => {
  assert.deepEqual(levelsOf({ 'constructor/a.md': '', 'toString/b.us.md': '' }, { levels: {}, parents: {} }), { 'toString/b.us.md': 'story' });
});

test('a folder inside "features" is a feature even without its own file', () => {
  const files = {
    'pay/pay.epic.md': md('title: Payments'),
    'pay/features/ft-01-cards/001.us.md': '',
    'pay/features/ft-02-cash/ft-02-cash.md': md('title: Cash'),
    'pay/features/ft-02-cash/002.us.md': '',
    'pay/features/ft-03-notes/readme.md': '',
  };
  const items = detect(files);
  const folder = items['pay/features/ft-01-cards'];
  assert.deepEqual([folder.level, folder.path, folder.title, folder.parent], ['feature', null, 'ft-01-cards', 'pay/pay.epic.md']);
  assert.equal(items['pay/features/ft-01-cards/001.us.md'].parent, 'pay/features/ft-01-cards');
  assert.equal(items['pay/features/ft-02-cash/002.us.md'].parent, 'pay/features/ft-02-cash/ft-02-cash.md');
  assert.equal(items['pay/features/ft-02-cash'], undefined, 'a feature with its own file is not listed twice');
  assert.equal(items['pay/features/ft-03-notes'], undefined, 'a folder without stories is not a feature');
});

test('a grouping folder between "features" and the features is not a feature', () => {
  const items = detect({ 'features/published/ft-1/ft-1.md': '', 'features/published/ft-1/001.us.md': '' });
  assert.deepEqual(Object.keys(items), ['features/published/ft-1/ft-1.md', 'features/published/ft-1/001.us.md']);
});

test('all four levels nest', () => {
  const files = {
    'p/initiatives/grow.md': md('id: IN-1'),
    'p/epics/pay.md': md('id: EP-1\ninitiative-id: IN-1'),
    'p/features/card.md': md('id: FT-1\nepic-id: EP-1'),
    'p/stories/add.md': md('id: 1\nfeature-id: FT-1\nepic-id: EP-1'),
  };
  const items = detect(files);
  assert.equal(items['p/stories/add.md'].parent, 'p/features/card.md');
  assert.equal(items['p/stories/add.md'].conflict, null, 'the epic of the feature is not a conflict');
  assert.equal(items['p/features/card.md'].parent, 'p/epics/pay.md');
  assert.equal(items['p/epics/pay.md'].parent, 'p/initiatives/grow.md');
  assert.equal(items['p/initiatives/grow.md'].parent, null);
});

test('a parent field can be under metadata, and can hold an ID, a path or a link', () => {
  const epic = { 'epics/pay.md': md('id: EP-1') };
  for (const field of [
    'metadata:\n  # The epic\n  epic-id: ep-1 # main epic',
    'epic-id: "EP-1"',
    'parent: ../epics/pay.md',
    'parent: "[Pay](../epics/pay.md)"',
  ]) {
    assert.deepEqual(parentOf({ ...epic, 'stories/a.md': md(field) }, 'stories/a.md'), ['epics/pay.md', 'field'], field);
  }
  assert.deepEqual(parentOf({ ...epic, 'stories/a.md': md('epic-id: TBD') }, 'stories/a.md'), [null, null]);
});

test('a "Parent epic" label picks one epic when the story links to several', () => {
  const files = {
    'epics/a.md': '', 'epics/b.md': '', 'epics/c.md': '',
    'stories/x.md': '| [a](../epics/a.md) | Related |\n| [b](../epics/b.md) | Parent epic |\n| [c](../epics/c.md) | Related |',
  };
  assert.deepEqual(parentOf(files, 'stories/x.md'), ['epics/b.md', 'label']);
  assert.deepEqual(
    parentOf({ ...files, 'stories/x.md': 'See [a](../epics/a.md) and [b](../epics/b.md).' }, 'stories/x.md'),
    [null, null],
    'two plain links do not give an answer'
  );
  assert.deepEqual(
    parentOf({ ...files, 'stories/x.md': 'Parent initiative of [a](../epics/a.md)\n[b](../epics/b.md)' }, 'stories/x.md'),
    [null, null],
    'the label must name the level of the linked file'
  );
  assert.deepEqual(
    parentOf({ ...files, 'stories/x.md': 'Parent screen: [a](../epics/a.md), [b](../epics/b.md)' }, 'stories/x.md'),
    [null, null],
    'the word "epics" in a link target is not a label'
  );
});

test('an epic names its stories only under a "User Stories" heading', () => {
  const story = { 'stories/x.md': '' };
  const link = '- [x](../stories/x.md)';
  assert.deepEqual(parentOf({ ...story, 'epics/a.md': `## User Stories\n\n### Phase 1\n${link}` }, 'stories/x.md'), ['epics/a.md', 'label']);
  assert.deepEqual(parentOf({ ...story, 'epics/a.md': `## User Stories\nNone.\n\n## Open Questions\n${link}` }, 'stories/x.md'), [null, null]);
});

test('one plain link up to an epic is enough, but code, comments and plain text do not count', () => {
  const epics = { 'epics/a.md': md('id: EP-1'), 'epics/b.md': '' };
  assert.deepEqual(parentOf({ ...epics, 'stories/x.md': 'See [a](../epics/a.md#scope).' }, 'stories/x.md'), ['epics/a.md', 'link']);
  for (const body of ['`[a](../epics/a.md)`', '```\n[a](../epics/a.md)\n```', '<!-- [a](../epics/a.md) -->', 'Part of EP-1.']) {
    assert.deepEqual(parentOf({ ...epics, 'stories/x.md': body }, 'stories/x.md'), [null, null], body);
  }
});

test('nested folders give the parent without any link', () => {
  const files = { 'out/pay/pay.epic.md': '', 'out/pay/001-card/001-card.us.md': '', 'out/ship/ship.epic.md': '', 'out/ship/001-box/001-box.us.md': '' };
  assert.deepEqual(parentOf(files, 'out/pay/001-card/001-card.us.md'), ['out/pay/pay.epic.md', 'folder']);
  assert.deepEqual(parentOf(files, 'out/ship/001-box/001-box.us.md'), ['out/ship/ship.epic.md', 'folder']);
});

test('the epic field matches one epic title, and never guesses between two', () => {
  const files = { 'epics/a.md': '# `Card Payments`', 'epics/b.md': md('title: Refunds'), 'stories/x.md': md('epic: "card payments"') };
  assert.deepEqual(parentOf(files, 'stories/x.md'), ['epics/a.md', 'title']);
  assert.deepEqual(parentOf({ ...files, 'epics/c.md': md('title: Card Payments') }, 'stories/x.md'), [null, null]);
});

test('a feature folder makes an epic field more exact', () => {
  const files = { 'pay/pay.epic.md': md('id: EP-1'), 'pay/features/cards/cards.md': '', 'pay/features/cards/x.us.md': md('epic-id: EP-1') };
  const story = detect(files)['pay/features/cards/x.us.md'];
  assert.deepEqual([story.parent, story.parentReason, story.conflict], ['pay/features/cards/cards.md', 'folder', null]);
});

test('clues that disagree keep the stronger one and report the other', () => {
  const files = {
    'epics/a.md': md('id: EP-1'), 'epics/b.md': md('id: EP-2'),
    'stories/x.md': md('epic-id: EP-1', 'Parent epic: [b](../epics/b.md)'),
  };
  const story = detect(files)['stories/x.md'];
  assert.deepEqual([story.parent, story.parentReason], ['epics/a.md', 'field']);
  assert.deepEqual(story.conflict, { parent: 'epics/b.md', reason: 'label' });
  const chosen = detect(files, { parents: { stories: 'epics/b.md' } })['stories/x.md'];
  assert.deepEqual([chosen.parent, chosen.parentReason, chosen.conflict], ['epics/b.md', 'setup', null]);
});

test('a parent in the setup that no longer exists is skipped', () => {
  const files = { 'epics/a.md': md('id: EP-1'), 'stories/x.md': md('epic-id: EP-1') };
  assert.deepEqual(parentOf(files, 'stories/x.md', { parents: { stories: 'epics/gone.md' } }), ['epics/a.md', 'field']);
});

test('items with the same ID stay separate, and fields use the nearest one', () => {
  const files = {
    'out/pay/pay.epic.md': md('id: EP'), 'out/ship/ship.epic.md': md('id: EP'),
    'out/pay/001-a/001-a.us.md': md('id: 001\nepic-id: EP'),
    'out/pay/002-b/002-b.us.md': md('id: 002\ndepends-on: 001'),
    'out/ship/001-c/001-c.us.md': md('id: 001'),
    'far/x.us.md': md('epic-id: EP\ndepends-on: [001]'),
  };
  const items = detect(files);
  assert.equal(Object.keys(items).length, 6);
  assert.equal(items['out/pay/001-a/001-a.us.md'].parent, 'out/pay/pay.epic.md');
  assert.deepEqual(items['out/pay/002-b/002-b.us.md'].dependsOn, ['out/pay/001-a/001-a.us.md']);
  assert.deepEqual([items['far/x.us.md'].parent, items['far/x.us.md'].dependsOn], [null, []], 'equally near files give no answer');
});

test('dependencies come from both fields, without repeats, unknown IDs or the item itself', () => {
  const front = 'id: 3\ndepends-on:\n  - 1\n  - 9\n  - 3\nblocked-by: "1, 2"';
  const files = { 'stories/1.md': md('id: 1'), 'stories/2.md': md('id: 2'), 'stories/3.md': md(front, 'Also see RAID item 1.') };
  assert.deepEqual(detect(files)['stories/3.md'].dependsOn, ['stories/1.md', 'stories/2.md']);
});

test('a dependency blocks only work that has started', () => {
  const state = (status: string, other: string) => {
    const items = detectSpecs([
      { path: 'stories/1.md', text: md(`id: 1\nstatus: ${status}\ndepends-on: [2]`) },
      { path: 'stories/2.md', text: md(`id: 2\nstatus: ${other}`) },
    ]);
    return openDependencies(items[0], new Map(items.map((item) => [item.key, item])));
  };
  assert.deepEqual(state('In Progress', 'To Do'), { kind: 'blocked', keys: ['stories/2.md'] });
  assert.deepEqual(state('To Do', 'In Progress'), { kind: 'waiting', keys: ['stories/2.md'] });
  assert.deepEqual(state('Parked', 'To Do'), { kind: 'waiting', keys: ['stories/2.md'] });
  assert.equal(state('In Progress', 'Resolved'), null);
  assert.equal(state('Resolved', 'To Do'), null);
});

test('ID and title come from the front matter, then from the file', () => {
  const items = detect({
    'stories/a.md': md('id: 7 # number\ntitle: "Rule # 5: pay"\nstatus: To Do\nmetadata:\n  priority: High'),
    'stories/001-sign-in/001-sign-in.md': '# `001` - `Sign in`',
    'epics/ep-02-pay.md': '',
  });
  const pick = ({ id, title, status, priority }: SpecItem) => [id, title, status, priority];
  assert.deepEqual(pick(items['stories/a.md']), ['7', 'Rule # 5: pay', 'To Do', 'High']);
  assert.deepEqual(pick(items['stories/001-sign-in/001-sign-in.md']), ['001', 'Sign in', '', '']);
  assert.deepEqual(pick(items['epics/ep-02-pay.md']), ['ep-02', 'ep-02-pay', '', '']);
});

test('delivery stages come only from the progress file in the story folder', () => {
  const progress = md('type: story/progress', '| Stages | Status | Updated |\n|---|---|---|\n| BA | Published | x |\n| Dev | Initiated | x |\n| Test | | x |\n\n| Stage | Note |\n|---|---|\n| Test | Drafted |');
  const items = detect({ 'user-stories/1-a/1-a.md': '', 'user-stories/1-a/1-progress.md': progress, 'user-stories/2-b/2-b.md': md('status: In Progress') });
  assert.deepEqual(items['user-stories/1-a/1-a.md'].stages, [
    { name: 'BA', value: 'Published', state: 'done' },
    { name: 'Dev', value: 'Initiated', state: 'doing' },
    { name: 'Test', value: '', state: 'none' },
  ]);
  assert.equal(items['user-stories/2-b/2-b.md'].stages, null);
});

test('stories that share a folder each get their own progress file', () => {
  const progress = (dev: string) => md('type: story/progress', `| Stages | Status |\n|---|---|\n| Dev | ${dev} |`);
  const items = detect({
    'stories/1-a.md': '', 'stories/10-b.md': '', 'stories/1-progress.md': progress('Completed'), 'stories/10-progress.md': progress('Initiated'),
  });
  assert.equal(items['stories/1-a.md'].stages?.[1].state, 'done');
  assert.equal(items['stories/10-b.md'].stages?.[1].state, 'doing');
});

test('the chosen folder also brings in children from other folders', () => {
  const files = {
    'specs/epics/a.md': md('id: EP-1\ninitiative-id: IN-1'), 'plan/initiatives/i.md': md('id: IN-1'),
    'specs/stories/x.md': md('epic-id: EP-1'), 'specs/stories/y.md': '',
  };
  const items = detect(files, { roots: ['specs/epics'] });
  assert.deepEqual(Object.keys(items), ['specs/epics/a.md', 'specs/stories/x.md']);
  assert.equal(items['specs/epics/a.md'].parent, null, 'a parent that is not shown is not named');
});

test('commonFolder returns the deepest folder that holds every item', () => {
  const folder = (...paths: string[]) => commonFolder(detectSpecs(paths.map((path) => ({ path, text: '' }))));
  assert.equal(folder('a/specs/epics/x.md', 'a/specs/stories/y.md'), 'a/specs');
  assert.equal(folder('a/epics/x.md', 'ab/epics/y.md'), '');
  assert.equal(folder(), '');
});

test('statuses go to three columns, an empty one is open, and unknown ones are uncategorized', () => {
  assert.equal(columnOf('To Do'), 'open');
  assert.equal(columnOf('signed_off'), 'open');
  assert.equal(columnOf('IN-PROGRESS'), 'progress');
  assert.equal(columnOf('Won’t do'), 'closed');
  assert.deepEqual([columnOf(''), columnOf(' ')], ['open', 'open']);
  assert.deepEqual([columnOf('Parked'), columnOf('constructor')], [null, null]);
});

test('a saved grouping moves only the statuses that the user moved', () => {
  const setup = { parked: 'progress', todo: null } as const;
  assert.deepEqual([columnOf('Parked', setup), columnOf('To Do', setup), columnOf('Resolved', setup)], ['progress', null, 'closed']);
});

test('files that are empty, broken or not Markdown do not stop the scan', () => {
  assert.deepEqual(levelsOf({ 'epics/a.md': '---\ntype: epic\nno end', 'epics/b.md': '\uFEFF---\r\ntype: epic\r\n---\r\n', 'epics/c.png': 'x', 'epics/d.md': '' }), {
    'epics/a.md': 'epic', 'epics/b.md': 'epic', 'epics/d.md': 'epic',
  });
});

const withStatus = (...statuses: string[]): SpecItem[] => statuses.map((status) => ({ status }) as SpecItem);

test('the status list joins spellings, counts items and shows the saved column', () => {
  const rows = statusRows(withStatus('to-do', '✅ To Do (2026-01-01)', 'To Do', 'Step 10', 'step 9', '', '  ', 'QA'), { qa: null });
  assert.deepEqual(rows, [
    { key: 'qa', label: 'QA', count: 1, column: null, fallback: 'progress' },
    { key: 'step9', label: 'step 9', count: 1, column: null, fallback: null },
    { key: 'step10', label: 'Step 10', count: 1, column: null, fallback: null },
    { key: 'todo', label: 'To Do', count: 3, column: 'open', fallback: 'open' },
  ]);
  // On a tie, the first spelling stays.
  assert.equal(statusRows(withStatus('to-do', 'To Do'))[0].label, 'to-do');
  assert.equal(statusRows(withStatus('✅'))[0].label, '✅');
});

test('only choices that differ from the default are saved', () => {
  const saved: StatusSetup = { gone: 'closed', qa: null, done: 'open' };
  assert.deepEqual(mergeStatuses(saved, { done: 'closed', todo: 'open', odd: null, merged: 'closed' }), {
    gone: 'closed', qa: null, merged: 'closed',
  });
  assert.deepEqual(mergeStatuses(undefined, { done: null }), { done: null });
  assert.deepEqual(mergeStatuses(saved, {}, true), {});
  assert.deepEqual(mergeStatuses(saved, { qa: 'closed' }, true), { qa: 'closed' });
});

test('wrong saved values are ignored', () => {
  const wrong = { done: 'finished', qa: 7, blocked: undefined } as unknown as StatusSetup;
  assert.deepEqual([columnOf('Done', wrong), columnOf('QA', wrong), columnOf('Blocked', wrong)], ['closed', 'progress', 'progress']);
  assert.deepEqual(mergeStatuses(wrong, {}), {});
  assert.equal(columnOf('constructor'), null);
  for (const corrupt of [null, 'x', 3, ['open']] as unknown as StatusSetup[]) {
    assert.equal(columnOf('Done', corrupt), 'closed');
    assert.equal(statusRows(withStatus('Done'), corrupt)[0].column, 'closed');
    assert.deepEqual(mergeStatuses(corrupt, corrupt), {});
  }
});
