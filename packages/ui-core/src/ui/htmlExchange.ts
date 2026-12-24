import DOMPurify from 'dompurify';
import type { StorageAdapter } from '../adapter.ts';
import type { HtmlCommentImportPlan } from '../export/htmlCommentImport.ts';
import type { AppSession } from './appSession.ts';
import { showConfirmDialog } from './confirmDialog.ts';
import { isMarkdownFile } from './fileBrowser.ts';

export interface HtmlExchangeDeps {
  adapter: StorageAdapter;
  container: HTMLElement;
  docEl: HTMLElement;
  /** HTML of a linked diagram that is on the page already. */
  loadedDiagramHtml(relPath: string): string | undefined;
  loadFile(relPath: string): Promise<void>;
  /** Changes the open document, as an unsaved edit. */
  mutateCommentsMarkdown(transform: (md: string) => string): void;
  flashStatus(text: string): void;
}

export interface HtmlExchange {
  exportHtml(): Promise<void>;
  importHtml(htmlContent: string, fileName?: string): Promise<void>;
  pickAndImportHtml(): Promise<void>;
}

/** The words of the import dialog: what comes in, and a sample of it. */
export function describeImport(
  plan: Pick<HtmlCommentImportPlan, 'newComments' | 'updates' | 'unanchoredCount'>
): { summary: string; previewItems: string[]; fallbackNote: string } {
  const newReplyCount = plan.updates.reduce((acc, u) => acc + u.addedReplies.length, 0);
  const statusCount = plan.updates.filter((u) => Boolean(u.nextStatus)).length;
  const summaryParts: string[] = [];
  if (plan.newComments.length > 0) {
    summaryParts.push(`${plan.newComments.length} new comment${plan.newComments.length === 1 ? '' : 's'}`);
  }
  if (newReplyCount > 0) {
    summaryParts.push(`${newReplyCount} new ${newReplyCount === 1 ? 'reply' : 'replies'}`);
  }
  if (statusCount > 0) {
    summaryParts.push(`${statusCount} status ${statusCount === 1 ? 'update' : 'updates'}`);
  }

  const previewItems: string[] = [];
  for (const nc of plan.newComments.slice(0, 6)) {
    previewItems.push(`New (L${nc.targetBlockStartLine}): ${nc.authoredText.slice(0, 100)}`);
  }
  for (const upd of plan.updates.slice(0, 6)) {
    for (const r of upd.addedReplies) {
      previewItems.push(`Reply: ${r.slice(0, 100)}`);
    }
    if (upd.nextStatus) {
      previewItems.push(`Status -> ${upd.nextStatus}: ${upd.existing.text.slice(0, 80)}`);
    }
  }

  const fallbackNote =
    plan.unanchoredCount > 0
      ? ` ${plan.unanchoredCount} comment${plan.unanchoredCount === 1 ? '' : 's'} could not match an exact line and will attach to the nearest section.`
      : '';
  return { summary: summaryParts.join(', '), previewItems, fallbackNote };
}

async function renderMermaidSvgForExport(code: string): Promise<string | null> {
  try {
    const mod = await import('mermaid');
    const mmd = (mod as { default?: { initialize?: (cfg: Record<string, unknown>) => void; render?: (id: string, text: string) => Promise<{ svg: string }> } }).default;
    if (!mmd || typeof mmd.render !== 'function') return null;
    mmd.initialize?.({ startOnLoad: false, theme: 'default', securityLevel: 'strict' });
    const res = await mmd.render(`sb-exp-mmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, code);
    return DOMPurify.sanitize(res.svg, { USE_PROFILES: { svg: true, svgFilters: true } });
  } catch {
    return null;
  }
}

/** Exports the open Markdown file as one HTML page, and takes the comments of such a page back in. */
export function createHtmlExchange(session: AppSession, deps: HtmlExchangeDeps): HtmlExchange {
  const { adapter, container, docEl, loadedDiagramHtml, loadFile, mutateCommentsMarkdown, flashStatus } = deps;

  async function resolveImageDataUrlForExport(rawSrc: string): Promise<string | null> {
    const matchingImg = Array.from(docEl.querySelectorAll<HTMLImageElement>('img')).find(
      (img) => img.getAttribute('data-sb-raw-src') === rawSrc || img.getAttribute('src') === rawSrc
    );
    const fetchUrl = matchingImg?.src || rawSrc;
    if (!fetchUrl) return null;
    try {
      const resp = await fetch(fetchUrl);
      if (!resp.ok) return null;
      const blob = await resp.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }

  async function handleExportHtml() {
    if (!session.activePath || !isMarkdownFile(session.activePath)) {
      flashStatus('Open a Markdown file to export HTML.');
      return;
    }
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    flashStatus('Building HTML export…');
    try {
      const { collectLoadedDocumentCss, exportMarkdownToHtml } = await import('../export/htmlExporter.ts');
      const docPath = session.activePath;
      const exported = await exportMarkdownToHtml({
        markdown: session.currentText,
        sourcePath: docPath,
        loadedCss: collectLoadedDocumentCss(document),
        readLinkedFile: async (relPath) => {
          const loaded = loadedDiagramHtml(relPath);
          if (loaded !== undefined) return loaded;
          try {
            const map = await adapter.readHtmlDiagrams(docPath, [relPath]);
            return map[relPath] ?? null;
          } catch {
            return null;
          }
        },
        renderMermaidSvg: renderMermaidSvgForExport,
        resolveImageDataUrl: resolveImageDataUrlForExport,
      });

      if (adapter.exportHtmlFile) {
        const saved = await adapter.exportHtmlFile(exported.suggestedFileName, exported.html);
        if (saved) flashStatus(`Exported ${exported.suggestedFileName}`);
      } else {
        const blob = new Blob([exported.html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = exported.suggestedFileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        flashStatus(`Exported ${exported.suggestedFileName}`);
      }
    } catch (err) {
      flashStatus(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleImportHtmlContent(htmlContent: string, fileName?: string): Promise<void> {
    if (!session.activePath || !isMarkdownFile(session.activePath)) {
      flashStatus('Open a Markdown file before importing HTML comments.');
      return;
    }
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }

    const {
      applyHtmlCommentImport,
      checkImportSourceMatch,
      extractExportPayloadFromHtml,
      formatImportedCommentsForChat,
      planHtmlCommentImport,
      rebuildHtmlCommentImport,
    } = await import('../export/htmlCommentImport.ts');
    const extracted = extractExportPayloadFromHtml(htmlContent);
    if (!extracted.ok) {
      await showConfirmDialog(container, {
        title: 'Cannot import HTML comments',
        message: extracted.error,
        buttons: [],
      });
      return;
    }

    const payload = extracted.payload;
    const match = checkImportSourceMatch(payload, session.activePath, session.currentText);
    if (!match.isSameFile) {
      const normKnown = session.knownFiles.map((f) => f.replace(/\\/g, '/').replace(/^\.\/+/, ''));
      const sourceExists = Boolean(match.sourcePath && normKnown.includes(match.sourcePath));
      const buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[] = [];
      if (sourceExists) {
        buttons.push({
          id: 'open-source',
          label: `Open ${match.sourcePath} & import`,
          primary: true,
        });
      }
      buttons.push({
        id: 'import-here',
        label: 'Import into current file anyway',
        primary: !sourceExists,
        danger: true,
      });

      const choice = await showConfirmDialog(container, {
        title: 'HTML belongs to a different file',
        message: `"${fileName || 'This HTML file'}" was exported from "${match.sourcePath || '(unknown file)'}", not "${match.currentPath}".`,
        buttons,
      });

      if (choice === 'open-source' && sourceExists) {
        await loadFile(match.sourcePath);
        if (session.activePath !== match.sourcePath) return; // the user chose to stay
        await handleImportHtmlContent(htmlContent, fileName);
        return;
      }
      if (choice !== 'import-here') return;
    }

    const importPath = session.activePath;
    const plan = planHtmlCommentImport(session.currentText, payload);
    if (!plan.hasChanges) {
      flashStatus('No new or updated comments found in this HTML file.');
      return;
    }

    const { summary, previewItems, fallbackNote } = describeImport(plan);

    const importButtons: { id: string; label: string; primary?: boolean }[] = [];
    if (session.canSendToChat && adapter.sendToChat) {
      importButtons.push({ id: 'import-chat', label: 'Import & Add to Chat', primary: true });
      importButtons.push({ id: 'import-only', label: 'Import into Markdown' });
    } else {
      importButtons.push({ id: 'import-only', label: 'Import into Markdown', primary: true });
    }

    const action = await showConfirmDialog(container, {
      title: 'Import HTML review comments',
      message: `Found ${summary}.${fallbackNote}`,
      sections: previewItems.length > 0 ? [{ heading: 'Incoming feedback', items: previewItems }] : undefined,
      buttons: importButtons,
    });
    if (!action) return;

    // The text may have changed while the dialog was open: plan again from what is there now.
    if (session.activeEditor) {
      session.activeEditor.handle.commit();
    }
    const freshPlan = session.activePath === importPath ? rebuildHtmlCommentImport(plan, session.currentText, payload) : null;
    if (!freshPlan) {
      await showConfirmDialog(container, {
        title: 'Comments were not imported',
        message:
          session.activePath === importPath
            ? 'This file changed while the import was waiting, and the comments no longer match it. Import the HTML file again.'
            : 'Another file was opened while the import was waiting. Open the file again and import the HTML file again.',
        buttons: [],
      });
      return;
    }

    const applied = applyHtmlCommentImport(session.currentText, freshPlan);
    mutateCommentsMarkdown(() => applied.markdown);

    if (action === 'import-chat' && adapter.sendToChat && applied.importedItemsForChat.length > 0) {
      const chatText = formatImportedCommentsForChat(session.activePath, applied.importedItemsForChat);
      try {
        await adapter.sendToChat({
          text: chatText,
          filePaths: [session.activePath],
          preserveFocus: false,
        });
        flashStatus(`Imported ${summary} and sent to Chat.`);
        return;
      } catch {
        flashStatus(`Imported ${summary}, but could not send to Chat.`);
        return;
      }
    }

    flashStatus(`Imported ${summary}.`);
  }

  async function handlePickAndImportHtml() {
    if (!session.activePath || !isMarkdownFile(session.activePath)) {
      flashStatus('Open a Markdown file before importing HTML comments.');
      return;
    }
    if (adapter.pickHtmlFile) {
      const picked = await adapter.pickHtmlFile();
      if (picked) await handleImportHtmlContent(picked.content, picked.name);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.html,.htm,text/html';
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      const content = await file.text();
      await handleImportHtmlContent(content, file.name);
    });
    document.body.appendChild(input);
    input.click();
  }

  return {
    exportHtml: handleExportHtml,
    importHtml: handleImportHtmlContent,
    pickAndImportHtml: handlePickAndImportHtml,
  };
}
