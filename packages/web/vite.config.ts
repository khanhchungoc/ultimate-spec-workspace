import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Relative asset paths, so the site works under any GitHub Pages sub-path.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Two pages: the app, and the demo with sample files at `demo/`.
    rollupOptions: { input: ['index.html', 'demo/index.html'].map((page) => fileURLToPath(new URL(page, import.meta.url))) },
  },
});
