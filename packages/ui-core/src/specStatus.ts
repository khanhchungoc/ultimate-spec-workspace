/** How status text is compared. Kept apart so that the board and the colours can share it without imports. */

/** `✅ Done (2026-01-01)` is `Done`. */
export function statusText(status: string): string {
  const text = status.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim();
  const open = /[)\]]$/.test(text) ? Math.max(text.lastIndexOf('('), text.lastIndexOf('[')) : -1;
  return (open > 0 ? text.slice(0, open) : text).trim();
}

/** `To Do`, `to-do` and `TODO` are the same status. */
export function statusKey(status: string): string {
  return statusText(status).toLowerCase().replace(/[\s_'’-]+/g, '');
}
