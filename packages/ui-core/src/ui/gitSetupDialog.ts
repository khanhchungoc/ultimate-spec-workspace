import type { GitSetupFolder } from '../adapter.ts';
import { createDialog, dialogButton } from './dialogShell.ts';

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

export async function showGitSetupDialog(
  container: HTMLElement,
  folders: readonly GitSetupFolder[]
): Promise<GitSetupDialogResult> {
  const dialog = createDialog<true>(container, { kind: 'git-setup', title: 'Turn on Version History?' });
  const { box, make } = dialog;

  const head = make('div', 'sb-dialog-head');
  head.appendChild(dialog.title);
  const msg = make(
    'p',
    'sb-dialog-message',
    'Keep a safe history of every spec change right inside your folder—so you can see what changed since your last save and restore any earlier version anytime.'
  );
  box.append(head, msg);

  const checkbox = (text: string, className: string) => {
    const label = make('label', className);
    const input = make('input', '');
    input.type = 'checkbox';
    label.append(input, make('span', '', text));
    return { label, input };
  };

  const folderCheckboxes: Array<{ path: string; input: HTMLInputElement }> = [];
  if (folders.length > 0) {
    const section = make('div', 'sb-dialog-section');
    const heading = make(
      'div',
      'sb-dialog-section-heading',
      folders.length > 1
        ? 'Choose which folders to track (skip raw photo or media folders):'
        : 'Folder to track:'
    );
    const list = make('div', 'sb-dialog-options');
    for (const f of folders) {
      const { label, input } = checkbox(f.name || 'Workspace root', 'sb-dialog-check');
      input.checked = folders.length === 1 || !isLikelyMediaFolder(f.name);
      list.appendChild(label);
      folderCheckboxes.push({ path: f.path, input });
    }
    section.append(heading, list);
    box.appendChild(section);
  }

  const dontAsk = checkbox("Don't show this again", 'sb-dialog-check is-quiet');
  const actions = make('div', 'sb-dialog-actions');
  const cancelBtn = dialogButton(make, 'Not now', 'secondary', () => dialog.close(null));
  const okBtn = dialogButton(make, 'Turn on Version History', 'primary', () => dialog.close(true));
  actions.append(cancelBtn, okBtn);
  box.append(dontAsk.label, actions);

  dialog.show({
    focus: okBtn,
    stops: () => [...folderCheckboxes.map((c) => c.input), dontAsk.input, cancelBtn, okBtn],
    escapeAnywhere: true,
  });
  const confirmed = (await dialog.answer) === true;
  return {
    confirmed,
    selectedPaths: confirmed ? folderCheckboxes.filter((c) => c.input.checked).map((c) => c.path) : [],
    dontAskAgain: dontAsk.input.checked,
  };
}
