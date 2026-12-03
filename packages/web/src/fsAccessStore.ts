import type { FolderEntry, FolderFileInfo, FolderStore } from './folderStore.ts';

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
    async list(dir: string): Promise<FolderEntry[]> {
      const out: FolderEntry[] = [];
      const handle = await dirHandle(dir);
      // `values()` is in every browser with folder access; older TS DOM types lack it.
      for await (const entry of (handle as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        out.push({ name: entry.name, kind: entry.kind === 'directory' ? 'dir' : 'file' });
      }
      return out;
    },
    async readBytes(path) {
      const file = await (await fileHandle(path)).getFile();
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
