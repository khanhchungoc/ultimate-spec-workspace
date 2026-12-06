import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ALL_SKILL_RUNTIMES,
  compareSemver,
  decideSkillPrompt,
  getUserSkillDestinations,
  installBundledSkill,
  readSkillVersion,
} from '../src/diagramSkillInstaller.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeBundle(dir: string, version: string): void {
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets', 'shell'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'ultimate-diagram', version }) + '\n');
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ultimate-diagram\nversion: ${version}\n---\n# Skill\n`);
  fs.writeFileSync(path.join(dir, 'scripts', 'layout_engine.py'), '# engine\n');
  fs.writeFileSync(path.join(dir, 'assets', 'shell', 'shell.html'), '<html></html>\n');
  fs.writeFileSync(path.join(dir, 'bin', 'install.js'), '// cli only\n');
}

test('compareSemver orders versions accurately', () => {
  assert.equal(compareSemver('1.6.2', '1.6.2'), 0);
  assert.equal(compareSemver('1.6.3', '1.6.2'), 1);
  assert.equal(compareSemver('1.6.2', '1.7.0'), -1);
  assert.equal(compareSemver('v2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('invalid', '1.0.0'), null);
});

test('installBundledSkill copies skill to all 6 user runtimes and skips excluded dirs', () => {
  const tmp = makeTempDir('ud-skill-install-');
  try {
    const bundleDir = path.join(tmp, 'bundle');
    const homeDir = path.join(tmp, 'home');
    createFakeBundle(bundleDir, '1.6.2');

    const result = installBundledSkill(bundleDir, { homeDir });
    assert.equal(result.bundledVersion, '1.6.2');
    assert.equal(result.installedCount, ALL_SKILL_RUNTIMES.length);
    assert.equal(result.errorCount, 0);

    const dests = getUserSkillDestinations(homeDir);
    for (const rt of ALL_SKILL_RUNTIMES) {
      assert.equal(readSkillVersion(dests[rt]), '1.6.2');
      assert.equal(fs.existsSync(path.join(dests[rt], 'SKILL.md')), true);
      assert.equal(fs.existsSync(path.join(dests[rt], 'scripts', 'layout_engine.py')), true);
      assert.equal(fs.existsSync(path.join(dests[rt], 'bin')), false);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installBundledSkill preserves theme.json on upgrade and never downgrades or overwrites symlinks', () => {
  const tmp = makeTempDir('ud-skill-upgrade-');
  try {
    const bundleV1 = path.join(tmp, 'bundle-v1');
    const bundleV2 = path.join(tmp, 'bundle-v2');
    const devClone = path.join(tmp, 'dev-clone');
    const homeDir = path.join(tmp, 'home');
    createFakeBundle(bundleV1, '1.6.0');
    createFakeBundle(bundleV2, '1.7.0');
    createFakeBundle(devClone, '1.5.0');

    // Pre-install v1.6.0 everywhere
    installBundledSkill(bundleV1, { homeDir });
    const dests = getUserSkillDestinations(homeDir);

    // Customize theme.json in claude
    fs.writeFileSync(path.join(dests.claude, 'theme.json'), '{"accent":"#123456"}');

    // Make copilot a newer manual install (v2.0.0)
    fs.writeFileSync(path.join(dests.copilot, 'package.json'), JSON.stringify({ version: '2.0.0' }));

    // Make kiro a symlink to a local dev repo
    fs.rmSync(dests.kiro, { recursive: true, force: true });
    fs.symlinkSync(devClone, dests.kiro, process.platform === 'win32' ? 'junction' : 'dir');

    const res = installBundledSkill(bundleV2, { homeDir });
    const byRt = Object.fromEntries(res.outcomes.map((o) => [o.runtime, o]));

    assert.equal(byRt.claude.status, 'updated');
    assert.equal(fs.readFileSync(path.join(dests.claude, 'theme.json'), 'utf8'), '{"accent":"#123456"}');
    assert.equal(readSkillVersion(dests.claude), '1.7.0');

    assert.equal(byRt.copilot.status, 'skipped-newer');
    assert.equal(readSkillVersion(dests.copilot), '2.0.0');

    assert.equal(byRt.kiro.status, 'skipped-symlink');
    assert.equal(fs.lstatSync(dests.kiro).isSymbolicLink(), true);
    assert.equal(readSkillVersion(devClone), '1.5.0');

    // Second run at same version skips as already current
    const resAgain = installBundledSkill(bundleV2, { homeDir });
    const byRtAgain = Object.fromEntries(resAgain.outcomes.map((o) => [o.runtime, o]));
    assert.equal(byRtAgain.claude.status, 'skipped-current');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('decideSkillPrompt handles fresh install, updates, dismissals, and symlinked dev setups', () => {
  const tmp = makeTempDir('ud-skill-prompt-');
  try {
    const homeDir = path.join(tmp, 'home');
    const bundleV1 = path.join(tmp, 'bundle-v1');
    const bundleV2 = path.join(tmp, 'bundle-v2');
    createFakeBundle(bundleV1, '1.6.0');
    createFakeBundle(bundleV2, '1.7.0');

    // Fresh user: prompt to install
    assert.deepEqual(decideSkillPrompt('1.6.0', {}, homeDir), {
      kind: 'install',
      bundledVersion: '1.6.0',
    });

    // User dismissed permanently: stay silent even on newer version
    assert.deepEqual(decideSkillPrompt('1.7.0', { dismissed: true }, homeDir), { kind: 'none' });

    // User already prompted for 1.6.0 ("Later"): stay silent for 1.6.0, re-prompt on 1.7.0
    assert.deepEqual(decideSkillPrompt('1.6.0', { promptedVersion: '1.6.0' }, homeDir), { kind: 'none' });
    assert.deepEqual(decideSkillPrompt('1.7.0', { promptedVersion: '1.6.0' }, homeDir), {
      kind: 'install',
      bundledVersion: '1.7.0',
    });

    // After installing v1.6.0: silent for 1.6.0, prompt update for 1.7.0
    installBundledSkill(bundleV1, { homeDir });
    assert.deepEqual(decideSkillPrompt('1.6.0', { installedVersion: '1.6.0' }, homeDir), { kind: 'none' });
    assert.deepEqual(decideSkillPrompt('1.7.0', { installedVersion: '1.6.0' }, homeDir), {
      kind: 'update',
      bundledVersion: '1.7.0',
      currentVersion: '1.6.0',
    });

    // Developer with symlinks everywhere: never prompt
    const devHome = path.join(tmp, 'dev-home');
    const devDests = getUserSkillDestinations(devHome);
    for (const rt of ALL_SKILL_RUNTIMES) {
      fs.mkdirSync(path.dirname(devDests[rt]), { recursive: true });
      fs.symlinkSync(bundleV1, devDests[rt], process.platform === 'win32' ? 'junction' : 'dir');
    }
    assert.deepEqual(decideSkillPrompt('1.7.0', {}, devHome), { kind: 'none' });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('decideSkillPrompt fast-path skips runtime directory probing when promptedVersion matches bundledVersion', async () => {
  const { syncBuiltinESMExports } = await import('node:module');
  const fsMod = (await import('node:fs')).default;
  const originalLstatSync = fsMod.lstatSync;
  let lstatCalls = 0;

  fsMod.lstatSync = ((...args: Parameters<typeof fs.lstatSync>) => {
    lstatCalls++;
    return originalLstatSync(...args);
  }) as typeof fs.lstatSync;
  syncBuiltinESMExports();

  try {
    const decision = decideSkillPrompt('1.7.0', { promptedVersion: '1.7.0' }, '/nonexistent-home');
    assert.deepEqual(decision, { kind: 'none' });
    assert.equal(lstatCalls, 0);

    // Sanity check: when promptedVersion differs, runtime directories ARE probed
    decideSkillPrompt('1.7.0', { promptedVersion: '1.6.0' }, '/nonexistent-home');
    assert.equal(lstatCalls, ALL_SKILL_RUNTIMES.length);
  } finally {
    fsMod.lstatSync = originalLstatSync;
    syncBuiltinESMExports();
  }
});

test('installBundledSkill respects explicit targets filter and leaves unselected runtimes untouched', () => {
  const tmp = makeTempDir('ud-skill-targets-');
  try {
    const bundleDir = path.join(tmp, 'bundle');
    const homeDir = path.join(tmp, 'home');
    createFakeBundle(bundleDir, '1.8.0');

    const emptyRes = installBundledSkill(bundleDir, { homeDir, targets: [] });
    assert.equal(emptyRes.installedCount, 0);
    assert.equal(emptyRes.outcomes.length, 0);

    const res = installBundledSkill(bundleDir, { homeDir, targets: ['claude', 'copilot'] });
    assert.equal(res.installedCount, 2);
    assert.deepEqual(
      res.outcomes.map((o) => o.runtime),
      ['claude', 'copilot']
    );

    const dests = getUserSkillDestinations(homeDir);
    assert.equal(fs.existsSync(dests.claude), true);
    assert.equal(fs.existsSync(dests.copilot), true);
    assert.equal(fs.existsSync(dests.antigravity), false);
    assert.equal(fs.existsSync(dests.codex), false);
    assert.equal(fs.existsSync(dests.gemini), false);
    assert.equal(fs.existsSync(dests.kiro), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
