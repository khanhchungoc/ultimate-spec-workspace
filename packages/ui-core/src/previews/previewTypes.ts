import type { FileMetadata } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';

export type PreviewFileKind = 'markdown' | 'image' | 'spreadsheet' | 'delimited' | 'email' | 'pdf' | 'docx' | 'pptx';

export const REPO_BLOAT_BYTES = 10 * 1024 * 1024;
export const MAX_BINARY_PREVIEW_BYTES = 50 * 1024 * 1024;

export class PreviewFileTooLargeError extends Error {
  readonly sizeBytes: number;
  readonly maxBytes: number;

  constructor(sizeBytes: number, maxBytes: number = MAX_BINARY_PREVIEW_BYTES) {
    super(
      `File size (${formatByteSize(sizeBytes)}) exceeds the ${formatByteSize(maxBytes)} in-tab preview limit.`
    );
    this.name = 'PreviewFileTooLargeError';
    this.sizeBytes = sizeBytes;
    this.maxBytes = maxBytes;
  }
}

export const IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
  '.bmp',
  '.ico',
] as const;

export const SPREADSHEET_EXTENSIONS = ['.xlsx'] as const;
export const DELIMITED_EXTENSIONS = ['.csv', '.tsv'] as const;
export const EMAIL_EXTENSIONS = ['.eml', '.msg'] as const;
export const PDF_EXTENSIONS = ['.pdf'] as const;
export const DOCX_EXTENSIONS = ['.docx'] as const;
export const PPTX_EXTENSIONS = ['.pptx'] as const;

export interface PreviewContext {
  relativePath: string;
  readBinary: () => Promise<Uint8Array>;
  readText: () => Promise<string>;
  getAssetUrl: () => Promise<string>;
  getFileInfo: () => Promise<FileMetadata>;
  onOpenExternal: () => void;
  onOpenInDefaultTab?: () => void;
  onQuoteFile?: (suffix?: string) => void;
  onTableRendered?: () => void;
  maxPreviewBytes?: number;
  initialReviewMode?: boolean;
}

/** Search and navigation inside an open workbook or table. */
export interface WorkbookView {
  /** Shows a cell by its address (`Lookups!C5`) and marks it. */
  revealCell: (ref: string) => void;
  /** Finds the cells that match, on all sheets. `start` is the first match on the open sheet or after it. */
  find: (re: RegExp | null) => { count: number; start: number };
  /** Shows a match of the last `find`. */
  revealMatch: (index: number) => void;
}

export interface PreviewMountHandle {
  destroy: () => void;
  setReviewMode?: (on: boolean) => void;
  workbook?: WorkbookView;
}

export function getFileExtension(relativePath: string): string {
  const clean = relativePath.split(/[?#]/)[0].toLowerCase();
  const base = clean.split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  return dotIdx > 0 ? base.slice(dotIdx) : '';
}

export function classifyPreviewFile(relativePath: string): PreviewFileKind {
  const ext = getFileExtension(relativePath);
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return 'image';
  if ((SPREADSHEET_EXTENSIONS as readonly string[]).includes(ext)) return 'spreadsheet';
  if ((DELIMITED_EXTENSIONS as readonly string[]).includes(ext)) return 'delimited';
  if ((EMAIL_EXTENSIONS as readonly string[]).includes(ext)) return 'email';
  if ((PDF_EXTENSIONS as readonly string[]).includes(ext)) return 'pdf';
  if ((DOCX_EXTENSIONS as readonly string[]).includes(ext)) return 'docx';
  if ((PPTX_EXTENSIONS as readonly string[]).includes(ext)) return 'pptx';
  return 'markdown';
}

/** Plain text files the spec browser opens in its text editor (colour-coded where it knows the format). */
export const PLAIN_TEXT_EXTENSIONS = [
  '.txt', '.text', '.log', '.json', '.yaml', '.yml', '.xml',
  '.jsonl', '.ndjson', '.jsonc', '.toml', '.ini', '.feature', '.sql',
] as const;

/** Text files the spec browser renders itself (Markdown, Mermaid, HTML diagrams, plain text). */
export const SPEC_TEXT_EXTENSIONS = ['.md', '.markdown', '.mmd', '.mermaid', '.html', ...PLAIN_TEXT_EXTENSIONS] as const;

export function isPlainTextFile(relativePath: string): boolean {
  return (PLAIN_TEXT_EXTENSIONS as readonly string[]).includes(getFileExtension(relativePath));
}

/**
 * True for files the spec browser shows when picked in a file list. Anything
 * else (code, archives...) opens in the editor's own viewer.
 * Links and embeds inside a spec are not affected.
 */
export function isSpecBrowserFile(relativePath: string): boolean {
  const kind = classifyPreviewFile(relativePath);
  return (
    kind !== 'markdown' ||
    (SPEC_TEXT_EXTENSIONS as readonly string[]).includes(getFileExtension(relativePath))
  );
}

export function isBinaryOrReferencePreview(relativePath: string): boolean {
  return classifyPreviewFile(relativePath) !== 'markdown';
}

export function getFileBasename(relativePath: string): string {
  return relativePath.split(/[\\/]/).pop() || relativePath;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatModifiedDate(isoDate: string): string {
  if (!isoDate) return 'Unknown';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

export function renderBloatGuardrailHtml(sizeBytes: number | undefined): string {
  if (sizeBytes === undefined || sizeBytes <= REPO_BLOAT_BYTES) return '';
  return `<div class="sb-bloat-banner" role="alert"><strong>Large Binary (${escapeHtml(formatByteSize(sizeBytes))}):</strong> Files over 10 MB can bloat Git history. Consider Git LFS or a <code>.gitignore</code>d reference folder.</div>`;
}

export interface PreviewHeaderOptions {
  badge: string;
  title: string;
  metaText?: string;
  onOpenExternal: () => void;
  onQuoteFile?: () => void;
  extraButtons?: Array<{ label: string; className?: string; onClick: () => void }>;
}

export function createPreviewHeader(doc: Document, opts: PreviewHeaderOptions): HTMLElement {
  const bar = doc.createElement('div');
  bar.className = 'sb-preview-header';

  const left = doc.createElement('div');
  left.className = 'sb-preview-header-meta';

  const badge = doc.createElement('span');
  badge.className = 'sb-preview-badge';
  badge.textContent = opts.badge;
  left.appendChild(badge);

  const title = doc.createElement('span');
  title.className = 'sb-preview-title';
  title.textContent = opts.title;
  left.appendChild(title);

  if (opts.metaText) {
    const meta = doc.createElement('span');
    meta.className = 'sb-preview-meta-text';
    meta.textContent = opts.metaText;
    left.appendChild(meta);
  }

  const actions = doc.createElement('div');
  actions.className = 'sb-preview-header-actions';

  for (const extra of opts.extraButtons ?? []) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = extra.className ? `sb-btn ${extra.className}` : 'sb-btn';
    btn.textContent = extra.label;
    btn.addEventListener('click', extra.onClick);
    actions.appendChild(btn);
  }

  if (opts.onQuoteFile) {
    const quoteBtn = doc.createElement('button');
    quoteBtn.type = 'button';
    quoteBtn.className = 'sb-btn sb-preview-quote-btn';
    quoteBtn.textContent = 'Quote File';
    quoteBtn.addEventListener('click', () => opts.onQuoteFile?.());
    actions.appendChild(quoteBtn);
  }

  const openExtBtn = doc.createElement('button');
  openExtBtn.type = 'button';
  openExtBtn.className = 'sb-btn primary sb-open-external-btn';
  openExtBtn.textContent = 'Open in Native App';
  openExtBtn.addEventListener('click', opts.onOpenExternal);
  actions.appendChild(openExtBtn);

  bar.appendChild(left);
  bar.appendChild(actions);
  return bar;
}

/**
 * Loads raw bytes for a binary preview, preferring direct `getAssetUrl()` + `fetch()`
 * (avoiding base64 `postMessage` overhead) with fallback to `readBinary()`.
 * Enforces `ctx.maxPreviewBytes ?? MAX_BINARY_PREVIEW_BYTES`.
 */
export async function loadBinaryPreviewBytes(ctx: PreviewContext): Promise<Uint8Array> {
  const maxBytes = ctx.maxPreviewBytes ?? MAX_BINARY_PREVIEW_BYTES;

  if (typeof ctx.getAssetUrl === 'function' && typeof globalThis.fetch === 'function') {
    try {
      const url = await ctx.getAssetUrl();
      if (url) {
        const res = await globalThis.fetch(url);
        if (res.ok) {
          const lenHeader = res.headers?.get?.('content-length');
          if (lenHeader !== null && lenHeader !== undefined && lenHeader !== '') {
            const len = Number(lenHeader);
            if (Number.isFinite(len) && len > maxBytes) {
              throw new PreviewFileTooLargeError(len, maxBytes);
            }
          }
          const buf = new Uint8Array(await res.arrayBuffer());
          if (buf.byteLength > maxBytes) {
            throw new PreviewFileTooLargeError(buf.byteLength, maxBytes);
          }
          return buf;
        }
      }
    } catch (err) {
      if (err instanceof PreviewFileTooLargeError) {
        throw err;
      }
      // Fall through to readBinary fallback when asset URL fetch is unavailable or fails.
    }
  }

  if (typeof ctx.readBinary === 'function') {
    const bytes = await ctx.readBinary();
    if (bytes.byteLength > maxBytes) {
      throw new PreviewFileTooLargeError(bytes.byteLength, maxBytes);
    }
    return bytes;
  }

  throw new Error('Binary file reading is not supported in this host.');
}
