/**
 * Pure helpers that turn a VS Code colour theme's TextMate token rules into the
 * `--sb-ide-syn-*` CSS variables the Markdown viewer uses for code colours.
 * No `vscode` import here, so it can be unit tested with plain node.
 */

export interface TokenRule {
  scope?: string | string[];
  settings?: { foreground?: string; fontStyle?: string };
}

/** CSS variable -> TextMate scopes to try, most specific first. The first scope with a colour wins. */
export const SYNTAX_PROBES: Record<string, string[]> = {
  '--sb-ide-syn-keyword': ['keyword.control', 'keyword', 'storage.type', 'storage'],
  '--sb-ide-syn-literal': ['constant.language', 'support.constant'],
  '--sb-ide-syn-string': ['string', 'string.quoted'],
  '--sb-ide-syn-number': ['constant.numeric', 'constant'],
  '--sb-ide-syn-comment': ['comment'],
  '--sb-ide-syn-type': ['entity.name.type', 'entity.name.class', 'support.type', 'support.class'],
  '--sb-ide-syn-func': ['entity.name.function', 'support.function'],
  '--sb-ide-syn-attr': ['variable.other', 'variable', 'variable.parameter'],
  '--sb-ide-syn-prop': [
    'support.type.property-name',
    'meta.object-literal.key',
    'variable.other.property',
    'entity.other.attribute-name',
  ],
  '--sb-ide-syn-name': ['entity.name.tag', 'meta.tag'],
  '--sb-ide-syn-heading': ['markup.heading', 'entity.name.section', 'markup.heading.markdown'],
  '--sb-ide-syn-bold': ['markup.bold'],
  '--sb-ide-syn-link': ['markup.underline.link', 'string.other.link'],
  '--sb-ide-syn-code': ['markup.inline.raw', 'markup.fenced_code', 'markup.raw'],
  '--sb-ide-syn-added': ['markup.inserted'],
  '--sb-ide-syn-deleted': ['markup.deleted'],
};

const COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Parse JSON with comments and trailing commas (VS Code theme files are JSONC). Returns null on failure. */
export function parseJsonc(text: string): unknown {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  try {
    return JSON.parse(out.replace(/^﻿/, '').replace(/,(\s*[}\]])/g, '$1'));
  } catch {
    return null;
  }
}

function selectorsOf(rule: TokenRule): string[] {
  const raw = Array.isArray(rule.scope) ? rule.scope : typeof rule.scope === 'string' ? rule.scope.split(',') : [];
  // Descendant ("a b") and exclusion ("-x") selectors need real context; skip them.
  return raw.map((s) => s.trim()).filter((s) => s && !/\s/.test(s) && !s.startsWith('-'));
}

/** Foreground for one scope: the longest matching selector (dot-boundary prefix) wins; later rules win ties. */
export function findColor(rules: TokenRule[], probe: string): string | undefined {
  let best = -1;
  let color: string | undefined;
  for (const rule of rules) {
    const fg = rule.settings?.foreground;
    if (!fg || !COLOR.test(fg)) continue;
    for (const sel of selectorsOf(rule)) {
      if ((probe === sel || probe.startsWith(sel + '.')) && sel.length >= best) {
        best = sel.length;
        color = fg;
      }
    }
  }
  return color;
}

/** Map theme rules to `--sb-ide-syn-*` values. Categories the theme does not colour are left out (CSS fallbacks apply). */
export function mapSyntaxColors(rules: TokenRule[]): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, probes] of Object.entries(SYNTAX_PROBES)) {
    for (const probe of probes) {
      const color = findColor(rules, probe);
      if (color) {
        vars[name] = color;
        break;
      }
    }
  }
  return vars;
}

/** The rule block the webview applies. It beats the `.sb-root` defaults and yields to the user's own theme choice. */
export function syntaxCss(vars: Record<string, string>): string {
  const body = Object.entries(vars)
    .filter(([k, v]) => k in SYNTAX_PROBES && COLOR.test(v))
    .map(([k, v]) => `${k}:${v};`)
    .join('');
  return body ? `.sb-root:not([data-theme-source="user"]){${body}}` : '';
}

const SIMPLE_CUSTOMIZATIONS: Record<string, string> = {
  comments: 'comment',
  strings: 'string',
  keywords: 'keyword',
  numbers: 'constant.numeric',
  types: 'entity.name.type',
  functions: 'entity.name.function',
  variables: 'variable',
};

/** Rules from `editor.tokenColorCustomizations` (global plus the `[Theme name]` block); they sit after the theme's own rules. */
export function customizationRules(cust: unknown, themeName: string): TokenRule[] {
  const out: TokenRule[] = [];
  const read = (c: unknown) => {
    if (!c || typeof c !== 'object') return;
    const o = c as Record<string, unknown>;
    for (const [key, scope] of Object.entries(SIMPLE_CUSTOMIZATIONS)) {
      const v = o[key];
      const fg = typeof v === 'string' ? v : (v as { foreground?: string } | undefined)?.foreground;
      if (fg) out.push({ scope, settings: { foreground: fg } });
    }
    if (Array.isArray(o.textMateRules)) out.push(...(o.textMateRules as TokenRule[]));
  };
  read(cust);
  if (cust && typeof cust === 'object') read((cust as Record<string, unknown>)[`[${themeName}]`]);
  return out;
}
