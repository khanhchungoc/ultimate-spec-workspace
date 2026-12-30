import { escapeHtml } from '../markdown/renderer.ts';

export interface MissingFilePromptOptions {
  path: string;
  canCreate: boolean;
  onCreate: () => Promise<void> | void;
  onGoHome: () => void;
  /** Why the host refused to open the file. Set: the file is not reported as missing. */
  error?: unknown;
}

/**
 * Renders a "File not found — Create new file" prompt inside `docEl`
 * when navigating to a non-existent path via the Address Bar.
 */
export function renderMissingFilePrompt(docEl: HTMLElement, opts: MissingFilePromptOptions): void {
  const doc = docEl.ownerDocument;
  const wrap = doc.createElement('div');
  wrap.className = 'sb-missing-file';
  wrap.setAttribute('role', 'status');

  const failed = opts.error !== undefined;
  const reason = opts.error instanceof Error ? opts.error.message : String(opts.error);
  const message = failed ? `could not be opened. ${escapeHtml(reason)}` : 'does not exist in this workspace.';

  const actionsHtml = opts.canCreate && !failed
    ? '<button type="button" class="sb-btn sb-btn-primary sb-missing-create-btn">Create new file</button><button type="button" class="sb-btn sb-missing-home-btn">Go home</button>'
    : '<button type="button" class="sb-btn sb-missing-home-btn">Go home</button>';

  wrap.innerHTML = `
    <h2 class="sb-missing-file-title">${failed ? 'Cannot open this file' : 'File not found'}</h2>
    <p class="sb-missing-file-message"><code>${escapeHtml(opts.path)}</code> ${message}</p>
    <p class="sb-missing-file-error" role="alert" hidden></p>
    <div class="sb-missing-file-actions">${actionsHtml}</div>
  `;

  const createBtn = wrap.querySelector('.sb-missing-create-btn') as HTMLButtonElement | null;
  const homeBtn = wrap.querySelector('.sb-missing-home-btn') as HTMLButtonElement | null;
  const errorEl = wrap.querySelector('.sb-missing-file-error') as HTMLElement | null;

  if (createBtn) {
    let creating = false;
    createBtn.addEventListener('click', () => {
      if (creating) return;
      creating = true;
      createBtn.disabled = true;
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
      void Promise.resolve(opts.onCreate()).catch((err) => {
        creating = false;
        createBtn.disabled = false;
        if (errorEl) {
          errorEl.textContent = err instanceof Error ? err.message : String(err);
          errorEl.hidden = false;
        }
      });
    });
  }

  homeBtn?.addEventListener('click', () => opts.onGoHome());
  docEl.replaceChildren(wrap);
}
