import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HISTORY_VIEW_PATH,
  type AccessHistoryEntry,
  type ClearHistoryRange,
} from '../src/accessHistory.ts';
import {
  closeHistoryView,
  mountAccessHistoryPage,
  renderAccessHistoryPageHtml,
  toggleHistoryView,
  type AccessHistoryPageData,
} from '../src/ui/accessHistoryPage.ts';
import { attachNavHistoryMenu } from '../src/ui/navHistoryMenu.ts';

const NOW = new Date(2026, 11, 6, 14, 30, 0).getTime(); // Dec 6, 2026 14:30 local
const ONE_HOUR_MS = 3_600_000;
const ONE_DAY_MS = 86_400_000;

function makeEntry(
  overrides: Partial<AccessHistoryEntry> & { id: string; path: string },
): AccessHistoryEntry {
  return {
    visitedAt: NOW - ONE_HOUR_MS,
    ...overrides,
  };
}

test('renderAccessHistoryPageHtml renders header, date groups, edited badge, heading chip, and folder path', () => {
  const entries: AccessHistoryEntry[] = [
    makeEntry({
      id: 'e1',
      path: 'docs/auth/login.md',
      headingSlug: 'token-refresh',
      visitedAt: NOW - 10 * 60_000,
      edited: true,
    }),
    makeEntry({
      id: 'e2',
      path: 'README.md',
      visitedAt: NOW - ONE_DAY_MS,
      edited: false,
    }),
  ];

  const html = renderAccessHistoryPageHtml(
    {
      entries,
      knownPaths: new Set(['docs/auth/login.md', 'README.md']),
    },
    { now: NOW },
  );

  assert.match(html, /Browsing History/);
  assert.match(html, /placeholder="Search history…"/);
  assert.match(html, /data-history-filter-edited[^>]*aria-pressed="false"/);
  assert.match(html, /Last hour/);
  assert.match(html, /Today/);
  assert.match(html, /Yesterday/);
  assert.match(html, /login\.md/);
  assert.match(html, /#token-refresh/);
  assert.match(html, /docs\/auth/);
  assert.equal(html.match(/sb-history-edited-badge/g)?.length, 1);
  assert.match(html, /data-history-action="remove-entry" data-entry-id="e1"/);
  assert.match(html, /data-history-action="remove-entry" data-entry-id="e2"/);
});

test('renderAccessHistoryPageHtml marks missing files and escapes unsafe text', () => {
  const entries: AccessHistoryEntry[] = [
    makeEntry({
      id: 'e-miss',
      path: 'old/<script>gone.md',
      headingSlug: 'sec<1>',
      visitedAt: NOW - 1000,
    }),
  ];

  const html = renderAccessHistoryPageHtml(
    {
      entries,
      knownPaths: new Set(['docs/other.md']),
    },
    { now: NOW },
  );

  assert.match(html, /sb-history-row is-missing"[^>]*data-entry-id="e-miss"/);
  assert.match(html, /title="File no longer in workspace"/);
  assert.match(html, /aria-disabled="true"/);
  assert.match(html, /&lt;script&gt;gone\.md/);
  assert.match(html, /#sec&lt;1&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /data-history-action="remove-entry" data-entry-id="e-miss"/);
});

test('renderAccessHistoryPageHtml filters by search query and edited-only toggle', () => {
  const entries: AccessHistoryEntry[] = [
    makeEntry({ id: 'e1', path: 'specs/api.md', headingSlug: 'auth', edited: true }),
    makeEntry({ id: 'e2', path: 'specs/ui.md', edited: false }),
    makeEntry({ id: 'e3', path: 'notes/auth-notes.md', edited: false }),
  ];
  const data: AccessHistoryPageData = {
    entries,
    knownPaths: new Set(['specs/api.md', 'specs/ui.md', 'notes/auth-notes.md']),
  };

  const searchOnly = renderAccessHistoryPageHtml(data, { query: 'auth', now: NOW });
  assert.match(searchOnly, /data-entry-id="e1"/);
  assert.match(searchOnly, /data-entry-id="e3"/);
  assert.doesNotMatch(searchOnly, /data-entry-id="e2"/);

  const editedOnly = renderAccessHistoryPageHtml(data, { editedOnly: true, now: NOW });
  assert.match(editedOnly, /data-history-filter-edited[^>]*aria-pressed="true"/);
  assert.match(editedOnly, /data-entry-id="e1"/);
  assert.doesNotMatch(editedOnly, /data-entry-id="e2"/);
  assert.doesNotMatch(editedOnly, /data-entry-id="e3"/);

  const noMatches = renderAccessHistoryPageHtml(data, {
    query: 'does-not-exist',
    now: NOW,
  });
  assert.match(noMatches, /No matching history/);
});

test('renderAccessHistoryPageHtml renders empty state when there are no entries', () => {
  const html = renderAccessHistoryPageHtml(
    {
      entries: [],
      knownPaths: new Set(['README.md']),
    },
    { now: NOW },
  );

  assert.match(html, /No browsing history yet/);
  assert.match(html, /data-history-clear-btn[^>]*disabled/);
});

// --- Lightweight DOM stub for interactive mount & menu tests ---

type Listener = (e: unknown) => void;

class StubNode {
  ownerDocument: StubDocument;
  parentElement: StubElement | null = null;
  children: StubElement[] = [];
  listeners = new Map<string, { fn: Listener; capture: boolean }[]>();

  constructor(doc: StubDocument) {
    this.ownerDocument = doc;
  }

  addEventListener(type: string, fn: Listener, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener, capture = false): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((l) => l.fn !== fn || l.capture !== capture),
    );
  }

  contains(other: unknown): boolean {
    if (other === this) return true;
    for (const child of this.children) {
      if (child.contains(other)) return true;
    }
    return false;
  }
}

class StubElement extends StubNode {
  tagName: string;
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  classes = new Set<string>();
  style: Record<string, string> = {};
  hidden = false;
  disabled = false;
  value = '';
  _innerHTML = '';

  classList = {
    add: (...tokens: string[]) => tokens.forEach((t) => this.classes.add(t)),
    remove: (...tokens: string[]) => tokens.forEach((t) => this.classes.delete(t)),
    toggle: (t: string, on?: boolean) => {
      const next = on ?? !this.classes.has(t);
      if (next) this.classes.add(t);
      else this.classes.delete(t);
      return next;
    },
    contains: (t: string) => this.classes.has(t),
  };

  constructor(doc: StubDocument, tagName = 'div') {
    super(doc);
    this.tagName = tagName.toUpperCase();
  }

  set className(v: string) {
    this.classes = new Set(v.split(/\s+/).filter(Boolean));
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    this.parseSimpleHtml(html);
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  private parseSimpleHtml(html: string): void {
    const stack: StubElement[] = [this];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*?)(\/?)>/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(html)) !== null) {
      const [, isClose, rawTag, rawAttrs, selfClose] = m;
      const tag = rawTag.toLowerCase();
      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      if (tag === 'svg' || tag === 'path' || tag === 'circle' || tag === 'rect' || tag === 'line' || tag === 'polyline') {
        if (!selfClose && tag !== 'svg') continue;
        if (tag === 'svg') {
          const endSvg = html.indexOf('</svg>', tokenRe.lastIndex);
          if (endSvg >= 0) tokenRe.lastIndex = endSvg + 6;
        }
        continue;
      }
      const el = new StubElement(this.ownerDocument, tag);
      const attrRe = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        const [, k, val = ''] = am;
        el.setAttribute(k, val);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose && tag !== 'input' && tag !== 'hr') {
        stack.push(el);
      }
    }
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === 'class') this.className = value;
    else if (name === 'hidden') this.hidden = true;
    else if (name === 'disabled') this.disabled = true;
    else if (name === 'value') this.value = value;
    else if (name.startsWith('data-')) {
      const camel = name
        .slice(5)
        .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      this.dataset[camel] = value;
    }
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === 'hidden') this.hidden = false;
    if (name === 'disabled') this.disabled = false;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  appendChild(child: StubElement): StubElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  getBoundingClientRect() {
    return { left: 40, right: 72, top: 8, bottom: 36, width: 32, height: 28 };
  }

  matches(selector: string): boolean {
    if (selector.startsWith('.')) return this.classes.has(selector.slice(1));
    if (selector.startsWith('[') && selector.endsWith(']')) {
      const inner = selector.slice(1, -1);
      const eqIdx = inner.indexOf('=');
      if (eqIdx < 0) return this.attrs.has(inner);
      const key = inner.slice(0, eqIdx);
      const val = inner.slice(eqIdx + 1).replace(/^"|"$/g, '');
      return this.attrs.get(key) === val;
    }
    return this.tagName.toLowerCase() === selector.toLowerCase();
  }

  closest(selector: string): StubElement | null {
    let cur: StubElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector<T = StubElement>(selector: string): T | null {
    return (this.querySelectorAll(selector)[0] as T | undefined) ?? null;
  }

  querySelectorAll(selector: string): StubElement[] {
    const hits: StubElement[] = [];
    const visit = (node: StubElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) hits.push(child);
        visit(child);
      }
    };
    visit(this);
    return hits;
  }

  dispatch(type: string, init: Record<string, unknown> = {}): boolean {
    let defaultPrevented = false;
    let propagationStopped = false;
    let immediateStopped = false;
    const ev = {
      type,
      target: this,
      currentTarget: this as unknown,
      defaultPrevented: false,
      preventDefault() {
        defaultPrevented = true;
        this.defaultPrevented = true;
      },
      stopPropagation() {
        propagationStopped = true;
      },
      stopImmediatePropagation() {
        immediateStopped = true;
        propagationStopped = true;
      },
      ...init,
    };

    const path: StubNode[] = [];
    let cur: StubElement | null = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentElement;
    }
    path.push(this.ownerDocument);

    // Capture phase
    for (let i = path.length - 1; i >= 0 && !propagationStopped; i--) {
      const node = path[i];
      ev.currentTarget = node;
      for (const l of node.listeners.get(type) ?? []) {
        if (!l.capture) continue;
        l.fn(ev);
        if (immediateStopped) break;
      }
    }

    // Bubble phase
    for (let i = 0; i < path.length && !propagationStopped; i++) {
      const node = path[i];
      ev.currentTarget = node;
      for (const l of node.listeners.get(type) ?? []) {
        if (l.capture) continue;
        l.fn(ev);
        if (immediateStopped) break;
      }
    }

    return !defaultPrevented;
  }
}

class StubDocument extends StubNode {
  body: StubElement;
  documentElement: StubElement;
  activeElement: StubElement | null = null;
  defaultView: {
    innerWidth: number;
    innerHeight: number;
    listeners: Map<string, Listener[]>;
    addEventListener(type: string, fn: Listener): void;
    removeEventListener(type: string, fn: Listener): void;
    dispatch(type: string): void;
  };

  constructor() {
    super(null as unknown as StubDocument);
    this.ownerDocument = this;
    this.documentElement = new StubElement(this, 'html');
    this.body = new StubElement(this, 'body');
    this.documentElement.appendChild(this.body);
    const winListeners = new Map<string, Listener[]>();
    this.defaultView = {
      innerWidth: 1024,
      innerHeight: 768,
      listeners: winListeners,
      addEventListener(type: string, fn: Listener) {
        winListeners.set(type, [...(winListeners.get(type) ?? []), fn]);
      },
      removeEventListener(type: string, fn: Listener) {
        winListeners.set(type, (winListeners.get(type) ?? []).filter((f) => f !== fn));
      },
      dispatch(type: string) {
        (winListeners.get(type) ?? []).forEach((fn) => fn({ type }));
      },
    };
  }

  createElement(tag: string): StubElement {
    return new StubElement(this, tag);
  }
}

test('mountAccessHistoryPage preserves search input focus and state across update(), handles actions', () => {
  const doc = new StubDocument();
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const opened: Array<{ path: string; headingSlug?: string | null }> = [];
  const removed: string[] = [];
  const cleared: ClearHistoryRange[] = [];

  const handle = mountAccessHistoryPage(
    container as unknown as HTMLElement,
    {
      entries: [
        makeEntry({ id: 'e1', path: 'specs/auth.md', headingSlug: 'oauth', edited: true }),
        makeEntry({ id: 'e2', path: 'specs/missing.md' }),
      ],
      knownPaths: new Set(['specs/auth.md']),
    },
    {
      onOpenEntry: (path, headingSlug) => opened.push({ path, headingSlug }),
      onRemoveEntry: (id) => removed.push(id),
      onClearHistory: (range) => cleared.push(range),
    },
    { searchDebounceMs: 0 },
  );

  const searchInput = container.querySelector('[data-history-search]')!;
  handle.focusSearch();
  assert.equal(doc.activeElement, searchInput);

  // Type search query and toggle edited-only
  searchInput.value = 'auth';
  searchInput.dispatch('input');
  const editedBtn = container.querySelector('[data-history-filter-edited]')!;
  editedBtn.dispatch('click');
  assert.equal(editedBtn.getAttribute('aria-pressed'), 'true');

  // update() replaces body only, keeping the exact same searchInput instance & focus
  handle.update({
    entries: [
      makeEntry({ id: 'e1', path: 'specs/auth.md', headingSlug: 'oauth', edited: true }),
      makeEntry({ id: 'e3', path: 'specs/auth-v2.md', edited: true }),
      makeEntry({ id: 'e4', path: 'specs/other.md', edited: false }),
    ],
    knownPaths: new Set(['specs/auth.md', 'specs/auth-v2.md', 'specs/other.md']),
  });

  assert.equal(container.querySelector('[data-history-search]'), searchInput);
  assert.equal(doc.activeElement, searchInput);
  assert.equal(searchInput.value, 'auth');
  assert.equal(editedBtn.getAttribute('aria-pressed'), 'true');
  assert.match(container.querySelector('.sb-history-body')!.innerHTML, /data-entry-id="e3"/);
  assert.doesNotMatch(container.querySelector('.sb-history-body')!.innerHTML, /data-entry-id="e4"/);

  // Clicking an available entry opens it
  container.querySelector('[data-history-action="open-entry"]')!.dispatch('click');
  assert.deepEqual(opened, [{ path: 'specs/auth.md', headingSlug: 'oauth' }]);

  // Clear search + edited filter and test missing entry click vs remove
  searchInput.value = '';
  searchInput.dispatch('input');
  editedBtn.dispatch('click');
  handle.update({
    entries: [makeEntry({ id: 'e-miss', path: 'specs/gone.md' })],
    knownPaths: new Set(),
  });
  container.querySelector('[data-history-action="open-entry"]')!.dispatch('click');
  assert.equal(opened.length, 1, 'missing entry must not open on click');

  container.querySelector('[data-history-action="remove-entry"]')!.dispatch('click');
  assert.deepEqual(removed, ['e-miss']);

  // Clear history menu
  const clearBtn = container.querySelector('[data-history-clear-btn]')!;
  clearBtn.dispatch('click');
  assert.equal(clearBtn.getAttribute('aria-expanded'), 'true');
  container.querySelector('[data-history-clear-range="today"]')!.dispatch('click');
  assert.deepEqual(cleared, ['today']);
  assert.equal(clearBtn.getAttribute('aria-expanded'), 'false');

  handle.destroy();
});

test('attachNavHistoryMenu opens on contextmenu, caps at 15 items, formats special paths, and closes on outside/Esc/blur', () => {
  const doc = new StubDocument();
  const root = doc.createElement('div');
  root.className = 'sb-root';
  const btn = doc.createElement('button');
  root.appendChild(btn);
  doc.body.appendChild(root);

  const items = [
    { index: 16, entry: { path: '', headingSlug: null } },
    { index: 15, entry: { path: HISTORY_VIEW_PATH, headingSlug: null } },
    ...Array.from({ length: 16 }, (_, i) => ({
      index: 14 - i,
      entry: { path: `docs/sub/spec-${i}.md`, headingSlug: i === 0 ? 'intro' : null },
    })),
  ];

  const jumped: number[] = [];
  let openedFull = 0;

  const menuHandle = attachNavHistoryMenu(btn as unknown as HTMLButtonElement, {
    direction: 'back',
    getItems: () => items,
    onJump: (idx) => jumped.push(idx),
    onOpenFullHistory: () => {
      openedFull += 1;
    },
  });

  btn.dispatch('contextmenu');
  const menu = root.querySelector('.sb-nav-menu');
  assert.ok(menu, 'menu should open on right-click');
  assert.equal(btn.getAttribute('aria-expanded'), 'true');

  // 15 history items + 1 "Show full history (Alt+H)" = 16 menuitem buttons
  const menuButtons = menu.querySelectorAll('[role="menuitem"]');
  assert.equal(menuButtons.length, 16);
  assert.match(menu.innerHTML, /Home/);
  assert.match(menu.innerHTML, /Browsing History/);
  assert.match(menu.innerHTML, /spec-0\.md/);
  assert.match(menu.innerHTML, /#intro/);
  assert.match(menu.innerHTML, /docs\/sub/);
  assert.doesNotMatch(menu.innerHTML, /spec-15\.md/);
  assert.match(menu.innerHTML, /Show full history \(Alt\+H\)/);

  // Select a history item
  menuButtons[2].dispatch('click');
  assert.deepEqual(jumped, [14]);
  assert.equal(root.querySelector('.sb-nav-menu'), null);

  // Reopen and click Show full history
  btn.dispatch('contextmenu');
  root.querySelector('[data-nav-full-history="true"]')!.dispatch('click');
  assert.equal(openedFull, 1);
  assert.equal(root.querySelector('.sb-nav-menu'), null);

  // Close on Escape
  btn.dispatch('contextmenu');
  assert.ok(root.querySelector('.sb-nav-menu'));
  doc.body.dispatch('keydown', { key: 'Escape' });
  assert.equal(root.querySelector('.sb-nav-menu'), null);

  // Close on outside pointerdown
  btn.dispatch('contextmenu');
  assert.ok(root.querySelector('.sb-nav-menu'));
  doc.body.dispatch('pointerdown');
  assert.equal(root.querySelector('.sb-nav-menu'), null);

  // Close on window blur
  btn.dispatch('contextmenu');
  assert.ok(root.querySelector('.sb-nav-menu'));
  doc.defaultView.dispatch('blur');
  assert.equal(root.querySelector('.sb-nav-menu'), null);

  menuHandle.destroy();
});

test('attachNavHistoryMenu opens on 350ms long-press and suppresses trailing click', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });

  const doc = new StubDocument();
  const btn = doc.createElement('button');
  doc.body.appendChild(btn);

  let normalClicks = 0;
  btn.addEventListener('click', () => {
    normalClicks += 1;
  });

  const handle = attachNavHistoryMenu(btn as unknown as HTMLButtonElement, {
    direction: 'forward',
    getItems: () => [{ index: 2, entry: { path: 'docs/next.md', headingSlug: null } }],
    onJump: () => {},
    onOpenFullHistory: () => {},
  });

  // Short press does not open menu and allows normal click
  btn.dispatch('pointerdown', { button: 0 });
  t.mock.timers.tick(200);
  btn.dispatch('pointerup');
  assert.equal(doc.body.querySelector('.sb-nav-menu'), null);
  btn.dispatch('click');
  assert.equal(normalClicks, 1);

  // 350ms hold opens menu and suppresses trailing click
  btn.dispatch('pointerdown', { button: 0 });
  t.mock.timers.tick(350);
  assert.ok(doc.body.querySelector('.sb-nav-menu'));
  btn.dispatch('click');
  assert.equal(normalClicks, 1, 'trailing click after long-press must be suppressed');

  // Next normal click works again
  handle.close();
  btn.dispatch('click');
  assert.equal(normalClicks, 2);

  handle.destroy();
});

test('mountAccessHistoryPage caps visible rows at 100 and loads more on Show more', () => {
  const doc = new StubDocument();
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const entries = Array.from({ length: 125 }, (_, i) =>
    makeEntry({ id: `e-${i}`, path: `specs/file-${i}.md`, visitedAt: NOW - i * 1000 }),
  );
  const knownPaths = new Set(entries.map((e) => e.path));

  const handle = mountAccessHistoryPage(
    container as unknown as HTMLElement,
    { entries, knownPaths },
    {
      onOpenEntry: () => {},
      onRemoveEntry: () => {},
      onClearHistory: () => {},
    },
    { searchDebounceMs: 0 },
  );

  // Initial render is in container.innerHTML; update() populates body.innerHTML in StubElement
  assert.match(container.innerHTML, /data-entry-id="e-0"/);
  assert.match(container.innerHTML, /data-entry-id="e-99"/);
  assert.doesNotMatch(container.innerHTML, /data-entry-id="e-100"/);
  assert.match(container.innerHTML, /Show more \(25 remaining\)/);

  const body = container.querySelector('.sb-history-body')!;
  container.querySelector('[data-history-show-more]')!.dispatch('click');
  assert.match(body.innerHTML, /data-entry-id="e-100"/);
  assert.match(body.innerHTML, /data-entry-id="e-124"/);
  assert.doesNotMatch(body.innerHTML, /data-history-show-more/);

  handle.destroy();
});

test('mountAccessHistoryPage ignores 1-char search and debounces 2+ char search', async () => {
  const doc = new StubDocument();
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const handle = mountAccessHistoryPage(
    container as unknown as HTMLElement,
    {
      entries: [
        makeEntry({ id: 'e1', path: 'specs/auth.md' }),
        makeEntry({ id: 'e2', path: 'specs/billing.md' }),
      ],
      knownPaths: new Set(['specs/auth.md', 'specs/billing.md']),
    },
    {
      onOpenEntry: () => {},
      onRemoveEntry: () => {},
      onClearHistory: () => {},
    },
    { searchDebounceMs: 30 },
  );

  const searchInput = container.querySelector('[data-history-search]')!;
  const body = container.querySelector('.sb-history-body')!;

  // 1-char query does not filter even after debounce (body.innerHTML stays untouched)
  searchInput.value = 'a';
  searchInput.dispatch('input');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(body.innerHTML, '');

  // 2+ char query waits for debounce, then filters
  searchInput.value = 'au';
  searchInput.dispatch('input');
  assert.equal(body.innerHTML, '');
  await new Promise((r) => setTimeout(r, 50));
  assert.match(body.innerHTML, /data-entry-id="e1"/);
  assert.doesNotMatch(body.innerHTML, /data-entry-id="e2"/);

  // Escape clears immediately
  searchInput.dispatch('keydown', { key: 'Escape' });
  assert.equal(searchInput.value, '');
  assert.match(body.innerHTML, /data-entry-id="e2"/);

  handle.destroy();
});

test('mountAccessHistoryPage renders Back button and invokes onClose when clicked', () => {
  const doc = new StubDocument();
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  let closed = 0;
  const handle = mountAccessHistoryPage(
    container as unknown as HTMLElement,
    { entries: [], knownPaths: new Set() },
    {
      onOpenEntry: () => {},
      onRemoveEntry: () => {},
      onClearHistory: () => {},
      onClose: () => {
        closed += 1;
      },
    },
  );

  const backBtn = container.querySelector('[data-history-close]');
  assert.ok(backBtn);
  backBtn.dispatch('click');
  assert.equal(closed, 1);

  handle.destroy();
});

test('toggleHistoryView and closeHistoryView toggle between History and previous page or Home', () => {
  let activePath = 'docs/spec.md';
  let backAvailable = true;
  const calls: string[] = [];

  const host = {
    getActivePath: () => activePath,
    canGoBack: () => backAvailable,
    goBack: () => {
      calls.push('goBack');
      activePath = 'docs/spec.md';
    },
    openHome: () => {
      calls.push('openHome');
      activePath = '';
    },
    openHistory: () => {
      calls.push('openHistory');
      activePath = HISTORY_VIEW_PATH;
    },
  };

  // Clicking toolbar button while on a spec opens History
  toggleHistoryView(host);
  assert.deepEqual(calls, ['openHistory']);
  assert.equal(activePath, HISTORY_VIEW_PATH);

  // Clicking toolbar button again while on History goes back to previous page
  toggleHistoryView(host);
  assert.deepEqual(calls, ['openHistory', 'goBack']);
  assert.equal(activePath, 'docs/spec.md');

  // Closing when on History without back history falls back to Home
  activePath = HISTORY_VIEW_PATH;
  backAvailable = false;
  closeHistoryView(host);
  assert.deepEqual(calls, ['openHistory', 'goBack', 'openHome']);
  assert.equal(activePath, '');
});
