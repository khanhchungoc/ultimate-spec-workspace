/** Leaf module (no imports): link allowlist shared by the renderer and the Gherkin colorizer. */

const ALLOWED_LINK_SCHEMES = new Set(['https', 'http', 'mailto', 'tel']);

/**
 * True for local `file:///` (or `file://localhost/`) URIs with a non-empty file path.
 * Rejects remote UNC hosts (`file://server/share/...`, `file:////server/share/...`).
 */
export function isSafeLocalFileUrl(url: string): boolean {
  const cleaned = url.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!/^file:\/\//i.test(cleaned)) return false;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'file:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== '' && host !== 'localhost') return false;
    if (parsed.pathname.startsWith('//') || parsed.pathname.length <= 1) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Sanitizes a link href: allows `https:`, `http:`, `mailto:`, `tel:`, safe local
 * `file:///` paths, or relative/fragment paths (no scheme before the first `/`, `?`, or `#`).
 * Rejects protocol-relative URLs (`//...`) and dangerous schemes (`javascript:`, `vbscript:`, `data:`, remote `file://host/...`) with `#`.
 */
export function sanitizeLinkHref(url: string): string {
  const cleaned = url.replace(/[\u0000-\u001F\u007F]+/g, '').trim();
  if (!cleaned || /^[/\\]{2}/.test(cleaned)) return '#';
  const beforeSep = cleaned.split(/[/?#]/, 1)[0];
  const colonIdx = beforeSep.indexOf(':');
  if (colonIdx !== -1) {
    const scheme = beforeSep.slice(0, colonIdx).trim().toLowerCase();
    if (scheme === 'file') {
      return isSafeLocalFileUrl(cleaned) ? cleaned : '#';
    }
    if (!ALLOWED_LINK_SCHEMES.has(scheme)) {
      return '#';
    }
  }
  return cleaned;
}
