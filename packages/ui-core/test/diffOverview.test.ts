import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOverviewStripLayout,
  computeOverviewTicks,
  createDiffOverview,
  type OverviewMark,
} from '../src/diff/diffOverview.ts';

const m = (top: number, height: number, kind: OverviewMark['kind'] = 'add'): OverviewMark => ({ top, height, kind, label: `${kind}@${top}` });

test('empty or degenerate input gives no ticks', () => {
  assert.deepEqual(computeOverviewTicks([], 1000, 500), []);
  assert.deepEqual(computeOverviewTicks([m(0, 10)], 0, 500), []);
  assert.deepEqual(computeOverviewTicks([m(0, 10)], 1000, 0), []);
});

test('scales content space onto the track', () => {
  const [t] = computeOverviewTicks([m(1000, 200)], 2000, 500);
  assert.equal(t.top, 250);
  assert.equal(t.height, 50);
  assert.equal(t.index, 0);
});

test('enforces minimum tick height of 3px', () => {
  const [t] = computeOverviewTicks([m(1000, 10)], 10000, 500);
  assert.equal(t.height, 3);
});

test('short content is not stretched (1:1 when scrollHeight < trackHeight)', () => {
  const [t] = computeOverviewTicks([m(100, 20)], 300, 600);
  assert.equal(t.top, 100);
  assert.equal(t.height, 20);
});

test('merges same-kind neighbours, keeps first index', () => {
  const ticks = computeOverviewTicks([m(1000, 20), m(1030, 20), m(1060, 20)], 10000, 500);
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].index, 0);
  assert.equal(ticks[0].top, 50);
  assert.ok(ticks[0].height >= 6);
});

test('does not merge far-apart marks', () => {
  assert.equal(computeOverviewTicks([m(0, 20), m(5000, 20)], 10000, 500).length, 2);
});

test('does not merge different kinds; mod sorts before add/del at same spot', () => {
  const ticks = computeOverviewTicks([m(100, 20, 'add'), m(100, 20, 'mod')], 1000, 1000);
  assert.deepEqual(ticks.map((t) => t.kind), ['mod', 'add']);
});

test('ticks stay inside the track', () => {
  const [t] = computeOverviewTicks([m(9999, 1)], 10000, 500);
  assert.ok(t.top + t.height <= 500);
});

test('computeOverviewStripLayout hides collapsed viewports and clears overlay scrollbars', () => {
  assert.equal(
    computeOverviewStripLayout({ top: 0, height: 0, right: 800, scrollHeight: 1000, rawScrollbarWidth: 0 }),
    null,
  );
  assert.equal(
    computeOverviewStripLayout({ top: 0, height: 600, right: 0, scrollHeight: 1000, rawScrollbarWidth: 0 }),
    null,
  );
  assert.deepEqual(
    computeOverviewStripLayout({ top: 0, height: 600, right: 1000, scrollHeight: 1200, rawScrollbarWidth: 10 }),
    { top: 0, height: 600, left: 982 },
  );
  // Overlay scrollbar (width 0) while content overflows keeps a 4px clearance inset.
  assert.deepEqual(
    computeOverviewStripLayout({ top: 0, height: 600, right: 1000, scrollHeight: 1200, rawScrollbarWidth: 0 }),
    { top: 0, height: 600, left: 988 },
  );
});

type FakeRect = { top: number; height: number; width: number; right?: number };

function makeFakeDom(opts: { innerHeight: number; innerWidth: number; scrollHeight: number; clientWidth: number }) {
  class FakeClassList {
    private set: Set<string>;
    constructor(classes: string[] = []) {
      this.set = new Set(classes);
    }
    contains(c: string) {
      return this.set.has(c);
    }
  }

  class FakeEl {
    tagName: string;
    className = '';
    classList: FakeClassList;
    parentElement: FakeEl | null = null;
    children: FakeEl[] = [];
    hidden = false;
    style: Record<string, string> = {};
    dataset: Record<string, string> = {};
    title = '';
    type = '';
    textContent = '';
    clientWidth = opts.clientWidth;
    scrollHeight = opts.scrollHeight;
    offsetWidth = opts.innerWidth;
    scrollTop = 0;
    private attrs = new Map<string, string>();
    private rect: FakeRect;
    ownerDocument!: FakeDoc;

    constructor(tagName: string, classes: string[] = [], rect: FakeRect = { top: 0, height: 0, width: 0 }, text = '') {
      this.tagName = tagName;
      this.className = classes.join(' ');
      this.classList = new FakeClassList(classes);
      this.rect = rect;
      this.textContent = text;
    }

    setRect(rect: FakeRect) {
      this.rect = rect;
    }
    getBoundingClientRect() {
      return { top: this.rect.top, height: this.rect.height, width: this.rect.width, right: this.rect.right ?? this.rect.width };
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    appendChild(child: FakeEl) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    replaceChildren(...next: FakeEl[]) {
      this.children = [];
      for (const n of next) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
    addEventListener() {}
    removeEventListener() {}
    closest(sel: string): FakeEl | null {
      const parts = sel.split('.').filter(Boolean);
      for (let cur: FakeEl | null = this; cur; cur = cur.parentElement) {
        if (parts.every((p) => cur!.classList.contains(p))) return cur;
      }
      return null;
    }
    querySelectorAll(sel: string): FakeEl[] {
      const out: FakeEl[] = [];
      const matchers = sel.split(',').map((s) => s.trim().split('.').filter(Boolean));
      const matches = (el: FakeEl) => matchers.some((cls) => cls.every((c) => el.classList.contains(c)));
      const walk = (node: FakeEl) => {
        for (const c of node.children) {
          if (matches(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel: string): FakeEl | null {
      return this.querySelectorAll(sel)[0] ?? null;
    }
  }

  class FakeDoc {
    defaultView: Record<string, unknown>;
    documentElement: FakeEl;
    scrollingElement: FakeEl;
    body: FakeEl;
    constructor(win: Record<string, unknown>) {
      this.defaultView = win;
      this.documentElement = new FakeEl('html');
      this.documentElement.ownerDocument = this;
      this.scrollingElement = this.documentElement;
      this.body = new FakeEl('body');
      this.body.ownerDocument = this;
    }
    createElement(tag: string) {
      const el = new FakeEl(tag);
      el.ownerDocument = this;
      return el;
    }
  }

  const win: Record<string, unknown> = {
    innerHeight: opts.innerHeight,
    innerWidth: opts.innerWidth,
    scrollY: 0,
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
  };
  const doc = new FakeDoc(win);
  const root = new FakeEl('div', ['sb-root']);
  root.ownerDocument = doc;
  const contentEl = new FakeEl('div', ['sb-doc']);
  contentEl.ownerDocument = doc;
  root.appendChild(contentEl);

  const makeEl = (tag: string, classes: string[], rect: FakeRect, text = '') => {
    const el = new FakeEl(tag, classes, rect, text);
    el.ownerDocument = doc;
    return el;
  };

  return { win, doc, root, contentEl, makeEl };
}

test('createDiffOverview skips collapsed sections, falls back for zero-sized lines, and recovers from hidden viewport', () => {
  const { win, doc, root, contentEl, makeEl } = makeFakeDom({
    innerHeight: 0,
    innerWidth: 0,
    scrollHeight: 2000,
    clientWidth: 0,
  });

  // Collapsed diff block inside .sb-section-hidden must be ignored.
  const collapsedBlock = makeEl('div', ['sb-block', 'sb-diff-block', 'sb-section-hidden'], { top: 0, height: 0, width: 0 });
  const collapsedLine = makeEl('span', ['sb-diff-line', 'is-changed', 'is-add'], { top: 0, height: 0, width: 0 }, 'hidden');
  collapsedBlock.appendChild(collapsedLine);

  // Off-screen content-visibility:auto code block: inner line has 0x0 rect, parent block has intrinsic rect -> falls back to parent block.
  const deferredBlock = makeEl('div', ['sb-block', 'sb-diff-block'], { top: 900, height: 220, width: 600 }, 'deferred code');
  const deferredInnerWrapper = makeEl('div', ['sb-diff-added'], { top: 900, height: 220, width: 600 });
  const deferredLine = makeEl('span', ['sb-diff-line', 'is-changed', 'is-add'], { top: 0, height: 0, width: 0 }, 'deferred line');
  deferredInnerWrapper.appendChild(deferredLine);
  deferredBlock.appendChild(deferredInnerWrapper);

  // Normal visible diff line.
  const visibleBlock = makeEl('div', ['sb-block', 'sb-diff-block'], { top: 100, height: 24, width: 600 });
  const visibleLine = makeEl('span', ['sb-diff-line', 'is-changed', 'is-mod'], { top: 100, height: 24, width: 600 }, 'edited line');
  visibleBlock.appendChild(visibleLine);

  contentEl.appendChild(collapsedBlock);
  contentEl.appendChild(deferredBlock);
  contentEl.appendChild(visibleBlock);

  const ctrl = createDiffOverview({
    scrollEl: doc.scrollingElement as unknown as HTMLElement,
    contentEl: contentEl as unknown as HTMLElement,
  });

  const strip = root.children.find((c) => c.className === 'sb-diff-overview')!;
  // Hidden tab startup (0x0 viewport): strip stays hidden instead of positioning at -8px.
  assert.equal(strip.hidden, true);
  assert.equal(strip.children.length, 0);

  // Tab becomes visible: refresh renders visible line + deferred block fallback, and still omits collapsed section.
  win.innerHeight = 600;
  win.innerWidth = 1000;
  doc.documentElement.clientWidth = 990;
  ctrl.refresh();

  assert.equal(strip.hidden, false);
  assert.equal(strip.style.left, '982px');
  assert.equal(strip.children.length, 2);
  assert.equal(strip.children[0].className, 'sb-diff-overview-tick is-mod');
  assert.equal(strip.children[1].className, 'sb-diff-overview-tick is-add');
  ctrl.destroy();
});
