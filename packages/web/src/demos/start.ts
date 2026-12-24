import { startBrowser } from '../browserPage.ts';
import { createMemoryStore } from '../memoryStore.ts';

/**
 * Shows the spec browser on sample files. They live in memory, so visitors can edit them, and a
 * reload brings the originals back. `texts` is an eager raw glob of one `workspace` folder.
 * `workspaceKey` keeps the bookmarks and Spec Board choices of each demo apart.
 */
export function startDemo(workspaceKey: string, folderName: string, texts: Record<string, string>): void {
  const marker = '/workspace/';
  const files = Object.fromEntries(Object.entries(texts).map(([path, text]) => [path.slice(path.indexOf(marker) + marker.length), text]));
  startBrowser(document.getElementById('app')!, {
    store: createMemoryStore(files, folderName),
    workspaceKey,
    demoStart: 'README.md',
  });
}
