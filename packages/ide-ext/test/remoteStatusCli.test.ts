import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RemoteTicketRef } from '../../shared/src/remoteComments.ts';
import type { CliExecFn, CliExecResult } from '../src/remoteCommentsCli.ts';
import { fetchTicketStatus } from '../src/remoteStatusCli.ts';

const jira: RemoteTicketRef = { platform: 'jira', id: 'PAY-1', url: 'https://acme.atlassian.net/browse/PAY-1', site: 'acme.atlassian.net' };
const ado: RemoteTicketRef = { platform: 'ado', id: '42', url: 'https://dev.azure.com/acme/P/_workitems/edit/42', orgUrl: 'https://dev.azure.com/acme' };

function run(ticket: RemoteTicketRef, result: Partial<CliExecResult>) {
  const calls: [string, readonly string[]][] = [];
  const exec: CliExecFn = async (command, args) => {
    calls.push([command, args]);
    return { code: 0, stdout: '', stderr: '', ...result };
  };
  return fetchTicketStatus(ticket, exec).then((answer) => ({ answer, calls }));
}

test('reads the status of a Jira issue on its site', async () => {
  const { answer, calls } = await run(jira, { stdout: JSON.stringify({ data: { key: 'PAY-1', status: { name: 'In Review' } } }) });
  assert.deepEqual(answer, { ok: true, status: 'In Review' });
  assert.deepEqual(calls, [['twg', ['jira', 'workitem', 'get', 'PAY-1', '-o', 'json', '--site', 'acme.atlassian.net']]]);
});

test('also reads a status in the shape of the Jira REST API', async () => {
  const { answer } = await run(jira, { stdout: JSON.stringify({ fields: { status: { name: 'Done' } } }) });
  assert.deepEqual(answer, { ok: true, status: 'Done' });
});

test('reads the state of an ADO work item', async () => {
  const { answer, calls } = await run(ado, { stdout: JSON.stringify({ fields: { 'System.State': 'Active' } }) });
  assert.deepEqual(answer, { ok: true, status: 'Active' });
  assert.deepEqual(calls, [['az', ['boards', 'work-item', 'show', '--id', '42', '--org', 'https://dev.azure.com/acme', '-o', 'json']]]);
});

test('runs no command for an ID that is not one', async () => {
  for (const ticket of [{ ...jira, id: '--help' }, { ...ado, id: '1 & calc' }]) {
    const { answer, calls } = await run(ticket, {});
    assert.equal(answer.ok, false);
    assert.equal(calls.length, 0);
  }
});

test('says why there is no status', async () => {
  const signedOut = await run(jira, { code: 1, stderr: 'Error: authentication required.' });
  assert.equal(signedOut.answer.ok === false && signedOut.answer.errorCode, 'not_authenticated');
  const missing = await run(ado, { code: 1, stderr: 'spawn az ENOENT', errnoCode: 'ENOENT' });
  assert.equal(missing.answer.ok === false && missing.answer.errorCode, 'cli_missing');
  const denied = await run(jira, { code: 1, stderr: 'HTTP 403 forbidden' });
  assert.equal(denied.answer.ok === false && denied.answer.errorMessage, 'You do not have permission to view this ticket.');
  for (const stdout of ['', 'not json', '{}', '{"data":{"status":{}}}']) {
    const unreadable = await run(jira, { stdout });
    assert.deepEqual(unreadable.answer, { ok: false, errorCode: 'unknown', errorMessage: 'Atlassian CLI returned no status.' });
  }
});
