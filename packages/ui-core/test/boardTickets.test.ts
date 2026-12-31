import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecItem } from '../src/specBoard.ts';
import { ticketHtml } from '../src/ui/boardCardParts.ts';
import { findBoardTickets } from '../src/ui/boardTickets.ts';
import type { TicketStatus } from '../src/ui/ticketStatus.ts';

const item = (key: string): SpecItem => ({
  key, path: key, heading: null, level: 'story', id: key, title: key, status: '', priority: '',
  kind: null, parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null,
});
const jira = (n: number) => `https://acme.atlassian.net/browse/ROOM-${n}`;
const texts: Record<string, string> = {
  'a/one.md': `---\njira: ${jira(1)}\n---\n# One\n`,
  'b/two.md': `---\njira: ${jira(2)}\nado: https://dev.azure.com/acme/P/_workitems/edit/7\n---\n# Two\n`,
  'c/none.md': '# None\n',
};
const items = Object.keys(texts).map(item);
const find = (platform?: 'disabled') => findBoardTickets(items, new Set(), (p) => texts[p], Object.keys(texts), { platform });

test('a mark for one ticket and for several, none without a link', () => {
  const tickets = find();
  const marks = { tickets };
  assert.ok(ticketHtml(marks, items[0]).includes(`data-bp-ticket="a/one.md" title="Linked to Jira"`));
  assert.equal(tickets.get('a/one.md')!.url, jira(1));
  assert.ok(ticketHtml(marks, items[1]).includes('data-bp-peek="b/two.md" title="Several Jira/ADO tickets.'));
  assert.equal(ticketHtml(marks, items[2]), '');
});

test('no mark if the tracker is turned off', () => {
  assert.equal(find('disabled').size, 0);
});

const slot = (status: TicketStatus, at = 0): string => ticketHtml({ tickets: find(), ticketStatus: () => status }, items[at]);

test('with a live status, the label is the status alone, in a box of one size', () => {
  const ok = slot({ state: 'ok', status: 'In Review' });
  assert.match(ok, /^<span class="sb-bp-ticket-slot"><button [^>]*class="sb-bp-ticket" data-state="ok"/);
  assert.ok(ok.includes('title="Jira: In Review. Open the ticket."'));
  assert.ok(ok.includes('<span class="sb-truncate">In Review</span>'));
});

test('no label while the status loads, if it cannot be read, or for several tickets', () => {
  for (const html of [slot({ state: 'loading' }), slot({ state: 'unavailable', reason: 'Sign in.' }), slot({ state: 'ok', status: 'Done' }, 1)]) {
    assert.ok(html.startsWith('<span class="sb-bp-ticket-slot">'));
    assert.equal(html.includes('data-state') || html.includes('sb-truncate'), false);
  }
});

test('a host that reads no status shows the small link, without a box', () => {
  assert.match(ticketHtml({ tickets: find() }, items[0]), /^<button type="button" class="sb-bp-ticket sb-icon-btn is-sm"/);
});

test('a status from a tracker is shown as text', () => {
  assert.ok(slot({ state: 'ok', status: '<img src=x>' }).includes('&lt;img src=x&gt;'));
});
