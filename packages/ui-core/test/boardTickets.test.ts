import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpecItem } from '../src/specBoard.ts';
import { ticketHtml } from '../src/ui/boardCardParts.ts';
import { findBoardTickets } from '../src/ui/boardTickets.ts';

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
