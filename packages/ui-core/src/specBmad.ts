/**
 * What BMAD keeps outside the story files: planned work in `tickets.toml` and status in result files
 * (version 7), specs without a ticket, and `sprint-status.yaml` (version 6). It runs after the other
 * rules found the cards. Pure, like `specBoard.ts`.
 */
import { breakdowns, sprintStatuses, type SprintStatus } from './specSidecars.ts';
import { stemOf } from './specFile.ts';
import type { ParsedFile, SpecLevel } from './specFile.ts';
import type { SpecItem } from './specBoard.ts';
import { baseName, parentDir } from './ui/fileManage.ts';

/** A result file of a build, or a plan file of an older one. */
const RECEIPT_RE = /-(result|plan)$/i;
const blank = { priority: '', parent: null, parentReason: null, conflict: null, stages: null };
const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const join = (folder: string, name: string): string => (folder ? `${folder}/${name}` : name);

/** The container that owns a ticket folder: `epic-x/tickets/` belongs to `epic-x`. */
const ownerOf = (folder: string): string => (baseName(folder) === 'tickets' ? parentDir(folder) : folder);

export function applyBmad(items: Map<string, SpecItem>, files: readonly ParsedFile[], sidecars: readonly { path: string; text: string }[]): void {
  const tables = breakdowns(sidecars);
  /** Folder to the initiative or epic that `<folder>/<folder>.md` describes. */
  const containers = new Map<string, SpecItem>();
  for (const item of items.values()) {
    if (item.path === null || item.heading !== null || (item.level !== 'initiative' && item.level !== 'epic')) continue;
    if (stemOf(item.path) === baseName(parentDir(item.path))) containers.set(parentDir(item.path), item);
  }
  const card = (key: string, about: Pick<SpecItem, 'path' | 'level' | 'title'> & Partial<SpecItem>, parent: SpecItem | undefined): SpecItem => {
    const item: SpecItem = { key, heading: null, kind: null, id: '', status: '', dependsOn: [], ...blank, ...about };
    if (parent) [item.parent, item.parentReason] = [parent.key, 'folder'];
    items.set(key, item);
    return item;
  };
  /** An item of a table: it has no file of its own yet. */
  const planned = (
    path: string, anchor: string, at: number, level: SpecLevel, about: Partial<SpecItem> & { title: string }, parent: SpecItem | undefined
  ): SpecItem => card(`${path}#${anchor}`, { path, heading: anchor, at, row: true, level, ...about }, parent);

  // Child initiatives and epics that have no file yet.
  for (const { path, tables: rows } of tables) {
    const folder = parentDir(path);
    const above = containers.get(ownerOf(folder));
    rows.forEach(({ name, values }, at) => {
      const slug = text(values.slug);
      if ((name !== 'epic' && name !== 'initiative') || !/^[\w.-]+$/.test(slug)) return;
      // An older parent initiative has its children next to it.
      const beside = join(parentDir(ownerOf(folder)), slug);
      const child = containers.get(join(folder, slug)) ?? (name === 'initiative' ? containers.get(beside) : undefined);
      if (child) {
        if (name === 'initiative' && above?.level === 'initiative') [child.parent, child.parentReason] = [above.key, 'folder'];
        return;
      }
      containers.set(join(folder, slug), planned(path, `${name}-${text(values.id)}`, at, name, { title: text(values.title) || slug }, above));
    });
  }
  for (const [folder, item] of containers) {
    const above = baseName(parentDir(folder)) === 'tickets' ? containers.get(parentDir(parentDir(folder))) : undefined;
    if (item.level === 'initiative' && above?.level === 'initiative') [item.parent, item.parentReason] = [above.key, 'folder'];
  }

  const byPath = new Map(files.map((file) => [file.path, file]));
  // Other tools have `-plan` files with a `ticket` too: only where BMAD works is one a receipt. That is
  // `_bmad-output`, or the tree of a `tickets.toml` and the backlog next to it.
  const trees = tables.map(({ path }) => ownerOf(parentDir(path)));
  const inTree = (folder: string): boolean =>
    trees.some((tree) => [tree, join(parentDir(tree), 'backlog')].some((root) => root === '' || folder === root || folder.startsWith(`${root}/`)));
  const receipts = files.filter(
    (file) => RECEIPT_RE.test(stemOf(file.path)) && file.fields.text('ticket') !== '' &&
      (projectOf(file.path) !== null || inTree(parentDir(file.path)))
  );
  /** Folder and ticket ID to the card, and folder and file name to the card. */
  const byTicket = new Map<string, SpecItem>();
  for (const item of items.values()) {
    const file = item.heading === null && item.level === 'story' ? byPath.get(item.path ?? '') : undefined;
    if (!file || RECEIPT_RE.test(stemOf(file.path))) continue;
    const folder = parentDir(file.path);
    byTicket.set(`${folder}/${stemOf(file.path)}`, item);
    if (file.fields.text('id')) byTicket.set(`${folder}#${file.fields.text('id')}`, item);
  }

  /** The receipts of each entry that has no story file. */
  const receiptOf = new Map(receipts.map((file) => [`${parentDir(file.path)}#${file.fields.text('ticket')}`, file]));
  for (const { path, tables: rows } of tables) {
    const folder = parentDir(path);
    const above = containers.get(ownerOf(folder));
    rows.forEach(({ name, values }, at) => {
      const id = text(values.id);
      const ticket = `${folder}#${id}`;
      if (name !== 'entry' || !id || byTicket.has(ticket)) return;
      const receipt = receiptOf.get(ticket);
      const kind = text(values.type);
      const about = {
        id,
        title: text(values.title) || receipt?.fields.text('title') || `Ticket ${id}`,
        kind: kind === 'bug' || kind === 'spike' ? kind : null,
      };
      // The result file says more than the line in the table, so the card opens it.
      byTicket.set(ticket, receipt
        ? card(receipt.path, { path: receipt.path, level: 'story', ...about }, above)
        : planned(path, `entry-${id}`, at, 'story', about, above));
    });
  }

  for (const file of receipts) {
    const folder = parentDir(file.path);
    const ticket = file.fields.text('ticket');
    const story = byTicket.get(`${folder}#${ticket}`) ?? byTicket.get(`${folder}/${ticket}`);
    if (!story) continue;
    // An older plan file can be a card of its own.
    if (story.path !== file.path) items.delete(file.path);
    story.status = file.fields.text('status') || story.status;
  }

  // A file named `spec-…` means this only where BMAD works.
  const bmad = new Set(trees);
  const isHome = (folder: string): boolean =>
    baseName(folder) === '_bmad-output' || (containers.has(folder) && (bmad.has(folder) || /(^|\/)_bmad-output\//.test(folder)));
  addSpecs(files, items, (folder) => (isHome(folder) ? { parent: containers.get(folder) } : null), card);
  applySprints(sprintStatuses(sidecars), items);
}

/** `spec-<name>.md` is work without a ticket. Its result file names it as the `source`. */
function addSpecs(
  files: readonly ParsedFile[],
  items: Map<string, SpecItem>,
  homeOf: (folder: string) => { parent: SpecItem | undefined } | null,
  card: (key: string, about: Pick<SpecItem, 'path' | 'level' | 'title'> & Partial<SpecItem>, parent: SpecItem | undefined) => SpecItem
): void {
  for (const file of files) {
    const folder = parentDir(file.path);
    const stem = stemOf(file.path);
    if (!/^spec-/i.test(stem) || RECEIPT_RE.test(stem) || items.has(file.path)) continue;
    const home = homeOf(folder);
    const title = file.fields.text('title');
    if (!home || !title) continue;
    const result = files.find(
      (other) => parentDir(other.path) === folder && /-result$/i.test(stemOf(other.path)) &&
        baseName(other.fields.text('source').replace(/\\/g, '/')) === baseName(file.path)
    );
    const status = result?.fields.text('status') || file.fields.text('status');
    card(file.path, { path: file.path, level: 'story', title, status }, home.parent);
  }
}

/** The folder of the project, for a file in `_bmad-output`. Null: a custom output folder. */
const projectOf = (path: string): string | null => /^(.*?)_bmad-output\//.exec(path)?.[1] ?? null;

/** The folders that hold the sprint file, next to the folder of the planning files. */
const SPRINT_FOLDER_RE = /^(implementation([-_]artifacts)?|sprint[-_]artifacts|sprints?|stories)$/i;

/**
 * The files that a sprint status outside `_bmad-output` speaks for.
 * shortcut: a custom layout with the planning files outside this folder gets no status; read `_bmad/` config when users have one.
 */
function sprintScope(path: string): string {
  const folder = parentDir(path);
  return SPRINT_FOLDER_RE.test(baseName(folder)) ? parentDir(folder) : folder;
}

/**
 * BMAD 6 tracks status in `sprint-status.yaml`, so it wins over the story file. Only `backlog` does not:
 * a file that says more is further.
 */
function applySprints(sprints: readonly SprintStatus[], items: ReadonlyMap<string, SpecItem>): void {
  if (sprints.length === 0) return;
  for (const item of items.values()) {
    if (item.level !== 'story' && item.level !== 'epic') continue;
    const number = item.level === 'story' ? /^\d+\.\d+[a-z]?$/i.exec(item.id)?.[0] : /(?:^|-)(\d+)$/.exec(item.id)?.[1];
    if (!number) continue;
    const project = projectOf(item.path ?? item.key);
    for (const sprint of sprints) {
      if (projectOf(sprint.path) !== project) continue;
      const scope = project === null ? sprintScope(sprint.path) : '';
      if (scope && !(item.path ?? item.key).startsWith(`${scope}/`)) continue;
      const status = (item.level === 'story' ? sprint.stories : sprint.epics).get(number);
      if (status && (status !== 'backlog' || !item.status)) item.status = status;
    }
  }
}
