import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs, type SpecItem } from '../src/specBoard.ts';

/** `level title | status` for each item, sorted. */
const show = (files: Record<string, string>): string[] =>
  detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })))
    .map((item: SpecItem) => `${item.level} ${item.title} | ${item.status}`)
    .sort();

const requirements = '# Requirements Document\n\n## Requirements\n\n### Requirement 1: Borrow a book\n';
const design = '# Design Document\n\n## Overview\n';
const tasks = (first: string, second: string): string =>
  `# Implementation Plan\n\n- [${first}] 1. Add the loan\n  - _Requirements: 1.1_\n- [${second}] 2. Show the loan\n`;

describe('Kiro gaps', () => {
  it('M1: a bugfix folder is one card', () => {
    assert.deepEqual(
      show({
        '.kiro/specs/late-fee/bugfix.md': '# Bugfix Requirements Document\n\n## Bug Analysis\n',
        '.kiro/specs/late-fee/design.md': design,
        '.kiro/specs/late-fee/tasks.md': tasks('x', ' '),
      }),
      ['feature late-fee | In Progress']
    );
  });

  it('M2: requirements, design or tasks alone make one card', () => {
    assert.deepEqual(show({ '.kiro/specs/loans/requirements.md': requirements }), ['feature loans | ']);
    assert.deepEqual(show({ '.kiro/specs/loans/design.md': design }), ['feature loans | ']);
    assert.deepEqual(show({ '.kiro/specs/loans/tasks.md': tasks('x', 'x') }), ['feature loans | Done']);
    assert.deepEqual(show({ '.kiro/specs/loans/tasks.md': tasks(' ', ' ') }), ['feature loans | To Do']);
    // Only the Kiro folder is sure enough.
    assert.deepEqual(show({ 'docs/specs/loans/design.md': design, '.kiro/steering/design.md': design }), []);
  });

  it('W14: open optional tasks do not keep the work open', () => {
    const list =
      '- [x] 1. Add the loan\n  - _Requirements: 1.1_\n- [ ]* 1.1 Property test\n  - _Requirements: 1.1_\n';
    assert.deepEqual(show({ '.kiro/specs/loans/requirements.md': requirements, '.kiro/specs/loans/tasks.md': list }), [
      'feature loans | ',
      'story Borrow a book | Done',
    ]);
    assert.deepEqual(show({ '.kiro/specs/loans/tasks.md': list }), ['feature loans | Done']);
  });
});

const spec = '# Book loans design\n';
const plan = (title: string, box: string, specLine = ''): string =>
  `# ${title} Implementation Plan\n\n> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.\n\n${specLine}\n\n## Task 1\n\n- [${box}] **Step 1**\n`;
const SPEC = 'docs/superpowers/specs/2026-03-01-book-loans-design.md';
const PLAN = 'docs/superpowers/plans/2026-03-02-book-loans.md';

describe('Superpowers gaps', () => {
  it('W8: a plan with no ticked box has no status', () => {
    assert.deepEqual(show({ [SPEC]: spec, [PLAN]: plan('Book loans', ' ') }), ['story Book loans | ']);
    assert.deepEqual(show({ [PLAN]: plan('Book loans', ' ') }), ['story Book loans | ']);
    assert.deepEqual(show({ [PLAN]: plan('Book loans', 'x') }), ['story Book loans | Done']);
  });

  it('W9: a plan joins the spec that it names', () => {
    assert.deepEqual(
      show({
        [SPEC]: spec,
        'docs/superpowers/plans/2026-03-02-loan-api.md': plan('Loan API', 'x', `**Spec:** \`${SPEC}\``),
        'docs/superpowers/plans/2026-06-09-loan-screens.md': plan('Loan screens', ' ', '**Spec:** [design](../specs/2026-03-01-book-loans-design.md)'),
      }),
      ['story Book loans | In Progress']
    );
  });

  it('W10: a copy in a worktree gives no card', () => {
    const files: Record<string, string> = {};
    for (const at of ['', '.worktrees/loans/', '.claude/worktrees/loans/']) {
      files[`${at}${SPEC}`] = spec;
      files[`${at}${PLAN}`] = plan('Book loans', 'x');
      files[`${at}docs/plans/2025-11-02-returns.md`] = plan('Returns', 'x');
    }
    assert.deepEqual(show(files), ['story Book loans | Done', 'story Returns | Done']);
  });

  it('legacy docs/plans: only a file with the Superpowers plan header', () => {
    assert.deepEqual(
      show({
        'docs/plans/2025-11-01-returns-design.md': '# Returns design\n',
        'docs/plans/2025-11-02-returns-implementation.md':
          '# Returns Implementation Plan\n\n> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.\n\n- [ ] a\n',
        'docs/plans/2025-11-03-fines.md': '# Fines plan\n\n- [x] a\n',
        'docs/plans/2025-11-04-writing-guide.md': '# Guide\n\n```md\n> REQUIRED SUB-SKILL: Use superpowers:executing-plans\n```\n',
      }),
      ['story Returns | ']
    );
  });
});
