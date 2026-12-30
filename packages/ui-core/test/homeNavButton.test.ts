import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_SPECS, BOARD_VIEW_PATH, type SpecModel } from '../src/specView.ts';
import type { SpecSource } from '../src/specSource.ts';
import { iconSvg } from '../src/ui/icons.ts';
import { createHomeNavButton, resolveHomeNavState } from '../src/ui/homeNavButton.ts';

class StubButton {
  private html = '';
  private attrs = new Map<string, string>();
  private clicks: (() => void)[] = [];
  innerHtmlWrites = 0;
  firstElementChild: object | null = null;
  isConnected = true;
  title = '';

  constructor(initialHtml = '') {
    this.html = initialHtml;
    this.firstElementChild = initialHtml ? {} : null;
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(value: string) {
    this.innerHtmlWrites += 1;
    this.html = value;
    this.firstElementChild = value ? {} : null;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  addEventListener(type: string, fn: () => void): void {
    if (type === 'click') this.clicks.push(fn);
  }

  click(): void {
    for (const fn of this.clicks) fn();
  }
}

function makeModel(size: number): SpecModel {
  const items = new Map<string, never>();
  for (let i = 0; i < size; i++) items.set(`SPEC-${i}`, undefined as never);
  return { items } as unknown as SpecModel;
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function setupButton(opts: {
  initialHtml?: string;
  activePath?: string;
  scope?: string;
  model?: SpecModel | null;
  hasSource?: boolean;
  ensureLoaded?: () => Promise<void>;
} = {}) {
  const btn = new StubButton(opts.initialHtml ?? '');
  const session = { activePath: opts.activePath ?? '' };
  let scope = opts.scope ?? ALL_SPECS;
  let model: SpecModel | null = opts.model === undefined ? null : opts.model;
  let navToken = 0;
  const openedScopes: string[] = [];
  let homeOpens = 0;
  let ensureCalls = 0;

  const ctrl = createHomeNavButton(
    btn as unknown as HTMLButtonElement,
    session,
    {
      source: opts.hasSource === false ? null : ({} as SpecSource),
      model: () => model,
      scope: () => scope,
      open: (nextScope) => {
        openedScopes.push(nextScope);
        session.activePath = BOARD_VIEW_PATH;
        scope = nextScope;
      },
      ensureLoaded: async () => {
        ensureCalls += 1;
        await opts.ensureLoaded?.();
      },
    },
    {
      openHome: () => {
        homeOpens += 1;
        session.activePath = '';
      },
      getNavToken: () => navToken,
    }
  );

  return {
    btn,
    session,
    ctrl,
    openedScopes,
    homeOpens: () => homeOpens,
    ensureCalls: () => ensureCalls,
    setModel: (next: SpecModel | null) => {
      model = next;
    },
    setScope: (next: string) => {
      scope = next;
    },
    bumpToken: () => {
      navToken += 1;
    },
  };
}

test('resolveHomeNavState returns blocks/All specs when workspace has specs', () => {
  assert.deepEqual(resolveHomeNavState(true, BOARD_VIEW_PATH, ALL_SPECS), {
    icon: 'blocks',
    label: 'All specs',
    pressed: true,
  });
  assert.deepEqual(resolveHomeNavState(true, 'specs/login.md', ALL_SPECS), {
    icon: 'blocks',
    label: 'All specs',
    pressed: false,
  });
  assert.deepEqual(resolveHomeNavState(true, BOARD_VIEW_PATH, 'EPIC-1'), {
    icon: 'blocks',
    label: 'All specs',
    pressed: false,
  });
  assert.deepEqual(resolveHomeNavState(true, '', ALL_SPECS), {
    icon: 'blocks',
    label: 'All specs',
    pressed: false,
  });
});

test('resolveHomeNavState returns home/Home when workspace has no specs', () => {
  assert.deepEqual(resolveHomeNavState(false, '', ALL_SPECS), {
    icon: 'home',
    label: 'Home',
    pressed: true,
  });
  assert.deepEqual(resolveHomeNavState(false, 'README.md', ALL_SPECS), {
    icon: 'home',
    label: 'Home',
    pressed: false,
  });
  assert.deepEqual(resolveHomeNavState(false, BOARD_VIEW_PATH, ALL_SPECS), {
    icon: 'home',
    label: 'Home',
    pressed: false,
  });
});

test('sync() updates attributes and skips redundant innerHTML writes', () => {
  const { btn, session, ctrl, setModel, setScope } = setupButton({
    initialHtml: iconSvg('home', 16),
    activePath: '',
    model: null,
  });

  ctrl.sync();
  assert.equal(btn.innerHtmlWrites, 0, 'keeps pre-rendered home icon without rewriting DOM');
  assert.equal(btn.title, 'Home');
  assert.equal(btn.getAttribute('aria-label'), 'Home');
  assert.equal(btn.getAttribute('aria-pressed'), 'true');

  ctrl.sync();
  assert.equal(btn.innerHtmlWrites, 0);

  setModel(makeModel(2));
  ctrl.sync();
  assert.equal(btn.innerHtmlWrites, 1);
  assert.equal(btn.innerHTML, iconSvg('blocks', 16));
  assert.equal(btn.title, 'All specs');
  assert.equal(btn.getAttribute('aria-label'), 'All specs');
  assert.equal(btn.getAttribute('aria-pressed'), 'false');

  session.activePath = BOARD_VIEW_PATH;
  setScope(ALL_SPECS);
  ctrl.sync();
  assert.equal(btn.innerHtmlWrites, 1, 'does not rewrite blocks icon when already showing blocks');
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
});

test('click opens All specs when specs exist and no-ops when already on All specs', async () => {
  const { btn, openedScopes, homeOpens, setScope } = setupButton({
    activePath: 'specs/login.md',
    model: makeModel(1),
  });

  btn.click();
  await flushMicrotasks();
  assert.deepEqual(openedScopes, [ALL_SPECS]);
  assert.equal(homeOpens(), 0);

  // Already on ALL_SPECS: second click no-ops.
  btn.click();
  await flushMicrotasks();
  assert.deepEqual(openedScopes, [ALL_SPECS]);

  // On a sub-board scope: click returns to ALL_SPECS.
  setScope('EPIC-1');
  btn.click();
  await flushMicrotasks();
  assert.deepEqual(openedScopes, [ALL_SPECS, ALL_SPECS]);
});

test('click opens Home when no specs exist and no-ops when already on Home', async () => {
  const { btn, openedScopes, homeOpens } = setupButton({
    activePath: 'README.md',
    model: makeModel(0),
  });

  btn.click();
  await flushMicrotasks();
  assert.equal(homeOpens(), 1);
  assert.deepEqual(openedScopes, []);

  // Already on Home: second click no-ops.
  btn.click();
  await flushMicrotasks();
  assert.equal(homeOpens(), 1);
});

test('click awaits ensureLoaded when model is null and ignores duplicate clicks while pending', async () => {
  let resolveLoad!: () => void;
  const loadDone = new Promise<void>((resolve) => {
    resolveLoad = resolve;
  });
  const ctx = setupButton({
    activePath: 'config.json',
    model: null,
    ensureLoaded: async () => {
      await loadDone;
      ctx.setModel(makeModel(3));
    },
  });

  ctx.btn.click();
  ctx.btn.click();
  assert.equal(ctx.ensureCalls(), 1, 'duplicate click ignored while loading');
  assert.equal(ctx.btn.getAttribute('aria-busy'), 'true');
  assert.deepEqual(ctx.openedScopes, []);

  resolveLoad();
  await flushMicrotasks();
  assert.equal(ctx.btn.getAttribute('aria-busy'), null);
  assert.deepEqual(ctx.openedScopes, [ALL_SPECS]);
});

test('click opens Home when ensureLoaded finds zero specs', async () => {
  const ctx = setupButton({
    activePath: 'notes.txt',
    model: null,
    ensureLoaded: async () => {
      ctx.setModel(makeModel(0));
    },
  });

  ctx.btn.click();
  await flushMicrotasks();
  assert.equal(ctx.ensureCalls(), 1);
  assert.equal(ctx.homeOpens(), 1);
  assert.deepEqual(ctx.openedScopes, []);
});

test('click aborts navigation if activePath, scope, or navToken changes during ensureLoaded', async () => {
  for (const kind of ['path', 'scope', 'token'] as const) {
    let resolveLoad!: () => void;
    const loadDone = new Promise<void>((resolve) => {
      resolveLoad = resolve;
    });
    const ctx = setupButton({
      activePath: 'specs/a.md',
      scope: ALL_SPECS,
      model: null,
      ensureLoaded: async () => {
        await loadDone;
        ctx.setModel(makeModel(2));
      },
    });

    ctx.btn.click();
    if (kind === 'path') ctx.session.activePath = 'specs/b.md';
    else if (kind === 'scope') ctx.setScope('EPIC-1');
    else ctx.bumpToken();

    resolveLoad();
    await flushMicrotasks();

    assert.deepEqual(ctx.openedScopes, [], `aborts board.open when ${kind} changed`);
    assert.equal(ctx.homeOpens(), 0, `aborts openHome when ${kind} changed`);
    assert.equal(ctx.btn.getAttribute('aria-label'), 'All specs', 'still syncs button state');
  }
});
