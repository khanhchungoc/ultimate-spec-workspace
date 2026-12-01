import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../../ui-core/dist');
const destDir = path.resolve(__dirname, '../media');

fs.mkdirSync(destDir, { recursive: true });
for (const file of ['ui-core.js', 'ui-core.css']) {
  fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
}
console.log('Copied ui-core bundle to packages/ide-ext/media/');
