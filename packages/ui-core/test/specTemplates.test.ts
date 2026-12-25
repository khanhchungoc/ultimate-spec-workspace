import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecConfigYaml, serializeSpecConfigYaml } from '../../shared/src/specConfigYaml.ts';
import type { SpecFolderSetup } from '../../shared/src/specs.ts';
import { detectSpecs, parseSpecs } from '../src/specBoard.ts';
import { extractTemplateRule, inferParentRules } from '../src/specTemplates.ts';

test('folder-only parent example matches sibling folders and links nested child files', () => {
  const files = [
    { path: 'reqs/epic-01-oms/001-create-order.md', text: '# Create Order\n' },
    { path: 'reqs/epic-01-oms/002-cancel-order.md', text: '# Cancel Order\n' },
    { path: 'reqs/epic-02-billing/001-send-invoice.md', text: '# Send Invoice\n' },
    { path: 'notes/random.md', text: '# Random note\n' },
  ];
  const parsed = parseSpecs(files);
  const epicRule = extractTemplateRule('reqs/epic-01-oms', 'folder', parsed);
  const storyRule = extractTemplateRule('reqs/epic-01-oms/001-create-order.md', 'file', parsed);

  assert.equal(epicRule.exampleKind, 'folder');
  assert.equal(epicRule.unsure, false);
  assert.equal(storyRule.exampleKind, 'file');

  const templates = { epic: epicRule, story: storyRule };
  const parentRules = inferParentRules(templates, parsed);
  assert.equal(parentRules.length, 1);
  assert.equal(parentRules[0].kind, 'folderNesting');
  assert.equal(parentRules[0].parentLevel, 'epic');
  assert.equal(parentRules[0].childLevel, 'story');

  const items = detectSpecs(files, {
    autoDetect: false,
    templates,
    parentRules,
  });
  const epics = items.filter((i) => i.level === 'epic');
  const stories = items.filter((i) => i.level === 'story');
  assert.deepEqual(
    epics.map((e) => [e.key, e.path]),
    [
      ['reqs/epic-01-oms', null],
      ['reqs/epic-02-billing', null],
    ]
  );
  assert.equal(stories.length, 3);
  assert.equal(stories.find((s) => s.path === 'reqs/epic-01-oms/001-create-order.md')?.parent, 'reqs/epic-01-oms');
  assert.equal(stories.find((s) => s.path === 'reqs/epic-02-billing/001-send-invoice.md')?.parent, 'reqs/epic-02-billing');
  assert.equal(items.find((i) => i.path === 'notes/random.md'), undefined);
});

test('custom frontmatter field parent-child relationship is inferred and applied across files', () => {
  const files = [
    { path: 'epics/ep-01.md', text: '---\nid: EP-01\ntype: capability\n---\n# Checkout\n' },
    { path: 'epics/ep-02.md', text: '---\nid: EP-02\ntype: capability\n---\n# Search\n' },
    { path: 'work/t-101.md', text: '---\nid: T-101\ntype: deliverable\nparent_cap: EP-01\n---\n# Pay by card\n' },
    { path: 'work/t-102.md', text: '---\nid: T-102\ntype: deliverable\nparent_cap: EP-02\n---\n# Filter results\n' },
  ];
  const parsed = parseSpecs(files);
  const templates = {
    epic: extractTemplateRule('epics/ep-01.md', 'file', parsed),
    story: extractTemplateRule('work/t-101.md', 'file', parsed),
  };
  const parentRules = inferParentRules(templates, parsed);
  assert.equal(parentRules.length, 1);
  assert.equal(parentRules[0].kind, 'field');
  assert.equal(parentRules[0].fieldName, 'parentcap');

  const items = detectSpecs(files, { autoDetect: false, templates, parentRules });
  assert.equal(items.find((i) => i.path === 'work/t-101.md')?.parent, 'epics/ep-01.md');
  assert.equal(items.find((i) => i.path === 'work/t-102.md')?.parent, 'epics/ep-02.md');
});

test('Ignore folder rules override example templates', () => {
  const files = [
    { path: 'reqs/epic-01/001-a.md', text: '# A\n' },
    { path: 'reqs/epic-02/002-b.md', text: '# B\n' },
  ];
  const parsed = parseSpecs(files);
  const templates = {
    epic: extractTemplateRule('reqs/epic-01', 'folder', parsed),
    story: extractTemplateRule('reqs/epic-01/001-a.md', 'file', parsed),
  };
  const items = detectSpecs(files, {
    autoDetect: false,
    levels: { 'reqs/epic-02': 'ignore' },
    templates,
    parentRules: inferParentRules(templates, parsed),
  });
  assert.deepEqual(
    items.map((i) => i.key),
    ['reqs/epic-01', 'reqs/epic-01/001-a.md']
  );
});

test('.spec-explorer.yaml serializes with clear comments and round-trips cleanly', () => {
  const setup: SpecFolderSetup = {
    autoDetect: false,
    roots: ['requirements'],
    levels: { '_benchmark-logs': 'ignore', 'BA Agents': 'ignore' },
    templates: {
      epic: {
        examplePath: 'requirements/epic-01-oms',
        exampleKind: 'folder',
        fileNamePattern: '^epic-\\d+[-_]',
        folderPattern: 'requirements',
        enabledClues: ['fileName', 'folderPattern'],
        summary: 'Matches folders like "epic-*-*" inside "requirements"',
      },
      story: {
        examplePath: 'requirements/epic-01-oms/001-order.md',
        exampleKind: 'file',
        fileNamePattern: '^\\d+[-_.]',
        folderPattern: 'requirements/epic-*',
        frontmatterKeys: ['parentcap', 'owner'],
        enabledClues: ['fileName', 'folderPattern'],
        summary: 'Matches files like "<num>-*.md" in "requirements/epic-*"',
      },
    },
    parentRules: [
      {
        childLevel: 'story',
        parentLevel: 'epic',
        kind: 'folderNesting',
        summary: 'Stories live inside their Epic folder',
      },
    ],
  };

  const yaml = serializeSpecConfigYaml(setup);
  assert.match(yaml, /# Ultimate Spec Explorer/);
  assert.match(yaml, /autoDetect: false/);
  const parsed = parseSpecConfigYaml(yaml);
  assert.deepEqual(parsed, setup);
});
