import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCLUDED_CODE_EXTENSIONS,
  isExcludedCodeFile,
  isSpecSearchFile,
  isWithinSearchPath,
  matchRanges,
  sortSuggestGroups,
  fuzzyScore,
  suggest,
  extractHeadingsFromMarkdown,
  type SearchHeading,
  type SuggestGroup,
  type TextHit,
} from '../src/search.ts';
import type { Bookmark } from '../src/bookmarks.ts';

test('isExcludedCodeFile excludes code files and allows spec/doc/data files', () => {
  for (const codePath of [
    'src/app.ts',
    'src/View.TSX',
    'lib\\helper.cs',
    'scripts/build.py',
    'pkg/main.go',
    'native/core.cpp',
    'styles/theme.scss',
    'query/schema.graphql',
  ]) {
    assert.equal(isExcludedCodeFile(codePath), true, `expected excluded: ${codePath}`);
  }

  for (const allowedPath of [
    'specs/auth.md',
    'README.markdown',
    'notes.txt',
    'config/app.json',
    'openapi.yaml',
    'openapi.yml',
    'diagram.drawio',
    'flow.bpmn',
    'rules.dmn',
    'chart.mmd',
    'export.csv',
    'report.pdf',
    'page.html',
    'mail.eml',
    'Makefile',
    '.gitignore',
  ]) {
    assert.equal(isExcludedCodeFile(allowedPath), false, `expected allowed: ${allowedPath}`);
  }

  assert.equal(EXCLUDED_CODE_EXTENSIONS.has('.ts'), true);
  assert.equal(EXCLUDED_CODE_EXTENSIONS.has('.md'), false);
});

test('fuzzyScore ranks exact/prefix/basename/word-boundary matches higher and rejects non-subsequences', () => {
  assert.deepEqual(fuzzyScore('', 'specs/auth.md'), { score: 0, indices: [] });
  assert.equal(fuzzyScore('xyz', 'specs/auth.md'), null);

  const exact = fuzzyScore('auth.md', 'specs/auth.md');
  const prefix = fuzzyScore('auth', 'specs/auth-flow.md');
  const scattered = fuzzyScore('auth', 'a/u/t/h/readme.md');
  assert.ok(exact && prefix && scattered);
  assert.ok(exact.score > prefix.score);
  assert.ok(prefix.score > scattered.score);

  const camel = fuzzyScore('ac', 'specs/authConfig.md');
  const plain = fuzzyScore('ac', 'specs/arch.md');
  assert.ok(camel && plain);
  assert.deepEqual(camel.indices, [6, 10]);
  assert.ok(camel.score > plain.score);

  // Contiguous substring matches must always outrank scattered word-boundary fuzzy matches.
  const basenameSub = fuzzyScore('srs', 'docs/my-srs.md');
  const pathSub = fuzzyScore('srs', 'archive/srs-docs/overview.md');
  const wordBoundaryFuzzy = fuzzyScore('srs', 'project/service-rules-summary.md');
  assert.ok(basenameSub && pathSub && wordBoundaryFuzzy);
  assert.ok(basenameSub.score > pathSub.score);
  assert.ok(pathSub.score > wordBoundaryFuzzy.score);
});

test('suggest empty query returns bookmarks and recents (excluding code files) with files fallback', () => {
  const bm: Bookmark = {
    id: 'bm-1',
    absPath: '/w/src/app.ts',
    kind: 'file',
    label: 'App Entry',
    createdAt: 1,
  };

  const withRecents = suggest('   ', {
    files: ['specs/a.md', 'src/index.ts'],
    recents: ['src/ignored.ts', 'specs/recent.md'],
    bookmarks: [{ bookmark: bm, relPath: 'src/app.ts' }],
  });

  assert.deepEqual(
    withRecents.map((g) => g.kind),
    ['files', 'bookmarks']
  );
  // Explicitly bookmarked code files remain visible in bookmarks group.
  assert.equal(withRecents[1].items[0].bookmarkId, 'bm-1');
  // Code files are excluded from recent files.
  assert.deepEqual(
    withRecents[0].items.map((i) => i.path),
    ['specs/recent.md']
  );

  const fallback = suggest('', {
    files: ['src/code.ts', 'specs/first.md', 'specs/second.md'],
    recents: ['src/only-code.ts'],
  });
  assert.deepEqual(
    fallback.map((g) => g.kind),
    ['files']
  );
  assert.deepEqual(
    fallback[0].items.map((i) => i.path),
    ['specs/first.md', 'specs/second.md']
  );
});

test('suggest non-empty query returns ordered groups, filters code files, boosts recents, caps per group', () => {
  const bookmarks: { bookmark: Bookmark; relPath?: string; missing?: boolean }[] = [
    {
      bookmark: {
        id: 'bm-auth',
        absPath: '/w/specs/auth.md',
        kind: 'file',
        label: 'Auth Spec',
        anchor: { headingSlug: 'oauth-flow' },
        createdAt: 1,
      },
      relPath: 'specs/auth.md',
    },
  ];
  const headings: SearchHeading[] = [
    { path: 'specs/auth.md', text: 'Auth Overview', slug: 'auth-overview', depth: 2 },
    { path: 'src/auth.ts', text: 'Auth Helper', slug: 'auth-helper', depth: 2 },
  ];
  const textHits: TextHit[] = [
    { path: 'specs/billing.md', line: 12, snippet: 'Uses auth token for webhook', headingSlug: 'webhooks' },
    { path: 'src/auth.ts', line: 4, snippet: 'export function auth()' },
  ];

  const groups = suggest('auth', {
    files: ['specs/auth.md', 'specs/auth-v2.md', 'src/auth.ts'],
    recents: ['specs/auth-v2.md'],
    bookmarks,
    headings,
    textHits,
    maxPerGroup: 1,
  });

  assert.deepEqual(
    groups.map((g) => g.kind),
    ['files', 'headings', 'text', 'bookmarks']
  );
  assert.equal(groups[0].items.length, 1);
  assert.equal(groups[0].items[0].path, 'specs/auth-v2.md');
  assert.deepEqual(
    groups[1].items.map((i) => i.path),
    ['specs/auth.md']
  );
  assert.deepEqual(
    groups[2].items.map((i) => i.path),
    ['specs/billing.md']
  );
  assert.equal(groups[2].items[0].line, 12);
  assert.equal(groups[3].items.length, 1);
  assert.equal(groups[3].items[0].headingSlug, 'oauth-flow');
});

test('extractHeadingsFromMarkdown ignores fenced code blocks and matches slugifyHeading', () => {
  const md = [
    '# Overview & Setup',
    '',
    '```md',
    '## Not A Heading',
    '```',
    '',
    '~~~markdown',
    '### Also Ignored',
    '~~~',
    '',
    '## [API](https://example.com) `v2` ###',
    '### Deep Dive',
  ].join('\n');

  const headings = extractHeadingsFromMarkdown('specs/guide.md', md);
  assert.deepEqual(headings, [
    { path: 'specs/guide.md', text: 'Overview & Setup', slug: 'overview--setup', depth: 1 },
    { path: 'specs/guide.md', text: '[API](https://example.com) `v2`', slug: 'api-v2', depth: 2 },
    { path: 'specs/guide.md', text: 'Deep Dive', slug: 'deep-dive', depth: 3 },
  ]);
});

test('isSpecSearchFile allows spec and data files (including csv) and rejects code, binaries and bare names', () => {
  for (const f of ['a.md', 'docs/b.MMD', 'data.csv', 'rows.tsv', 'conf.yaml', 'mail.eml', 'page.html']) {
    assert.equal(isSpecSearchFile(f), true, f);
  }
  for (const f of ['a.ts', 'img.png', 'LICENSE', '.gitignore', 'scripts/run.py']) {
    assert.equal(isSpecSearchFile(f), false, f);
  }
});

test('matchRanges finds every case-insensitive literal occurrence', () => {
  assert.deepEqual(matchRanges('Login login LOGIN', 'login'), [
    { start: 0, end: 5 },
    { start: 6, end: 11 },
    { start: 12, end: 17 },
  ]);
  assert.deepEqual(matchRanges('abc', '   '), []);
  assert.deepEqual(matchRanges('abc', 'x'), []);
});

test('isWithinSearchPath respects folder boundaries and slash variants', () => {
  assert.equal(isWithinSearchPath('docs/a.md', 'docs'), true);
  assert.equal(isWithinSearchPath('docs/a.md', '/docs/'), true);
  assert.equal(isWithinSearchPath('docs\\a.md', 'docs'), true);
  assert.equal(isWithinSearchPath('docs2/a.md', 'docs'), false);
  assert.equal(isWithinSearchPath('docs', 'docs'), true);
  assert.equal(isWithinSearchPath('anything.md', ''), true);
  assert.equal(isWithinSearchPath('anything.md', undefined), true);
});

test('suggest limits to withinPath and hides code files only in spec scope', () => {
  const input = {
    files: ['docs/a.md', 'docs/run.ts', 'other/a.md'],
    folders: ['docs', 'other'],
  };
  const flat = (scope: 'spec' | 'full') =>
    suggest('a', { ...input, scope, withinPath: 'docs' })
      .flatMap((g) => g.items)
      .map((i) => i.path)
      .sort();
  assert.deepEqual(flat('spec'), ['docs/a.md']);
  assert.ok(flat('full').includes('docs/a.md'));
  assert.ok(!flat('full').some((p) => p.startsWith('other')));
});

test('suggest folder limit also filters bookmarks, headings and text hits; full scope keeps code text hits', () => {
  const bm = (id: string, relPath?: string) => ({
    bookmark: { id, absPath: `/w/${relPath ?? 'gone'}`, kind: 'file', label: `note ${id}`, createdAt: 1 } as Bookmark,
    relPath,
  });
  const input = {
    files: [],
    withinPath: 'docs',
    bookmarks: [bm('in', 'docs/a.md'), bm('out', 'other/a.md'), bm('gone')],
    headings: [
      { path: 'docs/a.md', text: 'note in', slug: 'note-in', depth: 1 },
      { path: 'other/a.md', text: 'note out', slug: 'note-out', depth: 1 },
    ],
    textHits: [
      { path: 'docs/a.md', line: 1, snippet: 'note in docs' },
      { path: 'docs/run.ts', line: 2, snippet: 'note in code' },
      { path: 'other/a.md', line: 3, snippet: 'note elsewhere' },
    ],
  };
  const paths = (scope: 'spec' | 'full') =>
    suggest('note', { ...input, scope }).flatMap((g) => g.items.map((i) => `${g.kind}:${i.path}`));
  assert.deepEqual(paths('spec').filter((p) => p.startsWith('bookmarks:')), ['bookmarks:docs/a.md']);
  assert.deepEqual(paths('spec').filter((p) => p.startsWith('headings:')), ['headings:docs/a.md']);
  assert.deepEqual(paths('spec').filter((p) => p.startsWith('text:')), ['text:docs/a.md']);
  assert.deepEqual(paths('full').filter((p) => p.startsWith('text:')).sort(), ['text:docs/a.md', 'text:docs/run.ts']);
});

test('plain words match names only; typed paths match the whole path', () => {
  const input = {
    files: ['specs/reference/glossary.md', 'specs/spec-notes.md'],
    folders: ['specs', 'specs/reference'],
    headings: [{ path: 'specs/overview.md', text: 'Screens', slug: 'screens', depth: 2 }],
    bookmarks: [
      {
        bookmark: { id: 'b', absPath: '/w/specs/pw.md', kind: 'file', label: 'Passwords', createdAt: 1 } as Bookmark,
        relPath: 'specs/pw.md',
      },
    ],
  };
  const byKind = (query: string) =>
    Object.fromEntries(suggest(query, input).map((g) => [g.kind, g.items.map((i) => i.path)]));

  // "spec" appears in other items only through a parent folder, so only name matches remain.
  assert.deepEqual(byKind('spec'), { folders: ['specs'], files: ['specs/spec-notes.md'] });
  // A typed path matches the whole path.
  assert.deepEqual(byKind('specs/gloss').files, ['specs/reference/glossary.md']);
});

test('sortSuggestGroups orders folders, files, headings, text, bookmarks', () => {
  const g = (kind: SuggestGroup['kind']): SuggestGroup => ({ kind, title: kind, items: [] });
  assert.deepEqual(
    sortSuggestGroups([g('bookmarks'), g('text'), g('files'), g('headings'), g('folders')]).map((x) => x.kind),
    ['folders', 'files', 'headings', 'text', 'bookmarks']
  );
});

test('suggest keeps up to 30 results per group and reports the full total', () => {
  const files = Array.from({ length: 45 }, (_, i) => `docs/note-${i}.md`);
  const [group] = suggest('note', { files });
  assert.equal(group.items.length, 30);
  assert.equal(group.total, 45);
});
