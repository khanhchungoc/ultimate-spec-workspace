import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  build: {
    assetsInlineLimit: 4096,
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    // Read by packages/ide-ext/scripts/bundle.mjs.
    manifest: true,
    rollupOptions: {
      input: {
        'ui-core': path.resolve(__dirname, 'src/index.ts'),
        'file-browser': path.resolve(__dirname, 'src/fileBrowserEntry.ts'),
      },
      preserveEntrySignatures: 'exports-only',
      output: {
        format: 'es',
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'ui-core.css';
          }
          return '[name][extname]';
        },
      },
    },
  },
});
