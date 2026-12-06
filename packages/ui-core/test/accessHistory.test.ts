import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_HISTORY_DEDUPE_WINDOW_MS,
  ACCESS_HISTORY_MAX_ENTRIES,
  ACCESS_HISTORY_RETENTION_MS,
  HISTORY_VIEW_PATH,
  clearHistoryByRange,
  deriveRecentPaths,
  filterHistoryEntries,
  followMovesInAccessHistory,
  formatVisitTime,
  groupHistoryByDate,
  markVisitEdited,
  recordVisit,
  removeHistoryEntry,
  type AccessHistoryEntry,
} from '../src/accessHistory.ts';

test('recordVisit normalizes paths, ignores empty/history sentinel, and creates unique ids', () => {
  let entries = recordVisit([], { path: '', now: 1000 });
  assert.deepEqual(entries, []);

  entries = recordVisit(entries, { path: '/', now: 1000 });
  assert.deepEqual(entries, []);

  entries = recordVisit(entries, { path: HISTORY_VIEW_PATH, now: 1000 });
  assert.deepEqual(entries, []);

  entries = recordVisit(entries, { path: '/\\__sb_history__/', now: 1000 });
  assert.deepEqual(entries, []);

  entries = recordVisit(entries, { path: '\\specs\\\\auth.md\\', now: 1000 });
  entries = recordVisit(entries, { path: '/specs/billing.md', headingSlug: 'fees', now: 1000 });

  assert.equal(entries.length, 2);
  assert.equal(entries[0].path, 'specs/billing.md');
  assert.equal(entries[0].headingSlug, 'fees');
  assert.equal(entries[1].path, 'specs/auth.md');
  assert.equal(entries[1].headingSlug ?? null, null);
  assert.notEqual(entries[0].id, entries[1].id);
});

test('recordVisit deduplicates matching path and headingSlug within window and preserves edited', () => {
  const t0 = 1_000_000;
  let entries = recordVisit([], { path: 'specs/a.md', headingSlug: null, now: t0 });
  entries = markVisitEdited(entries, 'specs/a.md', t0 + 100);
  const editedId = entries[0].id;

  entries = recordVisit(entries, { path: 'specs/b.md', now: t0 + 200 });
  assert.equal(entries[0].path, 'specs/b.md');

  // Revisit specs/a.md exactly at the dedupe boundary: updates visitedAt, keeps id & edited, moves to front
  const tBoundary = t0 + 100 + ACCESS_HISTORY_DEDUPE_WINDOW_MS;
  entries = recordVisit(entries, { path: 'specs/a.md', now: tBoundary });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, editedId);
  assert.equal(entries[0].visitedAt, tBoundary);
  assert.equal(entries[0].edited, true);

  // Different headingSlug is treated as a separate visit even inside the dedupe window
  entries = recordVisit(entries, { path: 'specs/a.md', headingSlug: 'rules', now: tBoundary + 10 });
  assert.equal(entries.length, 3);
  assert.equal(entries[0].headingSlug, 'rules');

  // Outside dedupe window creates a new entry
  entries = recordVisit(entries, {
    path: 'specs/a.md',
    now: tBoundary + ACCESS_HISTORY_DEDUPE_WINDOW_MS + 1,
  });
  assert.equal(entries.length, 4);
});

test('recordVisit prunes expired entries and caps at ACCESS_HISTORY_MAX_ENTRIES', () => {
  const now = 10_000_000_000;
  const seed: AccessHistoryEntry[] = [
    { id: 'keep-boundary', path: 'boundary.md', visitedAt: now - ACCESS_HISTORY_RETENTION_MS },
    { id: 'drop-old', path: 'old.md', visitedAt: now - ACCESS_HISTORY_RETENTION_MS - 1 },
  ];
  const pruned = recordVisit(seed, { path: 'new.md', now });
  assert.deepEqual(
    pruned.map((e) => e.id),
    [pruned[0].id, 'keep-boundary'],
  );

  const full: AccessHistoryEntry[] = Array.from({ length: ACCESS_HISTORY_MAX_ENTRIES }, (_, i) => ({
    id: `e-${i}`,
    path: `specs/f-${i}.md`,
    visitedAt: now - i - 1,
  }));
  const capped = recordVisit(full, { path: 'specs/newest.md', now });
  assert.equal(capped.length, ACCESS_HISTORY_MAX_ENTRIES);
  assert.equal(capped[0].path, 'specs/newest.md');
  assert.equal(capped[capped.length - 1].id, `e-${ACCESS_HISTORY_MAX_ENTRIES - 2}`);
});

test('markVisitEdited updates most recent visit or prepends when absent', () => {
  let entries: AccessHistoryEntry[] = [
    { id: 'older', path: 'specs/a.md', visitedAt: 100 },
    { id: 'other', path: 'specs/b.md', visitedAt: 200 },
    { id: 'newer', path: 'specs/a.md', headingSlug: 'sec', visitedAt: 300 },
  ];

  // Ignored paths leave entries unchanged
  assert.deepEqual(markVisitEdited(entries, '', 400), entries);
  assert.deepEqual(markVisitEdited(entries, HISTORY_VIEW_PATH, 400), entries);

  entries = markVisitEdited(entries, '/specs/a.md', 400);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].id, 'newer');
  assert.equal(entries[0].edited, true);
  assert.equal(entries[0].visitedAt, 400);
  assert.equal(entries[0].headingSlug, 'sec');

  entries = markVisitEdited(entries, 'specs\\new.md', 500);
  assert.equal(entries.length, 4);
  assert.equal(entries[0].path, 'specs/new.md');
  assert.equal(entries[0].edited, true);
  assert.equal(entries[0].visitedAt, 500);
});

test('removeHistoryEntry removes by id', () => {
  const entries: AccessHistoryEntry[] = [
    { id: '1', path: 'a.md', visitedAt: 200 },
    { id: '2', path: 'b.md', visitedAt: 100 },
  ];
  assert.deepEqual(removeHistoryEntry(entries, '1'), [{ id: '2', path: 'b.md', visitedAt: 100 }]);
  assert.deepEqual(removeHistoryEntry(entries, 'missing'), entries);
});

test('clearHistoryByRange handles all, hour, and today', () => {
  const now = new Date(2026, 11, 6, 14, 30, 0).getTime(); // Dec 6, 2026 14:30 local
  const midnight = new Date(2026, 11, 6, 0, 0, 0).getTime();
  const entries: AccessHistoryEntry[] = [
    { id: 'recent', path: 'r.md', visitedAt: now - 10 * 60_000 },
    { id: 'hour-boundary', path: 'hb.md', visitedAt: now - 3_600_000 },
    { id: 'earlier-today', path: 'et.md', visitedAt: now - 3_600_001 },
    { id: 'midnight', path: 'm.md', visitedAt: midnight },
    { id: 'yesterday', path: 'y.md', visitedAt: midnight - 1 },
  ];

  assert.deepEqual(clearHistoryByRange(entries, 'all', now), []);
  assert.deepEqual(
    clearHistoryByRange(entries, 'hour', now).map((e) => e.id),
    ['earlier-today', 'midnight', 'yesterday'],
  );
  assert.deepEqual(
    clearHistoryByRange(entries, 'today', now).map((e) => e.id),
    ['yesterday'],
  );
});

test('filterHistoryEntries filters by query and editedOnly', () => {
  const entries: AccessHistoryEntry[] = [
    { id: '1', path: 'specs/auth.md', headingSlug: 'token-refresh', visitedAt: 300, edited: true },
    { id: '2', path: 'specs/auth.md', visitedAt: 200 },
    { id: '3', path: 'docs/guide.md', visitedAt: 100, edited: true },
  ];

  assert.equal(filterHistoryEntries(entries, '').length, 3);
  assert.deepEqual(
    filterHistoryEntries(entries, 'AUTH').map((e) => e.id),
    ['1', '2'],
  );
  assert.deepEqual(
    filterHistoryEntries(entries, 'token').map((e) => e.id),
    ['1'],
  );
  assert.deepEqual(
    filterHistoryEntries(entries, '', { editedOnly: true }).map((e) => e.id),
    ['1', '3'],
  );
  assert.deepEqual(
    filterHistoryEntries(entries, 'auth', { editedOnly: true }).map((e) => e.id),
    ['1'],
  );
});

test('groupHistoryByDate buckets entries newest-first into local date groups', () => {
  assert.deepEqual(groupHistoryByDate([]), []);

  const now = new Date(2026, 11, 6, 15, 0, 0).getTime(); // Dec 6, 2026
  const entries: AccessHistoryEntry[] = [
    { id: 'prev-year', path: 'p.md', visitedAt: new Date(2025, 10, 28, 12, 0).getTime() },
    { id: 'same-year', path: 's.md', visitedAt: new Date(2026, 10, 28, 12, 0).getTime() },
    { id: 'day-6', path: 'w6.md', visitedAt: new Date(2026, 10, 30, 9, 0).getTime() },
    { id: 'day-2', path: 'w2.md', visitedAt: new Date(2026, 11, 4, 18, 0).getTime() },
    { id: 'yesterday', path: 'y.md', visitedAt: new Date(2026, 11, 5, 23, 59).getTime() },
    { id: 'today-early', path: 't1.md', visitedAt: new Date(2026, 11, 6, 0, 1).getTime() },
    { id: 'today-late', path: 't2.md', visitedAt: new Date(2026, 11, 6, 14, 0).getTime() },
  ];

  const groups = groupHistoryByDate(entries, now);
  assert.deepEqual(
    groups.map((g) => ({ label: g.label, ids: g.entries.map((e) => e.id) })),
    [
      { label: 'Today', ids: ['today-late', 'today-early'] },
      { label: 'Yesterday', ids: ['yesterday'] },
      { label: 'Earlier this week', ids: ['day-2', 'day-6'] },
      { label: 'Nov 28', ids: ['same-year'] },
      { label: 'Nov 28, 2025', ids: ['prev-year'] },
    ],
  );
});

test('formatVisitTime handles valid and invalid timestamps', () => {
  const formatted = formatVisitTime(new Date(2026, 11, 6, 9, 5).getTime());
  assert.equal(typeof formatted, 'string');
  assert.ok(formatted.length > 0);
  assert.equal(formatVisitTime(Number.NaN), '');
  assert.equal(formatVisitTime(Number.POSITIVE_INFINITY), '');
});

test('followMovesInAccessHistory rewrites moved paths and returns null when unchanged', () => {
  const entries: AccessHistoryEntry[] = [
    { id: '1', path: 'specs/a.md', visitedAt: 200 },
    { id: '2', path: 'docs/b.md', visitedAt: 100 },
  ];

  assert.equal(
    followMovesInAccessHistory(entries, () => null),
    null,
  );
  assert.equal(
    followMovesInAccessHistory(entries, (p) => p),
    null,
  );

  const moved = followMovesInAccessHistory(entries, (p) =>
    p.startsWith('specs/') ? `/archive/${p.slice('specs/'.length)}` : null,
  );
  assert.ok(moved);
  assert.equal(moved[0].path, 'archive/a.md');
  assert.equal(moved[1].path, 'docs/b.md');
});

test('deriveRecentPaths returns deduplicated paths newest first and respects limit', () => {
  assert.deepEqual(deriveRecentPaths([]), []);
  const entries: AccessHistoryEntry[] = [
    { id: '1', path: 'specs/c.md', visitedAt: 100 },
    { id: '2', path: 'specs/a.md', headingSlug: 'h1', visitedAt: 400 },
    { id: '3', path: 'specs/b.md', visitedAt: 300 },
    { id: '4', path: 'specs/a.md', headingSlug: 'h2', visitedAt: 200 },
  ];

  assert.deepEqual(deriveRecentPaths(entries), ['specs/a.md', 'specs/b.md', 'specs/c.md']);
  assert.deepEqual(deriveRecentPaths(entries, 2), ['specs/a.md', 'specs/b.md']);
  assert.deepEqual(deriveRecentPaths(entries, 0), []);
});
