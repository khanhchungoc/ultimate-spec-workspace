import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, importProblem, isFinishedPlan, isHandmadeOverlay, lowerLimits, missingPaths, readCode } from './guardrails.mjs';

test('counts the lines of a function without the functions inside it', () => {
  const { functions, topLevel } = readCode(`export function outer() {
  const a = 1;
  const inner = () => {
    return a;
  };
  return [1].map((x) => x + a);
}
`);
  assert.deepEqual(functions.map(({ name, own }) => [name, own]), [['inner', 3], ['(anonymous)', 1], ['outer', 4]]);
  assert.deepEqual(topLevel, ['outer']);
});

test('finds page code in a string, but not a script tag that only starts a module', () => {
  assert.equal(readCode('const a = `<script>const f = () => 1;</script>`;').scripts.length, 1);
  assert.equal(readCode("const a = `<script>import { f } from './a.js'; f();</script>`;").scripts.length, 0);
});

test('keeps the packages apart', () => {
  assert.ok(importProblem('packages/shared/src/a.ts', 'node:path'));
  assert.ok(importProblem('packages/shared/src/a.ts', '../../ui-core/src/search.ts'));
  assert.ok(importProblem('packages/ui-core/src/ui/a.ts', 'vscode'));
  assert.ok(importProblem('packages/ide-ext/src/a.ts', '../../ui-core/src/search.ts'));
  assert.equal(importProblem('packages/ide-ext/src/webview/pages/a.ts', '../../../../ui-core/src/adapter.ts'), null);
  assert.equal(importProblem('packages/ide-ext/src/a.ts', '../../shared/src/paths.ts'), null);
  assert.equal(importProblem('packages/web/src/a.ts', '../../ui-core/src/index.ts'), null);
});

test('finds an overlay that handles Escape and outside clicks itself', () => {
  const click = "doc.addEventListener('pointerdown', close, true);";
  assert.ok(isHandmadeOverlay(`${click} if (e.key === 'Escape') close();`));
  assert.ok(!isHandmadeOverlay(click));
});

test('finds paths of a guide that do not exist', () => {
  const files = ['packages/ui-core/src/ui/app.ts', 'scripts/a.mjs'];
  assert.deepEqual(missingPaths('`core/ui/app.ts` `core/ui/` `app.ts` `scripts/a.mjs` `docs/plans/*` `npm test`', files), []);
  assert.deepEqual(missingPaths('`core/ui/gone.ts` `gone.css` `docs/gone.md`', files), ['core/ui/gone.ts', 'gone.css', 'docs/gone.md']);
});

test('finds a finished plan', () => {
  assert.ok(isFinishedPlan('# Plan\n\nStatus: **Implemented** (2026-12-04).'));
  assert.ok(isFinishedPlan('# Plan\n\n**Status:** Implemented on branch x'));
  assert.ok(!isFinishedPlan('# Plan\n\nStatus: Phases 0 to 4 implemented. Not done: phase 5'));
  assert.ok(!isFinishedPlan('# Plan\n\nStatus: **Draft**. Not started.'));
});

test('new or larger code fails, and an update never raises a limit', () => {
  const baseline = { files: { 'a.ts': 900, 'b.ts': 2000 } };
  assert.equal(compare({ files: { 'a.ts': 900 } }, baseline).length, 0);
  assert.equal(compare({ files: { 'a.ts': 901 } }, baseline).length, 1);
  assert.equal(compare({ files: { 'new.ts': 801 } }, baseline).length, 1);
  assert.deepEqual(lowerLimits({ files: { 'a.ts': 1500, 'b.ts': 1210, 'new.ts': 801 } }, baseline).files, { 'a.ts': 900, 'b.ts': 1300 });
});
