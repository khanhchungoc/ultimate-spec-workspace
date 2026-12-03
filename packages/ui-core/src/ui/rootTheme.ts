import type { UserSettings } from '../adapter.ts';

/** Light/dark actually shown: the user's choice, else the editor's theme. */
export function resolveEffectiveTheme(
  settings: Pick<UserSettings, 'theme' | 'ideTheme'>,
  ideTheme: 'light' | 'dark'
): 'light' | 'dark' {
  if (settings.theme === 'light' || settings.theme === 'dark') return settings.theme;
  return settings.ideTheme ?? ideTheme;
}

/** Theme, font and font-size attributes on `.sb-root` (shared by the app and the sidebar view). */
export function applyRootTheme(
  rootEl: HTMLElement,
  settings: Pick<UserSettings, 'theme' | 'ideTheme' | 'fontSize' | 'fontFamily'>,
  ideTheme: 'light' | 'dark'
): void {
  rootEl.setAttribute('data-font-size', settings.fontSize ?? 'medium');
  // On <html> too, so menus and popovers appended to <body> use the same font.
  const font = settings.fontFamily === 'vscode' ? 'vscode' : 'inter';
  rootEl.setAttribute('data-font', font);
  rootEl.ownerDocument?.documentElement?.setAttribute('data-font', font);
  rootEl.setAttribute('data-theme', resolveEffectiveTheme(settings, ideTheme));
  rootEl.setAttribute(
    'data-theme-source',
    settings.theme === 'light' || settings.theme === 'dark' ? 'user' : 'auto'
  );
}
