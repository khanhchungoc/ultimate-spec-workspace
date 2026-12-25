/**
 * Base64 text of `bytes`. The browser's own encoder is many times faster; an older browser builds the
 * text in parts, because one large `String.fromCharCode` call overflows the stack.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const native = (bytes as { toBase64?: () => string }).toBase64;
  if (typeof native === 'function') return native.call(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
