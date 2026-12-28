/** The tabs above the Board, the List, the Markdown file and the folder files of a spec. */
import type { SpecLevel } from '../specBoard.ts';
import { SPEC_VIEWS, type SpecView } from '../specView.ts';
import { changeMarkerHtml } from './fileBrowserChrome.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg } from './icons.ts';

/** `spec` is the Markdown file, which the app shows below the page. `files` are the other files in the folder of the item. */
export type SpecTab = SpecView | 'spec' | 'files';

const TABS = { board: { name: 'Board', icon: 'blocks' }, list: { name: 'List', icon: 'list-ul' }, spec: { name: 'Spec' }, files: { name: 'Files', icon: 'folder' } } as const;

/**
 * `level` is that of the item of a spec file: it adds the Spec tab, with the icon of the level. `change` is the change mark
 * of the file. `files` adds the Files tab with that count. A story has no `boards`. Empty if there is only one view.
 */
export function specTabsHtml(selected: SpecTab, level: SpecLevel | null, change: FileChangeState | null, files = 0, boards = true): string {
  const views: SpecTab[] = boards ? [...SPEC_VIEWS] : [];
  if (level) views.push('spec');
  // An open tab stays, also if the last file is gone.
  if (files > 0 || selected === 'files') views.push('files');
  if (views.length < 2) return '';
  const tabs = views.map((v) => {
    const mark = changeMarkerHtml(false, v === 'spec' ? change : null);
    const on = v === selected;
    const icon = v === 'spec' ? `<span class="sb-bp-level" data-spec-tone="${level}">${iconSvg(`spec-${level!}`, 14)}</span>` : iconSvg(TABS[v].icon, 14);
    const count = v === 'files' ? ` <span class="sb-bp-count">${files}</span>` : '';
    return `<button type="button" role="tab" class="sb-bp-tab${mark.cls}" data-bp-tab="${v}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${icon}${TABS[v].name}${count}${mark.html}</button>`;
  });
  return `<div class="sb-bp-tabs" role="tablist" aria-label="Views">${tabs.join('')}</div>`;
}

/** Arrow, Home and End keys move between the tabs and pick the new one. */
export function moveSpecTab(container: HTMLElement, event: KeyboardEvent): void {
  const tab = (event.target as Element).closest<HTMLElement>('[role="tab"]');
  if (!tab || event.altKey || event.ctrlKey || event.metaKey) return;
  const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
  const at = tabs.indexOf(tab);
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  const next = tabs[(to + tabs.length) % tabs.length];
  next.focus();
  next.click();
}
