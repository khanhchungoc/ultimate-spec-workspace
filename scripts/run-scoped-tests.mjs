import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const E2E_ALL = '__ALL__';

const UI_CORE_TAG_RULES = [
  { pattern: /^packages\/ui-core\/src\/ui\/bookmarksPane\.ts$|^packages\/ui-core\/src\/bookmarks\.ts$/, tags: ['@bookmarks'] },
  { pattern: /^packages\/ui-core\/src\/ui\/(addressBar|findReplace)\.ts$|^packages\/ui-core\/src\/search\.ts$/, tags: ['@search'] },
  {
    pattern: /^packages\/ui-core\/src\/ui\/(fileBrowser|fileBrowserView|homePage|fileManage|treeNames|treeScroll)\.ts$/,
    tags: ['@sidebar'],
  },
  { pattern: /^packages\/ui-core\/src\/ui\/(tableEditor|tableSpotlight|tableSelection)\.ts$|^packages\/ui-core\/src\/markdown\/table/, tags: ['@tables'] },
  { pattern: /^packages\/ui-core\/src\/ui\/(commentsPanel|reviewTray|snipCapture)\.ts$|^packages\/ui-core\/src\/markdown\/(comments|reviewNotes)\.ts$/, tags: ['@comments'] },
  { pattern: /^packages\/ui-core\/src\/styles\//, tags: ['@layout'] },
  {
    pattern: /^packages\/ui-core\/src\/(ui\/app|index|fileBrowserEntry|adapter)\.ts$|^packages\/ui-core\/src\/(diagrams|markdown|previews|diff)\//,
    tags: ['@viewer'],
  },
];

export function planScopedTests(changedFiles, { all = false } = {}) {
  if (all) {
    return {
      unitWorkspaces: ['packages/shared', 'packages/ui-core', 'packages/ide-ext', 'packages/web'],
      e2eGrep: E2E_ALL,
      webE2e: true,
      reason: 'Full suite requested (--all).',
    };
  }

  const normalized = changedFiles
    .map((file) => file.replace(/\\/g, '/').trim())
    .filter(Boolean);

  if (normalized.length === 0) {
    return { unitWorkspaces: [], e2eGrep: null, webE2e: false, reason: 'No changed files detected.' };
  }

  const unitWorkspaces = new Set();
  const e2eTags = new Set();
  let runAllE2e = false;
  let webE2e = false;

  for (const file of normalized) {
    if (file === 'package.json' || file === 'package-lock.json') {
      unitWorkspaces.add('packages/shared');
      unitWorkspaces.add('packages/ui-core');
      unitWorkspaces.add('packages/ide-ext');
      unitWorkspaces.add('packages/web');
      runAllE2e = true;
      continue;
    }

    if (file.startsWith('e2e/') || file.startsWith('scripts/demo-video/')) {
      runAllE2e = true;
      continue;
    }

    // Both the page and the hosts use this code.
    if (file.startsWith('packages/shared/')) {
      unitWorkspaces.add('packages/shared');
      if (file.startsWith('packages/shared/test/')) continue;
      unitWorkspaces.add('packages/ui-core');
      unitWorkspaces.add('packages/ide-ext');
      unitWorkspaces.add('packages/web');
      runAllE2e = true;
      continue;
    }

    if (file.startsWith('packages/ide-ext/')) {
      unitWorkspaces.add('packages/ide-ext');
      continue;
    }

    if (file.startsWith('packages/web/')) {
      unitWorkspaces.add('packages/web');
      webE2e = true;
      continue;
    }

    if (file.startsWith('packages/ui-core/')) {
      unitWorkspaces.add('packages/ui-core');
      if (file.startsWith('packages/ui-core/test/')) {
        continue;
      }
      // web imports this source and ide-ext uses its types and test helpers.
      if (file === 'packages/ui-core/package.json' || file.startsWith('packages/ui-core/src/')) {
        unitWorkspaces.add('packages/web');
        unitWorkspaces.add('packages/ide-ext');
      }
      if (file === 'packages/ui-core/package.json') {
        runAllE2e = true;
      }
      let matched = false;
      for (const rule of UI_CORE_TAG_RULES) {
        if (rule.pattern.test(file)) {
          rule.tags.forEach((t) => e2eTags.add(t));
          matched = true;
        }
      }
      if (!matched && file.startsWith('packages/ui-core/src/')) {
        runAllE2e = true;
      }
    }
  }

  let e2eGrep = null;
  if (runAllE2e) {
    e2eGrep = E2E_ALL;
  } else if (e2eTags.size > 0) {
    e2eGrep = [...e2eTags].sort().join('|');
  }

  return {
    unitWorkspaces: [...unitWorkspaces],
    e2eGrep,
    webE2e: webE2e || runAllE2e,
    reason: `Matched ${normalized.length} changed file(s).`,
  };
}

function getChangedFiles(baseRef) {
  if (typeof baseRef !== 'string' || !baseRef || baseRef.startsWith('-')) {
    throw new Error(`Invalid git baseRef: ${String(baseRef)}`);
  }
  const files = new Set();
  try {
    const diff = execFileSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], {
      encoding: 'utf8',
    });
    diff.split('\n').forEach((line) => line.trim() && files.add(line.trim()));
  } catch {
    // Fallback if baseRef is not reachable (e.g., shallow clone without merge-base)
  }

  const workingTree = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
  for (const line of workingTree.split('\n')) {
    if (!line.trim()) continue;
    const entry = line.slice(3).trim();
    const renamed = entry.includes(' -> ') ? entry.split(' -> ').pop() : entry;
    if (renamed) files.add(renamed);
  }

  return [...files];
}

// Node runs the CLIs directly: a Windows shell would read the `|` in a grep as a pipe.
function npmCli() {
  if (process.env.npm_execpath) return process.env.npm_execpath;
  const nodeDir = path.dirname(process.execPath);
  return [
    path.join(nodeDir, 'node_modules/npm/bin/npm-cli.js'), // Windows
    path.join(nodeDir, '../lib/node_modules/npm/bin/npm-cli.js'), // Linux, macOS
  ].find((candidate) => fs.existsSync(candidate));
}

export function e2eArgs(plan) {
  const runs = [];
  if (plan.e2eGrep) {
    const grep = plan.e2eGrep === E2E_ALL ? [] : ['--grep', plan.e2eGrep];
    runs.push(['test', '--config=e2e/playwright.config.ts', ...grep]);
  }
  if (plan.webE2e) runs.push(['test', '--config=e2e/web.config.ts']);
  return runs;
}

function runNode(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function main() {
  const args = process.argv.slice(2);
  let baseRef = 'origin/main';
  let dryRun = false;
  let all = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base' && args[i + 1]) {
      baseRef = args[++i];
    } else if (args[i] === '--dry-run') {
      dryRun = true;
    } else if (args[i] === '--all') {
      all = true;
    }
  }

  const changedFiles = all ? [] : getChangedFiles(baseRef);
  const plan = planScopedTests(changedFiles, { all });

  console.log(`[scoped-tests] ${plan.reason}`);
  console.log(
    `[scoped-tests] Unit workspaces: ${plan.unitWorkspaces.length ? plan.unitWorkspaces.join(', ') : 'none'}`
  );
  const e2eScope = [
    plan.e2eGrep === E2E_ALL ? 'full suite' : plan.e2eGrep,
    plan.webE2e ? 'web host' : null,
  ].filter(Boolean);
  // pr-tests.yml reads "E2E scope: none" to skip the browser install.
  console.log(`[scoped-tests] E2E scope: ${e2eScope.join(' + ') || 'none'}`);

  if (dryRun) return;

  for (const ws of plan.unitWorkspaces) {
    if (fs.existsSync(path.resolve(ws, 'package.json'))) {
      runNode([npmCli(), 'test', `--workspace=${ws}`]);
    }
  }

  const playwrightCli = () => createRequire(import.meta.url).resolve('@playwright/test/cli');
  for (const runArgs of e2eArgs(plan)) {
    runNode([playwrightCli(), ...runArgs]);
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  main();
}
