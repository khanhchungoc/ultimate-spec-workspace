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

test('navigationHistory getBackList, getForwardList, and goTo support jumping across entries', () => {
  const nav = createNavigationHistory();
  assert.deepEqual(nav.getBackList(), []);
  assert.deepEqual(nav.getForwardList(), []);
  assert.equal(nav.goTo(0), null);

  nav.push('a.md');
  nav.push('b.md', 's1');
  nav.push('c.md');
  nav.push('d.md', 's2');

  assert.deepEqual(nav.getBackList(), [
    { index: 2, entry: { path: 'c.md', headingSlug: null } },
    { index: 1, entry: { path: 'b.md', headingSlug: 's1' } },
    { index: 0, entry: { path: 'a.md', headingSlug: null } },
  ]);
  assert.deepEqual(nav.getForwardList(), []);

  assert.deepEqual(nav.goTo(1), { path: 'b.md', headingSlug: 's1' });
  assert.deepEqual(nav.current(), { path: 'b.md', headingSlug: 's1' });
  assert.equal(nav.canGoBack(), true);
  assert.equal(nav.canGoForward(), true);
  assert.deepEqual(nav.getBackList(), [{ index: 0, entry: { path: 'a.md', headingSlug: null } }]);
  assert.deepEqual(nav.getForwardList(), [
    { index: 2, entry: { path: 'c.md', headingSlug: null } },
    { index: 3, entry: { path: 'd.md', headingSlug: 's2' } },
  ]);

  // Out-of-bounds or invalid indices return null without changing current position
  assert.equal(nav.goTo(-1), null);
  assert.equal(nav.goTo(4), null);
  assert.equal(nav.goTo(1.5), null);
  assert.deepEqual(nav.current(), { path: 'b.md', headingSlug: 's1' });

  // Jump forward to tail
  assert.deepEqual(nav.goTo(3), { path: 'd.md', headingSlug: 's2' });
  assert.equal(nav.canGoForward(), false);
  assert.deepEqual(nav.getForwardList(), []);

  // Jump to index 0 and push truncates forward stack
  assert.deepEqual(nav.goTo(0), { path: 'a.md', headingSlug: null });
  nav.push('e.md');
  assert.deepEqual(nav.getBackList(), [{ index: 0, entry: { path: 'a.md', headingSlug: null } }]);
  assert.deepEqual(nav.getForwardList(), []);
});

test('each item on the board is its own page in the history', () => {
  const nav = createNavigationHistory();
  nav.push('__sb_board__', ':all');
  nav.push('__sb_board__', 'epics/a.md');
  nav.push('__sb_board__', 'epics/a.md');
  assert.equal(nav.getBackList().length, 1);
  assert.equal(nav.back()?.headingSlug, ':all');
});

test('navigationHistory keeps the tab of a spec page, and each item of a file is a page of its own', () => {
  const nav = createNavigationHistory();
  nav.push('e.md', null, 'auto');
  nav.push('e.md', null, 'spec');
  assert.equal(nav.canGoBack(), false, 'another tab of the same item is the same page');
  assert.equal(nav.current()?.view, 'spec');
  nav.push('e.md', 'story-1', 'auto');
  assert.deepEqual(nav.back(), { path: 'e.md', headingSlug: null, view: 'spec' });
  assert.deepEqual(nav.forward(), { path: 'e.md', headingSlug: 'story-1', view: 'auto' });
});
