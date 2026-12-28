/** The "Cite to AI" button of a row: copies a Markdown link and shows a check mark. */
import type { FileOp, FileOpResult } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { workspaceMarkdownLink } from './fileManage.ts';
import { iconSvg } from './icons.ts';

export function copyLinkButtonHtml(path: string, target: string, heading?: { text: string; slug: string }): string {
  const attrs = heading ? ` data-copy-md-heading="${escapeHtml(heading.text)}" data-copy-md-slug="${escapeHtml(heading.slug)}"` : '';
  return `<button class="sb-tree-copy-btn sb-icon-btn is-sm" type="button" tabindex="-1" aria-hidden="true" data-copy-md-path="${escapeHtml(path)}"${attrs} title="Cite to AI: copy a Markdown link to this ${target}">${iconSvg('cite', 12)}</button>`;
}

/** True when the click was on the button. */
export function handleCopyLinkClick(e: Event, doc: Document, fileOp?: (op: FileOp) => Promise<FileOpResult>): boolean {
  const button = (e.target as HTMLElement).closest('[data-copy-md-path]') as HTMLElement | null;
  const path = button?.dataset.copyMdPath;
  if (!button || !path) return false;
  e.stopPropagation();
  const { copyMdSlug: slug, copyMdHeading: heading } = button.dataset;
  const text = workspaceMarkdownLink(path, slug ? { text: heading ?? '', slug } : undefined);
  if (fileOp) void fileOp({ op: 'copyText', text });
  else void doc.defaultView?.navigator?.clipboard?.writeText?.(text);
  button.classList.add('is-copied');
  button.innerHTML = iconSvg('check', 12);
  setTimeout(() => {
    button.classList.remove('is-copied');
    button.innerHTML = iconSvg('cite', 12);
  }, 1200);
  return true;
}
