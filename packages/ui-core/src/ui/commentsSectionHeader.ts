/** The header that both parts of the Comments tab share: the backlog ticket and the comments in the file. */
import { iconSvg } from './icons.ts';

export interface CommentsSectionHeaderOpts {
  label: string;
  collapsed: boolean;
  /** Null shows no number: the comments are not loaded yet. */
  count: number | null;
  countLabel: string;
  onToggle: () => void;
  /** Sits after the label, for example the ticket key. */
  link?: HTMLElement | null;
  /** Sit at the right end. */
  actions?: readonly HTMLElement[];
}

export function buildCommentsSectionHeader(doc: Document, opts: CommentsSectionHeaderOpts): HTMLElement {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const header = make('div', 'sb-cs-header');
  const toggle = make('button', 'sb-cs-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', String(!opts.collapsed));
  const chevron = make('span', 'sb-cs-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = iconSvg(opts.collapsed ? 'chevron-right' : 'chevron-down', 14);
  toggle.append(chevron, make('span', 'sb-cs-label sb-truncate', opts.label));
  toggle.addEventListener('click', opts.onToggle);
  header.appendChild(toggle);
  // The link and the number stay together when a narrow panel moves them down.
  const meta = make('span', 'sb-cs-meta');
  if (opts.link) meta.appendChild(opts.link);
  if (opts.count !== null) {
    const count = make('span', `sb-cs-count${opts.count > 0 ? ' has-items' : ''}`, String(opts.count));
    count.setAttribute('aria-label', opts.countLabel);
    meta.appendChild(count);
  }
  header.appendChild(meta);
  if (opts.actions?.length) {
    const actions = make('div', 'sb-cs-actions');
    actions.append(...opts.actions);
    header.appendChild(actions);
  }
  return header;
}
