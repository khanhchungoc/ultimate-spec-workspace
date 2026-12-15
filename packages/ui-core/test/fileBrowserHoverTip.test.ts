import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFileBrowser } from '../src/ui/fileBrowser.ts';
import type { FileTreeNode } from '../src/adapter.ts';

if (!('CSS' in globalThis)) {
  (globalThis as Record<string, unknown>).CSS = { escape: (s: string) => s };
}
if (!('getComputedStyle' in globalThis)) {
  (globalThis as Record<string, unknown>).getComputedStyle = () => ({ paddingLeft: '0' });
}

class DomStub {
  tagName: string;
  children: DomStub[] = [];
  parentElement: DomStub | null = null;
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  classes = new Set<string>();
  listeners = new Map<string, Array<(e: unknown) => void>>();
  hidden = false;
  tabIndex = 0;
  type = '';
  value = '';
  placeholder = '';
  spellcheck = true;
  disabled = false;
  title = '';
  draggable = false;
  textContent = '';
  clientWidth = 180;
  clientHeight = 600;
  offsetWidth = 140;
  offsetHeight = 200;
  scrollTop = 0;
  scrollLeft = 0;
  scrollWidth = 100;
  popoverOpen = false;
  focusVisible = false;
  hovered = false;
  rect = { top: 40, left: 20, bottom: 62, right: 200, width: 180, height: 22 };
  style = {
    height: '',
    left: '',
    top: '',
    maxHeight: '',
    overflowY: '',
    right: '',
    scrollPaddingTop: '',
    props: new Map<string, string>(),
    setProperty: (k: string, v: string) => {
      this.style.props.set(k, v);
    },
    getPropertyValue: (k: string) => this.style.props.get(k) ?? '',
  };
  private _html = '';
  classList = {
    add: (...c: string[]) => c.forEach((x) => this.classes.add(x)),
    remove: (...c: string[]) => c.forEach((x) => this.classes.delete(x)),
    toggle: (c: string, force?: boolean) => {
      if (force === undefined) {
        if (this.classes.has(c)) {
          this.classes.delete(c);
          return false;
        }
        this.classes.add(c);
        return true;
      }
      if (force) this.classes.add(c);
      else this.classes.delete(c);
      return force;
    },
    contains: (c: string) => this.classes.has(c),
  };

  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
  }

  get className(): string {
    return [...this.classes].join(' ');
  }

  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }

  get firstElementChild(): DomStub | null {
    return this.children[0] ?? null;
  }

  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
    if (k === 'class') {
      this.classes = new Set(v.split(/\s+/).filter(Boolean));
    } else if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = v;
    } else if (k === 'hidden') {
      this.hidden = true;
    }
  }

  getAttribute(k: string): string | null {
    if (k === 'class') return [...this.classes].join(' ');
    return this.attrs.get(k) ?? null;
  }

  removeAttribute(k: string) {
    this.attrs.delete(k);
    if (k === 'hidden') this.hidden = false;
  }

  appendChild(child: DomStub): DomStub {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  addEventListener(type: string, cb: (e: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}) {
    const ev = {
      target: this,
      currentTarget: this,
      preventDefault() {},
      stopPropagation() {},
      ...event,
    };
    for (const cb of this.listeners.get(type) ?? []) cb(ev);
  }

  contains(node: DomStub | null): boolean {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  matches(selector: string): boolean {
    if (selector === ':popover-open') return this.popoverOpen;
    if (selector === ':focus-visible') return this.focusVisible;
    if (selector === ':hover') return this.hovered;
    return selector
      .split('.')
      .filter(Boolean)
      .every((cls) => this.classes.has(cls));
  }

  closest(selector: string): DomStub | null {
    const cls = selector.startsWith('.') ? selector.slice(1) : selector;
    let cur: DomStub | null = this;
    while (cur) {
      if (cur.classes.has(cls)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  showPopover() {
    this.popoverOpen = true;
  }

  hidePopover() {
    this.popoverOpen = false;
  }

  getBoundingClientRect() {
    return this.rect;
  }

  focus() {}

  querySelector(selector: string): DomStub | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): DomStub[] {
    const out: DomStub[] = [];
    const cls = selector.startsWith('.') ? selector.slice(1) : null;
    const tag = !cls ? selector.toUpperCase() : null;
    const walk = (node: DomStub) => {
      for (const ch of node.children) {
        if ((cls && ch.classes.has(cls)) || (tag && ch.tagName === tag)) {
          out.push(ch);
        }
        walk(ch);
      }
    };
    walk(this);
    return out;
  }

  get innerHTML(): string {
    return this._html;
  }

  set innerHTML(html: string) {
    this._html = html;
    this.children = [];
    if (!html.trim()) return;
    if (html.includes('sb-tree-wrap')) {
      const wrap = new DomStub('div');
      wrap.classList.add('sb-tree-wrap');
      const sticky = new DomStub('div');
      sticky.classList.add('sb-tree-sticky');
      const stickyInner = new DomStub('div');
      stickyInner.classList.add('sb-tree-sticky-inner');
      sticky.appendChild(stickyInner);
      const tree = new DomStub('div');
      tree.classList.add('sb-tree');
      const search = new DomStub('input');
      search.classList.add('sb-drawer-search');
      const clearBtn = new DomStub('button');
      clearBtn.classList.add('sb-fb-filter-clear');
      const searchToggle = new DomStub('button');
      searchToggle.classList.add('sb-fb-search-toggle');
      const sortBtn = new DomStub('button');
      sortBtn.classList.add('sb-fb-sort-btn');
      const focusCurrentBtn = new DomStub('button');
      focusCurrentBtn.classList.add('sb-fb-focus-current');
      const collapseBtn = new DomStub('button');
      collapseBtn.classList.add('sb-fb-collapse-all');
      const allBtn = new DomStub('button');
      allBtn.classList.add('sb-fb-all-btn');
      const changesBtn = new DomStub('button');
      changesBtn.classList.add('sb-fb-changes-btn');
      const changesCount = new DomStub('span');
      changesCount.classList.add('sb-fb-changes-count');
      changesBtn.appendChild(changesCount);
      const viewTabs = new DomStub('div');
      viewTabs.classList.add('sb-fb-view-tabs');
      viewTabs.appendChild(allBtn);
      viewTabs.appendChild(changesBtn);
      const changesBar = new DomStub('div');
      changesBar.classList.add('sb-fb-changes-bar');
      const commitBtn = new DomStub('button');
      commitBtn.classList.add('sb-fb-commit-push-btn');
      const discardAllBtn = new DomStub('button');
      discardAllBtn.classList.add('sb-fb-discard-all-btn');
      const conflictNotice = new DomStub('div');
      conflictNotice.classList.add('sb-fb-conflict-notice');
      conflictNotice.appendChild(new DomStub('span'));
      changesBar.appendChild(commitBtn);
      changesBar.appendChild(discardAllBtn);
      changesBar.appendChild(sortBtn);
      changesBar.appendChild(conflictNotice);
      const filterWrap = new DomStub('div');
      filterWrap.classList.add('sb-fb-filter');
      filterWrap.appendChild(search);
      filterWrap.appendChild(clearBtn);
      const busy = new DomStub('div');
      busy.classList.add('sb-fb-search-busy');
      const status = new DomStub('span');
      status.classList.add('sb-fb-index-status');
      const moreWrap = new DomStub('div');
      moreWrap.classList.add('sb-fb-more-wrap');
      const moreBtn = new DomStub('button');
      moreBtn.classList.add('sb-fb-more-btn');
      const moreMenu = new DomStub('div');
      moreMenu.classList.add('sb-fb-more-menu');
      const addWs = new DomStub('button');
      addWs.classList.add('sb-fb-add-workspace-folder');
      const remWs = new DomStub('button');
      remWs.classList.add('sb-fb-remove-workspace-folder');
      moreMenu.appendChild(addWs);
      moreMenu.appendChild(remWs);
      moreWrap.appendChild(moreBtn);
      moreWrap.appendChild(moreMenu);

      wrap.appendChild(changesBar);
      wrap.appendChild(busy);
      wrap.appendChild(status);
      wrap.appendChild(sticky);
      wrap.appendChild(tree);
      this.appendChild(searchToggle);
      this.appendChild(focusCurrentBtn);
      this.appendChild(collapseBtn);
      this.appendChild(moreWrap);
      this.appendChild(viewTabs);
      this.appendChild(filterWrap);
      this.appendChild(wrap);
      return;
    }

    if (html.includes('sb-fb-outline')) {
      for (const cls of [
        'sb-fb-outline-head',
        'sb-fb-outline-chevron',
        'sb-fb-outline-file',
        'sb-fb-outline-body',
        'sb-fb-outline-bar',
      ]) {
        const d = new DomStub('div');
        d.classList.add(cls);
        this.appendChild(d);
      }
      return;
    }

    // Parse rendered tree items (simulate 2-line wrap: 18px line-height, ~20 chars per line => 40 chars fit in 2 lines)
    const itemRe = /<div class="([^"]*sb-tree-item[^"]*)"[^>]*data-open-path="([^"]*)"[^>]*>[\s\S]*?<span class="sb-label-head">([^<]*)<\/span>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(html)) !== null) {
      const row = new DomStub('div');
      for (const c of m[1].split(/\s+/).filter(Boolean)) row.classList.add(c);
      row.dataset.openPath = m[2];
      const label = new DomStub('span');
      label.classList.add('sb-tree-item-label');
      label.clientWidth = 140;
      const head = new DomStub('span');
      head.classList.add('sb-label-head');
      head.textContent = m[3];
      head.clientWidth = 140;
      head.scrollWidth = 140;
      const lines = Math.max(1, Math.ceil(m[3].length / 20));
      head.clientHeight = Math.min(2, lines) * 18;
      (head as unknown as { scrollHeight: number }).scrollHeight = lines * 18;
      label.appendChild(head);
      row.appendChild(label);
      this.appendChild(row);
    }
  }
}

function createDocStub() {
  const docEl = new DomStub('html');
  const listeners = new Map<string, Array<(e: unknown) => void>>();
  const doc = {
    documentElement: docEl,
    activeElement: null as DomStub | null,
    defaultView: {
      innerWidth: 400,
      innerHeight: 600,
    },
    createElement: (tag: string) => {
      const el = new DomStub(tag);
      // Dynamically compute wrapped height for `.sb-label-mid` during binary search
      Object.defineProperty(el, 'scrollHeight', {
        get() {
          if (this._scrollHeight !== undefined) return this._scrollHeight;
          const len = Array.from(this.textContent || '').length;
          return Math.max(1, Math.ceil(len / 20)) * 18;
        },
        set(v: number) {
          this._scrollHeight = v;
        },
        configurable: true,
      });
      return el;
    },
    addEventListener: (type: string, cb: (e: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    },
    dispatch: (type: string, event: Record<string, unknown> = {}) => {
      for (const cb of listeners.get(type) ?? []) cb(event);
    },
  };
  return doc;
}

test('2-line wrapping fits medium names without tooltip, middle-truncates >2-line names with tooltip, and never auto-scrolls or slides sideways', async () => {
  const doc = createDocStub();
  const tree: FileTreeNode[] = [
    { name: 'short.md', path: 'short.md', kind: 'file' },
    { name: 'two-line-wrapping-spec-filename.md', path: 'two-line-wrapping-spec-filename.md', kind: 'file' },
    {
      name: 'very-long-specification-filename-that-exceeds-two-lines-in-sidebar-v2.md',
      path: 'very-long-specification-filename-that-exceeds-two-lines-in-sidebar-v2.md',
      kind: 'file',
    },
  ];
  const fb = createFileBrowser(doc as unknown as Document, {
    listTree: async () => tree,
    readText: async () => '',
    open: () => {},
    saveExpandedDirs: () => {},
  });
  await fb.reload();

  const root = fb.el as unknown as DomStub;
  const treeWrapEl = root.querySelector('.sb-tree-wrap')!;
  const treeEl = root.querySelector('.sb-tree')!;
  const tipEl = root.querySelector('.sb-tree-name-tip')!;
  const rows = treeEl.querySelectorAll('.sb-tree-item');
  assert.equal(rows.length, 3);
  assert.equal(tipEl.hidden, true);
  assert.equal(tipEl.getAttribute('aria-hidden'), 'true');

  const shortRow = rows[0];
  const twoLineRow = rows[1];
  const longRow = rows[2];

  // Short and 2-line-fitting filenames are not middle-truncated
  assert.equal(shortRow.querySelector('.sb-tree-item-label')!.classList.contains('is-middle-truncated'), false);
  assert.equal(twoLineRow.querySelector('.sb-tree-item-label')!.classList.contains('is-middle-truncated'), false);

  // >2-line filename is middle-truncated while preserving full text in .sb-label-head
  const longLabel = longRow.querySelector('.sb-tree-item-label')!;
  const longHead = longRow.querySelector('.sb-label-head')!;
  const longMid = longRow.querySelector('.sb-label-mid')!;
  assert.equal(longLabel.classList.contains('is-middle-truncated'), true);
  assert.ok(longMid, 'expected .sb-label-mid element for >2-line overflowing filename');
  assert.equal(longMid.getAttribute('aria-hidden'), 'true');
  assert.ok(longMid.textContent.includes('…'), 'expected middle ellipsis in .sb-label-mid');
  assert.ok(longMid.textContent.startsWith('very-long'), 'expected start of filename preserved');
  assert.ok(longMid.textContent.endsWith('v2.md'), 'expected end/extension of filename preserved');
  assert.equal(
    longHead.textContent,
    'very-long-specification-filename-that-exceeds-two-lines-in-sidebar-v2.md',
  );

  // Short and 2-line-fitting filenames do not show tooltip on hover
  treeEl.dispatch('mouseover', { target: shortRow });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(tipEl.hidden, true);
  assert.equal(tipEl.popoverOpen, false);

  treeEl.dispatch('mouseover', { target: twoLineRow });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(tipEl.hidden, true);
  assert.equal(tipEl.popoverOpen, false);

  // >2-line truncated filename shows full name on hover without sideways slide or text auto-scroll
  treeEl.dispatch('mouseover', { target: longRow });
  await new Promise((r) => setTimeout(r, 420));
  assert.equal(tipEl.hidden, false);
  assert.equal(tipEl.popoverOpen, true);
  assert.equal(
    tipEl.textContent,
    'very-long-specification-filename-that-exceeds-two-lines-in-sidebar-v2.md'
  );
  assert.equal(treeWrapEl.style.getPropertyValue('--sb-slide'), '');
  assert.equal(longHead.classList.contains('is-running'), false);
  assert.equal(longHead.scrollLeft, 0);

  // Moving pointer onto the tooltip itself keeps it open (WCAG 1.4.13 hoverable)
  treeEl.dispatch('mouseout', { target: longRow, relatedTarget: tipEl });
  assert.equal(tipEl.hidden, false);
  assert.equal(tipEl.popoverOpen, true);

  // Escape dismisses tooltip without moving pointer (WCAG 1.4.13 dismissible)
  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(tipEl.hidden, true);
  assert.equal(tipEl.popoverOpen, false);

  // Keyboard focus-visible also reveals tooltip for truncated filename
  longRow.focusVisible = true;
  treeEl.dispatch('focusin', { target: longRow });
  assert.equal(tipEl.hidden, false);
  assert.equal(tipEl.popoverOpen, true);

  // Scrolling the tree hides the tooltip
  treeEl.dispatch('scroll', {});
  assert.equal(tipEl.hidden, true);
  assert.equal(tipEl.popoverOpen, false);
});
