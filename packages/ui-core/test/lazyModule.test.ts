import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lazyModule } from '../src/ui/lazyModule.ts';

test('a lazy module is imported once, and only when it is needed', async () => {
  let imports = 0;
  const mod = { name: 'editor' };
  const lazy = lazyModule(async () => {
    imports++;
    return mod;
  });
  assert.equal(imports, 0);
  assert.equal(lazy.loaded, null);

  const first = lazy.load();
  assert.equal(lazy.load(), first, 'calls during the import share it');
  assert.equal(lazy.loaded, null, 'not there before the import is done');
  assert.equal(await first, mod);
  assert.equal(lazy.loaded, mod);
  assert.equal(await lazy.load(), mod);
  assert.equal(imports, 1);
});

test('a failed import is reported, and the next call tries again', async () => {
  let imports = 0;
  const lazy = lazyModule(async () => {
    imports++;
    if (imports === 1) throw new Error('offline');
    return 'module';
  });
  const first = lazy.load();
  const second = lazy.load();
  await assert.rejects(first, /offline/);
  await assert.rejects(second, /offline/);
  assert.equal(imports, 1);
  assert.equal(lazy.loaded, null);

  assert.equal(await lazy.load(), 'module');
  assert.equal(imports, 2);
  assert.equal(lazy.loaded, 'module');
});
