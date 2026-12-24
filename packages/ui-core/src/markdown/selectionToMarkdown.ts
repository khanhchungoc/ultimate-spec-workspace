import type { SpecBlock } from './parser.ts';
import { htmlToMarkdown, inlineNodeToMarkdown } from './richSerializer.ts';
import { UI_CHROME_SELECTOR, type SelectedBlockSlice } from '../ui/crossBlockSelection.ts';

const START_TO_START = 0;
const START_TO_END = 1;
const END_TO_END = 2;
const END_TO_START = 3;

const INLINE_FORMAT_TAGS = new Set([
  'strong',
  'b',
  'em',
  'i',
  'u',
  'code',
  'del',
  's',
  'strike',
  'a',
]);

function stripUiChrome(root: DocumentFragment | HTMLElement): void {
  const els = Array.from(root.querySelectorAll(UI_CHROME_SELECTOR));
  for (const el of els) el.remove();
}

function getTagName(node: Node | null): string {
  return node && node.nodeType === 1 ? (node as HTMLElement).tagName.toLowerCase() : '';
}

function closestElement(node: Node | null, selector: string, boundary: HTMLElement): HTMLElement | null {
  let cur: Node | null = node?.nodeType === 1 ? node : node?.parentNode ?? null;
  while (cur) {
    if (cur.nodeType === 1) {
      const el = cur as HTMLElement;
      if (el.matches?.(selector)) return el;
    }
    if (cur === boundary) break;
    cur = cur.parentNode;
  }
  return null;
}

function clampRangeToNode(range: Range, root: HTMLElement): Range | null {
  const doc = root.ownerDocument;
  const fullRange = doc.createRange();
  fullRange.selectNodeContents(root);

  try {
    if (range.compareBoundaryPoints(END_TO_START, fullRange) >= 0) return null;
    if (range.compareBoundaryPoints(START_TO_END, fullRange) <= 0) return null;
  } catch {
    return null;
  }

  const clamped = doc.createRange();
  try {
    if (range.compareBoundaryPoints(START_TO_START, fullRange) <= 0) {
      clamped.setStart(fullRange.startContainer, fullRange.startOffset);
    } else {
      clamped.setStart(range.startContainer, range.startOffset);
    }
    if (range.compareBoundaryPoints(END_TO_END, fullRange) >= 0) {
      clamped.setEnd(fullRange.endContainer, fullRange.endOffset);
    } else {
      clamped.setEnd(range.endContainer, range.endOffset);
    }
  } catch {
    return null;
  }

  if (clamped.collapsed) return null;
  return clamped;
}

/**
 * Wraps a cloned DOM fragment in any ancestor inline formatting elements
 * (`<strong>`, `<em>`, `<code>`, `<del>`, `<a>`, etc.) between
 * `commonAncestorContainer` and `stopRoot` (exclusive), so partial selections
 * inside formatted spans preserve their Markdown syntax.
 */
function wrapWithInlineAncestors(
  frag: DocumentFragment,
  commonAncestor: Node,
  stopRoot: HTMLElement,
  doc: Document
): DocumentFragment {
  const hasContent = (frag.textContent ?? '').length > 0 || Boolean(frag.querySelector('img'));
  if (!hasContent) return frag;

  const ancestors: HTMLElement[] = [];
  let cur: Node | null = commonAncestor.nodeType === 1 ? commonAncestor : commonAncestor.parentNode;
  while (cur && cur !== stopRoot) {
    if (cur.nodeType === 1) {
      const el = cur as HTMLElement;
      if (INLINE_FORMAT_TAGS.has(el.tagName.toLowerCase())) {
        ancestors.push(el);
      }
    }
    cur = cur.parentNode;
  }

  if (ancestors.length === 0) return frag;

  let current: Node = frag;
  for (const anc of ancestors) {
    const wrapper = anc.cloneNode(false) as HTMLElement;
    wrapper.appendChild(current);
    current = wrapper;
  }

  const out = doc.createDocumentFragment();
  out.appendChild(current);
  return out;
}

function serializeFragmentInline(frag: DocumentFragment, inTable = false): string {
  return Array.from(frag.childNodes)
    .map((child) => inlineNodeToMarkdown(child, inTable))
    .join('');
}

function getVisibleTrimmedText(root: HTMLElement): string {
  const clone = root.cloneNode(true) as HTMLElement;
  stripUiChrome(clone);
  return (clone.textContent ?? '').trim();
}

function isFullSelection(contentRoot: HTMLElement, frag: DocumentFragment): boolean {
  const fullText = getVisibleTrimmedText(contentRoot);
  const selectedText = (frag.textContent ?? '').trim();
  if (fullText.length > 0) {
    return selectedText === fullText;
  }
  const fullImgs = contentRoot.querySelectorAll('img').length;
  const selImgs = frag.querySelectorAll('img').length;
  return fullImgs > 0 && selImgs === fullImgs;
}

function findDirectCheckbox(node: Node): HTMLInputElement | null {
  for (const child of Array.from(node.childNodes ?? [])) {
    if (child.nodeType !== 1) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') continue;
    if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') {
      return el as HTMLInputElement;
    }
    const nested = findDirectCheckbox(el);
    if (nested) return nested;
  }
  return null;
}

function getListItemOwnText(li: HTMLElement): string {
  const clone = li.cloneNode(true) as HTMLElement;
  stripUiChrome(clone);
  for (const nested of Array.from(clone.querySelectorAll('ul, ol'))) {
    nested.remove();
  }
  return (clone.textContent ?? '').trim();
}

function getListItemPrefix(li: HTMLElement): string {
  const parentList = li.parentElement;
  const isOrdered = parentList ? parentList.tagName.toLowerCase() === 'ol' : false;
  const checkbox = findDirectCheckbox(li);
  const listBullet = parentList?.getAttribute('data-bullet');
  const itemBullet = li.getAttribute('data-bullet');
  const rawBullet = itemBullet || listBullet || '-';
  const bullet = rawBullet === '*' || rawBullet === '+' || rawBullet === '-' ? rawBullet : '-';

  if (checkbox) {
    return `${bullet} [${checkbox.checked ? 'x' : ' '}] `;
  }
  if (isOrdered && parentList) {
    const delimiter = parentList.getAttribute('data-delimiter') === ')' ? ')' : '.';
    const startAttr = Number(parentList.getAttribute('start'));
    const startNum = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;
    const siblings = Array.from(parentList.children).filter((c) => c.tagName.toLowerCase() === 'li');
    const idx = Math.max(0, siblings.indexOf(li));
    return `${startNum + idx}${delimiter} `;
  }
  return `${bullet} `;
}

function pruneEmptyEdgeListItems(root: ParentNode): void {
  const lists = Array.from(root.querySelectorAll('ul, ol')) as HTMLElement[];
  for (const listEl of lists) {
    const items = Array.from(listEl.children).filter((c) => c.tagName.toLowerCase() === 'li') as HTMLElement[];
    if (items.length === 0) continue;

    // Remove empty leading/trailing <li> nodes that carry neither text nor nested lists/images
    for (const edge of [items[0], items[items.length - 1]]) {
      if (!edge || !edge.parentNode) continue;
      const hasText = (edge.textContent ?? '').trim().length > 0;
      const hasNested = Boolean(edge.querySelector('ul, ol, img'));
      if (!hasText && !hasNested) {
        edge.remove();
      }
    }
  }

  // If the first <li> in a list has no own text/image and only wraps a nested list,
  // promote the nested list directly so we don't emit a phantom empty bullet.
  for (const listEl of Array.from(root.querySelectorAll('ul, ol')) as HTMLElement[]) {
    const firstLi = Array.from(listEl.children).find((c) => c.tagName.toLowerCase() === 'li') as HTMLElement | undefined;
    if (!firstLi) continue;
    const ownText = getListItemOwnText(firstLi);
    const hasOwnImg = Array.from(firstLi.childNodes).some(
      (c) => c.nodeType === 1 && !/^(ul|ol)$/i.test((c as HTMLElement).tagName) && Boolean((c as HTMLElement).matches?.('img') || (c as HTMLElement).querySelector?.('img'))
    );
    const nestedLists = Array.from(firstLi.children).filter((c) => /^(ul|ol)$/i.test(c.tagName));
    if (!ownText && !hasOwnImg && nestedLists.length > 0) {
      for (const nl of nestedLists) {
        listEl.insertBefore(nl, firstLi);
      }
      firstLi.remove();
    }
  }

  for (const listEl of Array.from(root.querySelectorAll('ul, ol')) as HTMLElement[]) {
    if (listEl.querySelectorAll('li').length === 0) {
      listEl.remove();
    }
  }
}

function extractListMarkdown(blockEl: HTMLElement, range: Range): string {
  const clamped = clampRangeToNode(range, blockEl);
  if (!clamped) return '';

  const doc = blockEl.ownerDocument;
  const startLi = closestElement(clamped.startContainer, 'li', blockEl);
  const endLi = closestElement(clamped.endContainer, 'li', blockEl);

  const rawFrag = clamped.cloneContents();
  stripUiChrome(rawFrag);

  // Single <li> without nested list in the selected fragment
  if (startLi && startLi === endLi && !rawFrag.querySelector('ul, ol')) {
    const wrapped = wrapWithInlineAncestors(rawFrag, clamped.commonAncestorContainer, startLi, doc);
    const inlineMd = serializeFragmentInline(wrapped, false);
    const ownText = getListItemOwnText(startLi);
    const selText = (wrapped.textContent ?? '').trim();

    if (ownText.length > 0 && selText === ownText) {
      return `${getListItemPrefix(startLi)}${inlineMd.trim()}`;
    }
    return inlineMd;
  }

  // Multi-item or nested list selection
  const wrap = doc.createElement('div');
  const common = clamped.commonAncestorContainer;
  const commonTag = getTagName(common);

  let contentNode: Node = rawFrag;
  if (commonTag === 'li') {
    const liEl = common as HTMLElement;
    const liClone = liEl.cloneNode(false) as HTMLElement;
    liClone.appendChild(contentNode);
    const parentList = liEl.parentElement;
    if (parentList && /^(ul|ol)$/i.test(parentList.tagName)) {
      const listClone = parentList.cloneNode(false) as HTMLElement;
      if (parentList.tagName.toLowerCase() === 'ol') {
        const startAttr = Number(parentList.getAttribute('start'));
        const startNum = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;
        const siblings = Array.from(parentList.children).filter((c) => c.tagName.toLowerCase() === 'li');
        const idx = Math.max(0, siblings.indexOf(liEl));
        listClone.setAttribute('start', String(startNum + idx));
      }
      listClone.appendChild(liClone);
      contentNode = listClone;
    } else {
      contentNode = liClone;
    }
  } else if (commonTag === 'ul' || commonTag === 'ol') {
    const listEl = common as HTMLElement;
    const listClone = listEl.cloneNode(false) as HTMLElement;
    if (commonTag === 'ol' && startLi) {
      // Find the direct <li> child of listEl that contains startLi
      let topStartLi: HTMLElement | null = startLi;
      while (topStartLi && topStartLi.parentElement !== listEl) {
        topStartLi = topStartLi.parentElement?.closest?.('li') ?? null;
      }
      if (topStartLi) {
        const startAttr = Number(listEl.getAttribute('start'));
        const startNum = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;
        const siblings = Array.from(listEl.children).filter((c) => c.tagName.toLowerCase() === 'li');
        const idx = Math.max(0, siblings.indexOf(topStartLi));
        listClone.setAttribute('start', String(startNum + idx));
      }
    }
    listClone.appendChild(contentNode);
    contentNode = listClone;
  }

  wrap.appendChild(contentNode);

  // If the selection started after the checkbox inside a task item, preserve its checkbox state
  if (startLi) {
    const origCheckbox = findDirectCheckbox(startLi);
    const firstClonedLi = wrap.querySelector('li') as HTMLElement | null;
    if (origCheckbox && firstClonedLi && !findDirectCheckbox(firstClonedLi) && getListItemOwnText(firstClonedLi).length > 0) {
      const cbClone = origCheckbox.cloneNode(false) as HTMLInputElement;
      cbClone.checked = origCheckbox.checked;
      firstClonedLi.insertBefore(cbClone, firstClonedLi.firstChild);
    }
  }

  pruneEmptyEdgeListItems(wrap);
  return htmlToMarkdown(wrap, 'list');
}

function escapeTableCell(cell: string): string {
  return cell.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').trim();
}

function doesRangeIntersectCell(range: Range, cell: HTMLElement): boolean {
  const doc = cell.ownerDocument;
  const cellRange = doc.createRange();
  cellRange.selectNode(cell);
  try {
    if (range.compareBoundaryPoints(END_TO_START, cellRange) >= 0) return false;
    if (range.compareBoundaryPoints(START_TO_END, cellRange) <= 0) return false;
    return true;
  } catch {
    return false;
  }
}

function serializeSelectedCell(cell: HTMLElement, range: Range, isEdgeCell: boolean): string | null {
  const doc = cell.ownerDocument;
  const clamped = clampRangeToNode(range, cell);
  if (!clamped) {
    // Empty intermediate cell inside a multi-cell selection should remain as an empty cell
    if (!isEdgeCell && (cell.textContent ?? '').trim().length === 0) {
      return '';
    }
    return null;
  }
  const frag = clamped.cloneContents();
  stripUiChrome(frag);
  const wrapped = wrapWithInlineAncestors(frag, clamped.commonAncestorContainer, cell, doc);
  return serializeFragmentInline(wrapped, true);
}

function extractTableMarkdown(blockEl: HTMLElement, block: SpecBlock, range: Range): string {
  const tableEl =
    getTagName(blockEl) === 'table'
      ? blockEl
      : (blockEl.querySelector('table') as HTMLElement | null);
  if (!tableEl) return block.raw;

  const clamped = clampRangeToNode(range, tableEl);
  if (!clamped) return '';

  const startCell = closestElement(clamped.startContainer, 'td, th', tableEl);
  const endCell = closestElement(clamped.endContainer, 'td, th', tableEl);

  // Single cell selection: return inline Markdown of the selected slice inside that cell
  if (startCell && startCell === endCell) {
    const res = serializeSelectedCell(startCell, clamped, true);
    return res ?? '';
  }

  // Multi-cell / multi-row selection: serialize as a GFM pipe table
  const rows = Array.from(tableEl.querySelectorAll('tr')) as HTMLElement[];
  const selectedRowMaps: Array<Map<number, string>> = [];
  let minCol = Infinity;
  let maxCol = -1;

  for (const tr of rows) {
    const cells = Array.from(tr.children).filter((c) => {
      const t = c.tagName.toLowerCase();
      return t === 'th' || t === 'td';
    }) as HTMLElement[];

    const rowMap = new Map<number, string>();
    for (let colIdx = 0; colIdx < cells.length; colIdx++) {
      const cell = cells[colIdx];
      if (!doesRangeIntersectCell(clamped, cell)) continue;
      const isEdge = cell === startCell || cell === endCell;
      const val = serializeSelectedCell(cell, clamped, isEdge);
      if (val !== null) {
        rowMap.set(colIdx, escapeTableCell(val));
        if (colIdx < minCol) minCol = colIdx;
        if (colIdx > maxCol) maxCol = colIdx;
      }
    }

    if (rowMap.size > 0) {
      selectedRowMaps.push(rowMap);
    }
  }

  if (selectedRowMaps.length === 0 || maxCol < minCol) return '';

  const colCount = maxCol - minCol + 1;
  const formatRow = (rowMap: Map<number, string>) =>
    `| ${Array.from({ length: colCount }, (_, i) => rowMap.get(minCol + i) ?? '').join(' | ')} |`;

  const headerLine = formatRow(selectedRowMaps[0]);
  const sepLine = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const bodyLines = selectedRowMaps.slice(1).map(formatRow);

  return [headerLine, sepLine, ...bodyLines].join('\n');
}

function getHeadingRoot(blockEl: HTMLElement): HTMLElement {
  if (/^h[1-6]$/.test(getTagName(blockEl))) return blockEl;
  return (blockEl.querySelector('h1, h2, h3, h4, h5, h6') as HTMLElement | null) ?? blockEl;
}

function getParagraphRoot(blockEl: HTMLElement): HTMLElement {
  if (getTagName(blockEl) === 'p') return blockEl;
  return (blockEl.querySelector('p') as HTMLElement | null) ?? blockEl;
}

function getBlockquoteRoot(blockEl: HTMLElement): { root: HTMLElement; isAlert: boolean } {
  const alertEl = blockEl.classList?.contains('spec-alert')
    ? blockEl
    : (blockEl.querySelector('.spec-alert') as HTMLElement | null);
  if (alertEl) {
    const body =
      (alertEl.querySelector('.spec-alert-body') as HTMLElement | null) ??
      (alertEl.querySelector('div:not(.spec-alert-title)') as HTMLElement | null) ??
      alertEl;
    return { root: body, isAlert: true };
  }
  const quoteEl =
    getTagName(blockEl) === 'blockquote'
      ? blockEl
      : (blockEl.querySelector('blockquote') as HTMLElement | null) ?? blockEl;
  return { root: quoteEl, isAlert: false };
}

function getCodeRoot(blockEl: HTMLElement): HTMLElement {
  if (getTagName(blockEl) === 'code') return blockEl;
  return (
    (blockEl.querySelector('pre.spec-code code') as HTMLElement | null) ??
    (blockEl.querySelector('pre code') as HTMLElement | null) ??
    (blockEl.querySelector('code') as HTMLElement | null) ??
    blockEl
  );
}

/**
 * Extracts Markdown text with Markdown syntax for a DOM Range inside a single block
 * (used for Copy / Cut inside `blockEditor.ts` and single-block read-mode selections).
 */
export function extractRangeMarkdownInBlock(
  blockEl: HTMLElement,
  block: SpecBlock,
  range: Range
): string {
  const doc = blockEl.ownerDocument;

  switch (block.type) {
    case 'diagram':
    case 'htmlDiagram':
    case 'thematicBreak':
    case 'frontmatter':
    case 'htmlComment':
      return block.raw;

    case 'paragraph': {
      if (blockEl.querySelector('figure.spec-image-figure')) {
        return block.raw;
      }
      const root = getParagraphRoot(blockEl);
      const clamped = clampRangeToNode(range, root);
      if (!clamped) return '';
      const frag = clamped.cloneContents();
      stripUiChrome(frag);
      const wrapped = wrapWithInlineAncestors(frag, clamped.commonAncestorContainer, root, doc);
      return serializeFragmentInline(wrapped, false);
    }

    case 'heading': {
      const root = getHeadingRoot(blockEl);
      const clamped = clampRangeToNode(range, root);
      if (!clamped) return '';
      const frag = clamped.cloneContents();
      stripUiChrome(frag);
      const wrapped = wrapWithInlineAncestors(frag, clamped.commonAncestorContainer, root, doc);
      const inlineMd = serializeFragmentInline(wrapped, false);

      if (isFullSelection(root, wrapped)) {
        const tagMatch = getTagName(root).match(/^h([1-6])$/);
        const depth = tagMatch ? Number(tagMatch[1]) : Math.min(6, Math.max(1, block.depth ?? 1));
        return `${'#'.repeat(depth)} ${inlineMd.trim()}`;
      }
      return inlineMd;
    }

    case 'blockquote': {
      const { root } = getBlockquoteRoot(blockEl);
      const clamped = clampRangeToNode(range, root);
      if (!clamped) return '';
      const frag = clamped.cloneContents();
      stripUiChrome(frag);
      const wrapped = wrapWithInlineAncestors(frag, clamped.commonAncestorContainer, root, doc);

      if (isFullSelection(root, wrapped)) {
        const isEditing =
          blockEl.getAttribute?.('contenteditable') === 'true' ||
          root.getAttribute?.('contenteditable') === 'true';
        if (!isEditing && block.raw) {
          return block.raw;
        }
        return htmlToMarkdown(blockEl, 'blockquote');
      }

      const inlineMd = serializeFragmentInline(wrapped, false);
      if (inlineMd.includes('\n')) {
        return inlineMd
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n');
      }
      return inlineMd;
    }

    case 'list':
      return extractListMarkdown(blockEl, range);

    case 'table':
      return extractTableMarkdown(blockEl, block, range);

    case 'code': {
      const preCode =
        (blockEl.querySelector('pre.spec-code code') as HTMLElement | null) ??
        (blockEl.querySelector('pre code') as HTMLElement | null);
      if (!preCode) {
        const tableEl = blockEl.querySelector('table') as HTMLElement | null;
        if (tableEl) {
          const clamped = clampRangeToNode(range, tableEl);
          if (!clamped) return '';
          const frag = clamped.cloneContents();
          stripUiChrome(frag);
          const fullText = getVisibleTrimmedText(tableEl);
          if (fullText.length > 0 && (frag.textContent ?? '').trim() === fullText && block.raw) {
            return block.raw;
          }
          return extractTableMarkdown(blockEl, block, range);
        }
      }

      const root = getCodeRoot(blockEl);
      const clamped = clampRangeToNode(range, root);
      if (!clamped) return '';
      const frag = clamped.cloneContents();
      stripUiChrome(frag);
      const selectedText = frag.textContent ?? '';
      const fullText = getVisibleTrimmedText(root);
      if (fullText.length > 0 && selectedText.trim() === fullText) {
        return block.raw || `\`\`\`${block.lang ?? ''}\n${selectedText}\n\`\`\``;
      }
      return selectedText;
    }

    case 'tagged': {
      // Text from one paragraph, list item or cell is copied as is; a wider selection copies the source.
      const common = range.commonAncestorContainer;
      const el = common.nodeType === 1 ? (common as HTMLElement) : common.parentElement;
      const piece = el?.closest('p, li, pre, td, th, h1, h2, h3, h4, h5, h6');
      return piece && blockEl.contains(piece) ? range.toString() : block.raw;
    }

    default:
      return block.raw;
  }
}

function buildEdgeSubRange(
  range: Range,
  blockEl: HTMLElement,
  edge: 'first' | 'last'
): Range {
  const doc = blockEl.ownerDocument;
  const blockRange = doc.createRange();
  blockRange.selectNodeContents(blockEl);

  const sub = doc.createRange();
  if (edge === 'first') {
    try {
      if (range.compareBoundaryPoints(START_TO_START, blockRange) <= 0) {
        sub.setStart(blockRange.startContainer, blockRange.startOffset);
      } else {
        sub.setStart(range.startContainer, range.startOffset);
      }
    } catch {
      sub.setStart(blockRange.startContainer, blockRange.startOffset);
    }
    sub.setEnd(blockRange.endContainer, blockRange.endOffset);
  } else {
    sub.setStart(blockRange.startContainer, blockRange.startOffset);
    try {
      if (range.compareBoundaryPoints(END_TO_END, blockRange) >= 0) {
        sub.setEnd(blockRange.endContainer, blockRange.endOffset);
      } else {
        sub.setEnd(range.endContainer, range.endOffset);
      }
    } catch {
      sub.setEnd(blockRange.endContainer, blockRange.endOffset);
    }
  }
  return sub;
}

export interface ExtractSelectionOptions {
  allBlocks?: SpecBlock[];
  includeHidden?: boolean;
}

/**
 * Extracts Markdown text with Markdown syntax for a DOM Range spanning one or more
 * `.sb-block` slices in the Markdown viewer (used for Copy / Cut in `app.ts`).
 */
export function extractSelectionMarkdown(
  docText: string,
  slices: SelectedBlockSlice[],
  range: Range,
  options?: ExtractSelectionOptions | SpecBlock[]
): string {
  if (slices.length === 0) return '';
  if (slices.length === 1) {
    return extractRangeMarkdownInBlock(slices[0].blockEl, slices[0].block, range);
  }

  const allBlocks = Array.isArray(options) ? options : options?.allBlocks;
  const includeHidden = Array.isArray(options)
    ? true
    : Boolean(options?.includeHidden || options?.allBlocks);
  const docLines = includeHidden && !allBlocks && docText ? docText.split(/\r?\n/) : null;

  const parts: string[] = [];

  const pushHiddenGap = (prev: SelectedBlockSlice, next: SelectedBlockSlice) => {
    if (!includeHidden || next.blockIdx <= prev.blockIdx + 1) return;
    if (allBlocks) {
      for (let k = prev.blockIdx + 1; k < next.blockIdx; k++) {
        const hiddenRaw = allBlocks[k]?.raw;
        if (hiddenRaw && hiddenRaw.trim().length > 0) {
          parts.push(hiddenRaw);
        }
      }
      return;
    }
    if (docLines && prev.block.endLine < next.block.startLine - 1) {
      const gap = docLines.slice(prev.block.endLine, next.block.startLine - 1).join('\n').trim();
      if (gap.length > 0) {
        parts.push(gap);
      }
    }
  };

  const first = slices[0];
  const firstRange = buildEdgeSubRange(range, first.blockEl, 'first');
  const firstMd = extractRangeMarkdownInBlock(first.blockEl, first.block, firstRange);
  if (firstMd.trim().length > 0) {
    parts.push(firstMd);
  }

  for (let i = 1; i < slices.length - 1; i++) {
    pushHiddenGap(slices[i - 1], slices[i]);
    const raw = slices[i].block.raw;
    if (raw.trim().length > 0) {
      parts.push(raw);
    }
  }

  const last = slices[slices.length - 1];
  pushHiddenGap(slices[slices.length - 2], last);
  const lastRange = buildEdgeSubRange(range, last.blockEl, 'last');
  const lastMd = extractRangeMarkdownInBlock(last.blockEl, last.block, lastRange);
  if (lastMd.trim().length > 0) {
    parts.push(lastMd);
  }

  return parts.join('\n\n');
}
