/** Above the board: the picked folder, and the linked folders that lead outside the workspace with the folders to add. */
import { groupOutsideLinks, type OutsideGroup, type OutsideLink } from '../specLinks.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';

/** Rows, and links in one row, that show at first. */
const SHOWN = 5;
const SHOWN_LINKS = 2;

export interface OutsideNoticeDeps {
  copyPath(path: string): void;
  openFolders(): void;
  /** Missing where the host cannot read outside the workspace. */
  allow?(links: string[]): Promise<void>;
}

export interface OutsideNotice {
  /** `focused` is what had the focus before the page was drawn again. */
  render(docEl: HTMLElement, links: readonly OutsideLink[], multiRoot: boolean, focused?: Element | null): void;
}

const moreText = (count: number, open: boolean): string => (open ? 'show fewer' : `and ${count} more`);

function rowHtml({ real, links, count }: OutsideGroup, index: number, hidden: boolean, open: boolean, canAllow: boolean): string {
  const items = links.map((link, i) => `<li${!open && i >= SHOWN_LINKS ? ' hidden' : ''}>${escapeHtml(link)}</li>`).join('');
  const more = links.length > SHOWN_LINKS
    ? `<button type="button" class="sb-bp-outside-link" data-sb-more="${index}" aria-expanded="${open}">${moreText(links.length - SHOWN_LINKS, open)}</button>`
    : '';
  return `<tr${hidden ? ' hidden' : ''}><th scope="row">${escapeHtml(real)}</th><td data-label="Links"><ul>${items}</ul>${more}</td><td data-label="Markdown files">${count}</td>` +
    `<td><button type="button" class="sb-btn sb-btn-compact sb-bp-outside-copy" data-sb-copy="${index}" aria-label="Copy path ${escapeHtml(real)}">${iconSvg('copy', 14)}Copy path</button>` +
    (canAllow ? ` <button type="button" class="sb-btn sb-btn-compact" data-sb-allow="${index}" aria-label="Allow ${escapeHtml(links.join(', '))}">Allow</button>` : '') +
    `</td></tr>`;
}

function noticeHtml(groups: readonly OutsideGroup[], multiRoot: boolean, all: boolean, open: ReadonlySet<string>, canAllow: boolean): string {
  const links = groups.reduce((sum, group) => sum + group.links.length, 0);
  const title = links === 1
    ? '1 linked folder is not on the board because it is outside this workspace.'
    : `${links} linked folders are not on the board because they are outside this workspace.`;
  const rows = groups.map((group, i) => rowHtml(group, i, !all && i >= SHOWN, open.has(group.real), canAllow)).join('');
  const more = !all && groups.length > SHOWN
    ? `<button type="button" class="sb-btn sb-btn-compact" data-sb-all>Show all (${groups.length})</button>`
    : '';
  return `<p class="sb-bp-outside-title">${iconSvg('link', 14)}<strong>${title}</strong></p>` +
    `<table><thead><tr><th scope="col">Real folder to add</th><th scope="col">Links</th><th scope="col">Markdown files</th><th scope="col"><span class="sb-sr-only">Actions</span></th></tr></thead><tbody>${rows}</tbody></table>` +
    more +
    '<p class="sb-bp-outside-error" role="alert" hidden></p>' +
    (groups.some((group) => group.broad) ? '<p>A shared folder can contain other files. The board then shows the specs in those files too.</p>' : '') +
    (canAllow ? '<p>To show these specs, select <strong>Allow</strong>. The extension then reads that folder on this computer. Or add the folder to the workspace:</p>' : '<p>To show these specs:</p>') +
    `<ol><li>Point at a folder and select <strong>Copy path</strong>.</li>` +
    `<li>In VS Code, select <strong>File &gt; Add Folder to Workspace</strong>.</li><li>Paste the path and add the folder.</li></ol>` +
    `<p>To hide this message for a folder: Ignore the link in <button type="button" class="sb-bp-outside-link" data-sb-folders>Spec folders</button>.</p>` +
    // With more folders, the paths get the folder name in front, so the saved choices no longer match.
    (multiRoot ? '' : '<p>After you add a folder, set your Spec folders choices again.</p>');
}

/** Which folder the board shows (`root`, if one is picked), and the way back to all specs. */
export function renderFolderBar(host: HTMLElement, root: string | undefined, showAll: () => void): void {
  host.querySelector('.sb-bp-folder')?.remove();
  if (!root) return;
  const bar = host.ownerDocument.createElement('div');
  bar.className = 'sb-bp-folder';
  bar.innerHTML = `${iconSvg('folder', 14)}<span></span><button type="button" class="sb-btn sb-btn-compact">Show all specs</button>`;
  const label = bar.querySelector('span');
  if (label) label.textContent = `Folder: ${root}`;
  bar.querySelector('button')?.addEventListener('click', () => {
    showAll();
    bar.remove();
  });
  host.prepend?.(bar);
}

export function createOutsideNotice(deps: OutsideNoticeDeps): OutsideNotice {
  let el: HTMLElement | null = null;
  let drawn = '';
  let showAll = false;
  /** Rows that show all their links, by folder. */
  const openRows = new Set<string>();
  let shown: readonly OutsideGroup[] = [];

  function build(doc: Document): HTMLElement {
    const section = doc.createElement('section');
    section.className = 'sb-bp-outside';
    section.setAttribute('aria-label', 'Linked folders outside this workspace');
    section.addEventListener('click', (event) => {
      const button = (event.target as Element).closest('button');
      if (!button) return;
      // The board below listens on the same element.
      event.stopPropagation();
      if (button.hasAttribute('data-sb-folders')) deps.openFolders();
      else if (button.hasAttribute('data-sb-all')) {
        showAll = true;
        const hiddenRows = section.querySelectorAll<HTMLElement>('tr[hidden]');
        for (const row of hiddenRows) row.hidden = false;
        button.remove();
        hiddenRows[0]?.querySelector('button')?.focus();
      } else if (button.hasAttribute('data-sb-more')) {
        const group = shown[Number(button.getAttribute('data-sb-more'))];
        if (!group) return;
        const open = !openRows.has(group.real);
        if (open) openRows.add(group.real);
        else openRows.delete(group.real);
        button.setAttribute('aria-expanded', String(open));
        button.textContent = moreText(group.links.length - SHOWN_LINKS, open);
        button.closest('td')?.querySelectorAll('li').forEach((item, i) => (item.hidden = !open && i >= SHOWN_LINKS));
      } else if (button.hasAttribute('data-sb-allow')) {
        const group = shown[Number(button.getAttribute('data-sb-allow'))];
        if (!group || button.getAttribute('aria-disabled') === 'true') return;
        const error = section.querySelector<HTMLElement>('.sb-bp-outside-error')!;
        error.hidden = true;
        // Not `disabled`, which would drop the focus.
        button.setAttribute('aria-disabled', 'true');
        deps.allow!(group.links).catch((reason: unknown) => {
          button.removeAttribute('aria-disabled');
          error.textContent = reason instanceof Error ? reason.message : String(reason);
          error.hidden = false;
        });
      } else {
        const group = shown[Number(button.getAttribute('data-sb-copy'))];
        if (group) deps.copyPath(group.real);
      }
    });
    return section;
  }

  return {
    render(docEl, links, multiRoot, focused) {
      const groups = groupOutsideLinks(links);
      if (groups.length === 0) {
        // The last row was allowed: the focus goes to the first control of the page.
        const lost = Boolean(focused && el?.contains(focused));
        docEl.querySelector('.sb-bp-outside')?.remove();
        if (lost) docEl.querySelector<HTMLElement>('button, a[href], input, [tabindex]')?.focus({ preventScroll: true });
        return;
      }
      el ??= build(docEl.ownerDocument);
      shown = groups;
      const next = JSON.stringify([multiRoot, shown]);
      const hadFocus = Boolean(focused && el.contains(focused));
      if (next !== drawn) {
        const button = hadFocus ? ['data-sb-copy', 'data-sb-allow', 'data-sb-more', 'data-sb-folders', 'data-sb-all'].find((name) => focused!.hasAttribute(name)) : undefined;
        const value = button ? focused!.getAttribute(button) : null;
        el.innerHTML = noticeHtml(shown, multiRoot, showAll, openRows, Boolean(deps.allow));
        drawn = next;
        if (button) (el.querySelector<HTMLElement>(`[${button}="${value}"]`) ?? el.querySelector('button'))?.focus({ preventScroll: true });
      }
      // The same element goes back, so that "Show all" and the focus stay after the board is drawn again.
      if (el.parentElement !== docEl) {
        const bar = docEl.querySelector('.sb-bp-folder');
        if (bar) bar.after(el);
        else docEl.prepend(el);
      }
      if (hadFocus && focused!.isConnected && docEl.ownerDocument.activeElement !== focused) (focused as HTMLElement).focus({ preventScroll: true });
    },
  };
}
