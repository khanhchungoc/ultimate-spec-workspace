/** Which specs on the Board link to a Jira issue or an ADO work item. The rules are those of the Comments tab. */
import { resolveSpecRemoteReference, type RemoteCommentsConfig, type RemoteTicketRef, type RemoteTrackerPlatform } from '../../../shared/src/remoteComments.ts';
import type { SpecItem } from '../specBoard.ts';
import { siblingSpecPaths } from './remoteCommentsFeature.ts';

export interface BoardTicket {
  platform: RemoteTrackerPlatform;
  /** The ticket. Without it, the spec names several. */
  url?: string;
  /** What to ask for the status. */
  ref?: RemoteTicketRef;
  /** Several tickets, of both trackers. */
  mixed?: boolean;
}

/** By item key. A ticket belongs to a file, so only the top item of the file has it. */
export function findBoardTickets(
  items: readonly SpecItem[],
  unmarked: ReadonlySet<string>,
  textOf: (path: string) => string,
  knownFiles: readonly string[],
  config?: RemoteCommentsConfig
): Map<string, BoardTicket> {
  const tickets = new Map<string, BoardTicket>();
  if (config?.platform === 'disabled') return tickets;
  for (const { key, path, row } of items) {
    if (!path || row || unmarked.has(key)) continue;
    const siblingFiles = siblingSpecPaths(knownFiles, path).map((p) => ({ path: p, content: textOf(p) }));
    const found = resolveSpecRemoteReference({ path, content: textOf(path), siblingFiles }, config);
    if (found.kind === 'resolved') tickets.set(key, { platform: found.ref.platform, url: found.ref.url, ref: found.ref });
    else if (found.kind === 'ambiguous') {
      const { platform } = found.candidates[0].ref;
      tickets.set(key, { platform, mixed: found.candidates.some((c) => c.ref.platform !== platform) });
    }
  }
  return tickets;
}

/** The tickets of the board, found again only if an input changed. The same map if no mark changed. */
export function createBoardTickets(textOf: (path: string) => string) {
  let tickets: ReadonlyMap<string, BoardTicket> = new Map();
  let madeOf: readonly unknown[] = [];
  /** `texts` is new each time the texts were read. */
  return (texts: unknown, items: readonly SpecItem[] | null, unmarked: ReadonlySet<string> | undefined, knownFiles: readonly string[], config?: RemoteCommentsConfig) => {
    const of = [texts, items, unmarked, knownFiles, config];
    if (of.every((value, i) => value === madeOf[i])) return tickets;
    madeOf = of;
    const next = findBoardTickets(items ?? [], unmarked ?? new Set(), textOf, knownFiles, config);
    if (JSON.stringify([...next]) !== JSON.stringify([...tickets])) tickets = next;
    return tickets;
  };
}
