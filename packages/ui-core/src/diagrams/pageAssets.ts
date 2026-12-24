/**
 * Puts the local files of an HTML page (styles, scripts, images, fonts, media) into its preview
 * copy as `data:` addresses. The preview frame has no origin and its security policy blocks the
 * network, so it cannot load them from a web or `blob:` address.
 */
import { bytesToBase64 } from '../base64.ts';
import { rewriteCssUrls, rewriteLocalAssetUrls } from './htmlPreview.ts';

/** Reads the workspace files of one page. Paths are relative to the document that `pagePath` is relative to. */
export interface PageAssetReader {
  size(relPath: string): Promise<number>;
  read(relPath: string): Promise<Uint8Array>;
}

/** Bytes read for one page. Files that do not fit are left out. */
export const MAX_PAGE_ASSET_BYTES = 25 * 1024 * 1024;
/** Text added to one page. A file that the page uses more than once counts each time. */
const MAX_PAGE_ASSET_CHARS = 2 * MAX_PAGE_ASSET_BYTES;
const MAX_CSS_DEPTH = 5;

/** Only these files are read. Other files, such as a linked `.html` or `.env`, never reach the page. */
const ASSET_TYPES: Record<string, string> = {
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  png: 'image/png',
  apng: 'image/apng',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  vtt: 'text/vtt',
};

/** `rel` as written in the file `from`, made relative to where `from` is relative to. */
function joinFrom(from: string, rel: string): string {
  if (rel.startsWith('/')) return rel;
  const parts = from.split('/').slice(0, -1).filter((p) => p !== '.');
  for (const part of rel.split('/')) {
    if (part === '..' && parts.length && parts[parts.length - 1] !== '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/**
 * Returns `html` with its local files inside it. A file that is missing or too large keeps its address.
 * `pagePath` is the address of a page inside another document; leave it out when paths are relative to the page.
 */
export async function embedPageAssets(html: string, reader: PageAssetReader, pagePath = ''): Promise<string> {
  const budget = { left: MAX_PAGE_ASSET_CHARS };
  let bytesLeft = MAX_PAGE_ASSET_BYTES;
  const files = new Map<string, Promise<Uint8Array | null>>();

  const load = (path: string): Promise<Uint8Array | null> => {
    let file = files.get(path);
    if (!file) {
      file = (async () => {
        const size = await reader.size(path);
        if (size > bytesLeft) return null;
        bytesLeft -= size;
        return reader.read(path);
      })().catch(() => null);
      files.set(path, file);
    }
    return file;
  };

  /** `parents`: the style sheets that lead to this file, so that sheets which import each other end. */
  const embed = async (path: string, parents: string[]): Promise<string | null> => {
    const type = ASSET_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
    if (!type || parents.includes(path) || parents.length > MAX_CSS_DEPTH) return null;
    let bytes = await load(path);
    if (!bytes) return null;
    if (type === 'text/css') {
      const css = new TextDecoder().decode(bytes);
      const full = await rewriteCssUrls(css, (rel) => embed(joinFrom(path, rel), [...parents, path]), budget);
      if (full !== css) bytes = new TextEncoder().encode(full);
    }
    return `data:${type};base64,${bytesToBase64(bytes)}`;
  };

  return rewriteLocalAssetUrls(html, (rel) => embed(joinFrom(pagePath, rel), []), budget);
}
