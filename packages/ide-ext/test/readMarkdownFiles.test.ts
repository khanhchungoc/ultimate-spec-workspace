import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MAX_MARKDOWN_BYTES, MAX_MARKDOWN_PATHS, isSpecInput, readMarkdownFiles } from '../src/readMarkdownFiles.ts';
import { isSpecInput as pageInput } from '../../ui-core/src/specSidecars.ts';
import { isReallyInside } from '../src/safeFiles.ts';

function workspace() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-md-'));
  const root = path.join(base, 'ws');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(base, 'x.md'), 'outside');
  const write = (name: string, text: string) => fs.writeFileSync(path.join(root, name), text);
  // Same checks as the extension host's resolver.
  const resolve = (rel: string) => {
    if (path.isAbsolute(rel)) return null;
    const file = path.resolve(root, rel);
    return isReallyInside(file, [root]) ? file : null;
  };
  return { base, root, write, resolve, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('reads Markdown files and leaves out what cannot be returned', async () => {
  const ws = workspace();
  try {
    ws.write('a.md', '# A');
    ws.write('b.MARKDOWN', '# B');
    ws.write('c.txt', 'text');
    ws.write('big.md', 'x'.repeat(MAX_MARKDOWN_BYTES + 1));
    ws.write('full.md', 'x'.repeat(MAX_MARKDOWN_BYTES));
    fs.mkdirSync(path.join(ws.root, 'dir.md'));
    const files = await readMarkdownFiles(
      ['a.md', 'missing.md', 'b.MARKDOWN', 'c.txt', 'big.md', 'full.md', 'dir.md', '../x.md', path.join(ws.base, 'x.md')],
      ws.resolve
    );
    assert.deepEqual(files.map((f) => f.path), ['a.md', 'b.MARKDOWN', 'big.md', 'full.md']);
    assert.equal(files[0].text, '# A');
    assert.equal(files[2].text, null, 'too large: no text');
  } finally {
    ws.cleanup();
  }
});

test('leaves out a link that leads out of the workspace', async (t) => {
  const ws = workspace();
  try {
    try {
      fs.symlinkSync(ws.base, path.join(ws.root, 'out'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      return t.skip('links are not allowed here');
    }
    assert.deepEqual(await readMarkdownFiles(['out/x.md'], ws.resolve), []);
  } finally {
    ws.cleanup();
  }
});

test('refuses a payload that is not a short list of paths', async () => {
  const none = () => null;
  await assert.rejects(readMarkdownFiles('a.md', none), /list of paths/);
  await assert.rejects(readMarkdownFiles([1], none), /list of paths/);
  await assert.rejects(readMarkdownFiles(Array(MAX_MARKDOWN_PATHS + 1).fill('a.md'), none), /at most/);
  assert.deepEqual(await readMarkdownFiles(Array(MAX_MARKDOWN_PATHS).fill('a.md'), none), []);
});

test('reads the same files as the spec detector asks for', () => {
  const paths = [
    'a.md', 'b.MARKDOWN', 'x/intents/intents.json', 'x/intents.json', 'backlog.config.yml', 'a/config.yml',
    'prd.json', 'a/PRD.json', 'my-prd.json', 'tickets.toml', 'a/tickets/tickets.toml', 'package.json', 'c.txt',
  ];
  for (const file of paths) assert.equal(isSpecInput(file), pageInput(file), file);
});
