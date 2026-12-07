export interface ActiveFormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  code: boolean;
  ul: boolean;
  ol: boolean;
}

function closestTag(node: Node | null, tags: string[], boundary: HTMLElement): HTMLElement | null {
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  let cur: Node | null = node;
  while (cur && cur !== boundary) {
    if (cur.nodeType === 1) {
      const el = cur as HTMLElement;
      if (tagSet.has(el.tagName.toLowerCase())) return el;
    }
    cur = cur.parentNode;
  }
  return null;
}

/**
 * Detects active inline and list formatting at the current selection.
 */
export function detectSelectionFormats(boundary?: HTMLElement | null): ActiveFormatState {
  const state: ActiveFormatState = {
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    code: false,
    ul: false,
    ol: false,
  };
  if (typeof document === 'undefined' || typeof window === 'undefined') return state;

  try {
    state.bold = Boolean(document.queryCommandState?.('bold'));
    state.italic = Boolean(document.queryCommandState?.('italic'));
    state.underline = Boolean(document.queryCommandState?.('underline'));
    state.strikethrough = Boolean(document.queryCommandState?.('strikeThrough'));
    state.ul = Boolean(document.queryCommandState?.('insertUnorderedList'));
    state.ol = Boolean(document.queryCommandState?.('insertOrderedList'));
  } catch {
    // ignore in non-browser environments
  }

  const sel = window.getSelection?.();
  if (sel && sel.rangeCount > 0) {
    const anchor = sel.anchorNode;
    const root = boundary ?? document.body;
    if (anchor && root) {
      if (closestTag(anchor, ['code'], root)) state.code = true;
      const listEl = closestTag(anchor, ['ul', 'ol'], root);
      if (listEl) {
        const tag = listEl.tagName.toLowerCase();
        state.ul = tag === 'ul';
        state.ol = tag === 'ol';
      }
    }
  }

  return state;
}

/**
 * Finds the nearest ancestor `<li>` strictly inside `boundary`.
 */
export function findClosestListItem(node: Node | null, boundary: HTMLElement): HTMLElement | null {
  return closestTag(node, ['li'], boundary);
}

/**
 * Returns true when a list item has no text or inline media outside nested sublists and task checkboxes.
 */
export function isListItemEmpty(li: HTMLElement): boolean {
  const hasContent = (node: Node): boolean => {
    if (node.nodeType === 3) {
      const parentEl = node.parentElement;
      const inTaskRow = Boolean(parentEl?.classList?.contains('spec-task-row'));
      const txt = (node.textContent ?? '').replace(/[\u00a0\u200B-\u200D\uFEFF]/g, ' ').trim();
      if (inTaskRow && txt === '') return false;
      return txt.length > 0;
    }
    if (node.nodeType !== 1) return false;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol' || tag === 'br') return false;
    if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') return false;
    if (tag === 'img' || tag === 'hr') return true;
    for (const child of Array.from(el.childNodes)) {
      if (hasContent(child)) return true;
    }
    return false;
  };
  for (const child of Array.from(li.childNodes)) {
    if (hasContent(child)) return false;
  }
  return true;
}

/**
 * Splits a task-list `<li>` at `range`, inserting a new unchecked task item right after it.
 */
export function splitTaskListItem(
  li: HTMLElement,
  range: Range,
  sel?: Selection | null
): boolean {
  const row = li.querySelector(':scope > .spec-task-row') as HTMLElement | null;
  if (!row) return false;
  const textSpan = (row.querySelector('span:last-child') as HTMLElement | null) ?? row;
  const doc = li.ownerDocument;

  const afterRange = doc.createRange();
  afterRange.selectNodeContents(textSpan);
  if (textSpan.contains(range.startContainer)) {
    afterRange.setStart(range.startContainer, range.startOffset);
  } else {
    afterRange.collapse(false);
  }
  const trailingFrag = afterRange.extractContents();

  const newLi = doc.createElement('li');
  newLi.className = 'spec-task-item';
  const bullet = li.getAttribute('data-bullet');
  if (bullet) newLi.setAttribute('data-bullet', bullet);

  const newRow = doc.createElement('span');
  newRow.className = 'spec-task-row';
  const cb = doc.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'spec-task-check';
  const newSpan = doc.createElement('span');
  newSpan.appendChild(trailingFrag);
  if (!newSpan.textContent && !newSpan.querySelector('img, code, a, strong, em')) {
    newSpan.appendChild(doc.createElement('br'));
  }
  newRow.append(cb, doc.createTextNode(' '), newSpan);
  newLi.appendChild(newRow);
  li.after(newLi);

  const target = findFirstTextOrInlineAnchor(newSpan);
  restoreRangeBookmark(sel, doc, target.node, target.offset);
  return true;
}

function getPreviousElementSibling(el: HTMLElement): HTMLElement | null {
  let prev = el.previousSibling;
  while (prev) {
    if (prev.nodeType === 1) return prev as HTMLElement;
    prev = prev.previousSibling;
  }
  return null;
}

function getNextElementSiblings(el: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  let next = el.nextSibling;
  while (next) {
    if (next.nodeType === 1) out.push(next as HTMLElement);
    next = next.nextSibling;
  }
  return out;
}

function findFirstTextOrInlineAnchor(li: HTMLElement): { node: Node; offset: number } {
  const skipTaskInput = (n: Node): boolean =>
    n.nodeType === 1 &&
    (n as HTMLElement).tagName.toLowerCase() === 'input' &&
    (n as HTMLInputElement).type === 'checkbox';

  const walk = (node: Node): { node: Node; offset: number } | null => {
    if (node.nodeType === 3) {
      return { node, offset: 0 };
    }
    if (node.nodeType !== 1) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol' || skipTaskInput(el)) return null;
    for (const child of Array.from(el.childNodes)) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };

  return walk(li) ?? { node: li, offset: 0 };
}

function restoreRangeBookmark(
  sel: Selection | null | undefined,
  doc: Document,
  anchorNode: Node,
  anchorOffset: number
): void {
  if (!sel || typeof doc.createRange !== 'function') return;
  try {
    const r = doc.createRange();
    r.setStart(anchorNode, anchorOffset);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  } catch {
    // ignore invalid range in synthetic DOM tests
  }
}

/**
 * Checks whether a collapsed selection range is at the very start of `li`'s text content
 * (ignoring leading task checkboxes or empty spans).
 */
export function isCaretAtStartOfListItem(range: Range, li: HTMLElement): boolean {
  if (!range.collapsed) return false;
  const startNode = range.startContainer;
  const startOffset = range.startOffset;
  if (startNode !== li && !li.contains(startNode)) return false;

  // Walk nodes inside `li` in document order before `(startNode, startOffset)`.
  let reachedCaret = false;
  let hasContentBefore = false;

  const visit = (node: Node): void => {
    if (reachedCaret || hasContentBefore) return;
    if (node === startNode) {
      if (node.nodeType === 3) {
        const beforeText = (node.textContent ?? '').slice(0, startOffset);
        if (beforeText.length > 0) hasContentBefore = true;
      } else if (node.nodeType === 1) {
        const children = Array.from(node.childNodes);
        for (let i = 0; i < startOffset && i < children.length; i++) {
          visitAll(children[i]);
        }
      }
      reachedCaret = true;
      return;
    }

    if (node.nodeType === 3) {
      // Ignore single whitespace separator right after checkbox inside `.spec-task-row`
      const parentEl = node.parentElement;
      const inTaskRow = Boolean(parentEl?.classList?.contains('spec-task-row'));
      const txt = node.textContent ?? '';
      if (inTaskRow && /^\s*$/.test(txt)) return;
      if (txt.length > 0) hasContentBefore = true;
      return;
    }

    if (node.nodeType === 1) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') return;
      if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') return;
      if (tag === 'br' || tag === 'img') {
        hasContentBefore = true;
        return;
      }
      for (const child of Array.from(el.childNodes)) {
        visit(child);
        if (reachedCaret || hasContentBefore) return;
      }
    }
  };

  const visitAll = (node: Node): void => {
    if (hasContentBefore) return;
    if (node.nodeType === 3) {
      const parentEl = node.parentElement;
      const inTaskRow = Boolean(parentEl?.classList?.contains('spec-task-row'));
      const txt = node.textContent ?? '';
      if (inTaskRow && /^\s*$/.test(txt)) return;
      if (txt.length > 0) hasContentBefore = true;
      return;
    }
    if (node.nodeType === 1) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') return;
      if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') return;
      if (tag === 'br' || tag === 'img') {
        hasContentBefore = true;
        return;
      }
      for (const child of Array.from(el.childNodes)) {
        visitAll(child);
      }
    }
  };

  visit(li);
  return reachedCaret && !hasContentBefore;
}

/**
 * Indents a list item one level deeper under its preceding `<li>` sibling.
 * Returns true if the DOM changed.
 */
export function indentListItem(
  li: HTMLElement,
  boundary: HTMLElement,
  sel?: Selection | null
): boolean {
  const parentList = li.parentElement;
  if (!parentList || (parentList.tagName.toLowerCase() !== 'ul' && parentList.tagName.toLowerCase() !== 'ol')) {
    return false;
  }
  if (!boundary.contains(parentList) && boundary !== parentList) return false;

  const prevLi = getPreviousElementSibling(li);
  if (!prevLi || prevLi.tagName.toLowerCase() !== 'li') return false;

  const doc = li.ownerDocument;
  const savedOffset = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startOffset : 0;
  const savedNode = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer : null;

  const listTag = parentList.tagName.toLowerCase();
  let targetSubList: HTMLElement | null = null;
  const prevLast = prevLi.lastElementChild as HTMLElement | null;
  if (prevLast && (prevLast.tagName.toLowerCase() === 'ul' || prevLast.tagName.toLowerCase() === 'ol')) {
    targetSubList = prevLast;
  } else {
    targetSubList = doc.createElement(listTag);
    const bullet = parentList.getAttribute('data-bullet');
    if (bullet && listTag === 'ul') targetSubList.setAttribute('data-bullet', bullet);
    prevLi.appendChild(targetSubList);
  }

  targetSubList.appendChild(li);

  if (savedNode && li.contains(savedNode)) {
    restoreRangeBookmark(sel, doc, savedNode, savedOffset);
  } else {
    const target = findFirstTextOrInlineAnchor(li);
    restoreRangeBookmark(sel, doc, target.node, target.offset);
  }
  return true;
}

function unwrapListItemToParagraph(
  li: HTMLElement,
  parentList: HTMLElement,
  doc: Document,
  sel?: Selection | null,
  focusStart = true
): boolean {
  const listParent = parentList.parentElement;
  if (!listParent) return false;

  const beforeItems: HTMLElement[] = [];
  const afterItems: HTMLElement[] = [];
  let seenLi = false;
  for (const child of Array.from(parentList.childNodes)) {
    if (child === li) {
      seenLi = true;
      continue;
    }
    if (child.nodeType === 1) {
      if (!seenLi) beforeItems.push(child as HTMLElement);
      else afterItems.push(child as HTMLElement);
    }
  }

  const p = doc.createElement('p');
  const nestedLists: HTMLElement[] = [];
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === 1) {
      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'ul' || tag === 'ol') {
        nestedLists.push(el);
        continue;
      }
      if (el.classList?.contains('spec-task-row')) {
        const span = el.querySelector('span');
        if (span) {
          while (span.firstChild) p.appendChild(span.firstChild);
        }
        continue;
      }
    }
    p.appendChild(child);
  }
  if (!p.firstChild) {
    p.appendChild(doc.createElement('br'));
  }

  const fragment = doc.createDocumentFragment();
  if (beforeItems.length > 0) {
    const beforeList = parentList.cloneNode(false) as HTMLElement;
    beforeItems.forEach((item) => beforeList.appendChild(item));
    fragment.appendChild(beforeList);
  }
  fragment.appendChild(p);
  nestedLists.forEach((nl) => fragment.appendChild(nl));
  if (afterItems.length > 0) {
    const afterList = parentList.cloneNode(false) as HTMLElement;
    afterItems.forEach((item) => afterList.appendChild(item));
    fragment.appendChild(afterList);
  }

  listParent.replaceChild(fragment, parentList);

  if (focusStart) {
    const target = findFirstTextOrInlineAnchor(p);
    restoreRangeBookmark(sel, doc, target.node, target.offset);
  }
  return true;
}

/**
 * Outdents a list item one level up. If `unwrapTopLevel` is true and the item
 * is at top level (not nested), converts that item out of the list into a paragraph.
 * Returns true if the DOM changed.
 */
export function outdentListItem(
  li: HTMLElement,
  boundary: HTMLElement,
  sel?: Selection | null,
  unwrapTopLevel = true
): boolean {
  const parentList = li.parentElement;
  if (!parentList || (parentList.tagName.toLowerCase() !== 'ul' && parentList.tagName.toLowerCase() !== 'ol')) {
    return false;
  }
  if (!boundary.contains(parentList) && boundary !== parentList) return false;

  const doc = li.ownerDocument;
  const savedOffset = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startOffset : 0;
  const savedNode = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer : null;

  const listParent = parentList.parentElement;
  if (!listParent) return false;

  const outerTag = listParent.tagName.toLowerCase();

  // Case A: parentList is nested inside an outer <li>
  if (outerTag === 'li') {
    const grandParentList = listParent.parentElement;
    if (!grandParentList) return false;

    const trailingSiblings = getNextElementSiblings(li).filter(
      (n) => n.tagName.toLowerCase() === 'li'
    );
    if (trailingSiblings.length > 0) {
      let ownSubList: HTMLElement | null = null;
      const lastChild = li.lastElementChild as HTMLElement | null;
      if (lastChild && (lastChild.tagName.toLowerCase() === 'ul' || lastChild.tagName.toLowerCase() === 'ol')) {
        ownSubList = lastChild;
      } else {
        ownSubList = doc.createElement(parentList.tagName.toLowerCase());
        const bullet = parentList.getAttribute('data-bullet');
        if (bullet && parentList.tagName.toLowerCase() === 'ul') {
          ownSubList.setAttribute('data-bullet', bullet);
        }
        li.appendChild(ownSubList);
      }
      trailingSiblings.forEach((sib) => ownSubList!.appendChild(sib));
    }

    grandParentList.insertBefore(li, listParent.nextSibling);
    if (parentList.children.length === 0) {
      parentList.remove();
    }

    if (savedNode && li.contains(savedNode)) {
      restoreRangeBookmark(sel, doc, savedNode, savedOffset);
    } else {
      const target = findFirstTextOrInlineAnchor(li);
      restoreRangeBookmark(sel, doc, target.node, target.offset);
    }
    return true;
  }

  // Case B: parentList is nested directly inside an outer <ul> or <ol>
  if ((outerTag === 'ul' || outerTag === 'ol') && (boundary.contains(listParent) || boundary === listParent)) {
    const trailingSiblings = getNextElementSiblings(li).filter(
      (n) => n.tagName.toLowerCase() === 'li'
    );
    if (trailingSiblings.length > 0) {
      const ownSubList = doc.createElement(parentList.tagName.toLowerCase());
      li.appendChild(ownSubList);
      trailingSiblings.forEach((sib) => ownSubList.appendChild(sib));
    }
    listParent.insertBefore(li, parentList.nextSibling);
    if (parentList.children.length === 0) {
      parentList.remove();
    }
    if (savedNode && li.contains(savedNode)) {
      restoreRangeBookmark(sel, doc, savedNode, savedOffset);
    } else {
      const target = findFirstTextOrInlineAnchor(li);
      restoreRangeBookmark(sel, doc, target.node, target.offset);
    }
    return true;
  }

  // Case C: Top-level list item
  if (!unwrapTopLevel) return false;
  return unwrapListItemToParagraph(li, parentList, doc, sel, true);
}

export function typedListMarkerKind(text: string): 'ul' | 'ol' | null {
  if (/^(?:- |\* )$/.test(text)) return 'ul';
  if (/^\d+\. $/.test(text)) return 'ol';
  return null;
}

export type LiveMarkdownTrigger =
  | { kind: 'heading'; depth: number; prefix: string }
  | { kind: 'bulletList'; prefix: string }
  | { kind: 'orderedList'; prefix: string }
  | { kind: 'taskList'; prefix: string; checked: boolean }
  | { kind: 'blockquote'; prefix: string }
  | { kind: 'thematicBreak'; prefix: string }
  | { kind: 'code'; prefix: string };

/**
 * Detects live Markdown block triggers typed at the start of a paragraph
 * (`# `, `## `, `- `, `1. `, `- [ ] `, `> `, `---`, ```` ``` ````).
 */
export function detectLiveMarkdownTrigger(rawTextBeforeCaret: string): LiveMarkdownTrigger | null {
  const text = rawTextBeforeCaret.replace(/\u00a0/g, ' ');
  const headingMatch = text.match(/^(#{1,6}) $/);
  if (headingMatch) {
    return { kind: 'heading', depth: headingMatch[1].length, prefix: text };
  }
  const taskMatch = text.match(/^- \[([ xX])\] $/);
  if (taskMatch) {
    return { kind: 'taskList', prefix: text, checked: taskMatch[1].toLowerCase() === 'x' };
  }
  if (/^(?:- |\* )$/.test(text)) {
    return { kind: 'bulletList', prefix: text };
  }
  if (/^\d+\. $/.test(text)) {
    return { kind: 'orderedList', prefix: text };
  }
  if (text === '> ') {
    return { kind: 'blockquote', prefix: text };
  }
  if (text === '---') {
    return { kind: 'thematicBreak', prefix: text };
  }
  if (text === '```') {
    return { kind: 'code', prefix: text };
  }
  return null;
}

/** Converts `[ ] ` or `[x] ` typed at the start of a bullet `<li>` into a task checkbox. */
export function convertTypedTaskMarkerInListItem(editableEl: HTMLElement): boolean {
  if (typeof window === 'undefined') return false;
  const sel = window.getSelection?.();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  if (!editableEl.contains(range.startContainer)) return false;

  const li = findClosestListItem(range.startContainer, editableEl);
  if (!li || li.querySelector('input[type="checkbox"]')) return false;
  const parentList = li.parentElement;
  if (!parentList || parentList.tagName.toLowerCase() !== 'ul') return false;

  const before = range.cloneRange();
  before.selectNodeContents(li);
  before.setEnd(range.startContainer, range.startOffset);
  const beforeText = before.toString().replace(/\u00a0/g, ' ');
  const match = beforeText.match(/^\[([ xX])\] $/);
  if (!match) return false;

  const afterRange = range.cloneRange();
  afterRange.selectNodeContents(li);
  afterRange.setStart(range.startContainer, range.startOffset);
  const afterFrag = afterRange.extractContents();

  const doc = li.ownerDocument;
  li.innerHTML = '';
  li.classList.add('spec-task-row');
  const cb = doc.createElement('input');
  cb.type = 'checkbox';
  cb.checked = match[1].toLowerCase() === 'x';
  const space = doc.createTextNode(' ');
  li.appendChild(cb);
  li.appendChild(space);
  li.appendChild(afterFrag);

  const next = doc.createRange();
  next.setStartAfter(space);
  next.collapse(true);
  sel.removeAllRanges();
  sel.addRange(next);
  return true;
}

/** Converts a freshly typed Markdown list marker on an otherwise empty editable line. */
export function convertTypedListMarker(editableEl: HTMLElement): boolean {
  if (typeof window === 'undefined') return false;
  const sel = window.getSelection?.();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  if (!editableEl.contains(range.startContainer)) return false;

  let line: HTMLElement | null = range.startContainer.nodeType === 1
    ? (range.startContainer as HTMLElement).closest('p')
    : range.startContainer.parentElement?.closest('p') ?? null;
  if (!line || !editableEl.contains(line)) {
    line = editableEl.classList.contains('sb-cell-editable') ? editableEl : null;
  }
  if (!line || (line === editableEl && !editableEl.classList.contains('sb-cell-editable'))) return false;
  if (line === editableEl && line.childElementCount > 0) return false;
  const text = line.textContent ?? '';
  const kind = typedListMarkerKind(text);
  if (!kind) return false;
  const before = range.cloneRange();
  before.selectNodeContents(line);
  before.setEnd(range.startContainer, range.startOffset);
  if (before.toString().length !== text.length) return false;

  const list = line.ownerDocument.createElement(kind);
  const item = line.ownerDocument.createElement('li');
  list.appendChild(item);
  line.replaceWith(list);
  const next = line.ownerDocument.createRange();
  next.selectNodeContents(item);
  next.collapse(true);
  sel.removeAllRanges();
  sel.addRange(next);
  return true;
}

export function handleListIndentKeyDown(
  e: KeyboardEvent,
  editableEl: HTMLElement,
  onChanged: () => void,
  options?: { allowUnwrapOnBackspace?: boolean }
): boolean {
  if (e.key !== 'Tab' && e.key !== 'Backspace') return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;

  const sel = window.getSelection?.();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!editableEl.contains(range.startContainer)) return false;

  const li = findClosestListItem(range.startContainer, editableEl);
  if (!li) return false;

  if (e.key === 'Tab') {
    if (e.shiftKey) {
      const changed = outdentListItem(li, editableEl, sel, false);
      if (changed) {
        e.preventDefault();
        e.stopPropagation();
        onChanged();
        return true;
      }
      return false;
    }
    e.preventDefault();
    e.stopPropagation();
    const changed = indentListItem(li, editableEl, sel);
    if (changed) onChanged();
    return true;
  }

  // e.key === 'Backspace'
  if (!range.collapsed || !isCaretAtStartOfListItem(range, li)) {
    return false;
  }
  const allowUnwrap = options?.allowUnwrapOnBackspace !== false;
  const changed = outdentListItem(li, editableEl, sel, allowUnwrap);
  if (changed) {
    e.preventDefault();
    e.stopPropagation();
    onChanged();
    return true;
  }
  return false;
}

const INLINE_FORMAT_TAGS = new Set(['strong', 'b', 'em', 'i', 'u', 'del', 's', 'strike', 'code', 'a']);

function unwrapInlineNode(el: HTMLElement): Node[] {
  const parent = el.parentNode;
  if (!parent) return [];
  const moved: Node[] = [];
  while (el.firstChild) {
    const child = el.firstChild;
    parent.insertBefore(child, el);
    moved.push(child);
  }
  parent.removeChild(el);
  return moved;
}

/**
 * Strips inline formatting (`bold`, `italic`, `underline`, `strikethrough`, `code`, `link`)
 * from the active selection inside `editableEl`.
 */
export function clearSelectionFormatting(editableEl: HTMLElement): boolean {
  if (typeof window === 'undefined') return false;
  const sel = window.getSelection?.();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!editableEl.contains(range.commonAncestorContainer)) return false;

  const doc = editableEl.ownerDocument;
  let changed = false;

  if (!range.collapsed) {
    // Unwrap any inline formatting ancestors that fully wrap or intersect the selection.
    const ancestorTargets: HTMLElement[] = [];
    let cur: Node | null = range.commonAncestorContainer;
    while (cur && cur !== editableEl) {
      if (cur.nodeType === 1 && INLINE_FORMAT_TAGS.has((cur as HTMLElement).tagName.toLowerCase())) {
        ancestorTargets.push(cur as HTMLElement);
      }
      cur = cur.parentNode;
    }

    const frag = range.extractContents();
    const descendants = Array.from(frag.querySelectorAll('strong, b, em, i, u, del, s, strike, code, a'));
    if (descendants.length > 0) {
      descendants.forEach((el) => {
        unwrapInlineNode(el as HTMLElement);
      });
      changed = true;
    }

    if (ancestorTargets.length > 0) {
      // Selection was inside an inline wrapper; unwrap wrappers if empty or insert plain text
      for (const anc of ancestorTargets) {
        if (!anc.textContent) {
          anc.remove();
        } else {
          unwrapInlineNode(anc);
        }
        changed = true;
      }
    }

    const nodes = Array.from(frag.childNodes);
    if (nodes.length > 0) {
      range.insertNode(frag);
      const nextRange = doc.createRange();
      nextRange.setStartBefore(nodes[0]);
      nextRange.setEndAfter(nodes[nodes.length - 1]);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }
  } else {
    let cur: Node | null = range.startContainer;
    while (cur && cur !== editableEl) {
      if (cur.nodeType === 1 && INLINE_FORMAT_TAGS.has((cur as HTMLElement).tagName.toLowerCase())) {
        const moved = unwrapInlineNode(cur as HTMLElement);
        changed = true;
        if (moved.length > 0) {
          const nextRange = doc.createRange();
          nextRange.setStartBefore(moved[0]);
          nextRange.setEndAfter(moved[moved.length - 1]);
          sel.removeAllRanges();
          sel.addRange(nextRange);
        }
        break;
      }
      cur = cur.parentNode;
    }
  }

  return changed;
}

/**
 * Handles standard inline formatting keyboard shortcuts (⌘/Ctrl + B, I, U, Shift+X, E, K, Shift+8, Shift+7).
 * Returns true if handled.
 */
export function handleEditorFormattingShortcut(
  e: KeyboardEvent,
  handlers: {
    onFormat: (cmd: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'ul' | 'ol') => void;
    onLink: () => void;
  }
): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
  const key = e.key.toLowerCase();

  if (!e.shiftKey && key === 'b') {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('bold');
    return true;
  }
  if (!e.shiftKey && key === 'i') {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('italic');
    return true;
  }
  if (!e.shiftKey && key === 'u') {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('underline');
    return true;
  }
  if (e.shiftKey && key === 'x') {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('strikethrough');
    return true;
  }
  if (!e.shiftKey && key === 'e') {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('code');
    return true;
  }
  if (!e.shiftKey && key === 'k') {
    e.preventDefault();
    e.stopPropagation();
    handlers.onLink();
    return true;
  }
  if (e.shiftKey && (e.key === '*' || e.key === '8' || e.code === 'Digit8')) {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('ul');
    return true;
  }
  if (e.shiftKey && (e.key === '&' || e.key === '7' || e.code === 'Digit7')) {
    e.preventDefault();
    e.stopPropagation();
    handlers.onFormat('ol');
    return true;
  }
  return false;
}

export type BlockNavDirection = 'prev' | 'next';

/** Block types that edit as rich text, so Arrow keys can hop between them without a visible jump. */
const TEXT_NAV_BLOCK_TYPES = new Set(['paragraph', 'heading', 'list', 'blockquote']);

/** Plain ArrowUp/ArrowDown only: modifiers and IME composition keep their normal meaning. */
export function blockNavDirection(e: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
}): BlockNavDirection | null {
  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null;
  if (e.key === 'ArrowUp') return 'prev';
  if (e.key === 'ArrowDown') return 'next';
  return null;
}

/** Neighbouring block when it is a text block; null for tables, diagrams, code and the rest. */
export function findAdjacentTextBlock<T extends { type: string }>(
  blocks: T[],
  idx: number,
  dir: BlockNavDirection
): { block: T; idx: number } | null {
  const nextIdx = dir === 'next' ? idx + 1 : idx - 1;
  const block = blocks[nextIdx];
  return block && TEXT_NAV_BLOCK_TYPES.has(block.type) ? { block, idx: nextIdx } : null;
}

function caretTop(sel: Selection): number | null {
  const rects = sel.getRangeAt(0).getClientRects();
  return rects.length > 0 ? Math.round(rects[0].top) : null;
}

/**
 * True when the collapsed caret sits on the first (prev) or last (next) visual line.
 * Asks the browser to move one line; if the caret does not move, it is on the edge line.
 */
export function isCaretOnEdgeLine(editableEl: HTMLElement, dir: BlockNavDirection): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed || !editableEl.contains(sel.anchorNode)) {
    return false;
  }
  if (typeof sel.modify !== 'function') return false;
  const node = sel.anchorNode as Node;
  const offset = sel.anchorOffset;
  const topBefore = caretTop(sel);
  sel.modify('move', dir === 'next' ? 'forward' : 'backward', 'line');
  const moved = sel.anchorNode !== node || sel.anchorOffset !== offset;
  if (!moved) return true;
  // Chrome jumps to the line end/start when no further line exists; that is still the edge line
  // when the caret stays on the same visual row.
  const sameRow = topBefore !== null && topBefore === caretTop(sel);
  sel.collapse(node, offset);
  return sameRow;
}

/** Put the caret at the first or last text position inside the editable element. */
export function placeCaretAtEdge(el: HTMLElement, edge: 'start' | 'end'): void {
  const sel = window.getSelection();
  if (!sel) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      (n as Text).data.length > 0 && !n.parentElement?.closest('[contenteditable="false"]')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  let target: Text | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    target = n as Text;
    if (edge === 'start') break;
  }
  const range = document.createRange();
  if (target) {
    range.setStart(target, edge === 'start' ? 0 : target.data.length);
  } else {
    range.selectNodeContents(el);
  }
  range.collapse(edge === 'start' || !target);
  sel.removeAllRanges();
  sel.addRange(range);
}

function fragmentHasMeaningfulContent(
  frag: DocumentFragment,
  editableEl: HTMLElement,
  edge: 'start' | 'end'
): boolean {
  frag.querySelectorAll('[contenteditable="false"]').forEach((el) => el.remove());
  if ((frag.textContent ?? '').length > 0) return true;
  if (frag.querySelector('img, input, hr')) return true;
  const brs = frag.querySelectorAll('br');
  if (brs.length === 0) return false;
  if (edge === 'end') return brs.length > 1;
  const editableEmpty =
    (editableEl.textContent ?? '').length === 0 && !editableEl.querySelector('img, input, hr');
  return !(editableEmpty && brs.length === 1);
}

/**
 * True when the collapsed caret sits at the very start (`edge === 'start'`) or very end
 * (`edge === 'end'`) of `editableEl`'s editable content.
 */
export function isCaretAtBlockEdge(editableEl: HTMLElement, edge: 'start' | 'end'): boolean {
  if (typeof window === 'undefined') return false;
  const sel = window.getSelection?.();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  if (!editableEl.contains(range.startContainer)) return false;

  if (edge === 'start') {
    const firstLi = editableEl.querySelector('li') as HTMLElement | null;
    if (firstLi) {
      const closestLi = findClosestListItem(range.startContainer, editableEl);
      return closestLi === firstLi && isCaretAtStartOfListItem(range, firstLi);
    }
  }

  const doc = editableEl.ownerDocument;
  const checkRange = doc.createRange();
  checkRange.selectNodeContents(editableEl);
  if (edge === 'start') {
    checkRange.setEnd(range.startContainer, range.startOffset);
  } else {
    checkRange.setStart(range.startContainer, range.startOffset);
  }
  return !fragmentHasMeaningfulContent(checkRange.cloneContents(), editableEl, edge);
}
