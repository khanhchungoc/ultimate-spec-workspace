import test from 'node:test';
import assert from 'node:assert/strict';
import type { RemoteTicketRef } from '../../shared/src/remoteComments.ts';
import type { RemoteTicketStatusResult } from '../../shared/src/remoteStatus.ts';
import { createTicketStatusStore, ticketStatusStore } from '../src/ui/ticketStatus.ts';

const ticket = (n: number): RemoteTicketRef => ({ platform: 'jira', id: `A-${n}`, url: `https://acme.atlassian.net/browse/A-${n}` });
/** Longer than the store waits before it tells about answers. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

/** A store whose host answers only when the test says so. */
function makeStore() {
  const asked: { id: string; answer(result: RemoteTicketStatusResult | Error): void }[] = [];
  let time = 0;
  let redraws = 0;
  const store = createTicketStatusStore(
    ({ id }) => new Promise((resolve, reject) => asked.push({ id, answer: (r) => (r instanceof Error ? reject(r) : resolve(r)) })),
    () => time
  );
  store.subscribe(() => redraws++);
  return { store, asked, pass: (ms: number) => (time += ms), redraws: () => redraws };
}
const ok = (status: string): RemoteTicketStatusResult => ({ ok: true, status });
const gone: RemoteTicketStatusResult = { ok: false, errorCode: 'not_found', errorMessage: 'Jira issue not found.' };

test('asks once for a ticket, and keeps the answer for five minutes', async () => {
  const { store, asked, pass, redraws } = makeStore();
  const first = store.lookup();
  assert.deepEqual(first(ticket(1)), { state: 'loading' });
  first(ticket(1));
  await settle();
  assert.equal(asked.length, 1);
  asked[0].answer(ok('To Do'));
  await settle();
  assert.equal(redraws(), 1);
  assert.notEqual(store.lookup(), first);
  pass(5 * 60_000 - 1);
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'ok', status: 'To Do' });
  await settle();
  assert.equal(asked.length, 1);
});

test('an old answer stays while the ticket is asked again, and a failure replaces it', async () => {
  const { store, asked, pass } = makeStore();
  store.lookup()(ticket(1));
  await settle();
  asked[0].answer(ok('To Do'));
  await settle();
  pass(5 * 60_000);
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'ok', status: 'To Do' });
  await settle();
  assert.equal(asked.length, 2);
  asked[1].answer(gone);
  await settle();
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'unavailable', reason: 'Jira issue not found.' });
});

test('another link shows nothing of the old one', async () => {
  const { store, asked } = makeStore();
  store.lookup()(ticket(1));
  await settle();
  asked[0].answer(ok('To Do'));
  await settle();
  assert.deepEqual(store.lookup()(ticket(2)), { state: 'loading' });
});

test('an answer from before a sign in or out is ignored', async () => {
  const { store, asked } = makeStore();
  store.lookup()(ticket(1));
  await settle();
  store.clear();
  asked[0].answer(ok('Old account'));
  await settle();
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'loading' });
  await settle();
  asked[1].answer(ok('New account'));
  await settle();
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'ok', status: 'New account' });
});

test('three tickets at a time', async () => {
  const { store, asked } = makeStore();
  for (let n = 1; n <= 5; n++) store.lookup()(ticket(n));
  await settle();
  assert.equal(asked.length, 3);
  asked[0].answer(ok('Done'));
  await settle();
  assert.deepEqual(asked.map((a) => a.id), ['A-1', 'A-2', 'A-3', 'A-4']);
});

test('a failed request is asked again after the user comes back, a good one is not', async () => {
  const { store, asked } = makeStore();
  store.lookup()(ticket(1));
  store.lookup()(ticket(2));
  await settle();
  asked[0].answer(new Error('host gone'));
  asked[1].answer(ok('Done'));
  await settle();
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'unavailable', reason: 'Could not read the ticket.' });
  store.retryFailed();
  assert.deepEqual(store.lookup()(ticket(1)), { state: 'loading' });
  assert.deepEqual(store.lookup()(ticket(2)), { state: 'ok', status: 'Done' });
});

test('no store for a host that reads no status', () => {
  const remote = { checkStatus: async () => ({}) } as never;
  assert.equal(ticketStatusStore(undefined), null);
  assert.equal(ticketStatusStore(remote), null);
});
