import assert from 'node:assert/strict';
import test from 'node:test';
import { SPEC_FOLDERS_VIEW_PATH } from '../../shared/src/specs.ts';
import type { GitCommitInfo, GitLogResult, GitWorkingChange, StorageAdapter } from '../src/adapter.ts';
import { HISTORY_VIEW_PATH } from '../src/accessHistory.ts';
import { SEARCH_VIEW_PATH } from '../src/search.ts';
import { BOARD_VIEW_PATH } from '../src/specView.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import {
  createQuickDiffPill,
  shouldShowQuickDiffButton,
  type QuickDiffVisibilityInput,
} from '../src/ui/quickDiffPill.ts';

const commit = (hash: string): GitCommitInfo => ({
  hash,
  shortHash: hash.slice(0, 7),
  authorName: 'Ana',
  authorDate: '2026-01-01T00:00:00Z',
  subject: `Commit ${hash}`,
});

const dirtyLog = (commits: GitCommitInfo[] = [commit('abc1234')]): GitLogResult => ({
  status: 'ok',
  commits,
  changedSinceHead: true,
  hasMore: false,
});

const cleanLog = (commits: GitCommitInfo[] = [commit('abc1234')]): GitLogResult => ({
  status: 'ok',
  commits,
  changedSinceHead: false,
  hasMore: false,
});

function baseVisibilityInput(overrides: Partial<QuickDiffVisibilityInput> = {}): QuickDiffVisibilityInput {
  return {
    hasGitHistory: true,
    activePath: 'specs/auth.md',
    isDocumentView: true,
    isRawDocMode: false,
    isReviewMode: false,
    hasCompareSession: false,
    log: dirtyLog(),
    dismissed: false,
    ...overrides,
  };
}

class StubEl {
  tagName: string;
  className = '';
  type = '';
  hidden = false;
  disabled = false;
  title = '';
  innerHTML = '';
  style: { display: string } = { display: '' };
  children: StubEl[] = [];
  attrs = new Map<string, string>();
  listeners = new Map<string, Set<() => void>>();
  ownerDocument: StubDoc;
  parent: StubEl | null = null;

  constructor(tag: string, ownerDocument: StubDoc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }

  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }

  append(...nodes: StubEl[]): void {
    for (const n of nodes) {
      n.parent = this;
      this.children.push(n);
    }
  }

  appendChild(node: StubEl): StubEl {
    node.parent = this;
    this.children.push(node);
    return node;
  }

  addEventListener(event: string, fn: () => void): void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(fn);
    this.listeners.set(event, set);
  }

  removeEventListener(event: string, fn: () => void): void {
    this.listeners.get(event)?.delete(fn);
  }

  click(): void {
    if (this.disabled) return;
    for (const fn of this.listeners.get('click') ?? []) fn();
  }

  remove(): void {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
}

class StubDoc {
  createElement(tag: string): StubEl {
    return new StubEl(tag, this);
  }
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => queueMicrotask(resolve));
}

function setupPill(options: {
  gitHistory?: boolean;
  getLog?: (path: string) => Promise<GitLogResult>;
  enterSinceHead?: (c: GitCommitInfo) => Promise<void>;
  isDocumentView?: () => boolean;
  isReviewMode?: () => boolean;
} = {}) {
  const doc = new StubDoc();
  const rootEl = doc.createElement('div');
  const session = createAppSession();
  session.activePath = 'specs/auth.md';
  let statusCb: ((changes: GitWorkingChange[]) => void) | null = null;
  let documentView = true;

  const adapter = {
    capabilities: { gitHistory: options.gitHistory ?? true },
    git: {
      getLog: options.getLog ?? (async () => dirtyLog()),
      onStatusChanged: (cb: (changes: GitWorkingChange[]) => void) => {
        statusCb = cb;
        return () => {
          statusCb = null;
        };
      },
    },
  } as unknown as StorageAdapter;

  const pill = createQuickDiffPill(session, {
    adapter,
    rootEl: rootEl as unknown as HTMLElement,
    enterSinceHead: options.enterSinceHead ?? (async () => {}),
    isDocumentView: options.isDocumentView ?? (() => documentView),
    isReviewMode: options.isReviewMode ?? (() => session.reviewMode),
  });

  const pillEl = rootEl.children[0]!;
  const [actionBtn, dismissBtn] = pillEl.children;

  return {
    session,
    rootEl,
    pillEl,
    actionBtn,
    dismissBtn,
    pill,
    setDocumentView: (on: boolean) => {
      documentView = on;
    },
    emitGitStatus: (changes: GitWorkingChange[] = []) => statusCb?.(changes),
  };
}

test('shouldShowQuickDiffButton enforces all visibility rules', () => {
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput()), true);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ activePath: 'specs/auth.markdown' })), true);

  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ log: cleanLog() })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ log: cleanLog([]) })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ log: dirtyLog([]) })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ log: null })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ log: { status: 'not-repo' } })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ log: { status: 'no-git' } })), false);

  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ hasGitHistory: false })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ activePath: '' })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ activePath: 'src/index.ts' })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ activePath: 'notes.txt' })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ activePath: 'flow.mmd' })), false);

  for (const special of [BOARD_VIEW_PATH, SEARCH_VIEW_PATH, HISTORY_VIEW_PATH, SPEC_FOLDERS_VIEW_PATH]) {
    assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ activePath: special })), false);
  }

  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ isDocumentView: false })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ isRawDocMode: true })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ isReviewMode: true })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ hasCompareSession: true })), false);
  assert.equal(shouldShowQuickDiffButton(baseVisibilityInput({ dismissed: true })), false);
});

test('createQuickDiffPill mounts valid non-nested button structure and toggles visibility via refresh/syncVisibility', async () => {
  let currentLog: GitLogResult = dirtyLog();
  const ctx = setupPill({ getLog: async () => currentLog });

  assert.equal(ctx.pillEl.tagName, 'DIV');
  assert.equal(ctx.pillEl.className, 'sb-quick-diff-pill');
  assert.equal(ctx.pillEl.hidden, true);
  assert.equal(ctx.actionBtn.tagName, 'BUTTON');
  assert.equal(ctx.actionBtn.className, 'sb-quick-diff-action');
  assert.equal(ctx.actionBtn.getAttribute('aria-label'), 'Show changes');
  assert.equal(ctx.dismissBtn.tagName, 'BUTTON');
  assert.equal(ctx.dismissBtn.className, 'sb-quick-diff-dismiss');
  assert.equal(ctx.dismissBtn.getAttribute('aria-label'), 'Dismiss');

  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, false);
  assert.equal(ctx.pillEl.style.display, '');

  ctx.session.isRawDocMode = true;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, true);
  assert.equal(ctx.pillEl.style.display, 'none');

  ctx.session.isRawDocMode = false;
  ctx.session.reviewMode = true;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, true);

  ctx.session.reviewMode = false;
  ctx.setDocumentView(false);
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, true);

  ctx.setDocumentView(true);
  ctx.session.compareSession = {
    hash: 'abc1234',
    shortHash: 'abc1234',
    label: 'Last commit',
    baseText: '',
    isCommitCompare: false,
  };
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, true);

  ctx.session.compareSession = null;
  ctx.pill.syncVisibility();
  assert.equal(ctx.pillEl.hidden, false);

  currentLog = cleanLog();
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  ctx.session.activePath = 'src/app.ts';
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);
});

test('clicking action enters compare mode with latest commit and guards against double-click', async () => {
  const latest = commit('head-999');
  const calls: GitCommitInfo[] = [];
  let resolveEnter!: () => void;
  const ctx = setupPill({
    getLog: async () => dirtyLog([latest, commit('older-111')]),
    enterSinceHead: (c) => {
      calls.push(c);
      return new Promise<void>((resolve) => {
        resolveEnter = resolve;
      });
    },
  });

  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, false);

  ctx.actionBtn.click();
  ctx.actionBtn.click();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hash, 'head-999');
  assert.equal(ctx.actionBtn.disabled, true);
  assert.equal(ctx.dismissBtn.disabled, true);

  resolveEnter();
  await flushMicrotasks();
  assert.equal(ctx.actionBtn.disabled, false);
  assert.equal(ctx.dismissBtn.disabled, false);
});

test('dismiss hides pill for active path and resets once file becomes clean', async () => {
  let currentLog: GitLogResult = dirtyLog();
  const ctx = setupPill({ getLog: async () => currentLog });

  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, false);

  ctx.dismissBtn.click();
  assert.equal(ctx.pillEl.hidden, true);

  // Stays dismissed on refresh while still dirty.
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  // Another file is unaffected.
  ctx.session.activePath = 'specs/other.md';
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, false);

  // Switching back stays dismissed while still dirty.
  ctx.session.activePath = 'specs/auth.md';
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  // Observing clean state clears dismissal, so later edits show pill again.
  currentLog = cleanLog();
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  currentLog = dirtyLog();
  ctx.pill.refresh();
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, false);
});

test('onStatusChanged debounces getLog refreshes and destroy cleans up listeners', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let calls = 0;
    let currentLog: GitLogResult = cleanLog();
    const ctx = setupPill({
      getLog: async () => {
        calls += 1;
        return currentLog;
      },
    });

    ctx.pill.refresh();
    await flushMicrotasks();
    assert.equal(calls, 1);
    assert.equal(ctx.pillEl.hidden, true);

    currentLog = dirtyLog();
    ctx.emitGitStatus([{ path: 'specs/auth.md', status: 'modified', staged: false }]);
    ctx.emitGitStatus([{ path: 'specs/auth.md', status: 'modified', staged: false }]);
    t.mock.timers.tick(119);
    await flushMicrotasks();
    assert.equal(calls, 1);

    t.mock.timers.tick(1);
    await flushMicrotasks();
    assert.equal(calls, 2);
    assert.equal(ctx.pillEl.hidden, false);

    ctx.pill.destroy();
    assert.equal(ctx.rootEl.children.length, 0);
    ctx.emitGitStatus([]);
    t.mock.timers.tick(200);
    await flushMicrotasks();
    assert.equal(calls, 2);
  } finally {
    t.mock.timers.reset();
  }
});

test('ignores stale async getLog responses after switching files or issuing a newer refresh', async () => {
  const pending = new Map<string, Array<(log: GitLogResult) => void>>();
  const ctx = setupPill({
    getLog: (path) =>
      new Promise<GitLogResult>((resolve) => {
        const list = pending.get(path) ?? [];
        list.push(resolve);
        pending.set(path, list);
      }),
  });

  // Start request for a.md, then switch to b.md before a.md resolves.
  ctx.session.activePath = 'specs/a.md';
  ctx.pill.refresh();
  ctx.session.activePath = 'specs/b.md';
  ctx.pill.refresh();

  pending.get('specs/a.md')![0](dirtyLog([commit('from-a')]));
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  pending.get('specs/b.md')![0](cleanLog());
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  // Overlapping requests on same file: stale dirty response must not overwrite newer clean response.
  ctx.pill.refresh();
  ctx.pill.refresh();
  const resolvers = pending.get('specs/b.md')!;
  resolvers[2](cleanLog());
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);

  resolvers[1](dirtyLog([commit('stale-b')]));
  await flushMicrotasks();
  assert.equal(ctx.pillEl.hidden, true);
});
