/** Shared spec header, breadcrumb, and compact metadata helpers for board view, full spec tabs, and bottom sheets. */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import {
  isYamlBlockScalarHeader,
  parseDateValue,
  parseFrontmatterLineMeta,
  parseYamlFrontmatter,
  readFrontmatter,
  type FrontmatterEntry,
} from '../markdown/frontmatter.ts';
import { frontmatterCandidatePaths, resolveFrontmatterLink, type FrontmatterLink } from '../markdown/frontmatterLinks.ts';
import { spliceBlockLines, type SpecBlock } from '../markdown/parser.ts';
import { plainText } from '../markdown/specVisuals.ts';
import type { SpecItem, SpecLevel } from '../specBoard.ts';
import { realValue } from '../specFile.ts';
import { priorityTone, statusTone } from '../specStatus.ts';
import type { SpecFact } from '../specSummary.ts';
import { columnCounts, priorityOf, specFilePath, type PriorityLevel, type SpecModel, type SpecNode } from '../specView.ts';
import { wantsNewTab } from './contextMenu.ts';
import { baseName, relativePath as relativeFilePath } from './fileManage.ts';
import { createFrontmatterTable } from './frontmatterTable.ts';
import { iconSvg } from './icons.ts';

export const BOARD_METADATA_LIMIT = 5;
export const HEADER_METADATA_LIMIT = 3;

const HEADER_EXCLUDED_KEYS = new Set(['type', 'id', 'title', 'description', 'status', 'priority']);
/** Fields that name the parent spec. The breadcrumb already shows it. */
const PARENT_KEYS = new Set(['epic', 'epic-id', 'parent', 'parent-id']);
const PRIORITY_LABELS: Record<PriorityLevel, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export interface SpecCrumbItem {
  scope: string | null;
  crumb: string;
  title: string;
  current?: boolean;
  level?: SpecLevel | null;
}

export interface CompactMetadataField {
  key: string;
  name: string;
  value: string;
  entry: FrontmatterEntry;
}

export interface SpecHeaderMetadata {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  hasStatusKey: boolean;
  hasPriorityKey: boolean;
  allFacts: CompactMetadataField[];
  topFacts: CompactMetadataField[];
  restFacts: CompactMetadataField[];
  hasParsedEntries: boolean;
}

export interface SpecFileHeaderOptions {
  model: SpecModel;
  path: string;
  crumbs: readonly SpecCrumbItem[];
  item: SpecItem | null;
  node: SpecNode | null;
  frontmatterYaml: string;
  editing: boolean;
  onToggleEditing: (editing: boolean) => void;
  onOpenScope: (scope: string, newTab: boolean) => void;
  mountDetailsEditor: (host: HTMLElement) => void;
  renderValue: (entry: FrontmatterEntry, linkFor?: (key: string, text: string) => FrontmatterLink | null) => string;
  knownFiles?: readonly string[];
  getActivePath?: () => string;
  getFileInfo?: (path: string) => Promise<unknown>;
  /** Adds what only the spec board knows: readable spec names, visuals and files. */
  decorate?: (header: HTMLElement, path: string) => void;
}

/** Human-readable label for a metadata field key (e.g. `due_date` -> `Due date`, `links.jira` -> `Links / jira`). */
export function formatMetadataKey(key: string): string {
  return key
    .split('.')
    .map((part, idx) => {
      const words = part.replace(/[_-]+/g, ' ').trim();
      return idx === 0 ? words.replace(/^[a-z]/, (ch) => ch.toUpperCase()) : words;
    })
    .filter(Boolean)
    .join(' / ') || key;
}

function formatCompactEntryValue(entry: FrontmatterEntry): string {
  if (entry.items) {
    return entry.items.map((v) => v.trim()).filter(realValue).join(', ');
  }
  const raw = (entry.text ?? '').trim();
  if (!raw) return '';
  if (entry.multiline) {
    const collapsed = raw.replace(/\s+/g, ' ').trim();
    return realValue(collapsed) ? collapsed : '';
  }
  if (!realValue(raw)) return '';
  const date = parseDateValue(raw);
  return date ? date.datePart : raw;
}

function canFlattenYamlMap(yamlText: string, rawScalarHeader: string | undefined): boolean {
  if (!yamlText.trim() || (rawScalarHeader && isYamlBlockScalarHeader(rawScalarHeader))) return false;
  const lines = yamlText.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() && !/^\s*#/.test(l));
  if (lines.length === 0) return false;
  return lines.every((line) => /^(?:\s+|-\s+|[A-Za-z0-9_."'-][^:\n]*:)/.test(line));
}

function flattenEntries(yamlText: string, prefix = '', depth = 0): FrontmatterEntry[] {
  const { entries } = parseYamlFrontmatter(yamlText);
  if (depth >= 3) return entries.map((e) => ({ ...e, key: prefix ? `${prefix}.${e.key}` : e.key }));
  const lineRaw = new Map(parseFrontmatterLineMeta(`---\n${yamlText}\n---`).map((m) => [m.key, m.rawValue]));
  const out: FrontmatterEntry[] = [];
  for (const entry of entries) {
    const fullKey = prefix ? `${prefix}.${entry.key}` : entry.key;
    const isMetaRoot = depth === 0 && entry.key.trim().toLowerCase() === 'metadata';
    if (entry.multiline && entry.text && (isMetaRoot || canFlattenYamlMap(entry.text, lineRaw.get(entry.key)))) {
      const nestedPrefix = isMetaRoot ? '' : fullKey;
      const nested = flattenEntries(entry.text, nestedPrefix, depth + 1);
      if (nested.length > 0) {
        out.push(...nested);
        continue;
      }
    }
    out.push({ ...entry, key: fullKey });
  }
  return out;
}

/** Extracts header-promoted fields and flattened compact metadata from raw YAML frontmatter. */
export function extractHeaderMetadata(rawYaml: string): SpecHeaderMetadata {
  const flat = flattenEntries(rawYaml);
  const seenKeys = new Set<string>();
  let id = '';
  let title = '';
  let description = '';
  let summary = '';
  let status = '';
  let priority = '';
  let hasStatusKey = false;
  let hasPriorityKey = false;
  const candidates: CompactMetadataField[] = [];

  for (const entry of flat) {
    const keyLower = entry.key.trim().toLowerCase();
    if (seenKeys.has(keyLower)) continue;
    seenKeys.add(keyLower);

    const val = formatCompactEntryValue(entry);
    if (keyLower === 'id') {
      if (val) id = val;
      continue;
    }
    if (keyLower === 'title') {
      if (val) title = val;
      continue;
    }
    if (keyLower === 'description') {
      if (val) description = val;
      continue;
    }
    if (keyLower === 'summary') {
      if (val) summary = val;
      candidates.push({ key: entry.key, name: formatMetadataKey(entry.key), value: val, entry });
      continue;
    }
    if (keyLower === 'status') {
      hasStatusKey = true;
      if (val) status = val;
      continue;
    }
    if (keyLower === 'priority') {
      hasPriorityKey = true;
      if (val) priority = val;
      continue;
    }
    if (HEADER_EXCLUDED_KEYS.has(keyLower) || !val) continue;
    candidates.push({ key: entry.key, name: formatMetadataKey(entry.key), value: val, entry });
  }

  const usedSummary = !description && Boolean(summary);
  if (usedSummary) description = summary;
  const allFacts = candidates.filter((field) => field.value && !(usedSummary && field.key.trim().toLowerCase() === 'summary'));
  return {
    id,
    title,
    description,
    status,
    priority,
    hasStatusKey,
    hasPriorityKey,
    allFacts,
    topFacts: allFacts.slice(0, HEADER_METADATA_LIMIT),
    restFacts: allFacts.slice(HEADER_METADATA_LIMIT),
    hasParsedEntries: parseYamlFrontmatter(rawYaml).entries.length > 0,
  };
}

/** Extracts top 5 compact facts from a Markdown file's frontmatter for board view headers. */
export function extractCompactFactsFromMarkdown(markdown: string, labelFor?: (key: string, text: string) => string | null): SpecFact[] {
  const { entries } = readFrontmatter(markdown);
  if (entries.length === 0) return [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (!/^---[ \t]*$/.test((lines[0] ?? '').replace(/^\uFEFF/, ''))) return [];
  const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line));
  if (end <= 1) return [];
  const rawYaml = lines.slice(1, end).join('\n');
  return extractHeaderMetadata(rawYaml).allFacts.slice(0, BOARD_METADATA_LIMIT).map(({ name, value, entry }) => {
    const parts = entry.items ? entry.items.map((v) => v.trim()).filter(realValue) : [value];
    const text = parts.map((part) => labelFor?.(entry.key, part) ?? part).join(', ');
    return text === value ? { name, value } : { name, value: text, hint: value };
  });
}

function normalizeHeadingText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function stripLeadingSpecId(heading: string, specId?: string): string {
  const trimmed = heading.trim();
  if (specId?.trim()) {
    const escaped = specId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const explicit = trimmed.match(new RegExp(`^${escaped}\\s*[:\\-–—]\\s*(.+)$`, 'i'));
    if (explicit?.[1]) return explicit[1];
  }
  const generic = trimmed.match(/^(?:\d+|[A-Za-z][A-Za-z0-9_-]*\d[A-Za-z0-9_-]*)\s*(?::\s*|[-–—]\s+)(.+)$/);
  return generic?.[1] ?? trimmed;
}

/** Extracts clean plain text from an ATX or Setext heading block's raw Markdown. */
export function headingBlockPlainText(raw: string): string {
  const firstLine = raw.replace(/\r\n/g, '\n').split('\n')[0] ?? '';
  const atx = firstLine.replace(/^\s{0,3}#{1,6}[ \t]*/, '').replace(/[ \t]+#+[ \t]*$/, '');
  return plainText(atx);
}

/** Returns true when a heading's text matches the spec title (with optional leading spec ID + separator). */
export function isDuplicateTitleHeading(headingText: string, specTitle: string, specId?: string): boolean {
  const normTitle = normalizeHeadingText(specTitle);
  const normHeading = normalizeHeadingText(headingText);
  if (!normTitle || !normHeading) return false;
  if (normHeading === normTitle) return true;
  const stripped = normalizeHeadingText(stripLeadingSpecId(headingText, specId));
  return Boolean(stripped) && stripped === normTitle;
}

/** Returns the index of the first visible content block if it is a non-diff H1 matching `specTitle`. */
export function findDuplicateTitleHeadingIndex(
  blocks: readonly SpecBlock[],
  specTitle: string,
  specId: string | undefined,
  isHiddenComment: (block: SpecBlock) => boolean,
  hasActiveDiff?: (block: SpecBlock) => boolean
): number {
  if (!specTitle.trim()) return -1;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type === 'frontmatter' && !hasActiveDiff?.(block)) continue;
    if (block.isLinkDefinition) continue;
    if (block.type === 'htmlComment' && !hasActiveDiff?.(block) && isHiddenComment(block)) continue;
    if (block.type === 'heading' && (block.depth ?? 1) === 1 && !hasActiveDiff?.(block)) {
      return isDuplicateTitleHeading(headingBlockPlainText(block.raw), specTitle, specId) ? i : -1;
    }
    return -1;
  }
  return -1;
}

/** Computes the duplicate H1 block index for a detected spec file inside `board.model()`, or `-1`. */
export function findSpecDuplicateTitleHeadingIndex(
  model: SpecModel | null,
  path: string,
  blocks: readonly SpecBlock[],
  isHiddenComment: (block: SpecBlock) => boolean,
  hasActiveDiff?: (block: SpecBlock) => boolean
): number {
  if (!model || !path || specFilePath(model, path).length === 0) return -1;
  const fmBlock = blocks.find((b) => b.type === 'frontmatter' && !hasActiveDiff?.(b));
  const fmMeta = fmBlock ? extractHeaderMetadata(fmBlock.value ?? '') : null;
  const ownSpec = [...model.items.values()].find((item) => item.path === path && item.heading === null) ?? null;
  const specTitle = fmMeta?.title || ownSpec?.title || baseName(path);
  const specId = fmMeta?.id || ownSpec?.id || undefined;
  return findDuplicateTitleHeadingIndex(blocks, specTitle, specId, isHiddenComment, hasActiveDiff);
}

export function renderStatusPillHtml(status: string): string {
  const trimmed = status.trim();
  if (!trimmed) return '';
  return `<span class="spec-frontmatter-status" data-status="${statusTone(trimmed)}">${escapeHtml(trimmed)}</span>`;
}

export function renderPriorityBadgeHtml(rawPriority: string): string {
  const trimmed = rawPriority.trim();
  if (!trimmed) return '';
  const level = priorityOf({ priority: trimmed } as SpecItem);
  if (level) {
    return `<span class="sb-bp-line"><span class="sb-bp-mark sb-bp-${level}">${iconSvg(`priority-${level}`, 14)}</span>${PRIORITY_LABELS[level]}</span>`;
  }
  return `<span class="spec-frontmatter-status" data-status="${priorityTone(trimmed)}">${escapeHtml(trimmed)}</span>`;
}

export function renderSpecProgressHtml(model: SpecModel, node: SpecNode | null | undefined): string {
  if (!node || node.stories.length === 0) return '';
  const counts = columnCounts(model, node.stories);
  const parts = (['closed', 'progress', 'open', 'none'] as const)
    .filter((c) => counts[c] > 0)
    .map((c) => `<i class="sb-bp-${c}" data-spec-tone="${c}" style="flex-grow:${counts[c]}"></i>`)
    .join('');
  return `<span class="sb-bp-bar" aria-hidden="true">${parts}</span><span>${node.closed} of ${node.stories.length} closed</span>`;
}

export function renderCompactFactsHtml(facts: readonly SpecFact[], cls = 'sb-spec-hdr-facts'): string {
  if (facts.length === 0) return '';
  const rows = facts
    .map(({ name, value, hint }) => `<div title="${escapeHtml(`${name}: ${hint ?? value}`)}"><dt>${escapeHtml(name)}:</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join('');
  return `<dl class="${cls}">${rows}</dl>`;
}

export function renderSpecBreadcrumbHtml(
  items: readonly SpecCrumbItem[],
  opts: { scopeAttr: 'data-bp-scope' | 'data-spec-scope'; navClass: string; itemClass: string; sepClass?: string; iconSize?: number }
): string {
  if (items.length === 0) return '';
  const iconSize = opts.iconSize ?? 14;
  const sepTag = opts.sepClass ? `<span class="${opts.sepClass}" aria-hidden="true">${iconSvg('chevron-right', iconSize)}</span>` : iconSvg('chevron-right', iconSize);
  const list = items
    .map((entry, idx) => {
      const isLast = entry.current ?? idx === items.length - 1;
      const cls = `${opts.itemClass}${isLast ? ' is-current' : ''}`;
      const currentAttr = isLast ? ' aria-current="page"' : '';
      const sep = idx < items.length - 1 ? sepTag : '';
      if (entry.scope === null) {
        return `<li><span class="${cls}" title="${escapeHtml(entry.title)}"${currentAttr}>${escapeHtml(entry.crumb)}</span>${sep}</li>`;
      }
      return `<li><button type="button" class="${cls}" ${opts.scopeAttr}="${escapeHtml(entry.scope)}" title="${escapeHtml(entry.title)}"${currentAttr}>${escapeHtml(entry.crumb)}</button>${sep}</li>`;
    })
    .join('');
  return `<nav aria-label="Path"><ol class="${opts.navClass}">${list}</ol></nav>`;
}

/** Picks the rows that are visible without "Show more". The rest keep their frontmatter order. */
export function splitHeaderFacts(facts: readonly CompactMetadataField[], parentShown: boolean) {
  const top = facts
    .filter((fact) => !parentShown || !PARENT_KEYS.has(fact.key.trim().toLowerCase()))
    .slice(0, HEADER_METADATA_LIMIT);
  return { top, rest: facts.filter((fact) => !top.includes(fact)) };
}

/** Renders a 2-column vertical key-value grid. Rows after `visible` are collapsed by default. */
export function renderSpecKeyValueGridHtml(
  facts: readonly CompactMetadataField[],
  renderValue: (entry: FrontmatterEntry) => string,
  expanded = false,
  visible = HEADER_METADATA_LIMIT
): string {
  if (facts.length === 0) return '';
  const rows = facts
    .map((fact, idx) => {
      const isExtra = idx >= visible;
      const extraAttr = isExtra ? (expanded ? ' data-spec-hdr-extra' : ' data-spec-hdr-extra hidden') : '';
      return `<div class="sb-spec-hdr-kv" data-spec-key="${escapeHtml(fact.key)}"${extraAttr}><dt class="spec-frontmatter-key">${escapeHtml(fact.name)}</dt><dd class="spec-frontmatter-val">${renderValue(fact.entry)}</dd></div>`;
    })
    .join('');
  return `<dl class="spec-frontmatter-grid sb-spec-hdr-grid">${rows}</dl>`;
}

/** Renders the read-only compact header + top 3 vertical list and optional Show more/less toggle for bottom sheets. */
export function renderCompactFrontmatterHtml(
  rawYaml: string,
  renderValue: (entry: FrontmatterEntry) => string
): string {
  const meta = extractHeaderMetadata(rawYaml);
  if (!meta.hasParsedEntries) {
    const inner = rawYaml.trim()
      ? `<pre class="spec-frontmatter-raw"><code>${escapeHtml(rawYaml)}</code></pre>`
      : '<div class="spec-frontmatter-empty">Empty front matter</div>';
    return `<div class="spec-frontmatter"><div class="spec-frontmatter-body">${inner}</div></div>`;
  }
  const titleHtml = meta.title ? `<h1 class="sb-spec-hdr-h1">${escapeHtml(meta.title)}</h1>` : '';
  const statusHtml = renderStatusPillHtml(meta.status);
  const priorityHtml = renderPriorityBadgeHtml(meta.priority);
  const subHtml = statusHtml || priorityHtml ? `<div class="sb-spec-hdr-sub">${statusHtml}${priorityHtml}</div>` : '';
  const summaryHtml = meta.description ? `<p class="sb-spec-hdr-summary">${escapeHtml(meta.description)}</p>` : '';
  const hasRest = meta.restFacts.length > 0;
  const gridHtml = renderSpecKeyValueGridHtml(meta.allFacts, renderValue, false);
  // Hidden without extra rows, until the description turns out to be cut.
  const moreBtn = hasRest || meta.description
    ? `<div class="sb-spec-hdr-actions"><button type="button" class="sb-spec-hdr-more" data-spec-hdr-toggle aria-expanded="false"${hasRest ? '' : ' hidden'}>Show more</button></div>`
    : '';
  const metaHtml = (gridHtml ? `<div class="sb-spec-hdr-meta">${gridHtml}</div>` : '') + moreBtn;
  if (!titleHtml && !subHtml && !summaryHtml && !metaHtml) return '';
  return `<header class="sb-spec-hdr is-sheet">${titleHtml}${subHtml}${summaryHtml}${metaHtml}</header>`;
}

/** Handles clicking the read-only Show more / Show less toggle inside a bottom sheet or full spec header. */
export function toggleSpecHeaderRest(toggleBtn: HTMLElement): boolean {
  const header = toggleBtn.closest('.sb-spec-hdr');
  if (!header) return false;
  const nextOpen = toggleBtn.getAttribute('aria-expanded') !== 'true';
  header.querySelectorAll<HTMLElement>('[data-spec-hdr-extra]').forEach((row) => {
    row.hidden = !nextOpen;
  });
  header.querySelector('.sb-spec-hdr-summary')?.classList.toggle('is-open', nextOpen);
  toggleBtn.setAttribute('aria-expanded', String(nextOpen));
  toggleBtn.textContent = nextOpen ? 'Show less' : 'Show more';
  return true;
}

/** Show more is there only if it reveals something: more rows, or the rest of a cut description. */
function syncSpecHeaderMore(header: HTMLElement): void {
  const button = header.querySelector<HTMLElement>('[data-spec-hdr-toggle]');
  if (!button) return;
  const summary = header.querySelector<HTMLElement>('.sb-spec-hdr-summary');
  // An open or not yet shown description cannot be measured, so the last answer stays.
  if (summary && !summary.classList.contains('is-open') && summary.clientHeight > 0) {
    summary.dataset.clipped = String(summary.scrollHeight > summary.clientHeight + 1);
  }
  const editing = header.querySelector('[data-spec-hdr-edit]')?.getAttribute('aria-expanded') === 'true';
  button.hidden = editing || (!header.querySelector('[data-spec-hdr-extra]') && summary?.dataset.clipped !== 'true');
}

/** Cuts the description to three lines, and measures again when its width changes. The observer goes with the header. */
export function watchSpecHeaderClamp(header: HTMLElement): void {
  const summary = header.querySelector<HTMLElement>('.sb-spec-hdr-summary');
  if (!summary) return;
  summary.classList.add('is-clamped');
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => syncSpecHeaderMore(header)).observe(summary);
}

/** Builds the unified in-page header for a detected spec inside the full spec tab. */
export function createSpecFileHeader(opts: SpecFileHeaderOptions): HTMLElement {
  const {
    model,
    path,
    crumbs,
    item,
    node,
    frontmatterYaml,
    editing,
    onToggleEditing,
    onOpenScope,
    mountDetailsEditor,
    renderValue,
    knownFiles = [],
    getActivePath,
    getFileInfo,
  } = opts;
  const meta = extractHeaderMetadata(frontmatterYaml);
  const title = meta.title || item?.title || baseName(path);
  const status = meta.hasStatusKey ? meta.status : (item?.status ?? '');
  const priority = meta.hasPriorityKey ? meta.priority : (item?.priority ?? '');
  const level: SpecLevel | null = item?.level ?? null;

  const header = document.createElement('header');
  header.className = 'sb-spec-hdr';

  const navHtml = renderSpecBreadcrumbHtml(
    crumbs.map((c, idx) => ({ scope: c.scope, crumb: c.crumb, title: c.title, current: idx === crumbs.length - 1 })),
    { scopeAttr: 'data-spec-scope', navClass: 'sb-spec-hdr-path', itemClass: 'sb-spec-hdr-crumb', iconSize: 14 }
  );
  const levelIcon = level
    ? `<span class="sb-spec-hdr-level" data-spec-tone="${level}">${iconSvg(`spec-${level}`, 22)}<span class="sb-sr-only">${escapeHtml(level)}</span></span>`
    : '';
  const progressHtml = renderSpecProgressHtml(model, node);
  const statusHtml = renderStatusPillHtml(status);
  const priorityHtml = renderPriorityBadgeHtml(priority);
  const subHtml = progressHtml || statusHtml || priorityHtml
    ? `<div class="sb-spec-hdr-sub">${progressHtml}${statusHtml}${priorityHtml}</div>`
    : '';
  const summaryHtml = meta.description ? `<p class="sb-spec-hdr-summary">${escapeHtml(meta.description)}</p>` : '';
  const linkFor = (key: string, text: string) => resolveFrontmatterLink(key, text, getActivePath?.() ?? path, knownFiles);
  const parentShown = crumbs.slice(0, -1).some((c) => c.level);
  const { top, rest } = splitHeaderFacts(meta.allFacts, parentShown);
  const gridHtml = renderSpecKeyValueGridHtml([...top, ...rest], (entry) => renderValue(entry, linkFor), false, top.length);
  const metaHtml = gridHtml ? `<div class="sb-spec-hdr-meta"${editing ? ' hidden' : ''}>${gridHtml}</div>` : '';
  const moreHtml = rest.length > 0 || meta.description
    ? `<button type="button" class="sb-spec-hdr-more" data-spec-hdr-toggle aria-expanded="false"${editing || rest.length === 0 ? ' hidden' : ''}>Show more</button>`
    : '';
  const editHtml = `<button type="button" class="sb-spec-hdr-edit" data-spec-hdr-edit aria-expanded="${editing}">${editing ? 'Done' : 'Edit'}</button>`;

  header.innerHTML = `${navHtml}<h1 class="sb-spec-hdr-h1">${levelIcon}<span>${escapeHtml(title)}</span></h1>${subHtml}${summaryHtml}${metaHtml}<div class="sb-spec-hdr-actions">${moreHtml}${editHtml}</div>`;

  const detailsHost = document.createElement('div');
  detailsHost.className = 'sb-spec-hdr-details';
  detailsHost.hidden = !editing;
  header.appendChild(detailsHost);

  const metaHost = header.querySelector<HTMLElement>('.sb-spec-hdr-meta');
  if (metaHost && getFileInfo) {
    resolveFrontmatterLinkWarnings(metaHost, path, getActivePath ?? (() => path), getFileInfo);
  }

  let mounted = false;
  if (editing) {
    mounted = true;
    mountDetailsEditor(detailsHost);
  }

  const toggleBtn = header.querySelector<HTMLButtonElement>('[data-spec-hdr-toggle]');
  toggleBtn?.addEventListener('click', () => {
    toggleSpecHeaderRest(toggleBtn);
  });

  const editBtn = header.querySelector<HTMLButtonElement>('[data-spec-hdr-edit]');
  editBtn?.addEventListener('click', () => {
    const next = Boolean(detailsHost.hidden);
    detailsHost.hidden = !next;
    if (metaHost) metaHost.hidden = next;
    editBtn.setAttribute('aria-expanded', String(next));
    syncSpecHeaderMore(header);
    editBtn.textContent = next ? 'Done' : 'Edit';
    if (next && !mounted) {
      mounted = true;
      mountDetailsEditor(detailsHost);
    }
    onToggleEditing(next);
  });

  const navEl = header.querySelector<HTMLElement>('nav');
  if (navEl) {
    const onCrumbClick = (e: MouseEvent) => {
      const scope = (e.target as HTMLElement).closest<HTMLElement>('[data-spec-scope]')?.dataset.specScope;
      if (!scope || e.button > 1) return;
      if (wantsNewTab(e)) onOpenScope(scope, true);
      else if (e.button === 0) onOpenScope(scope, false);
    };
    navEl.addEventListener('click', onCrumbClick);
    navEl.addEventListener('auxclick', onCrumbClick);
    navEl.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
  }

  watchSpecHeaderClamp(header);
  opts.decorate?.(header, path);
  return header;
}

export interface FrontmatterDetailsPanelOptions {
  block: SpecBlock | null;
  embedded?: boolean;
  detailsCollapsed: boolean;
  rawFrontmatter: boolean;
  getText: () => string;
  getActivePath: () => string;
  getKnownFiles: () => readonly string[];
  getFileInfo?: (path: string) => Promise<unknown>;
  isInRightPanel: (body: HTMLElement) => boolean;
  getFocusScope: (inRightPanel: boolean) => HTMLElement;
  captureScrollPositions: () => () => void;
  applyMutation: (nextText: string) => void;
  onEditCommit: () => void;
  onRawChange: (nextRaw: boolean) => void;
  onDetailsCollapsedChange: (collapsed: boolean) => void;
  setRefreshCallback: (fn: (() => void) | null) => void;
}

function resolveFrontmatterLinkWarnings(
  body: HTMLElement,
  docPath: string,
  getActivePath: () => string,
  getFileInfo: ((path: string) => Promise<unknown>) | undefined
): void {
  if (!getFileInfo || !docPath) return;
  const slashIdx = docPath.lastIndexOf('/');
  const currentDir = slashIdx > 0 ? docPath.slice(0, slashIdx) : '';
  body.querySelectorAll<HTMLSpanElement>('.spec-frontmatter-link-warn').forEach((warnEl) => {
    const anchor = warnEl.previousElementSibling as HTMLAnchorElement | null;
    if (!anchor || anchor.tagName !== 'A') return;
    const rawVal = (anchor.textContent ?? '').trim();
    const hashIdx = rawVal.indexOf('#');
    const fragment = hashIdx === -1 ? '' : rawVal.slice(hashIdx);
    const candidates = frontmatterCandidatePaths(rawVal, docPath);
    if (candidates.length === 0) return;
    void (async () => {
      for (const candidate of candidates) {
        try {
          await getFileInfo(candidate);
          if (getActivePath() !== docPath || !anchor.isConnected) return;
          anchor.setAttribute('href', relativeFilePath(currentDir, candidate) + fragment);
          // A spec name can be that of the first guess. The written path is always right.
          anchor.textContent = rawVal;
          warnEl.remove();
          return;
        } catch {
          // Try next nearest candidate.
        }
      }
    })();
  });
}

/** Builds the editable Details frontmatter panel (table + Raw YAML toggle) standalone or embedded inside the spec header. */
export function createFrontmatterDetailsPanel(opts: FrontmatterDetailsPanelOptions): HTMLElement {
  const { block, embedded = false, detailsCollapsed, rawFrontmatter, getText, getActivePath, getKnownFiles } = opts;
  const wrap = document.createElement('div');
  wrap.className = embedded ? 'sb-spec-hdr-details-wrap' : 'sb-doc-details-wrap sb-jira-panel-header';
  wrap.style.position = 'relative';

  const fmEntries = block ? parseYamlFrontmatter(block.value ?? '').entries : [];
  const hasFrontmatter = Boolean(block);

  const rawBtn = document.createElement('button');
  rawBtn.type = 'button';
  rawBtn.className = 'sb-btn sb-btn-compact sb-jira-raw-btn';
  rawBtn.setAttribute('aria-pressed', String(rawFrontmatter));
  rawBtn.title = rawFrontmatter ? 'Switch to table view' : 'Switch to raw YAML';
  rawBtn.textContent = 'Raw YAML';
  if (!embedded) {
    rawBtn.style.position = 'absolute';
    rawBtn.style.top = '2px';
    rawBtn.style.right = '4px';
    rawBtn.style.zIndex = '1';
  }
  rawBtn.hidden = !block;

  const body = document.createElement('div');
  body.className = 'sb-jira-panel-body';
  let pendingFmCell: { key: string; col: 'key' | 'value' } | null = null;
  body.addEventListener(
    'mousedown',
    (e) => {
      const target = e.target as HTMLElement | null;
      const row = target?.closest<HTMLTableRowElement>('tr[data-fm-key]');
      const cell = target?.closest<HTMLTableCellElement>('td');
      if (!row || !cell || !row.dataset.fmKey) {
        pendingFmCell = null;
        return;
      }
      pendingFmCell = { key: row.dataset.fmKey, col: cell === row.cells[0] ? 'key' : 'value' };
      setTimeout(() => {
        pendingFmCell = null;
      }, 0);
    },
    true
  );

  const mountRawEditor = () => {
    if (!block) return;
    opts.setRefreshCallback(null);
    body.innerHTML = '';
    const val = block.value ?? '';
    const textarea = document.createElement('textarea');
    textarea.className = 'sb-raw-textarea sb-jira-raw-textarea';
    textarea.value = val;
    textarea.rows = Math.max(4, val.split(/\r?\n/).length + 1);
    textarea.setAttribute('aria-label', 'Raw YAML frontmatter');
    const fmStart = block.startLine;
    let fmEnd = block.endLine;
    textarea.addEventListener('input', () => {
      const nextMd = `---\n${textarea.value}\n---`;
      const nextText = spliceBlockLines(getText(), fmStart, fmEnd, nextMd);
      if (nextText !== getText()) {
        fmEnd = fmStart + nextMd.split('\n').length - 1;
        opts.applyMutation(nextText);
      }
      textarea.rows = Math.max(4, textarea.value.split(/\r?\n/).length + 1);
    });
    body.appendChild(textarea);
  };

  const renderGrid = () => {
    body.innerHTML = '';
    const fmDocPath = getActivePath();
    body.appendChild(
      createFrontmatterTable({
        entries: parseYamlFrontmatter(block?.value ?? '').entries,
        getText,
        linkFor: (key, text) => resolveFrontmatterLink(key, text, getActivePath(), getKnownFiles()),
        apply: (next) => {
          const targetCell = pendingFmCell;
          pendingFmCell = null;
          const inRightPanel = opts.isInRightPanel(body);
          const restoreScroll = opts.captureScrollPositions();
          opts.applyMutation(next);
          opts.onEditCommit();
          restoreScroll();
          requestAnimationFrame(restoreScroll);
          if (targetCell) {
            const scope = opts.getFocusScope(inRightPanel);
            const nextRow = Array.from(scope.querySelectorAll<HTMLTableRowElement>('.sb-fm-table tr[data-fm-key]')).find(
              (r) => r.dataset.fmKey === targetCell.key
            );
            const nextEl = nextRow?.querySelector<HTMLElement>(
              targetCell.col === 'key' ? '.sb-fm-crud-key' : '.sb-fm-crud-value'
            );
            if (nextEl) {
              if (nextEl.contentEditable === 'true') nextEl.focus();
              else nextEl.click();
            }
          }
        },
      })
    );
    resolveFrontmatterLinkWarnings(body, fmDocPath, getActivePath, opts.getFileInfo);
  };

  if (rawFrontmatter && block) mountRawEditor();
  else renderGrid();

  let refreshWaiting = false;
  const refresh = () => {
    if (!body.isConnected || rawFrontmatter) return;
    if (body.contains(document.activeElement)) {
      refreshWaiting = true;
      return;
    }
    refreshWaiting = false;
    renderGrid();
  };
  opts.setRefreshCallback(refresh);
  body.addEventListener('focusout', () => {
    if (!refreshWaiting) return;
    setTimeout(() => {
      if (refreshWaiting && body.isConnected && !body.contains(document.activeElement)) refresh();
    }, 0);
  });

  if (embedded) {
    if (block) {
      const bar = document.createElement('div');
      bar.className = 'sb-spec-hdr-details-bar';
      bar.appendChild(rawBtn);
      wrap.append(bar, body);
    } else {
      wrap.appendChild(body);
    }
  } else {
    const card = document.createElement('details');
    card.className = 'sb-jira-panel sb-file-meta-panel sb-doc-details-panel';
    card.style.border = 'none';
    card.style.borderRadius = '0';
    card.style.background = 'transparent';
    card.open = fmEntries.length > 0 && !detailsCollapsed;
    card.setAttribute('aria-label', 'Document details');
    let detailsLastOpen = card.open;
    card.addEventListener('toggle', () => {
      if (card.open === detailsLastOpen) return;
      detailsLastOpen = card.open;
      if (hasFrontmatter) opts.onDetailsCollapsedChange(!card.open);
    });
    const header = document.createElement('summary');
    header.className = 'sb-file-meta-summary';
    if (block) header.style.paddingRight = '76px';
    header.innerHTML = `<span class="sb-file-meta-title">Details</span>`;
    card.append(header, body);
    wrap.append(card, rawBtn);
  }

  rawBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    if (!block) return;
    if (!embedded) opts.onDetailsCollapsedChange(false);
    opts.onRawChange(!rawFrontmatter);
    opts.onEditCommit();
  });

  return wrap;
}

