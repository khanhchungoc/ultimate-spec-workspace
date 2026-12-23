import type { FolderEntry, FolderFileInfo, FolderStore } from './folderStore.ts';

/** Maximum file size read into memory by the browser host (50 MB). */
export const MAX_WEB_READ_BYTES = 50 * 1024 * 1024;

/** A folder the user picked with the browser's folder access (Chrome, Edge). */
export function createFsAccessStore(root: FileSystemDirectoryHandle): FolderStore {
  const parts = (path: string) => path.split('/').filter(Boolean);

  async function dirHandle(path: string, create = false): Promise<FileSystemDirectoryHandle> {
    let dir = root;
    for (const part of parts(path)) dir = await dir.getDirectoryHandle(part, { create });
    return dir;
  }

  async function fileHandle(path: string, create = false): Promise<FileSystemFileHandle> {
    const p = parts(path);
    const name = p.pop();
    if (!name) throw new Error(`Not a file: ${path}`);
    const dir = await dirHandle(p.join('/'), create);
    return dir.getFileHandle(name, { create });
  }

  return {
    name: root.name,
    async list(dir: string, opts?: { strict?: boolean }): Promise<FolderEntry[]> {
      const out: FolderEntry[] = [];
      const handle = await dirHandle(dir);
      // `values()` is in every browser with folder access; older TS DOM types lack it.
      const iter = (handle as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()[Symbol.asyncIterator]();
      for (;;) {
        try {
          const { done, value } = await iter.next();
          if (done) break;
          out.push({ name: value.name, kind: value.kind === 'directory' ? 'dir' : 'file' });
        } catch (err) {
          // One unreadable item (online-only placeholder, locked file) ends the iteration:
          // keep what was read. Nothing read at all means the folder itself is unreadable.
          if (!out.length || opts?.strict) throw err;
          break;
        }
      }
      return out;
    },
    async readBytes(path) {
      const file = await (await fileHandle(path)).getFile();
      if (file.size > MAX_WEB_READ_BYTES) {
        const limitMb = Math.round(MAX_WEB_READ_BYTES / (1024 * 1024));
        throw new Error(`File "${path}" is too large to open (${file.size} bytes; maximum is ${limitMb} MB).`);
      }
      return new Uint8Array(await file.arrayBuffer());
    },
    async writeBytes(path, data) {
      const writable = await (await fileHandle(path, true)).createWritable();
      await writable.write(data as unknown as ArrayBuffer);
      await writable.close();
    },
    async info(path): Promise<FolderFileInfo | null> {
      try {
        const file = await (await fileHandle(path)).getFile();
        return { size: file.size, modifiedAt: file.lastModified };
      } catch {
        return null;
      }
    },
    async createDir(path) {
      await dirHandle(path, true);
    },
    async remove(path) {
      const p = parts(path);
      const name = p.pop();
      if (!name) return;
      try {
        await (await dirHandle(p.join('/'))).removeEntry(name, { recursive: true });
      } catch (err) {
        if ((err as DOMException)?.name !== 'NotFoundError') throw err;
      }
    },
  };
}
