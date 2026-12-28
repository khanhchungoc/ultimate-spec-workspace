/** How status text is compared. Kept apart so that the board and the colours can share it without imports. */

/** `✅ Done (2026-01-01)` is `Done`. */
export function statusText(status: string): string {
  const text = status.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim();
  const open = /[)\]]$/.test(text) ? Math.max(text.lastIndexOf('('), text.lastIndexOf('[')) : -1;
  return (open > 0 ? text.slice(0, open) : text).trim();
}

/** `To Do`, `to-do` and `TODO` are the same status. */
export function statusKey(status: string): string {
  return statusText(status).toLowerCase().replace(/[\s_'’-]+/g, '');
}

export type FrontmatterTone = 'done' | 'active' | 'blocked' | 'waiting' | 'neutral';

/** Lower-case, with spaces, dashes and underscores treated alike: `In-Review` = `in review`. */
function toneKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}

export const STATUS_TONES: Record<string, FrontmatterTone> = {
  done: 'done', complete: 'done', completed: 'done', approved: 'done', accepted: 'done', released: 'done', closed: 'done', signed: 'done', 'signed off': 'done',
  ready: 'done', resolved: 'done', fixed: 'done', verified: 'done', passed: 'done', shipped: 'done', deployed: 'done', published: 'done', live: 'done', ga: 'done', merged: 'done', implemented: 'done', final: 'done', finalized: 'done', ratified: 'done', adopted: 'done', launched: 'done', delivered: 'done', certified: 'done', greenlit: 'done',
  blocked: 'blocked', rejected: 'blocked', cancelled: 'blocked', canceled: 'blocked',
  failed: 'blocked', error: 'blocked', broken: 'blocked', declined: 'blocked', stalled: 'blocked', stuck: 'blocked', 'at risk': 'blocked', overdue: 'blocked',
  review: 'active', 'in review': 'active', 'under review': 'active', reviewing: 'active', 'peer review': 'active', 'code review': 'active', 'qa review': 'active', 'design review': 'active',
  progress: 'active', 'in progress': 'active', active: 'active', doing: 'active', wip: 'active', working: 'active',
  open: 'active', started: 'active', developing: 'active', implementing: 'active', 'in dev': 'active', 'in development': 'active',
  test: 'active', 'in test': 'active', testing: 'active', 'in testing': 'active', qa: 'active', 'in qa': 'active', validating: 'active', verifying: 'active', staging: 'active', canary: 'active', 'rolling out': 'active', triaged: 'active', assigned: 'active', reopened: 'active',
  draft: 'waiting', drafting: 'waiting', idea: 'waiting', outline: 'waiting', sketch: 'waiting', discovery: 'waiting', exploring: 'waiting',
  pending: 'waiting', waiting: 'waiting', 'on hold': 'waiting', hold: 'waiting', proposed: 'waiting', rfc: 'waiting',
  todo: 'waiting', 'to do': 'waiting', backlog: 'waiting', planned: 'waiting', scheduled: 'waiting', queued: 'waiting', upcoming: 'waiting',
  paused: 'waiting', snoozed: 'waiting', deferred: 'waiting', postponed: 'waiting', 'on ice': 'waiting', icebox: 'waiting', triage: 'waiting', 'needs triage': 'waiting',
  'ready for review': 'waiting', 'needs review': 'waiting', 'pending review': 'waiting', 'awaiting review': 'waiting', 'awaiting approval': 'waiting', 'needs approval': 'waiting', 'needs info': 'waiting', 'needs changes': 'waiting', 'changes requested': 'waiting',
};

const TONE_BY_KEY = new Map(Object.entries(STATUS_TONES).map(([word, tone]) => [statusKey(word), tone]));

/** Colour for a status value. Only the words listed here are coloured; anything else stays neutral. */
export function statusTone(value: string): FrontmatterTone {
  return TONE_BY_KEY.get(statusKey(value)) ?? 'neutral';
}

const PRIORITY_TONES: Record<string, FrontmatterTone> = {
  p0: 'blocked', p1: 'blocked', blocker: 'blocked', critical: 'blocked', highest: 'blocked', urgent: 'blocked', must: 'blocked',
  p2: 'waiting', high: 'waiting', should: 'waiting',
  p3: 'active', medium: 'active', could: 'active',
};

/** Colour for a priority: red (P0, P1, blocker, critical, highest, urgent, Must), amber (P2, high, Should), blue (P3, medium, Could), else neutral (including Won't). */
export function priorityTone(value: string): FrontmatterTone {
  return PRIORITY_TONES[toneKey(value).split(' ')[0]] ?? 'neutral';
}
