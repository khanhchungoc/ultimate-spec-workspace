import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createReviewSnipStore, DEFAULT_SNIP_MAX_AGE_MS, MAX_SNIP_BYTES } from '../src/reviewSnips.ts';

const VALID_PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('test')]);

test('reviewSnips: saves PNGs inside app-data root, validates PNG & size, resolves safely, and removes sessions', async () => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-snips-'));
  try {
    assert.equal(DEFAULT_SNIP_MAX_AGE_MS, 24 * 60 * 60 * 1000);
    const store = createReviewSnipStore(tmp);
    const saved = await store.save('s-1-1', 'snip-1.png', VALID_PNG);
    assert.equal(saved, path.join(tmp, 's-1-1', 'snip-1.png'));
    assert.deepEqual(await fs.promises.readFile(saved), VALID_PNG);

    assert.equal(store.resolveSnipPath(saved), saved);
    assert.equal(store.resolveSnipPath(path.join(tmp, '..', 'escape.png')), null);
    assert.equal(store.resolveSnipPath(path.join(tmp, 's-1-1', 'not-png.txt')), null);
    assert.equal(store.resolveSnipPath(path.join(tmp, 's-1-1', 'missing.png')), null);
    assert.equal(store.resolveSnipPath(tmp), null);

    // Symlink inside snip dir must not resolve
    const linkPath = path.join(tmp, 's-1-1', 'link.png');
    await fs.promises.symlink(saved, linkPath);
    assert.equal(store.resolveSnipPath(linkPath), null);

    await assert.rejects(() => store.save('s-1-1', '../evil.png', VALID_PNG), /Invalid snip name/);
    await assert.rejects(() => store.save('s-1-1', '.hidden.png', VALID_PNG), /Invalid snip name/);
    await assert.rejects(() => store.save('../bad', 'snip.png', VALID_PNG), /Invalid snip session/);
    await assert.rejects(() => store.save('s-1-1', 'bad.png', Buffer.from('not-a-png')), /Invalid PNG/);
    await assert.rejects(
      () => store.save('s-1-1', 'huge.png', Buffer.alloc(MAX_SNIP_BYTES + 1)),
      /exceeds the 10 MB size limit/
    );

    await store.removeSession('s-1-1');
    await assert.rejects(() => fs.promises.stat(path.join(tmp, 's-1-1')));
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});

test('reviewSnips: pruneExpired deletes sessions older than 1 day while keeping recent ones', async () => {
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sb-snips-prune-'));
  try {
    let clock = 100_000_000_000;
    const store = createReviewSnipStore(tmp, { now: () => clock });

    const oldFile = await store.save('old-session', 'snip-old.png', VALID_PNG);
    const freshFile = await store.save('fresh-session', 'snip-fresh.png', VALID_PNG);

    // Backdate the old session past the 1-day default TTL.
    const oldTime = new Date(clock - DEFAULT_SNIP_MAX_AGE_MS - 1_000);
    await fs.promises.utimes(oldFile, oldTime, oldTime);
    await fs.promises.utimes(path.dirname(oldFile), oldTime, oldTime);

    const removed = await store.pruneExpired();
    assert.equal(removed, 1);

    await assert.rejects(() => fs.promises.stat(path.dirname(oldFile)));
    assert.deepEqual(await fs.promises.readFile(freshFile), VALID_PNG);
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  }
});
