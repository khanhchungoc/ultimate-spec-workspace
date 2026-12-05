import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigationHistory } from '../src/ui/navigationHistory.ts';

test('navigationHistory tracks files, supports back/forward, and avoids duplicate consecutive pushes', () => {
  const nav = createNavigationHistory();
  assert.equal(nav.canGoBack(), false);
  assert.equal(nav.canGoForward(), false);
  assert.equal(nav.current(), null);

  nav.push('specs/a.md');
  nav.push('specs/a.md', 'intro');
  assert.equal(nav.canGoBack(), false);
  assert.deepEqual(nav.current(), { path: 'specs/a.md', headingSlug: 'intro' });

  nav.push('specs/b.md', 'rules');
  nav.push('specs/c.md');
  assert.equal(nav.canGoBack(), true);
  assert.equal(nav.canGoForward(), false);
  assert.deepEqual(nav.peekBack(), { path: 'specs/b.md', headingSlug: 'rules' });

  const back1 = nav.back();
  assert.deepEqual(back1, { path: 'specs/b.md', headingSlug: 'rules' });
  assert.equal(nav.canGoBack(), true);
  assert.equal(nav.canGoForward(), true);
  assert.deepEqual(nav.peekForward(), { path: 'specs/c.md', headingSlug: null });

  const back2 = nav.back();
  assert.deepEqual(back2, { path: 'specs/a.md', headingSlug: 'intro' });
  assert.equal(nav.canGoBack(), false);
  assert.equal(nav.back(), null);

  const fwd1 = nav.forward();
  assert.deepEqual(fwd1, { path: 'specs/b.md', headingSlug: 'rules' });

  // Navigating to a new file from mid-history truncates forward entries
  nav.push('specs/d.md');
  assert.equal(nav.canGoForward(), false);
  assert.equal(nav.forward(), null);
  assert.deepEqual(nav.peekBack(), { path: 'specs/b.md', headingSlug: 'rules' });
});

test('navigationHistory caps stored entries at maxEntries', () => {
  const nav = createNavigationHistory(3);
  nav.push('a.md');
  nav.push('b.md');
  nav.push('c.md');
  nav.push('d.md');

  assert.deepEqual(nav.back(), { path: 'c.md', headingSlug: null });
  assert.deepEqual(nav.back(), { path: 'b.md', headingSlug: null });
  assert.equal(nav.back(), null);
});

test('navigationHistory treats the Home page (empty path) as an entry', () => {
  const nav = createNavigationHistory();
  nav.push('');
  nav.push('');
  assert.deepEqual(nav.current(), { path: '', headingSlug: null });
  nav.push('specs/a.md');
  assert.deepEqual(nav.peekBack(), { path: '', headingSlug: null });
  assert.deepEqual(nav.back(), { path: '', headingSlug: null });
  assert.deepEqual(nav.forward(), { path: 'specs/a.md', headingSlug: null });
});
