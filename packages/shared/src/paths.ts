/** Forward slashes, no double slash, no slash at the end. */
export function normalizePath(p: string): string {
  const s = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
}
