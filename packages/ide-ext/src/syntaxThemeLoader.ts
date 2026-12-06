import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { customizationRules, mapSyntaxColors, parseJsonc, syntaxCss, type TokenRule } from './syntaxTheme';

interface ThemeFile {
  include?: string;
  tokenColors?: unknown;
}

/** Name of the colour theme in use (honours the OS light/dark auto-switch). */
function activeThemeName(): string | undefined {
  const wb = vscode.workspace.getConfiguration('workbench');
  const win = vscode.workspace.getConfiguration('window');
  if (win.get<boolean>('autoDetectColorScheme')) {
    const kind = vscode.window.activeColorTheme.kind;
    const key =
      kind === vscode.ColorThemeKind.Light
        ? 'preferredLightColorTheme'
        : kind === vscode.ColorThemeKind.HighContrastLight
          ? 'preferredHighContrastLightColorTheme'
          : kind === vscode.ColorThemeKind.HighContrast
            ? 'preferredHighContrastColorTheme'
            : 'preferredDarkColorTheme';
    const preferred = wb.get<string>(key);
    if (preferred) return preferred;
  }
  return wb.get<string>('colorTheme');
}

function findThemePath(name: string): string | undefined {
  for (const ext of vscode.extensions.all) {
    const themes = (ext.packageJSON as { contributes?: { themes?: { id?: string; label?: string; path?: string }[] } })
      ?.contributes?.themes;
    const hit = themes?.find((t) => (t.id === name || t.label === name) && t.path);
    if (hit?.path) return path.join(ext.extensionPath, hit.path);
  }
  return undefined;
}

/** Token rules of a theme file, parents (`include`) first so the theme's own rules override them. */
function loadRules(file: string, seen = new Set<string>()): TokenRule[] {
  if (seen.has(file) || seen.size > 5) return [];
  seen.add(file);
  const data = parseJsonc(fs.readFileSync(file, 'utf8')) as ThemeFile | null;
  if (!data) return [];
  const parent = typeof data.include === 'string' ? loadRules(path.resolve(path.dirname(file), data.include), seen) : [];
  return [...parent, ...(Array.isArray(data.tokenColors) ? (data.tokenColors as TokenRule[]) : [])];
}

let cachedKey: string | null = null;
let cachedCss = '';

/** Clears the cached syntax CSS so the next `currentSyntaxCss()` call reloads the theme from disk. */
export function invalidateSyntaxCssCache(): void {
  cachedKey = null;
  cachedCss = '';
}

/** CSS for the active theme's code colours, or '' when it cannot be read (the viewer's own fallbacks then apply). */
export function currentSyntaxCss(): string {
  try {
    const name = activeThemeName();
    const kind = vscode.window.activeColorTheme.kind;
    const cust = vscode.workspace.getConfiguration('editor').get('tokenColorCustomizations');
    const key = `${name ?? ''}\0${kind}\0${JSON.stringify(cust ?? null)}`;
    if (key === cachedKey) return cachedCss;
    const file = name ? findThemePath(name) : undefined;
    const rules = file ? loadRules(file) : [];
    const css = syntaxCss(mapSyntaxColors([...rules, ...customizationRules(cust, name ?? '')]));
    cachedKey = key;
    cachedCss = css;
    return css;
  } catch {
    return '';
  }
}
