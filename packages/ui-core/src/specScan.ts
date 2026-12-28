/**
 * Finds the specs without a page, the same way the file list does, so the saved result is reused.
 * The VS Code extension runs it in a worker thread (`serveSpecScan`). Pure: the host gives all files.
 */
import type { FileTreeNode } from '../../shared/src/adapterTypes.ts';
import type { SpecFolderSetup } from '../../shared/src/specs.ts';
import { underRoots } from './specBoard.ts';
import { isFolderGone, isInLazy, readFolderTree } from './specFolders.ts';
import { collectSpecLinks, resolveSpecLinks } from './specLinks.ts';
import { createSpecSource, type ReadSpecFile, type SavedSpecStore } from './specSource.ts';
import { isSpecInput } from './specSidecars.ts';
import { collectTreeFilePaths } from './ui/fileActivity.ts';

/** A larger workspace is not scanned in the background. */
const MAX_SCAN_FILES = 10_000;

export interface SpecScanHost {
  read(paths: string[]): Promise<ReadSpecFile[]>;
  listDir(dir: string): Promise<FileTreeNode[]>;
}

export interface SpecScanResult {
  /** Items in the picked folder, as the Spec folders page counts them. */
  count: number;
  /** Links with Markdown files that lead outside the workspace and can be allowed. */
  outside: number;
}

/** Null: too many files. */
export async function scanSpecs(
  tree: readonly FileTreeNode[],
  setup: SpecFolderSetup,
  host: SpecScanHost,
  saved?: SavedSpecStore
): Promise<SpecScanResult | null> {
  const paths = collectTreeFilePaths(tree);
  const known = new Set<string>();
  const lazy = new Set<string>();
  const walk = (nodes: readonly FileTreeNode[]) => {
    for (const node of nodes) {
      known.add(node.path);
      if (node.lazy) lazy.add(node.path);
      else if (node.children) walk(node.children);
    }
  };
  walk(tree);

  let links = collectSpecLinks(tree);
  let root = setup.roots?.[0];
  if (root && isFolderGone(root, known, lazy)) root = undefined;
  if (root && isInLazy(root, lazy)) {
    const inside = await readFolderTree((dir) => host.listDir(dir), root);
    for (const path of collectTreeFilePaths(inside)) paths.add(path);
    links = collectSpecLinks(inside, links);
  }

  const inputs = [...paths].filter(isSpecInput).sort();
  if (inputs.length > MAX_SCAN_FILES) return null;
  const found = resolveSpecLinks(inputs, links, { ...setup, roots: root ? [root] : [] });
  const source = createSpecSource((batch) => host.read(batch), { saved });
  const items = await source.load(found.paths, { ...setup, roots: [] });
  return {
    count: underRoots(items, root ? [root] : []).length,
    outside: found.outside.filter((link) => !link.around).length,
  };
}

/** The worker's end of the message port. */
export interface SpecScanPort {
  on(event: 'message', listener: (message: any) => void): unknown;
  postMessage(message: unknown): void;
}

/** Answers one `scan` message. Files and saved specs are asked from the host with `request` messages. */
export function serveSpecScan(port: SpecScanPort): void {
  const waiting = new Map<number, { resolve(data: any): void; reject(error: Error): void }>();
  let nextId = 0;
  const request = (method: 'read' | 'listDir' | 'load' | 'save', args: unknown[]): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      waiting.set(id, { resolve, reject });
      port.postMessage({ type: 'request', id, method, args });
    });

  port.on('message', (message) => {
    if (message.type === 'reply') {
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error !== undefined) call?.reject(new Error(message.error));
      else call?.resolve(message.data);
      return;
    }
    if (message.type !== 'scan') return;
    void scanSpecs(
      message.tree,
      message.setup,
      { read: (paths) => request('read', [paths]), listDir: (dir) => request('listDir', [dir]) },
      { load: (setup, paths) => request('load', [setup, paths]), save: (setup, files, found) => request('save', [setup, files, found]) }
    ).then(
      (result) => port.postMessage({ type: 'done', result }),
      (error) => port.postMessage({ type: 'failed', error: String(error) })
    );
  });
}
