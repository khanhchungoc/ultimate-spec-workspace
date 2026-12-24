import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LOCAL_HISTORY_SPEC_EXTENSIONS } from '../src/localHistoryStore.ts';
import {
  DELIMITED_EXTENSIONS,
  DOCX_EXTENSIONS,
  EMAIL_EXTENSIONS,
  IMAGE_EXTENSIONS,
  PDF_EXTENSIONS,
  PPTX_EXTENSIONS,
  SPEC_TEXT_EXTENSIONS,
  SPREADSHEET_EXTENSIONS,
} from '../../ui-core/src/previews/previewTypes.ts';

// ide-ext cannot import from ui-core/src at runtime, so its copies of the type list are checked here.
const TEXT = [...SPEC_TEXT_EXTENSIONS].sort();
const ALL = [
  ...SPEC_TEXT_EXTENSIONS, ...IMAGE_EXTENSIONS, ...SPREADSHEET_EXTENSIONS, ...DELIMITED_EXTENSIONS,
  ...EMAIL_EXTENSIONS, ...PDF_EXTENSIONS, ...DOCX_EXTENSIONS, ...PPTX_EXTENSIONS,
].sort();

const source = fs.readFileSync(new URL('../src/extension.ts', import.meta.url), 'utf8');
function setInSource(name: string): string[] {
  const body = new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`).exec(source)?.[1] ?? '';
  return [...body.matchAll(/'(\.\w+)'/g)].map((m) => m[1]).sort();
}

test('the extension lists the same file types as ui-core', () => {
  assert.deepEqual(setInSource('PREVIEWABLE_EXTENSIONS'), ALL);
  assert.deepEqual(setInSource('TEXT_SPEC_EXTENSIONS'), TEXT);
  assert.deepEqual([...LOCAL_HISTORY_SPEC_EXTENSIONS].sort(), TEXT);
});

test('the Explorer right-click menu offers every supported file type', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const entry = pkg.contributes.menus['explorer/context'].find((m: { command: string }) => m.command === 'baSpecBrowser.open');
  const exts = [...entry.when.matchAll(/resourceExtname == (\.\w+)/g)].map((m: RegExpMatchArray) => m[1]).sort();
  assert.deepEqual(exts, ALL);
});
