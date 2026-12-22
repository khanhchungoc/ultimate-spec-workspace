import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { renderOpenTabRowHtml, splitTabPath } from '../src/ui/openTabsMenu.ts';

test('splitTabPath splits nested, backslash, and root paths', () => {
  assert.deepEqual(splitTabPath('docs/auth/login.md'), { base: 'login.md', dir: 'docs/auth' });
  assert.deepEqual(splitTabPath('docs\\auth\\login.md'), { base: 'login.md', dir: 'docs\\auth' });
  assert.deepEqual(splitTabPath('README.md'), { base: 'README.md', dir: '' });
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
    false,
  );
  assert.ok(html.includes('is-active'));
  assert.ok(html.includes('aria-current="true"'));
  assert.ok(html.includes('role="menuitem"'));
  assert.ok(html.includes('sb-open-tab-dirty'));
  assert.ok(html.includes('Flow &lt;1&gt;'));
  assert.ok(html.includes('specs/&lt;team&gt;'));
  assert.ok(html.includes('data-tab-id="tab-&quot;1&quot;"'));
  assert.ok(html.includes('data-tab-close="tab-&quot;1&quot;"'));
  assert.ok(!html.includes('<team>'));
});

test('renderOpenTabRowHtml omits role and close button when focusgroup is native and close disabled', () => {
  const html = renderOpenTabRowHtml({ id: 'home', path: '', active: false }, false, true);
  assert.ok(html.includes('>Home<'));
  assert.ok(!html.includes('role="menuitem"'));
  assert.ok(!html.includes('sb-open-tab-close'));
  assert.ok(!html.includes('sb-open-tab-dirty'));
});

test('settings and tab dropdowns share unified styling and tab dropdown prioritizes full filename', () => {
  const historyCss = readFileSync(new URL('../src/styles/access-history.css', import.meta.url), 'utf8');
  const specCss = readFileSync(new URL('../src/styles/spec-browser.css', import.meta.url), 'utf8');

  assert.match(historyCss, /\.sb-nav-menu-item\s*\{[\s\S]*?min-height:\s*30px;[\s\S]*?padding:\s*var\(--space-4\)\s+var\(--space-8\);/);
  assert.match(specCss, /\.sb-more-menu-item\s*\{[\s\S]*?min-height:\s*30px;[\s\S]*?padding:\s*var\(--space-4\)\s+var\(--space-8\);/);
  assert.match(specCss, /\.sb-settings-pop\s*\{[\s\S]*?background:\s*var\(--sb-pop-bg,\s*var\(--sb-popover-bg\)\);/);
  assert.match(specCss, /\.sb-more-menu-item:focus-visible\s*\{[\s\S]*?outline:\s*2px\s+solid\s+var\(--sb-focus\);/);
  assert.match(historyCss, /\.sb-open-tab-row\.is-active\s*\{[\s\S]*?color-mix\(in srgb,\s*var\(--sb-accent\)\s+14%,\s*transparent\);/);
  assert.match(historyCss, /\.sb-open-tab-row\.is-active\s+\.sb-nav-menu-label\s*\{[\s\S]*?color:\s*var\(--sb-accent\);/);
  assert.match(historyCss, /\.sb-open-tabs-menu\s*\{[\s\S]*?max-width:\s*min\(640px,/);
  assert.match(historyCss, /\.sb-nav-menu-label\s*\{[\s\S]*?flex:\s*0\s+0\s+auto;[\s\S]*?max-width:\s*min\(56ch,/);
  assert.match(historyCss, /\.sb-nav-menu-folder\s*\{[\s\S]*?flex:\s*1\s+1\s+0;/);
});
