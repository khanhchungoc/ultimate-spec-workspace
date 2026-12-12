import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { forAll } from '../../ui-core/test/helpers/propTest.ts';
import type { FolderStore } from '../src/folderStore.ts';
import { createMemoryStore } from '../src/memoryStore.ts';
import { createWebAdapter, type WebHostEnv } from '../src/webAdapter.ts';

const enc = new TextEncoder();

function createFixedMtimeStore(initialFiles: Record<string, string>, fixedMtime: number): FolderStore {
  const inner = createMemoryStore(initialFiles);
  return {
    name: inner.name,
    list: (dir) => inner.list(dir),
    readBytes: (path) => inner.readBytes(path),
    writeBytes: (path, data) => inner.writeBytes(path, data),
    info: async (path) => {
      const i = await inner.info(path);
      return i ? { size: i.size, modifiedAt: fixedMtime } : null;
    },
    createDir: (path) => inner.createDir(path),
    remove: (path) => inner.remove(path),
  };
}

function makeEnv(): WebHostEnv {
  let settings: string | null = null;
  return {
    initialPath: '',
    initialHeading: null,
    loadSettings: () => settings,
    storeSettings: (json) => void (settings = json),
    getTheme: () => 'dark',
    onThemeChange: () => {},
    copyText: async () => {},
    showingFile: () => {},
    openTab: () => {},
    openRaw: () => {},
    assetUrl: (name) => `blob:${name}`,
  };
}

describe('Property tests: web adapter same-ms change detection and containment (PR #163)', () => {
  it('detects external size changes occurring within the same millisecond without false-firing on own saves', async () => {
    await forAll(
      'web-same-ms-change-detection',
      { seed: 9163, runs: 30 },
      (rng) => {
        const fileName = `docs/${rng.word(3, 7)}.md`;
        const initBody = `# Initial ${rng.word(3, 6)}`;
        const ownSave = `${initBody}\nown_${rng.word(4, 8)}`;
        // Ensure external write has a strictly different byte length at identical modifiedAt.
        const extExtra = rng.word(6, 12);
        const externalWrite = `${ownSave}\next_${extExtra}`;
        const badPath = `../${rng.word(3, 6)}/escape.md`;
        return { fileName, initBody, ownSave, externalWrite, badPath, fixedMtime: 1_765_000_000_000 };
      },
      async ({ fileName, initBody, ownSave, externalWrite, badPath, fixedMtime }) => {
        const store = createFixedMtimeStore({ [fileName]: initBody }, fixedMtime);
        const adapter = createWebAdapter(store, makeEnv());
        const externalEvents: Array<{ path: string; content: string }> = [];
        adapter.onExternalChange((e) => externalEvents.push({ path: e.path, content: e.content }));

        await adapter.listTree();
        await adapter.openFile(fileName);
        await adapter.readFile(fileName);

        // No change at same mtime & size -> no event.
        await adapter.checkForChanges(true);
        assert.equal(externalEvents.length, 0);

        // Own save via adapter -> must not fire onExternalChange.
        await adapter.saveFile(fileName, ownSave);
        await adapter.checkForChanges(true);
        assert.equal(externalEvents.length, 0);

        // External write with different byte length at identical modifiedAt -> must detect change.
        await store.writeBytes(fileName, enc.encode(externalWrite));
        await adapter.checkForChanges(true);
        assert.equal(externalEvents.length, 1);
        assert.equal(externalEvents[0].path, fileName);
        assert.equal(externalEvents[0].content, externalWrite);

        // Path traversal remains rejected.
        await assert.rejects(adapter.saveFile(badPath, 'x'), /outside/i);
        await assert.rejects(adapter.readFile(badPath), /outside|not found/i);
      }
    );
  });
});
