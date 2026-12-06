import type { AuthorUncertainty } from '../adapter.ts';
import {
  type CommentStatus,
  type SpecCommentItem,
} from '../markdown/comments.ts';
import { escapeHtml } from '../markdown/renderer.ts';
import { iconSvg } from './icons.ts';
import { pulseElement } from './motion.ts';

const IGNORE_TEXT_SELECTOR =
  '.sb-block-gutter, .sb-insert-line, .sb-collapse-btn, .sb-comment-body-badge, .sb-left-tab, .sb-col-handle-btn, .sb-row-handle-btn, .sb-table-ctx-menu';

export interface CommentTargetRectItem {
  id: string;
  top: number;
  bottom: number;
}

export interface ResolvedCommentDomTarget {
  blockEl: HTMLElement | null;
  primaryEl: HTMLElement | null;
  hoverEls: HTMLElement[];
  textRange: Range | null;
  isSection: boolean;
}

export interface CommentsPaneCallbacks {
  onEditComment: (commentBlockId: string, nextText: string) => void;
  onAddReply: (commentBlockId: string, replyText: string) => void;
  onEditReply: (commentBlockId: string, replyIdx: number, nextText: string) => void;
  onDeleteReply: (commentBlockId: string, replyIdx: number) => void;
  onSetStatus: (commentBlockId: string, nextStatus: CommentStatus) => void;
  onDeleteComment: (commentBlockId: string) => void;
  onJumpToTarget: (comment: SpecCommentItem, resolved: ResolvedCommentDomTarget) => void;
  onOpenCommentsTab: (commentBlockId: string) => void;
}

/**
 * Picks the comment whose anchored target in the document is currently closest
 * to the viewport reading anchor so the Comments pane tracks page scrolling.
 */
export function findActiveVisibleCommentId(
  targets: CommentTargetRectItem[],
  anchorY: number,
  viewportBottom: number
): string | null {
  if (targets.length === 0) return null;

  const visible = targets.filter((t) => t.bottom > anchorY - 32 && t.top < viewportBottom);
  if (visible.length > 0) {
    // Prefer the first target that spans across or starts just below the reading line
    const spanning = visible.find((t) => t.top <= anchorY + 24 && t.bottom >= anchorY - 12);
    if (spanning) return spanning.id;

    let best = visible[0];
    let bestDist = Math.abs(best.top - anchorY);
    for (let i = 1; i < visible.length; i++) {
      const dist = Math.abs(visible[i].top - anchorY);
      if (dist < bestDist) {
        best = visible[i];
        bestDist = dist;
      }
    }
    return best.id;
  }

  // If none intersect the viewport, pick the last one above the viewport (or first below)
  let lastAbove: CommentTargetRectItem | null = null;
  for (const t of targets) {
    if (t.bottom <= anchorY) lastAbove = t;
  }
  return lastAbove ? lastAbove.id : targets[0].id;
}

/**
 * Computes the desired scrollTop for the sticky right panel so the active comment card
 * stays comfortably visible without unnecessary scrolling when already in view.
 */
export function computeCommentTargetScrollTop(
  cardTopInContainer: number,
  cardHeight: number,
  containerScrollTop: number,
  containerClientHeight: number
): number | null {
  if (containerClientHeight <= 0) return null;
  const padding = 16;
  const viewTop = containerScrollTop + padding;
  const viewBottom = containerScrollTop + containerClientHeight - padding;
  const cardBottom = cardTopInContainer + cardHeight;

  if (cardTopInContainer >= viewTop && cardBottom <= viewBottom) {
    return null;
  }
  return Math.max(0, Math.round(cardTopInContainer - 24));
}

function collectVisibleTextNodes(root: HTMLElement): Text[] {
  const nodes: Text[] = [];
  if (typeof document === 'undefined' || typeof document.createTreeWalker !== 'function') {
    return nodes;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || parent.closest(IGNORE_TEXT_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      return node.textContent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  let cur = walker.nextNode() as Text | null;
  while (cur) {
    nodes.push(cur);
    cur = walker.nextNode() as Text | null;
  }
  return nodes;
}

/**
 * Computes the 1-based occurrence index of `query` at `selRange` inside `root`.
 */
export function countTextOccurrenceBeforeRange(
  root: HTMLElement,
  selRange: Range,
  query: string
): number {
  const needle = query.trim();
  if (!needle) return 1;
  const nodes = collectVisibleTextNodes(root);
  let fullText = '';
  let targetOffset = -1;

  for (const node of nodes) {
    if (node === selRange.startContainer) {
      targetOffset = fullText.length + selRange.startOffset;
    }
    fullText += node.data;
  }

  if (targetOffset < 0) return 1;
  const prefix = fullText.slice(0, targetOffset);
  let count = 0;
  let idx = 0;
  while ((idx = prefix.indexOf(needle, idx)) !== -1) {
    count += 1;
    idx += Math.max(1, needle.length);
  }
  return count + 1;
}

function buildRangeFromOffsets(
  segments: Array<{ node: Text; start: number; end: number }>,
  matchStart: number,
  matchEnd: number
): Range | null {
  if (typeof document === 'undefined' || typeof document.createRange !== 'function') return null;
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;

  for (const seg of segments) {
    if (!startNode && matchStart >= seg.start && matchStart <= seg.end) {
      startNode = seg.node;
      startOffset = matchStart - seg.start;
    }
    if (matchEnd >= seg.start && matchEnd <= seg.end) {
      endNode = seg.node;
      endOffset = matchEnd - seg.start;
      break;
    }
  }

  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

/**
 * Finds the `occ`-th occurrence of `query` across text nodes in `root` and returns a DOM Range.
 */
export function findTextOccurrenceRange(
  root: HTMLElement,
  query: string,
  occ = 1
): Range | null {
  const needle = query.trim();
  if (!needle) return null;

  const nodes = collectVisibleTextNodes(root);
  if (nodes.length === 0) return null;

  const segments: Array<{ node: Text; start: number; end: number }> = [];
  let fullText = '';
  for (const node of nodes) {
    const start = fullText.length;
    fullText += node.data;
    segments.push({ node, start, end: fullText.length });
  }

  const targetOcc = Math.max(1, occ);
  const matches: Array<[number, number]> = [];
  let pos = 0;
  while ((pos = fullText.indexOf(needle, pos)) !== -1) {
    matches.push([pos, pos + needle.length]);
    pos += Math.max(1, needle.length);
  }

  if (matches.length > 0) {
    const picked = matches[Math.min(targetOcc - 1, matches.length - 1)];
    return buildRangeFromOffsets(segments, picked[0], picked[1]);
  }

  // Fallback: ignore whitespace entirely, since list items and inline wrappers may glue words
  // together in the page text while the quote has spaces or line breaks between them.
  const compactChars: string[] = [];
  const compactToOrig: number[] = [];
  for (let i = 0; i < fullText.length; i++) {
    if (/\s/.test(fullText[i])) continue;
    compactChars.push(fullText[i]);
    compactToOrig.push(i);
  }
  const compactNeedle = needle.replace(/\s+/g, '');
  const compactIdx = compactNeedle ? compactChars.join('').indexOf(compactNeedle) : -1;
  if (compactIdx >= 0) {
    const origStart = compactToOrig[compactIdx];
    const origEnd = compactToOrig[compactIdx + compactNeedle.length - 1] + 1;
    return buildRangeFromOffsets(segments, origStart, origEnd);
  }

  return null;
}

/** A selection that ran across blocks: stretch the range to the end of `endQuote` in a later block. */
function extendRangeToEndQuote(
  docEl: HTMLElement,
  startBlockEl: HTMLElement,
  startRange: Range,
  endQuote: string
): Range {
  const blocks = Array.from(docEl.querySelectorAll('.sb-block[data-block-id]')) as HTMLElement[];
  const from = blocks.indexOf(startBlockEl);
  for (const el of blocks.slice(from + 1)) {
    if (el.classList.contains('sb-section-hidden') || el.classList.contains('sb-editing')) continue;
    const endRange = findTextOccurrenceRange(el, endQuote, 1);
    if (!endRange) continue;
    const joined = document.createRange();
    joined.setStart(startRange.startContainer, startRange.startOffset);
    joined.setEnd(endRange.endContainer, endRange.endOffset);
    return joined;
  }
  return startRange;
}

function findTableRowEl(blockEl: HTMLElement | null, line?: number, row?: number): HTMLElement | null {
  if (!blockEl) return null;
  if (line !== undefined) {
    const byLine = blockEl.querySelector(`tr[data-line="${line}"]`) as HTMLElement | null;
    if (byLine) return byLine;
  }
  if (row === -1) {
    return blockEl.querySelector('thead tr') as HTMLElement | null;
  }
  if (row !== undefined && row >= 0) {
    const rows = blockEl.querySelectorAll('tbody tr');
    return (rows[row] as HTMLElement | undefined) ?? null;
  }
  return null;
}

function findListLineEl(blockEl: HTMLElement | null, comment: SpecCommentItem): HTMLElement | null {
  if (!blockEl) return null;
  const items = Array.from(blockEl.querySelectorAll('li')) as HTMLElement[];
  if (items.length === 0) return blockEl;
  const quote = comment.target?.quote?.trim();
  if (quote) {
    const matched = items.find((li) => (li.textContent ?? '').includes(quote));
    if (matched) return matched;
  }
  if (comment.target?.line !== undefined) {
    const blockStart = Number(blockEl.dataset.startLine || '0');
    const relIdx = comment.target.line - blockStart;
    if (relIdx >= 0 && relIdx < items.length) {
      return items[relIdx];
    }
  }
  return blockEl;
}

function collectSectionBlockEls(docEl: HTMLElement, comment: SpecCommentItem): HTMLElement[] {
  const range = comment.targetLineRange;
  if (!range) return [];
  const out: HTMLElement[] = [];
  docEl.querySelectorAll('.sb-block[data-block-id]').forEach((node) => {
    const el = node as HTMLElement;
    if (el.classList.contains('sb-section-hidden')) return;
    const start = Number(el.dataset.startLine || '0');
    const end = Number(el.dataset.endLine || '0');
    if (start >= range.startLine && end <= range.endLine) {
      out.push(el);
    }
  });
  return out;
}

export function resolveCommentDomTarget(
  docEl: HTMLElement,
  comment: SpecCommentItem
): ResolvedCommentDomTarget {
  const blockEl = comment.targetBlockId
    ? (docEl.querySelector(
        `.sb-block[data-block-id="${CSS.escape(comment.targetBlockId)}"]`
      ) as HTMLElement | null)
    : null;

  if (!blockEl) {
    return { blockEl: null, primaryEl: null, hoverEls: [], textRange: null, isSection: false };
  }

  const target = comment.target;
  const kind = target?.kind;

  if (kind === 'section' || (!kind && comment.targetBlockType === 'heading')) {
    const sectionEls = collectSectionBlockEls(docEl, comment);
    return {
      blockEl,
      primaryEl: blockEl,
      hoverEls: sectionEls.length > 0 ? sectionEls : [blockEl],
      textRange: null,
      isSection: true,
    };
  }

  if (kind === 'table') {
    const wrap = (blockEl.querySelector('.spec-table-wrap') as HTMLElement | null) ?? blockEl;
    return {
      blockEl,
      primaryEl: wrap,
      hoverEls: [wrap],
      textRange: null,
      isSection: false,
    };
  }

  if (kind === 'tableRow') {
    const tr = findTableRowEl(blockEl, target?.line, target?.row);
    const primary = tr ?? blockEl;
    return {
      blockEl,
      primaryEl: primary,
      hoverEls: [primary],
      textRange: null,
      isSection: false,
    };
  }

  if (kind === 'tableCell') {
    const tr = findTableRowEl(blockEl, target?.line, target?.row);
    const cell =
      tr && target?.col !== undefined
        ? ((tr.children[target.col] as HTMLElement | undefined) ?? null)
        : null;
    const searchRoot = cell ?? tr ?? blockEl;
    const textRange =
      target?.quote && !blockEl.classList.contains('sb-editing')
        ? findTextOccurrenceRange(searchRoot, target.quote, target.occ ?? 1)
        : null;
    return {
      blockEl,
      primaryEl: searchRoot,
      hoverEls: [searchRoot],
      textRange,
      isSection: false,
    };
  }

  if (kind === 'line') {
    const lineEl =
      comment.targetBlockType === 'table'
        ? findTableRowEl(blockEl, target?.line, target?.row) ?? blockEl
        : comment.targetBlockType === 'list'
          ? findListLineEl(blockEl, comment) ?? blockEl
          : blockEl;
    return {
      blockEl,
      primaryEl: lineEl,
      hoverEls: [lineEl],
      textRange: null,
      isSection: false,
    };
  }

  if (kind === 'text') {
    let searchRoot: HTMLElement = blockEl;
    if (comment.targetBlockType === 'table') {
      const tr = findTableRowEl(blockEl, target?.line, target?.row);
      const cell =
        tr && target?.col !== undefined
          ? ((tr.children[target.col] as HTMLElement | undefined) ?? null)
          : null;
      searchRoot = cell ?? tr ?? blockEl;
    }
    let textRange =
      target?.quote && !blockEl.classList.contains('sb-editing')
        ? findTextOccurrenceRange(searchRoot, target.quote, target.occ ?? 1)
        : null;
    if (textRange && target?.endQuote) {
      textRange = extendRangeToEndQuote(docEl, blockEl, textRange, target.endQuote);
    }
    let primaryEl = searchRoot;
    if (textRange) {
      const startEl =
        textRange.startContainer.nodeType === Node.ELEMENT_NODE
          ? (textRange.startContainer as HTMLElement)
          : textRange.startContainer.parentElement;
      const closestAnchor = startEl?.closest('td, th, li, p, blockquote, pre, .sb-heading-row, .sb-block') as HTMLElement | null;
      if (closestAnchor && blockEl.contains(closestAnchor)) {
        primaryEl = closestAnchor;
      }
    }
    return {
      blockEl,
      primaryEl,
      hoverEls: [primaryEl],
      textRange,
      isSection: false,
    };
  }

  return {
    blockEl,
    primaryEl: blockEl,
    hoverEls: [blockEl],
    textRange: null,
    isSection: false,
  };
}

export interface CommentsController {
  update: (comments: SpecCommentItem[], paneHost: HTMLElement | null) => void;
  refreshBodyHighlights: () => void;
  /** Who last committed each comment, keyed by the comment's raw text. */
  setAuthors: (authors: Map<string, string | { label: string; uncertainty?: AuthorUncertainty }>) => void;
  setHoveredComment: (commentId: string | null) => void;
  focusComment: (commentId: string) => void;
  syncScrollWithPage: (scrollContainer: HTMLElement, stickyTopY: number) => void;
  clearHighlights: () => void;
}

const HL_BODY_KEY = 'sb-comment-body';
const HL_ACTIVE_KEY = 'sb-comment-active';

function getHighlightRegistry(): HighlightRegistry | null {
  if (typeof CSS !== 'undefined' && 'highlights' in CSS && CSS.highlights) {
    return CSS.highlights;
  }
  return null;
}

export function createCommentsController(
  docEl: HTMLElement,
  callbacks: CommentsPaneCallbacks
): CommentsController {
  let currentComments: SpecCommentItem[] = [];
  let currentPaneHost: HTMLElement | null = null;
  let hoveredCommentId: string | null = null;
  let activeInViewId: string | null = null;
  let editingCommentId: string | null = null;
  let replyingCommentId: string | null = null;
  let editingReplyKey: string | null = null; // `${commentId}::${replyIdx}`
  let resolvedSectionOpen = false;
  let authors = new Map<string, string | { label: string; uncertainty?: AuthorUncertainty }>();

  const clearHoverHighlights = () => {
    docEl
      .querySelectorAll('.sb-comment-hover, .sb-comment-hover-section, .sb-comment-hover-container')
      .forEach((el) =>
        el.classList.remove('sb-comment-hover', 'sb-comment-hover-section', 'sb-comment-hover-container')
      );
    currentPaneHost?.querySelectorAll('.sb-comment-card.is-hovered').forEach((el) => {
      el.classList.remove('is-hovered');
    });
    const registry = getHighlightRegistry();
    registry?.delete(HL_ACTIVE_KEY);
  };

  const clearAllBodyHighlights = () => {
    clearHoverHighlights();
    docEl
      .querySelectorAll('.sb-commented-block, .sb-commented-table, .sb-commented-row, .sb-commented-cell, .sb-commented-line')
      .forEach((el) =>
        el.classList.remove(
          'sb-commented-block',
          'sb-commented-table',
          'sb-commented-row',
          'sb-commented-cell',
          'sb-commented-line'
        )
      );
    docEl.querySelectorAll('.sb-comment-body-badge').forEach((el) => el.remove());
    const registry = getHighlightRegistry();
    registry?.delete(HL_BODY_KEY);
  };

  const applyBodyHighlights = () => {
    clearAllBodyHighlights();
    // Orphaned comments have no trustworthy target, so nothing is highlighted for them.
    const openComments = currentComments.filter((c) => c.status === 'open' && !c.orphaned);
    if (openComments.length === 0) return;

    const registry = getHighlightRegistry();
    const supportsCustomHighlight = registry !== null && typeof Highlight !== 'undefined';
    const textRanges: Range[] = [];
    const blockBadges = new Map<HTMLElement, { count: number; firstComment: SpecCommentItem }>();

    for (const comment of openComments) {
      const resolved = resolveCommentDomTarget(docEl, comment);
      if (!resolved.blockEl) continue;

      if (resolved.textRange && supportsCustomHighlight) {
        textRanges.push(resolved.textRange);
      } else if (resolved.primaryEl) {
        const kind = comment.target?.kind;
        if (kind === 'table') {
          resolved.primaryEl.classList.add('sb-commented-table');
        } else if (kind === 'tableRow') {
          resolved.primaryEl.classList.add('sb-commented-row');
        } else if (kind === 'tableCell') {
          resolved.primaryEl.classList.add('sb-commented-cell');
        } else if (kind === 'line') {
          resolved.primaryEl.classList.add('sb-commented-line');
        } else {
          resolved.blockEl.classList.add('sb-commented-block');
        }
      }

      if (!resolved.blockEl.classList.contains('sb-editing')) {
        const existing = blockBadges.get(resolved.blockEl);
        if (existing) {
          existing.count += 1;
        } else {
          blockBadges.set(resolved.blockEl, { count: 1, firstComment: comment });
        }
      }
    }

    if (supportsCustomHighlight && textRanges.length > 0 && registry) {
      const bodyHl = new Highlight(...textRanges);
      bodyHl.priority = 0;
      registry.set(HL_BODY_KEY, bodyHl);
    }

    for (const [blockEl, info] of blockBadges) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'sb-comment-body-badge';
      const label =
        info.count === 1
          ? `View comment: ${info.firstComment.text}`
          : `View ${info.count} open comments on this block`;
      badge.setAttribute('aria-label', label);
      badge.title = label;
      badge.innerHTML = `${iconSvg('comment', 12)}<span>${info.count}</span>`;
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onOpenCommentsTab(info.firstComment.blockId);
      });
      badge.addEventListener('mouseenter', () => {
        setHoveredComment(info.firstComment.blockId);
      });
      badge.addEventListener('mouseleave', () => {
        setHoveredComment(null);
      });
      blockEl.appendChild(badge);
    }

    if (hoveredCommentId) {
      setHoveredComment(hoveredCommentId);
    }
  };

  const setHoveredComment = (commentId: string | null) => {
    hoveredCommentId = commentId;
    clearHoverHighlights();
    if (!commentId) return;

    const comment = currentComments.find((c) => c.blockId === commentId);
    if (!comment || comment.orphaned) return;

    const card = currentPaneHost?.querySelector(
      `.sb-comment-card[data-comment-id="${CSS.escape(commentId)}"]`
    ) as HTMLElement | null;
    card?.classList.add('is-hovered');

    const resolved = resolveCommentDomTarget(docEl, comment);
    const registry = getHighlightRegistry();
    const supportsCustomHighlight = registry !== null && typeof Highlight !== 'undefined';

    if (resolved.textRange && supportsCustomHighlight && registry) {
      const activeHl = new Highlight(resolved.textRange);
      activeHl.priority = 1;
      registry.set(HL_ACTIVE_KEY, activeHl);
      resolved.primaryEl?.classList.add('sb-comment-hover-container');
      return;
    }

    if (resolved.isSection) {
      for (const el of resolved.hoverEls) {
        el.classList.add('sb-comment-hover-section');
      }
      return;
    }

    for (const el of resolved.hoverEls) {
      el.classList.add('sb-comment-hover');
    }
  };

  const renderSingleCommentCard = (comment: SpecCommentItem): HTMLElement => {
    const isResolved = comment.status === 'resolved';
    const isEditing = editingCommentId === comment.blockId;
    const isReplying = replyingCommentId === comment.blockId;

    const card = document.createElement('article');
    card.className = 'sb-comment-card';
    if (isResolved) card.classList.add('is-resolved');
    if (comment.orphaned) card.classList.add('is-orphaned');
    if (comment.blockId === activeInViewId && !isResolved) card.classList.add('is-in-view');
    if (comment.blockId === hoveredCommentId) card.classList.add('is-hovered');
    card.setAttribute('data-comment-id', comment.blockId);

    const lineText =
      comment.target?.line !== undefined
        ? `L${comment.target.line}`
        : comment.targetLineRange
          ? comment.targetLineRange.startLine === comment.targetLineRange.endLine
            ? `L${comment.targetLineRange.startLine}`
            : `L${comment.targetLineRange.startLine}–${comment.targetLineRange.endLine}`
          : '';

    const targetBtn = document.createElement('button');
    targetBtn.type = 'button';
    targetBtn.className = 'sb-comment-target-btn';
    if (comment.blockId === activeInViewId && !isResolved) {
      targetBtn.setAttribute('aria-current', 'true');
    }
    targetBtn.title = comment.targetPreview
      ? `Jump to ${comment.targetLabel}: ${comment.targetPreview}`
      : `Jump to ${comment.targetLabel}`;
    targetBtn.innerHTML = `
      <span class="sb-comment-target-meta">
        <span class="sb-comment-kind-badge">${escapeHtml(comment.targetLabel)}</span>
        ${lineText ? `<span class="sb-comment-line-badge">${escapeHtml(lineText)}</span>` : ''}
        ${comment.orphaned ? '<span class="sb-comment-status-badge">Orphaned</span>' : ''}
        ${isResolved ? '<span class="sb-comment-status-badge">Resolved</span>' : ''}
      </span>
      ${comment.targetPreview ? `<span class="sb-comment-target-quote">${escapeHtml(comment.targetPreview)}</span>` : ''}
    `;
    if (comment.orphaned) {
      // No reliable target in the document, so there is nowhere to jump to.
      targetBtn.disabled = true;
      targetBtn.title = comment.targetPreview
        ? `Original text no longer found: ${comment.targetPreview}`
        : 'Original text no longer found';
    }
    targetBtn.addEventListener('click', () => {
      const resolved = resolveCommentDomTarget(docEl, comment);
      callbacks.onJumpToTarget(comment, resolved);
    });
    card.appendChild(targetBtn);

    const authorEntry = authors.get(comment.id ?? comment.blockId);
    if (authorEntry) {
      const label = typeof authorEntry === 'string' ? authorEntry : authorEntry.label;
      const uncertainty = typeof authorEntry === 'string' ? undefined : authorEntry.uncertainty;
      const authorEl = document.createElement('div');
      authorEl.className = 'sb-comment-author';
      authorEl.textContent = label;
      if (uncertainty) {
        const badge = document.createElement('span');
        badge.className = 'sb-author-uncertain';
        badge.title = uncertainty.details;
        badge.setAttribute('aria-label', uncertainty.details);
        badge.tabIndex = 0;
        badge.innerHTML = iconSvg('info', 12);
        authorEl.appendChild(badge);
      }
      card.appendChild(authorEl);
    }

    if (isEditing) {
      const form = document.createElement('form');
      form.className = 'sb-comment-inline-form';
      const textarea = document.createElement('textarea');
      textarea.className = 'sb-comment-textarea';
      textarea.rows = 3;
      textarea.value = comment.text;
      textarea.setAttribute('aria-label', 'Edit comment text');

      const formActions = document.createElement('div');
      formActions.className = 'sb-comment-form-actions';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'sb-btn sb-btn-compact primary';
      saveBtn.textContent = 'Save';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sb-btn sb-btn-compact';
      cancelBtn.textContent = 'Cancel';

      cancelBtn.addEventListener('click', () => {
        editingCommentId = null;
        rerenderPane();
      });
      textarea.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          form.requestSubmit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          editingCommentId = null;
          rerenderPane();
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextText = textarea.value.trim();
        if (!nextText) return;
        editingCommentId = null;
        callbacks.onEditComment(comment.blockId, nextText);
      });

      formActions.append(cancelBtn, saveBtn);
      form.append(textarea, formActions);
      card.appendChild(form);
      requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      });
    } else {
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'sb-comment-body';
      const bodyEl = document.createElement('div');
      bodyEl.className = 'sb-comment-body-text';
      bodyEl.textContent = comment.text;
      // Edit sits on the text and shows on hover, so the action row stays short.
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'sb-btn sb-btn-compact sb-comment-mini-btn sb-comment-edit-btn';
      editBtn.setAttribute('aria-label', 'Edit comment');
      editBtn.title = 'Edit comment';
      editBtn.innerHTML = iconSvg('edit', 12);
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        replyingCommentId = null;
        editingReplyKey = null;
        editingCommentId = comment.blockId;
        rerenderPane();
      });
      bodyWrap.append(bodyEl, editBtn);
      card.appendChild(bodyWrap);
    }

    if (comment.replies.length > 0) {
      const repliesEl = document.createElement('div');
      repliesEl.className = 'sb-comment-replies';
      comment.replies.forEach((replyText, replyIdx) => {
        const replyKey = `${comment.blockId}::${replyIdx}`;
        const replyRow = document.createElement('div');
        replyRow.className = 'sb-comment-reply';

        if (editingReplyKey === replyKey) {
          const rForm = document.createElement('form');
          rForm.className = 'sb-comment-inline-form';
          const rTa = document.createElement('textarea');
          rTa.className = 'sb-comment-textarea';
          rTa.rows = 2;
          rTa.value = replyText;
          rTa.setAttribute('aria-label', 'Edit reply text');
          const rActions = document.createElement('div');
          rActions.className = 'sb-comment-form-actions';
          const rSave = document.createElement('button');
          rSave.type = 'submit';
          rSave.className = 'sb-btn sb-btn-compact primary';
          rSave.textContent = 'Save';
          const rCancel = document.createElement('button');
          rCancel.type = 'button';
          rCancel.className = 'sb-btn sb-btn-compact';
          rCancel.textContent = 'Cancel';
          rCancel.addEventListener('click', () => {
            editingReplyKey = null;
            rerenderPane();
          });
          rTa.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              rForm.requestSubmit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              editingReplyKey = null;
              rerenderPane();
            }
          });
          rForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const val = rTa.value.trim();
            if (!val) return;
            editingReplyKey = null;
            callbacks.onEditReply(comment.blockId, replyIdx, val);
          });
          rActions.append(rCancel, rSave);
          rForm.append(rTa, rActions);
          replyRow.appendChild(rForm);
          requestAnimationFrame(() => rTa.focus());
        } else {
          const rText = document.createElement('div');
          rText.className = 'sb-comment-reply-text';
          rText.textContent = replyText;
          const rBtns = document.createElement('div');
          rBtns.className = 'sb-comment-reply-actions';

          const rEditBtn = document.createElement('button');
          rEditBtn.type = 'button';
          rEditBtn.className = 'sb-btn sb-btn-compact sb-comment-mini-btn';
          rEditBtn.setAttribute('aria-label', 'Edit reply');
          rEditBtn.title = 'Edit reply';
          rEditBtn.innerHTML = iconSvg('edit', 12);
          rEditBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            editingCommentId = null;
            replyingCommentId = null;
            editingReplyKey = replyKey;
            rerenderPane();
          });

          const rDelBtn = document.createElement('button');
          rDelBtn.type = 'button';
          rDelBtn.className = 'sb-btn sb-btn-compact sb-btn-danger sb-comment-mini-btn';
          rDelBtn.setAttribute('aria-label', 'Delete reply');
          rDelBtn.title = 'Delete reply';
          rDelBtn.innerHTML = iconSvg('trash', 12);
          rDelBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            editingReplyKey = null;
            callbacks.onDeleteReply(comment.blockId, replyIdx);
          });

          rBtns.append(rEditBtn, rDelBtn);
          replyRow.append(rText, rBtns);
        }

        repliesEl.appendChild(replyRow);
      });
      card.appendChild(repliesEl);
    }

    if (isReplying) {
      const rForm = document.createElement('form');
      rForm.className = 'sb-comment-inline-form sb-comment-reply-form';
      const rTa = document.createElement('textarea');
      rTa.className = 'sb-comment-textarea';
      rTa.rows = 2;
      rTa.placeholder = 'Write a reply...';
      rTa.setAttribute('aria-label', 'Reply to comment');

      const rActions = document.createElement('div');
      rActions.className = 'sb-comment-form-actions';
      const submitBtn = document.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'sb-btn sb-btn-compact primary';
      submitBtn.textContent = 'Reply';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'sb-btn sb-btn-compact';
      cancelBtn.textContent = 'Cancel';

      cancelBtn.addEventListener('click', () => {
        replyingCommentId = null;
        rerenderPane();
      });
      rTa.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          rForm.requestSubmit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          replyingCommentId = null;
          rerenderPane();
        }
      });
      rForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = rTa.value.trim();
        if (!val) return;
        replyingCommentId = null;
        callbacks.onAddReply(comment.blockId, val);
      });

      rActions.append(cancelBtn, submitBtn);
      rForm.append(rTa, rActions);
      card.appendChild(rForm);
      requestAnimationFrame(() => rTa.focus());
    }

    const actionsEl = document.createElement('div');
    actionsEl.className = 'sb-comment-actions';

    const replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'sb-btn sb-btn-compact sb-comment-action-btn';
    replyBtn.setAttribute('aria-label', 'Reply to comment');
    replyBtn.title = 'Reply to comment';
    replyBtn.innerHTML = `${iconSvg('reply', 12)}<span>Reply</span>`;
    replyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      editingCommentId = null;
      editingReplyKey = null;
      replyingCommentId = isReplying ? null : comment.blockId;
      rerenderPane();
    });

    const toggleStatusBtn = document.createElement('button');
    toggleStatusBtn.type = 'button';
    toggleStatusBtn.className = 'sb-btn sb-btn-compact sb-comment-action-btn';
    if (isResolved) {
      toggleStatusBtn.setAttribute('aria-label', 'Reopen comment');
      toggleStatusBtn.title = 'Reopen comment';
      toggleStatusBtn.innerHTML = `${iconSvg('reopen', 12)}<span>Reopen</span>`;
      toggleStatusBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onSetStatus(comment.blockId, 'open');
      });
    } else {
      toggleStatusBtn.setAttribute('aria-label', 'Resolve comment');
      toggleStatusBtn.title = 'Mark as resolved';
      toggleStatusBtn.innerHTML = `${iconSvg('check', 12)}<span>Resolve</span>`;
      toggleStatusBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onSetStatus(comment.blockId, 'resolved');
      });
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'sb-btn sb-btn-compact sb-btn-danger sb-comment-action-btn';
    deleteBtn.setAttribute('aria-label', 'Delete comment');
    deleteBtn.title = 'Delete comment';
    deleteBtn.innerHTML = iconSvg('trash', 12);
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (hoveredCommentId === comment.blockId) {
        setHoveredComment(null);
      }
      callbacks.onDeleteComment(comment.blockId);
    });

    actionsEl.append(replyBtn, toggleStatusBtn, deleteBtn);
    card.appendChild(actionsEl);

    card.addEventListener('mouseenter', () => {
      setHoveredComment(comment.blockId);
    });
    card.addEventListener('mouseleave', () => {
      if (hoveredCommentId === comment.blockId) {
        setHoveredComment(null);
      }
    });
    card.addEventListener('focusin', () => {
      setHoveredComment(comment.blockId);
    });
    card.addEventListener('focusout', (e) => {
      const next = e.relatedTarget as Node | null;
      if (!next || !card.contains(next)) {
        if (hoveredCommentId === comment.blockId) {
          setHoveredComment(null);
        }
      }
    });

    return card;
  };

  const rerenderPane = () => {
    if (!currentPaneHost) return;
    currentPaneHost.innerHTML = '';

    const openComments = currentComments.filter((c) => c.status === 'open' && !c.orphaned);
    const resolvedComments = currentComments.filter((c) => c.status === 'resolved' && !c.orphaned);
    const orphanedComments = currentComments.filter((c) => c.orphaned);

    if (openComments.length === 0 && resolvedComments.length === 0 && orphanedComments.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'sb-comments-empty';
      empty.innerHTML = `
        <div class="sb-comments-empty-icon">${iconSvg('comment', 20)}</div>
        <div class="sb-comments-empty-title">No comments yet</div>
        <p class="sb-comments-empty-desc">Select text or open a block's menu to add a comment.</p>
      `;
      currentPaneHost.appendChild(empty);
      return;
    }

    const listEl = document.createElement('div');
    listEl.className = 'sb-comments-list';
    if (openComments.length === 0 && orphanedComments.length === 0) {
      const allResolved = document.createElement('div');
      allResolved.className = 'sb-comments-all-resolved';
      allResolved.textContent = 'All comments are resolved.';
      listEl.appendChild(allResolved);
    } else {
      for (const c of openComments) {
        listEl.appendChild(renderSingleCommentCard(c));
      }
    }
    currentPaneHost.appendChild(listEl);

    if (orphanedComments.length > 0) {
      const orphanGroup = document.createElement('section');
      orphanGroup.className = 'sb-comments-orphaned-group';
      orphanGroup.setAttribute('aria-label', 'Orphaned comments');
      const heading = document.createElement('div');
      heading.className = 'sb-comments-orphaned-summary';
      heading.textContent = `Orphaned (${orphanedComments.length})`;
      const hint = document.createElement('p');
      hint.className = 'sb-comments-orphaned-hint';
      hint.textContent = 'The text these comments pointed to is gone. They are still saved in the file.';
      orphanGroup.append(heading, hint);
      for (const c of orphanedComments) {
        orphanGroup.appendChild(renderSingleCommentCard(c));
      }
      currentPaneHost.appendChild(orphanGroup);
    }

    if (resolvedComments.length > 0) {
      const details = document.createElement('details');
      details.className = 'sb-comments-resolved-group';
      details.open = resolvedSectionOpen;
      const summary = document.createElement('summary');
      summary.className = 'sb-comments-resolved-summary';
      summary.textContent = `Resolved (${resolvedComments.length})`;
      const resolvedList = document.createElement('div');
      resolvedList.className = 'sb-comments-resolved-list';
      for (const c of resolvedComments) {
        resolvedList.appendChild(renderSingleCommentCard(c));
      }
      details.append(summary, resolvedList);
      details.addEventListener('toggle', () => {
        resolvedSectionOpen = details.open;
      });
      currentPaneHost.appendChild(details);
    }
  };

  const syncScrollWithPage = (scrollContainer: HTMLElement, stickyTopY: number) => {
    if (!currentPaneHost || currentPaneHost.hidden) return;
    const openComments = currentComments.filter((c) => c.status === 'open' && !c.orphaned);
    if (openComments.length === 0) return;

    const targetRects: CommentTargetRectItem[] = [];
    for (const c of openComments) {
      const resolved = resolveCommentDomTarget(docEl, c);
      let rect: DOMRect | null = null;
      if (resolved.textRange) {
        const rangeRect = resolved.textRange.getBoundingClientRect();
        if (rangeRect.height > 0 || rangeRect.width > 0) rect = rangeRect;
      }
      if (!rect && resolved.primaryEl) {
        rect = resolved.primaryEl.getBoundingClientRect();
      }
      if (rect && (rect.height > 0 || rect.width > 0)) {
        targetRects.push({ id: c.blockId, top: rect.top, bottom: rect.bottom });
      }
    }

    const nextActiveId = findActiveVisibleCommentId(
      targetRects,
      stickyTopY + 36,
      window.innerHeight
    );
    if (nextActiveId !== activeInViewId) {
      activeInViewId = nextActiveId;
      currentPaneHost.querySelectorAll('.sb-comment-card').forEach((card) => {
        const el = card as HTMLElement;
        const isActive = el.dataset.commentId === activeInViewId && !el.classList.contains('is-resolved');
        el.classList.toggle('is-in-view', isActive);
        const btn = el.querySelector('.sb-comment-target-btn');
        if (btn) {
          if (isActive) btn.setAttribute('aria-current', 'true');
          else btn.removeAttribute('aria-current');
        }
      });
    }

    if (!activeInViewId) return;
    if (scrollContainer.matches(':hover') || scrollContainer.contains(document.activeElement)) {
      return;
    }

    const activeCard = currentPaneHost.querySelector(
      `.sb-comment-card[data-comment-id="${CSS.escape(activeInViewId)}"]`
    ) as HTMLElement | null;
    if (!activeCard) return;

    const containerRect = scrollContainer.getBoundingClientRect();
    const cardRect = activeCard.getBoundingClientRect();
    const cardTopInContainer = cardRect.top - containerRect.top + scrollContainer.scrollTop;
    const nextScrollTop = computeCommentTargetScrollTop(
      cardTopInContainer,
      cardRect.height,
      scrollContainer.scrollTop,
      scrollContainer.clientHeight
    );
    if (nextScrollTop !== null) {
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      scrollContainer.scrollTo({
        top: nextScrollTop,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  };

  const focusComment = (commentId: string) => {
    const comment = currentComments.find((c) => c.blockId === commentId);
    if (comment?.status === 'resolved') {
      resolvedSectionOpen = true;
      rerenderPane();
    }
    requestAnimationFrame(() => {
      const card = currentPaneHost?.querySelector(
        `.sb-comment-card[data-comment-id="${CSS.escape(commentId)}"]`
      ) as HTMLElement | null;
      if (!card) return;
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      pulseElement(card);
      setHoveredComment(commentId);
    });
  };

  return {
    update: (comments, paneHost) => {
      currentComments = comments;
      currentPaneHost = paneHost;
      if (editingCommentId && !comments.some((c) => c.blockId === editingCommentId)) {
        editingCommentId = null;
      }
      if (replyingCommentId && !comments.some((c) => c.blockId === replyingCommentId)) {
        replyingCommentId = null;
      }
      if (hoveredCommentId && !comments.some((c) => c.blockId === hoveredCommentId)) {
        hoveredCommentId = null;
      }
      applyBodyHighlights();
      rerenderPane();
    },
    refreshBodyHighlights: () => {
      applyBodyHighlights();
    },
    setAuthors: (next) => {
      authors = next;
      rerenderPane();
    },
    setHoveredComment,
    focusComment,
    syncScrollWithPage,
    clearHighlights: () => {
      clearAllBodyHighlights();
    },
  };
}
