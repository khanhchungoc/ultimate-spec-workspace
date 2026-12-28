import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { OpenTabItem, StorageAdapter } from '../src/adapter.ts';
import { attachAdapterTabsMenu, formatOpenTabCountBadge, renderOpenTabRowHtml, splitTabPath } from '../src/ui/openTabsMenu.ts';
import { StubEl } from './stubDom.ts';

test('splitTabPath splits nested, backslash, and root paths', () => {
  assert.deepEqual(splitTabPath('docs/auth/login.md'), { base: 'login.md', dir: 'docs/auth' });
  assert.deepEqual(splitTabPath('docs\\auth\\login.md'), { base: 'login.md', dir: 'docs\\auth' });
  assert.deepEqual(splitTabPath('README.md'), { base: 'README.md', dir: '' });
});

test('formatOpenTabCountBadge shows the count, and names it from 2 tabs', () => {
  assert.deepEqual(formatOpenTabCountBadge(0), { text: '0', label: 'Open tabs' });
  assert.deepEqual(formatOpenTabCountBadge(1), { text: '1', label: 'Open tabs' });
  assert.deepEqual(formatOpenTabCountBadge(2), { text: '2', label: 'Open tabs (2)' });
  assert.deepEqual(formatOpenTabCountBadge(7), { text: '7', label: 'Open tabs (7)' });
});

test('renderOpenTabRowHtml escapes dynamic values and renders active/dirty/close states', () => {
  const html = renderOpenTabRowHtml(
    {
      id: 'tab-"1"',
      path: 'specs/<team>/flow.md',
      title: 'Flow <1>',
      active: true,
      dirty: true,
    },
    true,
  );
  assert.ok(html.includes('is-active'));
  assert.ok(html.includes('aria-current="true"'));
  assert.ok(html.includes('role="none"'));
  assert.equal(html.match(/role="menuitem"/g)?.length, 2, 'the tab and its close button are both menu items');
  assert.ok(html.includes('sb-open-tab-dirty'));
  assert.ok(html.includes('Flow &lt;1&gt;'));
  assert.ok(html.includes('specs/&lt;team&gt;'));
  assert.ok(html.includes('data-tab-id="tab-&quot;1&quot;"'));
  assert.ok(html.includes('data-tab-close="tab-&quot;1&quot;"'));
  assert.ok(!html.includes('<team>'));
});

test('renderOpenTabRowHtml omits the close button when close is disabled', () => {
  const html = renderOpenTabRowHtml({ id: 'home', path: '', active: false }, false);
  assert.ok(html.includes('>Home<'));
  assert.ok(!html.includes('sb-open-tab-close'));
  assert.ok(!html.includes('sb-open-tab-dirty'));
});

test('renderOpenTabRowHtml omits the close button for a tab the host cannot close', () => {
  const tab = { id: 'remote:1', path: 'a.md', canClose: false };
  assert.ok(!renderOpenTabRowHtml(tab, true).includes('sb-open-tab-close'));
  assert.ok(renderOpenTabRowHtml({ ...tab, canClose: undefined }, true).includes('sb-open-tab-close'));
});

test('settings and tab dropdowns share unified styling and tab dropdown prioritizes full filename', () => {
  const historyCss = readFileSync(new URL('../src/styles/access-history.css', import.meta.url), 'utf8');
  const sharedCss = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');

  assert.match(sharedCss, /\.sb-menu-item\s*\{[\s\S]*?min-height:\s*28px;[\s\S]*?padding:\s*var\(--space-4\)\s+var\(--space-8\);/);
  assert.match(sharedCss, /\.sb-menu-item:focus-visible\s*\{[\s\S]*?outline:\s*2px\s+solid\s+var\(--sb-focus\);/);
  assert.match(historyCss, /\.sb-open-tab-row\.is-active\s*\{[\s\S]*?color-mix\(in srgb,\s*var\(--sb-accent\)\s+14%,\s*transparent\);/);
  assert.match(historyCss, /\.sb-open-tab-row\.is-active\s+\.sb-nav-menu-label\s*\{[\s\S]*?color:\s*var\(--sb-fg\);/);
  assert.match(historyCss, /\.sb-open-tabs-menu\s*\{[\s\S]*?max-width:\s*min\(640px,/);
  assert.match(historyCss, /\.sb-nav-menu-label\s*\{[\s\S]*?flex:\s*0\s+0\s+auto;[\s\S]*?max-width:\s*min\(56ch,/);
  assert.match(historyCss, /\.sb-nav-menu-folder\s*\{[\s\S]*?flex:\s*1\s+1\s+0;/);
  assert.match(historyCss, /\.sb-open-tab-dirty\s*\{[\s\S]*?width:\s*8px;[\s\S]*?height:\s*8px;[\s\S]*?background:\s*var\(--sb-alert-warning\);/);
});

/** The menu of a host with the given tabs, opened by a click. */
async function openMenu(host: Partial<StorageAdapter>) {
  const made: StubEl[] = [];
  const doc = {
    createElement: () => made[made.push(new StubEl(doc)) - 1],
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
  };
  const btn = new StubEl(doc);
  attachAdapterTabsMenu(btn as unknown as HTMLButtonElement, { switchToTab: async () => {}, ...host } as StorageAdapter);
  btn.fire('click', { stopPropagation() {}, detail: 1 });
  await new Promise((r) => setImmediate(r));
  const menu = made[0];
  const list = menu.querySelector('.sb-open-tabs-list');
  const click = (cls: string) => {
    const target = { closest: (sel: string) => (sel === cls ? target : null) };
    menu.fire('click', { target });
  };
  return { btn, menu, list, click };
}

const oneTab: OpenTabItem = { id: 'a', path: 'a.md', title: 'a.md', active: true };

test('the button shows "1" for one tab, and "New tab" asks the host for Home', async () => {
  const opened: string[] = [];
  const m = await openMenu({ getOpenTabs: async () => [oneTab], openInNewTab: async (path) => void opened.push(path) });
  assert.equal(m.btn.querySelector('.sb-open-tabs-count').textContent, '1');
  assert.match(m.list.innerHTML, /sb-open-tab-new/);
  m.click('.sb-open-tab-new');
  assert.deepEqual(opened, ['']);
  assert.equal(m.btn.getAttribute('aria-expanded'), 'false');
});

test('"New tab" stays on an empty or failed list, and is absent without openInNewTab', async () => {
  const openInNewTab = async () => {};
  for (const getOpenTabs of [async () => [], () => Promise.reject(new Error('no'))]) {
    const m = await openMenu({ getOpenTabs, openInNewTab });
    assert.match(m.list.innerHTML, /sb-open-tab-new/);
    assert.equal(m.list.getAttribute('role'), 'menu');
  }
  const none = await openMenu({ getOpenTabs: async () => [oneTab] });
  assert.doesNotMatch(none.list.innerHTML, /sb-open-tab-new/);
});
