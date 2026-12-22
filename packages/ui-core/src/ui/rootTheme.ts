import type { UserSettings } from '../adapter.ts';

/** Light/dark actually shown: the user's choice, else the editor's theme. */
export function resolveEffectiveTheme(
  settings: Pick<UserSettings, 'theme' | 'ideTheme'>,
  ideTheme: 'light' | 'dark'
): 'light' | 'dark' {
  if (settings.theme === 'light' || settings.theme === 'dark') return settings.theme;
  return settings.ideTheme ?? ideTheme;
}

/** High-contrast mode: active when following a VS Code High Contrast theme. */
export function resolveEffectiveContrast(
  settings: Pick<UserSettings, 'theme' | 'ideContrast'>,
  doc?: Document | null
): 'standard' | 'high' {
  if (settings.theme === 'light' || settings.theme === 'dark') return 'standard';
  if (settings.ideContrast === 'high') return 'high';
  const bodyClasses = doc?.body?.classList;
  if (bodyClasses?.contains('vscode-high-contrast') || bodyClasses?.contains('vscode-high-contrast-light')) {
    return 'high';
  }
  return 'standard';
}

/** Theme, contrast, font, code-font, and font-size attributes on `.sb-root` and `<html>` (shared by the app and the sidebar view). */
export function applyRootTheme(
  rootEl: HTMLElement,
  settings: Pick<UserSettings, 'theme' | 'ideTheme' | 'ideContrast' | 'fontSize' | 'fontFamily' | 'codeFontFamily'>,
  ideTheme: 'light' | 'dark'
): void {
  const fontSize = settings.fontSize ?? 'medium';
  const font =
    settings.fontFamily === 'geist' || settings.fontFamily === 'vscode'
      ? settings.fontFamily
      : 'inter';
  const codeFont =
    settings.codeFontFamily === 'jetbrains' || settings.codeFontFamily === 'vscode'
      ? settings.codeFontFamily
      : 'open-mono';
  const effectiveTheme = resolveEffectiveTheme(settings, ideTheme);
  const themeSource = settings.theme === 'light' || settings.theme === 'dark' ? 'user' : 'auto';
  const contrast = resolveEffectiveContrast(settings, rootEl.ownerDocument);

  const targets = [rootEl, rootEl.ownerDocument?.documentElement].filter(
    (el): el is HTMLElement => Boolean(el)
  );
  for (const el of targets) {
    el.setAttribute('data-font-size', fontSize);
    el.setAttribute('data-font', font);
    el.setAttribute('data-code-font', codeFont);
    el.setAttribute('data-theme', effectiveTheme);
    el.setAttribute('data-theme-source', themeSource);
    el.setAttribute('data-contrast', contrast);
  }
}
