/**
 * Spec-driven frameworks that keep one folder or one file for each spec. The table says where the
 * items are. One engine reads every row. Only paths below a framework folder are affected.
 */
import { readFrontmatter } from './markdown/frontmatter.ts';
import { slugifyHeading } from './markdown/linkSlicer.ts';
import { WORK_KINDS, checklistOf, factsOf, realValue, stemOf, words } from './specFile.ts';
import type { Boxes, ParsedFile, SpecLevel } from './specFile.ts';
import { parentDir } from './ui/fileManage.ts';

interface ItemRule {
  /** Matches the path below the framework folder. Groups: `name`, and `group` and `closed` if they exist. */
  path: RegExp;
  level?: SpecLevel;
  /** Removed from the name before it becomes a title. */
  strip?: RegExp;
  /** Removed from the end of the first heading. */
  suffix?: RegExp;
  /** The front matter `id` must match. It also tells a real framework folder from another one. */
  id?: RegExp;
  /** The status of an item in a closed folder, if its own status does not close it. */
  closed?: string;
  /** A file in the same folder whose checkboxes give the status. */
  tasks?: string;
  /** Instead of `tasks`: the `tasks.md` files of the `item` folder give the status, counted by this task line. */
  taskLine?: RegExp;
  /** The file only stands for its `item` folder: its text gives no title or status. A lower number wins. */
  stand?: 1 | 2;
  /** A plan with its summary file (`-PLAN` is `-<done>`) is Done. Without it, the item is `open`. */
  done?: string;
  open?: string;
  /** The `group` folder is an item of this level, and the parent of its items. */
  groupLevel?: SpecLevel;
  /** The title is the first line below this tag, or else this word and the last number of the name. */
  tag?: string;
  numbered?: string;
  /** Group 1 is the title, for a file that writes it below the first heading. */
  titleLine?: RegExp;
  /** A written status wins over checkboxes. */
  written?: boolean;
  /** The status is its first known word, such as `Approved (by Sam)`. */
  firstWord?: boolean;
  takesPlans?: boolean;
  /** The checkboxes of a plan with the same date and topic (`joins`) belong to the item. */
  joins?: boolean;
  /** Boxes with no tick give no status: the method does not tick them. */
  unticked?: boolean;
  /** The text must match too. */
  content?: (body: string) => boolean;
  /** Fields that name the parent task and the milestone. An item with sub-items is a feature. */
  tree?: boolean;
  /** An item in a closed folder only counts if its own status closes it. */
  onlyClosed?: boolean;
  /** Only shown if the folder has another item. */
  secondary?: boolean;
}

interface Framework {
  /** The folder of the framework, after any other folders. */
  root: string;
  rules: readonly ItemRule[];
  /** Paths below the folder that never give a card. */
  silent?: RegExp;
  /** The same, but only if the folder has an item. */
  silentIfFound?: RegExp;
  /** The other files next to an item file belong to the item. */
  ownFolder?: boolean;
  /** A file below the folder that lists item folders with a mark, `[x]` or `[~]`. */
  registry?: string;
  /** A file that lists phases. A phase without items is a card of its own. */
  roadmap?: RegExp;
  /** A copy of the folder in a Git worktree gives no card. */
  noCopies?: boolean;
}

const COPY_RE = /(^|\/)(\.claude\/)?\.?worktrees\//i;
/** The header of a Superpowers plan, above the first section or code block. */
const isSuperpowersPlan = (body: string): boolean =>
  /^>.*REQUIRED SUB-SKILL.*superpowers:/m.test(body.split(/^(?:```|~~~|## )/m)[0]);
const DATE_RE = /^\d{4}-\d\d-\d\d(-\d{4})?-/;
/** 1.x and 2.x write `spec.md` and `tasks.md`, 3.x writes `plan.md`. */
const AGENT_OS_RULES: readonly ItemRule[] = [
  { path: /^(?<name>[^/]+)\/plan\.md$/i, strip: DATE_RE },
  { path: /^(?<name>[^/]+)\/spec\.md$/i, strip: DATE_RE, tasks: 'tasks' },
];

/** OpenSpec: the folder of one change. A change does not need a proposal. */
const CHANGE = '^(?<item>changes\\/(?:(?<closed>archive)\\/)?(?!archive\\/|\\.)(?<name>[^/]+))\\/';
/** The task line of OpenSpec (`src/utils/task-progress.ts`): any marker of one character, and only `x` is done. */
const OPENSPEC_TASK_RE = /^\s*(?:[-*+]|\d{1,9}[.)])\s*\[(?:\s*([^\]\s]?)\s*\](?![([])|\s+\])/;
const change = (file: string, stand?: 1 | 2): ItemRule => ({
  path: new RegExp(`${CHANGE}${file}\\.md$`, 'i'), strip: DATE_RE, taskLine: OPENSPEC_TASK_RE, closed: 'Archived', stand,
});

const BACKLOG: Framework = {
  // Backlog.md
  root: 'backlog',
  silentIfFound: /^(archive|drafts|docs|decisions|milestones)\//i,
  rules: [
    {
      path: /^(?:tasks|(?<closed>completed))\/(?<name>[^/]+)\.md$/i,
      id: /^[a-z]+-\d+(\.\d+)*$/i, strip: /^[a-z]+-[\d.]+ - /i, closed: 'Done', tree: true,
    },
    {
      // Version 1 kept finished tasks here, next to cancelled ones.
      path: /^(?<closed>archive\/tasks)\/(?<name>[^/]+)\.md$/i,
      id: /^[a-z]+-\d+(\.\d+)*$/i, strip: /^[a-z]+-[\d.]+ - /i, closed: 'Done', tree: true, onlyClosed: true,
    },
    { path: /^milestones\/(?<name>[^/]+)\.md$/i, level: 'epic', id: /^m-\d+$/i, strip: /^m-\d+ - /i, secondary: true },
  ],
};

const AIDLC_SILENT = /(^|\/)(archive\/|memory\.md$)/i;

export const FRAMEWORKS: readonly Framework[] = [
  {
    // OpenSpec
    root: 'openspec',
    silent: /^/,
    rules: [change('proposal'), change('(?:design|tasks)', 1), change('(?:specs\\/.+|(?:.+\\/)?tasks|[^/]+)', 2)],
  },
  {
    // Superpowers
    root: 'docs/superpowers',
    noCopies: true,
    silent: /^(specs|plans)\//i,
    rules: [
      {
        path: /^specs\/(?![^/]*-(results|report|review|notes)\.md$)(?<name>\d{4}-\d\d-\d\d-[^/]+)\.md$/i,
        strip: /^\d{4}-\d\d-\d\d-|-design$/gi, suffix: /\s+design$/i, firstWord: true, takesPlans: true, unticked: true,
      },
      { path: /^plans\/(?<name>\d{4}-\d\d-\d\d-[^/]+)\.md$/i, strip: /^\d{4}-\d\d-\d\d-|-(implementation-plan|implementation|plan)$/gi, joins: true, firstWord: true, unticked: true },
    ],
  },
  {
    // Superpowers before version 5. Other tools use this folder too, so the plan header decides.
    root: 'docs/plans',
    noCopies: true,
    rules: [
      {
        path: /^(?<name>\d{4}-\d\d-\d\d-[^/]+)\.md$/i,
        strip: /^\d{4}-\d\d-\d\d-|-(implementation-plan|implementation|plan)$/gi, joins: true, firstWord: true, unticked: true,
        content: isSuperpowersPlan,
      },
    ],
  },
  {
    // Agent OS
    root: 'agent-os/specs',
    ownFolder: true,
    rules: AGENT_OS_RULES,
  },
  {
    // Agent OS 1.x
    root: '.agent-os/specs',
    ownFolder: true,
    rules: AGENT_OS_RULES,
  },
  {
    // Task Master
    root: '.taskmaster/tasks',
    rules: [{ path: /^(?<name>task_0*(?<id>\d+)(_[^/]+)?)\.md$/i, titleLine: /^\*\*Title:\*\*[ \t]*(.+)$/m, written: true }],
  },
  {
    // Conductor
    root: 'conductor',
    ownFolder: true,
    registry: 'tracks.md',
    rules: [{ path: /^(?:tracks|(?<closed>archive))\/(?<name>[^/]+)\/spec\.md$/i, strip: /[-_]\d{8}$/, tasks: 'plan', closed: 'Archived' }],
  },
  {
    // GSD
    root: '.planning',
    silent: /^(?:(?!phases\/)[^/]+\/|(?:[^/]+\/)?workstreams\/[^/]+\/)?quick\//i,
    ownFolder: true,
    // Also below a project and a workstream folder.
    roadmap: /^(?:(?!(?:milestones|phases|quick)\/)[^/]+\/)?(?:workstreams\/[^/]+\/)?ROADMAP\.md$/i,
    rules: [
      {
        // The plan names of GSD Core's `plan-scan.cts`, at the top of a phase folder or in its `plans/` folder.
        path: /^(?:(?!(?:milestones|phases|quick)\/)[^/]+\/)?(?:workstreams\/[^/]+\/)?(?:phases|milestones\/(?<closed>[^/]+-phases|ws-[^/]+\/phases))\/(?<group>[^/]+)\/(?![^/]*(?:-OUTLINE|-PLAN-REVIEW|-SUMMARY|\.pre-bounce)\.md$)(?:plans\/(?=(?:[^/]*-)?PLAN-\d)(?![^/]*-PLAN-REVIEW))?(?<name>(?:[^/]*-)?PLAN(?:-\d+[^/]*)?)\.md$/i,
        strip: /-PLAN$|^(?:.*-)?PLAN-(?=\d)/i,
        done: 'SUMMARY', open: 'To Do', closed: 'Archived', groupLevel: 'feature', tag: 'objective', numbered: 'Plan',
      },
    ],
  },
  BACKLOG,
  { ...BACKLOG, root: '.backlog' },
  // AI-DLC: its diaries, and copies that were put aside, are not work.
  { root: 'aidlc-docs', silent: AIDLC_SILENT, rules: [] },
  { root: 'aidlc/spaces', silent: AIDLC_SILENT, rules: [] },
];

const ROOT_RE = new RegExp(`(^|/)(${FRAMEWORKS.map(({ root }) => root.replace(/\./g, '\\.')).join('|')})/`, 'i');

export interface FrameworkItem {
  key: string;
  /** Null for the folder of a group. */
  path: string | null;
  /** The section of an item inside its file. */
  heading?: string;
  level: SpecLevel;
  kind: string | null;
  id: string;
  title: string;
  status: string;
  priority: string;
  /** The name of the folder or file, so that other files can point to the item. */
  name: string;
  parent: string | null;
  parentReason: 'folder' | 'field' | null;
  /** The framework alone gives the parent. Links, folders and labels do not. */
  fixed: boolean;
}

export interface FrameworkResult {
  /** Files that are items or belong to one. The general rules do not see them. */
  claimed: Set<string>;
  items: FrameworkItem[];
}

type Column = (status: string) => 'open' | 'progress' | 'closed' | null;

interface Hit {
  file: ParsedFile;
  rule: ItemRule;
  /** The framework folder. */
  root: string;
  groups: Record<string, string | undefined>;
  plans: ParsedFile[];
  /** The task files of the `item` folder. */
  taskFiles?: ParsedFile[];
}

/** `add-dark_mode` is "Add dark mode". */
const readable = (name: string): string => {
  const text = name.replace(/[-_]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const TITLE_PREFIX_RE = /^(change proposal|change|proposal|design|specification|spec|track spec(ification)?|track|plan)\s*[:—–-]\s*/i;
const TITLE_SUFFIX_RE = /(\s*[:—–-]\s*(design( spec| doc| document)?|spec(ification)?|implementation plan|plan)|\s+(design spec|design document|design doc|implementation plan))$/i;
/** Headings that name the kind of file, not the spec. */
const GENERAL_TITLE_RE = /^(change )?(proposal|design|spec|specification|spec requirements document|plan|why|overview|summary)$/i;
const FIRST_WORD_RE = /^(approved|draft|proposed|implemented|superseded|completed?|done|in progress)\b/i;
const CHECKBOXES = { none: 'To Do', some: 'In Progress', all: 'Done' } as const;

/** The first heading of the text, if it is a `#` heading. A later `#` line is often a code comment. */
function firstHeading(file: ParsedFile): string {
  return /^ {0,3}(#{1,6})[ \t]/m.exec(file.body)?.[1] === '#' ? factsOf(file).h1 : '';
}

/** A long title is often a folded block, `title: >-`. */
function titleField(file: ParsedFile): string {
  const short = file.fields.text('title');
  // Inside single quotes, YAML writes one quote as two.
  if (/^title:[ \t]*'/m.test(file.text)) return short.replace(/''/g, "'");
  if (short || !/^title:[ \t]*[>|]/m.test(file.text)) return short;
  const block = readFrontmatter(file.text).entries.find((entry) => entry.key === 'title')?.text ?? '';
  return block.replace(/\s+/g, ' ').trim();
}

/** The first line below `<tag>`. */
function taggedLine(body: string, tag: string): string {
  const at = body.indexOf(`<${tag}>`);
  if (at === -1) return '';
  const line = body.slice(at + tag.length + 2, at + 600).trim().split('\n')[0].replace(/<\/.*$/, '').replace(/[*`]/g, '').trim();
  const short = line.length > 100 ? `${line.slice(0, 100).replace(/\s+\S*$/, '')}…` : line.replace(/\.$/, '');
  return realValue(short) ? short : '';
}

function titleOf({ file, rule }: Hit, name: string): string {
  if (rule.stand) return readable(name);
  const field = titleField(file);
  if (field) return field;
  const written = rule.titleLine?.exec(file.body)?.[1].replace(/[*`]/g, '').trim();
  if (written && realValue(written)) return written;
  if (rule.tag) {
    const line = taggedLine(file.body, rule.tag);
    if (line) return line;
  }
  let h1 = firstHeading(file).replace(TITLE_PREFIX_RE, '').replace(TITLE_SUFFIX_RE, '').trim();
  if (rule.suffix) h1 = h1.replace(rule.suffix, '');
  if (realValue(h1) && !GENERAL_TITLE_RE.test(h1)) return /\s/.test(h1) ? h1 : readable(h1);
  const number = rule.numbered ? /(\d+)[A-Za-z]?$/.exec(name)?.[1] : undefined;
  return number ? `${rule.numbered} ${number}` : readable(name);
}

const labelOf = (file: ParsedFile): string => file.fields.text('status') || factsOf(file).labels.status || '';

/** The summary of a plan, by the names that GSD Core accepts. */
function summaryOf(path: string, done: string, byPath: ReadonlyMap<string, ParsedFile>): ParsedFile | undefined {
  const folder = parentDir(path);
  const stem = stemOf(path);
  const numbers = /^(\d+[A-Z]?(?:\.\d+)*-\d+)(?=-)/i.exec(stem)?.[1] ?? /^(\d+)-PLAN-(\d+)/i.exec(stem)?.slice(1).join('-');
  for (const name of [stem.replace(/PLAN/i, done), `${stem}-${done}`, numbers && `${numbers}-${done}`]) {
    const found = name && name !== stem ? byPath.get(`${folder}/${name}.md`.toLowerCase()) : undefined;
    if (found) return found;
  }
  return undefined;
}

/** A summary with one of these records a stop, not finished work. */
const STOPPED_RE = /^(halted|blocked|failed)(\s+#.*)?$/i;

function statusOf(hit: Hit, byPath: ReadonlyMap<string, ParsedFile>, column: Column): string {
  const { file, rule, groups, plans } = hit;
  let label = rule.stand ? '' : labelOf(file) || plans.map(labelOf).find(Boolean) || '';
  if (rule.firstWord) label = FIRST_WORD_RE.exec(label)?.[1] ?? label;
  const group = column(label);
  const folder = parentDir(file.path);
  const summary = rule.done ? summaryOf(file.path, rule.done, byPath) : undefined;
  if (summary) return group === 'closed' ? label : STOPPED_RE.test(labelOf(summary).trim()) ? 'Blocked' : 'Done';
  if (groups.closed && rule.closed) return group === 'closed' ? label : rule.closed;
  if (group === 'progress' || group === 'closed' || (rule.written && group)) return label;
  const lists = rule.joins ? [file] : plans;
  const tasks = rule.tasks ? byPath.get(`${folder}/${rule.tasks}.md`.toLowerCase()) : undefined;
  const count: Boxes = { checked: 0, boxes: 0 };
  for (const list of tasks ? [...lists, tasks] : lists) {
    const found = checklistOf(list);
    count.checked += found.checked;
    count.boxes += found.boxes;
  }
  for (const list of hit.taskFiles ?? []) {
    for (const line of list.body.split('\n')) {
      const marker = rule.taskLine!.exec(line);
      if (!marker) continue;
      count.boxes++;
      if (marker[1]?.toLowerCase() === 'x') count.checked++;
    }
  }
  // Checked work says more than "Approved". Without any, the written status stays.
  if (count.checked > 0) return CHECKBOXES[count.checked === count.boxes ? 'all' : 'some'];
  return label || (count.boxes > 0 && !rule.unticked ? CHECKBOXES.none : (rule.open ?? ''));
}

/** `- [~] **Track: x**`, or the old `## [~] Track: x`. */
const ENTRY_RE = /^(?:[-*+]|##)[ \t]*\[([ x~])\][ \t]*(?:\*\*)?Track:/i;

/** The mark of each item folder in a registry, on the line of the entry or in a link below it. */
function readRegistry(body: string, root: string, marks: Map<string, string>): void {
  let mark = '';
  for (const line of body.split('\n')) {
    mark = ENTRY_RE.exec(line)?.[1].toLowerCase() ?? mark;
    const folder = mark && /\btracks\/([^/\s)\]]+)/.exec(line)?.[1];
    if (!folder) continue;
    marks.set(`${root}/tracks/${folder}`.toLowerCase(), mark);
    mark = '';
  }
}

/** The number and title of a phase folder: `01-base`, `CK-01-base`, `GSD.02-05-base` or `AUTH-LOGIN-login`. */
function phaseName(folder: string): { id: string; title: string } {
  const number = /^(?:[A-Z][A-Z0-9_]*\.\d+-|[A-Z][A-Z0-9_]*-(?=\d))?(\d+[A-Za-z]?(?:\.\d+)*(?:-\d\d(?!\d))*)-?/.exec(folder);
  const found = number ?? /^([A-Z][A-Z0-9_]*(?:-[A-Z0-9_]+)*)-(?=[a-z])/.exec(folder);
  const title = folder.slice(found?.[0].length ?? 0);
  return { id: found?.[1] ?? '', title: title ? readable(title) : folder };
}

/** `- [ ] **Phase 2: Name**` or `### Phase 2: Name`. */
const PHASE_LINE_RE = /^\s*(?:[-*]\s+\[([ xX])\]\s*|#{2,4}\s+)(?:\*\*)?Phase\s+([\w.-]+)(?:\s*\([^)]*\))?\s*:\s*(.+)$/;
/** `CK-01` and `1` are one phase. */
const phaseNumber = (id: string): string => id.toLowerCase().replace(/^[a-z][a-z0-9_]*-(?=\d)/, '').replace(/\d+/g, (n) => String(Number(n)));

/** True when the folder name starts with the phase ID, also after a project code: `1-name` is not in `11-name`. */
const namesPhase = (folder: string, id: string): boolean =>
  new RegExp(`^(?:[a-z][a-z0-9_]*(?:\\.\\d+)?-)?${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-`, 'i').test(folder);

/** The phases of a roadmap that no folder with plans stands for. */
function roadmapCards(file: ParsedFile, groups: ReadonlyMap<string, FrameworkItem>): FrameworkItem[] {
  const scope = parentDir(file.path);
  const phases = new Map<string, { id: string; title: string; mark: string; slug: string }>();
  let fenced = false;
  let section = '';
  for (const line of file.body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    if (heading) section = slugifyHeading(heading.trim());
    const match = PHASE_LINE_RE.exec(line);
    if (!match) continue;
    const [, mark = '', id, rest] = match;
    const title = rest.split('**')[0].replace(/\(INSERTED\)/i, '').trim();
    if (!realValue(title)) continue;
    const number = phaseNumber(id);
    const phase = phases.get(number);
    if (!phase) phases.set(number, { id, title, mark, slug: section });
    else {
      phase.mark ||= mark;
      if (heading) phase.slug = section;
    }
  }
  const folders = [...groups.values()].flatMap((group) => {
    const at = /^(.*)\/(phases|milestones\/v[^/]+-phases)\/[^/]+$/i.exec(group.key);
    return at && at[1] === scope ? [{ group, archived: at[2] !== 'phases' }] : [];
  });
  return [...phases]
    .filter(([number, { id, mark }]) =>
      !folders.some(({ group, archived }) =>
        // An open phase can use the number of an archived one again.
        !(archived && mark === ' ') && (phaseNumber(group.id) === number || namesPhase(group.name, id))))
    .map(([number, { id, title, mark, slug }]) => ({
      key: `${file.path}#phase:${number}`, path: file.path, heading: slug, level: 'feature', kind: null, id, title,
      status: mark === ' ' ? 'To Do' : mark ? 'Done' : '', priority: '', name: `phase ${number}`, parent: null, parentReason: null, fixed: true,
    }));
}

const dayOf = (name: string): number => Date.parse(name.slice(0, 10)) / 86_400_000;

/** The file name in the `**Spec:**` line of a plan. */
const namedSpec = (file: ParsedFile): string => {
  // The search takes quadratic time, so a very long line is skipped.
  for (const [line] of file.body.matchAll(/^\*\*Spec:?\*\*.{0,1000}$/gim)) {
    const name = /^\*\*Spec:?\*\*:?.*?([^\s/\\`'"()<>[\]]+\.md)\b/i.exec(line)?.[1];
    if (name) return name.toLowerCase();
  }
  return '';
};

/** Gives each plan to the spec that it names, else to the one with the same date and topic. A topic that only one spec has also counts, close in date. */
function joinPlans(hits: Hit[]): Hit[] {
  if (!hits.some((hit) => hit.rule.joins)) return hits;
  const topic = (hit: Hit): string => `${hit.root}/${hit.groups.name!.replace(hit.rule.strip!, '').toLowerCase()}`;
  const byTopic = new Map<string, Hit[]>();
  for (const hit of hits) {
    if (!hit.rule.takesPlans) continue;
    const list = byTopic.get(topic(hit));
    if (list) list.push(hit);
    else byTopic.set(topic(hit), [hit]);
  }
  return hits.filter((hit) => {
    if (!hit.rule.joins) return true;
    const name = namedSpec(hit.file);
    const named = name
      ? hits.find((spec) => spec.rule.takesPlans && spec.root === hit.root && spec.file.path.toLowerCase().endsWith(`/${name}`))
      : undefined;
    if (named) {
      named.plans.push(hit.file);
      return false;
    }
    const specs = byTopic.get(topic(hit)) ?? [];
    const date = hit.groups.name!.slice(0, 10);
    const same = specs.find((spec) => spec.groups.name!.startsWith(date));
    const spec = same ?? (specs.length === 1 && Math.abs(dayOf(specs[0].groups.name!) - dayOf(date)) <= 14 ? specs[0] : undefined);
    spec?.plans.push(hit.file);
    return !spec;
  });
}

/** A rule with an `item` group gives one card for each such folder, and collects its task files. */
function onePerFolder(hits: Hit[]): Hit[] {
  const folders = new Map<string, Hit[]>();
  for (const hit of hits) {
    if (!hit.groups.item) continue;
    const key = `${hit.root}/${hit.groups.item}`;
    const list = folders.get(key);
    if (list) list.push(hit);
    else folders.set(key, [hit]);
  }
  const kept = new Set<Hit>();
  for (const list of folders.values()) {
    const [first] = list.sort((a, b) => (a.rule.stand ?? 0) - (b.rule.stand ?? 0) || a.file.path.localeCompare(b.file.path));
    first.taskFiles = list.map((hit) => hit.file).filter((file) => stemOf(file.path).toLowerCase() === 'tasks');
    kept.add(first);
  }
  return hits.filter((hit) => !hit.groups.item || kept.has(hit));
}

/** `BACK-007.1`, `task-7.1` and `7.1` are one task. */
const taskNumber = (value: string): string => /\d+(\.\d+)*$/.exec(value)?.[0].split('.').map(Number).join('.') ?? '';

/** Sets the level and parent of tasks: a top task with sub-tasks is a feature, a milestone is an epic. */
function buildTrees(made: readonly { hit: Hit; item: FrameworkItem }[]): void {
  const tasks = new Map<string, { hit: Hit; item: FrameworkItem }>();
  const milestones = new Map<string, FrameworkItem>();
  for (const one of made) {
    const { hit, item } = one;
    if (hit.rule.level === 'epic') {
      for (const name of [item.id, item.title]) milestones.set(`${hit.root}/${words(name)}`, item);
    } else if (hit.rule.tree) {
      // A task in `tasks/` wins over a closed one with the same number.
      const key = `${hit.root}/${taskNumber(item.id)}`;
      if (!tasks.has(key) || !hit.groups.closed) tasks.set(key, one);
    }
  }
  const up = ({ hit, item }: { hit: Hit; item: FrameworkItem }): { hit: Hit; item: FrameworkItem } | undefined => {
    const number = taskNumber(item.id);
    const named = hit.file.fields.text('parenttaskid', 'parent');
    const parent = named ? taskNumber(named) : number.slice(0, Math.max(number.lastIndexOf('.'), 0));
    return parent && parent !== number ? tasks.get(`${hit.root}/${parent}`) : undefined;
  };
  for (const one of made) {
    const { hit, item } = one;
    if (!hit.rule.tree) continue;
    // Sub-tasks of sub-tasks stay stories below the top task.
    const seen = new Set([one]);
    let top = one;
    for (let next = up(top); next && !seen.has(next); next = up(top)) {
      seen.add(next);
      top = next;
    }
    // Tasks that name each other as parent have no top task.
    if (top !== one && !up(top)) {
      top.item.level = 'feature';
      top.item.kind = null;
      [item.parent, item.parentReason] = [top.item.key, 'field'];
    }
  }
  for (const { hit, item } of made) {
    if (!hit.rule.tree || item.parent) continue;
    const named = hit.file.fields.text('milestone');
    const milestone = named ? milestones.get(`${hit.root}/${words(named)}`) : undefined;
    if (milestone) [item.parent, item.parentReason] = [milestone.key, 'field'];
  }
}

/** Items handled between two places where detection can pause. */
const STEP = 100;

export function* readFrameworks(
  files: readonly ParsedFile[],
  column: Column,
  /** Backlog.md folders with another name, from its config. */
  backlogDirs: readonly string[] = []
): Generator<void, FrameworkResult> {
  const claimed = new Set<string>();
  const result: FrameworkResult = { claimed, items: [] };
  const inside: { file: ParsedFile; framework: Framework; root: string; rest: string }[] = [];
  for (const file of files) {
    if (!ROOT_RE.test(file.path) && backlogDirs.length === 0) continue;
    const slashed = `/${file.path}`.toLowerCase();
    // The innermost framework folder wins.
    let best: { framework: Framework; at: number; end: number } | null = null;
    for (const framework of FRAMEWORKS) {
      const at = slashed.lastIndexOf(`/${framework.root}/`);
      if (at >= 0 && (!best || at > best.at)) best = { framework, at, end: at + framework.root.length };
    }
    for (const dir of backlogDirs) {
      if (!slashed.startsWith(`/${dir.toLowerCase()}/`)) continue;
      const at = dir.lastIndexOf('/') + 1;
      if (!best || at >= best.at) best = { framework: BACKLOG, at, end: dir.length };
    }
    if (best) inside.push({ file, framework: best.framework, root: file.path.slice(0, best.end), rest: file.path.slice(best.end + 1) });
  }
  if (inside.length === 0) return result;
  const roadmaps = inside.filter(({ framework, rest }) => framework.roadmap?.test(rest));

  const byPath = new Map(inside.map(({ file }) => [file.path.toLowerCase(), file]));
  let hits: Hit[] = [];
  /** Folders whose other files belong to the item. */
  const owned = new Set<string>();
  /** Framework folders with a main item. */
  const found = new Set<string>();
  let read = 0;
  for (const { file, framework, root, rest } of inside) {
    if (++read % STEP === 0) yield;
    if (framework.noCopies && COPY_RE.test(file.path)) continue;
    for (const rule of framework.rules) {
      const match = rule.path.exec(rest);
      if (!match || (rule.id && !rule.id.test(file.fields.text('id'))) || (rule.content && !rule.content(file.body))) continue;
      if (rule.onlyClosed && column(labelOf(file)) !== 'closed') continue;
      hits.push({ file, rule, root, groups: match.groups ?? {}, plans: [] });
      if (!rule.secondary) found.add(root);
      // A nested plan also owns the files of its phase folder.
      if (framework.ownFolder) owned.add(parentDir(file.path).replace(/\/plans$/i, ''));
      break;
    }
  }
  hits = onePerFolder(hits.filter((hit) => !hit.rule.secondary || found.has(hit.root)));
  for (const hit of hits) claimed.add(hit.file.path);
  for (const { file, framework, root, rest } of inside) {
    if (framework.silent?.test(rest) || (found.has(root) && framework.silentIfFound?.test(rest))) claimed.add(file.path);
    else if (framework.ownFolder) {
      for (let dir = parentDir(file.path); dir.length > root.length; dir = parentDir(dir)) {
        if (owned.has(dir)) claimed.add(file.path);
      }
    }
  }

  /** Item folder to its mark in the registry. */
  const marks = new Map<string, string>();
  for (const { file, framework, root, rest } of inside) {
    if (framework.registry === rest.toLowerCase()) readRegistry(file.body, root, marks);
  }

  const groups = new Map<string, FrameworkItem>();
  const made: { hit: Hit; item: FrameworkItem }[] = [];
  for (const hit of joinPlans(hits)) {
    if (made.length % STEP === 0) yield;
    const { file, rule, root, groups: named } = hit;
    // The name of a folder item is the folder, else the file.
    const raw = named.name ?? stemOf(file.path);
    const name = rule.strip ? raw.replace(rule.strip, '') : raw;
    const type = rule.stand ? '' : words(file.fields.text('type'));
    const item: FrameworkItem = {
      key: file.path,
      path: file.path,
      level: rule.level ?? 'story',
      kind: rule.level ? null : WORK_KINDS.has(type) ? type : null,
      id: named.id ?? (rule.id ? file.fields.text('id') : rule.numbered && /\d/.test(name) ? name : ''),
      title: titleOf(hit, name),
      status: statusOf(hit, byPath, column),
      priority: rule.stand ? '' : file.fields.text('priority') || factsOf(file).labels.priority || '',
      name,
      parent: null,
      parentReason: null,
      fixed: rule.tree === true || rule.level !== undefined,
    };
    const mark = marks.get(parentDir(file.path).toLowerCase());
    if (mark === '~') item.status = 'In Progress';
    else if (mark === 'x' && column(item.status) !== 'closed') item.status = 'Done';
    if (rule.groupLevel) {
      const folder = parentDir(file.path).replace(/\/plans$/i, '');
      let group = groups.get(folder);
      if (!group) {
        group = {
          key: folder, path: null, level: rule.groupLevel, kind: null, ...phaseName(named.group!),
          status: '', priority: '', name: named.group!, parent: null, parentReason: null, fixed: false,
        };
        groups.set(folder, group);
        result.items.push(group);
      }
      [item.parent, item.parentReason, item.fixed] = [folder, 'folder', true];
    }
    result.items.push(item);
    made.push({ hit, item });
  }
  buildTrees(made);
  for (const { file } of roadmaps) {
    const cards = roadmapCards(file, groups);
    if (cards.length > 0) claimed.add(file.path);
    result.items.push(...cards);
  }
  return result;
}
