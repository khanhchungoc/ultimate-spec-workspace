import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio } from '../src/ui/contrast.ts';

test('contrastRatio reads hex, rgb and color(srgb) values', () => {
  assert.equal(Math.round(contrastRatio('#000', '#ffffff')!), 21);
  assert.equal(contrastRatio('rgb(255, 255, 255)', 'color(srgb 1 1 1)'), 1);
});

test('contrastRatio separates pale theme buttons from normal ones', () => {
  assert.ok(contrastRatio('#dedad8', '#f5f0ee')! < 1.5);
  assert.ok(contrastRatio('#2563eb', '#f5f0ee')! > 1.5);
  assert.equal(contrastRatio('rgba(0, 0, 0, 0)', '#f5f0ee'), 1);
});

test('contrastRatio returns null for values it cannot read', () => {
  assert.equal(contrastRatio('', '#fff'), null);
  assert.equal(contrastRatio('Highlight', '#fff'), null);
});
