import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { DEMOS } from './src/demos/list.ts';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** `demo/<slug>/index.html` is `demo/index.html` one folder deeper, with its own title and script. */
const demoPages: Plugin = {
  name: 'demo-pages',
  transformIndexHtml: {
    order: 'pre',
    handler(html, { filename }) {
      const demo = DEMOS.find(({ slug }) => filename.replace(/\\/g, '/').endsWith(`/demo/${slug}/index.html`));
      if (!demo) return html;
      return readFileSync(file('demo/index.html'), 'utf8')
        .replace(/(content|href)="\.\.\//g, '$1="../../')
        .replace('src="../src/demo.ts"', `src="../../src/demos/${demo.slug}.ts"`)
        .replace(/<title>.*<\/title>/, `<title>${demo.name} demo · Ultimate Spec Explorer</title>`)
        .replace('with sample epics, user stories, wireframes and diagrams', `with a sample ${demo.name} project`);
    },
  },
};

// Relative asset paths, so the site works under any GitHub Pages sub-path.
export default defineConfig({
  base: './',
  plugins: [demoPages],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The app, the videos of the README, the demo with sample files at `demo/`, and one demo for each spec framework.
    rollupOptions: { input: ['index.html', 'videos/index.html', 'demo/index.html', ...DEMOS.map(({ slug }) => `demo/${slug}/index.html`)].map(file) },
  },
});
