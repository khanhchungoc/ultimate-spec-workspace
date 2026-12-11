import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TREE_SPACER_HTML,
  getFileTreeIconTone,
  treeChevronHtml,
  treeFileIconHtml,
  treeIndentStep,
  treeRowPadding,
} from '../src/ui/icons.ts';

test('getFileTreeIconTone groups extensions by type', () => {
  const cases: Record<string, string> = {
    'a/readme.md': 'doc',
    'notes.TXT': 'doc',
    'x.csv': 'data',
    'x.xlsx': 'data',
    'cfg.yaml': 'data',
    'd.json': 'data',
    'flow.bpmn': 'diagram',
    'm.mmd': 'diagram',
    'page.html': 'code',
    'api.proto': 'code',
    'logo.png': 'image',
    'pic.svg': 'image',
    Makefile: 'other',
    '.gitignore': 'other',
    'archive.zip': 'other',
  };
  for (const [path, tone] of Object.entries(cases)) assert.equal(getFileTreeIconTone(path), tone, path);
});

test('file icon span carries tone and 16px icon', () => {
  const html = treeFileIconHtml('docs/a.md');
  assert.match(html, /data-tone="doc"/);
  assert.match(html, /width="16" height="16"/);
});

test('folder chevron reflects expanded state, file spacer is empty with same class', () => {
  const open = treeChevronHtml(true);
  const closed = treeChevronHtml(false);
  assert.notEqual(open, closed);
  assert.match(open, /class="sb-tree-chevron"/);
  assert.match(open, /<svg /);
  assert.match(TREE_SPACER_HTML, /sb-tree-chevron sb-tree-spacer/);
  assert.doesNotMatch(TREE_SPACER_HTML, /<svg/);
});

test('indent is 20px per level by default', () => {
  assert.equal(treeRowPadding(0), 4);
  assert.equal(treeRowPadding(2) - treeRowPadding(1), 20);
});

test('indent step: 20px for shallow trees, shrinks to 8px for deep ones in narrow panels', () => {
  // room for the name = panel - 196 (chrome + 140px name), shared by all levels
  assert.equal(treeIndentStep(0, 330), 20);
  assert.equal(treeIndentStep(3, 330), 20);
  assert.equal(treeIndentStep(8, 330), 16);
  assert.equal(treeIndentStep(8, 280), 10);
  assert.equal(treeIndentStep(8, 240), 8); // never below 8
  assert.equal(treeIndentStep(8, 600), 20); // wide panel: unchanged
  assert.equal(treeIndentStep(8, 0), 20); // hidden panel: unchanged
  assert.equal(treeRowPadding(3, 10), 34);
});

