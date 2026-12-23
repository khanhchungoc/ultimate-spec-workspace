/**
 * The only thing the web host needs from the browser: a folder it can list,
 * read and write. The real one uses the browser's folder access
 * (fsAccessStore.ts); tests use an in-memory one (memoryStore.ts).
 * Paths are folder-relative with forward slashes; '' is the folder itself.
 */
export interface FolderEntry {
  name: string;
  kind: 'file' | 'dir';
}

export interface FolderFileInfo {
  size: number;
  /** Milliseconds since 1970 (File.lastModified). */
  modifiedAt: number;
}

export interface FolderStore {
  /** Display name of the opened folder. */
  readonly name: string;
  /** `strict`: reject when any entry cannot be read, instead of returning the ones that can. */
  list(dir: string, opts?: { strict?: boolean }): Promise<FolderEntry[]>;
  readBytes(path: string): Promise<Uint8Array>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  /** Null when there is no file at `path`. */
  info(path: string): Promise<FolderFileInfo | null>;
  /** Creates a folder (and any missing parent folders). */
  createDir(path: string): Promise<void>;
  /** Deletes a file or folder; missing paths are ignored. */
  remove(path: string): Promise<void>;
}

/**
 * Folder-relative form of `path`, or null when it is absolute or climbs out
 * of the folder. Collapses `.`, `..`, doubled and back slashes.
 */
export function normalizePath(path: string): string | null {
  if (/^([a-z]+:|\/|\\)/i.test(path)) return null;
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

/** Folder that holds `path` ('' for top-level files). */
export function parentDir(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** `rel` resolved against folder `dir`, or null when it leaves the opened folder. */
export function joinPath(dir: string, rel: string): string | null {
  return normalizePath(dir ? `${dir}/${rel}` : rel);
}
