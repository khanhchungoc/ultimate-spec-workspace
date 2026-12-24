import { iconSvg, type IconName } from './icons.ts';

export interface ContextMenuItem {
  label: string;
  icon: IconName;
  /** One choice of several. The icon shows only on the chosen one. */
  checked?: boolean;
  run(): void;
}
/** An item, the title of the items after it, or a line between two groups. */
export type ContextMenuEntry = ContextMenuItem | { heading: string } | 'separator';

let closeOpenMenu: (() => void) | null = null;

const isMenuButton = (el: HTMLElement): boolean => el.getAttribute('aria-haspopup') === 'menu';

/**
 * A small menu on the page, for a right-click or for a menu button. Escape and Tab give the focus back to `opener`.
 * A second press on a menu button closes its menu. With `alignEnd`, `at.x` is the right edge of the menu.
 */
export function openContextMenu(doc: Document, at: { x: number; y: number; alignEnd?: boolean }, items: readonly ContextMenuEntry[], opener: HTMLElement): void {
  const isSecondPress = isMenuButton(opener) && opener.getAttribute('aria-expanded') === 'true';
  closeOpenMenu?.();
  if (isSecondPress) return;
  if (items.length === 0) return;
  const view = doc.defaultView!;
  const menu = doc.createElement('div');
  menu.className = 'sb-menu sb-ctx-menu sb-page-menu';
  menu.setAttribute('role', 'menu');
  const close = () => {
    if (closeOpenMenu !== close) return;
    closeOpenMenu = null;
    menu.remove();
    if (isMenuButton(opener)) opener.setAttribute('aria-expanded', 'false');
    doc.removeEventListener('pointerdown', onOutside, true);
    doc.removeEventListener('scroll', close, true);
    view.removeEventListener('blur', close);
    view.removeEventListener('resize', close);
  };
  const onOutside = (event: Event) => {
    const target = event.target as Node;
    // The menu button closes its menu with its own click.
    if (!menu.contains(target) && !(isMenuButton(opener) && opener.contains(target))) close();
  };
  for (const item of items) {
    if (item === 'separator') {
      const line = doc.createElement('div');
      line.className = 'sb-menu-sep';
      line.setAttribute('role', 'separator');
      menu.append(line);
      continue;
    }
    if ('heading' in item) {
      const heading = doc.createElement('div');
      heading.className = 'sb-page-menu-heading';
      heading.setAttribute('role', 'presentation');
      heading.textContent = item.heading;
      menu.append(heading);
      continue;
    }
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'sb-menu-item';
    button.setAttribute('role', item.checked === undefined ? 'menuitem' : 'menuitemradio');
    if (item.checked !== undefined) button.setAttribute('aria-checked', String(item.checked));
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
  const left = at.alignEnd ? at.x - menu.offsetWidth : at.x;
  menu.style.left = `${Math.max(edge, Math.min(left, view.innerWidth - menu.offsetWidth - edge))}px`;
  menu.style.top = `${Math.max(edge, Math.min(at.y, view.innerHeight - menu.offsetHeight - edge))}px`;
  closeOpenMenu = close;
  if (isMenuButton(opener)) opener.setAttribute('aria-expanded', 'true');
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
