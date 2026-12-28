// Bundles the extension into out/extension.js (with the worker files beside it), and the scripts of its two pages into media/ (after
// copy-ui.mjs, which empties that folder). Types are checked by `tsc`, not here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Files of an earlier build must not get into the VSIX.
fs.rmSync(path.join(root, 'out'), { recursive: true, force: true });

/** @type {import('esbuild').BuildOptions} */
const common = { absWorkingDir: root, bundle: true, target: 'es2022', charset: 'utf8', logLevel: 'info' };

/** The files that `ui-core.js` always loads. The page names them, so the browser gets them together with it, not after it. */
const manifest = JSON.parse(fs.readFileSync(path.join(root, '../ui-core/dist/.vite/manifest.json'), 'utf8'));
const uiCoreChunks = new Set();
const addImports = (key) => {
  for (const next of manifest[key].imports ?? []) {
    if (uiCoreChunks.has(manifest[next].file)) continue;
    uiCoreChunks.add(manifest[next].file);
    addImports(next);
  }
};
addImports(Object.keys(manifest).find((key) => manifest[key].file === 'ui-core.js'));

await build({
  ...common,
  define: { UI_CORE_CHUNKS: JSON.stringify([...uiCoreChunks]) },
  // `spec-scan.js` is the UI's spec detection, for the worker of the background scan.
  entryPoints: { extension: 'src/extension.ts', 'spec-scan-worker': 'src/specScanWorker.ts', 'spec-scan': '../ui-core/src/specScan.ts' },
  outdir: 'out',
  platform: 'node',
  format: 'cjs',
  external: ['vscode'],
  sourcemap: true,
  // The map names the source files but does not hold their text.
  sourcesContent: false,
});

await build({
  ...common,
  entryPoints: {
    'vscode-adapter': 'src/webview/pages/vsCodeAdapter.ts',
    'vscode-sidebar': 'src/webview/pages/sidebarPage.ts',
  },
  outdir: 'media',
  platform: 'browser',
  format: 'esm',
});
