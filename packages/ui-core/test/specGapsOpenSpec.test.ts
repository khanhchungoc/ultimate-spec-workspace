import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, type SpecItem } from '../src/specBoard.ts';

const run = (files: Record<string, string>): SpecItem[] => detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })));
/** `level title | status | parent title` for each item, sorted. */
const show = (items: SpecItem[]): string[] => {
  const titles = new Map(items.map((item) => [item.key, item.title]));
  return items.map((item) => `${item.level} ${item.title} | ${item.status} | ${titles.get(item.parent ?? '') ?? '-'}`).sort();
};

const change = 'openspec/changes/add-gift-cards';
const openspec = (tasks: string): string[] => show(run({ [`${change}/proposal.md`]: '# Add gift cards\n', [`${change}/tasks.md`]: tasks }));

describe('W1: OpenSpec task lines', () => {
  it('counts an empty box as open work', () => {
    assert.deepEqual(openspec('- [x] a\n- [] b\n'), ['story Add gift cards | In Progress | -']);
  });

  it('counts every marker that upstream counts, and only x as done', () => {
    for (const open of ['- [~] b', '1. [ ] b', '  + [-] b', '- [1] b', '- [ ](later)']) {
      assert.deepEqual(openspec(`- [x] a\n${open}\n`), ['story Add gift cards | In Progress | -'], open);
    }
    assert.deepEqual(openspec('- [ x] a\n* [X]b\n- [Notes](./notes.md)\n- [A][1]\n- [WIP] c\n'), ['story Add gift cards | Done | -']);
    assert.deepEqual(openspec('- [~] a\n'), ['story Add gift cards | To Do | -']);
  });

  it('leaves the checkbox rules of other methods as they were', () => {
    const items = run({
      'conductor/tracks/gift_20260101/spec.md': '# Gift\n',
      'conductor/tracks/gift_20260101/plan.md': '- [x] a\n- [] b\n',
    });
    assert.deepEqual(items.map((item) => item.status), ['Done']);
  });
});

describe('M6: OpenSpec change without a proposal', () => {
  it('gives one card, named by the folder', () => {
    const items = run({
      'openspec/changes/add-gift-cards/design.md': '# Design: storage\n**Status:** Accepted\n',
      'openspec/changes/add-gift-cards/tasks.md': '- [x] a\n- [ ] b\n',
      'openspec/changes/add-gift-cards/specs/cart/spec.md': '# Cart\n## User Story 1: pay\n',
      'openspec/changes/only-deltas/specs/cart/spec.md': '# Cart\n',
      'openspec/changes/archive/2026-01-05-old-coupons/tasks.md': '- [x] a\n',
    });
    assert.deepEqual(show(items), [
      'story Add gift cards | In Progress | -',
      'story Old coupons | Archived | -',
      'story Only deltas |  | -',
    ]);
    assert.ok(items.some((item) => item.path === 'openspec/changes/add-gift-cards/design.md'));
  });

  it('gives no card for files outside a change folder', () => {
    assert.deepEqual(
      run({ 'openspec/changes/README.md': '# Notes\n', 'openspec/changes/archive/README.md': '# Old\n', 'openspec/changes/.tmp/tasks.md': '- [ ] a\n' }),
      []
    );
  });
});

describe('M7: OpenSpec custom schema with nested task files', () => {
  it('reads the status from every tasks.md of the change', () => {
    const items = run({
      'openspec/changes/split-checkout/proposal.md': '# Split checkout\n',
      'openspec/changes/split-checkout/backend/tasks.md': '- [x] a\n',
      'openspec/changes/split-checkout/web/tasks.md': '- [ ] b\n',
      'openspec/changes/new-flow/plan/tasks.md': '- [x] a\n',
    });
    assert.deepEqual(show(items), ['story New flow | Done | -', 'story Split checkout | In Progress | -']);
  });
});

const spec = (stories = '', status = 'Draft'): string => `# Feature Specification: Gift cards\n\n**Status**: ${status}\n\n## Requirements\n${stories}`;
const stories = '### User Story 1 - Buy (Priority: P1)\n\n### User Story 2 - Redeem (Priority: P2)\n';
const at = 'specs/002-gift-cards';

describe('M3: Spec Kit spec without user stories', () => {
  it('gives one feature card next to a plan or a task list', () => {
    assert.deepEqual(show(run({ [`${at}/spec.md`]: spec(), [`${at}/plan.md`]: '# Plan\n' })), ['feature Gift cards | Draft | -']);
    assert.deepEqual(show(run({ 'specs/refunds/spec.md': '# Refunds\n## Overview\n', 'specs/refunds/tasks.md': '- [ ] T001 a\n' })), [
      'feature Refunds |  | -',
    ]);
    assert.deepEqual(show(run({ [`${at}/spec.md`]: spec(), [`${at}/tasks.md`]: '- [x] T001 a\n- [ ] T002 b\n' })), [
      'feature Gift cards | In Progress | -',
    ]);
  });

  it('gives no card for another spec.md', () => {
    assert.deepEqual(run({ [`${at}/spec.md`]: spec() }), []);
    assert.deepEqual(run({ 'docs/api/spec.md': '# API\n', 'docs/api/plan.md': '# Plan\n' }), []);
    assert.deepEqual(run({ 'specs/spec.md': '# API\n', 'specs/plan.md': '# Plan\n' }), []);
  });
});

describe('M4: Spec Kit tasks without story tags', () => {
  const statuses = (tasks: string): string[] => show(run({ [`${at}/spec.md`]: spec(stories), [`${at}/tasks.md`]: tasks }));

  it('gives every story the status of the folder tasks', () => {
    assert.deepEqual(statuses('- [x] T001 a\n- [ ] T002 b\n'), [
      'feature Gift cards | In Progress | -',
      'story Buy | In Progress | Gift cards',
      'story Redeem | In Progress | Gift cards',
    ]);
    assert.deepEqual(statuses('- [ ] T001 a\n'), ['feature Gift cards | Draft | -', 'story Buy | To Do | Gift cards', 'story Redeem | To Do | Gift cards']);
  });

  it('does not use the folder tasks when some tasks have a tag', () => {
    assert.deepEqual(statuses('- [x] T001 [US1] a\n- [ ] T002 b\n'), [
      'feature Gift cards | In Progress | -',
      'story Buy | Done | Gift cards',
      'story Redeem |  | Gift cards',
    ]);
  });
});

describe('M5: Spec Kit feature status', () => {
  const feature = (status: string, tasks: string): string | undefined =>
    run({ [`${at}/spec.md`]: spec(stories, status), [`${at}/tasks.md`]: tasks }).find((item) => item.level === 'feature')?.status;
  const done = '- [x] T001 [US1] a\n- [x] T002 [US2] b\n';

  it('is Done when all stories are Done', () => {
    assert.equal(feature('Draft', done), 'Done');
  });

  it('keeps a status that already says more than open', () => {
    assert.equal(feature('In Review', done), 'In Review');
    assert.equal(feature('Superseded', done), 'Superseded');
  });
});
