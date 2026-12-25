import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../../ui-core/dist');
const destDir = path.resolve(__dirname, '../media');

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });
// The page does not need the build manifest (.vite).
fs.cpSync(srcDir, destDir, { recursive: true, filter: (file) => path.basename(file) !== '.vite' });
console.log('Copied ui-core bundle to packages/ide-ext/media/');

