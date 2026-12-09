import type { GitSetupFolder } from '../adapter.ts';

export interface GitSetupDialogResult {
  confirmed: boolean;
  selectedPaths: string[];
  dontAskAgain: boolean;
}

const LIKELY_RAW_MEDIA_DIR = /^(photos?|images?|img|media|assets|screenshots?|videos?|raw|downloads?)$/i;

export function isLikelyMediaFolder(name: string): boolean {
  const base = name.split('/').pop() ?? name;
  return LIKELY_RAW_MEDIA_DIR.test(base.trim());
}

export function showGitSetupDialog(
  container: HTMLElement,
  folders: readonly GitSetupFolder[]
): Promise<GitSetupDialogResult> {
  const doc = container.ownerDocument;
  const previousFocus = doc.activeElement as HTMLElement | null;
  const prevPosition = container.style.position;
  const needsPosition = (doc.defaultView?.getComputedStyle(container).position ?? 'static') === 'static';
  if (needsPosition) container.style.position = 'relative';

  const backdrop = doc.createElement('div');
  backdrop.className = 'sb-dialog-backdrop';

  const box = doc.createElement('div');
  box.className = 'sb-dialog';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Turn on Version History');
  box.tabIndex = -1;

  const head = doc.createElement('div');
  head.className = 'sb-dialog-head';
  const title = doc.createElement('h2');
  title.className = 'sb-dialog-title';
  title.textContent = 'Turn on Version History?';
  head.appendChild(title);

  const msg = doc.createElement('p');
  msg.className = 'sb-dialog-message';
  msg.textContent =
    'Keep a safe history of every spec change right inside your folder—so you can see what changed since your last save and restore any earlier version anytime.';

  box.append(head, msg);

  const folderCheckboxes: Array<{ path: string; input: HTMLInputElement }> = [];
  if (folders.length > 0) {
    const section = doc.createElement('div');
    section.className = 'sb-dialog-section';
    const heading = doc.createElement('div');
    heading.className = 'sb-dialog-section-heading';
    heading.textContent =
      folders.length > 1
        ? 'Choose which folders to track (skip raw photo or media folders):'
        : 'Folder to track:';
    section.appendChild(heading);

    const list = doc.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin-top:6px;max-height:160px;overflow-y:auto;';
    for (const f of folders) {
      const label = doc.createElement('label');
      label.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;';
      const input = doc.createElement('input');
      input.type = 'checkbox';
      input.checked = folders.length === 1 || !isLikelyMediaFolder(f.name);
      const text = doc.createElement('span');
      text.textContent = f.name || 'Workspace root';
      label.append(input, text);
      list.appendChild(label);
      folderCheckboxes.push({ path: f.path, input });
    }
    section.appendChild(list);
    box.appendChild(section);
  }

  const dontAskWrap = doc.createElement('label');
  dontAskWrap.style.cssText =
    'display:flex;align-items:center;gap:8px;font-size:12px;color:var(--sb-muted);margin-top:10px;cursor:pointer;';
  const dontAskInput = doc.createElement('input');
  dontAskInput.type = 'checkbox';
  const dontAskText = doc.createElement('span');
  dontAskText.textContent = "Don't show this again";
  dontAskWrap.append(dontAskInput, dontAskText);
  box.appendChild(dontAskWrap);

  const actions = doc.createElement('div');
  actions.className = 'sb-dialog-actions';
  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'sb-dialog-btn';
  cancelBtn.textContent = 'Not now';
  const okBtn = doc.createElement('button');
  okBtn.type = 'button';
  okBtn.className = 'sb-dialog-btn primary';
  okBtn.textContent = 'Turn on Version History';
  actions.append(cancelBtn, okBtn);
  box.appendChild(actions);

  backdrop.appendChild(box);
  container.appendChild(backdrop);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (confirmed: boolean) => {
      if (settled) return;
      settled = true;
      doc.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (needsPosition) container.style.position = prevPosition;
      if (previousFocus && doc.contains(previousFocus)) previousFocus.focus();
      resolve({
        confirmed,
        selectedPaths: confirmed
          ? folderCheckboxes.filter((c) => c.input.checked).map((c) => c.path)
          : [],
        dontAskAgain: dontAskInput.checked,
      });
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };
    doc.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
    okBtn.focus();
  });
}
