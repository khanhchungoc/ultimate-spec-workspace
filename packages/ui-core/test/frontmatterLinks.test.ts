import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFrontmatterLink } from '../src/markdown/frontmatterLinks.ts';
import {
  parseYamlFrontmatter,
  priorityTone,
  renderFrontmatterValueHtml,
  statusTone,
} from '../src/markdown/renderer.ts';

const FILES = [
  'specs/us-01-sign-up.md',
  'specs/epics/EP-12-onboarding.md',
  'specs/epics/EP-120-billing.md',
  'specs/epics/customer-onboarding.md',
  'specs/glossary.md',
  'specs/docs/a/overview.md',
  'specs/docs/b/overview.md',
  'specs/screens.png',
];
const CURRENT = 'specs/us-01-sign-up.md';
const link = (key: string, text: string) => resolveFrontmatterLink(key, text, CURRENT, FILES);

test('slash values link when the file exists, relative to the open file', () => {
  assert.equal(link('epic', 'epics/EP-12-onboarding.md'), 'epics/EP-12-onboarding.md');
  assert.equal(link('epic', 'epics/EP-12-onboarding.md#goals'), 'epics/EP-12-onboarding.md#goals');
  assert.equal(link('epic', '../specs/glossary.md'), '../specs/glossary.md');
  assert.equal(link('epic', 'epics/customer-onboarding'), 'epics/customer-onboarding.md');
  assert.equal(link('epic', 'epics/missing.md'), null);
  assert.equal(link('epic', 'epics/'), null);
  assert.equal(link('epic', 'epics/some thing.md'), null);
});

test('web addresses link as they are', () => {
  assert.equal(link('spec', 'https://example.com/a/b'), 'https://example.com/a/b');
  assert.equal(link('spec', 'javascript:alert(1)'), null);
});

test('an ID or a name links to the one file it matches', () => {
  assert.equal(link('epic', 'EP-12'), './epics/EP-12-onboarding.md');
  assert.equal(link('epic', 'ep-12'), './epics/EP-12-onboarding.md');
  assert.equal(link('epic', 'Customer Onboarding'), './epics/customer-onboarding.md');
  assert.equal(link('epic', 'customer_onboarding'), './epics/customer-onboarding.md');
});

test('no link when nothing matches, more than one file matches, or it is the open file', () => {
  assert.equal(link('epic', 'EP-1'), null); // EP-12 / EP-120 are different IDs
  assert.equal(link('epic', 'EP-99'), null);
  assert.equal(link('related', 'overview'), null); // two files named overview.md
  assert.equal(link('related', 'us-01-sign-up'), null); // the file itself
  assert.equal(link('related', 'screens'), null); // not a Markdown file
});

test('labels and lozenge keys never become links', () => {
  assert.equal(link('title', 'Glossary'), null);
  assert.equal(link('status', 'glossary'), null);
  assert.equal(link('priority', 'glossary'), null);
  assert.equal(link('related', 'Glossary'), './glossary.md');
});

test('linked values render as page links, in lists too', () => {
  const entry = { key: 'epic', text: 'EP-12' };
  assert.equal(
    renderFrontmatterValueHtml(entry, link),
    '<a href="./epics/EP-12-onboarding.md" data-spec-link="true">EP-12</a>'
  );
  assert.match(
    renderFrontmatterValueHtml({ key: 'related', items: ['Glossary', 'nothing'] }, link),
    /<span class="spec-frontmatter-tag" data-tone="\d"><a href=".\/glossary.md" data-spec-link="true">Glossary<\/a><\/span>.*<span class="spec-frontmatter-tag" data-tone="\d">nothing<\/span>/
  );
  assert.equal(renderFrontmatterValueHtml(entry), 'EP-12');
});

test('priority colours only a fixed list; everything else stays neutral', () => {
  for (const v of ['P0', 'p1', 'Blocker', 'Critical', 'Highest', 'Urgent', 'P1 - Critical']) assert.equal(priorityTone(v), 'blocked', v);
  for (const v of ['P2', 'High']) assert.equal(priorityTone(v), 'waiting', v);
  for (const v of ['P3', 'Medium']) assert.equal(priorityTone(v), 'active', v);
  for (const v of ['P4', 'Low', 'Lowest', 'Must', 'Should', '1', '', 'Highly recommended']) assert.equal(priorityTone(v), 'neutral', v);
});

test('status colours only a fixed list, matching the whole value', () => {
  assert.equal(statusTone('Done'), 'done');
  assert.equal(statusTone('In-Review'), 'active');
  assert.equal(statusTone('on_hold'), 'waiting');
  assert.equal(statusTone('Blocked'), 'blocked');
  assert.equal(statusTone('Not blocked'), 'neutral');
  assert.equal(statusTone('Draft'), 'neutral');
});

test('inline lists keep commas inside quotes', () => {
  const [tags] = parseYamlFrontmatter('tags: [a, "b, c", \'d, e\', f]').entries;
  assert.deepEqual(tags.items, ['a', 'b, c', 'd, e', 'f']);
  assert.deepEqual(parseYamlFrontmatter('tags: []').entries[0].items, []);
  assert.equal(parseYamlFrontmatter('tags: a, b, c').entries[0].items, undefined);
});
