/** The answer to "what is the status of this ticket": what the host sends back to the page. */
import type { RemoteCliErrorCode } from './remoteComments.ts';

export type RemoteTicketStatusResult =
  | { ok: true; status: string }
  | { ok: false; errorCode: RemoteCliErrorCode; errorMessage: string };
