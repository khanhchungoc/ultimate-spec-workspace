import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TREE_SPACER_HTML,
  getFileTreeIconTone,
  treeChevronHtml,
  treeFileIconHtml,
  treeHeadingPadding,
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

test('indent is 16px per level and heading labels align with the file label', () => {
  assert.equal(treeRowPadding(0), 4);
  assert.equal(treeRowPadding(2) - treeRowPadding(1), 16);
  // file label x = padding + chevron(16) + gap(4) + icon(16) + gap(4)
  for (const depth of [0, 1, 3]) {
    assert.equal(treeHeadingPadding(depth, 1), treeRowPadding(depth) + 40);
    assert.equal(treeHeadingPadding(depth, 3) - treeHeadingPadding(depth, 2), 16);
  }
});
