import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSpecDiff, type WordDiffToken } from '../src/diff/diffEngine.ts';
import { renderDiffBlockHtml, splitTokensIntoLines } from '../src/diff/diffUi.ts';
import { renderInlineMarkdown } from '../src/markdown/renderer.ts';

const tok = (kind: WordDiffToken['kind'], text: string): WordDiffToken => ({ kind, text });
const count = (html: string, needle: string) => html.split(needle).length - 1;

test('splitTokensIntoLines: single unchanged line', () => {
  const lines = splitTokensIntoLines([tok('equal', 'hello world')]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].kind, 'same');
});

test('splitTokensIntoLines: change on line 2 of 3 only', () => {
  const lines = splitTokensIntoLines([tok('equal', 'a\nb '), tok('add', 'X'), tok('equal', '\nc')]);
  assert.deepEqual(lines.map((l) => l.kind), ['same', 'add', 'same']);
});

test('splitTokensIntoLines: token spanning a newline keeps its kind on both pieces', () => {
  const lines = splitTokensIntoLines([tok('equal', 'a'), tok('add', 'x\ny'), tok('equal', 'b')]);
  assert.deepEqual(lines.map((l) => l.kind), ['add', 'add']);
  assert.deepEqual(lines[1].tokens, [tok('add', 'y'), tok('equal', 'b')]);
});

test('splitTokensIntoLines: add and del on one line is mod; whitespace-only add is not a change', () => {
  assert.equal(splitTokensIntoLines([tok('del', 'old'), tok('add', 'new')])[0].kind, 'mod');
  const lines = splitTokensIntoLines([tok('equal', 'a'), tok('add', '\n'), tok('equal', 'b')]);
  assert.deepEqual(lines.map((l) => l.kind), ['same', 'same']);
});

test('splitTokensIntoLines: empty lines are kept', () => {
  assert.equal(splitTokensIntoLines([tok('equal', 'a\n\nb')]).length, 3);
});

test('modified list marks only the changed item line', () => {
  const diff = computeSpecDiff('- one\n- two\n- three', '- one\n- TWO\n- three');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'class="sb-diff-line'), 3);
  assert.equal(count(html, 'is-changed'), 1);
});

test('modified paragraph on one line has exactly one changed line', () => {
  const diff = computeSpecDiff('The system MUST log.', 'The system SHOULD log.');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'is-changed'), 1);
  assert.ok(html.includes('is-mod'));
});

test('added block: every line is changed and added', () => {
  const diff = computeSpecDiff('', '- a\n- b\n- c');
  assert.equal(diff[0].status, 'added');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'sb-diff-line is-changed is-add'), 3);
  assert.equal(count(html, 'class="sb-diff-line'), 3);
});

test('removed block: every line is changed and removed', () => {
  const diff = computeSpecDiff('first\nsecond', '');
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.equal(count(html, 'sb-diff-line is-changed is-del'), 2);
});

test('table diff keeps row classes and has no line spans', () => {
  const oldMd = '| ID | Rule |\n| :--- | :--- |\n| R1 | Old |\n| R3 | Same |';
  const newMd = '| ID | Rule |\n| :--- | :--- |\n| R1 | New |\n| R2 | Extra |\n| R3 | Same |';
  const diff = computeSpecDiff(oldMd, newMd);
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('sb-diff-row-modified'));
  assert.ok(html.includes('sb-diff-row-added'));
  assert.ok(html.includes('sb-diff-row-unchanged'));
  assert.ok(!html.includes('sb-diff-line'));
});

test('modified gherkin block preserves gherkin formatting and marks only changed lines', () => {
  const oldMd = [
    '```gherkin',
    'Feature: Auth',
    '  Scenario: Sign in',
    '    Given the user is on /login',
    '    When they submit valid credentials',
    '```',
  ].join('\n');
  const newMd = [
    '```gherkin',
    'Feature: Auth',
    '  Scenario: Sign in',
    '    Given the user is on /signin',
    '    When they submit valid credentials',
    '    Then they see the dashboard',
    '```',
  ].join('\n');

  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'modified');
  assert.ok(diff[0].wordTokens);

  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('class="spec-code spec-gherkin"'));
  assert.ok(html.includes('class="gh-kw gh-given"'));
  assert.ok(html.includes('class="gh-kw gh-then"'));
  assert.equal(count(html, 'class="gh-line'), 5);
  assert.equal(count(html, 'is-changed'), 2);
  assert.ok(html.includes('sb-diff-line is-changed is-mod'));
  assert.ok(html.includes('sb-diff-line is-changed is-add'));
  assert.ok(html.includes('<del class="sb-diff-del">/login</del>'));
  assert.ok(html.includes('<ins class="sb-diff-add">/signin</ins>'));
});

test('added and removed gherkin blocks preserve spec-gherkin and mark all lines', () => {
  const gherkin = ['```feature', 'Scenario: Export', '  Given a report', '  Then CSV downloads', '```'].join('\n');
  const added = computeSpecDiff('', gherkin);
  const addedHtml = renderDiffBlockHtml(added[0], renderInlineMarkdown);
  assert.ok(addedHtml.includes('class="spec-code spec-gherkin"'));
  assert.equal(count(addedHtml, 'sb-diff-line is-changed is-add'), 3);

  const removed = computeSpecDiff(gherkin, '');
  const removedHtml = renderDiffBlockHtml(removed[0], renderInlineMarkdown);
  assert.ok(removedHtml.includes('class="spec-code spec-gherkin"'));
  assert.equal(count(removedHtml, 'sb-diff-line is-changed is-del'), 3);
});

test('modified code block pairs gherkin aliases and diffs text code blocks line-by-line', () => {
  const oldMd = '```ts\nconst limit = 10;\nconst mode = "fast";\n```';
  const newMd = '```ts\nconst limit = 25;\nconst mode = "fast";\n```';
  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('class="spec-code" data-lang="ts"'));
  assert.equal(count(html, 'class="sb-diff-line'), 2);
  assert.equal(count(html, 'is-changed'), 1);
  assert.ok(html.includes('<del class="sb-diff-del">10;</del>'));
  assert.ok(html.includes('<ins class="sb-diff-add">25;</ins>'));

  const aliasDiff = computeSpecDiff(
    '```gherkin\nScenario: A\n  Given x\n```',
    '```feature\nScenario: A\n  Given y\n```'
  );
  assert.equal(aliasDiff.length, 1);
  assert.equal(aliasDiff[0].status, 'modified');
  assert.ok(aliasDiff[0].wordTokens);

  const mermaidDiff = computeSpecDiff(
    '```mermaid\ngraph TD\n  A --> B\n```',
    '```mermaid\ngraph TD\n  A --> C\n```'
  );
  assert.equal(mermaidDiff.length, 1);
  assert.equal(mermaidDiff[0].isDiagram, true);
  assert.equal(mermaidDiff[0].wordTokens, undefined);
});

test('added nested list renders structured ol/ul/li without raw markdown markers', () => {
  const md = [
    '1. Manage Monitoring Surveyor Account',
    '  - Allow Monitoring Surveyors (MS) to access the portal.',
    '  - Manage login and user permissions.',
    '2. Manage assigned loans',
    '  - View all assigned loans',
  ].join('\n');
  const diff = computeSpecDiff('', md);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'added');

  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('<ol><li><span class="sb-diff-line is-changed is-add"><ins class="sb-diff-add">Manage Monitoring Surveyor Account</ins></span>'));
  assert.ok(html.includes('<ul><li><span class="sb-diff-line is-changed is-add"><ins class="sb-diff-add">Allow Monitoring Surveyors (MS) to access the portal.</ins></span></li>'));
  assert.ok(!html.includes('>- Allow'));
  assert.ok(!html.includes('>1. Manage'));
  assert.equal(count(html, 'sb-diff-line is-changed is-add'), 5);
});

test('modified nested list and task list preserve list HTML and mark only changed items', () => {
  const oldMd = '1. Parent\n  - [ ] First task\n  - [x] Second task';
  const newMd = '1. Parent\n  - [ ] First task updated\n  - [x] Second task';
  const diff = computeSpecDiff(oldMd, newMd);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'modified');

  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('<ol><li><span class="sb-diff-line">Parent</span><ul>'));
  assert.ok(html.includes('<li class="spec-task">'));
  assert.ok(html.includes('type="checkbox" disabled class="spec-task-check"'));
  assert.ok(html.includes('type="checkbox" checked disabled class="spec-task-check"'));
  assert.equal(count(html, 'is-changed'), 1);
  assert.ok(html.includes('<ins class="sb-diff-add"> updated</ins>'));
});

test('removed list renders structured ul/li with del markers', () => {
  const diff = computeSpecDiff('- alpha\n- beta', '');
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'removed');

  const html = renderDiffBlockHtml(diff[0], renderInlineMarkdown);
  assert.ok(html.includes('<ul><li><span class="sb-diff-line is-changed is-del"><del class="sb-diff-del">alpha</del></span></li>'));
  assert.equal(count(html, 'sb-diff-line is-changed is-del'), 2);
});

