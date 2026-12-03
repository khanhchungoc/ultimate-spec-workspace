/**
 * Does VS Code have its own viewer for a file (an installed extension's
 * editor, or the user's "Open With" choice)? Pure logic, unit tested; the
 * extension passes in what VS Code reports.
 */

/** VS Code file pattern ("*.pdf", "**\/*.docx", "*.{doc,docx}") as a test on a path. */
export function matchesFilePattern(pattern: string, filePath: string): boolean {
  const path = filePath.replace(/\\/g, '/');
  const target = pattern.includes('/') ? path : path.slice(path.lastIndexOf('/') + 1);
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      re += '.*';
      i++;
      if (pattern[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') re += '(?:';
    else if (c === '}') re += ')';
    else if (c === ',') re += '|';
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  const anchored = pattern.includes('/') ? `(?:^|/)${re}$` : `^${re}$`;
  return new RegExp(anchored, 'i').test(target);
}

export interface CustomEditorContribution {
  viewType?: string;
  priority?: string;
  selector?: { filenamePattern?: string }[];
}

/**
 * True when VS Code would open the file in a viewer of its own:
 * - the user picked an editor for it (`workbench.editorAssociations`, not "default"), or
 * - an installed extension offers a default editor for its type.
 * `ignoreViewTypes`: editors to leave out (this extension's own).
 */
export function hasVsCodeViewer(
  filePath: string,
  associations: unknown,
  extensionEditors: CustomEditorContribution[],
  ignoreViewTypes: string[] = []
): boolean {
  const entries: { pattern: string; viewType: string }[] = Array.isArray(associations)
    ? associations.map((a) => ({ pattern: String(a?.filenamePattern ?? ''), viewType: String(a?.viewType ?? '') }))
    : Object.entries((associations as Record<string, unknown>) ?? {}).map(([pattern, viewType]) => ({
        pattern,
        viewType: String(viewType),
      }));
  for (const { pattern, viewType } of entries) {
    if (!pattern || !matchesFilePattern(pattern, filePath)) continue;
    // The user's choice wins either way: "default" means VS Code's text editor (no viewer).
    return viewType !== 'default' && !ignoreViewTypes.includes(viewType);
  }
  return extensionEditors.some(
    (ed) =>
      ed.priority !== 'option' &&
      !ignoreViewTypes.includes(ed.viewType ?? '') &&
      (ed.selector ?? []).some((s) => s.filenamePattern && matchesFilePattern(s.filenamePattern, filePath))
  );
}
