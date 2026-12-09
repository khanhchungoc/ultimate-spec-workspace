import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHistoryPanel,
  describeCommit,
  formatRelativeDate,
  renderHistoryHtml,
  type HistoryState,
} from '../src/ui/historyPanel.ts';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const commit = (hash: string, subject: string, authorDate: string) => ({
  hash: hash.repeat(40).slice(0, 40),
  shortHash: hash.repeat(7).slice(0, 7),
  subject,
  authorName: 'Ana',
  authorDate,
});

test('formatRelativeDate covers seconds to years and bad input', () => {
  assert.equal(formatRelativeDate('2026-12-03T11:59:50Z', NOW), 'just now');
  assert.equal(formatRelativeDate('2026-12-03T11:55:00Z', NOW), '5 minutes ago');
  assert.equal(formatRelativeDate('2026-12-03T11:00:00Z', NOW), '1 hour ago');
  assert.equal(formatRelativeDate('2026-12-02T12:00:00Z', NOW), 'yesterday');
  assert.equal(formatRelativeDate('2026-11-30T12:00:00Z', NOW), '3 days ago');
  assert.equal(formatRelativeDate('2026-09-03T12:00:00Z', NOW), '3 months ago');
  assert.equal(formatRelativeDate('2024-12-03T12:00:00Z', NOW), '2 years ago');
  assert.equal(formatRelativeDate('2026-12-04T12:00:00Z', NOW), 'just now'); // clock skew: future dates
  assert.equal(formatRelativeDate('not a date', NOW), '');
});

test('describeCommit builds the banner label', () => {
  assert.equal(describeCommit(commit('a', 'docs: rules', '2026-11-30T12:00:00Z'), NOW), 'docs: rules · Ana · 3 days ago');
  assert.equal(describeCommit(commit('a', '', '2026-11-30T12:00:00Z'), NOW), '(no message) · Ana · 3 days ago');
});

test('renderHistoryHtml shows plain-language empty and error states', () => {
  assert.match(renderHistoryHtml({ kind: 'loading' }, null, NOW), /Loading history/);
  assert.match(renderHistoryHtml({ kind: 'not-repo' }, null, NOW), /isn&#39;t in a Git repository/);
  assert.match(renderHistoryHtml({ kind: 'no-git' }, null, NOW), /Git isn&#39;t available/);
  const err = renderHistoryHtml({ kind: 'error', message: 'Git took too long to answer.' }, null, NOW);
  assert.match(err, /Git took too long/);
  assert.match(err, /data-history-act="retry"/);
  const empty: HistoryState = { kind: 'ready', commits: [], changedSinceHead: false, hasMore: false, loadingMore: false };
  assert.match(renderHistoryHtml(empty, null, NOW), /No saved versions yet/);
});

test('renderHistoryHtml lists commits, escapes text, marks selection and paging', () => {
  const commits = [
    { ...commit('a', 'feat: <script>alert(1)</script>', '2026-12-02T12:00:00Z'), remoteSynced: false },
    { ...commit('b', 'first', '2026-11-01T12:00:00Z'), remoteSynced: true },
  ];
  const state: HistoryState = { kind: 'ready', commits, changedSinceHead: false, hasMore: true, loadingMore: false };
  const html = renderHistoryHtml(state, commits[1].hash, NOW);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal((html.match(/class="sb-history-row(?:\s|")/g) ?? []).length, 2);
  assert.ok(html.includes(`data-history-hash="${commits[1].hash}" aria-pressed="true"`));
  assert.ok(html.includes(`data-history-hash="${commits[0].hash}" aria-pressed="false"`));
  assert.ok(html.includes('yesterday'));
  assert.ok(html.includes('<code class="sb-history-hash">bbbbbbb</code>'));
  assert.ok(html.includes('<span class="sb-history-badge">Latest</span>'));
  assert.ok(html.includes('sb-history-sync is-local'));
  assert.ok(html.includes('sb-history-sync is-synced'));
  assert.ok(html.includes('Synced to remote'));
  assert.ok(html.includes('class="sb-history-exit-hint"'));
  assert.match(html, /data-history-act="more">Show more</);
  assert.ok(!html.includes('Changes since last commit'));

  const loadingMore = renderHistoryHtml({ ...state, loadingMore: true }, null, NOW);
  assert.match(loadingMore, /data-history-act="more" disabled>Loading/);
  const done = renderHistoryHtml({ ...state, hasMore: false, moreError: 'Boom.' }, null, NOW);
  assert.ok(!done.includes('data-history-act="more"'));
  assert.match(done, /More history could not be loaded. Boom./);
});

test('renderHistoryHtml adds a "Changes since last commit" row pointing at the newest commit', () => {
  const commits = [commit('a', 'latest', '2026-12-02T12:00:00Z'), commit('b', 'older', '2026-11-01T12:00:00Z')];
  const html = renderHistoryHtml(
    { kind: 'ready', commits, changedSinceHead: true, hasMore: false, loadingMore: false },
    null,
    NOW
  );
  const rows = html.match(/data-history-hash="([0-9a-f]+)"/g) ?? [];
  assert.equal(rows.length, 3);
  assert.ok(rows[0].includes(commits[0].hash));
  assert.ok(html.includes('data-history-since-head="true"'));
  assert.ok(html.includes('sb-history-badge-uncommitted'));
  assert.ok(html.includes('Uncommitted'));
  assert.ok(html.indexOf('Changes since last commit') < html.indexOf('latest'));
});

test('renderHistoryHtml distinguishes since-head selection from commit selection', () => {
  const commits = [commit('a', 'latest', '2026-12-02T12:00:00Z'), commit('b', 'older', '2026-11-01T12:00:00Z')];
  const state: HistoryState = {
    kind: 'ready',
    commits,
    changedSinceHead: true,
    hasMore: false,
    loadingMore: false,
  };
  const sinceHeadSel = renderHistoryHtml(state, '__since_head__', NOW);
  assert.match(sinceHeadSel, /sb-history-since-head is-selected/);
  assert.ok(!sinceHeadSel.includes('is-selected is-latest'));

  const latestCommitSel = renderHistoryHtml(state, commits[0].hash, NOW);
  assert.match(latestCommitSel, /is-selected is-latest/);
  assert.ok(!latestCommitSel.includes('sb-history-since-head is-selected'));
});

test('renderHistoryHtml renders scope bar, scoped empty message, and authorUncertainty badge', () => {
  const scope = { label: 'Part: Overview', onShowWholeFile: () => {} };
  const emptyScoped = renderHistoryHtml(
    { kind: 'ready', commits: [], changedSinceHead: false, hasMore: false, loadingMore: false },
    null,
    1_000_000,
    scope
  );
  assert.ok(emptyScoped.includes('sb-history-scope-bar'));
  assert.ok(emptyScoped.includes('Part: Overview'));
  assert.ok(emptyScoped.includes('data-history-act="whole-file"'));
  assert.ok(emptyScoped.includes("This part hasn&#39;t been committed yet, so there&#39;s no history for it.") || emptyScoped.includes("This part hasn't been committed yet, so there's no history for it."));

  const uncertainHtml = renderHistoryHtml(
    {
      kind: 'ready',
      commits: [
        {
          hash: 'abc123456789',
          shortHash: 'abc1234',
          subject: 'Squashed PR',
          authorName: 'Ana',
          authorDate: '2026-01-01T00:00:00Z',
          authorUncertainty: {
            reason: 'squashed-multi-author',
            details: 'Squashed commit with multiple authors',
          },
        },
      ],
      changedSinceHead: false,
      hasMore: false,
      loadingMore: false,
    },
    null,
    Date.parse('2026-01-02T00:00:00Z')
  );
  assert.ok(uncertainHtml.includes('Ana<span class="sb-author-uncertain"'));
  assert.ok(uncertainHtml.includes('title="Squashed commit with multiple authors"'));
  assert.ok(uncertainHtml.includes('aria-label="Squashed commit with multiple authors"'));
  assert.ok(uncertainHtml.includes('tabindex="0"'));
});
