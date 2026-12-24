/**
 * What the folders of a workspace hold, for the folder menu and the picked folder.
 * Pure: it takes the file list and the found specs, and reads nothing by itself.
 */
import type { FileTreeNode } from './adapter.ts';
import type { SpecItem } from './specBoard.ts';

export interface FolderClue {
  state: 'clear' | 'weak';
  count: number;
}

/**
 * Every folder that holds specs, with the number of items in it. A folder with no item but with weak
 * files is weak, with the number of those files.
 */
export function summarizeFolders(items: readonly SpecItem[], weak: readonly { path: string }[] = []): Map<string, FolderClue> {
  const folders = new Map<string, FolderClue>();
  const add = (parts: string[], state: FolderClue['state']): void => {
    let folder = '';
    for (const part of parts) {
      folder = folder ? `${folder}/${part}` : part;
      const clue = folders.get(folder);
      if (!clue) folders.set(folder, { state, count: 1 });
      else if (clue.state === state) clue.count++;
    }
  };
  // A folder item has no file: its key is the folder.
  for (const item of items) add(item.path === null ? item.key.split('/') : item.path.split('/').slice(0, -1), 'clear');
  for (const { path } of weak) add(path.split('/').slice(0, -1), 'weak');
  return folders;
}

/** Every folder with one of these files below it. */
export function foldersOfFiles(files: readonly { path: string }[]): Set<string> {
  const folders = new Set<string>();
  for (const { path } of files) {
    for (let end = path.lastIndexOf('/'); end > 0; end = path.lastIndexOf('/', end - 1)) {
      const folder = path.slice(0, end);
      if (folders.has(folder)) break;
      folders.add(folder);
    }
  }
  return folders;
}

/**
 * True if the picked folder is gone. A folder inside a folder that is not read yet counts as
 * there, because nothing is known about it.
 */
export function isFolderGone(folder: string, known: ReadonlySet<string>, lazy: ReadonlySet<string>): boolean {
  return !known.has(folder) && !isInLazy(folder, lazy);
}

/** The folder or a folder above it is not read yet. */
export function isInLazy(folder: string, lazy: ReadonlySet<string>): boolean {
  const parts = folder.split('/');
  return parts.some((_, i) => lazy.has(parts.slice(0, i + 1).join('/')));
}

/** Most entries read from a folder that the file list left unread. */
const MAX_ENTRIES = 2000;
const SKIP = new Set(['node_modules', '.git', 'dist', 'out', 'bin', 'obj', '__pycache__', '.venv', 'venv', '.next']);

/** Reads a folder that is not in the file list yet, with all folders below it. */
export async function readFolderTree(
  listDir: (dir: string) => Promise<FileTreeNode[]>,
  dir: string
): Promise<FileTreeNode[]> {
  let count = 0;
  const read = async (path: string): Promise<FileTreeNode[]> => {
    const children = await listDir(path);
    count += children.length;
    for (const node of children) {
      if (node.kind !== 'dir' || SKIP.has(node.name)) continue;
      if (node.lazy && count < MAX_ENTRIES) {
        node.children = await read(node.path);
        node.lazy = false;
      }
    }
    return children;
  };
  return read(dir);
}
