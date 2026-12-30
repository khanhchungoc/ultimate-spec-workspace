import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequestAborts, searchWorkspaceText } from '../src/searchText.ts';

async function withTempWorkspace(fn: (root: string) => Promise<void> | void): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ba-spec-search-'));
  try {
    await fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('scope and folder filters work; spec scope includes csv', async () => {
  await withTempWorkspace(async (root) => {
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/spec.md'), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'docs/code.ts'), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'data.csv'), 'needle', 'utf8');
    const files = ['docs/spec.md', 'docs/code.ts', 'notes.txt', 'data.csv'];
    assert.deepEqual(
      (await searchWorkspaceText(root, files, 'needle')).map((h) => h.path),
      ['docs/spec.md', 'notes.txt', 'data.csv']
    );
    assert.deepEqual(
      (await searchWorkspaceText(root, files, 'needle', { scope: 'full' })).map((h) => h.path),
      ['docs/spec.md', 'docs/code.ts', 'notes.txt', 'data.csv']
    );
    assert.deepEqual(
      (await searchWorkspaceText(root, files, 'needle', { scope: 'full', withinPath: 'docs' })).map((h) => h.path),
      ['docs/spec.md', 'docs/code.ts']
    );
  });
});

test('stops reading after maxFiles and skips files over maxBytes', async () => {
  await withTempWorkspace(async (root) => {
    for (const name of ['a.md', 'b.md', 'c.md']) fs.writeFileSync(path.join(root, name), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'big.md'), `needle ${'x'.repeat(100)}`, 'utf8');
    const files = ['big.md', 'a.md', 'b.md', 'c.md'];
    assert.deepEqual(
      (await searchWorkspaceText(root, files, 'needle', { maxFiles: 2, maxBytes: 50 })).map((h) => h.path),
      ['a.md', 'b.md']
    );
  });
});

test('matches case-insensitively and tracks latest markdown headingSlug', async () => {
  await withTempWorkspace(async (root) => {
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

    const hits = await searchWorkspaceText(root, [mdPath], 'targetalpha');
    assert.equal(hits.length, 2);
    assert.deepEqual(hits[0], {
      path: 'docs/spec.md',
      line: 2,
      snippet: 'Before any subheading: targetAlpha appears here.',
      headingSlug: 'intro-overview',
      headingTrail: ['Intro Overview'],
    });
    assert.deepEqual(hits[1], {
      path: 'docs/spec.md',
      line: 7,
      snippet: 'Second mention of TARGETALPHA under Billing.',
      headingSlug: 'billing--checkout',
      headingTrail: ['Intro Overview', 'Billing & Checkout'],
    });
  });
});

test('skips excluded code files while still searching specs and data files', async () => {
  await withTempWorkspace(async (root) => {
    const tsFile = path.join(root, 'app.ts');
    const pyFile = path.join(root, 'script.py');
    const jsonFile = path.join(root, 'config.json');
    const txtFile = path.join(root, 'notes.txt');
    fs.writeFileSync(tsFile, 'const needle = "uniqueToken";\n', 'utf8');
    fs.writeFileSync(pyFile, 'needle = "uniqueToken"\n', 'utf8');
    fs.writeFileSync(jsonFile, '{"name": "uniqueToken"}\n', 'utf8');
    fs.writeFileSync(txtFile, 'See uniqueToken in notes\n', 'utf8');

    const hits = await searchWorkspaceText(root, [tsFile, pyFile, jsonFile, txtFile], 'uniqueToken');
    assert.deepEqual(
      hits.map((h) => h.path),
      ['config.json', 'notes.txt']
    );
  });
});

test('skips binary files (NUL byte, binary extension) and oversized files', async () => {
  await withTempWorkspace(async (root) => {
    const binNul = path.join(root, 'raw.dat');
    const pngFile = path.join(root, 'diagram.png');
    const bigFile = path.join(root, 'large.txt');
    const okFile = path.join(root, 'small.txt');

    fs.writeFileSync(binNul, Buffer.concat([Buffer.from('magicToken'), Buffer.from([0]), Buffer.from('tail')]));
    fs.writeFileSync(pngFile, 'magicToken fake png text', 'utf8');
    fs.writeFileSync(bigFile, `${'a'.repeat(500)} magicToken\n`, 'utf8');
    fs.writeFileSync(okFile, 'magicToken ok\n', 'utf8');

    const hits = await searchWorkspaceText(root, [binNul, pngFile, bigFile, okFile], 'magicToken', {
      maxBytes: 256,
    });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].path, 'small.txt');
  });
});

test('respects limit, maxFiles, and caps long snippets around ~160 chars', async () => {
  await withTempWorkspace(async (root) => {
    const f1 = path.join(root, 'one.md');
    const f2 = path.join(root, 'two.md');
    const longLine = `${'x'.repeat(120)} MATCH_HERE ${'y'.repeat(120)}`;
    fs.writeFileSync(f1, `${longLine}\nmatch_here line 2\nmatch_here line 3\n`, 'utf8');
    fs.writeFileSync(f2, 'match_here in second file\n', 'utf8');

    const limited = await searchWorkspaceText(root, [f1, f2], 'match_here', { limit: 2 });
    assert.equal(limited.length, 2);
    assert.ok(limited[0].snippet.includes('MATCH_HERE'));
    assert.ok(limited[0].snippet.length <= 162);

    const cappedFiles = await searchWorkspaceText(root, [f1, f2], 'match_here', { maxFiles: 1 });
    assert.equal(cappedFiles.length, 3);
    assert.ok(cappedFiles.every((h) => h.path === 'one.md'));

    assert.deepEqual(await searchWorkspaceText(root, [f1], '   '), []);
  });
});

test('returns empty array immediately when AbortSignal is aborted', async () => {
  await withTempWorkspace(async (root) => {
    const f1 = path.join(root, 'a.md');
    const f2 = path.join(root, 'b.md');
    fs.writeFileSync(f1, 'cancelMe here\n', 'utf8');
    fs.writeFileSync(f2, 'cancelMe also here\n', 'utf8');

    const ac = new AbortController();
    ac.abort();
    const hits = await searchWorkspaceText(root, [f1, f2], 'cancelMe', { signal: ac.signal });
    assert.deepEqual(hits, []);
  });
});

test('fast-reject skips non-matching files while preserving case-insensitive line numbers and headingSlug across batches', async () => {
  await withTempWorkspace(async (root) => {
    const files: string[] = [];
    for (let i = 0; i < 20; i++) {
      const name = `doc-${String(i).padStart(2, '0')}.md`;
      const full = path.join(root, name);
      if (i === 3) {
        fs.writeFileSync(
          full,
          ['# First Section', 'unrelated line', '## Deep Topic', 'Found MiXeDcAsE_Needle on line 4'].join('\n'),
          'utf8'
        );
      } else if (i === 18) {
        fs.writeFileSync(
          full,
          ['# Later Batch', 'line 2', 'MIXEDCASE_NEEDLE on line 3'].join('\n'),
          'utf8'
        );
      } else {
        fs.writeFileSync(full, `# Heading ${i}\nNothing matching in file ${i}\n`, 'utf8');
      }
      files.push(name);
    }

    const hits = await searchWorkspaceText(root, files, 'mixedcase_needle');
    assert.deepEqual(hits, [
      {
        path: 'doc-03.md',
        line: 4,
        snippet: 'Found MiXeDcAsE_Needle on line 4',
        headingSlug: 'deep-topic',
        headingTrail: ['First Section', 'Deep Topic'],
      },
      {
        path: 'doc-18.md',
        line: 3,
        snippet: 'MIXEDCASE_NEEDLE on line 3',
        headingSlug: 'later-batch',
        headingTrail: ['Later Batch'],
      },
    ]);
  });
});

test('headingTrail strips simple Markdown and resets on sibling/parent headings', async () => {
  await withTempWorkspace(async (root) => {
    const mdPath = path.join(root, 'guide.md');
    fs.writeFileSync(
      mdPath,
      [
        '# **Payments** Guide',
        '## `POST /orders` endpoint',
        '### [Billing API](./billing.md) rules',
        'Hit alphaToken deep.',
        '## Refunds',
        'Hit alphaToken after reset.',
      ].join('\n'),
      'utf8'
    );
    const hits = await searchWorkspaceText(root, [mdPath], 'alphatoken');
    assert.deepEqual(hits.map((h) => h.headingTrail), [
      ['Payments Guide', 'POST /orders endpoint', 'Billing API rules'],
      ['Payments Guide', 'Refunds'],
    ]);
  });
});


test('cancelling one search request leaves the others running', () => {
  const aborts = createRequestAborts();
  const first = aborts.start(1);
  const second = aborts.start(2);
  aborts.cancel(1);
  assert.equal(first.aborted, true);
  assert.equal(second.aborted, false);
  aborts.abortAll();
  assert.equal(second.aborted, true);
});

test('keeps the folder name in the path of a hit with several workspace folders', async () => {
  await withTempWorkspace(async (root) => {
    fs.mkdirSync(path.join(root, 'one'));
    fs.mkdirSync(path.join(root, 'two'));
    fs.writeFileSync(path.join(root, 'one', 'a.md'), 'needle', 'utf8');
    fs.writeFileSync(path.join(root, 'two', 'b.md'), 'needle', 'utf8');
    const files = [
      { absPath: path.join(root, 'one', 'a.md'), relPath: 'One/a.md' },
      { absPath: path.join(root, 'two', 'b.md'), relPath: 'Two/b.md' },
    ];
    const tabRoot = path.join(root, 'one');
    assert.deepEqual(
      (await searchWorkspaceText(tabRoot, files, 'needle')).map((h) => h.path),
      ['One/a.md', 'Two/b.md']
    );
    assert.deepEqual(
      (await searchWorkspaceText(tabRoot, files, 'needle', { withinPath: 'Two' })).map((h) => h.path),
      ['Two/b.md']
    );
  });
});
