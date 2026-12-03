import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownLinkFor, nameProblem, parentDir, relativePath } from '../src/ui/fileManage.ts';

test('relative path between folders', () => {
  assert.equal(relativePath('', 'docs/a.md'), './docs/a.md');
  assert.equal(relativePath('docs', 'docs/a.md'), './a.md');
  assert.equal(relativePath('docs/x', 'diagrams/f.mmd'), '../../diagrams/f.mmd');
  assert.equal(relativePath('docs/x', 'docs/y/b.md'), '../y/b.md');
});

test('copy relative path gives a Markdown link from the open file', () => {
  assert.equal(markdownLinkFor('docs/a.md', 'spec.md'), '[a.md](./docs/a.md)');
  assert.equal(markdownLinkFor('my docs/c d.md', 'docs/b.md'), '[c d.md](../my%20docs/c%20d.md)');
  assert.equal(markdownLinkFor('assets/logo.png', 'docs/b.md'), '![logo.png](../assets/logo.png)');
  assert.equal(markdownLinkFor('docs/a.md', ''), '[a.md](./docs/a.md)');
});

test('names and folders', () => {
  assert.equal(parentDir('a/b/c.md'), 'a/b');
  assert.equal(parentDir('c.md'), '');
  assert.equal(nameProblem('ok name.md'), null);
  assert.ok(nameProblem(''));
  assert.ok(nameProblem('a/b'));
  assert.ok(nameProblem('..'));
});

test('file list opens only spec files in the spec browser', async () => {
  const { isSpecBrowserFile } = await import('../src/previews/previewTypes.ts');
  for (const p of ['a.md', 'd/flow.mmd', 'x.html', 'pic.PNG', 'data.xlsx', 't.csv', 'mail.eml']) {
    assert.equal(isSpecBrowserFile(p), true, p);
  }
  for (const p of ['config.json', 'src/app.cs', 'main.js', 'run.log', 'brief.docx', 'Makefile', 'x.drawio']) {
    assert.equal(isSpecBrowserFile(p), false, p);
  }
});

test('placeMenu: below-right when it fits, else flips above / left, else clamps', async () => {
  const { placeMenu } = await import('../src/ui/fileManage.ts');
  const box = { boxW: 300, boxH: 400 };
  assert.deepEqual(placeMenu({ x: 20, y: 30, w: 100, h: 120, ...box }), { left: 20, top: 30, maxHeight: undefined });
  // no room below: bottom-left corner at the mouse
  assert.equal(placeMenu({ x: 20, y: 350, w: 100, h: 120, ...box }).top, 230);
  // no room right: right edge at the mouse
  assert.equal(placeMenu({ x: 280, y: 30, w: 100, h: 120, ...box }).left, 180);
  // fits neither way: clamped with margin
  const r = placeMenu({ x: 150, y: 200, w: 290, h: 390, ...box });
  assert.equal(r.left, 6);
  assert.equal(r.top, 6);
  // taller than the box: scrolls
  assert.equal(placeMenu({ x: 10, y: 10, w: 100, h: 500, ...box }).maxHeight, 392);
});
