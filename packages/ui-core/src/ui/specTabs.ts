/** The tabs above the Board, the List and the Markdown file of a spec. */
import type { SpecLevel } from '../specBoard.ts';
import { SPEC_VIEWS, type SpecView } from '../specView.ts';
import { changeMarkerHtml } from './fileBrowserChrome.ts';
import type { FileChangeState } from './fileTreeFilter.ts';
import { iconSvg } from './icons.ts';

/** `spec` is the Markdown file, which the app shows below the page. */
export type SpecTab = SpecView | 'spec';

const TABS = { board: { name: 'Board', icon: 'blocks' }, list: { name: 'List', icon: 'list-ul' }, spec: { name: 'Spec' } } as const;

/** `level` is that of the item of a spec file: it adds the Spec tab, with the icon of the level. `change` is the change mark of the file. */
export function specTabsHtml(selected: SpecTab, level: SpecLevel | null, change: FileChangeState | null): string {
  const views: readonly SpecTab[] = level ? [...SPEC_VIEWS, 'spec'] : SPEC_VIEWS;
  const tabs = views.map((v) => {
    const mark = changeMarkerHtml(false, v === 'spec' ? change : null);
    const on = v === selected;
    return `<button type="button" role="tab" class="sb-bp-tab${mark.cls}" data-bp-tab="${v}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${v === 'spec' ? `<span class="sb-bp-level" data-spec-tone="${level}">${iconSvg(`spec-${level!}`, 14)}</span>` : iconSvg(TABS[v].icon, 14)}${TABS[v].name}${mark.html}</button>`;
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
