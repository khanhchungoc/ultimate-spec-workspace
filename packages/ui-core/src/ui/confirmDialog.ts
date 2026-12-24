import { createDialog, dialogButton } from './dialogShell.ts';

export interface ConfirmDialogRequest {
  title: string;
  message: string;
  sections?: { heading: string; items: string[] }[];
  buttons: { id: string; label: string; primary?: boolean; danger?: boolean }[];
}

const WARNING_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

/** Shows the dialog inside `container`; resolves to the chosen button id, or null on Cancel / Esc / backdrop click. */
export function showConfirmDialog(container: HTMLElement, req: ConfirmDialogRequest): Promise<string | null> {
  const dialog = createDialog<string>(container, { kind: 'dialog', title: req.title, role: 'alertdialog' });
  const { box, uid, make } = dialog;
  box.setAttribute('aria-describedby', `${uid}-message`);

  const head = make('div', 'sb-dialog-head');
  const icon = make('span', 'sb-dialog-icon');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = WARNING_ICON;
  head.append(icon, dialog.title);

  const message = make('p', 'sb-dialog-message', req.message);
  message.id = `${uid}-message`;
  box.append(head, message);

  for (const section of req.sections ?? []) {
    const wrap = make('div', 'sb-dialog-section');
    const list = make('ul', 'sb-dialog-list');
    list.append(...section.items.map((item) => make('li', '', item)));
    wrap.append(make('div', 'sb-dialog-section-heading', section.heading), list);
    box.appendChild(wrap);
  }

  let primaryBtn: HTMLButtonElement | null = null;
  const buttons = req.buttons.map((spec) => {
    const button = dialogButton(make, spec.label, spec.primary ? 'primary' : 'secondary', () => dialog.close(spec.id));
    if (spec.primary && spec.danger) button.classList.add('is-danger');
    if (spec.primary) primaryBtn ??= button;
    return button;
  });
  const cancelBtn = dialogButton(make, 'Cancel', 'secondary', () => dialog.close(null));
  buttons.push(cancelBtn);
  const actions = make('div', 'sb-dialog-actions');
  actions.append(...buttons);
  box.appendChild(actions);

  const mainBtn = primaryBtn ?? cancelBtn;
  dialog.show({
    focus: mainBtn,
    stops: () => buttons,
    onKey(e) {
      // A focused button handles Enter itself; otherwise the default (primary) button runs.
      if (e.key !== 'Enter' || buttons.includes(e.target as HTMLButtonElement)) return;
      e.preventDefault();
      mainBtn.click();
    },
  });
  return dialog.answer;
}
