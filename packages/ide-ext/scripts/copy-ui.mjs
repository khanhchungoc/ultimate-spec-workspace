import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../../ui-core/dist');
const destDir = path.resolve(__dirname, '../media');

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });
fs.cpSync(srcDir, destDir, { recursive: true });
console.log('Copied ui-core bundle to packages/ide-ext/media/');

// Single source for file-activity rules: the sidebar view compiles the same file.
const sharedDir = path.resolve(__dirname, '../src/generated');
fs.mkdirSync(sharedDir, { recursive: true });
fs.writeFileSync(
  path.join(sharedDir, 'fileActivity.ts'),
  '// GENERATED from packages/ui-core/src/ui/fileActivity.ts by scripts/copy-ui.mjs. Do not edit.\n' +
    fs.readFileSync(path.resolve(__dirname, '../../ui-core/src/ui/fileActivity.ts'), 'utf8')
);
