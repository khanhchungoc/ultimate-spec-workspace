import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, type SpecFolderSetup, type SpecItem } from '../src/specBoard.ts';

const fm = (yaml: string, body = ''): string => `---\n${yaml}\n---\n${body}`;
const run = (files: Record<string, string>, setup?: SpecFolderSetup): SpecItem[] =>
  detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })), setup);
/** `level title | status | parent title` for each item, sorted. */
const show = (items: SpecItem[]): string[] => {
  const titles = new Map(items.map((item) => [item.key, item.title]));
  return items.map((item) => `${item.level} ${item.title} | ${item.status} | ${titles.get(item.parent ?? '') ?? '-'}`).sort();
};

const change = (folder: string, proposal: string, tasks: string): Record<string, string> => ({
  [`${folder}/proposal.md`]: proposal,
  [`${folder}/tasks.md`]: tasks,
  [`${folder}/design.md`]: '# Design: internals\n## Story 1: not a card\n- **Status:** Done\n',
  [`${folder}/specs/cart/spec.md`]: '# Cart\n### Requirement 1: totals\n## User Story 1: pay (Priority: P1)\n',
});

describe('OpenSpec (B9)', () => {
  const files = {
    ...change('openspec/changes/add-cart', '# Proposal: Add a cart\n## Why\n', '- [x] a\n- [ ] b\n'),
    ...change('openspec/changes/archive/2025-02-03-old-login', '## Why\nWe need it.\n', '- [ ] a\n'),
    ...change('openspec/changes/new-idea', '# Change: New idea\n', '- [ ] a\n'),
    'openspec/specs/cart/spec.md': '# Cart\n### Requirement 1: totals\n',
    'openspec/project.md': '# Project\nStatus: active\n',
    'openspec/initiatives/big/README.md': '# Big\nStatus: history\n',
  };

  it('gives one story for each change, and nothing for its other files', () => {
    assert.deepEqual(show(run(files)), [
      'story Add a cart | In Progress | -',
      'story New idea | To Do | -',
      'story Old login | Archived | -',
    ]);
  });

  it('works below a package folder, next to agile files', () => {
    const items = run({
      ...change('packages/x/openspec/changes/fix-tax', '# Fix tax\n', '- [x] a\n'),
      'specs/epic-1/epic-1.epic.md': fm('id: E1\ntitle: Shop'),
      'specs/epic-1/pay.us.md': fm('epic-id: E1\nstatus: done\ntitle: Pay'),
    });
    assert.deepEqual(show(items), ['epic Shop |  | -', 'story Fix tax | Done | -', 'story Pay | done | Shop']);
  });

  it('follows the ignore and level setup of the user', () => {
    assert.deepEqual(run(files, { levels: { openspec: 'ignore' } }), []);
    const items = run(files, { levels: { 'openspec/changes/new-idea': 'epic' } });
    assert.ok(items.some((item) => item.level === 'epic'));
  });

  it('needs a file in a change folder', () => {
    assert.deepEqual(run({ 'openspec/changes/tasks.md': '- [ ] a\n', 'openspec/specs/cart/spec.md': '# Cart\n' }), []);
  });
});

describe('Superpowers (B8)', () => {
  const spec = (status: string): string => `# Dark mode — design\n\n**Status:** ${status}\n`;
  const plan = (a: string, b: string): string => `# Export data Implementation Plan\n- [${a}] one\n- [${b}] two\n\`\`\`md\n- [ ] sample\n\`\`\`\n`;

  it('joins the spec and the plan of one topic', () => {
    const items = run({
      'docs/superpowers/specs/2026-01-02-dark-mode-design.md': spec('Approved (by Sam)'),
      'docs/superpowers/plans/2026-01-02-dark-mode.md': plan('x', ' '),
      'docs/superpowers/specs/2026-01-02-search-design.md': '# Search\n**Status:** Approved\n',
      'docs/superpowers/plans/2026-01-04-search.md': plan(' ', ' '),
      'docs/superpowers/plans/2026-02-01-export-data.md': plan('x', 'x'),
      'docs/superpowers/specs/2026-01-02-search-eval-results.md': '# Results\n',
    });
    assert.deepEqual(show(items), ['story Dark mode | In Progress | -', 'story Export data | Done | -', 'story Search | Approved | -']);
    assert.ok(items.some((item) => item.path === 'docs/superpowers/specs/2026-01-02-dark-mode-design.md'));
  });

  it('keeps a superseded status', () => {
    const items = run({
      'docs/superpowers/specs/2026-01-02-a-design.md': spec('Superseded'),
      'docs/superpowers/plans/2026-01-02-a.md': plan('x', ' '),
    });
    assert.deepEqual(items.map((item) => item.status), ['Superseded']);
  });
});

describe('Agent OS (B13) and Conductor', () => {
  it('gives one story for each folder', () => {
    const items = run({
      'agent-os/specs/2026-01-15-1430-comments/plan.md': '# Comments plan\n',
      'agent-os/specs/2026-01-15-1430-comments/shape.md': '# Comments — Shaping Notes\nStatus: draft\n',
      'conductor/tracks/login_20260101/spec.md': '# Specification: Login\n## User Story 1: sign in\n',
      'conductor/tracks/login_20260101/plan.md': '- [x] a\n- [~] b\n- [ ] c\n',
      'conductor/tracks/started_20260101/spec.md': '# Spec\n',
      'conductor/tracks/started_20260101/plan.md': '- [~] a\n',
      'conductor/archive/old_20250101/spec.md': '# Old thing\n',
      'conductor/tracks.md': '# Tracks\n',
    });
    assert.deepEqual(show(items), [
      'story Comments plan |  | -',
      'story Login | In Progress | -',
      'story Old thing | Archived | -',
      'story Started | In Progress | -',
    ]);
  });

  it('gives nothing without the main file', () => {
    assert.deepEqual(run({ 'conductor/tracks/x/notes.md': '# Notes\n', 'docs/specs/y/plan.md': '# Plan\n' }), []);
  });
});

describe('GSD (B12)', () => {
  const plan = (objective: string): string => fm('phase: 01-base\nplan: 01', `<objective>\n${objective}\n</objective>\n`);

  it('makes each phase folder a feature and each plan a story', () => {
    const items = run({
      '.planning/ROADMAP.md': '# Roadmap\n- [ ] **Phase 1: Base**\n',
      '.planning/phases/01-base/01-01-PLAN.md': plan('Set up the database.'),
      '.planning/phases/01-base/01-01-SUMMARY.md': '# Phase 1 Plan 1: Summary\n',
      '.planning/phases/01-base/01-02-PLAN.md': fm('plan: 02\ndepends_on: ["01-01"]', 'Text.\n'),
      '.planning/phases/01-base/01-CONTEXT.md': '# Context\n## User Story 1: x\n',
      '.planning/milestones/v1.0-phases/00-start/00-01-PLAN.md': plan('Start'),
      '.planning/quick/1-fix/1-PLAN.md': plan('Quick'),
      '.planning/phases/02-empty/02-CONTEXT.md': '# Context\n',
    });
    assert.deepEqual(show(items), [
      'feature Base |  | -',
      'feature Start |  | -',
      'story Plan 02 | To Do | Base',
      'story Set up the database | Done | Base',
      'story Start | Archived | Start',
    ]);
    assert.deepEqual(items.find((item) => item.title === 'Plan 02')!.dependsOn, ['.planning/phases/01-base/01-01-PLAN.md']);
  });
});

describe('Backlog.md (B11)', () => {
  const task = (id: string, extra = '', status = 'To Do'): string => fm(`id: ${id}\ntitle: T ${id}\nstatus: ${status}\n${extra}`);
  const files = {
    'backlog/tasks/back-1 - a.md': task('BACK-1', 'milestone: m-1\ntype: feature'),
    'backlog/tasks/back-1.1 - b.md': task('BACK-1.1', 'parent_task_id: task-1\ntype: bug'),
    'backlog/tasks/back-1.1.1 - c.md': task('BACK-1.1.1', 'parent_task_id: BACK-1.1'),
    'backlog/completed/back-2 - d.md': task('BACK-2', 'milestone: "Launch"\ndependencies: [BACK-1]', 'In Progress'),
    'backlog/tasks/back-3 - add-template.md': fm("id: BACK-3\ntitle: >-\n  A long\n  title\nstatus: 'To Do'"),
    'backlog/tasks/back-4 - e.md': task('BACK-4', 'type: feature'),
    'backlog/milestones/m-1 - launch.md': fm('id: m-1\ntitle: Launch'),
    'backlog/drafts/draft-1 - x.md': task('DRAFT-1'),
    'backlog/archive/tasks/back-9 - x.md': task('BACK-9'),
    'backlog/docs/doc-1.md': '# Epic 1: Docs\n## Story 1.1: x\nStatus: Done\n',
    'backlog/decisions/decision-1.md': fm('id: decision-1\nstatus: accepted'),
  };

  it('reads tasks, sub-tasks and milestones', () => {
    const items = run(files);
    assert.deepEqual(show(items), [
      'epic Launch |  | -',
      'feature T BACK-1 | To Do | Launch',
      'story A long title | To Do | -',
      'story T BACK-1.1 | To Do | T BACK-1',
      'story T BACK-1.1.1 | To Do | T BACK-1',
      'story T BACK-2 | Done | Launch',
      'story T BACK-4 | To Do | -',
    ]);
    assert.equal(items.find((item) => item.id === 'BACK-1.1')!.kind, 'bug');
    assert.deepEqual(items.find((item) => item.id === 'BACK-2')!.dependsOn, ['backlog/tasks/back-1 - a.md']);
  });

  it('does not loop when two tasks name each other', () => {
    const items = run({
      'backlog/tasks/task-1 - a.md': task('task-1', 'parent_task_id: task-2'),
      'backlog/tasks/task-2 - b.md': task('task-2', 'parent_task_id: task-1'),
    });
    assert.deepEqual(items.map((item) => item.parent), [null, null]);
  });

  it('leaves another backlog folder as it was', () => {
    const items = run({ 'backlog/docs/epics/e.md': '# Epic\nStatus: Done\n', 'backlog/tasks/a.md': '# A task\n' });
    assert.deepEqual(items.map((item) => item.level), ['epic']);
  });
});

it('a level for the top-level files does not turn the frameworks off', () => {
  const files = [
    { path: 'notes.md', text: '# Notes\n' },
    { path: 'openspec/changes/add-search/proposal.md', text: '# Change: Add search\n' },
  ];
  const levels = detectSpecs(files, { levels: { '': 'story' } }).map((item) => item.path).sort();
  assert.deepEqual(levels, ['notes.md', 'openspec/changes/add-search/proposal.md']);
});
