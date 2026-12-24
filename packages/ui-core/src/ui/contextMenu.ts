import { iconSvg, type IconName } from './icons.ts';

export interface ContextMenuItem {
  label: string;
  icon: IconName;
  run(): void;
}

let closeOpenMenu: (() => void) | null = null;

/** A small right-click menu on the page. Escape and Tab give the focus back to `opener`. */
export function openContextMenu(doc: Document, at: { x: number; y: number }, items: readonly ContextMenuItem[], opener: HTMLElement): void {
  closeOpenMenu?.();
  if (items.length === 0) return;
  const view = doc.defaultView!;
  const menu = doc.createElement('div');
  menu.className = 'sb-menu sb-ctx-menu sb-page-menu';
  menu.setAttribute('role', 'menu');
  const close = () => {
    if (closeOpenMenu !== close) return;
    closeOpenMenu = null;
    menu.remove();
    doc.removeEventListener('pointerdown', onOutside, true);
    doc.removeEventListener('scroll', close, true);
    view.removeEventListener('blur', close);
    view.removeEventListener('resize', close);
  };
  const onOutside = (event: Event) => {
    if (!menu.contains(event.target as Node)) close();
  };
  for (const item of items) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'sb-menu-item';
    button.setAttribute('role', 'menuitem');
    button.tabIndex = -1;
    button.innerHTML = iconSvg(item.icon, 14);
    const label = doc.createElement('span');
    label.textContent = item.label;
    button.append(label);
    button.addEventListener('click', () => {
      close();
      opener.focus({ preventScroll: true });
      item.run();
    });
    menu.append(button);
  }
  menu.addEventListener('contextmenu', (event) => event.preventDefault());
  menu.addEventListener('keydown', (event) => {
    const buttons = [...menu.querySelectorAll('button')];
    const index = buttons.indexOf(doc.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      close();
      opener.focus({ preventScroll: true });
    }
  });
  // Inside the root, so the theme and the font size apply.
  (opener.closest('.sb-root') ?? doc.body).append(menu);
  const edge = 8;
  menu.style.left = `${Math.max(edge, Math.min(at.x, view.innerWidth - menu.offsetWidth - edge))}px`;
  menu.style.top = `${Math.max(edge, Math.min(at.y, view.innerHeight - menu.offsetHeight - edge))}px`;
  closeOpenMenu = close;
  doc.addEventListener('pointerdown', onOutside, true);
  doc.addEventListener('scroll', close, true);
  view.addEventListener('blur', close);
  view.addEventListener('resize', close);
  menu.querySelector('button')?.focus({ preventScroll: true });
}

/** Where a right-click menu goes. The menu key and Shift+F10 give no pointer position. */
export function contextMenuPoint(event: MouseEvent, opener: HTMLElement): { x: number; y: number } {
  if (event.clientX !== 0 || event.clientY !== 0) return { x: event.clientX, y: event.clientY };
  const box = opener.getBoundingClientRect();
  return { x: box.left + 8, y: box.bottom };
}

/** Middle-click, or Ctrl+click (Cmd+click on a Mac): the usual ways to ask for a new tab. */
export const wantsNewTab = (event: MouseEvent): boolean => event.button === 1 || event.ctrlKey || event.metaKey;
