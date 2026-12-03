import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

export default {
  root: path.resolve(__dirname, 'demo-app'),
  resolve: {
    alias: {
      '@ui-core': path.resolve(repoRoot, 'packages/ui-core/src'),
      '@ui-core-dist': path.resolve(repoRoot, 'packages/ui-core/dist'),
    },
  },
  server: {
    port: 4179,
    strictPort: true,
    fs: {
      allow: [repoRoot],
    },
  },
};
