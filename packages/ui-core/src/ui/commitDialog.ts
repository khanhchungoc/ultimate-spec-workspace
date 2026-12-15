export interface CommitDialogOptions {
  initialMessage: string;
  changeCount?: number;
  repoName?: string;
}

let commitDialogCount = 0;

/**
 * Shows an in-panel popup with a prefilled commit message so users do not
 * have to rely on VS Code's small top-center input box.
 * Resolves to the trimmed commit message, or null when canceled.
 */
export function showCommitDialog(
  container: HTMLElement,
  opts: CommitDialogOptions
): Promise<string | null> {
  const doc = container.ownerDocument;
  const uid = `sb-commit-dialog-${++commitDialogCount}`;
  const previousFocus = doc.activeElement as HTMLElement | null;
  const prevPosition = container.style.position;
  const needsPosition = (doc.defaultView?.getComputedStyle(container).position ?? 'static') === 'static';
  if (needsPosition) container.style.position = 'relative';

  const backdrop = doc.createElement('div');
  backdrop.className = 'sb-dialog-backdrop';

  const box = doc.createElement('div');
  box.className = 'sb-dialog sb-commit-dialog';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', `${uid}-title`);
  box.tabIndex = -1;

  const head = doc.createElement('div');
  head.className = 'sb-dialog-head';
  const title = doc.createElement('h2');
  title.className = 'sb-dialog-title';
  title.id = `${uid}-title`;
  title.textContent = opts.repoName ? `Commit & Push — ${opts.repoName}` : 'Commit & Push';
  head.appendChild(title);

  const count = opts.changeCount ?? 0;
  const repoSuffix = opts.repoName ? ` in ${opts.repoName}` : '';
  const subtitle = doc.createElement('p');
  subtitle.className = 'sb-dialog-message';
  subtitle.textContent =
    count > 0
      ? `Stage ${count} uncommitted ${count === 1 ? 'change' : 'changes'}${repoSuffix}, commit, and push.`
      : `Stage all changes${repoSuffix}, commit, and push.`;

  const field = doc.createElement('div');
  field.className = 'sb-dialog-field';

  const label = doc.createElement('label');
  label.className = 'sb-dialog-label';
  label.htmlFor = `${uid}-input`;
  label.textContent = 'Commit message';

  const input = doc.createElement('textarea');
  input.className = 'sb-dialog-textarea';
  input.id = `${uid}-input`;
  input.rows = 3;
  input.placeholder = 'Update specs';
  input.value = opts.initialMessage;
  input.setAttribute('aria-describedby', `${uid}-hint`);

  const errorEl = doc.createElement('div');
  errorEl.className = 'sb-dialog-error';
  errorEl.id = `${uid}-error`;
  errorEl.setAttribute('role', 'alert');
  errorEl.hidden = true;

  const hintEl = doc.createElement('div');
  hintEl.className = 'sb-dialog-hint';
  hintEl.id = `${uid}-hint`;
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  hintEl.textContent = `Press ${isMac ? '⌘+Enter' : 'Ctrl+Enter'} to commit`;

  field.append(label, input, errorEl, hintEl);

  const actions = doc.createElement('div');
  actions.className = 'sb-dialog-actions';
  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'sb-dialog-btn is-secondary';
  cancelBtn.textContent = 'Cancel';

  const submitBtn = doc.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'sb-dialog-btn is-primary';
  submitBtn.textContent = 'Commit & Push';

  actions.append(cancelBtn, submitBtn);
  box.append(head, subtitle, field, actions);
  backdrop.appendChild(box);
  container.appendChild(backdrop);

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      doc.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (needsPosition) container.style.position = prevPosition;
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(result);
    };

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
      finish(trimmed);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        submit();
      }
    };

    input.addEventListener('input', () => {
      if (!errorEl.hidden && input.value.trim()) {
        errorEl.hidden = true;
        input.removeAttribute('aria-invalid');
        input.setAttribute('aria-describedby', `${uid}-hint`);
      }
    });

    cancelBtn.addEventListener('click', () => finish(null));
    submitBtn.addEventListener('click', submit);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) finish(null);
    });
    doc.addEventListener('keydown', onKey, true);

    input.focus();
    input.select?.();
  });
}
