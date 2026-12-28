/**
 * The last column of a file without headings: when it was changed and, in Git, by whom.
 * Read once for each file that is shown, and again only when the owner says that it is old.
 */
import type { GitCommitInfo, StorageAdapter } from '../adapter.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';

export interface FileDetails {
  /** ISO 8601, or empty when it is not known. */
  modified: string;
  /** Null when the file is not in Git: then there is no "Last updated by". */
  git: { uncommitted: boolean; commit?: GitCommitInfo } | null;
}

/** A call that fails counts as no answer, so that Git cannot take the date on disk with it. */
function answer<T>(read: () => Promise<T> | undefined): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => resolve(read())).catch(() => undefined);
}

export async function readFileDetails(adapter: StorageAdapter, path: string): Promise<FileDetails> {
  const git = adapter.capabilities.gitHistory ? adapter.git : undefined;
  const [info, log, status] = await Promise.all([
    answer(() => adapter.getFileInfo?.(path)),
    answer(() => git?.getLog(path, { limit: 1 })),
    answer(() => git?.getStatus?.()),
  ]);
  const disk = info?.modifiedAt ?? '';
  if (log?.status !== 'ok') return { modified: disk, git: null };
  const commit = log.commits[0];
  const listed = Boolean(status?.some((change) => change.path === path));
  const uncommitted = listed || log.changedSinceHead;
  if (commit && !uncommitted) return { modified: commit.authorDate, git: { uncommitted, commit } };
  // Without a commit and not in the list of changes: an ignored file, which Git does not have.
  if (!commit && status && !uncommitted) return { modified: disk, git: null };
  return { modified: disk, git: { uncommitted: true, commit } };
}

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function valueHtml(text: string, title = '', cls = '', extra = ''): string {
  return `<dd class="sb-file-meta-val${cls}"${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(text)}${extra}</dd>`;
}

const keyHtml = (label: string): string => `<dt class="sb-file-meta-key">${label}</dt>`;

function uncertainHtml(commit: GitCommitInfo | undefined): string {
  const details = commit?.authorUncertainty && escapeHtml(commit.authorUncertainty.details);
  return details ? `<span class="sb-author-uncertain" title="${details}" aria-label="${details}" tabindex="0">${iconSvg('info', 12)}</span>` : '';
}

/** Null: still being read. */
export function fileDetailsHtml(details: FileDetails | null): string {
  const muted = ' sb-file-meta-val-muted';
  let rows = keyHtml('Modified');
  if (!details) rows += valueHtml('Loading…', '', muted);
  else rows += details.modified ? valueHtml(when(details.modified), details.modified) : valueHtml('—', '', muted);
  const git = details?.git;
  if (git) {
    const { uncommitted, commit } = git;
    rows += keyHtml('Last updated by');
    if (!uncommitted) rows += valueHtml(commit!.authorName, '', '', uncertainHtml(commit));
    else {
      rows += valueHtml('Not committed yet');
      if (commit) rows += valueHtml(`Last commit: ${commit.authorName}, ${when(commit.authorDate)}`, commit.authorDate, ' sb-colb-details-last', uncertainHtml(commit));
    }
  }
  return `<dl class="sb-colb-details" data-colb-details>${rows}</dl>`;
}

export interface ColumnDetails {
  html(path: string): string;
  /** The file, or what Git says about it, has changed. The old answer stays until the new one is there. */
  invalidate(): void;
  /** No details are shown: the next ones are read afresh. */
  forget(): void;
}

export function createColumnDetails(read: (path: string) => Promise<FileDetails>, changed: () => void): ColumnDetails {
  let path = '';
  let details: FileDetails | null = null;
  /** An answer to an older request is dropped. */
  let asked = 0;

  function load(): void {
    const mine = ++asked;
    void read(path).then((result) => {
      if (mine !== asked) return;
      details = result;
      changed();
    });
  }

  return {
    html(next) {
      if (next !== path) {
        path = next;
        details = null;
        load();
      }
      return fileDetailsHtml(details);
    },
    invalidate() {
      if (path) load();
    },
    forget() {
      path = '';
      asked++;
    },
  };
}
