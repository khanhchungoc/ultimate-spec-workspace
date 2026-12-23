import type { FolderEntry, FolderFileInfo, FolderStore } from './folderStore.ts';

/** In-memory folder for the demo and tests: `files` maps folder-relative paths to text. */
export function createMemoryStore(files: Record<string, string> = {}, name = 'memory'): FolderStore & {
  files: Map<string, { data: Uint8Array; modifiedAt: number }>;
} {
  let clock = Date.now();
  const enc = new TextEncoder();
  const map = new Map<string, { data: Uint8Array; modifiedAt: number }>();
  const dirs = new Set<string>();
  const addParentDirs = (path: string, includeSelf = false) => {
    const parts = path.split('/').filter(Boolean);
    const limit = includeSelf ? parts.length : parts.length - 1;
    for (let i = 1; i <= limit; i++) dirs.add(parts.slice(0, i).join('/'));
  };
  for (const [path, text] of Object.entries(files)) {
    map.set(path, { data: enc.encode(text), modifiedAt: Date.now() });
    addParentDirs(path);
  }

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
      for (const d of dirs) {
        if (!d.startsWith(prefix)) continue;
        const rest = d.slice(prefix.length);
        if (!rest) continue;
        const slash = rest.indexOf('/');
        const entryName = slash < 0 ? rest : rest.slice(0, slash);
        if (!seen.has(entryName)) seen.set(entryName, { name: entryName, kind: 'dir' });
      }
      if (dir && !seen.size && !dirs.has(dir)) throw missing(dir);
      return [...seen.values()];
    },
    async readBytes(path) {
      const f = map.get(path);
      if (!f) throw missing(path);
      return f.data;
    },
    async writeBytes(path, data) {
      clock = Math.max(Date.now(), clock + 1);
      map.set(path, { data, modifiedAt: clock });
      addParentDirs(path);
    },
    async info(path): Promise<FolderFileInfo | null> {
      const f = map.get(path);
      return f ? { size: f.data.length, modifiedAt: f.modifiedAt } : null;
    },
    async remove(path) {
      for (const key of [...map.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) map.delete(key);
      }
      for (const d of [...dirs]) {
        if (d === path || d.startsWith(`${path}/`)) dirs.delete(d);
      }
    },
    async createDir(path) {
      addParentDirs(path, true);
    },
  };
}
