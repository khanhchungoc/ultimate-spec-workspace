import test from 'node:test';
import assert from 'node:assert/strict';
import {
  typedListMarkerKind,
  indentListItem,
  isCaretAtStartOfListItem,
  outdentListItem,
} from '../src/ui/richEditHelpers.ts';
import { htmlToMarkdown } from '../src/markdown/richSerializer.ts';

interface FakeNode {
  nodeType: number;
  tagName?: string;
  textContent?: string;
  parentNode: FakeNode | null;
  parentElement: FakeNode | null;
  childNodes: FakeNode[];
  children: FakeNode[];
  attrs: Record<string, string>;
  classList: { contains: (cls: string) => boolean };
  ownerDocument: FakeDoc;
  firstChild: FakeNode | null;
  lastElementChild: FakeNode | null;
  previousSibling: FakeNode | null;
  nextSibling: FakeNode | null;
  appendChild: (child: FakeNode) => FakeNode;
  insertBefore: (child: FakeNode, ref: FakeNode | null) => FakeNode;
  replaceChild: (next: FakeNode, old: FakeNode) => FakeNode;
  removeChild: (child: FakeNode) => FakeNode;
  remove: () => void;
  cloneNode: (deep?: boolean) => FakeNode;
  contains: (other: FakeNode | null) => boolean;
  getAttribute: (k: string) => string | null;
  setAttribute: (k: string, v: string) => void;
  querySelector: (sel: string) => FakeNode | null;
}

interface FakeDoc {
  createElement: (tag: string) => FakeNode;
  createDocumentFragment: () => FakeNode;
}

function createFakeDom(): FakeDoc {
  const wireLinks = (parent: FakeNode) => {
    parent.children = parent.childNodes.filter((c) => c.nodeType === 1);
    parent.firstChild = parent.childNodes[0] ?? null;
    parent.lastElementChild = parent.children[parent.children.length - 1] ?? null;
    parent.childNodes.forEach((child, idx) => {
      child.parentNode = parent;
      child.parentElement = parent.nodeType === 1 ? parent : null;
      child.previousSibling = idx > 0 ? parent.childNodes[idx - 1] : null;
      child.nextSibling = idx < parent.childNodes.length - 1 ? parent.childNodes[idx + 1] : null;
    });
  };

  const doc: FakeDoc = {
    createElement: (tag: string) => {
      const attrs: Record<string, string> = {};
      const node: FakeNode = {
        nodeType: tag === '#fragment' ? 11 : 1,
        tagName: tag.toUpperCase(),
        parentNode: null,
        parentElement: null,
        childNodes: [],
        children: [],
        attrs,
        classList: {
          contains: (cls) => (attrs.class ?? '').split(/\s+/).includes(cls),
        },
        ownerDocument: doc,
        firstChild: null,
        lastElementChild: null,
        previousSibling: null,
        nextSibling: null,
        appendChild(child) {
          if (child.nodeType === 11) {
            const kids = [...child.childNodes];
            kids.forEach((k) => node.appendChild(k));
            return child;
          }
          if (child.parentNode) {
            child.parentNode.removeChild(child);
          }
          node.childNodes.push(child);
          wireLinks(node);
          return child;
        },
        insertBefore(child, ref) {
          if (!ref) return node.appendChild(child);
          if (child.nodeType === 11) {
            const kids = [...child.childNodes];
            kids.forEach((k) => node.insertBefore(k, ref));
            return child;
          }
          if (child.parentNode) {
            child.parentNode.removeChild(child);
          }
          const idx = node.childNodes.indexOf(ref);
          if (idx === -1) node.childNodes.push(child);
          else node.childNodes.splice(idx, 0, child);
          wireLinks(node);
          return child;
        },
        replaceChild(next, old) {
          const idx = node.childNodes.indexOf(old);
          if (idx === -1) return old;
          if (next.nodeType === 11) {
            const kids = [...next.childNodes];
            node.childNodes.splice(idx, 1, ...kids);
          } else {
            if (next.parentNode) next.parentNode.removeChild(next);
            node.childNodes.splice(idx, 1, next);
          }
          old.parentNode = null;
          old.parentElement = null;
          wireLinks(node);
          return old;
        },
        removeChild(child) {
          const idx = node.childNodes.indexOf(child);
          if (idx >= 0) {
            node.childNodes.splice(idx, 1);
            child.parentNode = null;
            child.parentElement = null;
            wireLinks(node);
          }
          return child;
        },
        remove() {
          node.parentNode?.removeChild(node);
        },
        cloneNode(deep = false) {
          const clone = doc.createElement(tag);
          Object.assign(clone.attrs, node.attrs);
          if (deep) {
            node.childNodes.forEach((c) => clone.appendChild(c.cloneNode(true)));
          }
          return clone;
        },
        contains(other) {
          let cur = other;
          while (cur) {
            if (cur === node) return true;
            cur = cur.parentNode;
          }
          return false;
        },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        setAttribute: (k, v) => {
          attrs[k] = v;
        },
        querySelector(sel) {
          const tags = sel.split(',').map((s) => s.trim().toLowerCase());
          for (const child of node.childNodes) {
            if (child.nodeType === 1) {
              if (tags.includes((child.tagName ?? '').toLowerCase())) return child;
              const nested = child.querySelector(sel);
              if (nested) return nested;
            }
          }
          return null;
        },
      };
      return node;
    },
    createDocumentFragment: () => doc.createElement('#fragment'),
  };

  return doc;
}

function makeText(doc: FakeDoc, text: string): FakeNode {
  return {
    nodeType: 3,
    textContent: text,
    parentNode: null,
    parentElement: null,
    childNodes: [],
    children: [],
    attrs: {},
    classList: { contains: () => false },
    ownerDocument: doc,
    firstChild: null,
    lastElementChild: null,
    previousSibling: null,
    nextSibling: null,
    appendChild: (c) => c,
    insertBefore: (c) => c,
    replaceChild: (c) => c,
    removeChild: (c) => c,
    remove: () => {},
    cloneNode: () => makeText(doc, text),
    contains: () => false,
    getAttribute: () => null,
    setAttribute: () => {},
    querySelector: () => null,
  };
}

function el(doc: FakeDoc, tag: string, children: FakeNode[] = [], attrs: Record<string, string> = {}): FakeNode {
  const node = doc.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  children.forEach((c) => node.appendChild(c));
  return node;
}

test('typed list markers convert only with trailing space', () => {
  assert.equal(typedListMarkerKind('- '), 'ul');
  assert.equal(typedListMarkerKind('* '), 'ul');
  assert.equal(typedListMarkerKind('1. '), 'ol');
  assert.equal(typedListMarkerKind('12. '), 'ol');
  assert.equal(typedListMarkerKind('-'), null);
  assert.equal(typedListMarkerKind('*'), null);
  assert.equal(typedListMarkerKind('1.'), null);
  assert.equal(typedListMarkerKind('text - '), null);
});

test('indentListItem nests a list item under its preceding sibling and refuses first item', () => {
  const doc = createFakeDom();
  const li1 = el(doc, 'li', [makeText(doc, 'First')]);
  const li2 = el(doc, 'li', [makeText(doc, 'Second')]);
  const ul = el(doc, 'ul', [li1, li2]);
  const root = el(doc, 'div', [ul]);

  assert.equal(
    indentListItem(li1 as unknown as HTMLElement, root as unknown as HTMLElement),
    false
  );
  assert.equal(
    indentListItem(li2 as unknown as HTMLElement, root as unknown as HTMLElement),
    true
  );

  assert.equal(
    htmlToMarkdown(root as unknown as HTMLElement, 'list'),
    '- First\n  - Second'
  );
});

test('outdentListItem promotes nested items and preserves trailing siblings as children', () => {
  const doc = createFakeDom();
  const childA = el(doc, 'li', [makeText(doc, 'Child A')]);
  const childB = el(doc, 'li', [makeText(doc, 'Child B')]);
  const subUl = el(doc, 'ul', [childA, childB]);
  const parentLi = el(doc, 'li', [makeText(doc, 'Parent'), subUl]);
  const rootUl = el(doc, 'ul', [parentLi]);
  const root = el(doc, 'div', [rootUl]);

  assert.equal(
    outdentListItem(childA as unknown as HTMLElement, root as unknown as HTMLElement, null, false),
    true
  );
  assert.equal(
    htmlToMarkdown(root as unknown as HTMLElement, 'list'),
    '- Parent\n- Child A\n  - Child B'
  );

  // Outdenting top-level item with unwrapTopLevel=true turns it into a paragraph
  assert.equal(
    outdentListItem(childA as unknown as HTMLElement, root as unknown as HTMLElement, null, true),
    true
  );
  assert.equal(
    htmlToMarkdown(root as unknown as HTMLElement, 'list'),
    '- Parent\nChild A\n- Child B'
  );
});

test('isCaretAtStartOfListItem detects start of list item and ignores task checkbox', () => {
  const doc = createFakeDom();
  const checkbox = el(doc, 'input', [], { type: 'checkbox' });
  const textNode = makeText(doc, 'Task text');
  const span = el(doc, 'span', [textNode]);
  const taskRow = el(doc, 'span', [checkbox, makeText(doc, ' '), span], { class: 'spec-task-row' });
  const li = el(doc, 'li', [taskRow]);

  const atStart = {
    collapsed: true,
    startContainer: textNode,
    startOffset: 0,
  } as unknown as Range;
  assert.equal(isCaretAtStartOfListItem(atStart, li as unknown as HTMLElement), true);

  const midText = {
    collapsed: true,
    startContainer: textNode,
    startOffset: 2,
  } as unknown as Range;
  assert.equal(isCaretAtStartOfListItem(midText, li as unknown as HTMLElement), false);
});

import { blockNavDirection, findAdjacentTextBlock } from '../src/ui/richEditHelpers.ts';

test('blockNavDirection only reacts to plain vertical arrows', () => {
  const k = (key: string, extra = {}) => ({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...extra });
  assert.equal(blockNavDirection(k('ArrowUp')), 'prev');
  assert.equal(blockNavDirection(k('ArrowDown')), 'next');
  assert.equal(blockNavDirection(k('ArrowDown', { shiftKey: true })), null);
  assert.equal(blockNavDirection(k('ArrowUp', { altKey: true })), null);
  assert.equal(blockNavDirection(k('ArrowDown', { isComposing: true })), null);
  assert.equal(blockNavDirection(k('ArrowLeft')), null);
});

test('findAdjacentTextBlock skips non-text neighbours and edges', () => {
  const blocks = [{ type: 'heading' }, { type: 'table' }, { type: 'paragraph' }, { type: 'list' }];
  assert.equal(findAdjacentTextBlock(blocks, 0, 'next'), null);
  assert.equal(findAdjacentTextBlock(blocks, 2, 'prev'), null);
  assert.equal(findAdjacentTextBlock(blocks, 2, 'next')?.idx, 3);
  assert.equal(findAdjacentTextBlock(blocks, 0, 'prev'), null);
  assert.equal(findAdjacentTextBlock(blocks, 3, 'next'), null);
});
