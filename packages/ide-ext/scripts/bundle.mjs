// Bundles the extension into out/extension.js. Types are checked by `tsc`, not here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Files of an earlier build must not get into the VSIX.
fs.rmSync(path.join(root, 'out'), { recursive: true, force: true });

/** @type {import('esbuild').BuildOptions} */
const common = { absWorkingDir: root, bundle: true, target: 'es2022', charset: 'utf8', logLevel: 'info' };

await build({
  ...common,
  entryPoints: { extension: 'src/extension.ts' },
  outdir: 'out',
  platform: 'node',
  format: 'cjs',
  external: ['vscode'],
  sourcemap: true,
  // The map names the source files but does not hold their text.
  sourcesContent: false,
});
