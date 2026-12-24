export type DocxImageKind = 'web' | 'metafile' | 'unknown';

const startsWith = (bytes: Uint8Array, ...magic: number[]) => magic.every((value, i) => bytes[i] === value);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** Tells from the first bytes if a browser can show a picture. The file name in a Word file can be wrong. */
export function classifyDocxImage(bytes: Uint8Array): DocxImageKind {
  if (
    startsWith(bytes, 0x89, 0x50, 0x4e, 0x47) || // PNG
    startsWith(bytes, 0xff, 0xd8, 0xff) || // JPEG
    startsWith(bytes, 0x47, 0x49, 0x46, 0x38) || // GIF
    startsWith(bytes, 0x42, 0x4d) || // BMP
    (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') ||
    ascii(bytes, 4, 12) === 'ftypavif' ||
    /^\uFEFF?\s*<(\?xml|svg|!)/.test(new TextDecoder().decode(bytes.subarray(0, 64)))
  ) {
    return 'web';
  }
  if (
    (startsWith(bytes, 1, 0, 0, 0) && ascii(bytes, 40, 44) === ' EMF') ||
    startsWith(bytes, 0xd7, 0xcd, 0xc6, 0x9a) || // WMF with a placeable header
    ((bytes[0] === 1 || bytes[0] === 2) && bytes[1] === 0 && bytes[2] === 9 && bytes[3] === 0) || // WMF
    startsWith(bytes, 0x1f, 0x8b) // EMZ or WMZ: the same, compressed
  ) {
    return 'metafile';
  }
  return 'unknown';
}

/** A picture that says why there is no picture, in place of the browser's broken-image icon. */
export function placeholderImageUrl(message: string): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120">' +
    '<rect x="1" y="1" width="318" height="118" fill="#f6f6f6" stroke="#9a9a9a" stroke-dasharray="6 4"/>' +
    `<text x="160" y="56" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#444">${message}` +
    '<tspan x="160" dy="22">Open the file in Word to see it.</tspan></text></svg>';
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

async function toShowableUrl(url: string | null): Promise<string | null> {
  const comma = url?.startsWith('data:') ? url.indexOf(',') : -1;
  if (!url || comma < 0) return null;
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0));
  const kind = classifyDocxImage(bytes);
  if (kind === 'web') return url;
  if (kind === 'unknown') return null;
  // Large and seldom needed: loads only for a file that has such a picture.
  const { convertMetafileToSvgDataUrl } = await import('emf-converter');
  return convertMetafileToSvgDataUrl(bytes).catch(() => null);
}

/** Makes every picture showable: converts Windows metafiles and marks the pictures that cannot be shown. */
export async function repairDocxImages(root: ParentNode): Promise<void> {
  const cache = new Map<string | null, Promise<string | null>>();
  await Promise.all(
    Array.from(root.querySelectorAll('img, image')).map(async (el) => {
      const attr = el.localName === 'img' ? 'src' : 'href';
      const source = el.getAttribute(attr);
      if (!cache.has(source)) cache.set(source, toShowableUrl(source).catch(() => null));
      const url = await cache.get(source)!;
      if (url !== source) el.setAttribute(attr, url ?? placeholderImageUrl('This picture has no preview.'));
      if (!url && el.localName === 'img') el.setAttribute('alt', 'Picture without a preview');
    })
  );
}
