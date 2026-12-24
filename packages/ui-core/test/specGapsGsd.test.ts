import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, type SpecItem } from '../src/specBoard.ts';

const run = (files: Record<string, string>): SpecItem[] =>
  detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })));
/** `level title | status | parent title` for each item, sorted. */
const show = (items: SpecItem[]): string[] => {
  const titles = new Map(items.map((item) => [item.key, item.title]));
  return items.map((item) => `${item.level} ${item.title} | ${item.status} | ${titles.get(item.parent ?? '') ?? '-'}`).sort();
};
const plan = (objective: string): string => `---\nplan: 01\n---\n<objective>\n${objective}\n</objective>\n`;
const summary = (status?: string): string => (status ? `---\nstatus: ${status}\n---\n` : '') + '# Summary\n';
/** One phase folder with one plan below `base`. */
const phase = (base: string, folder: string, objective: string): Record<string, string> => ({
  [`${base}/${folder}/01-01-PLAN.md`]: plan(objective),
});

describe('GSD gaps', () => {
  it('W2: a halted, blocked or failed summary does not finish a plan', () => {
    const at = '.planning/phases/01-base';
    const items = run({
      [`${at}/01-01-PLAN.md`]: plan('Halted'),
      [`${at}/01-01-SUMMARY.md`]: summary('halted # designed stop'),
      [`${at}/01-02-PLAN.md`]: plan('Blocked'),
      [`${at}/01-02-SUMMARY.md`]: summary('blocked'),
      [`${at}/01-03-PLAN.md`]: plan('Finished'),
      [`${at}/01-03-SUMMARY.md`]: summary('complete'),
    });
    assert.deepEqual(show(items), [
      'feature Base |  | -',
      'story Blocked | Blocked | Base',
      'story Finished | Done | Base',
      'story Halted | Blocked | Base',
    ]);
  });

  it('M9: reads project codes, custom IDs, bracket names and named folders', () => {
    const items = run({
      ...phase('.planning/phases', 'CK-01-foundation', 'A'),
      ...phase('.planning/phases', 'CCM-PRODUCT-BOUNDARY-product-boundary', 'B'),
      ...phase('.planning/phases', 'GSD.02-05-reports', 'C'),
      ...phase('.planning/phases', '02-01-setup', 'D'),
      ...phase('.planning/phases', 'payments', 'E'),
    });
    assert.deepEqual(
      items.filter((item) => item.level === 'feature').map((item) => `${item.id} ${item.title}`).sort(),
      [' Payments', '01 Foundation', '02-01 Setup', '05 Reports', 'CCM-PRODUCT-BOUNDARY Product boundary']
    );
    assert.equal(items.filter((item) => item.level === 'story' && item.parent).length, 5);
  });

  it('M10: reads workstreams, projects and archived workstreams', () => {
    const items = run({
      ...phase('.planning/workstreams/search/phases', '01-index', 'A'),
      ...phase('.planning/backend/phases', '01-api', 'B'),
      ...phase('.planning/backend/workstreams/mail/phases', '01-send', 'C'),
      ...phase('.planning/milestones/ws-old-2026-01-02/phases', '01-gone', 'D'),
    });
    assert.deepEqual(show(items), [
      'feature Api |  | -',
      'feature Gone |  | -',
      'feature Index |  | -',
      'feature Send |  | -',
      'story A | To Do | Index',
      'story B | To Do | Api',
      'story C | To Do | Send',
      'story D | Archived | Gone',
    ]);
  });

  it('M11: reads bare, legacy and nested plan names', () => {
    const items = run({
      '.planning/phases/01-base/PLAN.md': plan('Bare'),
      '.planning/phases/01-base/SUMMARY.md': summary(),
      '.planning/phases/02-old/3-PLAN-01-setup.md': plan('Legacy'),
      '.planning/phases/03-nest/plans/PLAN-01-setup.md': plan('Nested'),
      '.planning/phases/03-nest/plans/SUMMARY-01-setup.md': summary(),
      '.planning/phases/03-nest/plans/PLAN-02-more.md': plan('Nested two'),
      '.planning/phases/03-nest/03-CONTEXT.md': '# Context\n## User Story 1: x\n',
      '.planning/phases/04-slug/04-01-schema-PLAN.md': plan('Slug'),
      '.planning/phases/04-slug/04-01-SUMMARY.md': summary(),
      '.planning/phases/04-slug/04-PLAN-OUTLINE.md': '# Outline\n',
      '.planning/phases/04-slug/04-01-PLAN-REVIEW.md': '# Review\n',
      '.planning/phases/04-slug/REPLAN-NOTES.md': '# Notes\n',
    });
    assert.deepEqual(show(items), [
      'feature Base |  | -',
      'feature Nest |  | -',
      'feature Old |  | -',
      'feature Slug |  | -',
      'story Bare | Done | Base',
      'story Legacy | To Do | Old',
      'story Nested two | To Do | Nest',
      'story Nested | Done | Nest',
      'story Slug | Done | Slug',
    ]);
  });

  it('M12: a roadmap phase without a plan is one feature card', () => {
    const roadmap = [
      '# Roadmap',
      '## Phases',
      '- [x] **Phase 1: Base** - the base',
      '- [ ] **Phase 2: Sign in** - login',
      '- [ ] **Phase 2.1: Hotfix (INSERTED)** - urgent',
      '- [ ] **Phase 3: [Name]** - template',
      '## Phase Details',
      '### Phase 1: Base',
      '### Phase 2: Sign in',
      '```',
      '### Phase 9: Example',
      '```',
    ].join('\n');
    const items = run({
      '.planning/ROADMAP.md': roadmap,
      '.planning/phases/01-base/01-01-PLAN.md': plan('Set up'),
      '.planning/phases/02-sign-in/02-CONTEXT.md': '# Context\n',
      '.planning/workstreams/search/ROADMAP.md': '### Phase 1: Index\n',
      '.planning/milestones/v0.9-ROADMAP.md': '### Phase 7: Old\n',
    });
    assert.deepEqual(show(items), [
      'feature Base |  | -',
      'feature Hotfix | To Do | -',
      'feature Index |  | -',
      'feature Sign in | To Do | -',
      'story Set up | To Do | Base',
    ]);
    const card = items.find((item) => item.title === 'Sign in')!;
    assert.deepEqual([card.path, card.heading, card.id], ['.planning/ROADMAP.md', 'phase-2-sign-in', '2']);
  });

  it('M12: archived phases are not repeated unless the roadmap leaves them open', () => {
    const items = run({
      '.planning/ROADMAP.md': '- [x] **Phase 1: Base**\n- [ ] **Phase 2: New work**\n',
      ...phase('.planning/milestones/v1.0-phases', '01-base', 'A'),
      ...phase('.planning/milestones/v1.0-phases', '02-old', 'B'),
    });
    assert.deepEqual(items.filter((item) => item.level === 'feature').map((item) => item.title).sort(), ['Base', 'New work', 'Old']);
  });
});
