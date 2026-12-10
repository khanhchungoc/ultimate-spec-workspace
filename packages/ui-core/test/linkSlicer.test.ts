import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLocalMarkdownLink,
  sliceMarkdownByHeading,
  slugifyHeading,
} from '../src/markdown/linkSlicer.ts';

test('slugifyHeading strips inline markdown formatting and normalizes slugs', () => {
  assert.equal(slugifyHeading('Rule 1: Auth & Session'), 'rule-1-auth--session');
  assert.equal(
    slugifyHeading('**Bold** *Italic* `code` <u>Underline</u> [Target](./other.md#foo)'),
    'bold-italic-code-underline-target'
  );
  assert.equal(slugifyHeading('  --- API_V2 Overview ---  '), 'api_v2-overview');
  assert.equal(slugifyHeading(''), '');
});

test('parseLocalMarkdownLink handles external URLs, same-file fragments, and non-markdown files', () => {
  for (const url of [
    'https://example.com/docs#section',
    'http://localhost:3000/spec',
    'mailto:team@example.com',
    'tel:+15551234',
    'file:///C:/Users/demo/Spec%20Doc.docx',
  ]) {
    const parsed = parseLocalMarkdownLink(url, 'docs/spec.md');
    assert.deepEqual(parsed, {
      rawHref: url,
      targetPath: url,
      headingSlug: null,
      isSameFile: false,
      isExternal: true,
      isMarkdown: false,
    });
  }

  const sameFile = parseLocalMarkdownLink('#Rule%201%3A%20Login', 'docs/spec.md');
  assert.deepEqual(sameFile, {
    rawHref: '#Rule%201%3A%20Login',
    targetPath: 'docs/spec.md',
    headingSlug: 'rule-1-login',
    isSameFile: true,
    isExternal: false,
    isMarkdown: true,
  });

  const diagram = parseLocalMarkdownLink('./diagrams/flow.html#node', 'docs/spec.md');
  assert.equal(diagram.isExternal, false);
  assert.equal(diagram.isMarkdown, false);
  assert.equal(diagram.targetPath, 'docs/diagrams/flow.html');

  const empty = parseLocalMarkdownLink('   ', 'docs/spec.md');
  assert.equal(empty.isExternal, false);
  assert.equal(empty.isMarkdown, false);
  assert.equal(empty.isSameFile, false);
});

test('parseLocalMarkdownLink resolves relative paths and clamps traversal at workspace root', () => {
  const sibling = parseLocalMarkdownLink('./sibling.md', 'docs/sub/spec.md');
  assert.deepEqual(sibling, {
    rawHref: './sibling.md',
    targetPath: 'docs/sub/sibling.md',
    headingSlug: null,
    isSameFile: false,
    isExternal: false,
    isMarkdown: true,
  });

  const parent = parseLocalMarkdownLink('../other/doc.md#rule-1', 'docs/sub/spec.md');
  assert.deepEqual(parent, {
    rawHref: '../other/doc.md#rule-1',
    targetPath: 'docs/other/doc.md',
    headingSlug: 'rule-1',
    isSameFile: false,
    isExternal: false,
    isMarkdown: true,
  });

  const clamped = parseLocalMarkdownLink('../../../../escape/target.markdown#Top', 'docs/spec.md');
  assert.equal(clamped.targetPath, 'escape/target.markdown');
  assert.equal(clamped.headingSlug, 'top');
  assert.equal(clamped.isMarkdown, true);
  assert.equal(clamped.targetPath.includes('..'), false);

  const explicitSame = parseLocalMarkdownLink('./spec.md#sec-a', 'docs/spec.md');
  assert.equal(explicitSame.isSameFile, true);
  assert.equal(explicitSame.targetPath, 'docs/spec.md');
  assert.equal(explicitSame.headingSlug, 'sec-a');
});

test('sliceMarkdownByHeading includes nested subheadings and stops at same or higher heading', () => {
  const md = [
    '# Spec Root',
    '',
    '## **Rule 1**: Login',
    'Intro line.',
    '',
    '### Edge Cases',
    '- Empty password',
    '',
    '#### Audit Log',
    'Must log failure.',
    '',
    '## Rule 2: Logout',
    'Another section.',
    '',
    '# Appendix',
    'Final notes.',
  ].join('\n');

  const rule1 = sliceMarkdownByHeading(md, 'rule-1-login');
  assert.equal(rule1.found, true);
  assert.equal(rule1.headingTitle, '**Rule 1**: Login');
  assert.equal(rule1.startLine, 3);
  assert.equal(rule1.endLine, 11);
  assert.ok(rule1.slicedMarkdown.includes('### Edge Cases'));
  assert.ok(rule1.slicedMarkdown.includes('#### Audit Log'));
  assert.equal(rule1.slicedMarkdown.includes('## Rule 2: Logout'), false);

  const rule2 = sliceMarkdownByHeading(md, 'rule-2-logout');
  assert.equal(rule2.found, true);
  assert.equal(rule2.startLine, 12);
  assert.equal(rule2.endLine, 14);
  assert.equal(rule2.slicedMarkdown.includes('# Appendix'), false);

  const appendix = sliceMarkdownByHeading(md, 'appendix');
  assert.equal(appendix.found, true);
  assert.equal(appendix.startLine, 15);
  assert.equal(appendix.endLine, 16);
  assert.equal(appendix.slicedMarkdown, '# Appendix\nFinal notes.');
});

test('sliceMarkdownByHeading ignores headings inside fenced code blocks and handles missing slugs', () => {
  const md = [
    '# Overview',
    '',
    '```markdown',
    '## Fake Section',
    '```',
    '',
    '## Real Section',
    'Before tilde fence.',
    '~~~bash',
    '# Not a top-level heading',
    '## Not a sibling heading',
    '~~~',
    'After tilde fence.',
    '',
    '## Next Section',
    'End.',
  ].join('\n');

  const fake = sliceMarkdownByHeading(md, 'fake-section');
  assert.deepEqual(fake, {
    found: false,
    startLine: 1,
    endLine: 0,
    slicedMarkdown: '',
  });

  const real = sliceMarkdownByHeading(md, 'real-section');
  assert.equal(real.found, true);
  assert.equal(real.startLine, 7);
  assert.equal(real.endLine, 14);
  assert.ok(real.slicedMarkdown.includes('# Not a top-level heading'));
  assert.ok(real.slicedMarkdown.includes('After tilde fence.'));
  assert.equal(real.slicedMarkdown.includes('## Next Section'), false);

  const empty = sliceMarkdownByHeading(md, '');
  assert.equal(empty.found, false);
});
