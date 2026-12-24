import test from 'node:test';
import assert from 'node:assert/strict';
import { e2eArgs, planScopedTests } from './run-scoped-tests.mjs';

test('docs-only changes skip both unit and E2E tests', () => {
  const plan = planScopedTests(['README.md', 'docs/guide.md']);
  assert.deepEqual(plan.unitWorkspaces, []);
  assert.equal(plan.e2eGrep, null);
});

test('ide-ext-only changes run ide-ext unit tests and skip E2E', () => {
  const plan = planScopedTests(['packages/ide-ext/src/extension.ts']);
  assert.deepEqual(plan.unitWorkspaces, ['packages/ide-ext']);
  assert.equal(plan.e2eGrep, null);
});

test('bookmarksPane change runs ui-core unit tests and @bookmarks E2E tag', () => {
  const plan = planScopedTests(['packages/ui-core/src/ui/bookmarksPane.ts']);
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core', 'packages/web', 'packages/ide-ext']);
  assert.equal(plan.e2eGrep, '@bookmarks');
  assert.equal(plan.webE2e, false);
});

test('multiple ui-core areas combine E2E tags cleanly', () => {
  const plan = planScopedTests([
    'packages/ui-core/src/ui/addressBar.ts',
    'packages/ui-core/src/styles/spec-browser.css',
  ]);
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core', 'packages/web', 'packages/ide-ext']);
  assert.equal(plan.e2eGrep, '@layout|@search');
});

test('e2e file change runs full E2E suite without unnecessary workspace unit tests', () => {
  const plan = planScopedTests(['e2e/spec-browser.spec.ts']);
  assert.deepEqual(plan.unitWorkspaces, []);
  assert.equal(plan.e2eGrep, '__ALL__');
});

test('--all runs all unit workspaces and full E2E suite', () => {
  const plan = planScopedTests([], { all: true });
  assert.deepEqual(plan.unitWorkspaces, ['packages/shared', 'packages/ui-core', 'packages/ide-ext', 'packages/web']);
  assert.equal(plan.e2eGrep, '__ALL__');
});

test('shared code runs every package and all E2E, its tests run alone', () => {
  const plan = planScopedTests(['packages/shared/src/linkScan.ts']);
  assert.deepEqual(plan.unitWorkspaces, ['packages/shared', 'packages/ui-core', 'packages/ide-ext', 'packages/web']);
  assert.equal(plan.e2eGrep, '__ALL__');
  assert.equal(plan.webE2e, true);
  assert.deepEqual(planScopedTests(['packages/shared/test/linkScan.test.ts']).unitWorkspaces, ['packages/shared']);
});

test('ui-core package.json runs dependents and all E2E', () => {
  const plan = planScopedTests(['packages/ui-core/package.json']);
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core', 'packages/web', 'packages/ide-ext']);
  assert.equal(plan.e2eGrep, '__ALL__');
  assert.equal(plan.webE2e, true);
});

test('ui-core test-only change does not run dependents', () => {
  const plan = planScopedTests(['packages/ui-core/test/markdown.test.ts']);
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core']);
  assert.equal(plan.webE2e, false);
});

test('web change runs web unit tests and only the web host E2E', () => {
  const plan = planScopedTests(['packages/web/src/main.ts']);
  assert.deepEqual(plan.unitWorkspaces, ['packages/web']);
  assert.deepEqual(e2eArgs(plan), [['test', '--config=e2e/web.config.ts']]);
});

test('a multi-tag grep stays one argument', () => {
  const [demo] = e2eArgs(planScopedTests(['packages/ui-core/src/ui/addressBar.ts', 'packages/ui-core/src/styles/a.css']));
  assert.deepEqual(demo.slice(-2), ['--grep', '@layout|@search']);
});
