import type { FolderEntry, FolderFileInfo, FolderStore } from './folderStore.ts';

/** In-memory folder for tests: `files` maps folder-relative paths to text. */
export function createMemoryStore(files: Record<string, string> = {}, name = 'memory'): FolderStore & {
  files: Map<string, { data: Uint8Array; modifiedAt: number }>;
} {
  let clock = 1;
  const enc = new TextEncoder();
  const map = new Map<string, { data: Uint8Array; modifiedAt: number }>();
  for (const [path, text] of Object.entries(files)) map.set(path, { data: enc.encode(text), modifiedAt: clock++ });

  const missing = (path: string) => new Error(`File not found: ${path}`);
  return {
    name,
    files: map,
    async list(dir: string): Promise<FolderEntry[]> {
      const prefix = dir ? `${dir}/` : '';
      const seen = new Map<string, FolderEntry>();
      for (const path of map.keys()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        const entryName = slash < 0 ? rest : rest.slice(0, slash);
        seen.set(entryName, { name: entryName, kind: slash < 0 ? 'file' : 'dir' });
      }
      if (dir && !seen.size) throw missing(dir);
      return [...seen.values()];
    },
    async readBytes(path) {
      const f = map.get(path);
      if (!f) throw missing(path);
      return f.data;
    },
    async writeBytes(path, data) {
      map.set(path, { data, modifiedAt: clock++ });
    },
    async info(path): Promise<FolderFileInfo | null> {
      const f = map.get(path);
      return f ? { size: f.data.length, modifiedAt: f.modifiedAt } : null;
    },
    async remove(path) {
      for (const key of [...map.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) map.delete(key);
      }
    },
  };
}
