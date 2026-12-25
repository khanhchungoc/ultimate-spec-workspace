import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToBase64 } from '../src/base64.ts';

test('bytesToBase64: the same text with and without the encoder of the browser', () => {
  const bytes = Uint8Array.from({ length: 100_001 }, (_, i) => (i * 31) % 256);
  const expected = Buffer.from(bytes).toString('base64');
  const withoutNative = Object.assign(bytes.slice(), { toBase64: undefined });
  const withNative = Object.assign(bytes.slice(), {
    toBase64(this: Uint8Array) {
      return Buffer.from(this).toString('base64');
    },
  });
  assert.equal(bytesToBase64(withoutNative), expected);
  assert.equal(bytesToBase64(withNative), expected);
  assert.equal(bytesToBase64(new Uint8Array()), '');
});
