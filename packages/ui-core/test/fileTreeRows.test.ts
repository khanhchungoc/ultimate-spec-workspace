import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TREE_SPACER_HTML,
  getFileTreeIconName,
  getFileTreeIconTone,
  treeChevronHtml,
  treeFileIconHtml,
  treeIndentStep,
} from '../src/ui/icons.ts';
import {
  DELIMITED_EXTENSIONS,
  DOCX_EXTENSIONS,
  EMAIL_EXTENSIONS,
  IMAGE_EXTENSIONS,
  PDF_EXTENSIONS,
  PPTX_EXTENSIONS,
  SPEC_TEXT_EXTENSIONS,
  SPREADSHEET_EXTENSIONS,
} from '../src/previews/previewTypes.ts';

test('every supported file type has its own icon and colour, not the generic one', () => {
  const all = [
    ...SPEC_TEXT_EXTENSIONS, ...IMAGE_EXTENSIONS, ...SPREADSHEET_EXTENSIONS, ...DELIMITED_EXTENSIONS,
    ...EMAIL_EXTENSIONS, ...PDF_EXTENSIONS, ...DOCX_EXTENSIONS, ...PPTX_EXTENSIONS,
  ];
  for (const ext of all) {
    assert.notEqual(getFileTreeIconName(`x${ext}`), 'file', ext);
    assert.notEqual(getFileTreeIconTone(`x${ext}`), 'other', ext);
  }
});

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

test('indent step stays locked at fixed 12px across all tree depths and sidebar widths', () => {
  assert.equal(treeIndentStep(0, 330), 12);
  assert.equal(treeIndentStep(3, 330), 12);
  assert.equal(treeIndentStep(8, 330), 12);
  assert.equal(treeIndentStep(8, 280), 12);
  assert.equal(treeIndentStep(8, 240), 12);
  assert.equal(treeIndentStep(8, 600), 12);
  assert.equal(treeIndentStep(8, 0), 12);
});

