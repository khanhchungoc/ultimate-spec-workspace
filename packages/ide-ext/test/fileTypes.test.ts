import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PREVIEWABLE_EXTENSIONS } from '../../shared/src/fileTypes.ts';

// package.json cannot import the list of file types, so its copy is checked here.
test('the Explorer right-click menu offers every supported file type', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const entry = pkg.contributes.menus['explorer/context'].find((m: { command: string }) => m.command === 'baSpecBrowser.open');
  const exts = [...entry.when.matchAll(/resourceExtname == (\.\w+)/g)].map((m: RegExpMatchArray) => m[1]).sort();
  assert.deepEqual(exts, [...PREVIEWABLE_EXTENSIONS].sort());
});
