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
const link = (key: string, text: string, files: readonly string[] = FILES, current = CURRENT) =>
  resolveFrontmatterLink(key, text, current, files);
const href = (key: string, text: string, files?: readonly string[], current?: string) =>
  link(key, text, files, current)?.href ?? null;

test('slash values link when the file exists, relative to the open file', () => {
  assert.deepEqual(link('epic', 'epics/EP-12-onboarding.md'), { href: 'epics/EP-12-onboarding.md' });
  assert.deepEqual(link('epic', 'epics/EP-12-onboarding.md#goals'), { href: 'epics/EP-12-onboarding.md#goals' });
  assert.deepEqual(link('epic', '../specs/glossary.md'), { href: '../specs/glossary.md' });
  assert.deepEqual(link('epic', 'epics/customer-onboarding'), { href: './epics/customer-onboarding.md' });
  assert.equal(link('epic', 'epics/'), null);
  assert.equal(link('epic', 'epics/some thing.md'), null);
  assert.equal(link('epic', 'epics/nothing-like-it.md'), null);
});

test('a path written from the workspace root still links, without a warning', () => {
  const files = ['product/specs/story.md', 'product/epics/EP-1.md'];
  assert.deepEqual(link('epic', 'product/epics/EP-1.md', files, 'product/specs/story.md'), { href: '../epics/EP-1.md' });
});

test('a moved file is found again and the warning says the path is out of date', () => {
  const files = ['specs/story.md', 'archive/2026/EP-12-onboarding.md'];
  const moved = link('epic', 'epics/EP-12-onboarding.md', files, 'specs/story.md');
  assert.equal(moved?.href, '../archive/2026/EP-12-onboarding.md');
  assert.match(moved?.warning ?? '', /"epics\/EP-12-onboarding.md" was not found; it may have moved\. Linking to archive\/2026\/EP-12-onboarding.md\./);
  // Same folder name, new parent folder: matched by the ending of the path.
  const reparented = link('epic', 'epics/EP-12.md#goals', ['specs/story.md', 'product/epics/EP-12.md'], 'specs/story.md');
  assert.equal(reparented?.href, '../product/epics/EP-12.md#goals');
  assert.ok(reparented?.warning);
});

test('web addresses link as they are', () => {
  assert.deepEqual(link('spec', 'https://example.com/a/b'), { href: 'https://example.com/a/b' });
  assert.equal(link('spec', 'javascript:alert(1)'), null);
});

test('an ID or a name links to the file it matches', () => {
  assert.deepEqual(link('epic', 'EP-12'), { href: './epics/EP-12-onboarding.md' });
  assert.equal(href('epic', 'ep-12'), './epics/EP-12-onboarding.md');
  assert.equal(href('epic', 'Customer Onboarding'), './epics/customer-onboarding.md');
  assert.equal(href('epic', 'customer_onboarding'), './epics/customer-onboarding.md');
});

test('with several matches the closest file wins and a warning lists the others', () => {
  const files = ['a/stories/s.md', 'a/EP-1-core.md', 'b/EP-1-core.md', 'archive/old/deep/EP-1-core.md'];
  const result = link('epic', 'EP-1', files, 'a/stories/s.md');
  assert.equal(result?.href, '../EP-1-core.md');
  assert.equal(
    result?.warning,
    '3 files match "EP-1". Linking to the closest: a/EP-1-core.md. Others: b/EP-1-core.md, archive/old/deep/EP-1-core.md.'
  );
});

test('equal distance still picks one, the same one every time', () => {
  const files = ['specs/s.md', 'x/overview.md', 'y/overview.md'];
  const first = link('related', 'overview', files, 'specs/s.md');
  const second = link('related', 'overview', [...files].reverse(), 'specs/s.md');
  assert.equal(first?.href, '../x/overview.md');
  assert.deepEqual(second, first);
  assert.match(first?.warning ?? '', /^2 files match "overview"\. Linking to the closest: x\/overview.md\. Others: y\/overview.md\.$/);
});

test('no link when nothing matches or the only match is the open file', () => {
  assert.equal(link('epic', 'EP-1'), null); // EP-12 / EP-120 are different IDs
  assert.equal(link('epic', 'EP-99'), null);
  assert.equal(link('related', 'us-01-sign-up'), null); // the file itself
  assert.equal(link('related', 'screens'), null); // not a Markdown file
});

test('labels and lozenge keys never become links', () => {
  assert.equal(link('title', 'Glossary'), null);
  assert.equal(link('status', 'glossary'), null);
  assert.equal(link('priority', 'glossary'), null);
  assert.equal(href('related', 'Glossary'), './glossary.md');
});

test('linked values render as page links, with a warning icon when the link is a best guess', () => {
  const entry = { key: 'epic', text: 'EP-12' };
  assert.equal(
    renderFrontmatterValueHtml(entry, link),
    '<a href="./epics/EP-12-onboarding.md" data-spec-link="true">EP-12</a>'
  );
  const warned = renderFrontmatterValueHtml({ key: 'related', text: 'overview' }, link);
  assert.match(warned, /<a href="\.\/docs\/a\/overview\.md" data-spec-link="true">overview<\/a><span class="spec-frontmatter-link-warn" role="img" title="2 files match &quot;overview&quot;/);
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

test('tag-like keys never link, even when a file has the same name', () => {
  const files = [...FILES, 'specs/c4.md', 'specs/gantt.md'];
  assert.equal(link('tags', 'c4', files), null);
  assert.equal(link('labels', 'gantt', files), null);
  assert.equal(link('Keywords', 'c4', files), null);
  assert.ok(link('diagram', 'c4', files));
});
