/** Above the board: the linked folders that lead outside the workspace, and how to add them. */
import type { OutsideLink } from '../specLinks.ts';
import { escapeHtml } from '../markdown/escapeHtml.ts';
import { iconSvg } from './icons.ts';

const SHOWN = 5;

export interface OutsideNoticeDeps {
  copyPath(path: string): void;
  openFolders(): void;
}

export interface OutsideNotice {
  /** `focused` is what had the focus before the page was drawn again. */
  render(docEl: HTMLElement, links: readonly OutsideLink[], multiRoot: boolean, focused?: Element | null): void;
}

function rowHtml({ link, real, files }: OutsideLink, index: number, hidden: boolean): string {
  return `<tr${hidden ? ' hidden' : ''}><th scope="row">${escapeHtml(link)}</th><td data-label="Real folder">${escapeHtml(real)}</td><td data-label="Markdown files">${files.length}</td>` +
    `<td><button type="button" class="sb-btn sb-btn-compact" data-sb-copy="${index}" aria-label="Copy path ${escapeHtml(real)}">${iconSvg('copy', 14)}Copy path</button></td></tr>`;
}

function noticeHtml(links: readonly OutsideLink[], multiRoot: boolean, all: boolean): string {
  const title = links.length === 1
    ? '1 linked folder is not on the board because it is outside this workspace.'
    : `${links.length} linked folders are not on the board because they are outside this workspace.`;
  const rows = links.map((link, i) => rowHtml(link, i, !all && i >= SHOWN)).join('');
  const more = !all && links.length > SHOWN
    ? `<button type="button" class="sb-btn sb-btn-compact" data-sb-all>Show all (${links.length})</button>`
    : '';
  return `<p class="sb-bp-outside-title">${iconSvg('link', 14)}<strong>${title}</strong></p>` +
    `<table><thead><tr><th scope="col">Link in this workspace</th><th scope="col">Real folder</th><th scope="col">Markdown files</th><th scope="col"><span class="sb-sr-only">Copy</span></th></tr></thead><tbody>${rows}</tbody></table>` +
    more +
    `<p>To show these specs:</p><ol><li>Select <strong>Copy path</strong> next to the real folder.</li>` +
    `<li>In VS Code, select <strong>File &gt; Add Folder to Workspace</strong>.</li><li>Paste the path and add the folder.</li></ol>` +
    `<p>To hide this message for a folder: Ignore the link in <button type="button" class="sb-bp-outside-link" data-sb-folders>Spec folders</button>.</p>` +
    // With more folders, the paths get the folder name in front, so the saved choices no longer match.
    (multiRoot ? '' : '<p>After you add a folder, set your Spec folders choices again.</p>');
}

export function createOutsideNotice(deps: OutsideNoticeDeps): OutsideNotice {
  let el: HTMLElement | null = null;
  let drawn = '';
  let showAll = false;
  let shown: readonly OutsideLink[] = [];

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
      } else {
        const link = shown[Number(button.getAttribute('data-sb-copy'))];
        if (link) deps.copyPath(link.real);
      }
    });
    return section;
  }

  return {
    render(docEl, links, multiRoot, focused) {
      if (links.length === 0) {
        docEl.querySelector('.sb-bp-outside')?.remove();
        return;
      }
      el ??= build(docEl.ownerDocument);
      shown = links;
      const next = JSON.stringify([multiRoot, links.map(({ link, real, files }) => [link, real, files.length])]);
      const hadFocus = Boolean(focused && el.contains(focused));
      if (next !== drawn) {
        const button = hadFocus ? ['data-sb-copy', 'data-sb-folders', 'data-sb-all'].find((name) => focused!.hasAttribute(name)) : undefined;
        const value = button ? focused!.getAttribute(button) : null;
        el.innerHTML = noticeHtml(links, multiRoot, showAll);
        drawn = next;
        if (button) el.querySelector<HTMLElement>(`[${button}="${value}"]`)?.focus({ preventScroll: true });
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
