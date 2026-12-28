import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReferenceScanner, findReferencesInFiles, findReferencesInText } from '../src/references.ts';

test('matches inline markdown links, images, reference definitions, and HTML attributes', () => {
  const files = [
    {
      path: 'docs/guide.md',
      text: [
        '# Guide',
        'See [Auth Spec](../specs/auth.md) for details.',
        '![Diagram](../specs/auth.md)',
        '',
        '[auth-ref]: ../specs/auth.md#login-flow',
      ].join('\n'),
    },
    {
      path: 'diagrams/overview.html',
      text: [
        '<a href="../specs/auth.md?view=full#overview">Auth</a>',
        "<iframe src='/specs/auth.md'></iframe>",
      ].join('\n'),
    },
  ];

  const res = findReferencesInFiles(files, { targetPath: 'specs/auth.md' });
  assert.equal(res.totalMatches, 5);
  assert.equal(res.truncated, undefined);
  assert.deepEqual(res.groups, [
    {
      path: 'diagrams/overview.html',
      matches: [
        {
          line: 1,
          snippet: '<a href="../specs/auth.md?view=full#overview">Auth</a>',
          targetFragment: 'overview',
        },
        {
          line: 2,
          snippet: "<iframe src='/specs/auth.md'></iframe>",
        },
      ],
    },
    {
      path: 'docs/guide.md',
      matches: [
        { line: 2, snippet: 'See [Auth Spec](../specs/auth.md) for details.' },
        { line: 3, snippet: '![Diagram](../specs/auth.md)' },
        {
          line: 5,
          snippet: '[auth-ref]: ../specs/auth.md#login-flow',
          targetFragment: 'login-flow',
        },
      ],
    },
  ]);
});

test('matches frontmatter scalar and list path values and skips non-path keys', () => {
  const md = [
    '---',
    'title: "Auth Feature Spec"',
    'epic: specs/auth.md#goals',
    'parent: "../specs/auth.md"',
    'related:',
    '  - specs/auth.md#appendix',
    '  - other/file.md',
    '---',
    'Body without links.',
  ].join('\n');

  const matches = findReferencesInText('features/login.md', md, 'specs/auth.md');
  assert.deepEqual(matches, [
    { line: 3, snippet: 'epic: specs/auth.md#goals', targetFragment: 'goals' },
    { line: 4, snippet: 'parent: "../specs/auth.md"' },
    { line: 6, snippet: '- specs/auth.md#appendix', targetFragment: 'appendix' },
  ]);
});

test('handles relative, root-relative, angle-bracketed, URL-encoded paths, query, and fragments', () => {
  const md = [
    '1: [space](<my spec.md#First%20Heading>)',
    '2: [encoded](./my%20spec.md?mode=edit#Second)',
    '3: [root](/specs/my%20spec.md)',
    '4: [bare](specs/my%20spec.md#Third)',
  ].join('\n');

  const matches = findReferencesInText('specs/index.md', md, 'specs/my spec.md');
  assert.deepEqual(matches, [
    { line: 1, snippet: '1: [space](<my spec.md#First%20Heading>)', targetFragment: 'First Heading' },
    { line: 2, snippet: '2: [encoded](./my%20spec.md?mode=edit#Second)', targetFragment: 'Second' },
    { line: 3, snippet: '3: [root](/specs/my%20spec.md)' },
    { line: 4, snippet: '4: [bare](specs/my%20spec.md#Third)', targetFragment: 'Third' },
  ]);
});

test('skips self-references, external URLs, same-file anchors, and unmatched paths', () => {
  const selfMd = '[self](./auth.md) and [root](specs/auth.md) and [sec](#local)';
  assert.deepEqual(findReferencesInText('specs/auth.md', selfMd, 'specs/auth.md'), []);

  const externalAndOther = [
    '[web](https://example.com/specs/auth.md)',
    '[http](http://localhost/specs/auth.md)',
    '[mail](mailto:user@example.com?subject=auth.md)',
    '[tel](tel:+123456)',
    '[file](file:///specs/auth.md)',
    '[anchor](#auth.md)',
    '[sibling](other/auth.md)',
    '[partial](specs/sub-auth.md)',
    '[climb-too-far](../../specs/auth.md)',
  ].join('\n');
  assert.deepEqual(findReferencesInText('docs/note.md', externalAndOther, 'specs/auth.md'), []);
});

test('supports multi-root sourceRoot resolution and case-insensitive matching', () => {
  const files = [
    { path: 'repoA/docs/a.md', rootPrefix: 'repoA', text: '[ok](specs/Auth.md#top)' },
    { path: 'repoB/docs/b.md', rootPrefix: 'repoB', text: '[wrong-root](specs/Auth.md)' },
    { path: 'repoB/docs/c.md', rootPrefix: 'repoB', text: '[cross](../../repoA/specs/auth.md)' },
  ];

  const sensitive = findReferencesInFiles(files, { targetPath: 'repoA/specs/auth.md', caseInsensitive: false });
  assert.deepEqual(
    sensitive.groups.map((g) => g.path),
    ['repoB/docs/c.md']
  );

  const insensitive = findReferencesInFiles(files, { targetPath: 'repoA/specs/auth.md', caseInsensitive: true });
  assert.deepEqual(
    insensitive.groups.map((g) => g.path),
    ['repoA/docs/a.md', 'repoB/docs/c.md']
  );
});

test('caps long snippets around the match and marks truncated results when hitting maxMatches', () => {
  const longPad = 'x'.repeat(120);
  const longLine = `${longPad} see [target](auth.md#details) ${longPad}`;
  const scanner = createReferenceScanner({ targetPath: 'auth.md', maxMatches: 2 });
  assert.equal(scanner.scanFile({ path: 'a.md', text: `${longLine}\n[second](auth.md)` }), true);
  assert.equal(scanner.scanFile({ path: 'b.md', text: '[third](auth.md)' }), false);
  const res = scanner.finish();

  assert.equal(res.totalMatches, 2);
  assert.equal(res.truncated, true);
  assert.equal(res.groups.length, 1);
  assert.ok(res.groups[0].matches[0].snippet.length <= 162);
  assert.ok(res.groups[0].matches[0].snippet.includes('auth.md#details'));
});
