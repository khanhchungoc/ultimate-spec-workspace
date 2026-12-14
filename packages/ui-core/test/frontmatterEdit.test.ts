import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYamlFrontmatter, renderFrontmatterValueHtml } from '../src/markdown/renderer.ts';
import { describeFieldNameProblem } from '../src/ui/frontmatterTable.ts';
import {
  addFrontmatterField,
  deleteFrontmatterField,
  formatPickedDate,
  parseDateValue,
  parseFrontmatterLineMeta,
  renameFrontmatterField,
  spliceFrontmatterList,
  spliceFrontmatterMultiline,
  spliceFrontmatterValue,
} from '../src/markdown/frontmatter.ts';

test('spliceFrontmatterValue preserves all other lines and LF/CRLF byte-for-byte', () => {
  const lf = [
    '---',
    '# header comment',
    'title: Old Title',
    'status: draft  # workflow state',
    'owner: Alice',
    '---',
    '',
    '# Body Heading',
    'status: should-not-change',
    '',
  ].join('\n');

  const updatedLf = spliceFrontmatterValue(lf, 'status', 'approved');
  assert.equal(
    updatedLf,
    [
      '---',
      '# header comment',
      'title: Old Title',
      'status: approved  # workflow state',
      'owner: Alice',
      '---',
      '',
      '# Body Heading',
      'status: should-not-change',
      '',
    ].join('\n')
  );

  const crlf = lf.replace(/\n/g, '\r\n');
  const updatedCrlf = spliceFrontmatterValue(crlf, 'title', 'New Title');
  assert.equal(
    updatedCrlf,
    [
      '---',
      '# header comment',
      'title: New Title',
      'status: draft  # workflow state',
      'owner: Alice',
      '---',
      '',
      '# Body Heading',
      'status: should-not-change',
      '',
    ].join('\r\n')
  );
});

test('spliceFrontmatterValue returns identical markdown on no-op', () => {
  const md = [
    '---',
    'title: "Alpha: Beta"',
    'status: draft',
    'empty:',
    '---',
    '',
    'Body',
  ].join('\n');

  assert.equal(spliceFrontmatterValue(md, 'status', 'draft'), md);
  assert.equal(spliceFrontmatterValue(md, 'title', 'Alpha: Beta'), md);
  assert.equal(spliceFrontmatterValue(md, 'empty', ''), md);
});

test('nested objects, block scalars, and lists are marked non-editable and return null on splice', () => {
  const md = [
    '---',
    'title: Spec',
    'meta:',
    '  author: Bob',
    '  team: Core',
    'summary: |',
    '  Line 1',
    '  Line 2',
    'abstract: >',
    '  Folded line',
    'tags:',
    '  - api',
    '  - v2',
    'inlineTags: [one, two]',
    '---',
    '',
    '# Doc',
  ].join('\n');

  const metas = parseFrontmatterLineMeta(md);
  const byKey = new Map(metas.map((m) => [m.key, m]));

  assert.equal(byKey.get('title')?.scalarEditable, true);
  assert.equal(byKey.get('meta')?.scalarEditable, false);
  assert.equal(byKey.get('summary')?.scalarEditable, false);
  assert.equal(byKey.get('abstract')?.scalarEditable, false);
  assert.equal(byKey.get('tags')?.scalarEditable, false);
  assert.equal(byKey.get('inlineTags')?.scalarEditable, false);
  assert.equal(byKey.has('author'), false);

  assert.equal(spliceFrontmatterValue(md, 'meta', 'x'), null);
  assert.equal(spliceFrontmatterValue(md, 'summary', 'x'), null);
  assert.equal(spliceFrontmatterValue(md, 'abstract', 'x'), null);
  assert.equal(spliceFrontmatterValue(md, 'tags', 'x'), null);
  assert.equal(spliceFrontmatterValue(md, 'inlineTags', 'x'), null);
  assert.equal(spliceFrontmatterValue(md, 'missing', 'x'), null);
});

test('spliceFrontmatterValue safely quotes values with special characters', () => {
  const md = ['---', 'title: Plain', 'note: OK', '---', '', 'Text'].join('\n');

  const withColon = spliceFrontmatterValue(md, 'title', 'Auth: Login Flow');
  assert.equal(withColon, ['---', 'title: "Auth: Login Flow"', 'note: OK', '---', '', 'Text'].join('\n'));

  const withHash = spliceFrontmatterValue(md, 'note', 'See #123');
  assert.equal(withHash, ['---', 'title: Plain', 'note: "See #123"', '---', '', 'Text'].join('\n'));

  const withSpaces = spliceFrontmatterValue(md, 'note', ' padded ');
  assert.equal(withSpaces, ['---', 'title: Plain', 'note: " padded "', '---', '', 'Text'].join('\n'));
});

test('returns empty meta and null splice when document has no valid frontmatter', () => {
  const noFm = '---\nJust a thematic break\n---\n';
  assert.deepEqual(parseFrontmatterLineMeta(noFm), []);
  assert.equal(spliceFrontmatterValue(noFm, 'title', 'X'), null);
});

test('adds fields to existing frontmatter and creates frontmatter when absent', () => {
  const existing = '---\ntitle: Spec\n---\n\nBody';
  assert.equal(addFrontmatterField(existing, 'status', 'draft'), '---\ntitle: Spec\nstatus: draft\n---\n\nBody');
  assert.equal(addFrontmatterField(existing, 'title', 'Other'), null);
  assert.equal(addFrontmatterField('Body', 'title', 'Spec'), '---\ntitle: Spec\n---\n\nBody');
  assert.equal(addFrontmatterField('Body', 'bad key', 'x'), null);
});

test('deletes scalar and block-list fields without touching body', () => {
  const md = ['---', 'title: Spec', 'tags:', '  - api', '  - v2', 'status: draft', '---', '', 'Body'].join('\n');
  assert.equal(deleteFrontmatterField(md, 'title'), ['---', 'tags:', '  - api', '  - v2', 'status: draft', '---', '', 'Body'].join('\n'));
  assert.equal(deleteFrontmatterField(md, 'tags'), ['---', 'title: Spec', 'status: draft', '---', '', 'Body'].join('\n'));
  assert.equal(deleteFrontmatterField(md, 'missing'), null);
});

test('delete keeps the blank line between fields and only removes the field itself', () => {
  const md = '---\ntitle: A\n\nstatus: d\n\n---\nBody';
  assert.equal(deleteFrontmatterField(md, 'title'), '---\n\nstatus: d\n\n---\nBody');
  assert.equal(deleteFrontmatterField(md, 'status'), '---\ntitle: A\n\n\n---\nBody');
  const list = '---\ntags:\n  - a\n\n  - b\n\nz: 1\n---\nBody';
  assert.equal(deleteFrontmatterField(list, 'tags'), '---\n\nz: 1\n---\nBody');
});

test('creating frontmatter keeps a leading BOM at the start of the file', () => {
  assert.equal(addFrontmatterField('﻿Body', 'id', '1'), '﻿---\nid: 1\n---\n\nBody');
});

test('details value html keeps status lozenge and tag styling', () => {
  assert.match(renderFrontmatterValueHtml({ key: 'status', text: 'Done' }), /spec-frontmatter-status/);
  assert.match(
    renderFrontmatterValueHtml({ key: 'created', text: '2026-12-31T14:30:00Z' }),
    /<span class="spec-frontmatter-date"><span class="spec-frontmatter-date-day">2026-12-31<\/span><span class="spec-frontmatter-date-time">14:30:00 Z<\/span><\/span>/
  );
  assert.match(
    renderFrontmatterValueHtml({ key: 'due', text: '2026-12-31' }),
    /<span class="spec-frontmatter-date"><span class="spec-frontmatter-date-day">2026-12-31<\/span><\/span>/
  );
  assert.match(renderFrontmatterValueHtml({ key: 'tags', items: ['api'] }), /spec-frontmatter-tag/);
  assert.equal(renderFrontmatterValueHtml({ key: 'title', text: 'A & B' }), 'A &amp; B');
});

test('adds a field above a given key, keeping that key\'s comment attached', () => {
  const md = '---\ntitle: A\n# who owns it\nowner: B\n---\nBody';
  assert.equal(
    addFrontmatterField(md, 'status', 'draft', 'owner'),
    '---\ntitle: A\nstatus: draft\n# who owns it\nowner: B\n---\nBody'
  );
  assert.equal(addFrontmatterField(md, 'status', 'draft', 'title'), '---\nstatus: draft\ntitle: A\n# who owns it\nowner: B\n---\nBody');
  assert.equal(addFrontmatterField(md, 'status', 'draft', 'missing'), '---\ntitle: A\n# who owns it\nowner: B\nstatus: draft\n---\nBody');
  assert.equal(addFrontmatterField(md, 'status', 'draft', null), '---\ntitle: A\n# who owns it\nowner: B\nstatus: draft\n---\nBody');
});

test('explains why a new field name is rejected', () => {
  assert.equal(describeFieldNameProblem(''), 'Enter a field name.');
  assert.match(describeFieldNameProblem('bad key'), /letters, numbers/);
  assert.match(describeFieldNameProblem('title'), /already exists/);
});

test('recognises ISO dates and date-times (including seconds/zone), and nothing else', () => {
  assert.deepEqual(parseDateValue('2026-12-31'), { input: 'date', pickerValue: '2026-12-31', sep: 'T', datePart: '2026-12-31' });
  assert.deepEqual(parseDateValue('2026-12-31T14:30'), { input: 'datetime-local', pickerValue: '2026-12-31T14:30', sep: 'T', datePart: '2026-12-31', timePart: '14:30' });
  assert.deepEqual(parseDateValue('2026-12-31 14:30'), { input: 'datetime-local', pickerValue: '2026-12-31T14:30', sep: ' ', datePart: '2026-12-31', timePart: '14:30' });
  assert.deepEqual(parseDateValue('2026-12-31T14:30:00Z'), { input: 'datetime-local', pickerValue: '2026-12-31T14:30', sep: 'T', datePart: '2026-12-31', timePart: '14:30:00Z', suffix: ':00Z' });
  assert.deepEqual(parseDateValue('2026-12-31T14:30+07:00'), { input: 'datetime-local', pickerValue: '2026-12-31T14:30', sep: 'T', datePart: '2026-12-31', timePart: '14:30+07:00', suffix: '+07:00' });
  for (const bad of ['', 'next Friday', '12/05/2026', '2026-02-30', '2026-13-01', '2026-12-31T25:00', '2026-12-31T14:60:00', '2026-12-31T14:30+25:00', '2026-1-5'])
    assert.equal(parseDateValue(bad), null, bad);
});

test('picked dates keep the file\'s separator and suffix and only change that line', () => {
  assert.equal(formatPickedDate('2026-12-31T14:30', ' '), '2026-12-31 14:30');
  assert.equal(formatPickedDate('2026-12-31T14:30', 'T'), '2026-12-31T14:30');
  assert.equal(formatPickedDate('2026-12-31T14:30', 'T', ':00Z'), '2026-12-31T14:30:00Z');
  const md = '---\ndue: 2026-12-31 # ship it\nowner: A\n---\nBody';
  assert.equal(spliceFrontmatterValue(md, 'due', formatPickedDate('2027-01-15', 'T')), '---\ndue: 2027-01-15 # ship it\nowner: A\n---\nBody');
});

const DOC = ['---', 'title: A', '# why', 'owner: Bo', 'tags:', '  - x', '  - y', 'due: 2026-01-01', '---', '', 'Body', ''].join('\n');

test('editing a list keeps its style, quotes items that need it and keeps the comment', () => {
  const inline = '---\ntags: [a, b] # keep\n---\n';
  assert.equal(spliceFrontmatterList(inline, 'tags', ['a', 'c d', 'e, f']), '---\ntags: [a, c d, "e, f"] # keep\n---\n');
  assert.equal(spliceFrontmatterList(inline, 'tags', []), '---\ntags: [] # keep\n---\n');
  assert.equal(spliceFrontmatterList(DOC, 'tags', ['x', 'z', 'w'])?.includes('tags:\n  - x\n  - z\n  - w\ndue'), true);
  assert.equal(spliceFrontmatterList(DOC, 'tags', [])?.includes('tags: []\ndue'), true);
  assert.equal(spliceFrontmatterList('---\r\ntags: [a]\r\n---\r\n', 'tags', ['b']), '---\r\ntags: [b]\r\n---\r\n');
  assert.equal(spliceFrontmatterList(DOC, 'missing', ['a']), null);
});

test('spliceFrontmatterMultiline edits nested YAML objects like typography while preserving indentation', () => {
  const md = [
    '---',
    'version: alpha',
    'typography:',
    '  headline-lg:',
    '    fontFamily: "Arial, sans-serif"',
    '    fontSize: "46px"',
    'spacing:',
    '  xs: "4px"',
    '---',
    '',
    '# Body',
    '',
  ].join('\n');

  const updated = spliceFrontmatterMultiline(
    md,
    'typography',
    'headline-lg:\n  fontFamily: "Inter, sans-serif"\n  fontSize: "48px"'
  );
  assert.equal(
    updated,
    [
      '---',
      'version: alpha',
      'typography:',
      '  headline-lg:',
      '    fontFamily: "Inter, sans-serif"',
      '    fontSize: "48px"',
      'spacing:',
      '  xs: "4px"',
      '---',
      '',
      '# Body',
      '',
    ].join('\n')
  );
  assert.equal(spliceFrontmatterMultiline(md, 'typography', ''), '---\nversion: alpha\ntypography: ""\nspacing:\n  xs: "4px"\n---\n\n# Body\n');
});

test('renameFrontmatterField renames a key in place and rejects invalid or duplicate keys', () => {
  const md = '---\ntitle: Hello # keep\ntypography:\n  size: 16px\n---\nBody';
  assert.equal(
    renameFrontmatterField(md, 'title', 'heading'),
    '---\nheading: Hello # keep\ntypography:\n  size: 16px\n---\nBody'
  );
  assert.equal(renameFrontmatterField(md, 'title', 'typography'), null);
  assert.equal(renameFrontmatterField(md, 'title', 'bad key!'), null);
  assert.equal(renameFrontmatterField(md, 'title', 'title'), md);
});

test('parseYamlFrontmatter reads body text for >-, >+, |-, |+, indent indicators, and inline comments', () => {
  const yaml = [
    'description: >-',
    '  First folded line',
    '  Second folded line',
    'notes: |- # literal strip',
    '  - bullet inside block scalar',
    '  - second bullet',
    'indented: >2-',
    '  Explicit indent text',
    'literalKeep: |+',
    '  Line A',
    '  Line B',
    'status: draft',
  ].join('\n');

  const { entries } = parseYamlFrontmatter(yaml);
  const byKey = new Map(entries.map((e) => [e.key, e]));

  assert.deepEqual(byKey.get('description'), {
    key: 'description',
    text: 'First folded line\nSecond folded line',
    multiline: true,
  });
  assert.deepEqual(byKey.get('notes'), {
    key: 'notes',
    text: '- bullet inside block scalar\n- second bullet',
    multiline: true,
  });
  assert.deepEqual(byKey.get('indented'), {
    key: 'indented',
    text: 'Explicit indent text',
    multiline: true,
  });
  assert.deepEqual(byKey.get('literalKeep'), {
    key: 'literalKeep',
    text: 'Line A\nLine B',
    multiline: true,
  });
  assert.deepEqual(byKey.get('status'), { key: 'status', text: 'draft' });

  const html = renderFrontmatterValueHtml(byKey.get('description')!);
  assert.match(html, /First folded line\nSecond folded line/);
  assert.doesNotMatch(html, /&gt;-/);
});

test('spliceFrontmatterMultiline preserves >- block scalar header when editing', () => {
  const md = ['---', 'description: >-', '  Old line 1', '  Old line 2', 'status: draft', '---', '', '# Body'].join('\n');
  assert.equal(
    spliceFrontmatterMultiline(md, 'description', 'New line 1\nNew line 2'),
    ['---', 'description: >-', '  New line 1', '  New line 2', 'status: draft', '---', '', '# Body'].join('\n')
  );
});

