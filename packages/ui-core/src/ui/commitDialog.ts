import { createDialog, dialogButton } from './dialogShell.ts';

export interface CommitDialogOptions {
  initialMessage: string;
  changeCount?: number;
  repoName?: string;
}

/**
 * Shows an in-panel popup with a prefilled commit message so users do not
 * have to rely on VS Code's small top-center input box.
 * Resolves to the trimmed commit message, or null when canceled.
 */
export function showCommitDialog(
  container: HTMLElement,
  opts: CommitDialogOptions
): Promise<string | null> {
  const dialog = createDialog<string>(container, {
    kind: 'commit-dialog',
    title: opts.repoName ? `Commit & Push — ${opts.repoName}` : 'Commit & Push',
    className: 'sb-commit-dialog',
  });
  const { uid, make } = dialog;

  const head = make('div', 'sb-dialog-head');
  head.appendChild(dialog.title);

  const count = opts.changeCount ?? 0;
  const repoSuffix = opts.repoName ? ` in ${opts.repoName}` : '';
  const subtitle = make(
    'p',
    'sb-dialog-message',
    count > 0
      ? `Stage ${count} uncommitted ${count === 1 ? 'change' : 'changes'}${repoSuffix}, commit, and push.`
      : `Stage all changes${repoSuffix}, commit, and push.`
  );

  const field = make('div', 'sb-dialog-field');
  const label = make('label', 'sb-dialog-label', 'Commit message');
  label.htmlFor = `${uid}-input`;

  const input = make('textarea', 'sb-dialog-textarea');
  input.id = `${uid}-input`;
  input.rows = 3;
  input.placeholder = 'Update specs';
  input.value = opts.initialMessage;
  input.setAttribute('aria-describedby', `${uid}-hint`);

  const errorEl = make('div', 'sb-dialog-error');
  errorEl.id = `${uid}-error`;
  errorEl.setAttribute('role', 'alert');
  errorEl.hidden = true;

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const hintEl = make('div', 'sb-dialog-hint', `Press ${isMac ? '⌘+Enter' : 'Ctrl+Enter'} to commit`);
  hintEl.id = `${uid}-hint`;
  field.append(label, input, errorEl, hintEl);

  const submit = () => {
    const trimmed = input.value.trim();
    if (!trimmed) {
      errorEl.textContent = 'Commit message is required';
      errorEl.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `${uid}-error ${uid}-hint`);
      input.focus();
      return;
    }
    dialog.close(trimmed);
  };
  input.addEventListener('input', () => {
    if (!errorEl.hidden && input.value.trim()) {
      errorEl.hidden = true;
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', `${uid}-hint`);
    }
  });

  const actions = make('div', 'sb-dialog-actions');
  const cancelBtn = dialogButton(make, 'Cancel', 'secondary', () => dialog.close(null));
  const submitBtn = dialogButton(make, 'Commit & Push', 'primary', submit);
  actions.append(cancelBtn, submitBtn);
  dialog.box.append(head, subtitle, field, actions);

  dialog.show({
    focus: input,
    stops: () => [input, cancelBtn, submitBtn],
    escapeAnywhere: true,
    onKey(e) {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      submit();
    },
  });
  input.select?.();
  return dialog.answer;
}
