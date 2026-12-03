import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM-less check: the module exports the documented API and rejects nothing at import.
test('confirmDialog exports showConfirmDialog', async () => {
  const mod = await import('../src/ui/confirmDialog.ts');
  assert.equal(typeof mod.showConfirmDialog, 'function');
});
