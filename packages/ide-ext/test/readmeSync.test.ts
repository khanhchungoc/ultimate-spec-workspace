import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildExtensionReadme } from '../scripts/sync-readme.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

test('extension README is generated from the root README', () => {
  const root = fs.readFileSync(path.resolve(here, '../../../README.md'), 'utf8');
  const ext = fs.readFileSync(path.resolve(here, '../README.md'), 'utf8');
  assert.equal(ext.replace(/\r\n/g, '\n'), buildExtensionReadme(root.replace(/\r\n/g, '\n')), 'Run: node packages/ide-ext/scripts/sync-readme.mjs');
});

test('drops developer sections and makes paths absolute', () => {
  const out = buildExtensionReadme(
    'A ![pic](docs/a.png) [lic](LICENSE) [web](https://x.y)\n<!-- ext-readme:skip-start -->\n## Dev\n<!-- ext-readme:skip-end -->\nEnd\n'
  );
  assert.match(out, /!\[pic\]\(https:\/\/raw\.githubusercontent\.com\/[^)]+\/main\/docs\/a\.png\)/);
  assert.match(out, /\[lic\]\(https:\/\/github\.com\/[^)]+\/blob\/main\/LICENSE\)/);
  assert.match(out, /\[web\]\(https:\/\/x\.y\)/);
  assert.doesNotMatch(out, /## Dev/);
});
