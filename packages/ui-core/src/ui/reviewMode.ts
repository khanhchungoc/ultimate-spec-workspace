import type { StorageAdapter } from '../adapter.ts';
import { bytesToBase64 } from '../base64.ts';
import { locateTextLines, type HtmlReviewMark, type HtmlReviewPick } from '../diagrams/htmlPreview.ts';
import { listItemLineRanges, locateListItem } from '../markdown/listItemLines.ts';
import { formatQuoteForChat, parseSpecBlocks, type SpecBlock } from '../markdown/parser.ts';
import {
  addReviewNote,
  countReviewNotesByPath,
  createReviewNoteId,
  formatReviewNoteParts,
  formatReviewNotesForChat,
  type ReviewNote,
} from '../markdown/reviewNotes.ts';
import { getFileBasename } from '../previews/previewTypes.ts';
import type { AppSession } from './appSession.ts';
import {
  createReviewTray,
  formatReviewNotice,
  openReviewNoteComposer,
  type AnchorRect,
  type ReviewTrayController,
} from './reviewTray.ts';
import { captureSnip, findSnipTarget, startSnipSelection, type SnipTarget } from './snipCapture.ts';

export type ReviewNoteDraft = Omit<ReviewNote, 'id' | 'comment'>;

export interface ReviewModeDeps {
  adapter: StorageAdapter;
  docEl: HTMLElement;
  rootEl: HTMLElement;
  reviewBtnEl: HTMLElement;
  saveStatusEl: HTMLElement;
  /** Shows the number of notes next to each file in the file list. */
  showReviewState(state: { active: boolean; counts: Map<string, number> }): void;
  scheduleViewStateSave(): void;
  exitCompare(): void;
  closeOrCommitActiveEditor(): void;
  hideSelectionBar(): void;
}

export interface ReviewMode {
  /** `restored`: a review brought back after a tab reload. */
  setActive(on: boolean, restored?: { notes: ReviewNote[]; snipSeq: number }): void;
  /** For the saved view state of the tab. */
  getState(): { notes: ReviewNote[]; snipSeq: number };
  /** Starts to listen to the document, the toolbar button and the host. */
  attach(): void;
  openComposer(draft: ReviewNoteDraft, rect: AnchorRect): void;
  addFromSelection(): boolean;
  addFromHtmlPick(pick: HtmlReviewPick): void;
  addFromCodeSelection(sel: { startLine: number; endLine: number; text: string; rect: AnchorRect }): void;
  /** Quick quote without a note: copies the selection, else the given block. */
  quote(fallbackBlock: SpecBlock | null): void;
  /** Marks every note on the open file. Call it after a render. */
  paintMarks(): void;
  clearHover(): void;
  /** False when no snip was being drawn. */
  cancelSnip(): boolean;
}

/** Clicks on these parts do what they always do, also in review mode. */
const REVIEW_PASSTHROUGH = 'a[href], .sb-collapse-btn, .sb-heading-copy-btn, .sb-wireframe-actions, input, textarea, [contenteditable="true"], .sb-html-page-toolbar, .sb-diagram-fullscreen-btn, .sb-diagram-floating-toolbar, .sb-diagram-shield.is-space-panning, .sb-diagram-shield.is-dragging, .sb-office-cite-btn, .sb-pdf-cite-btn, .sb-preview-header-actions, .sb-image-controls, .sb-viewer-floating-actions, .sb-image-stage.is-space-panning, .sb-image-stage.is-dragging, .sb-lightbox-stage.is-space-panning, .sb-lightbox-stage.is-dragging';

interface QuoteCapture {
  startLine: number;
  endLine: number;
  snippet: string;
  tableHeaderMd?: string;
  rect: AnchorRect;
}

/** Cite to AI on a plain HTML page: turns a pick inside the page into a review note draft. */
export function htmlPickDraft(pick: HtmlReviewPick, path: string, text: string): ReviewNoteDraft {
  let { startLine, endLine } = pick;
  if (startLine === undefined && pick.text.trim()) {
    const hit = locateTextLines(text, pick.text);
    if (hit) ({ startLine, endLine } = hit);
  }
  const lines = startLine !== undefined ? { startLine, endLine: endLine ?? startLine } : {};
  return pick.kind === 'table' && pick.tableRow
    ? {
        path,
        kind: 'table',
        ...lines,
        snippet: `| ${pick.tableRow.join(' | ')} |`,
        ...(pick.tableHeader?.length
          ? {
              tableHeaderMd: `| ${pick.tableHeader.join(' | ')} |\n| ${pick.tableHeader.map(() => ':---').join(' | ')} |`,
            }
          : {}),
      }
    : { path, kind: pick.kind === 'text' ? 'text' : 'block', ...lines, snippet: pick.text };
}

function tableRowToMarkdown(tr: Element): string {
  const cells = Array.from(tr.querySelectorAll('td')).map((td) =>
    (td.textContent ?? '').trim().replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
  );
  return `| ${cells.join(' | ')} |`;
}

export function collectReviewFilePaths(notes: readonly ReviewNote[]): string[] {
  const seen = new Set<string>();
  for (const n of notes) {
    const target = n.snipPath || (n.kind === 'file' ? n.path : '');
    if (target) seen.add(target);
  }
  return Array.from(seen);
}

/** Keeps a text selection visibly marked while the note box has focus (focus hides the real selection). */
function setPendingReviewRange(range: Range | null) {
  const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!highlights) return;
  if (range && HighlightCtor) highlights.set('sb-review-pending', new HighlightCtor(range));
  else highlights.delete('sb-review-pending');
}

/** Range of the first match of `snippet` (whitespace-insensitive) in the text of `els`, or null. */
function findTextRange(els: HTMLElement[], snippet: string): Range | null {
  const target = snippet.replace(/\s+/g, '');
  if (!target) return null;
  for (const root of els) {
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) nodes.push(t as Text);
    // Map every non-space character to its text node and offset, then search the squashed text.
    const map: Array<[Text, number]> = [];
    let squashed = '';
    for (const t of nodes) {
      const v = t.nodeValue ?? '';
      for (let i = 0; i < v.length; i++) {
        if (/\s/.test(v[i])) continue;
        squashed += v[i];
        map.push([t, i]);
      }
    }
    const at = squashed.indexOf(target);
    if (at < 0) continue;
    const [sn, so] = map[at];
    const [en, eo] = map[at + target.length - 1];
    const range = document.createRange();
    range.setStart(sn, so);
    range.setEnd(en, eo + 1);
    return range;
  }
  return null;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

export function snipSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'snip'
  );
}

/** Review mode ("Cite to AI"): temporary notes for the agent chat. In memory only; cleared on exit. */
export function createReviewMode(session: AppSession, deps: ReviewModeDeps): ReviewMode {
  const {
    adapter,
    docEl,
    rootEl,
    reviewBtnEl,
    saveStatusEl,
    showReviewState,
    scheduleViewStateSave,
    exitCompare,
    closeOrCommitActiveEditor,
    hideSelectionBar,
  } = deps;

  let reviewHoverEl: HTMLElement | null = null;
  let reviewNotes: ReviewNote[] = [];
  let reviewTray: ReviewTrayController | null = null;
  let reviewComposer: { close(): void } | null = null;
  // Snip PNGs by note id (tray thumbnail + "Copy image"); object URLs revoked when notes go.
  const reviewSnips = new Map<string, { blob: Blob; url: string }>();
  let reviewSnipSeq = 0;
  let reviewSnipSelection: { cancel(): void } | null = null;

  /** Cite to AI on a plain HTML page: turns a pick inside the page into a review note draft. */
  function addReviewNoteFromHtmlPick(pick: HtmlReviewPick) {
    if (!session.reviewMode || !session.activePath) return;
    openReviewComposerFor(htmlPickDraft(pick, session.activePath, session.currentText), pick.rect);
  }

  /** Cite to AI on a text file: a selection of lines becomes a review note draft. */
  function addReviewNoteFromCodeSelection(sel: { startLine: number; endLine: number; text: string; rect: AnchorRect }) {
    if (!session.reviewMode || !session.activePath) return;
    openReviewComposerFor(
      { path: session.activePath, kind: 'text', startLine: sel.startLine, endLine: sel.endLine, snippet: sel.text },
      sel.rect
    );
  }

  /** Reads the current document selection as a line-anchored quote (text or table rows). */
  function captureSelectionQuote(): QuoteCapture | null {
    const sel = window.getSelection();
    const selectedText = sel ? sel.toString().trim() : '';
    if (!selectedText || !sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const anchorEl = sel.anchorNode?.nodeType === 1 ? (sel.anchorNode as Element) : sel.anchorNode?.parentElement;
    const focusEl = sel.focusNode?.nodeType === 1 ? (sel.focusNode as Element) : sel.focusNode?.parentElement;
    if (!anchorEl || !docEl.contains(anchorEl)) return null;
    const aLineEl = anchorEl.closest('[data-line],[data-start-line]');
    const bLineEl = focusEl?.closest('[data-line],[data-start-line]');
    const aLine = Number(aLineEl?.getAttribute('data-line') || aLineEl?.getAttribute('data-start-line') || 1);
    const bLine = Number(bLineEl?.getAttribute('data-line') || bLineEl?.getAttribute('data-end-line') || aLine);
    const tableWrap = anchorEl.closest('.spec-table-wrap');
    let tableHeaderMd: string | undefined;
    let snippet = selectedText;
    if (tableWrap) {
      const ths = Array.from(tableWrap.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
      if (ths.length > 0) {
        tableHeaderMd = `| ${ths.join(' | ')} |\n| ${ths.map(() => ':---').join(' | ')} |`;
        const bodyRows = Array.from(tableWrap.querySelectorAll('tbody tr')).filter((tr) => range.intersectsNode(tr));
        if (bodyRows.length > 0) snippet = bodyRows.map(tableRowToMarkdown).join('\n');
      }
    }
    const r = range.getBoundingClientRect();
    return {
      startLine: Math.min(aLine, bLine),
      endLine: Math.max(aLine, bLine),
      snippet,
      tableHeaderMd,
      rect: { top: r.top, left: r.left, bottom: r.bottom, right: r.right },
    };
  }

  function performQuote(fallbackBlock: SpecBlock | null) {
    if (!session.activePath) return;
    const cap = captureSelectionQuote();
    if (cap) {
      const payload = formatQuoteForChat(session.activePath, cap.startLine, cap.endLine, cap.snippet, cap.tableHeaderMd);
      void adapter.copyToClipboard(payload, `${session.activePath}:L${cap.startLine}-L${cap.endLine}`);
      return;
    }
    if (fallbackBlock) {
      const payload = formatQuoteForChat(session.activePath, fallbackBlock.startLine, fallbackBlock.endLine, fallbackBlock.raw);
      void adapter.copyToClipboard(payload, `${session.activePath}:L${fallbackBlock.startLine}-L${fallbackBlock.endLine}`);
    }
  }

  function copyReviewNotes(label?: string) {
    const text = formatReviewNotesForChat(reviewNotes);
    if (text) void adapter.copyToClipboard(text, label);
  }

  function sendReviewNotesToChat(preserveFocus: boolean) {
    if (!session.canSendToChat || !adapter.sendToChat) return;
    const text = formatReviewNotesForChat(reviewNotes);
    if (!text) return;
    void adapter
      .sendToChat({ text, filePaths: collectReviewFilePaths(reviewNotes), preserveFocus })
      .catch(() => undefined);
  }

  function renderReviewTray() {
    reviewTray?.render({
      count: reviewNotes.length,
      ...formatReviewNoteParts(reviewNotes),
      unsavedSnips: reviewNotes.flatMap((n) => {
        const url = n.kind === 'snip' && !n.snipPath ? reviewSnips.get(n.id)?.url : undefined;
        return url ? [{ id: n.id, url }] : [];
      }),
    });
    const counts = countReviewNotesByPath(reviewNotes);
    showReviewState({ active: session.reviewMode, counts });
    adapter.reviewStateChanged?.({ active: session.reviewMode, counts: Object.fromEntries(counts) });
    scheduleViewStateSave();
  }

  /** Every change re-copies the whole list, so one paste always carries every note. */
  function commitReviewNotes(next: ReviewNote[]) {
    for (const [id, snip] of reviewSnips) {
      if (!next.some((n) => n.id === id)) {
        URL.revokeObjectURL(snip.url);
        reviewSnips.delete(id);
      }
    }
    reviewNotes = next;
    renderReviewTray();
    paintReviewMarks();
    copyReviewNotes();
    sendReviewNotesToChat(true);
  }

  function setReviewMode(on: boolean, restored?: { notes: ReviewNote[]; snipSeq: number }) {
    if (on === session.reviewMode) return;
    if (on) {
      exitCompare();
      if (session.activeEditor) closeOrCommitActiveEditor();
    }
    session.reviewMode = on;
    reviewComposer?.close();
    reviewComposer = null;
    setPendingReviewRange(null);
    reviewSnipSelection?.cancel();
    reviewSnipSelection = null;
    clearReviewHover();
    rootEl.classList.toggle('sb-review-mode', on);
    reviewBtnEl.setAttribute('aria-pressed', String(on));
    const reviewLabelEl = reviewBtnEl.querySelector('span');
    if (reviewLabelEl) reviewLabelEl.textContent = on ? 'Exit citing' : 'Cite to AI';
    reviewBtnEl.title = on
      ? 'Exit citing and clear notes'
      : 'Cite to AI: collect notes to paste into the AI chat (Ctrl+Shift+Q)';
    session.activeHtmlPage?.setReviewMode(on);
    session.activePreviewHandle?.setReviewMode?.(on);
    if (on) {
      hideSelectionBar();
      // Snips from the previous review were kept until now so the agent could still read them.
      // A review brought back after a tab reload keeps its snips and notes.
      if (!restored) void adapter.clearReviewSnips?.().catch(() => undefined);
      reviewSnipSeq = restored?.snipSeq ?? 0;
      if (restored) reviewNotes = restored.notes;
      reviewTray = createReviewTray(document, {
        onCopyAll: () => copyReviewNotes(`Cite to AI (${reviewNotes.length})`),
        onExit: () => setReviewMode(false),
        onRemove: (id) => commitReviewNotes(reviewNotes.filter((n) => n.id !== id)),
        onCopyImage: (id) => void copyReviewSnipImage(id),
      }, { supportsSnips: true });
      rootEl.appendChild(reviewTray.el);
      renderReviewTray();
      if (restored) paintReviewMarks();
    } else {
      reviewTray?.destroy();
      reviewTray = null;
      for (const snip of reviewSnips.values()) URL.revokeObjectURL(snip.url);
      reviewSnips.clear();
      reviewNotes = [];
      renderReviewTray();
      paintReviewMarks();
    }
  }

  function openReviewComposerFor(
    draft: ReviewNoteDraft,
    rect: AnchorRect,
    beforeAdd?: (id: string, note: ReviewNote) => Promise<ReviewNote>,
    pendingRange?: Range
  ) {
    reviewComposer?.close();
    setPendingReviewRange(pendingRange ?? null);
    reviewComposer = openReviewNoteComposer(document, {
      anchorRect: rect,
      host: rootEl,
      // The quoted piece stays highlighted on the page; only whole-file notes need a name here.
      ...(draft.kind === 'file' ? { label: getFileBasename(draft.path) } : {}),
      onSubmit: (comment) => {
        reviewComposer = null;
        setPendingReviewRange(null);
        clearReviewHover();
        window.getSelection()?.removeAllRanges();
        const note: ReviewNote = { ...draft, id: createReviewNoteId(), comment };
        if (!beforeAdd) {
          commitReviewNotes(addReviewNote(reviewNotes, note));
          return;
        }
        void beforeAdd(note.id, note).then((finalNote) => {
          if (session.reviewMode) commitReviewNotes(addReviewNote(reviewNotes, finalNote));
        });
      },
      onCancel: () => {
        reviewComposer = null;
        setPendingReviewRange(null);
        clearReviewHover();
      },
    });
  }

  /** Marks every note on the open file: exact text for selections, else the row, list item, block or picture. */
  function paintReviewMarks() {
    docEl.querySelectorAll('.sb-review-noted').forEach((n) => n.classList.remove('sb-review-noted'));
    const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    highlights?.delete('sb-review-noted');
    if (session.activeHtmlPage) {
      const marks: HtmlReviewMark[] = session.reviewMode
        ? reviewNotes
            .filter((n) => n.path === session.activePath && n.kind !== 'file')
            .map((n) => ({ kind: n.kind as HtmlReviewMark['kind'], startLine: n.startLine, endLine: n.endLine, text: n.snippet }))
        : [];
      session.activeHtmlPage.setReviewMarks(marks);
      return;
    }
    if (!session.reviewMode || !session.activePath) return;
    const notes = reviewNotes.filter((n) => n.path === session.activePath && n.kind !== 'file');
    if (notes.length === 0) return;
    const blocks = parseSpecBlocks(session.currentText);
    const blockEls = Array.from(docEl.querySelectorAll<HTMLElement>('.sb-block[data-start-line]'));
    const overlapping = (n: ReviewNote) =>
      blockEls.filter((el) => {
        const s = Number(el.dataset.startLine);
        const e = Number(el.dataset.endLine ?? s);
        return n.startLine !== undefined && s <= (n.endLine ?? n.startLine) && n.startLine <= e;
      });
    const ranges: Range[] = [];
    const mark = (el: Element | null | undefined) => el?.classList.add('sb-review-noted');
    for (const n of notes) {
      if (n.kind === 'snip') {
        const els = n.startLine === undefined ? [docEl] : overlapping(n);
        els.forEach((el) => mark(el.querySelector('.sb-diagram-card, img.spec-inline-img, .sb-image-preview img') ?? el));
      } else if (n.kind === 'table') {
        for (const el of overlapping(n)) {
          el.querySelectorAll<HTMLElement>('tbody tr[data-line]').forEach((tr) => {
            const line = Number(tr.dataset.line);
            if (line >= n.startLine! && line <= (n.endLine ?? n.startLine!)) mark(tr);
          });
        }
      } else if (n.kind === 'text') {
        const els = overlapping(n);
        const range = highlights ? findTextRange(els, n.snippet) : null;
        if (range) ranges.push(range);
        else els.forEach(mark);
      } else {
        for (const el of overlapping(n)) {
          const block = blocks.find((b) => b.id === el.dataset.blockId);
          const lis = Array.from(el.querySelectorAll('li'));
          const whole = block && block.startLine === n.startLine && block.endLine === n.endLine;
          const idx =
            block && !whole && lis.length
              ? listItemLineRanges(block.raw).findIndex(
                  (r) => r.start + block.startLine - 1 === n.startLine && r.end + block.startLine - 1 === n.endLine
                )
              : -1;
          mark(idx >= 0 && idx < lis.length ? lis[idx] : el);
        }
      }
    }
    if (highlights && ranges.length) {
      const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
      if (HighlightCtor) highlights.set('sb-review-noted', new HighlightCtor(...ranges));
    }
  }

  function clearReviewHover() {
    reviewHoverEl?.classList.remove('sb-review-hover');
    reviewHoverEl = null;
  }

  function setReviewHover(next: HTMLElement | null) {
    if (next === reviewHoverEl) return;
    clearReviewHover();
    reviewHoverEl = next;
    next?.classList.add('sb-review-hover');
  }

  /** The piece a click would quote: table row, list item, else the whole block (a paragraph, heading, quote or code). */
  function findReviewHoverTarget(target: Element): HTMLElement | null {
    const blockEl = target.closest('.sb-block[data-block-id]') as HTMLElement | null;
    if (!blockEl || findSnipTarget(target)) return null;
    const piece = target.closest('tbody tr[data-line]') ?? target.closest('li');
    return (piece && blockEl.contains(piece) ? piece : blockEl) as HTMLElement;
  }

  function addReviewNoteFromSelection(): boolean {
    if (!session.activePath) return false;
    const cap = captureSelectionQuote();
    if (!cap) return false;
    const sel = window.getSelection();
    const pendingRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : undefined;
    openReviewComposerFor(
      {
        path: session.activePath,
        kind: cap.tableHeaderMd ? 'table' : 'text',
        startLine: cap.startLine,
        endLine: cap.endLine,
        snippet: cap.snippet,
        tableHeaderMd: cap.tableHeaderMd,
      },
      cap.rect,
      undefined,
      pendingRange
    );
    return true;
  }

  /** Click without a selection: a table body row or list item becomes its own note, anything else a whole-block note. */
  function addReviewNoteFromClick(target: HTMLElement): boolean {
    if (!session.activePath) return false;
    const blockEl = target.closest('.sb-block[data-block-id]') as HTMLElement | null;
    if (!blockEl) return false;
    const rowEl = target.closest('tbody tr[data-line]');
    const tableWrap = rowEl?.closest('.spec-table-wrap');
    if (rowEl && tableWrap) {
      const ths = Array.from(tableWrap.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
      const line = Number(rowEl.getAttribute('data-line'));
      const r = rowEl.getBoundingClientRect();
      openReviewComposerFor(
        {
          path: session.activePath,
          kind: 'table',
          startLine: line,
          endLine: line,
          snippet: tableRowToMarkdown(rowEl),
          tableHeaderMd: `| ${ths.join(' | ')} |\n| ${ths.map(() => ':---').join(' | ')} |`,
        },
        { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
      );
      return true;
    }
    const block =
      parseSpecBlocks(session.currentText).find((b) => b.id === blockEl.dataset.blockId) ??
      (blockEl.dataset.blockIdx !== undefined ? session.renderedBlocks[Number(blockEl.dataset.blockIdx)] : undefined);
    if (!block) {
      const startLine = Number(blockEl.dataset.startLine);
      const endLine = Number(blockEl.dataset.endLine ?? startLine);
      const snippet = (blockEl.textContent ?? '').trim();
      if (!Number.isFinite(startLine) || !snippet) return false;
      const r = blockEl.getBoundingClientRect();
      openReviewComposerFor(
        { path: session.activePath, kind: 'block', startLine, endLine: Number.isFinite(endLine) ? endLine : startLine, snippet },
        { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
      );
      return true;
    }
    const liEl = target.closest('li');
    if (liEl && blockEl.contains(liEl)) {
      const lis = Array.from(blockEl.querySelectorAll('li'));
      const hit = locateListItem(block.raw, block.startLine, lis.indexOf(liEl), lis.length);
      if (hit) {
        const lr = liEl.getBoundingClientRect();
        openReviewComposerFor(
          { path: session.activePath, kind: 'block', startLine: hit.startLine, endLine: hit.endLine, snippet: hit.snippet },
          { top: lr.top, left: lr.left, bottom: lr.bottom, right: lr.right }
        );
        return true;
      }
    }
    const r = blockEl.getBoundingClientRect();
    openReviewComposerFor(
      { path: session.activePath, kind: 'block', startLine: block.startLine, endLine: block.endLine, snippet: block.raw },
      { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
    );
    return true;
  }

  async function copyReviewSnipImage(id: string) {
    const snip = reviewSnips.get(id);
    if (!snip) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': snip.blob })]);
      saveStatusEl.textContent = 'Snip copied as image';
    } catch {
      saveStatusEl.textContent = 'This window cannot copy images; paste the snip file path instead';
    }
  }

  /** Raw (markdown) source of an inline image, kept before its src is swapped for a resolved URL. */
  async function readSnipImageBytes(target: SnipTarget): Promise<Uint8Array | undefined> {
    if (target.kind !== 'img' || !adapter.readBinary || !session.activePath) return undefined;
    const raw = target.el.dataset.rawSrc ?? '';
    const rel = raw && !/^(https?:|data:|blob:)/i.test(raw) ? raw : target.el.closest('.sb-image-preview') ? session.activePath : '';
    if (!rel) return undefined;
    try {
      return rel === session.activePath ? await adapter.readBinary(session.activePath) : await adapter.readBinary(rel, session.activePath);
    } catch {
      return undefined;
    }
  }

  /** Review mode press on an image or diagram: drag a box to snip it, or click for a whole-embed note. */
  function beginReviewSnip(target: SnipTarget, e: MouseEvent) {
    if (!session.activePath) return;
    const sourcePath = session.activePath;
    const blockEl = target.el.closest('.sb-block[data-block-id]') as HTMLElement | null;
    const block = blockEl ? parseSpecBlocks(session.currentText).find((b) => b.id === blockEl.dataset.blockId) : undefined;
    const isDiagram = target.kind !== 'img';
    const label = isDiagram
      ? (target.el.closest('.sb-diagram-card')?.querySelector('.sb-diagram-title')?.textContent?.trim() ||
          blockEl?.previousElementSibling?.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim() ||
          '')
      : (target.el.getAttribute('alt') || target.el.dataset.rawSrc || getFileBasename(sourcePath)).trim();
    const context = blockEl ? `${isDiagram ? 'diagram' : 'image'}${label ? ` "${label}"` : ''}` : undefined;
    reviewSnipSelection?.cancel();
    reviewSnipSelection = startSnipSelection(document, rootEl, target.el, {
      startPoint: { clientX: e.clientX, clientY: e.clientY },
      onClick: () => {
        reviewSnipSelection = null;
        if (target.kind === 'iframe') session.activeHtmlPage?.setSnipMode(false);
        // Table cells hold small inline previews: a plain click opens the lightbox (drag still snips).
        if (target.kind === 'img' && target.el.closest('td, th')) return target.el.click();
        const wholeEmbedNote = () => {
          if (blockEl) addReviewNoteFromClick(blockEl);
          else {
            const r = target.el.getBoundingClientRect();
            openReviewComposerFor({ path: sourcePath, kind: 'file', snippet: '' }, { top: r.top, left: r.left, bottom: r.bottom, right: r.right });
          }
        };
        // A click on one diagram item (shape, line, note) cites just that item when the diagram can say which.
        const diagramHandle =
          target.kind === 'iframe'
            ? session.diagramHandles.find((h) => h.getIframe() === target.el)
            : target.kind === 'svg'
              ? session.diagramHandles.find((h) => h.getCard().contains(target.el))
              : undefined;
        if (!diagramHandle || (!diagramHandle.isHosted() && target.kind !== 'svg')) return wholeEmbedNote();
        const { clientX, clientY } = e;
        void diagramHandle.pickItemAt(clientX, clientY).then((item) => {
          if (!session.reviewMode || session.activePath !== sourcePath) return;
          if (!item) return wholeEmbedNote();
          openReviewComposerFor(
            {
              path: sourcePath,
              kind: 'block',
              snippet: item.label,
              itemLabel: `${item.kind} "${item.label}", id ${item.itemId}`,
              ...(block ? { startLine: block.startLine, endLine: block.endLine } : {}),
            },
            { top: clientY, left: clientX, bottom: clientY, right: clientX }
          );
        });
      },
      onCancel: () => {
        reviewSnipSelection = null;
        if (target.kind === 'iframe') session.activeHtmlPage?.setSnipMode(false);
      },
      onSelect: ({ region, viewportRect }) => {
        reviewSnipSelection = null;
        if (target.kind === 'iframe') session.activeHtmlPage?.setSnipMode(false);
        void (async () => {
          let captured: { blob: Blob; region: { x: number; y: number; width: number; height: number } };
          try {
            captured = await captureSnip(target, region, { imageBytes: await readSnipImageBytes(target) });
          } catch (err) {
            saveStatusEl.textContent = `Snip failed: ${err instanceof Error ? err.message : String(err)}`;
            return;
          }
          if (!session.reviewMode) return;
          const draft: ReviewNoteDraft = {
            path: sourcePath,
            kind: 'snip',
            snippet: '',
            region: captured.region,
            ...(block ? { startLine: block.startLine, endLine: block.endLine } : {}),
            ...(context ? { context } : {}),
          };
          openReviewComposerFor(draft, viewportRect, async (id, note) => {
            reviewSnips.set(id, { blob: captured.blob, url: URL.createObjectURL(captured.blob) });
            if (!adapter.saveReviewSnip) return note;
            reviewSnipSeq += 1;
            const name = `${String(reviewSnipSeq).padStart(2, '0')}-${snipSlug(label || (isDiagram ? 'diagram' : getFileBasename(sourcePath)))}.png`;
            try {
              return { ...note, snipPath: await adapter.saveReviewSnip(name, await blobToBase64(captured.blob)) };
            } catch {
              return note;
            }
          });
        })();
      },
    });
  }

  const isReviewIntercept = (e: Event) =>
    session.reviewMode && !(e.target as HTMLElement | null)?.closest(REVIEW_PASSTHROUGH);

  function attach() {
    // Review mode intercepts pointer input on the document (capture phase) so clicks add notes
    // instead of opening editors; links and section collapse still work.
    docEl.addEventListener(
      'mousedown',
      (e) => {
        if (!isReviewIntercept(e)) return;
        if (e.button !== 0) return;
        e.stopPropagation();
        const snipTarget = findSnipTarget(e.target as Element);
        if (snipTarget) {
          e.preventDefault(); // no native image drag / text selection while boxing
          beginReviewSnip(snipTarget, e);
        }
      },
      true
    );
    docEl.addEventListener('mouseover', (e) => {
      if (reviewComposer) return; // keep the piece being noted highlighted while the note box is open
      if (!session.reviewMode || e.buttons !== 0 || reviewSnipSelection) return clearReviewHover();
      const t = e.target as Element | null;
      if (!t || t.closest(REVIEW_PASSTHROUGH)) return clearReviewHover();
      setReviewHover(findReviewHoverTarget(t));
    });
    docEl.addEventListener('mouseleave', () => {
      if (!reviewComposer) clearReviewHover();
    });
    docEl.addEventListener(
      'mouseup',
      (e) => {
        if (!isReviewIntercept(e)) return;
        e.stopPropagation();
        requestAnimationFrame(() => addReviewNoteFromSelection());
      },
      true
    );
    docEl.addEventListener(
      'click',
      (e) => {
        if (!isReviewIntercept(e)) return;
        e.stopPropagation();
        e.preventDefault();
        if (window.getSelection()?.toString().trim()) return; // handled on mouseup
        addReviewNoteFromClick(e.target as HTMLElement);
      },
      true
    );
    reviewBtnEl.addEventListener('click', () => setReviewMode(!session.reviewMode));
    // The host opened a file the spec browser cannot quote from: tell the reviewer in the tray.
    adapter.onReviewNotice?.((relPath) => {
      if (session.reviewMode) reviewTray?.showNotice(formatReviewNotice(relPath));
    });
    // Whole-file/folder note asked for from the VS Code sidebar: anchor near the left edge at the row's vertical position.
    adapter.onAddFileNoteRequest?.((path, anchor) => {
      if (!session.reviewMode || !path) return;
      const top = anchor ? Math.max(48, Math.round(anchor.top)) : Math.round(window.innerHeight / 3);
      const bottom = anchor ? Math.max(top, Math.round(anchor.bottom)) : top;
      const left = anchor ? 8 : Math.max(8, Math.round(window.innerWidth / 2 - 160));
      openReviewComposerFor({ path, kind: 'file', snippet: '' }, { top, left, bottom, right: left });
    });
  }

  return {
    setActive: setReviewMode,
    getState: () => ({ notes: reviewNotes, snipSeq: reviewSnipSeq }),
    attach,
    openComposer: (draft, rect) => openReviewComposerFor(draft, rect),
    addFromSelection: addReviewNoteFromSelection,
    addFromHtmlPick: addReviewNoteFromHtmlPick,
    addFromCodeSelection: addReviewNoteFromCodeSelection,
    quote: performQuote,
    paintMarks: paintReviewMarks,
    clearHover: clearReviewHover,
    cancelSnip() {
      if (!reviewSnipSelection) return false;
      reviewSnipSelection.cancel();
      reviewSnipSelection = null;
      return true;
    },
  };
}
