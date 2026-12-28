import type * as vscode from 'vscode';
import type {
  RemoteCliAction,
  RemoteCliActionResult,
  RemoteTrackerPlatform,
} from '../../shared/src/remoteComments.ts';
import type { CliExecFn, CliExecResult, RemoteCommentsCli } from './remoteCommentsCli.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const ADO_INSTALL_DOC_URL = 'https://learn.microsoft.com/en-us/cli/azure/install-azure-cli';
export const JIRA_INSTALL_DOC_URL = 'https://developer.atlassian.com/cloud/twg-cli/getting-started/installation/';

export interface TerminalLike {
  show(preserveFocus?: boolean): void;
  sendText(text: string, shouldExecute?: boolean): void;
}

export interface TerminalWindowApi {
  createTerminal(options: vscode.TerminalOptions): TerminalLike;
}

export interface RemoteCommentsTerminalDeps {
  cli: Pick<RemoteCommentsCli, 'logout'>;
  window?: TerminalWindowApi;
  vscode?: { window: TerminalWindowApi };
  exec?: CliExecFn;
  platform?: NodeJS.Platform;
  isRoot?: () => boolean;
}

export interface RemoteCommentsTerminal {
  runAction(platform: RemoteTrackerPlatform, action: RemoteCliAction): Promise<RemoteCliActionResult>;
}

interface TerminalCommandSpec {
  terminalName: string;
  command: string;
  shellPath?: string;
  startedMessage: string;
  installDocUrl?: string;
}

interface ToolProbeResult {
  available: boolean;
  blockedByPermission: boolean;
}

function defaultTerminalProbeExec(): CliExecFn {
  return async (command, args, options) => {
    try {
      const { stdout, stderr } = await execFileAsync(command, [...args], {
        windowsHide: true,
        timeout: options?.timeoutMs ?? 5_000,
        maxBuffer: options?.maxBuffer ?? 1024 * 1024,
        encoding: 'utf8',
      });
      return { code: 0, stdout, stderr };
    } catch (err) {
      const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
      return {
        code: typeof e?.code === 'number' ? e.code : 1,
        stdout: typeof e?.stdout === 'string' ? e.stdout : '',
        stderr: typeof e?.stderr === 'string' && e.stderr ? e.stderr : (e?.message ?? ''),
        ...(typeof e?.code === 'string' ? { errnoCode: e.code } : {}),
      };
    }
  };
}

async function checkToolAvailable(exec: CliExecFn, command: string): Promise<ToolProbeResult> {
  let res: CliExecResult;
  try {
    res = await exec(command, ['--version'], { timeoutMs: 5_000 });
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const errno = typeof e?.code === 'string' ? e.code : undefined;
    const msg = typeof e?.message === 'string' ? e.message : '';
    const blocked = errno === 'EACCES' || errno === 'EPERM' || /permission|policy|blocked|denied/i.test(msg);
    return { available: false, blockedByPermission: blocked };
  }

  if (res.code === 0) return { available: true, blockedByPermission: false };
  const combined = `${res.stderr}\n${res.stdout}`;
  const blocked =
    res.errnoCode === 'EACCES' ||
    res.errnoCode === 'EPERM' ||
    /permission|policy|blocked|denied|sudoers/i.test(combined);
  return { available: false, blockedByPermission: blocked };
}

async function resolveVsCodeTerminalFactory(deps: RemoteCommentsTerminalDeps): Promise<TerminalWindowApi> {
  if (deps.window) return deps.window;
  if (deps.vscode?.window) return deps.vscode.window;
  const mod = await import('vscode');
  return mod.window;
}

async function resolveInstallCommandSpec(
  targetPlatform: RemoteTrackerPlatform,
  osPlatform: NodeJS.Platform,
  exec: CliExecFn,
  isRoot: () => boolean
): Promise<{ ok: true; spec: TerminalCommandSpec } | { ok: false; result: RemoteCliActionResult }> {
  if (targetPlatform === 'jira') {
    if (osPlatform === 'win32') {
      return {
        ok: true,
        spec: {
          terminalName: 'Install Atlassian CLI (twg)',
          command: 'irm https://teamwork-graph.atlassian.com/cli/install.ps1 | iex',
          shellPath: 'powershell.exe',
          startedMessage: 'Started Atlassian CLI (twg) installation in the terminal.',
          installDocUrl: JIRA_INSTALL_DOC_URL,
        },
      };
    }

    const curlProbe = await checkToolAvailable(exec, 'curl');
    if (!curlProbe.available) {
      return {
        ok: false,
        result: {
          ok: false,
          blocked: true,
          message: curlProbe.blockedByPermission
            ? 'curl is blocked by permissions or policy. Follow the official Atlassian CLI guide.'
            : 'curl is required to install Atlassian CLI (twg). Follow the official guide to install it manually.',
          installDocUrl: JIRA_INSTALL_DOC_URL,
        },
      };
    }

    return {
      ok: true,
      spec: {
        terminalName: 'Install Atlassian CLI (twg)',
        command: 'curl -fsSL --retry 2 https://teamwork-graph.atlassian.com/cli/install | bash',
        startedMessage: 'Started Atlassian CLI (twg) installation in the terminal.',
        installDocUrl: JIRA_INSTALL_DOC_URL,
      },
    };
  }

  if (osPlatform === 'darwin') {
    const brewProbe = await checkToolAvailable(exec, 'brew');
    if (!brewProbe.available) {
      return {
        ok: false,
        result: {
          ok: false,
          blocked: true,
          message: brewProbe.blockedByPermission
            ? 'Homebrew is blocked by permissions or policy. Follow the official Azure CLI guide.'
            : 'Homebrew required to install Azure CLI on macOS. Install Homebrew or follow the official guide.',
          installDocUrl: ADO_INSTALL_DOC_URL,
        },
      };
    }

    return {
      ok: true,
      spec: {
        terminalName: 'Install Azure CLI (az)',
        command: 'brew install azure-cli',
        startedMessage: 'Started Azure CLI installation in the terminal via Homebrew.',
        installDocUrl: ADO_INSTALL_DOC_URL,
      },
    };
  }

  if (osPlatform === 'win32') {
    const wingetProbe = await checkToolAvailable(exec, 'winget');
    if (!wingetProbe.available) {
      return {
        ok: false,
        result: {
          ok: false,
          blocked: true,
          message: wingetProbe.blockedByPermission
            ? 'winget is blocked by permissions or organization policy. Follow the official Azure CLI guide.'
            : 'winget is required to install Azure CLI on Windows. Follow the official guide to install it manually.',
          installDocUrl: ADO_INSTALL_DOC_URL,
        },
      };
    }

    return {
      ok: true,
      spec: {
        terminalName: 'Install Azure CLI (az)',
        command: 'winget install -e --id Microsoft.AzureCLI',
        startedMessage: 'Started Azure CLI installation in the terminal via winget.',
        installDocUrl: ADO_INSTALL_DOC_URL,
      },
    };
  }

  const curlProbe = await checkToolAvailable(exec, 'curl');
  if (!curlProbe.available) {
    return {
      ok: false,
      result: {
        ok: false,
        blocked: true,
        message: curlProbe.blockedByPermission
          ? 'curl is blocked by permissions or policy. Follow the official Azure CLI guide.'
          : 'curl is required to install Azure CLI on Linux. Follow the official guide to install it manually.',
        installDocUrl: ADO_INSTALL_DOC_URL,
      },
    };
  }

  if (!isRoot()) {
    const sudoProbe = await checkToolAvailable(exec, 'sudo');
    if (!sudoProbe.available) {
      return {
        ok: false,
        result: {
          ok: false,
          blocked: true,
          message: 'Admin rights (sudo) are required to install Azure CLI on Linux. Follow the official guide.',
          installDocUrl: ADO_INSTALL_DOC_URL,
        },
      };
    }
  }

  return {
    ok: true,
    spec: {
      terminalName: 'Install Azure CLI (az)',
      command: 'curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash',
      startedMessage: 'Started Azure CLI installation in the terminal. Admin rights (sudo) are needed when prompted.',
      installDocUrl: ADO_INSTALL_DOC_URL,
    },
  };
}

export function createRemoteCommentsTerminal(deps: RemoteCommentsTerminalDeps): RemoteCommentsTerminal {
  const osPlatform = deps.platform ?? process.platform;
  const exec = deps.exec ?? defaultTerminalProbeExec();
  const isRoot = deps.isRoot ?? (() => (typeof process.getuid === 'function' ? process.getuid() === 0 : false));

  async function launchInTerminal(spec: TerminalCommandSpec): Promise<RemoteCliActionResult> {
    try {
      const windowApi = await resolveVsCodeTerminalFactory(deps);
      const terminal = windowApi.createTerminal({
        name: spec.terminalName,
        ...(spec.shellPath ? { shellPath: spec.shellPath } : {}),
      });
      terminal.show(false);
      terminal.sendText(spec.command, true);
      return {
        ok: true,
        openedTerminal: true,
        message: spec.startedMessage,
        ...(spec.installDocUrl ? { installDocUrl: spec.installDocUrl } : {}),
      };
    } catch {
      return {
        ok: false,
        blocked: true,
        message: 'Could not open a terminal. Check workspace trust or terminal permissions.',
        ...(spec.installDocUrl ? { installDocUrl: spec.installDocUrl } : {}),
      };
    }
  }

  return {
    async runAction(targetPlatform: RemoteTrackerPlatform, action: RemoteCliAction): Promise<RemoteCliActionResult> {
      if (action === 'logout') {
        return deps.cli.logout(targetPlatform);
      }

      if (action === 'login') {
        if (targetPlatform === 'ado') {
          return launchInTerminal({
            terminalName: 'Azure CLI Sign In',
            command: 'az login',
            startedMessage: 'Opened terminal to sign in with Azure CLI (az login).',
          });
        }
        return launchInTerminal({
          terminalName: 'Atlassian CLI Sign In',
          command: 'twg login',
          startedMessage: 'Opened terminal to sign in with Atlassian CLI (twg login).',
        });
      }

      if (action === 'install_ado_extension') {
        if (targetPlatform !== 'ado') {
          return {
            ok: false,
            message: 'The azure-devops extension applies only to Azure DevOps.',
          };
        }
        return launchInTerminal({
          terminalName: 'Install Azure DevOps Extension',
          command: 'az extension add --name azure-devops',
          startedMessage: 'Opened terminal to install the azure-devops CLI extension.',
          installDocUrl: ADO_INSTALL_DOC_URL,
        });
      }

      if (action === 'install_cli') {
        const resolved = await resolveInstallCommandSpec(targetPlatform, osPlatform, exec, isRoot);
        if (!resolved.ok) return resolved.result;
        return launchInTerminal(resolved.spec);
      }

      return {
        ok: false,
        message: 'Unsupported remote tracker action.',
      };
    },
  };
}
