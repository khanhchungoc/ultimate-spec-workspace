import { defineConfig } from 'vite';

// Relative asset paths, so the site works under any GitHub Pages sub-path.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
});
