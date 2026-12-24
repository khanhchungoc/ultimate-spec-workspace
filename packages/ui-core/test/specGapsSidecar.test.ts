import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, type SpecItem } from '../src/specBoard.ts';
import { createSpecSource } from '../src/specSource.ts';
import { isSpecInput } from '../src/specSidecars.ts';

const fm = (yaml: string): string => `---\n${yaml}\n---\n# x\n`;
const toFiles = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, text }));
/** `level title | status | parent title` for each item, sorted. */
const show = (items: SpecItem[]): string[] => {
  const titles = new Map(items.map((item) => [item.key, item.title]));
  return items.map((item) => `${item.level} ${item.title} | ${item.status} | ${titles.get(item.parent ?? '') ?? '-'}`).sort();
};
const run = (files: Record<string, string>): string[] => show(detectSpecs(toFiles(files)));

const INTENTS = 'aidlc/spaces/default/intents';
const stories = '# User Stories\n\n## US1.1: Search rooms\n\nAs a user, I want to search.\n';

describe('AI-DLC (W11, W12, M8)', () => {
  it('gives no card for diaries and put-aside copies', () => {
    const diary = '# Notes\n## Story 1: chose a way\n- **Status:** Done\n';
    const files = {
      [`${INTENTS}/261001-rooms/inception/user-stories/stories.md`]: stories,
      [`${INTENTS}/261001-rooms/inception/user-stories/memory.md`]: diary,
      [`${INTENTS}/261001-rooms/inception/user-stories/archive/stories.md`]: stories,
      'aidlc-docs/archive/stories.md': stories,
      'aidlc-docs/construction/memory.md': diary,
    };
    assert.deepEqual(run(files), ['epic rooms |  | -', 'story Search rooms |  | rooms']);
  });

  it('closes a complete or archived intent with its stories', () => {
    const files = {
      [`${INTENTS}/261001-done-work/inception/user-stories/stories.md`]: stories,
      [`${INTENTS}/261002-old-work/aidlc-state.md`]: '# State\n',
      [`${INTENTS}/261003-new-work/aidlc-state.md`]: '# State\n',
      [`${INTENTS}/intents.json`]: JSON.stringify([
        { dirName: '261001-done-work', status: 'complete' },
        { dirName: '261002-old-work', status: 'archived' },
        { dirName: '261003-new-work', status: 'in-flight' },
        null,
      ]),
    };
    assert.deepEqual(run(files), [
      'epic done-work | Complete | -',
      'epic new-work |  | -',
      'epic old-work | Archived | -',
      'story Search rooms | Complete | done-work',
    ]);
  });

  it('tolerates a broken intents.json', () => {
    for (const text of ['{', '{}', 'null', '[1,"a"]']) {
      assert.deepEqual(run({ [`${INTENTS}/261001-fix/aidlc-state.md`]: '# State\n', [`${INTENTS}/intents.json`]: text }), ['epic fix |  | -']);
    }
  });

  it('gives an epic for an intent without stories', () => {
    assert.deepEqual(run({ [`${INTENTS}/261004-fix-login/aidlc-state.md`]: '# State\n' }), ['epic fix-login |  | -']);
    assert.deepEqual(run({ 'aidlc-docs/aidlc-state.md': '# State\n' }), []);
  });
});

const task = (id: string, title: string, more = ''): string => fm(`id: ${id}\ntitle: ${title}\nstatus: To Do${more}`);
const backlog = (dir: string): Record<string, string> => ({
  [`${dir}/tasks/task-1 - Parent.md`]: task('TASK-1', 'Parent'),
  [`${dir}/tasks/task-1.1 - Child.md`]: task('TASK-1.1', 'Child'),
});
const TREE = ['feature Parent | To Do | -', 'story Child | To Do | Parent'];

describe('Backlog.md (W13, M13)', () => {
  it('reads .backlog like backlog', () => {
    assert.deepEqual(run(backlog('.backlog')), TREE);
    assert.deepEqual(run(backlog('apps/web/.backlog')), TREE);
  });

  it('reads the folder that backlog.config.yml names', () => {
    for (const value of ['"project-mgmt"', './project-mgmt/', 'project-mgmt']) {
      const config = `project_name: "x"\r\nbacklog_directory: ${value}\r\n`;
      assert.deepEqual(run({ 'backlog.config.yml': config, ...backlog('project-mgmt') }), TREE, value);
    }
    assert.deepEqual(run({ 'pkg/backlog.config.yml': 'backlog_directory: work/items\n', ...backlog('pkg/work/items') }), TREE);
  });

  it('ignores a folder outside the project', () => {
    for (const value of ['../project-mgmt', '/project-mgmt', 'C:/project-mgmt', '']) {
      const items = run({ 'backlog.config.yml': `backlog_directory: ${value}\n`, ...backlog('project-mgmt') });
      assert.notDeepEqual(items, TREE, value);
    }
  });

  it('shows finished tasks of version 1, and no cancelled ones', () => {
    const files = {
      'backlog/archive/tasks/task-1 - Old-done.md': fm('id: TASK-1\ntitle: Old done\nstatus: Done'),
      'backlog/archive/tasks/task-2 - Cancelled.md': task('TASK-2', 'Cancelled'),
      'backlog/tasks/task-3 - Open.md': task('TASK-3', 'Open'),
    };
    assert.deepEqual(run(files), ['story Old done | Done | -', 'story Open | To Do | -']);
  });
});

const prd = (...titles: string[]): string =>
  `# PRD: Priority\n\n## User Stories\n\n${titles.map((title, i) => `### US-00${i + 1}: ${title}\n\n**Acceptance Criteria:**\n- [ ] a\n`).join('\n')}`;
const passes = (...list: [string, boolean, string?][]): string =>
  JSON.stringify({ userStories: list.map(([id, done, title]) => ({ id, passes: done, title })) });
const statuses = (files: Record<string, string>): string[] =>
  detectSpecs(toFiles(files)).filter((item) => item.level === 'story').map((item) => `${item.title} | ${item.status}`).sort();

describe('Ralph (M18)', () => {
  it('marks a passed story as Done', () => {
    for (const at of ['prd.json', 'scripts/ralph/prd.json']) {
      const files = { 'tasks/prd-priority.md': prd('Add field', 'Show badge'), [at]: passes(['US-001', true], ['US-002', false]) };
      assert.deepEqual(statuses(files), ['Add field | Done', 'Show badge | To Do'], at);
    }
  });

  it('uses the title when two PRDs have the same ID', () => {
    const files = { 'tasks/prd-a.md': prd('Add field'), 'tasks/prd-b.md': prd('Add filter'), 'prd.json': passes(['US-001', true, 'Add filter']) };
    assert.deepEqual(statuses(files), ['Add field | To Do', 'Add filter | Done']);
    assert.deepEqual(statuses({ ...files, 'prd.json': passes(['US-001', true]) }), ['Add field | To Do', 'Add filter | To Do']);
  });

  it('tolerates a broken prd.json', () => {
    for (const text of ['{', 'null', '{}', '{"userStories":{}}', '{"userStories":[null]}']) {
      assert.deepEqual(statuses({ 'tasks/prd-a.md': prd('Add field'), 'prd.json': text }), ['Add field | To Do']);
    }
  });
});

describe('sidecar files', () => {
  it('are a short list', () => {
    for (const path of ['a.md', 'x/intents/intents.json', 'backlog.config.yml', 'a/prd.json', 'a/tickets/tickets.toml']) {
      assert.ok(isSpecInput(path), path);
    }
    for (const path of ['package.json', 'x/intents.json', 'config.yml', 'my-prd.json', 'a.toml']) assert.ok(!isSpecInput(path), path);
  });

  it('are read, but are no Markdown file of the source', async () => {
    const files: Record<string, string> = { 'tasks/prd-a.md': prd('Add field'), 'prd.json': passes(['US-001', false]) };
    const source = createSpecSource(async (paths) => paths.map((path) => ({ path, text: files[path] })));
    const status = async () => (await source.load(Object.keys(files))).find((item) => item.level === 'story')!.status;
    assert.equal(await status(), 'To Do');
    assert.deepEqual(source.files(), [{ path: 'tasks/prd-a.md' }]);
    assert.deepEqual(source.clues(), []);
    files['prd.json'] = passes(['US-001', true]);
    source.drop(['prd.json']);
    assert.equal(await status(), 'Done');
  });
});
