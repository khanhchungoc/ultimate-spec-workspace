/** The frame of the right side panel: its tab bar, one pane for each tab and the resize edge. */
import type { UserSettings } from '../adapter.ts';

export type RightPanelTab = NonNullable<UserSettings['rightPanelTab']>;

export function parseRightPanelTab(value: unknown): RightPanelTab | null {
  return value === 'outline' || value === 'comments' || value === 'references' ? value : null;
}

export interface RightPanelShellOpts {
  tab: RightPanelTab;
  openCommentsCount: number;
  referencesBadgeHtml: string;
  onSelectTab: (tab: RightPanelTab) => void;
}

/** Fills the empty `panelEl`. The caller fills the panes and applies the layout. */
export function buildRightPanelShell(panelEl: HTMLElement, opts: RightPanelShellOpts) {
  const commentsBadgeHtml =
    opts.openCommentsCount > 0 ? `<span class="sb-right-panel-tab-count">${opts.openCommentsCount}</span>` : '';
  const tabHtml = (key: RightPanelTab, label: string) =>
    `<button type="button" role="tab" id="sb-rp-tab-${key}" class="sb-right-panel-tab" data-rp-tab="${key}" aria-controls="sb-rp-pane-${key}" aria-selected="${String(opts.tab === key)}">${label}</button>`;

  const topBar = document.createElement('div');
  topBar.className = 'sb-right-panel-topbar';
  // Headings live in the outline dots; the first tab keeps the file details only.
  topBar.innerHTML = `
    <div class="sb-right-panel-tabs" role="tablist" aria-label="Right panel views">
      ${tabHtml('outline', 'File info')}
      ${tabHtml('comments', `<span>Comments</span>${commentsBadgeHtml}`)}
      ${tabHtml('references', `<span>References</span>${opts.referencesBadgeHtml}`)}
    </div>
  `;
  const toTab = (value: string | undefined): RightPanelTab => parseRightPanelTab(value) ?? 'outline';
  const tabBtns = Array.from(topBar.querySelectorAll<HTMLButtonElement>('[data-rp-tab]'));
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => opts.onSelectTab(toTab(btn.dataset.rpTab)));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const curIdx = tabBtns.indexOf(btn);
        const nextBtn = tabBtns[(curIdx + (e.key === 'ArrowRight' ? 1 : -1) + tabBtns.length) % tabBtns.length];
        opts.onSelectTab(toTab(nextBtn.dataset.rpTab));
        nextBtn.focus();
      }
    });
  });
  panelEl.appendChild(topBar);

  const makePane = (key: RightPanelTab, extraClass = '') => {
    const el = document.createElement('div');
    el.id = `sb-rp-pane-${key}`;
    el.className = `sb-right-panel-pane${extraClass ? ` ${extraClass}` : ''}`;
    el.setAttribute('role', 'tabpanel');
    el.setAttribute('aria-labelledby', `sb-rp-tab-${key}`);
    return el;
  };
  const outlineHost = makePane('outline');
  const commentsHost = makePane('comments', 'sb-comments-pane');
  const referencesHost = makePane('references', 'sb-refs-pane');
  const resizerEl = document.createElement('div');
  resizerEl.className = 'sb-right-panel-resizer';
  resizerEl.setAttribute('aria-hidden', 'true');
  panelEl.append(resizerEl, outlineHost, commentsHost, referencesHost);
  return { outlineHost, commentsHost, referencesHost };
}
