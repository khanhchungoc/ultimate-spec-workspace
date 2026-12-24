/** Gap rows M14, M15, M16, M17 and M19 of the framework gap plan. All content is invented. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs } from '../src/specBoard.ts';

const fm = (yaml: string, body = ''): string => `---\n${yaml}\n---\n${body}`;
/** `level title | status | parent title` for each item, sorted. */
const show = (files: Record<string, string>): string[] => {
  const items = detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })));
  const titles = new Map(items.map((item) => [item.key, item.title]));
  return items.map((item) => `${item.level} ${item.title} | ${item.status} | ${titles.get(item.parent ?? '') ?? '-'}`).sort();
};

describe('CCPM (M14, M15)', () => {
  const epic = (name: string, status: string): string => fm(`name: ${name}${status && `\nstatus: ${status}`}`, `# Epic: ${name}\n`);
  const task = (title: string, status: string): string => fm(`name: ${title}\nstatus: ${status}`, `# Task: ${title}\n`);

  it('shows archived epics of both folder names as closed, with titles without the prefix', () => {
    assert.deepEqual(
      show({
        '.claude/epics/search/epic.md': epic('search', 'in-progress'),
        '.claude/epics/search/001.md': task('Index the notes', 'open'),
        '.claude/epics/archived/login/epic.md': epic('login', 'completed'),
        '.claude/epics/archived/login/002.md': task('Add a form', 'closed'),
        '.claude/epics/.archived/export/epic.md': epic('export', ''),
        '.claude/epics/.archived/export/003.md': task('Write a file', 'closed'),
        '.claude/epics/.archived/archive-log.md': '# Archive Log\n',
      }),
      [
        'epic export | Archived | -',
        'epic login | completed | -',
        'epic search | in-progress | -',
        'story Add a form | closed | login',
        'story Index the notes | open | search',
        'story Write a file | closed | export',
      ]
    );
  });

  it('closes an archived epic that still says in progress', () => {
    assert.deepEqual(show({ '.claude/epics/archived/old/epic.md': epic('old', 'in-progress') }), ['epic old | Archived | -']);
  });

  it('keeps the prefix outside CCPM', () => {
    assert.deepEqual(show({ 'docs/epics/a.md': fm('status: Done', '# Epic: kept\n') }), ['epic Epic: kept | Done | -']);
  });
});

describe('Agent OS (M16)', () => {
  it('reads 2.x and 1.x specs with the status from tasks.md', () => {
    assert.deepEqual(
      show({
        'agent-os/specs/2025-10-02-user-tags/spec.md': '# Specification: User Tags\n## Goal\nTag notes.\n',
        'agent-os/specs/2025-10-02-user-tags/tasks.md': '# Task Breakdown: User Tags\n- [x] 1.0 Data\n- [ ] 2.0 Screen\n',
        'agent-os/specs/2025-10-02-user-tags/planning/requirements.md': '# Requirements\n## User Story 1: tag\n',
        '.agent-os/specs/2025-08-01-dark-theme/spec.md': '# Spec Requirements Document\n\n> Spec: Dark Theme\n',
        '.agent-os/specs/2025-08-01-dark-theme/tasks.md': '# Spec Tasks\n- [x] 1. Colours\n',
        '.agent-os/specs/2025-08-01-dark-theme/sub-specs/technical-spec.md': '# Technical Specification\n',
      }),
      ['story Dark theme | Done | -', 'story User Tags | In Progress | -']
    );
  });
});

describe('Task Master (M17)', () => {
  const task = (id: number, title: string, status: string, details = 'x'): string =>
    `# Task ID: ${id}\n\n**Title:** ${title}\n\n**Status:** ${status}\n\n**Dependencies:** None\n\n**Priority:** high\n\n**Details:**\n\n${details}\n\n## Subtasks\n\n### ${id}.1. Part\n\n**Status:** done  \n`;

  it('reads one card for each task file, with its written status', () => {
    const files = {
      '.taskmaster/tasks/task_001.md': task(1, 'Set up the store', 'done'),
      '.taskmaster/tasks/task_002.md': task(2, 'Add sign in', 'in-progress'),
      '.taskmaster/tasks/task_003_beta.md': task(3, 'Send a digest', 'pending', '- [x] a note'),
      '.taskmaster/docs/prd.md': '# Product\n',
    };
    assert.deepEqual(show(files), ['story Add sign in | in-progress | -', 'story Send a digest | pending | -', 'story Set up the store | done | -']);
    const items = detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })));
    assert.deepEqual(items.map((item) => `${item.id} ${item.priority}`), ['1 high', '2 high', '3 high']);
  });
});

describe('Conductor (M19)', () => {
  const track = (id: string, title: string, plan: string): Record<string, string> => ({
    [`conductor/tracks/${id}/spec.md`]: `# Track Specification: ${title}\n`,
    [`conductor/tracks/${id}/plan.md`]: plan,
  });
  const link = (id: string): string => `*Link: [./tracks/${id}/index.md](./tracks/${id}/index.md)*`;

  it('joins the status of the tracks registry and the plan', () => {
    assert.deepEqual(
      show({
        ...track('marked-done_20260101', 'Marked done', '- [ ] a\n'),
        ...track('marked-active_20260102', 'Marked active', '- [x] a\n'),
        ...track('not-marked_20260103', 'Not marked', '- [x] a\n- [ ] b\n'),
        ...track('old-format_20260104', 'Old format', '- [ ] a\n'),
        'conductor/tracks.md': [
          '# Project Tracks',
          '- [x] **Track: Marked done**',
          link('marked-done_20260101'),
          `- [~] **Track: Marked active** ${link('marked-active_20260102')}`,
          '- [ ] **Track: Not marked**',
          link('not-marked_20260103'),
          '## [x] Track: Old format',
          '*Link: [./conductor/tracks/old-format_20260104/](./conductor/tracks/old-format_20260104/)*',
        ].join('\n'),
      }),
      ['story Marked active | In Progress | -', 'story Marked done | Done | -', 'story Not marked | In Progress | -', 'story Old format | Done | -']
    );
  });
});
