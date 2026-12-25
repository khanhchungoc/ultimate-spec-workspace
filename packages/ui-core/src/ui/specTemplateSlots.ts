/**
 * Interactive example-file and example-folder template slots for Step 2 of the Spec folders wizard.
 * Supports drag-and-drop from the Files sidebar, searchable file/folder picking, and unsure-only clue toggles.
 */
import {
  SPEC_LEVELS,
  type LearnedParentRule,
  type SpecLevel,
  type SpecTemplateRule,
  type TemplateClueKind,
} from '../../../shared/src/specs.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { ParsedFile } from '../specFile.ts';
import { extractTemplateRule, inferParentRules } from '../specTemplates.ts';
import { iconSvg } from './icons.ts';

export interface TemplatePickOption {
  path: string;
  kind: 'file' | 'folder';
}

export interface TemplateSlotsHost {
  options: readonly TemplatePickOption[];
  parsedFiles: readonly ParsedFile[];
  /** Currently open Markdown file path (if any), for one-click "Use open file". */
  openFilePath?: string;
  initialTemplates?: Readonly<Partial<Record<SpecLevel, SpecTemplateRule>>>;
  initialParentRules?: readonly LearnedParentRule[];
  onChange(templates: Partial<Record<SpecLevel, SpecTemplateRule>>, parentRules: LearnedParentRule[]): void;
}

const DRAG_PATH_MIME = 'application/x-spec-browser-paths';

const LEVEL_META: Record<SpecLevel, { title: string; hint: string }> = {
  initiative: { title: 'Initiative', hint: 'Top-level theme or program (optional)' },
  epic: { title: 'Epic', hint: 'Major capability or milestone (optional)' },
  feature: { title: 'Feature', hint: 'Functional area or deliverable (optional)' },
  story: { title: 'Story', hint: 'User story, task, or ticket (optional)' },
};

const CLUE_LABELS: Record<TemplateClueKind, string> = {
  fileName: 'Name pattern',
  folderPattern: 'Folder path',
  frontmatterType: 'Frontmatter type',
  frontmatterKeys: 'Frontmatter fields',
  headingPrefix: 'Heading prefix',
};

/** Parses a dropped path from the Files sidebar drag payload. */
export function extractDroppedSpecPath(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  const rawJson = dt.getData(DRAG_PATH_MIME);
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].trim()) {
        return parsed[0].trim();
      }
    } catch {
      // Fall through to plain text.
    }
  }
  const plain = dt.getData('text/plain').split(/\r?\n/)[0]?.trim();
  return plain || null;
}

function availableCluesOf(rule: SpecTemplateRule): TemplateClueKind[] {
  const list: TemplateClueKind[] = [];
  if (rule.fileNamePattern) list.push('fileName');
  if (rule.folderPattern) list.push('folderPattern');
  if (rule.frontmatterType) list.push('frontmatterType');
  if (rule.frontmatterKeys?.length) list.push('frontmatterKeys');
  if (rule.headingPrefix) list.push('headingPrefix');
  return list;
}

/** Mounts the 4 drag-and-drop example template slots into `container`. */
export function mountSpecTemplateSlots(container: HTMLElement, host: TemplateSlotsHost): {
  getState(): { templates: Partial<Record<SpecLevel, SpecTemplateRule>>; parentRules: LearnedParentRule[] };
  clearAll(): void;
} {
  const doc = container.ownerDocument;
  const optionMap = new Map(host.options.map((o) => [o.path, o.kind]));
  const templates: Partial<Record<SpecLevel, SpecTemplateRule>> = { ...(host.initialTemplates ?? {}) };
  let parentRules: LearnedParentRule[] = [...(host.initialParentRules ?? [])];

  const listId = `sb-sfp-tpl-datalist-${Math.random().toString(36).slice(2, 8)}`;
  const datalist = doc.createElement('datalist');
  datalist.id = listId;
  for (const opt of host.options) {
    const o = doc.createElement('option');
    o.value = opt.path;
    o.label = opt.kind === 'folder' ? `Folder: ${opt.path}` : opt.path;
    datalist.appendChild(o);
  }

  const grid = doc.createElement('div');
  grid.className = 'sb-sfp-slots';

  const notify = () => {
    parentRules = inferParentRules(templates, host.parsedFiles);
    renderSlots();
    host.onChange({ ...templates }, [...parentRules]);
  };

  const assignExample = (level: SpecLevel, rawPath: string) => {
    const clean = rawPath.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    const knownKind = optionMap.get(clean);
    const kind: 'file' | 'folder' = knownKind ?? (/\.(md|markdown)$/i.test(clean) ? 'file' : 'folder');
    templates[level] = extractTemplateRule(clean, kind, host.parsedFiles);
    notify();
  };

  function renderSlots(): void {
    grid.innerHTML = '';
    for (const level of SPEC_LEVELS) {
      const rule = templates[level];
      const meta = LEVEL_META[level];
      const parentRule = parentRules.find((r) => r.childLevel === level);

      const card = doc.createElement('div');
      card.className = `sb-sfp-slot is-${level}${rule ? ' is-filled' : ''}`;
      card.dataset.sfpSlot = level;

      const head = doc.createElement('div');
      head.className = 'sb-sfp-slot-head';
      head.innerHTML =
        `<span class="sb-sfp-badge is-${level}">${escapeHtml(meta.title)}</span>` +
        `<span class="sb-sfp-slot-hint">${escapeHtml(meta.hint)}</span>`;
      card.appendChild(head);

      if (rule) {
        const picked = doc.createElement('div');
        picked.className = 'sb-sfp-slot-picked';
        picked.innerHTML =
          `<span class="sb-sfp-slot-picked-icon" aria-hidden="true">${iconSvg(rule.exampleKind === 'folder' ? 'folder' : 'file', 14)}</span>` +
          `<span class="sb-sfp-slot-picked-path sb-truncate" title="${escapeHtml(rule.examplePath)}">${escapeHtml(rule.examplePath)}</span>` +
          `<span class="sb-sfp-slot-kind">${rule.exampleKind === 'folder' ? 'Folder' : 'File'}</span>`;
        const clearBtn = doc.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'sb-icon-btn is-sm sb-sfp-slot-clear';
        clearBtn.title = `Remove ${meta.title} example`;
        clearBtn.setAttribute('aria-label', `Remove ${meta.title} example`);
        clearBtn.innerHTML = iconSvg('close', 12);
        clearBtn.addEventListener('click', () => {
          delete templates[level];
          notify();
        });
        picked.appendChild(clearBtn);
        card.appendChild(picked);

        const summary = doc.createElement('p');
        summary.className = 'sb-sfp-slot-summary';
        summary.textContent = rule.summary;
        card.appendChild(summary);

        if (parentRule) {
          const linkNote = doc.createElement('p');
          linkNote.className = 'sb-sfp-slot-link';
          linkNote.textContent = `Parent link: ${parentRule.summary}`;
          card.appendChild(linkNote);
        }

        // Only show clue toggle chips when the extractor is unsure.
        if (rule.unsure) {
          const clues = availableCluesOf(rule);
          if (clues.length > 0) {
            const tuneWrap = doc.createElement('div');
            tuneWrap.className = 'sb-sfp-slot-tune';
            const tuneLabel = doc.createElement('span');
            tuneLabel.className = 'sb-sfp-slot-tune-label';
            tuneLabel.textContent = 'Unsure match — adjust clues:';
            tuneWrap.appendChild(tuneLabel);

            const active = new Set<TemplateClueKind>(rule.enabledClues ?? []);
            for (const clue of clues) {
              const chip = doc.createElement('button');
              chip.type = 'button';
              chip.className = 'sb-sfp-clue-chip';
              chip.setAttribute('aria-pressed', String(active.has(clue)));
              chip.textContent = CLUE_LABELS[clue];
              chip.addEventListener('click', () => {
                const next = new Set(rule.enabledClues ?? []);
                if (next.has(clue)) next.delete(clue);
                else next.add(clue);
                templates[level] = { ...rule, enabledClues: [...next] };
                notify();
              });
              tuneWrap.appendChild(chip);
            }
            card.appendChild(tuneWrap);
          }
        }
      } else {
        const dropText = doc.createElement('p');
        dropText.className = 'sb-sfp-slot-drop';
        dropText.textContent = 'Drag a file or folder from the sidebar here, or search below';
        card.appendChild(dropText);

        const pickerRow = doc.createElement('div');
        pickerRow.className = 'sb-sfp-slot-picker';
        const input = doc.createElement('input');
        input.type = 'search';
        input.className = 'sb-sfp-slot-input';
        input.setAttribute('list', listId);
        input.placeholder = `Pick ${meta.title.toLowerCase()} file or folder…`;
        input.setAttribute('aria-label', `Example file or folder for ${meta.title}`);
        input.autocomplete = 'off';
        input.spellcheck = false;

        const applyBtn = doc.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'sb-btn sb-btn-compact';
        applyBtn.textContent = 'Use';
        const commitInput = () => {
          if (input.value.trim()) assignExample(level, input.value);
        };
        applyBtn.addEventListener('click', commitInput);
        input.addEventListener('change', commitInput);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitInput();
          }
        });
        pickerRow.append(input, applyBtn);

        if (host.openFilePath) {
          const openBtn = doc.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'sb-btn sb-btn-compact sb-sfp-use-open';
          openBtn.textContent = 'Use open file';
          openBtn.title = host.openFilePath;
          openBtn.addEventListener('click', () => assignExample(level, host.openFilePath!));
          pickerRow.appendChild(openBtn);
        }
        card.appendChild(pickerRow);
      }

      // Drag-and-drop support directly from the Files sidebar.
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        card.classList.add('is-drag-over');
      });
      card.addEventListener('dragleave', () => card.classList.remove('is-drag-over'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        card.classList.remove('is-drag-over');
        const dropped = extractDroppedSpecPath(e.dataTransfer);
        if (dropped) assignExample(level, dropped);
      });

      grid.appendChild(card);
    }
  }

  container.innerHTML = '';
  container.append(datalist, grid);
  renderSlots();

  return {
    getState: () => ({ templates: { ...templates }, parentRules: [...parentRules] }),
    clearAll: () => {
      for (const level of SPEC_LEVELS) delete templates[level];
      notify();
    },
  };
}
