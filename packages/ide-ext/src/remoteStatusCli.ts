/** Reads the status of one Jira issue or ADO work item with the same CLIs as the comments. Read-only. */
import type { RemoteCliErrorCode, RemoteTicketRef } from '../../shared/src/remoteComments.ts';
import type { RemoteTicketStatusResult } from '../../shared/src/remoteStatus.ts';
import {
  classifyRemoteCliError,
  defaultRemoteCliExec,
  extractNonEmptyString,
  parseJsonSafely,
  runRemoteCliCommand,
  validateRemoteTicket,
  type CliExecFn,
} from './remoteCommentsCli.ts';

const fail = (errorCode: RemoteCliErrorCode, errorMessage: string): RemoteTicketStatusResult => ({ ok: false, errorCode, errorMessage });

/** A field of a value from a CLI, whatever its shape. */
const field = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;

function readStatus(ticket: RemoteTicketRef, value: unknown): string | undefined {
  if (ticket.platform === 'ado') return extractNonEmptyString(field(field(value, 'fields'), 'System.State'));
  // `twg` puts the issue in `data`. Other shapes are accepted, so a new version does not break at once.
  const issue = field(value, 'data') ?? value;
  const status = field(issue, 'status') ?? field(field(issue, 'fields'), 'status');
  return extractNonEmptyString(field(status, 'name')) ?? extractNonEmptyString(status);
}

export async function fetchTicketStatus(
  rawTicket: RemoteTicketRef,
  exec: CliExecFn = defaultRemoteCliExec(process.platform)
): Promise<RemoteTicketStatusResult> {
  const validated = validateRemoteTicket(rawTicket);
  if (!validated.ok) return fail('unknown', validated.message);
  const { ticket } = validated;
  const ado = ticket.platform === 'ado';

  const res = await runRemoteCliCommand(
    exec,
    ado ? 'az' : 'twg',
    ado
      ? ['boards', 'work-item', 'show', '--id', ticket.id, ...(ticket.orgUrl ? ['--org', ticket.orgUrl] : []), '-o', 'json']
      : ['jira', 'workitem', 'get', ticket.id, '-o', 'json', ...(ticket.site ? ['--site', ticket.site] : [])]
  );
  if (res.code !== 0) {
    const error = classifyRemoteCliError(ticket.platform, res);
    return fail(error.code, error.code === 'permission_denied' ? 'You do not have permission to view this ticket.' : error.message);
  }

  const parsed = parseJsonSafely(res.stdout);
  const status = parsed.ok ? readStatus(ticket, parsed.value) : undefined;
  return status ? { ok: true, status } : fail('unknown', `${ado ? 'Azure' : 'Atlassian'} CLI returned no status.`);
}
