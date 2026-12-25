// Checks that keep the code easy to change. Run: npm run check
// Known exceptions are in guardrails.json. A limit there may go down, never up.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAst } from 'vite';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BASELINE = path.join(ROOT, 'scripts/guardrails.json');
export const MAX_FILE_LINES = 800;
export const MAX_FUNCTION_LINES = 150;

const isSource = (file) => /^packages\/[^/]+\/src\/.*\.(ts|css)$/.test(file) && !file.endsWith('.d.ts') && !file.includes('/ultimateDiagram/types/');
const packageOf = (file) => file.split('/')[1];

export const countLines = (text) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

function lineFinder(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid;
    }
    return low + 1;
  };
}

/** Functions with their own lines (without the functions inside them), top-level names, imports, and code in strings. */
export function readCode(text) {
  const ast = parseAst(text, { lang: 'ts' });
  const lineOf = lineFinder(text);
  const functions = [];
  const scripts = [];
  const lines = (node) => lineOf(node.end) - lineOf(node.start) + 1;

  /** Returns the number of lines that the outermost functions in `node` take. */
  function visit(node, name) {
    if (Array.isArray(node)) return node.reduce((sum, child) => sum + visit(child, name), 0);
    if (!node || typeof node !== 'object') return 0;
    let nested = 0;
    for (const [key, child] of Object.entries(node)) {
      if (!child || typeof child !== 'object') continue;
      nested += visit(child, key === 'init' ? node.id?.name : key === 'value' ? node.key?.name : undefined);
    }
    if (node.type === 'TemplateLiteral' && node.quasis.some((q) => /<script[\s>][\s\S]*(=>|function\b)/.test(q.value.raw))) scripts.push(lineOf(node.start));
    if (!/^(Function|ArrowFunction)/.test(node.type ?? '') || !node.body) return nested;
    const all = lines(node);
    functions.push({ name: node.id?.name ?? name ?? '(anonymous)', line: lineOf(node.start), own: all - nested });
    return all > 1 ? all : 0;
  }
  visit(ast.body);

  const topLevel = [];
  const imports = [];
  for (const node of ast.body) {
    const declared = node.declaration ?? node;
    if (declared.type === 'FunctionDeclaration') topLevel.push(declared.id.name);
    if (node.source && typeof node.source.value === 'string') imports.push(node.source.value);
  }
  return { functions, topLevel, imports, scripts };
}

/** Why `file` may not import `target`, or null. */
export function importProblem(file, target) {
  const from = packageOf(file);
  const to = target.startsWith('.') ? packageOf(path.posix.normalize(path.posix.join(path.posix.dirname(file), target))) : null;
  const isHostApi = target === 'vscode' || target.startsWith('node:') || /^(fs|path|os|child_process)(\/|$)/.test(target);
  if (from === 'shared' && ((to && to !== 'shared') || isHostApi)) return 'packages/shared may use only itself';
  if (from === 'ui-core' && ((to && !['ui-core', 'shared'].includes(to)) || isHostApi)) return 'packages/ui-core does not know its host: use StorageAdapter';
  if (from === 'ide-ext' && to === 'ui-core' && !file.startsWith('packages/ide-ext/src/webview/pages/')) return 'the extension host has no DOM: put the code in packages/shared';
  return null;
}

/** An overlay with its own keys and outside clicks. */
export const isHandmadeOverlay = (text) =>
  /['"]Escape['"]/.test(text) && /\b(doc|document|ownerDocument|win|window|view)\??\.addEventListener\('(pointerdown|mousedown)'/.test(text);

const SHORT_PATHS = { core: 'packages/ui-core/src', ext: 'packages/ide-ext/src', shared: 'packages/shared/src', web: 'packages/web/src' };

/** Files and folders that a guide names but that are not in the repository. */
export function missingPaths(guide, files) {
  const known = new Set(files);
  for (const file of files) for (let dir = path.posix.dirname(file); dir !== '.'; dir = path.posix.dirname(dir)) known.add(dir);
  const names = new Set(files.map((file) => path.posix.basename(file)));
  const missing = [];
  for (const [, raw] of guide.matchAll(/`([^`\s*<>()]+)`/g)) {
    const [head, ...rest] = raw.replace(/\/$/, '').split('/');
    if (rest.length === 0) {
      if (/^[\w-]+\.(ts|mjs|css)$/.test(raw) && !names.has(raw)) missing.push(raw);
    } else if (SHORT_PATHS[head] || ['packages', 'scripts', 'docs', 'e2e'].includes(head)) {
      const full = [SHORT_PATHS[head] ?? head, ...rest].join('/');
      if (!known.has(full)) missing.push(raw);
    }
  }
  return [...new Set(missing)];
}

export const isFinishedPlan = (text) => /^\W*status\W*implemented\b/im.test(text.slice(0, 2000));

/** Build output is not in Git, but a guide may name it. */
function isIgnored(name) {
  try {
    execFileSync('git', ['check-ignore', '-q', name], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function measure() {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter((file) => file && fs.existsSync(path.join(ROOT, file)));
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const found = { files: {}, functions: {}, repeatedNames: {}, overlays: {}, scriptsInStrings: {} };
  const errors = [];
  const declaredIn = new Map();

  for (const file of files.filter(isSource)) {
    const text = read(file);
    const total = countLines(text);
    if (total > MAX_FILE_LINES) found.files[file] = total;
    if (!file.endsWith('.ts')) continue;

    const code = readCode(text);
    for (const fn of code.functions) {
      const key = `${file}#${fn.name}`;
      if (fn.own > MAX_FUNCTION_LINES) found.functions[key] = Math.max(fn.own, found.functions[key] ?? 0);
    }
    for (const name of new Set(code.topLevel)) declaredIn.set(name, [...(declaredIn.get(name) ?? []), file]);
    for (const target of code.imports) {
      const problem = importProblem(file, target);
      if (problem) errors.push(`${file} imports ${target}: ${problem}.`);
    }
    if (packageOf(file) === 'ide-ext' && code.scripts.length) found.scriptsInStrings[file] = code.scripts.length;
    if (file.startsWith('packages/ui-core/src/ui/') && !/\/(popup|dialogShell)\.ts$/.test(file) && isHandmadeOverlay(text)) found.overlays[file] = 1;
    if (/['"`][^'"`]*\bsb-dialog-backdrop\b/.test(text) && !file.endsWith('/dialogShell.ts')) errors.push(`${file} builds its own dialog: use createDialog (core/ui/dialogShell.ts).`);
  }
  for (const [name, where] of declaredIn) if (where.length > 1) found.repeatedNames[name] = where.length;

  for (const file of files) {
    if (/^(docs|test-artifacts)\/|(^|\/)CHANGELOG\.md$|^project-summary\.md$|^scripts\/guardrails|^AGENTS\.md$/.test(file) || !/\.(ts|mjs|json|html|md|css)$/.test(file)) continue;
    if (/\b(BA|Ultimate) Spec Browser\b/.test(read(file))) errors.push(`${file} uses an old product name: write "Ultimate Spec Explorer".`);
  }
  for (const file of files.filter((name) => /^docs\/plans\/[^/]+\.md$/.test(name))) {
    if (isFinishedPlan(read(file))) errors.push(`${file} is implemented: move it to docs/plans/archived/.`);
  }
  for (const name of missingPaths(read('AGENTS.md'), files)) {
    if (!isIgnored(name)) errors.push(`AGENTS.md names ${name}, which does not exist.`);
  }
  return { found, errors };
}

const ADVICE = {
  files: ['lines', `Put new code in a new file. A new file may have ${MAX_FILE_LINES} lines.`],
  functions: ['own lines', `Move a part into its own function. A new function may have ${MAX_FUNCTION_LINES} lines, without the functions inside it.`],
  repeatedNames: ['top-level functions with this name', 'Share the function, or give it a name that says what is different.'],
  overlays: ['overlay with its own Escape and outside click', 'Use createDialog (core/ui/dialogShell.ts) or watchPopup (core/ui/popup.ts).'],
  scriptsInStrings: ['scripts inside strings', 'Put page code in packages/ide-ext/src/webview/pages/, where the compiler checks it.'],
};

/** What is above its limit. A thing without a limit in the baseline is new, so it fails. */
export function compare(found, baseline) {
  const errors = [];
  for (const [group, [unit, advice]] of Object.entries(ADVICE)) {
    for (const [key, value] of Object.entries(found[group] ?? {})) {
      const limit = baseline[group]?.[key];
      if (limit === undefined || value > limit) errors.push(`${key}: ${value} ${unit}${limit === undefined ? '' : `, the limit is ${limit}`}. ${advice}`);
    }
  }
  return errors;
}

/** Room for a few lines of wiring, so that a small fix in a large file does not fail. */
const roundUp = { files: (n) => Math.ceil((n + 1) / 100) * 100, functions: (n) => Math.ceil((n + 1) / 25) * 25 };

/** Limits that match the code of today, but never above the old ones. */
export function lowerLimits(found, old) {
  const next = {};
  for (const group of Object.keys(ADVICE)) {
    next[group] = {};
    for (const key of Object.keys(found[group] ?? {}).sort()) {
      const wanted = (roundUp[group] ?? ((n) => n))(found[group][key]);
      const limit = old ? old[group]?.[key] : Infinity;
      if (limit !== undefined) next[group][key] = Math.min(wanted, limit);
    }
  }
  return next;
}

function main() {
  const { found, errors } = measure();
  const old = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : null;
  if (process.argv.includes('--update')) fs.writeFileSync(BASELINE, `${JSON.stringify(lowerLimits(found, old), null, 2)}\n`);
  const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  const problems = [...errors, ...compare(found, baseline)];
  if (problems.length) {
    console.error(`[guardrails] ${problems.length} problem(s):\n${problems.map((line) => `  - ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log('[guardrails] OK');
  if (JSON.stringify(lowerLimits(found, baseline)) !== JSON.stringify(baseline)) {
    console.log('[guardrails] Some code got smaller. Keep it that way: npm run check -- --update');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
