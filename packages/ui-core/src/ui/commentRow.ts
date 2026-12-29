import { iconSvg, type IconName } from './icons.ts';

/* One look for a comment, shared by file comments and ticket comments (styles/app/comment-row.css). */

export interface CommentLineOpts {
  author: string;
  /** The author is a fallback label, not a person. */
  neutral?: boolean;
  date?: { label: string; title?: string; iso?: string };
  /** Small mark after the date, for example "author not certain". */
  badge?: HTMLElement;
}

/** Line 1 of a comment or a reply: author, date, and the icon buttons over its right end. */
export function buildCommentLine(doc: Document, opts: CommentLineOpts): { line: HTMLElement; tools: HTMLElement } {
  const part = (tag: string, className: string, text = '') => {
    const el = doc.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  };
  const line = part('div', 'sb-comment-meta');
  const who = part('span', 'sb-comment-who');
  const author = part('span', `sb-comment-author sb-truncate${opts.neutral ? ' is-neutral' : ''}`, opts.author);
  author.title = opts.author;
  who.appendChild(author);
  // Before the date, so the icons over the right end rarely cover it.
  if (opts.badge) who.appendChild(opts.badge);
  if (opts.date) {
    const time = part('time', 'sb-comment-date sb-truncate', opts.date.label);
    if (opts.date.iso) time.setAttribute('datetime', opts.date.iso);
    time.title = opts.date.title ?? opts.date.label;
    who.appendChild(time);
  }
  const tools = part('span', 'sb-comment-tools');
  line.append(who, tools);
  return { line, tools };
}

export function buildCommentTool(
  doc: Document,
  icon: IconName,
  label: string,
  onClick: () => void,
  className = ''
): HTMLButtonElement {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = `sb-icon-btn is-sm sb-comment-tool${className ? ` ${className}` : ''}`;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.innerHTML = iconSvg(icon, 13);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}
