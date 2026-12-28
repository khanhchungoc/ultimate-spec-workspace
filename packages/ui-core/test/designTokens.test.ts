import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRootTheme, resolveEffectiveContrast } from '../src/ui/rootTheme.ts';
import { readAppCss } from './helpers/appCss.ts';

const STYLES_DIR = fileURLToPath(new URL('../src/styles/', import.meta.url));

function listCssFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listCssFiles(full));
    else if (entry.name.endsWith('.css')) out.push(full);
  }
  return out.sort();
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Set by the code on an element, so no CSS file defines them. */
const RUNTIME_VARS = new Set([
  '--gh-indent',
  '--sheet-delay',
  '--sb-breadcrumb-height',
  '--sb-colb-width',
  // Set by ui/folderBrowser.ts on the dropdown.
  '--sb-colb-peak',
  '--sb-colb-room',
  '--sb-bp-w1',
  '--sb-bp-w2',
  '--sb-bp-w3',
  '--sb-changes-left-offset',
  '--sb-depth',
  '--sb-details-depth',
  '--sb-dot-pitch',
  '--sb-dots-height',
  '--sb-dots-right',
  '--sb-dots-top',
  '--sb-drawer-width',
  '--sb-folder-pane-height',
  '--sb-indent',
  '--sb-level',
  '--sb-right-panel-width',
  // Dynamically injected by packages/ide-ext/src/syntaxTheme.ts
  '--sb-ide-syn-bold',
  '--sb-ide-syn-code',
  '--sb-ide-syn-comment',
  '--sb-ide-syn-heading',
  '--sb-ide-syn-link',
  '--sb-ide-syn-literal',
  '--sb-ide-syn-prop',
  // pdf.js sets these on the text layer of a PDF page (pdfPreview.ts sets the first).
  '--total-scale-factor',
  '--min-font-size',
  '--font-height',
  '--scale-x',
  '--rotate',
]);

test('ultimate-tokens.css is removed and not imported by ui-core', () => {
  assert.equal(existsSync(join(STYLES_DIR, 'ultimate-tokens.css')), false);
  const indexTs = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(indexTs, /ultimate-tokens\.css/);
  assert.match(indexTs, /\.\/styles\/tokens\/primitives\.css/);
  assert.match(indexTs, /\.\/styles\/tokens\/layout\.css/);
  assert.match(indexTs, /\.\/styles\/tokens\/vscode-bridge\.css/);
  assert.match(indexTs, /\.\/styles\/tokens\/semantic\.css/);
});

test('only tokens/vscode-bridge.css references --vscode-* CSS variables', () => {
  const leaks: string[] = [];
  for (const file of listCssFiles(STYLES_DIR)) {
    const rel = relative(STYLES_DIR, file).split(sep).join('/');
    if (rel === 'tokens/vscode-bridge.css') continue;
    const css = stripComments(readFileSync(file, 'utf8'));
    const matches = css.match(/--vscode-[a-zA-Z0-9_-]+/g);
    if (matches) leaks.push(`${rel}: ${[...new Set(matches)].join(', ')}`);
  }
  assert.deepEqual(leaks, [], `Direct --vscode-* references found outside tokens/vscode-bridge.css:\n${leaks.join('\n')}`);
});

test('every --sb-ide-* token in vscode-bridge.css is reset under [data-theme-source="user"]', () => {
  const bridge = stripComments(readFileSync(join(STYLES_DIR, 'tokens/vscode-bridge.css'), 'utf8'));
  const defined = new Set<string>();
  const reset = new Set<string>();
  for (const m of bridge.matchAll(/(--sb-ide-[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g)) {
    const [, name, val] = m;
    if (val.trim() === 'initial') reset.add(name);
    else defined.add(name);
  }
  const missingReset = [...defined].filter((n) => !reset.has(n)).sort();
  const extraReset = [...reset].filter((n) => !defined.has(n)).sort();
  assert.deepEqual(missingReset, [], `Missing user-theme reset for: ${missingReset.join(', ')}`);
  assert.deepEqual(extraReset, [], `Resetting undefined --sb-ide-* token(s): ${extraReset.join(', ')}`);
});

test('every CSS variable in use is defined and no removed ultimate-tokens remain', () => {
  const defined = new Set<string>();
  const used = new Set<string>();
  const forbidden: string[] = [];
  const removedPattern = /var\(\s*--(font-ui|font-mono|bg-page|bg-panel|bg-soft|text-main|text-muted|text-soft|focus-ring|success|status-saved-text|status-unsaved-text|sw-\d+-[a-z-]+)\b/g;

  for (const file of listCssFiles(STYLES_DIR)) {
    const rel = relative(STYLES_DIR, file).split(sep).join('/');
    const css = stripComments(readFileSync(file, 'utf8'));
    for (const m of css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) defined.add(m[1]);
    for (const m of css.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) used.add(m[1]);
    for (const m of css.matchAll(removedPattern)) forbidden.push(`${rel}: --${m[1]}`);
  }

  // VS Code defines `--vscode-*`.
  const undefinedVars = [...used].filter((v) => !defined.has(v) && !RUNTIME_VARS.has(v) && !v.startsWith('--vscode-')).sort();
  assert.deepEqual(undefinedVars, [], `Undefined CSS variables referenced: ${undefinedVars.join(', ')}`);
  assert.deepEqual(forbidden, [], `Removed ultimate-tokens.css variables still referenced:\n${forbidden.join('\n')}`);
});

test('every token in styles/tokens is used', () => {
  const css = listCssFiles(STYLES_DIR).map((file) => stripComments(readFileSync(file, 'utf8'))).join('\n');
  const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
  const source = (readdirSync(srcDir, { recursive: true }) as string[])
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(join(srcDir, name), 'utf8'))
    .join('\n');
  const used = new Set([...`${css}\n${source}`.matchAll(/(?:var\(\s*|')(--[a-zA-Z0-9_-]+)/g)].map((m) => m[1]));
  const tokens = listCssFiles(join(STYLES_DIR, 'tokens')).flatMap((file) =>
    [...stripComments(readFileSync(file, 'utf8')).matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map((m) => m[1])
  );
  assert.deepEqual([...new Set(tokens)].filter((name) => !used.has(name)), []);
});

/** Values without a token that were here before this check. These numbers may only go down. */
const RAW_VALUE_LIMITS = { fontWeight: 92, lineHeight: 35, time: 35 };

test('new CSS uses tokens for font weight, line height and time', () => {
  const css = listCssFiles(STYLES_DIR)
    .filter((file) => !file.startsWith(join(STYLES_DIR, 'tokens')) && !file.endsWith('fonts.css'))
    .map((file) => stripComments(readFileSync(file, 'utf8')))
    .join('\n');
  const count = (pattern: RegExp) => css.match(pattern)?.length ?? 0;
  const raw = {
    fontWeight: count(/font-weight:\s*\d/g),
    lineHeight: count(/line-height:\s*[\d.]*[1-9]/g),
    time: count(/(?:transition|animation)[a-z-]*:[^;}]*?\b[\d.]*[1-9]\d*m?s\b/g),
  };
  for (const key of Object.keys(raw) as (keyof typeof raw)[]) {
    assert.ok(raw[key] <= RAW_VALUE_LIMITS[key], `${key}: ${raw[key]} raw values, the limit is ${RAW_VALUE_LIMITS[key]}. Use a token from styles/tokens/primitives.css.`);
  }
});

test('menus take their surface from .sb-menu, and every menu in the UI has that class', () => {
  const uiDir = fileURLToPath(new URL('../src/ui/', import.meta.url));
  const missing: string[] = [];
  for (const name of readdirSync(uiDir)) {
    const source = readFileSync(join(uiDir, name), 'utf8');
    const names = [...source.matchAll(/(?:class="|className = ')([^"'$]*)/g)].map((m) => m[1]);
    for (const cls of names) {
      if (/(^| )sb-[a-z-]*(-menu|-dropdown)( |$)/.test(cls) && !/(^| )sb-(menu|actionbar-menu)( |$)/.test(cls)) missing.push(`${name}: ${cls}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('popups take their surface from the shared list in components.css', () => {
  const shared = stripComments(readFileSync(join(STYLES_DIR, 'components.css'), 'utf8')).match(
    /((?:\.sb-[a-z-]+,\s*)+\.sb-[a-z-]+)\s*\{[^}]*var\(--sb-popover-border\)[^}]*var\(--sb-pop-shadow\)/
  );
  assert.ok(shared, 'Expected the shared popup surface rule');
  const popups = new Set(shared[1].split(',').map((s) => s.trim()));
  for (const cls of ['.sb-menu', '.sb-dialog', '.sb-link-modal', '.sb-review-tray']) assert.ok(popups.has(cls), cls);

  const own: string[] = [];
  for (const file of listCssFiles(STYLES_DIR)) {
    if (file.endsWith('components.css')) continue;
    for (const [, selector, body] of stripComments(readFileSync(file, 'utf8')).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selector.split(',').some((s) => popups.has(s.trim()))) continue;
      if (/CanvasText/.test(body)) continue; // Forced-colors mode sets its own borders.
      if (/(^|[\s;])(box-shadow|border|border-radius)\s*:/.test(body)) own.push(selector.trim());
    }
  }
  assert.deepEqual(own, []);
});

test('every dialog button is primary or secondary', () => {
  const uiDir = fileURLToPath(new URL('../src/ui/', import.meta.url));
  const plain = readdirSync(uiDir).filter((name) => /'sb-dialog-btn(?! is-(primary|secondary))[^']*'/.test(readFileSync(join(uiDir, name), 'utf8')));
  assert.deepEqual(plain, []);
});

test('Markdown viewer uses compact horizontal side padding tokens and unified block gutter width', () => {
  const layoutCss = readFileSync(join(STYLES_DIR, 'tokens/layout.css'), 'utf8');
  const specCss = readAppCss();

  assert.match(layoutCss, /--sb-gutter-width:\s*20px;/);
  assert.match(layoutCss, /--sb-doc-pad-right:\s*36px;/);
  assert.match(layoutCss, /--sb-doc-pad-left:\s*21px;/);
  assert.match(layoutCss, /\.sb-root\.sb-review-mode\s*\{[\s\S]*--sb-doc-pad-left:\s*14px;/);
  assert.match(specCss, /\.sb-doc\s*\{[\s\S]*padding:\s*var\(--sb-doc-pad-top\)\s+var\(--sb-doc-pad-right\)\s+var\(--sb-doc-pad-bottom\)\s+var\(--sb-doc-pad-left\);/);
  assert.match(specCss, /\.sb-block-gutter\s*\{[\s\S]*left:\s*calc\(-1 \* var\(--sb-gutter-width\)\);[\s\S]*width:\s*var\(--sb-gutter-width\);/);
});

test('applyRootTheme propagates theme, theme-source, contrast, and font attributes to root and <html>', () => {
  const makeAttrs = () => ({
    map: {} as Record<string, string>,
    setAttribute(k: string, v: string) {
      this.map[k] = v;
    },
  });
  const html = makeAttrs();
  const bodyClasses = new Set<string>(['vscode-high-contrast']);
  const root = {
    ...makeAttrs(),
    ownerDocument: {
      documentElement: html,
      body: { classList: { contains: (c: string) => bodyClasses.has(c) } },
    },
  };

  applyRootTheme(root as unknown as HTMLElement, { fontSize: 'large', theme: 'auto' }, 'dark');
  assert.equal(root.map['data-theme'], 'dark');
  assert.equal(html.map['data-theme'], 'dark');
  assert.equal(root.map['data-theme-source'], 'auto');
  assert.equal(html.map['data-theme-source'], 'auto');
  assert.equal(root.map['data-contrast'], 'high');
  assert.equal(html.map['data-contrast'], 'high');
  assert.equal(html.map['data-font-size'], 'large');

  // Explicit user override drops IDE high-contrast mode and updates both targets
  applyRootTheme(root as unknown as HTMLElement, { fontSize: 'medium', theme: 'light', ideContrast: 'high' }, 'dark');
  assert.equal(root.map['data-theme'], 'light');
  assert.equal(html.map['data-theme'], 'light');
  assert.equal(root.map['data-theme-source'], 'user');
  assert.equal(html.map['data-theme-source'], 'user');
  assert.equal(root.map['data-contrast'], 'standard');
  assert.equal(html.map['data-contrast'], 'standard');
  assert.equal(resolveEffectiveContrast({ theme: 'auto', ideContrast: 'high' }), 'high');
});

test('semantic.css includes High Contrast and Forced Colors accessibility rules and avoids --sb-surface-fg cycles', () => {
  const semanticCss = readFileSync(join(STYLES_DIR, 'tokens/semantic.css'), 'utf8');
  assert.match(semanticCss, /:root\[data-contrast="high"\]/);
  assert.match(semanticCss, /body\.vscode-high-contrast/);
  assert.match(semanticCss, /@media\s*\(forced-colors:\s*active\)/);
  assert.doesNotMatch(semanticCss, /--sb-surface-fg:[^;]*var\(--sb-fg\)/);
});

test('primitives.css and fonts.css default --sb-font-mono to OpenMono and decouple data-code-font options', () => {
  const primitivesCss = readFileSync(join(STYLES_DIR, 'tokens/primitives.css'), 'utf8');
  const fontsCss = readFileSync(join(STYLES_DIR, 'fonts.css'), 'utf8');

  assert.match(fontsCss, /font-family:\s*'OpenMono'/);
  assert.match(fontsCss, /font-family:\s*'Geist Variable'/);
  assert.match(primitivesCss, /:root\[data-font="geist"\][\s\S]*--sb-font-ui:\s*"Geist Variable",/);
  assert.match(primitivesCss, /--sb-font-mono:\s*"OpenMono",/);
  assert.match(primitivesCss, /:root\[data-code-font="open-mono"\][\s\S]*--sb-font-mono:\s*"OpenMono",/);
  assert.match(primitivesCss, /:root\[data-code-font="jetbrains"\][\s\S]*--sb-font-mono:\s*"JetBrains Mono Variable",/);
  assert.match(primitivesCss, /:root\[data-code-font="vscode"\][\s\S]*--sb-font-mono:\s*var\(--sb-font-mono-vscode/);
  assert.doesNotMatch(primitivesCss, /:root\[data-font="vscode"\][^{]*\{[^}]*--sb-font-mono:/);
  assert.doesNotMatch(primitivesCss, /:root\[data-font="geist"\][^{]*\{[^}]*--sb-font-mono:/);
});

test('dark theme lifts --sb-surface-fg and --sb-fg toward #ffffff via color-mix while light theme does not', () => {
  const semanticCss = stripComments(readFileSync(join(STYLES_DIR, 'tokens/semantic.css'), 'utf8'));
  const lightBlockMatch = semanticCss.match(/:root,\s*\.sb-root\s*\{([^}]*)\}/);
  const darkBlockMatch = semanticCss.match(/:root\[data-theme="dark"\],\s*\.sb-root\[data-theme="dark"\]\s*\{([^}]*)\}/);

  assert.ok(lightBlockMatch, 'Expected light theme :root, .sb-root block in semantic.css');
  assert.ok(darkBlockMatch, 'Expected dark theme block in semantic.css');

  const lightBlock = lightBlockMatch[1];
  const darkBlock = darkBlockMatch[1];

  const lightSurfaceFg = lightBlock.match(/--sb-surface-fg:\s*([^;]+);/)?.[1];
  const lightFg = lightBlock.match(/--sb-fg:\s*([^;]+);/)?.[1];
  assert.ok(lightSurfaceFg, 'Expected --sb-surface-fg in light theme block');
  assert.ok(lightFg, 'Expected --sb-fg in light theme block');
  assert.doesNotMatch(lightSurfaceFg, /color-mix\(/);
  assert.doesNotMatch(lightFg, /color-mix\(/);

  const darkSurfaceFg = darkBlock.match(/--sb-surface-fg:\s*([^;]+);/)?.[1];
  const darkFg = darkBlock.match(/--sb-fg:\s*([^;]+);/)?.[1];
  assert.ok(darkSurfaceFg, 'Expected --sb-surface-fg in dark theme block');
  assert.ok(darkFg, 'Expected --sb-fg in dark theme block');
  assert.match(darkSurfaceFg, /^color-mix\(in oklab,[\s\S]*#ffffff\)$/);
  assert.match(darkFg, /^color-mix\(in oklab,[\s\S]*#ffffff\)$/);
  assert.doesNotMatch(darkSurfaceFg, /var\(--sb-fg\)/);
});
