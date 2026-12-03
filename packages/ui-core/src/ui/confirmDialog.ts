export interface ConfirmDialogRequest {
  title: string;
  message: string;
  sections?: { heading: string; items: string[] }[];
  buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[];
}

let dialogCount = 0;
let closeCurrent: (() => void) | null = null;

/** Shows the dialog inside `container`; resolves to the chosen button id, or null on Cancel / Esc / backdrop click. */
export function showConfirmDialog(container: HTMLElement, req: ConfirmDialogRequest): Promise<string | null> {
  closeCurrent?.(); // one dialog at a time: a new one replaces the old (which resolves null)
  const doc = container.ownerDocument;
  const uid = `sb-dialog-${++dialogCount}`;
  const previousFocus = doc.activeElement as HTMLElement | null;

  // The backdrop is absolutely positioned, so the container must be a positioning context.
  const prevPosition = container.style.position;
  const needsPosition = (doc.defaultView?.getComputedStyle(container).position ?? 'static') === 'static';
  if (needsPosition) container.style.position = 'relative';

  const backdrop = doc.createElement('div');
  backdrop.className = 'sb-dialog-backdrop';

  const box = doc.createElement('div');
  box.className = 'sb-dialog';
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', `${uid}-title`);
  box.setAttribute('aria-describedby', `${uid}-message`);
  box.tabIndex = -1;

  const head = doc.createElement('div');
  head.className = 'sb-dialog-head';
  const icon = doc.createElement('span');
  icon.className = 'sb-dialog-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
  const title = doc.createElement('h2');
  title.className = 'sb-dialog-title';
  title.id = `${uid}-title`;
  title.textContent = req.title;
  head.append(icon, title);

  const message = doc.createElement('p');
  message.className = 'sb-dialog-message';
  message.id = `${uid}-message`;
  message.textContent = req.message;

  box.append(head, message);

  for (const section of req.sections ?? []) {
    const wrap = doc.createElement('div');
    wrap.className = 'sb-dialog-section';
    const heading = doc.createElement('div');
    heading.className = 'sb-dialog-section-heading';
    heading.textContent = section.heading;
    const list = doc.createElement('ul');
    list.className = 'sb-dialog-list';
    for (const item of section.items) {
      const li = doc.createElement('li');
      li.textContent = item;
      list.appendChild(li);
    }
    wrap.append(heading, list);
    box.appendChild(wrap);
  }

  const actions = doc.createElement('div');
  actions.className = 'sb-dialog-actions';
  const makeButton = (label: string, cls: string): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `sb-dialog-btn ${cls}`;
    b.textContent = label;
    return b;
  };

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const close = (result: string | null) => {
      if (settled) return;
      settled = true;
      if (closeCurrent === cancel) closeCurrent = null;
      backdrop.remove();
      if (needsPosition) container.style.position = prevPosition;
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(result);
    };
    const cancel = () => close(null);
    closeCurrent = cancel;

    const buttons: HTMLButtonElement[] = [];
    let primaryBtn: HTMLButtonElement | null = null;
    for (const spec of req.buttons) {
      const b = makeButton(spec.label, spec.primary ? 'is-primary' : 'is-secondary');
      if (spec.primary && spec.danger) b.classList.add('is-danger');
      b.addEventListener('click', () => close(spec.id));
      if (spec.primary && !primaryBtn) primaryBtn = b;
      buttons.push(b);
    }
    const cancelBtn = makeButton('Cancel', 'is-secondary');
    cancelBtn.addEventListener('click', cancel);
    buttons.push(cancelBtn);
    actions.append(...buttons);
    box.appendChild(actions);
    backdrop.appendChild(box);

    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) cancel();
    });
    backdrop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      } else if (e.key === 'Enter') {
        e.stopPropagation();
        // A focused button handles Enter itself; otherwise the default (primary) button runs.
        if (!(e.target instanceof doc.defaultView!.HTMLButtonElement)) {
          e.preventDefault();
          (primaryBtn ?? cancelBtn).click();
        }
      } else if (e.key === 'Tab') {
        const i = buttons.indexOf(doc.activeElement as HTMLButtonElement);
        e.preventDefault();
        const step = e.shiftKey ? -1 : 1;
        buttons[i < 0 ? (e.shiftKey ? buttons.length - 1 : 0) : (i + step + buttons.length) % buttons.length].focus();
      } else {
        e.stopPropagation();
      }
    });

    container.appendChild(backdrop);
    (primaryBtn ?? cancelBtn).focus();
  });
}
