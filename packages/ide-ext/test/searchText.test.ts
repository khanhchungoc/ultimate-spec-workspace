import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EXCLUDED_CODE_EXTENSIONS, MAX_INDEXED_SPEC_FILES, searchWorkspaceText } from '../src/searchText.ts';
import { EXCLUDED_CODE_EXTENSIONS as UI_CORE_EXCLUDED } from '../../ui-core/src/search.ts';

function withTempWorkspace(fn: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ba-spec-search-'));
  try {
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('EXCLUDED_CODE_EXTENSIONS stays in exact sync with ui-core SSOT', () => {
  assert.deepEqual([...EXCLUDED_CODE_EXTENSIONS].sort(), [...UI_CORE_EXCLUDED].sort());
});

test('indexed spec capacity is 10,000 and scope and folder filters work', () => {
  assert.equal(MAX_INDEXED_SPEC_FILES, 10_000);
  withTempWorkspace((root) => {
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/spec.md'), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'docs/code.ts'), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'needle', 'utf8');
    const files = ['docs/spec.md', 'docs/code.ts', 'notes.txt'];
    assert.deepEqual(searchWorkspaceText(root, files, 'needle').map((h) => h.path), ['docs/spec.md', 'notes.txt']);
    assert.deepEqual(searchWorkspaceText(root, files, 'needle', { scope: 'full' }).map((h) => h.path), ['docs/spec.md', 'docs/code.ts', 'notes.txt']);
    assert.deepEqual(searchWorkspaceText(root, files, 'needle', { scope: 'full', withinPath: 'docs' }).map((h) => h.path), ['docs/spec.md', 'docs/code.ts']);
  });
});

test('matches case-insensitively and tracks latest markdown headingSlug', () => {
  withTempWorkspace((root) => {
    const mdPath = path.join(root, 'docs', 'spec.md');
    fs.mkdirSync(path.dirname(mdPath), { recursive: true });
    fs.writeFileSync(
      mdPath,
      [
        '# Intro Overview',
        'Before any subheading: targetAlpha appears here.',
        '## Billing & Checkout',
        '```md',
        '# Fake Heading Inside Fence',
        '```',
        'Second mention of TARGETALPHA under Billing.',
      ].join('\n'),
      'utf8'
    );

    const hits = searchWorkspaceText(root, [mdPath], 'targetalpha');
    assert.equal(hits.length, 2);
    assert.deepEqual(hits[0], {
      path: 'docs/spec.md',
      line: 2,
      snippet: 'Before any subheading: targetAlpha appears here.',
      headingSlug: 'intro-overview',
    });
    assert.deepEqual(hits[1], {
      path: 'docs/spec.md',
      line: 7,
      snippet: 'Second mention of TARGETALPHA under Billing.',
      headingSlug: 'billing--checkout',
    });
  });
});

test('skips excluded code files while still searching specs and data files', () => {
  withTempWorkspace((root) => {
    const tsFile = path.join(root, 'app.ts');
    const pyFile = path.join(root, 'script.py');
    const jsonFile = path.join(root, 'config.json');
    const txtFile = path.join(root, 'notes.txt');
    fs.writeFileSync(tsFile, 'const needle = "uniqueToken";\n', 'utf8');
    fs.writeFileSync(pyFile, 'needle = "uniqueToken"\n', 'utf8');
    fs.writeFileSync(jsonFile, '{"name": "uniqueToken"}\n', 'utf8');
    fs.writeFileSync(txtFile, 'See uniqueToken in notes\n', 'utf8');

    const hits = searchWorkspaceText(root, [tsFile, pyFile, jsonFile, txtFile], 'uniqueToken');
    assert.deepEqual(
      hits.map((h) => h.path),
      ['config.json', 'notes.txt']
    );
  });
});

test('skips binary files (NUL byte, binary extension) and oversized files', () => {
  withTempWorkspace((root) => {
    const binNul = path.join(root, 'raw.dat');
    const pngFile = path.join(root, 'diagram.png');
    const bigFile = path.join(root, 'large.txt');
    const okFile = path.join(root, 'small.txt');

    fs.writeFileSync(binNul, Buffer.concat([Buffer.from('magicToken'), Buffer.from([0]), Buffer.from('tail')]));
    fs.writeFileSync(pngFile, 'magicToken fake png text', 'utf8');
    fs.writeFileSync(bigFile, `${'a'.repeat(500)} magicToken\n`, 'utf8');
    fs.writeFileSync(okFile, 'magicToken ok\n', 'utf8');

    const hits = searchWorkspaceText(root, [binNul, pngFile, bigFile, okFile], 'magicToken', {
      maxBytes: 256,
    });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].path, 'small.txt');
  });
});

test('respects limit, maxFiles, and caps long snippets around ~160 chars', () => {
  withTempWorkspace((root) => {
    const f1 = path.join(root, 'one.md');
    const f2 = path.join(root, 'two.md');
    const longLine = `${'x'.repeat(120)} MATCH_HERE ${'y'.repeat(120)}`;
    fs.writeFileSync(f1, `${longLine}\nmatch_here line 2\nmatch_here line 3\n`, 'utf8');
    fs.writeFileSync(f2, 'match_here in second file\n', 'utf8');

    const limited = searchWorkspaceText(root, [f1, f2], 'match_here', { limit: 2 });
    assert.equal(limited.length, 2);
    assert.ok(limited[0].snippet.includes('MATCH_HERE'));
    assert.ok(limited[0].snippet.length <= 162);

    const cappedFiles = searchWorkspaceText(root, [f1, f2], 'match_here', { maxFiles: 1 });
    assert.equal(cappedFiles.length, 3);
    assert.ok(cappedFiles.every((h) => h.path === 'one.md'));

    assert.deepEqual(searchWorkspaceText(root, [f1], '   '), []);
  });
});
