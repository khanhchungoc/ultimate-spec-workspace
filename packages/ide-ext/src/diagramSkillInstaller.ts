import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export type SkillRuntime = 'antigravity' | 'claude' | 'copilot' | 'codex' | 'gemini' | 'kiro';

export const ALL_SKILL_RUNTIMES: readonly SkillRuntime[] = [
  'antigravity',
  'claude',
  'copilot',
  'codex',
  'gemini',
  'kiro',
];

export const SKILL_RUNTIME_LABELS: Record<SkillRuntime, string> = {
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  copilot: 'GitHub Copilot',
  codex: 'OpenAI Codex',
  gemini: 'Gemini CLI',
  kiro: 'Kiro',
};

const IGNORED_ENTRIES = new Set([
  '.git',
  'node_modules',
  '.github',
  'agent',
  '.agents',
  '.claude',
  'dev',
  'bin',
  'docs',
  'skills-lock.json',
  '__pycache__',
  '.gitignore',
  'theme.json',
]);

export interface SkillInstallState {
  installedVersion?: string;
  dismissed?: boolean;
  promptedVersion?: string;
}

export type PromptDecision =
  | { kind: 'none' }
  | { kind: 'install'; bundledVersion: string }
  | { kind: 'update'; bundledVersion: string; currentVersion: string };

export interface RuntimeInstallOutcome {
  runtime: SkillRuntime;
  dest: string;
  status: 'installed' | 'updated' | 'skipped-symlink' | 'skipped-newer' | 'skipped-current' | 'error';
  previousVersion?: string;
  error?: string;
}

export interface InstallSkillResult {
  bundledVersion: string;
  outcomes: RuntimeInstallOutcome[];
  installedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
}

const SEMVER_RE = /^\s*v?(\d+)\.(\d+)\.(\d+)/;

export function parseSemver(raw: string | null | undefined): [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const m = SEMVER_RE.exec(raw);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareSemver(a: string | null | undefined, b: string | null | undefined): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function getUserSkillDestinations(homeDir: string = os.homedir()): Record<SkillRuntime, string> {
  return {
    antigravity: path.join(homeDir, '.gemini', 'config', 'skills', 'ultimate-diagram'),
    claude: path.join(homeDir, '.claude', 'skills', 'ultimate-diagram'),
    copilot: path.join(homeDir, '.copilot', 'skills', 'ultimate-diagram'),
    codex: path.join(homeDir, '.agents', 'skills', 'ultimate-diagram'),
    gemini: path.join(homeDir, '.gemini', 'skills', 'ultimate-diagram'),
    kiro: path.join(homeDir, '.kiro', 'skills', 'ultimate-diagram'),
  };
}

export function readSkillVersion(skillDir: string): string | null {
  const pkgPath = path.join(skillDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: unknown };
      if (typeof parsed?.version === 'string' && parseSemver(parsed.version)) {
        return parsed.version.trim().replace(/^v/i, '');
      }
    } catch {
      // fall through to SKILL.md
    }
  }
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  if (fs.existsSync(skillMdPath)) {
    try {
      const text = fs.readFileSync(skillMdPath, 'utf8');
      if (text.startsWith('---')) {
        const end = text.indexOf('\n---', 3);
        const frontmatter = end > 0 ? text.slice(3, end) : text.slice(0, 500);
        const m = /^version:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+)['"]?\s*$/m.exec(frontmatter);
        if (m) return m[1];
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function lstatSafe(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch {
    return null;
  }
}

export function detectInstalledSkill(homeDir: string = os.homedir()): {
  anyInstalled: boolean;
  allCurrentOrNewer: boolean;
  allSymlinked: boolean;
  lowestInstalledVersion: string | null;
} {
  const dests = getUserSkillDestinations(homeDir);
  let installed = 0;
  let symlinks = 0;
  let lowest: string | null = null;

  for (const rt of ALL_SKILL_RUNTIMES) {
    const dest = dests[rt];
    const st = lstatSafe(dest);
    if (!st) continue;
    installed++;
    if (st.isSymbolicLink()) {
      symlinks++;
      continue;
    }
    const ver = readSkillVersion(dest);
    if (ver) {
      if (lowest === null || (compareSemver(ver, lowest) ?? 0) < 0) {
        lowest = ver;
      }
    }
  }

  return {
    anyInstalled: installed > 0,
    allCurrentOrNewer: false,
    allSymlinked: installed > 0 && symlinks === installed,
    lowestInstalledVersion: lowest,
  };
}

export function decideSkillPrompt(
  bundledVersion: string | null,
  state: SkillInstallState,
  homeDir: string = os.homedir()
): PromptDecision {
  if (!bundledVersion || !parseSemver(bundledVersion)) return { kind: 'none' };
  if (state.dismissed) return { kind: 'none' };

  const dests = getUserSkillDestinations(homeDir);
  let existingCount = 0;
  let symlinkCount = 0;
  let needsUpgradeCount = 0;
  let missingCount = 0;
  let lowestCopyVersion: string | null = null;

  for (const rt of ALL_SKILL_RUNTIMES) {
    const dest = dests[rt];
    const st = lstatSafe(dest);
    if (!st) {
      missingCount++;
      continue;
    }
    existingCount++;
    if (st.isSymbolicLink()) {
      symlinkCount++;
      continue;
    }
    const curVer = readSkillVersion(dest);
    if (curVer) {
      if (lowestCopyVersion === null || (compareSemver(curVer, lowestCopyVersion) ?? 0) < 0) {
        lowestCopyVersion = curVer;
      }
      if ((compareSemver(bundledVersion, curVer) ?? 0) > 0) {
        needsUpgradeCount++;
      }
    } else {
      needsUpgradeCount++;
    }
  }

  // Developer has symlinked all runtimes to a local clone; never nag.
  if (existingCount > 0 && symlinkCount === existingCount && missingCount === 0) {
    return { kind: 'none' };
  }

  // User already installed via extension (or manually across runtimes) and bundled version is newer.
  const hasPriorInstall = Boolean(state.installedVersion) || existingCount > 0;
  if (hasPriorInstall) {
    if (needsUpgradeCount === 0 && missingCount === 0) {
      return { kind: 'none' };
    }
    // If user already has symlinks for their runtimes and never installed via extension, skip nagging.
    if (!state.installedVersion && symlinkCount > 0 && needsUpgradeCount === 0) {
      return { kind: 'none' };
    }
    // Only prompt once per bundled version unless the user triggers the command manually.
    if (state.promptedVersion === bundledVersion) {
      return { kind: 'none' };
    }
    const currentVersion = lowestCopyVersion || state.installedVersion || 'older';
    if (needsUpgradeCount > 0) {
      return { kind: 'update', bundledVersion, currentVersion };
    }
    // Some runtimes missing (e.g. a new runtime was added or user only had a partial manual install).
    if (state.installedVersion && (compareSemver(bundledVersion, state.installedVersion) ?? 0) > 0) {
      return { kind: 'update', bundledVersion, currentVersion: state.installedVersion };
    }
    return { kind: 'none' };
  }

  // Fresh user: prompt once per bundled version (unless dismissed).
  if (state.promptedVersion === bundledVersion) {
    return { kind: 'none' };
  }
  return { kind: 'install', bundledVersion };
}

function copySkillTree(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (IGNORED_ENTRIES.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copySkillTree(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export interface InstallSkillOptions {
  homeDir?: string;
  force?: boolean;
  runtimes?: readonly SkillRuntime[];
}

export function installBundledSkill(
  bundledSkillDir: string,
  options: InstallSkillOptions = {}
): InstallSkillResult {
  const bundledVersion = readSkillVersion(bundledSkillDir);
  if (!bundledVersion) {
    throw new Error(`Bundled ultimate-diagram skill is missing or invalid at ${bundledSkillDir}`);
  }

  const homeDir = options.homeDir ?? os.homedir();
  const force = options.force ?? false;
  const runtimes = options.runtimes ?? ALL_SKILL_RUNTIMES;
  const dests = getUserSkillDestinations(homeDir);
  const outcomes: RuntimeInstallOutcome[] = [];

  for (const runtime of runtimes) {
    const dest = dests[runtime];
    try {
      const existingStat = lstatSafe(dest);
      if (existingStat?.isSymbolicLink()) {
        outcomes.push({ runtime, dest, status: 'skipped-symlink' });
        continue;
      }

      let previousVersion: string | undefined;
      let savedTheme: Buffer | null = null;
      if (existingStat) {
        previousVersion = readSkillVersion(dest) ?? undefined;
        if (!force && previousVersion) {
          const cmp = compareSemver(bundledVersion, previousVersion);
          if (cmp !== null && cmp < 0) {
            outcomes.push({ runtime, dest, status: 'skipped-newer', previousVersion });
            continue;
          }
          if (cmp === 0) {
            outcomes.push({ runtime, dest, status: 'skipped-current', previousVersion });
            continue;
          }
        }
        const themePath = path.join(dest, 'theme.json');
        const themeStat = lstatSafe(themePath);
        if (themeStat?.isFile()) {
          savedTheme = fs.readFileSync(themePath);
        }
        fs.rmSync(dest, { recursive: true, force: true });
      }

      copySkillTree(bundledSkillDir, dest);
      if (savedTheme !== null) {
        fs.writeFileSync(path.join(dest, 'theme.json'), savedTheme);
      }

      outcomes.push({
        runtime,
        dest,
        status: existingStat ? 'updated' : 'installed',
        previousVersion,
      });
    } catch (err) {
      outcomes.push({
        runtime,
        dest,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    bundledVersion,
    outcomes,
    installedCount: outcomes.filter((o) => o.status === 'installed').length,
    updatedCount: outcomes.filter((o) => o.status === 'updated').length,
    skippedCount: outcomes.filter((o) => o.status.startsWith('skipped-')).length,
    errorCount: outcomes.filter((o) => o.status === 'error').length,
  };
}
