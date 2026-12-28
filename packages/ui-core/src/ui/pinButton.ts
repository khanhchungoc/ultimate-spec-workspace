/** The button that pins a parent to the top, on the board, in the list and on Home. */
import { escapeHtml } from '../markdown/escapeHtml.ts';
import type { SpecItem } from '../specBoard.ts';
import type { SpecModel } from '../specView.ts';
import { iconSvg } from './icons.ts';

/** `attributes` is what names the button for the page that handles the click. */
export function pinButtonHtml(model: SpecModel, item: SpecItem, attributes: string): string {
  const on = model.pinned.has(item.key);
  const text = escapeHtml(on ? `Unpin ${item.title}` : `Pin ${item.title} to the top`);
  return `<button type="button" class="sb-pin sb-icon-btn is-lg" ${attributes} aria-pressed="${on}" title="${text}" aria-label="${text}">${iconSvg('pin', 16)}</button>`;
}
