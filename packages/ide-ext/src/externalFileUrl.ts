import * as path from 'path';
import { fileURLToPath } from 'url';

/**
 * Office documents the spec browser cannot show: they open in their own app
 * (Word, PowerPoint...), unless VS Code has a viewer for them (see opensInVsCodeViewer).
 */
export const OFFICE_EXTERNAL_EXTENSIONS = new Set([
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.xls',
  '.xlsm',
  '.pdf',
  '.vsd',
  '.vsdx',
]);

/**
 * Explicit allowlist of safe document/media extensions that the webview may ask the OS to open.
 * Blocks executables, scripts, shortcuts, and installers (.exe, .bat, .cmd, .ps1, .sh, .vbs, .js, .msi, .lnk, .url, etc.).
 */
export const SAFE_EXTERNAL_EXTENSIONS = new Set([
  ...OFFICE_EXTERNAL_EXTENSIONS,
  '.xlsx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.bmp',
  '.ico',
  '.avif',
  '.csv',
  '.tsv',
  '.eml',
  '.msg',
  '.txt',
  '.md',
  '.markdown',
]);

/**
 * Office files that can run code when opened: never opened from a `file:` link, and asked about
 * first elsewhere (see checkExternalOpen).
 */
export const MACRO_EXTENSIONS = new Set([
  '.xlsm',
  '.xlsb',
  '.xltm',
  '.xlam',
  '.docm',
  '.dotm',
  '.pptm',
  '.potm',
  '.ppam',
  '.ppsm',
  '.sldm',
]);

const blockedTypeError = (baseName: string, ext: string) =>
  `Blocked opening "${baseName}" externally: unsupported or unsafe file type (${ext || 'no extension'})`;

export type ExternalOpenCheck = { ok: true; question: string | null } | { ok: false; error: string };

/**
 * The rule for every file the extension hands to the OS. `question` is what to ask the user
 * first, if anything. `realPath` is where the file really is, because the app that opens a link
 * gets the file behind it.
 */
export function checkExternalOpen(
  fsPath: string,
  opts: { realPath?: string; outsideWorkspace?: boolean } = {}
): ExternalOpenCheck {
  const extOf = (p: string) => path.extname(p).toLowerCase();
  const baseName = path.basename(fsPath);
  if (!SAFE_EXTERNAL_EXTENSIONS.has(extOf(fsPath))) {
    return { ok: false, error: blockedTypeError(baseName, extOf(fsPath)) };
  }
  const reasons: string[] = [];
  if ([fsPath, opts.realPath ?? fsPath].some((p) => MACRO_EXTENSIONS.has(extOf(p)))) {
    reasons.push('It can contain macros, which run code on your computer.');
  }
  if (opts.outsideWorkspace) reasons.push('It is outside the workspace.');
  return { ok: true, question: reasons.length ? `Open ${baseName}? ${reasons.join(' ')}` : null };
}

export type SafeLocalFileUrlResult =
  | { ok: true; fsPath: string; ext: string }
  | { ok: false; error: string };

/**
 * Validates a `file://` URL and resolves it to a local filesystem path when safe.
 * Rejects remote UNC hosts (`file://server/share/...`, `file:////server/share/...`)
 * and extensions outside `SAFE_EXTERNAL_EXTENSIONS`.
 */
export function resolveSafeLocalFileUrl(
  rawUrl: string,
  platform: NodeJS.Platform = process.platform
): SafeLocalFileUrlResult {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Blocked invalid file URL' };
  }

  if (parsed.protocol !== 'file:') {
    return { ok: false, error: 'Blocked external URL with disallowed scheme' };
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== '' && host !== 'localhost') {
    return { ok: false, error: 'Blocked remote file URL host' };
  }

  if (parsed.pathname.startsWith('//') || parsed.pathname.length <= 1) {
    return { ok: false, error: 'Blocked remote or empty file URL path' };
  }

  let fsPath: string;
  try {
    fsPath = fileURLToPath(parsed, { windows: platform === 'win32' });
  } catch {
    return { ok: false, error: 'Blocked invalid local file URL path' };
  }

  if (!fsPath || fsPath.includes('\0')) {
    return { ok: false, error: 'Blocked invalid local file URL path' };
  }

  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const ext = pathApi.extname(fsPath).toLowerCase();
  const baseName = pathApi.basename(fsPath) || fsPath;
  if (!SAFE_EXTERNAL_EXTENSIONS.has(ext) || MACRO_EXTENSIONS.has(ext)) {
    return { ok: false, error: blockedTypeError(baseName, ext) };
  }

  return { ok: true, fsPath, ext };
}
