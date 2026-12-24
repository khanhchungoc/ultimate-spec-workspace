import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpecs } from '../src/specBoard.ts';

const detect = (files: Record<string, string>) => detectSpecs(Object.entries(files).map(([path, text]) => ({ path, text })));
/** `level id "title" [status]`, in a stable order. */
const cards = (files: Record<string, string>) =>
  detect(files)
    .map((item) => `${item.level} ${item.id || '-'} "${item.title}"${item.status ? ` [${item.status}]` : ''}`)
    .sort();
const front = (fields: string, body = '') => `---\n${fields}\n---\n\n${body}`;

test('a dated spec with a ticket field is not a BMAD build record', () => {
  const spec = (title: string) => front(`title: ${title}\ntype: feature\nstatus: draft\nticket: AB-1`);
  const files = { 'specs/2026-01-05-login.md': spec('Login'), 'specs/2026-01-20-logout.md': spec('Logout') };
  assert.deepEqual(cards(files).map((card) => card.replace(/ \S+ "/, ' "')), ['feature "Login" [draft]', 'feature "Logout" [draft]']);
});

test('a web route field is not BMAD build evidence', () => {
  const files = { 'features/search.md': front('title: Search\ntype: feature\nstatus: draft\nroute: /search') };
  assert.deepEqual(cards(files), ['feature - "Search" [draft]']);
});

test('a date is never a build number, also in _bmad-output', () => {
  const record = (title: string) => front(`title: ${title}\ntype: feature\nstatus: built\nroute: oneshot`);
  const found = cards({ '_bmad-output/specs/2026-01-05-login.md': record('Login'), '_bmad-output/specs/2026-01-20-logout.md': record('Logout') });
  assert.equal(found.length, 2);
  assert.ok(!found.some((card) => card.includes('2026.01')), found.join());
});

test('a build record in a custom output folder is still found by its BMAD route', () => {
  const record = (route: string) => front(`title: Login\ntype: feature\nstatus: done\nroute: ${route}`);
  for (const route of ["'dispatch'", 'full', 'oneshot', "''\nbaseline_revision: ''"]) {
    assert.deepEqual(cards({ 'build/1-1-login.md': record(route) }), ['story 1.1 "Login" [done]'], route);
  }
});

test('a roadmap phase is not hidden by a folder whose number only ends the same', () => {
  const files = {
    '.planning/ROADMAP.md': '# Roadmap\n\n## Phases\n\n- [ ] **Phase 1: Base**\n- [ ] **Phase 11: Payments**\n',
    '.planning/phases/11-payments/11-01-PLAN.md': '# Plan\n',
  };
  assert.ok(detect(files).some((item) => item.level === 'feature' && item.title === 'Base'), cards(files).join());
  assert.equal(detect(files).filter((item) => /payments/i.test(item.title)).length, 1);
});

test('a plan with a ticket field does not replace a story where BMAD does not work', () => {
  const files = {
    'work/AB-1.md': front('title: Login\ntype: story\nstatus: done'),
    'work/rollout-plan.md': front('title: Rollout\ntype: story\nticket: AB-1\nstatus: draft'),
  };
  assert.deepEqual(cards(files), ['story - "Rollout" [draft]', 'story AB-1 "Login" [done]']);
});

test('receipts still apply in a custom folder with a tickets.toml', () => {
  const files = {
    'planning/epic-cart/tickets/tickets.toml': '[[entry]]\nid = 1\ntype = "story"\ntitle = "Build a cart"\n',
    'planning/epic-cart/tickets/story-cart.md': front('id: 1\ntype: story\ntitle: Build a cart'),
    'planning/epic-cart/tickets/story-cart-result.md': front('ticket: 1\nstatus: built'),
  };
  assert.deepEqual(cards(files), ['story 1 "Build a cart" [built]']);
});

const EPICS = '## Epic 1: Loans\n\n### Story 1.1: Borrow a book\n';
const SPRINT = 'development_status:\n  epic-1: done\n  1-1-borrow-a-book: done\n';

test('a sprint status file speaks only for its own folder', () => {
  const files = { 'docs/sprint-status.yaml': SPRINT, 'product/epics.md': EPICS };
  assert.deepEqual(cards(files), ['epic 1 "Loans"', 'story 1.1 "Borrow a book"']);
});

test('a sprint status file in a custom output folder still applies', () => {
  const done = ['epic 1 "Loans" [done]', 'story 1.1 "Borrow a book" [done]'];
  for (const sprint of ['docs/sprint-status.yaml', 'docs/implementation-artifacts/sprint-status.yaml', 'docs/sprint-artifacts/sprint-status.yaml']) {
    assert.deepEqual(cards({ [sprint]: SPRINT, 'docs/planning-artifacts/epics.md': EPICS }), done, sprint);
  }
});

test('a very long Spec line in a plan is skipped quickly', () => {
  const files = {
    'docs/superpowers/specs/2026-01-05-login-design.md': '# Login design\n',
    'docs/superpowers/plans/2026-01-05-login.md': `# Login plan\n\n**Spec:** ${'a.'.repeat(200_000)}\n`,
  };
  const started = performance.now();
  detect(files);
  assert.ok(performance.now() - started < 2000);
});
