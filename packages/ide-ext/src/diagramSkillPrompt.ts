/** Installs the bundled Ultimate Diagram skill, and asks about it on start when the setting is on. */
import * as path from 'path';
import * as vscode from 'vscode';
import {
  ALL_SKILL_RUNTIMES,
  decideSkillPrompt,
  getUserSkillDestinations,
  installBundledSkill,
  readSkillVersion,
  SKILL_RUNTIME_LABELS,
  type SkillInstallState,
  type SkillRuntime,
} from './diagramSkillInstaller';

const SKILL_STATE_KEY = 'baSpecBrowser.ultimateDiagramSkill';

function readSkillState(context: vscode.ExtensionContext): SkillInstallState {
  const raw = context.globalState.get<SkillInstallState>(SKILL_STATE_KEY);
  return raw && typeof raw === 'object' ? { ...raw } : {};
}

function bundledSkillPath(context: vscode.ExtensionContext): string {
  return path.join(context.extensionPath, 'resources', 'ultimate-diagram');
}

export async function runDiagramSkillInstall(
  context: vscode.ExtensionContext,
  opts: { force?: boolean; targets?: SkillRuntime[] } = {}
): Promise<void> {
  const skillDir = bundledSkillPath(context);
  const bundledVersion = readSkillVersion(skillDir);
  if (!bundledVersion) {
    vscode.window.showErrorMessage(
      'Ultimate Diagram skill files are not bundled in this extension build.'
    );
    return;
  }

  let targets = opts.targets;
  if (!targets) {
    const dests = getUserSkillDestinations();
    const picked = await vscode.window.showQuickPick(
      ALL_SKILL_RUNTIMES.map((runtime) => ({
        label: SKILL_RUNTIME_LABELS[runtime],
        description: dests[runtime],
        runtime,
        picked: false,
      })),
      {
        canPickMany: true,
        title: `Install Ultimate Diagram Skill v${bundledVersion}`,
        placeHolder: 'Select AI assistant(s) to install the skill into',
      }
    );
    if (!picked || picked.length === 0) return;
    targets = picked.map((p) => p.runtime);
  }

  const result = installBundledSkill(skillDir, { force: opts.force, targets });
  const prevState = readSkillState(context);
  await context.globalState.update(SKILL_STATE_KEY, {
    ...prevState,
    installedVersion: result.bundledVersion,
    promptedVersion: result.bundledVersion,
    dismissed: false,
  } satisfies SkillInstallState);

  const changed = result.installedCount + result.updatedCount;
  const skippedSymlinks = result.outcomes
    .filter((o) => o.status === 'skipped-symlink')
    .map((o) => SKILL_RUNTIME_LABELS[o.runtime]);

  if (result.errorCount > 0 && changed === 0) {
    const firstErr = result.outcomes.find((o) => o.status === 'error')?.error ?? 'Unknown error';
    vscode.window.showErrorMessage(
      `Could not install Ultimate Diagram skill v${result.bundledVersion}: ${firstErr}`
    );
    return;
  }

  const parts: string[] = [];
  if (changed > 0) {
    const verb = result.updatedCount > 0 && result.installedCount === 0 ? 'Updated' : 'Installed';
    parts.push(`${verb} Ultimate Diagram skill v${result.bundledVersion} for ${changed} AI assistant${changed === 1 ? '' : 's'}`);
  } else {
    parts.push(`Ultimate Diagram skill v${result.bundledVersion} is already up to date`);
  }
  if (skippedSymlinks.length > 0) {
    parts.push(`kept local symlink for ${skippedSymlinks.join(', ')}`);
  }
  if (result.errorCount > 0) {
    parts.push(`${result.errorCount} runtime${result.errorCount === 1 ? '' : 's'} failed`);
  }

  vscode.window.showInformationMessage(`${parts.join(' · ')}. Ask your AI agent to use /ultimate-diagram.`);
}

export async function maybePromptDiagramSkillInstall(context: vscode.ExtensionContext): Promise<void> {
  const config = vscode.workspace.getConfiguration('baSpecBrowser');
  if (config.get<boolean>('promptDiagramSkillInstall', false) === false) return;

  const skillDir = bundledSkillPath(context);
  const bundledVersion = readSkillVersion(skillDir);
  const state = readSkillState(context);
  const decision = decideSkillPrompt(bundledVersion, state);
  if (decision.kind === 'none') return;

  if (decision.kind === 'install') {
    const choice = await vscode.window.showInformationMessage(
      `Try the Ultimate Diagram skill (v${decision.bundledVersion}) — let your AI assistant generate beautiful, editable diagrams (flowcharts, sequence, ERD, use case, C4, Gantt) right inside your specs.`,
      'Install Skill',
      'Later',
      "Don't Ask Again"
    );
    if (choice === 'Install Skill') {
      await runDiagramSkillInstall(context);
    } else if (choice === "Don't Ask Again") {
      await context.globalState.update(SKILL_STATE_KEY, {
        ...state,
        dismissed: true,
        promptedVersion: decision.bundledVersion,
      } satisfies SkillInstallState);
    } else if (choice === 'Later') {
      await context.globalState.update(SKILL_STATE_KEY, {
        ...state,
        promptedVersion: decision.bundledVersion,
      } satisfies SkillInstallState);
    }
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    `Ultimate Diagram skill v${decision.bundledVersion} is ready (you have v${decision.currentVersion}). Update across your AI assistants?`,
    'Update Skill',
    'Later',
    "Don't Ask Again"
  );
  if (choice === 'Update Skill') {
    await runDiagramSkillInstall(context);
  } else if (choice === "Don't Ask Again") {
    await context.globalState.update(SKILL_STATE_KEY, {
      ...state,
      dismissed: true,
      promptedVersion: decision.bundledVersion,
    } satisfies SkillInstallState);
  } else if (choice === 'Later') {
    await context.globalState.update(SKILL_STATE_KEY, {
      ...state,
      promptedVersion: decision.bundledVersion,
    } satisfies SkillInstallState);
  }
}
