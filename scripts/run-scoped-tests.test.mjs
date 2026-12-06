import test from 'node:test';
import assert from 'node:assert/strict';
import { planScopedTests } from './run-scoped-tests.mjs';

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
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core']);
  assert.equal(plan.e2eGrep, '@bookmarks');
});

test('multiple ui-core areas combine E2E tags cleanly', () => {
  const plan = planScopedTests([
    'packages/ui-core/src/ui/addressBar.ts',
    'packages/ui-core/src/styles/spec-browser.css',
  ]);
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core']);
  assert.equal(plan.e2eGrep, '@layout|@search');
});

test('e2e file change runs full E2E suite without unnecessary workspace unit tests', () => {
  const plan = planScopedTests(['e2e/spec-browser.spec.ts']);
  assert.deepEqual(plan.unitWorkspaces, []);
  assert.equal(plan.e2eGrep, '__ALL__');
});

test('--all runs all unit workspaces and full E2E suite', () => {
  const plan = planScopedTests([], { all: true });
  assert.deepEqual(plan.unitWorkspaces, ['packages/ui-core', 'packages/ide-ext', 'packages/web']);
  assert.equal(plan.e2eGrep, '__ALL__');
});
