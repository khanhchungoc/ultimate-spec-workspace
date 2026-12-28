/** Forward slashes, no double slash, no slash at the end. */
export function normalizePath(p: string): string {
  const s = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}

/** True when `p` is a non-empty workspace-relative path without traversal or drive/root prefixes. */
export function isSafeRelativePath(p: string): boolean {
  if (!p || p.includes('\0')) return false;
  const s = p.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[a-zA-Z]:/.test(s)) return false;
  const segments = s.split('/');
  return segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

