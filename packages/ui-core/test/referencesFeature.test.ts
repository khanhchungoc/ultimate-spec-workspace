import test from 'node:test';
import assert from 'node:assert/strict';
import type { FindReferencesResult, StorageAdapter } from '../src/adapter.ts';
import { createAppSession } from '../src/ui/appSession.ts';
import { createReferencesFeature } from '../src/ui/referencesFeature.ts';
import { StubEl } from './stubDom.ts';

class RefTabBtnStub extends StubEl {
  spinnerCount = 0;
  badgeText: string | null = null;

  override querySelector(sel: string): StubEl {
    if (sel === '.sb-rp-tab-spinner') {
      const present = this.spinnerCount > 0;
      return {
        remove: () => {
          this.spinnerCount = 0;
        },
        exists: present,
      } as unknown as StubEl;
    }
    if (sel === '.sb-right-panel-tab-count') {
      return {
        remove: () => {
          this.badgeText = null;
        },
      } as unknown as StubEl;
    }
    return super.querySelector(sel);
  }

  insertAdjacentHTML(_pos: string, html: string): void {
    if (html.includes('sb-rp-tab-spinner')) this.spinnerCount++;
    const countMatch = html.match(/class="sb-right-panel-tab-count">([^<]+)</);
    if (countMatch) this.badgeText = countMatch[1];
  }
}

class RefPanelStub extends StubEl {
  tabBtn = new RefTabBtnStub();

  override querySelector(sel: string): StubEl {
    if (sel === '#sb-rp-tab-references') return this.tabBtn;
    return super.querySelector(sel);
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function makeTarget(attrs: Record<string, string | undefined>, dataset: Record<string, string> = {}) {
  return {
    closest(selector: string) {
      const key = selector.replace(/^\[|\]$/g, '');
      if (key in attrs && attrs[key] !== undefined) {
        return { dataset };
      }
      return null;
    },
  };
}

function createHarness(
  findReferences?: StorageAdapter['findReferences'],
  initialOpen = true
) {
  const session = createAppSession();
  session.activePath = 'specs/auth.md';
  const rightPanelEl = new RefPanelStub();
  const paneEl = new StubEl();
  let panelOpen = initialOpen;
  const openedRefs: Array<{ path: string; line: number }> = [];

  const adapter = {
    capabilities: { gitHistory: false, gitFetch: false, gitPush: false },
    findReferences,
  } as unknown as StorageAdapter;

  const feature = createReferencesFeature(session, {
    adapter,
    rightPanelEl: rightPanelEl as unknown as HTMLElement,
    isPanelOpen: () => panelOpen,
    openReference: (path, line) => openedRefs.push({ path, line }),
  });

  feature.mountPane(paneEl as unknown as HTMLElement);

  return {
    session,
    rightPanelEl,
    paneEl,
    feature,
    openedRefs,
    setOpen(next: boolean) {
      panelOpen = next;
    },
  };
}

test('runs background scan only when right sidebar is open and starts immediately when opened', async () => {
  const calls: string[] = [];
  const d = deferred<FindReferencesResult>();
  const h = createHarness(async (relPath) => {
    calls.push(relPath);
    return d.promise;
  }, false);

  h.feature.sync();
  assert.deepEqual(calls, []);
  assert.equal(h.rightPanelEl.tabBtn.spinnerCount, 0);

  h.setOpen(true);
  h.feature.sync();
  assert.deepEqual(calls, ['specs/auth.md']);
  assert.equal(h.rightPanelEl.tabBtn.spinnerCount, 1);
  assert.match(h.paneEl.innerHTML, /Scanning files for references/);

  d.resolve({
    groups: [{ path: 'docs/intro.md', matches: [{ line: 12, snippet: 'See [auth](../specs/auth.md#flow)', targetFragment: 'flow' }] }],
    totalMatches: 1,
  });
  await flushMicrotasks();

  assert.equal(h.rightPanelEl.tabBtn.spinnerCount, 0);
  assert.equal(h.rightPanelEl.tabBtn.badgeText, '1');
  assert.match(h.paneEl.innerHTML, /Files that link here/);
  assert.match(h.paneEl.innerHTML, /intro\.md/);
  assert.match(h.paneEl.innerHTML, />docs</);
  assert.match(h.paneEl.innerHTML, /data-ref-line="12"/);
});

test('lists one row for each file, at its lowest line, and the badge counts files', async () => {
  const h = createHarness(async () => ({
    groups: [
      { path: 'docs/a.md', matches: [{ line: 30, snippet: 'x' }, { line: 4, snippet: 'y' }, { line: 9, snippet: 'z' }] },
      { path: 'b.md', matches: [{ line: 2, snippet: 'x' }] },
    ],
    totalMatches: 4,
  }));
  h.feature.sync();
  await flushMicrotasks();
  assert.equal(h.paneEl.innerHTML.match(/class="sb-refs-file"/g)?.length, 2);
  assert.match(h.paneEl.innerHTML, /data-ref-path="docs\/a\.md" data-ref-line="4"/);
  assert.equal(h.rightPanelEl.tabBtn.badgeText, '2');
});

test('keeps the old list on screen while it scans again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending: Array<ReturnType<typeof deferred<FindReferencesResult>>> = [];
  const h = createHarness(async () => {
    const d = deferred<FindReferencesResult>();
    pending.push(d);
    return d.promise;
  });
  h.feature.sync();
  pending[0].resolve({ groups: [{ path: 'old.md', matches: [{ line: 1, snippet: 'x' }] }], totalMatches: 1 });
  await flushMicrotasks();

  h.feature.invalidate(['docs/other.md']);
  t.mock.timers.tick(450);
  assert.equal(pending.length, 2);
  assert.match(h.paneEl.innerHTML, /old\.md/);
  assert.doesNotMatch(h.paneEl.innerHTML, /Scanning files/);
  assert.equal(h.rightPanelEl.tabBtn.badgeText, '1');
});

test('scans again when the file list changes, and not when it is the same', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let scans = 0;
  const h = createHarness(async () => {
    scans++;
    return { groups: [], totalMatches: 0 };
  });
  h.feature.sync();
  await flushMicrotasks();

  h.feature.invalidateTree(['specs/auth.md', 'a.md'], ['a.md', 'specs/auth.md']);
  t.mock.timers.tick(500);
  await flushMicrotasks();
  assert.equal(scans, 1);

  h.feature.invalidateTree(['specs/auth.md'], ['specs/auth.md', 'new.md']);
  t.mock.timers.tick(450);
  await flushMicrotasks();
  assert.equal(scans, 2);

  h.feature.invalidateTree(['specs/auth.md', 'new.md'], ['specs/auth.md']);
  t.mock.timers.tick(450);
  await flushMicrotasks();
  assert.equal(scans, 3);
});

test('caps tab count badge at 99+ and hides it when no file links here', async () => {
  const h = createHarness(async (relPath) => {
    if (relPath === 'specs/many.md') {
      return {
        groups: Array.from({ length: 120 }, (_, i) => ({ path: `docs/${i}.md`, matches: [{ line: 1, snippet: 'ref' }] })),
        totalMatches: 120,
      };
    }
    return { groups: [], totalMatches: 0 };
  });

  h.session.activePath = 'specs/many.md';
  h.feature.sync();
  await flushMicrotasks();
  assert.equal(h.rightPanelEl.tabBtn.badgeText, '99+');
  assert.match(h.feature.tabBadgeHtml(), />99\+</);

  h.session.activePath = 'specs/none.md';
  h.feature.sync();
  await flushMicrotasks();
  assert.equal(h.rightPanelEl.tabBtn.badgeText, null);
  assert.equal(h.feature.tabBadgeHtml(), '');
  assert.match(h.paneEl.innerHTML, /No files link here yet/);
});

test('cancels in-flight scan on file switch or sidebar close and ignores stale responses', async () => {
  const signals: AbortSignal[] = [];
  const pending: Array<ReturnType<typeof deferred<FindReferencesResult>>> = [];
  const h = createHarness(async (_relPath, opts) => {
    if (opts?.signal) signals.push(opts.signal);
    const d = deferred<FindReferencesResult>();
    pending.push(d);
    return d.promise;
  });

  h.feature.sync();
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);

  // Switching files mid-scan aborts scan #1 and starts scan #2.
  h.session.activePath = 'specs/second.md';
  h.feature.sync();
  assert.equal(signals[0].aborted, true);
  assert.equal(signals.length, 2);
  assert.equal(signals[1].aborted, false);

  // Stale resolution from scan #1 must not overwrite scan #2.
  pending[0].resolve({
    groups: [{ path: 'stale.md', matches: [{ line: 1, snippet: 'stale' }] }],
    totalMatches: 1,
  });
  await Promise.resolve();
  assert.equal(h.rightPanelEl.tabBtn.spinnerCount, 1);
  assert.equal(h.rightPanelEl.tabBtn.badgeText, null);

  // Closing the right sidebar aborts scan #2 and reverts to idle so reopening restarts it.
  h.setOpen(false);
  h.feature.sync();
  assert.equal(signals[1].aborted, true);
  assert.equal(h.rightPanelEl.tabBtn.spinnerCount, 0);

  h.setOpen(true);
  h.feature.sync();
  assert.equal(signals.length, 3);
  pending[2].resolve({
    groups: [{ path: 'fresh.md', matches: [{ line: 4, snippet: 'fresh link' }] }],
    totalMatches: 1,
  });
  await flushMicrotasks();
  assert.equal(h.rightPanelEl.tabBtn.badgeText, '1');
  assert.match(h.paneEl.innerHTML, /fresh\.md/);
});

test('shows error state with retry and navigates when a match is clicked', async () => {
  let attempt = 0;
  const h = createHarness(async () => {
    attempt++;
    if (attempt === 1) throw new Error('Disk timeout');
    return {
      groups: [{ path: 'guides/setup.md', matches: [{ line: 27, snippet: '[auth](../specs/auth.md)' }] }],
      totalMatches: 1,
    };
  });

  h.feature.sync();
  await flushMicrotasks();
  assert.match(h.paneEl.innerHTML, /Could not scan references\. Disk timeout/);
  assert.match(h.paneEl.innerHTML, /data-refs-retry/);
  assert.equal(h.rightPanelEl.tabBtn.spinnerCount, 0);
  assert.equal(h.rightPanelEl.tabBtn.badgeText, null);

  // Click Retry
  h.paneEl.fire('click', { target: makeTarget({ 'data-refs-retry': '' }) });
  await flushMicrotasks();
  assert.equal(attempt, 2);
  assert.equal(h.rightPanelEl.tabBtn.badgeText, '1');

  // Click match row
  h.paneEl.fire('click', {
    target: makeTarget({ 'data-ref-path': 'guides/setup.md' }, { refPath: 'guides/setup.md', refLine: '27' }),
  });
  assert.deepEqual(h.openedRefs, [{ path: 'guides/setup.md', line: 27 }]);
});

test('skips non-linking invalidate events and debounces refresh for linking file changes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let scans = 0;
  const h = createHarness(async () => {
    scans++;
    return { groups: [], totalMatches: 0 };
  });

  h.feature.sync();
  await Promise.resolve();
  assert.equal(scans, 1);

  h.feature.invalidate(['assets/logo.png', 'specs/auth.md']);
  t.mock.timers.tick(500);
  await Promise.resolve();
  assert.equal(scans, 1);

  h.feature.invalidate(['docs/other.md']);
  t.mock.timers.tick(450);
  await Promise.resolve();
  assert.equal(scans, 2);
});
