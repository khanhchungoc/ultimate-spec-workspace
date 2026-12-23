/**
 * The public demo: the spec browser on the sample files of `demo/workspace`. They live in memory,
 * so visitors can edit them, and a reload brings the originals back.
 */
import { startBrowser } from './browserPage.ts';
import { createMemoryStore } from './memoryStore.ts';

const ROOT = '../demo/workspace/';
const texts = import.meta.glob<string>('../demo/workspace/**/*', { query: '?raw', import: 'default', eager: true });
const files = Object.fromEntries(Object.entries(texts).map(([path, text]) => [path.slice(ROOT.length), text]));

startBrowser(document.getElementById('app')!, {
  store: createMemoryStore(files, 'RoomFlow demo'),
  workspaceKey: 'demo',
  demoStart: 'README.md',
});
