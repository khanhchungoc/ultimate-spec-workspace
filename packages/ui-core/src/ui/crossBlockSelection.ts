import type { SpecBlock, SpecBlockType } from '../markdown/parser.ts';
import { htmlToMarkdown, inlineNodeToMarkdown } from '../markdown/richSerializer.ts';
import type { CrossBlockBoundaryEdit } from '../markdown/crossBlockEdit.ts';
import type { ActiveInlineFormats, InlineFormatCommand } from './actionBar.ts';

export const UI_CHROME_SELECTOR =
  '.sb-block-gutter, .sb-insert-line, .sb-collapse-btn, .sb-heading-copy-btn, .sb-comment-body-badge, .sb-col-handle-btn, .sb-row-handle-btn, .sb-table-ctx-menu, .sb-table-insert-marker, .sb-diagram-floating-toolbar, .sb-raw-textarea, .sb-editor-toolbar, .sb-diff-header, .sb-gherkin-actions, .sb-diagram-lazy-header';

const START_TO_START = 0;
const START_TO_END = 1;
const END_TO_END = 2;
const END_TO_START = 3;

export interface SelectedBlockSlice {
  blockEl: HTMLElement;
  block: SpecBlock;
  blockIdx: number;
}

export interface GetSelectedBlockSlicesOptions {
  includeHidden?: boolean;
}

const FORMAT_TAG_MAP: Record<'bold' | 'italic' | 'underline' | 'strikethrough' | 'code', { primary: string; aliases: string[] }> = {
  bold: { primary: 'strong', aliases: ['strong', 'b'] },
  italic: { primary: 'em', aliases: ['em', 'i'] },
  underline: { primary: 'u', aliases: ['u'] },
  strikethrough: { primary: 'del', aliases: ['del', 's', 'strike'] },
  code: { primary: 'code', aliases: ['code'] },
};

const CLEARABLE_TAGS = ['strong', 'b', 'em', 'i', 'u', 'del', 's', 'strike', 'code', 'a'];

export function isRichTextBlockType(type: SpecBlockType): boolean {
  return type === 'paragraph' || type === 'heading' || type === 'blockquote' || type === 'list';
}

export function getEditableContentRoot(blockEl: HTMLElement, blockType: SpecBlockType): HTMLElement | null {
  switch (blockType) {
    case 'heading':
      return blockEl.querySelector('h1, h2, h3, h4, h5, h6') as HTMLElement | null;
    case 'paragraph':
      if (blockEl.querySelector('figure.spec-image-figure')) return null;
      return blockEl.querySelector('p') as HTMLElement | null;
    case 'blockquote':
      return (
        (blockEl.querySelector('.spec-alert > div:not(.spec-alert-title)') as HTMLElement | null) ??
        (blockEl.querySelector('blockquote') as HTMLElement | null)
      );
    case 'list':
      return blockEl;
    case 'code':
      return (
        (blockEl.querySelector('pre.spec-code code') as HTMLElement | null) ??
        (blockEl.querySelector('.spec-table-wrap table') as HTMLElement | null) ??
        (blockEl.querySelector('table') as HTMLElement | null)
      );
    default:
      return null;
  }
}

function getIntersectionBounds(blockEl: HTMLElement, blockType: SpecBlockType): { startNode: Node; endNode: Node; isWholeNode: boolean } | null {
  const editableRoot = getEditableContentRoot(blockEl, blockType);
  if (editableRoot && blockType !== 'list') {
    return { startNode: editableRoot, endNode: editableRoot, isWholeNode: false };
  }
  const children = Array.from(blockEl.childNodes).filter((n) => {
    if (n.nodeType === 1 && (n as HTMLElement).matches?.(UI_CHROME_SELECTOR)) return false;
    if (n.nodeType === 3 && !(n.textContent ?? '').trim()) return false;
    return true;
  });
  if (children.length === 0) return null;
  if (children.length === 1 && children[0].nodeType === 1 && (children[0] as HTMLElement).tagName.toLowerCase() === 'hr') {
    return { startNode: children[0], endNode: children[0], isWholeNode: true };
  }
  return { startNode: children[0], endNode: children[children.length - 1], isWholeNode: true };
}

function doesRangeIntersectContent(range: Range, blockEl: HTMLElement, blockType: SpecBlockType): boolean {
  if (typeof range.intersectsNode === 'function' && !range.intersectsNode(blockEl)) return false;
  const common = range.commonAncestorContainer;
  const commonEl = common ? (common.nodeType === 1 ? (common as HTMLElement) : common.parentElement) : null;
  if (commonEl && commonEl.closest?.(UI_CHROME_SELECTOR)) {
    const chromeAnc = commonEl.closest(UI_CHROME_SELECTOR);
    if (chromeAnc && blockEl !== chromeAnc) return false;
  }
  const bounds = getIntersectionBounds(blockEl, blockType);
  if (!bounds) return false;
  const doc = blockEl.ownerDocument;
  const nodeRange = doc.createRange();
  if (bounds.isWholeNode) {
    nodeRange.setStartBefore(bounds.startNode);
    nodeRange.setEndAfter(bounds.endNode);
  } else {
    nodeRange.selectNodeContents(bounds.startNode);
  }
  // range starts at or after content end -> not selected
  if (range.compareBoundaryPoints(END_TO_START, nodeRange) >= 0) return false;
  // range ends at or before content start -> not selected
  if (range.compareBoundaryPoints(START_TO_END, nodeRange) <= 0) return false;
  return true;
}

function resolveEndpointBlock(node: Node | null | undefined): HTMLElement | null {
  if (!node) return null;
  const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  return el?.closest?.('.sb-block[data-block-id]') ?? null;
}

function isDescendantOrSelf(ancestor: HTMLElement, node: HTMLElement | null): boolean {
  let cur: HTMLElement | null = node;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parentElement;
  }
  return false;
}

function nextSiblingElement(el: HTMLElement): HTMLElement | null {
  const nextEl = (el as { nextElementSibling?: Element | null }).nextElementSibling;
  if (nextEl !== undefined) {
    return nextEl as HTMLElement | null;
  }
  let cur: Node | null = (el as Node).nextSibling;
  while (cur && cur.nodeType !== 1) cur = cur.nextSibling;
  return cur as HTMLElement | null;
}

/**
 * Returns `.sb-block` slices in document order whose actual content intersects `range`.
 * Skips `.sb-section-hidden` blocks unless `options.includeHidden` is true.
 */
export function getSelectedBlockSlices(
  docEl: HTMLElement,
  blocks: SpecBlock[],
  range: Range,
  options?: GetSelectedBlockSlicesOptions
): SelectedBlockSlice[] {
  const byId = new Map<string, { block: SpecBlock; idx: number }>();
  blocks.forEach((block, idx) => byId.set(block.id, { block, idx }));

  const selector = options?.includeHidden
    ? '.sb-block[data-block-id]'
    : '.sb-block[data-block-id]:not(.sb-section-hidden)';

  let blockEls: HTMLElement[] | null = null;
  const startBlock = resolveEndpointBlock(range.startContainer);
  const endBlock = resolveEndpointBlock(range.endContainer);
  if (
    startBlock &&
    endBlock &&
    startBlock.parentElement &&
    startBlock.parentElement === endBlock.parentElement &&
    (startBlock.parentElement === docEl || isDescendantOrSelf(docEl, startBlock.parentElement))
  ) {
    const walked: HTMLElement[] = [];
    let cur: HTMLElement | null = startBlock;
    let reachedEnd = false;
    while (cur) {
      if (cur.matches?.(selector)) {
        walked.push(cur);
      }
      if (cur === endBlock) {
        reachedEnd = true;
        break;
      }
      cur = nextSiblingElement(cur);
    }
    if (reachedEnd) {
      blockEls = walked;
    }
  }

  if (!blockEls) {
    blockEls = Array.from(docEl.querySelectorAll(selector)) as HTMLElement[];
  }

  const slices: SelectedBlockSlice[] = [];
  for (const blockEl of blockEls) {
    const id = blockEl.dataset?.blockId ?? blockEl.getAttribute?.('data-block-id');
    if (!id) continue;
    const entry = byId.get(id);
    if (!entry) continue;
    if (doesRangeIntersectContent(range, blockEl, entry.block.type)) {
      slices.push({ blockEl, block: entry.block, blockIdx: entry.idx });
    }
  }
  return slices;
}

/**
 * Returns `.sb-block.sb-section-hidden` elements lying between `startBlockId` and `endBlockId`
 * (inclusive) in DOM order so callers can auto-expand or include them before cross-block edits.
 */
export function findHiddenBlocksInRange(
  docEl: HTMLElement,
  startBlockId: string,
  endBlockId: string
): HTMLElement[] {
  const allBlocks = Array.from(docEl.querySelectorAll('.sb-block[data-block-id]')) as HTMLElement[];
  const getId = (el: HTMLElement) => el.dataset?.blockId ?? el.getAttribute?.('data-block-id') ?? '';
  const startIdx = allBlocks.findIndex((el) => getId(el) === startBlockId);
  const endIdx = allBlocks.findIndex((el) => getId(el) === endBlockId);
  if (startIdx < 0 || endIdx < 0) return [];
  const lo = Math.min(startIdx, endIdx);
  const hi = Math.max(startIdx, endIdx);
  return allBlocks.slice(lo, hi + 1).filter((el) => el.classList.contains('sb-section-hidden'));
}

function stripUiChrome(root: DocumentFragment | HTMLElement): void {
  const els = Array.from(root.querySelectorAll(UI_CHROME_SELECTOR));
  for (const el of els) el.remove();
}

function collectVisibleTextNodes(root: Node, skipSelector?: string): Text[] {
  const out: Text[] = [];
  const doc = root.ownerDocument ?? document;
  if (typeof doc.createTreeWalker === 'function') {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (parent?.closest(UI_CHROME_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (skipSelector && parent?.closest(skipSelector)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let cur = walker.nextNode() as Text | null;
    while (cur) {
      out.push(cur);
      cur = walker.nextNode() as Text | null;
    }
    return out;
  }
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      out.push(n as Text);
      return;
    }
    if (n.nodeType === 1) {
      const el = n as HTMLElement;
      if (el.matches?.(UI_CHROME_SELECTOR)) return;
      if (skipSelector && el.matches?.(skipSelector)) return;
      for (const c of Array.from(el.childNodes)) walk(c);
    }
  };
  walk(root);
  return out;
}

/**
 * The part of a selection that lies inside one block: from the selection start to the block's end
 * (`start`), or from the block's start to the selection end (`end`). Items of lists, table cells
 * and paragraphs are separated by line breaks so the text reads naturally.
 */
export function selectedTextInBlock(range: Range, blockEl: HTMLElement, edge: 'start' | 'end'): string {
  const r = range.cloneRange();
  try {
    if (edge === 'start') r.setEnd(blockEl, blockEl.childNodes.length);
    else r.setStart(blockEl, 0);
  } catch {
    return '';
  }
  const frag = r.cloneContents();
  stripUiChrome(frag);
  frag.querySelectorAll('li, p, tr, br, h1, h2, h3, h4, h5, h6, blockquote, pre').forEach((el) => {
    el.after(blockEl.ownerDocument.createTextNode('\n'));
  });
  return (frag.textContent ?? '').replace(/\n{2,}/g, '\n').trim();
}

/** Computes character offset of `(node, offset)` within visible text nodes of `root`. */
export function getTextOffsetInElement(root: HTMLElement, node: Node, offset: number): number {
  const doc = root.ownerDocument;
  const r = doc.createRange();
  try {
    r.setStart(root, 0);
    r.setEnd(node, offset);
  } catch {
    return 0;
  }
  const frag = r.cloneContents();
  stripUiChrome(frag);
  return (frag.textContent ?? '').length;
}

/** Resolves a visible character offset inside `root` to a DOM `(node, offset)` pair. */
export function resolveTextOffsetPoint(
  root: HTMLElement,
  targetOffset: number
): { node: Node; offset: number } {
  const nodes = collectVisibleTextNodes(root);
  if (nodes.length === 0) return { node: root, offset: 0 };
  const clamped = Math.max(0, targetOffset);
  let passed = 0;
  for (const t of nodes) {
    const len = t.data.length;
    if (clamped <= passed + len) {
      return { node: t, offset: clamped - passed };
    }
    passed += len;
  }
  const last = nodes[nodes.length - 1];
  return { node: last, offset: last.data.length };
}

/** Places a collapsed or ranged selection at visible text offsets inside `root`. */
export function setSelectionByTextOffsets(
  root: HTMLElement,
  startCharOffset: number,
  endCharOffset = startCharOffset
): boolean {
  const sel = window.getSelection?.();
  if (!sel) return false;
  const s = resolveTextOffsetPoint(root, startCharOffset);
  const e = resolveTextOffsetPoint(root, endCharOffset);
  const range = root.ownerDocument.createRange();
  range.setStart(s.node, s.offset);
  range.setEnd(e.node, e.offset);
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}

function serializeNodesInlinePreservingSpace(container: Node): string {
  return Array.from(container.childNodes)
    .map((c) => inlineNodeToMarkdown(c, false))
    .join('');
}

function pruneEmptyEdgeListItems(root: DocumentFragment | HTMLElement, side: 'start' | 'end'): void {
  const lists = Array.from(root.querySelectorAll('ul, ol')) as HTMLElement[];
  for (const listEl of lists) {
    const items = Array.from(listEl.children).filter((c) => c.tagName.toLowerCase() === 'li') as HTMLElement[];
    if (items.length === 0) continue;
    const edge = side === 'start' ? items[items.length - 1] : items[0];
    const hasText = (edge.textContent ?? '').length > 0;
    const hasNested = Boolean(edge.querySelector('ul, ol, img'));
    if (!hasText && !hasNested) {
      edge.remove();
    }
  }
  for (const listEl of Array.from(root.querySelectorAll('ul, ol')) as HTMLElement[]) {
    if (listEl.querySelectorAll('li').length === 0) {
      listEl.remove();
    }
  }
}

function getLastLeafListItem(root: ParentNode): HTMLElement | null {
  const items = Array.from(root.querySelectorAll('li')) as HTMLElement[];
  return items.length > 0 ? items[items.length - 1] : null;
}

function getFirstListItem(root: ParentNode): HTMLElement | null {
  return root.querySelector('li') as HTMLElement | null;
}

function extractListItemInlineText(li: HTMLElement): string {
  const parts: string[] = [];
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === 1) {
      const tag = (child as HTMLElement).tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') continue;
    }
    parts.push(inlineNodeToMarkdown(child, false));
  }
  return parts.join('');
}

function extractSurvivingListEnd(
  frag: DocumentFragment,
  doc: Document
): {
  survivingMarkdown: string;
  survivingInline: string;
  survivingBlockPrefix: string;
  extraListMarkdown: string;
} {
  pruneEmptyEdgeListItems(frag, 'end');
  const wrap = doc.createElement('div');
  wrap.appendChild(frag);
  const fullListMd = htmlToMarkdown(wrap, 'list');
  const firstLi = getFirstListItem(wrap);
  if (!firstLi) {
    return {
      survivingMarkdown: fullListMd,
      survivingInline: '',
      survivingBlockPrefix: '- ',
      extraListMarkdown: '',
    };
  }
  const inlineRaw = extractListItemInlineText(firstLi);
  const firstLine = fullListMd.split('\n')[0] ?? '';
  const prefixMatch = firstLine.match(/^(\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+))/);
  const blockPrefix = prefixMatch ? prefixMatch[1] : '- ';
  // Preserve leading whitespace if user cut right before a space in the first item
  const preservedFirstItem = `${blockPrefix}${inlineRaw}`;
  const fullWithPreservedLeadingSpace = inlineRaw.startsWith(' ')
    ? [preservedFirstItem, ...fullListMd.split('\n').slice(1)].join('\n')
    : fullListMd;

  // Remove firstLi's inline content; if it holds a nested list, keep that nested list
  const nestedLists = Array.from(firstLi.children).filter((c) => /^(ul|ol)$/i.test(c.tagName));
  const parentList = firstLi.parentElement;
  if (nestedLists.length > 0 && parentList) {
    for (const nl of nestedLists) {
      parentList.parentNode?.insertBefore(nl, parentList.nextSibling);
    }
  }
  firstLi.remove();
  if (parentList && parentList.querySelectorAll('li').length === 0) {
    parentList.remove();
  }
  const extraListMarkdown = htmlToMarkdown(wrap, 'list');

  return {
    survivingMarkdown: fullWithPreservedLeadingSpace,
    survivingInline: inlineRaw,
    survivingBlockPrefix: blockPrefix,
    extraListMarkdown,
  };
}

function createClampedBoundaryFragment(
  blockEl: HTMLElement,
  blockType: SpecBlockType,
  range: Range,
  side: 'start' | 'end'
): { frag: DocumentFragment; contentRoot: HTMLElement } | null {
  const contentRoot = getEditableContentRoot(blockEl, blockType);
  if (!contentRoot) return null;

  const doc = blockEl.ownerDocument;
  const fullRange = doc.createRange();
  fullRange.selectNodeContents(contentRoot);

  const partRange = doc.createRange();
  if (side === 'start') {
    partRange.setStart(fullRange.startContainer, fullRange.startOffset);
    if (range.compareBoundaryPoints(START_TO_START, fullRange) <= 0) {
      partRange.setEnd(fullRange.startContainer, fullRange.startOffset);
    } else if (range.compareBoundaryPoints(END_TO_START, fullRange) >= 0) {
      partRange.setEnd(fullRange.endContainer, fullRange.endOffset);
    } else {
      partRange.setEnd(range.startContainer, range.startOffset);
    }
  } else {
    partRange.setEnd(fullRange.endContainer, fullRange.endOffset);
    if (range.compareBoundaryPoints(END_TO_END, fullRange) >= 0) {
      partRange.setStart(fullRange.endContainer, fullRange.endOffset);
    } else if (range.compareBoundaryPoints(START_TO_END, fullRange) <= 0) {
      partRange.setStart(fullRange.startContainer, fullRange.startOffset);
    } else {
      partRange.setStart(range.endContainer, range.endOffset);
    }
  }

  const frag = partRange.cloneContents();
  stripUiChrome(frag);
  return { frag, contentRoot };
}

function extractTableBoundaryEdit(
  blockEl: HTMLElement,
  block: SpecBlock,
  blockIdx: number,
  range: Range,
  side: 'start' | 'end'
): CrossBlockBoundaryEdit {
  const empty: CrossBlockBoundaryEdit = {
    blockIdx,
    hasSurvivingContent: false,
    survivingMarkdown: '',
    mergeable: false,
  };
  const rawLines = block.raw.replace(/\r\n/g, '\n').split('\n');
  if (rawLines.length < 2) return empty;

  const tableEl =
    blockEl.tagName.toLowerCase() === 'table'
      ? blockEl
      : (blockEl.querySelector('table') as HTMLElement | null);
  if (!tableEl) return empty;

  const allTrs = (Array.from(tableEl.querySelectorAll('tr')) as HTMLElement[]).filter(
    (tr) => tr.closest('table') === tableEl
  );
  if (allTrs.length === 0) return empty;

  const doc = blockEl.ownerDocument;
  const survivingIndices: number[] = [];

  for (let i = 0; i < allTrs.length; i++) {
    const tr = allTrs[i];
    const trRange = doc.createRange();
    trRange.selectNodeContents(tr);
    try {
      if (side === 'start') {
        if (range.compareBoundaryPoints(END_TO_START, trRange) >= 0) {
          survivingIndices.push(i);
        }
      } else {
        if (range.compareBoundaryPoints(START_TO_END, trRange) <= 0) {
          survivingIndices.push(i);
        }
      }
    } catch {
      return empty;
    }
  }

  if (survivingIndices.length === 0) return empty;

  // Map DOM row index -> block.raw line index: row 0 is header (rawLines[0]),
  // rawLines[1] is the GFM separator line, and row i >= 1 maps to rawLines[i + 1].
  const sepLine = rawLines[1];
  const survivingRawLines = survivingIndices
    .map((idx) => (idx === 0 ? rawLines[0] : rawLines[idx + 1]))
    .filter((line): line is string => typeof line === 'string');

  if (survivingRawLines.length === 0) return empty;

  const outLines = [survivingRawLines[0], sepLine, ...survivingRawLines.slice(1)];
  return {
    blockIdx,
    hasSurvivingContent: true,
    survivingMarkdown: outLines.join('\n'),
    mergeable: false,
  };
}

/**
 * Extracts surviving Markdown/inline boundary information from the first or last
 * block in a selection range.
 */
export function extractBoundaryEdit(
  blockEl: HTMLElement,
  block: SpecBlock,
  blockIdx: number,
  range: Range,
  side: 'start' | 'end'
): CrossBlockBoundaryEdit {
  if (block.type === 'table') {
    return extractTableBoundaryEdit(blockEl, block, blockIdx, range, side);
  }
  if (
    block.type === 'code' &&
    !blockEl.querySelector('pre.spec-code code') &&
    !blockEl.querySelector('pre code') &&
    blockEl.querySelector('table')
  ) {
    return {
      blockIdx,
      hasSurvivingContent: false,
      survivingMarkdown: '',
      mergeable: false,
    };
  }

  const extracted = createClampedBoundaryFragment(blockEl, block.type, range, side);
  if (!extracted) {
    return {
      blockIdx,
      hasSurvivingContent: false,
      survivingMarkdown: '',
      mergeable: false,
    };
  }

  const { frag } = extracted;
  const rawText = frag.textContent ?? '';
  const hasImg = Boolean(frag.querySelector('img'));
  if (rawText.trim().length === 0 && !hasImg) {
    return {
      blockIdx,
      hasSurvivingContent: false,
      survivingMarkdown: '',
      mergeable: isRichTextBlockType(block.type),
    };
  }

  const doc = blockEl.ownerDocument;
  if (block.type === 'code') {
    const lang = block.lang ?? '';
    return {
      blockIdx,
      hasSurvivingContent: true,
      survivingMarkdown: `\`\`\`${lang}\n${rawText}\n\`\`\``,
      survivingInline: rawText,
      mergeable: false,
      survivingPrefixTextLen: rawText.length,
    };
  }

  if (block.type === 'heading') {
    const depth = Math.min(6, Math.max(1, block.depth ?? 1));
    const inline = serializeNodesInlinePreservingSpace(frag);
    const prefix = `${'#'.repeat(depth)} `;
    return {
      blockIdx,
      hasSurvivingContent: true,
      survivingMarkdown: `${prefix}${inline}`,
      survivingInline: inline,
      survivingBlockPrefix: prefix,
      mergeable: true,
      survivingPrefixTextLen: rawText.length,
    };
  }

  if (block.type === 'paragraph') {
    const inline = serializeNodesInlinePreservingSpace(frag);
    return {
      blockIdx,
      hasSurvivingContent: true,
      survivingMarkdown: inline,
      survivingInline: inline,
      survivingBlockPrefix: '',
      mergeable: true,
      survivingPrefixTextLen: rawText.length,
    };
  }

  if (block.type === 'blockquote') {
    const alertEl = blockEl.querySelector('.spec-alert') as HTMLElement | null;
    const inline = serializeNodesInlinePreservingSpace(frag);
    if (alertEl) {
      const titleEl = alertEl.querySelector('.spec-alert-title');
      const kind = (alertEl.getAttribute('data-alert-kind') || titleEl?.textContent || 'NOTE')
        .trim()
        .toUpperCase();
      const style = alertEl.getAttribute('data-alert-style') === 'inline' ? 'inline' : 'gh';
      const bodyLines = inline.split('\n');
      const md =
        style === 'inline'
          ? [`> ${kind}<br>${bodyLines[0] ?? ''}`, ...bodyLines.slice(1).map((l) => `> ${l}`)].join('\n')
          : [`> [!${kind}]`, ...bodyLines.map((l) => `> ${l}`)].join('\n');
      return {
        blockIdx,
        hasSurvivingContent: true,
        survivingMarkdown: md,
        mergeable: false,
        survivingPrefixTextLen: rawText.length,
      };
    }
    const md = inline
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n');
    return {
      blockIdx,
      hasSurvivingContent: true,
      survivingMarkdown: md,
      survivingInline: inline,
      survivingBlockPrefix: '> ',
      mergeable: true,
      survivingPrefixTextLen: rawText.length,
    };
  }

  if (block.type === 'list') {
    if (side === 'start') {
      pruneEmptyEdgeListItems(frag, 'start');
      const lastLi = getLastLeafListItem(frag);
      const lastInline = lastLi ? extractListItemInlineText(lastLi) : '';
      const trailingSpace = lastInline.match(/[ \t]+$/)?.[0] ? ' ' : '';
      const wrap = doc.createElement('div');
      wrap.appendChild(frag);
      let listMd = htmlToMarkdown(wrap, 'list');
      if (trailingSpace && listMd && !/[ \t]$/.test(listMd)) {
        listMd += trailingSpace;
      }
      const visibleLen = (wrap.textContent ?? '').length;
      return {
        blockIdx,
        hasSurvivingContent: listMd.trim().length > 0,
        survivingMarkdown: listMd,
        mergeable: true,
        survivingPrefixTextLen: visibleLen,
      };
    }

    const endList = extractSurvivingListEnd(frag, doc);
    return {
      blockIdx,
      hasSurvivingContent: endList.survivingMarkdown.trim().length > 0,
      survivingMarkdown: endList.survivingMarkdown,
      survivingInline: endList.survivingInline,
      survivingBlockPrefix: endList.survivingBlockPrefix,
      extraListMarkdown: endList.extraListMarkdown || undefined,
      mergeable: true,
    };
  }

  return {
    blockIdx,
    hasSurvivingContent: false,
    survivingMarkdown: '',
    mergeable: false,
  };
}

function getIntersectingTextSlices(
  contentRoot: HTMLElement,
  range: Range,
  skipSelector?: string
): Array<{ nodeIdx: number; startOffset: number; endOffset: number; node: Text }> {
  const doc = contentRoot.ownerDocument;
  const fullRange = doc.createRange();
  fullRange.selectNodeContents(contentRoot);
  if (
    range.compareBoundaryPoints(END_TO_START, fullRange) >= 0 ||
    range.compareBoundaryPoints(START_TO_END, fullRange) <= 0
  ) {
    return [];
  }

  const allText = collectVisibleTextNodes(contentRoot, skipSelector);
  const out: Array<{ nodeIdx: number; startOffset: number; endOffset: number; node: Text }> = [];

  allText.forEach((node, nodeIdx) => {
    if (node.data.length === 0) return;
    if (node.parentElement?.closest('input[type="checkbox"]')) return;
    const nodeRange = doc.createRange();
    nodeRange.selectNodeContents(node);
    if (range.compareBoundaryPoints(END_TO_START, nodeRange) >= 0) return;
    if (range.compareBoundaryPoints(START_TO_END, nodeRange) <= 0) return;

    const startOffset =
      range.compareBoundaryPoints(START_TO_START, nodeRange) <= 0 ? 0 : range.startOffset;
    const endOffset =
      range.compareBoundaryPoints(END_TO_END, nodeRange) >= 0 ? node.data.length : range.endOffset;
    if (endOffset > startOffset) {
      out.push({ nodeIdx, startOffset, endOffset, node });
    }
  });

  return out;
}

function findClosestAncestorTag(node: Node, tags: string[], boundary: HTMLElement): HTMLElement | null {
  const tagSet = new Set(tags);
  let cur: Node | null = node.parentNode;
  while (cur && cur !== boundary) {
    if (cur.nodeType === 1 && tagSet.has((cur as HTMLElement).tagName.toLowerCase())) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

const FORMAT_SKIP_SELECTOR = 'pre, table';

/**
 * Detects active inline formatting across all rich-text slices in `range`.
 */
export function detectCrossBlockFormats(
  slices: SelectedBlockSlice[],
  range: Range
): ActiveInlineFormats {
  const textEntries: Array<{ node: Text; root: HTMLElement }> = [];
  for (const slice of slices) {
    if (!isRichTextBlockType(slice.block.type)) continue;
    const root = getEditableContentRoot(slice.blockEl, slice.block.type);
    if (!root) continue;
    for (const t of getIntersectingTextSlices(root, range, FORMAT_SKIP_SELECTOR)) {
      if (t.node.data.slice(t.startOffset, t.endOffset).trim().length === 0) continue;
      textEntries.push({ node: t.node, root });
    }
  }
  if (textEntries.length === 0) return {};
  return {
    bold: textEntries.every((e) => Boolean(findClosestAncestorTag(e.node, FORMAT_TAG_MAP.bold.aliases, e.root))),
    italic: textEntries.every((e) => Boolean(findClosestAncestorTag(e.node, FORMAT_TAG_MAP.italic.aliases, e.root))),
    underline: textEntries.every((e) => Boolean(findClosestAncestorTag(e.node, FORMAT_TAG_MAP.underline.aliases, e.root))),
    strikethrough: textEntries.every((e) => Boolean(findClosestAncestorTag(e.node, FORMAT_TAG_MAP.strikethrough.aliases, e.root))),
    code: textEntries.every((e) => Boolean(findClosestAncestorTag(e.node, FORMAT_TAG_MAP.code.aliases, e.root))),
  };
}

function unwrapTagAroundTextNode(textNode: Text, tagAliases: string[], boundary: HTMLElement): void {
  let ancestor = findClosestAncestorTag(textNode, tagAliases, boundary);
  while (ancestor && ancestor.parentNode) {
    const doc = boundary.ownerDocument;
    const beforeRange = doc.createRange();
    beforeRange.setStart(ancestor, 0);
    beforeRange.setEndBefore(textNode);
    const beforeFrag = beforeRange.extractContents();

    const afterRange = doc.createRange();
    afterRange.setStartAfter(textNode);
    afterRange.setEnd(ancestor, ancestor.childNodes.length);
    const afterFrag = afterRange.extractContents();

    const parent = ancestor.parentNode;
    const tagName = ancestor.tagName.toLowerCase();

    if ((beforeFrag.textContent ?? '').length > 0 || beforeFrag.querySelector('img')) {
      const beforeEl = doc.createElement(tagName);
      beforeEl.appendChild(beforeFrag);
      parent.insertBefore(beforeEl, ancestor);
    }

    // Move remaining contents of ancestor (the target textNode and any intermediate wrappers) out
    while (ancestor.firstChild) {
      parent.insertBefore(ancestor.firstChild, ancestor);
    }

    if ((afterFrag.textContent ?? '').length > 0 || afterFrag.querySelector('img')) {
      const afterEl = doc.createElement(tagName);
      afterEl.appendChild(afterFrag);
      parent.insertBefore(afterEl, ancestor);
    }

    parent.removeChild(ancestor);
    ancestor = findClosestAncestorTag(textNode, tagAliases, boundary);
  }
}

function mergeAdjacentInlineElements(root: HTMLElement, aliases: string[]): void {
  const tagSet = new Set(aliases);
  const walk = (parent: Node) => {
    const children = Array.from(parent.childNodes);
    for (let i = 0; i < children.length; i++) {
      const cur = children[i];
      if (cur.nodeType === 1) walk(cur);
    }
    let idx = 0;
    while (idx < parent.childNodes.length - 1) {
      const a = parent.childNodes[idx];
      const b = parent.childNodes[idx + 1];
      if (
        a.nodeType === 1 &&
        b.nodeType === 1 &&
        tagSet.has((a as HTMLElement).tagName.toLowerCase()) &&
        tagSet.has((b as HTMLElement).tagName.toLowerCase())
      ) {
        while (b.firstChild) a.appendChild(b.firstChild);
        parent.removeChild(b);
        continue;
      }
      idx++;
    }
  };
  walk(root);
}

/**
 * Applies an inline formatting toggle (`bold`, `italic`, `underline`, `strikethrough`, `code`)
 * or `'clear'` formatting across all rich-text blocks intersected by `range`, returning
 * per-block Markdown replacements without altering the live DOM.
 */
export function buildFormattedBlockEdits(
  slices: SelectedBlockSlice[],
  range: Range,
  command: InlineFormatCommand | 'clear'
): Array<{ startLine: number; endLine: number; replacement: string }> {
  if (command === 'link' || command === 'ul' || command === 'ol') return [];

  const sliceData: Array<{
    slice: SelectedBlockSlice;
    root: HTMLElement;
    textRanges: Array<{ nodeIdx: number; startOffset: number; endOffset: number; node: Text }>;
  }> = [];

  for (const slice of slices) {
    if (!isRichTextBlockType(slice.block.type)) continue;
    const root = getEditableContentRoot(slice.blockEl, slice.block.type);
    if (!root) continue;
    const textRanges = getIntersectingTextSlices(root, range, FORMAT_SKIP_SELECTOR);
    if (textRanges.length > 0) {
      sliceData.push({ slice, root, textRanges });
    }
  }
  if (sliceData.length === 0) return [];

  const isClear = command === 'clear';
  const tagCfg = isClear ? null : FORMAT_TAG_MAP[command];
  let shouldUnwrap = isClear;
  if (!isClear && tagCfg) {
    const nonWsNodes = sliceData.flatMap((d) =>
      d.textRanges
        .filter((tr) => tr.node.data.slice(tr.startOffset, tr.endOffset).trim().length > 0)
        .map((tr) => ({ node: tr.node, root: d.root }))
    );
    shouldUnwrap =
      nonWsNodes.length > 0 &&
      nonWsNodes.every((n) => Boolean(findClosestAncestorTag(n.node, tagCfg.aliases, n.root)));
  }

  const edits: Array<{ startLine: number; endLine: number; replacement: string }> = [];

  for (const item of sliceData) {
    const cloneBlock = item.slice.blockEl.cloneNode(true) as HTMLElement;
    stripUiChrome(cloneBlock);
    const cloneRoot = getEditableContentRoot(cloneBlock, item.slice.block.type);
    if (!cloneRoot) continue;

    const cloneTextNodes = collectVisibleTextNodes(cloneRoot, FORMAT_SKIP_SELECTOR);
    const doc = cloneRoot.ownerDocument;

    // Iterate from last node to first so splitText() never shifts earlier indices.
    for (let i = item.textRanges.length - 1; i >= 0; i--) {
      const tr = item.textRanges[i];
      let target = cloneTextNodes[tr.nodeIdx];
      if (!target) continue;
      if (tr.endOffset < target.data.length) {
        target.splitText(tr.endOffset);
      }
      if (tr.startOffset > 0) {
        target = target.splitText(tr.startOffset);
      }
      if (!target.data) continue;

      if (isClear) {
        unwrapTagAroundTextNode(target, CLEARABLE_TAGS, cloneRoot);
      } else if (tagCfg) {
        if (shouldUnwrap) {
          unwrapTagAroundTextNode(target, tagCfg.aliases, cloneRoot);
        } else if (!findClosestAncestorTag(target, tagCfg.aliases, cloneRoot)) {
          const wrapper = doc.createElement(tagCfg.primary);
          target.parentNode?.insertBefore(wrapper, target);
          wrapper.appendChild(target);
        }
      }
    }

    if (tagCfg) {
      mergeAdjacentInlineElements(cloneRoot, tagCfg.aliases);
    }

    const nextMd = htmlToMarkdown(cloneBlock, item.slice.block.type);
    if (nextMd !== item.slice.block.raw) {
      edits.push({
        startLine: item.slice.block.startLine,
        endLine: item.slice.block.endLine,
        replacement: nextMd,
      });
    }
  }

  return edits;
}
