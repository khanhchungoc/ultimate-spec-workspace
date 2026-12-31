import type { FileMetadata, RemoteFileLink } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { formatByteSize, formatModifiedDate, getFileBasename } from '../previews/previewTypes.ts';
import { iconSvg } from './icons.ts';

export interface DocumentStats {
  lines: number;
  words: number;
  tokens: number;
}

export interface FileMetadataEntry {
  key: string;
  label: string;
  value: string;
  title?: string;
  muted?: boolean;
  /** Shown as a link that opens this address, with a copy button for it. */
  href?: string;
}

export type FileMetaLoadState = 'idle' | 'loading' | 'ready' | 'error';

export interface BuildFileMetadataInput {
  relativePath: string;
  text: string;
  fileMeta: FileMetadata | null;
  loadState: FileMetaLoadState;
  /** null or absent: no Remote row. */
  remoteLink?: RemoteFileLink | null;
}

export interface CreateFileMetadataSectionOptions {
  entries: FileMetadataEntry[];
  open: boolean;
  onToggle: (isOpen: boolean) => void;
  onOpenUrl?: (url: string) => void;
}

/**
 * Computes line, word, and estimated AI token counts (~4 chars/token) for a text document.
 */
export function computeDocumentStats(text: string): DocumentStats {
  if (!text) return { lines: 0, words: 0, tokens: 0 };
  const lines = text.split(/\r?\n/).length;
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const tokens = Math.max(1, Math.ceil(text.length / 4));
  return { lines, words, tokens };
}

/**
 * Builds ordered key-value metadata rows for the right-panel File Metadata section.
 */
export function buildFileMetadataEntries(input: BuildFileMetadataInput): FileMetadataEntry[] {
  const name = input.fileMeta?.name || getFileBasename(input.relativePath);
  const stats = computeDocumentStats(input.text);

  let sizeValue: string;
  let sizeTitle: string | undefined;
  let sizeMuted = false;
  if (input.fileMeta && Number.isFinite(input.fileMeta.size) && input.fileMeta.size >= 0) {
    sizeValue = formatByteSize(input.fileMeta.size);
    sizeTitle = `${input.fileMeta.size.toLocaleString()} bytes`;
  } else if (input.loadState === 'loading') {
    sizeValue = 'Loading…';
    sizeMuted = true;
  } else {
    const fallbackBytes = new TextEncoder().encode(input.text).byteLength;
    sizeValue = formatByteSize(fallbackBytes);
    sizeTitle = `${fallbackBytes.toLocaleString()} bytes`;
  }

  let modifiedValue: string;
  let modifiedTitle: string | undefined;
  let modifiedMuted = false;
  if (input.fileMeta?.modifiedAt) {
    modifiedValue = formatModifiedDate(input.fileMeta.modifiedAt);
    modifiedTitle = input.fileMeta.modifiedAt;
  } else if (input.loadState === 'loading') {
    modifiedValue = 'Loading…';
    modifiedMuted = true;
  } else {
    modifiedValue = '—';
    modifiedMuted = true;
  }

  const tokenValue = stats.tokens === 0 ? '0' : `~${stats.tokens.toLocaleString()}`;
  const tokenTitle = `Estimated ~${stats.tokens.toLocaleString()} tokens (~4 chars/token, ${input.text.length.toLocaleString()} chars)`;

  const entries: FileMetadataEntry[] = [
    { key: 'name', label: 'Name', value: name, title: name },
    { key: 'path', label: 'Path', value: input.relativePath, title: input.relativePath },
    { key: 'size', label: 'Size', value: sizeValue, title: sizeTitle, muted: sizeMuted },
    { key: 'modified', label: 'Modified', value: modifiedValue, title: modifiedTitle, muted: modifiedMuted },
    { key: 'lines', label: 'Lines', value: stats.lines.toLocaleString() },
    { key: 'words', label: 'Words', value: stats.words.toLocaleString() },
    { key: 'tokens', label: 'Token size (est.)', value: tokenValue, title: tokenTitle },
  ];
  if (input.remoteLink) {
    const { service, url } = input.remoteLink;
    // Only https addresses become a link.
    const href = url?.startsWith('https://') ? url : undefined;
    entries.splice(2, 0, href
      ? { key: 'remote', label: 'Remote', value: `Open on ${service}`, title: href, href }
      : { key: 'remote', label: 'Remote', value: 'Not pushed yet', muted: true });
  }
  return entries;
}

function copyButtonHtml(copyLabel: string, value: string): string {
  return `<button type="button" class="sb-file-meta-copy-btn sb-icon-btn is-sm" data-copy-value="${escapeHtml(value)}" aria-label="${escapeHtml(copyLabel)}" title="${escapeHtml(copyLabel)}">${iconSvg('copy', 12)}</button>`;
}

/**
 * Renders escaped `<dt>`/`<dd>` pairs for the file metadata definition list.
 */
export function renderFileMetadataRowsHtml(entries: FileMetadataEntry[]): string {
  return entries
    .map((entry) => {
      const valClass = entry.muted ? 'sb-file-meta-val sb-file-meta-val-muted' : 'sb-file-meta-val';
      const titleAttr = entry.title ? ` title="${escapeHtml(entry.title)}"` : '';
      const copyValue = entry.href ?? (entry.key === 'name' ? entry.value : '');
      if (copyValue) {
        const text = entry.href
          ? `<span class="sb-file-meta-val-text"><button type="button" class="sb-file-meta-link" data-open-url="${escapeHtml(entry.href)}">${escapeHtml(entry.value)}</button></span>`
          : `<span class="sb-file-meta-val-text">${escapeHtml(entry.value)}</span>`;
        const copyLabel = entry.href ? `Copy ${entry.label} link` : `Copy ${entry.label}`;
        return `<dt class="sb-file-meta-key">${escapeHtml(entry.label)}</dt><dd class="${valClass} sb-file-meta-val-copyable"${titleAttr}>${text}${copyButtonHtml(copyLabel, copyValue)}</dd>`;
      }
      return `<dt class="sb-file-meta-key">${escapeHtml(entry.label)}</dt><dd class="${valClass}"${titleAttr}>${escapeHtml(entry.value)}</dd>`;
    })
    .join('');
}

/**
 * Creates a collapsible `<details>` File Metadata section for the Outline pane.
 */
export function createFileMetadataSection(
  doc: Document,
  opts: CreateFileMetadataSectionOptions
): HTMLDetailsElement {
  const details = doc.createElement('details');
  details.className = 'sb-file-meta-panel';
  details.open = opts.open;
  details.setAttribute('aria-label', 'File metadata');

  const summary = doc.createElement('summary');
  summary.className = 'sb-file-meta-summary';

  const title = doc.createElement('span');
  title.className = 'sb-file-meta-title';
  title.textContent = 'File metadata';
  summary.appendChild(title);

  const body = doc.createElement('div');
  body.className = 'sb-file-meta-body';

  const grid = doc.createElement('dl');
  grid.className = 'sb-file-meta-grid';
  grid.innerHTML = renderFileMetadataRowsHtml(opts.entries);
  grid.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const link = target?.closest?.('.sb-file-meta-link') as HTMLElement | null;
    if (link?.dataset.openUrl) {
      opts.onOpenUrl?.(link.dataset.openUrl);
      return;
    }
    const copyBtn = target?.closest?.('.sb-file-meta-copy-btn') as HTMLButtonElement | null;
    if (!copyBtn) return;
    const value = copyBtn.dataset.copyValue ?? '';
    if (!value) return;
    const markCopied = () => {
      copyBtn.classList.add('is-copied');
      copyBtn.innerHTML = iconSvg('check', 12);
      setTimeout(() => {
        copyBtn.classList.remove('is-copied');
        copyBtn.innerHTML = iconSvg('copy', 12);
      }, 1200);
    };
    const clip = (doc.defaultView ?? globalThis).navigator?.clipboard;
    if (clip?.writeText) {
      void clip.writeText(value).then(markCopied, () => {});
    }
  });
  body.appendChild(grid);

  details.append(summary, body);

  let lastKnownOpen = opts.open;
  details.addEventListener('toggle', () => {
    if (details.open === lastKnownOpen) return;
    lastKnownOpen = details.open;
    opts.onToggle(details.open);
  });

  return details;
}
