import type { FileMetadata } from '../adapter.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import {
  REPO_BLOAT_BYTES,
  createPreviewHeader,
  formatByteSize,
  formatModifiedDate,
  getFileBasename,
  getFileExtension,
  renderBloatGuardrailHtml,
  type PreviewContext,
  type PreviewMountHandle,
} from './previewTypes.ts';

function resolveEmailFormatInfo(relativePath: string): { badge: string; formatLabel: string } {
  const ext = getFileExtension(relativePath);
  if (ext === '.msg') {
    return { badge: 'MSG', formatLabel: 'Outlook Message (.msg)' };
  }
  if (ext === '.eml') {
    return { badge: 'EML', formatLabel: 'Internet Email Message (.eml)' };
  }
  const fallbackBadge = ext ? ext.slice(1).toUpperCase() : 'EMAIL';
  return { badge: fallbackBadge, formatLabel: `Email Message (${ext || 'unknown'})` };
}

function formatSizeDetail(size: number, metadataFailed: boolean): string {
  if (metadataFailed || !Number.isFinite(size) || size < 0) {
    return 'Unknown';
  }
  return `${formatByteSize(size)} (${size.toLocaleString()} bytes)`;
}

/**
 * Mounts a read-only metadata card preview for `.eml` and `.msg` email files.
 * Never reads or parses email bodies or attachments inline.
 */
export async function mountEmailMetadataCard(
  container: HTMLElement,
  ctx: PreviewContext
): Promise<PreviewMountHandle> {
  let destroyed = false;
  const doc = container.ownerDocument;
  container.innerHTML = '';

  let fileInfo: FileMetadata;
  let metadataError: string | null = null;
  try {
    fileInfo = await ctx.getFileInfo();
  } catch (err) {
    metadataError = err instanceof Error ? err.message : 'Unable to read file metadata.';
    fileInfo = {
      name: getFileBasename(ctx.relativePath),
      size: 0,
      modifiedAt: '',
    };
  }

  if (destroyed) {
    return {
      destroy: () => {
        container.innerHTML = '';
      },
    };
  }

  const fileName = fileInfo.name || getFileBasename(ctx.relativePath);
  const { badge, formatLabel } = resolveEmailFormatInfo(ctx.relativePath);

  const header = createPreviewHeader(doc, {
    badge,
    title: fileName,
    metaText: fileInfo.size ? formatByteSize(fileInfo.size) : undefined,
    onOpenExternal: ctx.onOpenExternal,
    onQuoteFile: ctx.onQuoteFile ? () => ctx.onQuoteFile?.() : undefined,
  });
  container.appendChild(header);

  const body = doc.createElement('div');
  body.className = 'sb-email-preview';

  const bloatHtml = fileInfo.size > REPO_BLOAT_BYTES ? renderBloatGuardrailHtml(fileInfo.size) : '';
  const warningHtml = metadataError
    ? `<div class="sb-email-warning" role="status">Metadata unavailable: ${escapeHtml(metadataError)}</div>`
    : '';
  if (bloatHtml || warningHtml) {
    body.innerHTML = `${bloatHtml}${warningHtml}`;
  }

  const card = doc.createElement('div');
  card.className = 'sb-email-card';

  const sizeText = formatSizeDetail(fileInfo.size, metadataError !== null);
  const modifiedText = formatModifiedDate(fileInfo.modifiedAt);

  card.innerHTML = [
    `<div class="sb-email-card-header">`,
    `  <span class="sb-email-badge">${escapeHtml(badge)}</span>`,
    `  <span class="sb-email-filename">${escapeHtml(fileName)}</span>`,
    `</div>`,
    `<dl class="sb-email-meta-grid">`,
    `  <dt>File Name</dt><dd>${escapeHtml(fileName)}</dd>`,
    `  <dt>Workspace Path</dt><dd>${escapeHtml(ctx.relativePath)}</dd>`,
    `  <dt>Format</dt><dd>${escapeHtml(formatLabel)}</dd>`,
    `  <dt>Size</dt><dd>${escapeHtml(sizeText)}</dd>`,
    `  <dt>Modified</dt><dd title="${escapeHtml(fileInfo.modifiedAt)}">${escapeHtml(modifiedText)}</dd>`,
    `</dl>`,
    `<p class="sb-email-note">Email contents are not parsed inline. Use Open in Native App to view the message and attachments in your mail client.</p>`,
  ].join('');

  const actions = doc.createElement('div');
  actions.className = 'sb-email-actions';

  const openBtn = doc.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'sb-btn primary sb-open-external-btn';
  openBtn.textContent = 'Open in Native App';
  openBtn.addEventListener('click', ctx.onOpenExternal);
  actions.appendChild(openBtn);

  if (ctx.onQuoteFile) {
    const quoteBtn = doc.createElement('button');
    quoteBtn.type = 'button';
    quoteBtn.className = 'sb-btn sb-preview-quote-btn';
    quoteBtn.textContent = 'Quote File';
    quoteBtn.addEventListener('click', () => ctx.onQuoteFile?.());
    actions.appendChild(quoteBtn);
  }

  card.appendChild(actions);
  body.appendChild(card);
  container.appendChild(body);

  return {
    destroy: () => {
      destroyed = true;
      container.innerHTML = '';
    },
  };
}
