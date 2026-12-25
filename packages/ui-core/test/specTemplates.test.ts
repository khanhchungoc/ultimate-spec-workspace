import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecConfigYaml, serializeSpecConfigYaml } from '../../shared/src/specConfigYaml.ts';
import type { SpecFolderSetup } from '../../shared/src/specs.ts';
import { detectSpecs, parseSpecs } from '../src/specBoard.ts';
import { describeRule, extractTemplateRule, fitExamples, inferParentRules } from '../src/specTemplates.ts';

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

test('examples win over the levels of folders and over framework rules, but not over Ignore', () => {
  const files = [
    { path: 'api/service-v1/service-v1.md', text: '# Service v1\n' },
    { path: 'api/service-v1/apis/get.md', text: '# Get\n' },
    { path: 'api/service-v2/service-v2.md', text: '# Service v2\n' },
    { path: 'api/old/old.md', text: '# Old\n' },
    { path: '.kiro/specs/login/requirements.md', text: '# Requirements\n\n### Requirement 1\n\n**User Story:** As a user, I want to log in\n' },
  ];
  const levels = { api: 'initiative', 'api/service-v1': 'initiative', 'api/old': 'ignore' } as const;
  const epic = extractTemplateRule('api/service-v1', 'folder', parseSpecs(files));
  const found = detectSpecs(files, { autoDetect: false, levels, templates: { epic } });
  assert.deepEqual(found.map((i) => [i.key, i.level]), [['api/service-v1', 'epic'], ['api/service-v2', 'epic']]);
  // The same rule before the first example: the page then shows only Include and Ignore.
  assert.deepEqual(detectSpecs(files, { autoDetect: false, levels }), []);
});

test('describeRule follows the clues that are on', () => {
  const rule = extractTemplateRule('reqs/epic-01-oms', 'folder', []);
  assert.equal(describeRule(rule), 'Every folder named like epic-<num>-*, in reqs');
  assert.equal(describeRule({ ...rule, enabledClues: ['folderPattern'] }), 'Every folder in reqs');
  assert.equal(describeRule({ ...rule, enabledClues: [] }), 'Only this folder');
});

test('a story example in the folder of one epic finds the stories of every epic', () => {
  const files = ['checkout', 'billing'].flatMap((name) => [
    { path: `reqs/${name}/work/pay.md`, text: '# Pay\n' },
    { path: `reqs/${name}/note.md`, text: '# Note\n' },
  ]);
  const parsed = parseSpecs(files);
  // The order of the picks does not matter.
  const templates = fitExamples({
    story: extractTemplateRule('reqs/checkout/work/pay.md', 'file', parsed),
    epic: extractTemplateRule('reqs/checkout', 'folder', parsed),
  });
  assert.equal(templates.story?.folderPattern, 'reqs/*/work');
  const items = detectSpecs(files, { autoDetect: false, templates, parentRules: inferParentRules(templates, parsed) });
  assert.deepEqual(
    items.filter((i) => i.level === 'story').map((i) => [i.key, i.parent]),
    [['reqs/billing/work/pay.md', 'reqs/billing'], ['reqs/checkout/work/pay.md', 'reqs/checkout']]
  );
  assert.equal(extractTemplateRule('api/service-v1/apis/get.md', 'file', []).folderPattern, 'api/service-v*/apis');
  assert.equal(extractTemplateRule('epics/booking/booking.epic.md', 'file', []).folderPattern, 'epics/*');
});

test('an epic file with the name of its folder also stands for the folder of any epic', () => {
  const files = ['booking', 'payment'].flatMap((name) => [
    { path: `specs/${name}/${name}.md`, text: `# Epic: ${name}\n` },
    { path: `specs/${name}/stories/create-${name}.md`, text: `# Story: create ${name}\n` },
  ]);
  const parsed = parseSpecs(files);
  const templates = fitExamples({
    epic: extractTemplateRule('specs/booking/booking.md', 'file', parsed),
    story: extractTemplateRule('specs/booking/stories/create-booking.md', 'file', parsed),
  });
  assert.equal(templates.story?.folderPattern, 'specs/*/stories');
  const items = detectSpecs(files, { autoDetect: false, templates, parentRules: inferParentRules(templates, parsed) });
  assert.deepEqual(
    items.filter((i) => i.level === 'story').map((i) => [i.key, i.parent]),
    [
      ['specs/booking/stories/create-booking.md', 'specs/booking/booking.md'],
      ['specs/payment/stories/create-payment.md', 'specs/payment/payment.md'],
    ]
  );
});

test('each example keeps its own level, and a wider example does not take it', () => {
  const files = ['docs/roadmap.md', 'docs/login.md', 'docs/pay.md', 'work/billing/a.md', 'work/search/b.md'].map((path) => ({ path, text: '# T\n' }));
  const parsed = parseSpecs(files);
  const templates = {
    initiative: extractTemplateRule('work/billing', 'folder', parsed),
    epic: extractTemplateRule('docs/roadmap.md', 'file', parsed),
    feature: extractTemplateRule('work/search', 'folder', parsed),
    story: extractTemplateRule('docs/login.md', 'file', parsed),
  };
  const levels = Object.fromEntries(detectSpecs(files, { autoDetect: false, templates }).map((i) => [i.key, i.level]));
  assert.deepEqual(levels, {
    'docs/roadmap.md': 'epic', 'docs/login.md': 'story', 'docs/pay.md': 'story', 'work/billing': 'initiative', 'work/search': 'feature',
  });
});

test('a number in a folder name matches only other numbers', () => {
  const files = ['docs/v2/login.md', 'docs/v1/pay.md', 'docs/vision/why.md'].map((path) => ({ path, text: '# T\n' }));
  const story = extractTemplateRule('docs/v2/login.md', 'file', parseSpecs(files));
  assert.deepEqual(detectSpecs(files, { autoDetect: false, templates: { story } }).map((i) => i.key).sort(), ['docs/v1/pay.md', 'docs/v2/login.md']);
});

test('the file about an epic folder is no story in it', () => {
  const files = ['checkout/checkout.md', 'checkout/README.md', 'checkout/pay.md', 'billing/billing.md', 'billing/send.md'].map((path) => ({ path: `epics/${path}`, text: '# T\n' }));
  const parsed = parseSpecs(files);
  const templates = fitExamples({
    epic: extractTemplateRule('epics/checkout', 'folder', parsed),
    story: extractTemplateRule('epics/checkout/pay.md', 'file', parsed),
  });
  const stories = detectSpecs(files, { autoDetect: false, templates }).filter((i) => i.level === 'story');
  assert.deepEqual(stories.map((i) => i.key).sort(), ['epics/billing/send.md', 'epics/checkout/pay.md']);
});

test('a location that was changed by hand stays when another example changes', () => {
  const story = { ...extractTemplateRule('docs/v2/login.md', 'file', []), folderPattern: 'docs/*' };
  const epic = extractTemplateRule('epics/checkout', 'folder', []);
  assert.equal(fitExamples({ story, epic }, { story }).story?.folderPattern, 'docs/*');
  // A learned one follows, and goes back when the epic is removed.
  const learned = extractTemplateRule('epics/checkout/pay.md', 'file', []);
  const fitted = fitExamples({ story: learned, epic }, { story: learned });
  assert.equal(fitted.story?.folderPattern, 'epics/*');
  assert.equal(fitExamples({ story: fitted.story! }, fitted).story?.folderPattern, 'epics/checkout');
});
