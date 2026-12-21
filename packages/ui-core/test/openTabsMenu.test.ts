import assert from 'node:assert/strict';
import test from 'node:test';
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
