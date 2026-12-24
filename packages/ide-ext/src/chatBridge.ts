import type { SendToChatOutcome } from '../../shared/src/adapterTypes.ts';

export const CHAT_OPEN_COMMAND = 'workbench.action.chat.open';
export const CHAT_ATTACH_FILE_COMMAND = 'workbench.action.chat.attachFile';

/**
 * VS Code forks that use their own custom chat webview rather than VS Code's
 * native `workbench.action.chat.open` input box.
 */
const CUSTOM_CHAT_FORKS = ['cursor', 'kiro', 'antigravity', 'windsurf'] as const;

export function isSupportedChatHost(appName: string, registeredCommands: readonly string[]): boolean {
  const normalized = appName.toLowerCase();
  if (CUSTOM_CHAT_FORKS.some((fork) => normalized.includes(fork))) {
    return false;
  }
  return registeredCommands.includes(CHAT_OPEN_COMMAND);
}

export interface ChatBridgeDeps {
  appName: string;
  getCommands: () => PromiseLike<readonly string[]> | readonly string[];
  executeCommand: (command: string, ...args: unknown[]) => PromiseLike<unknown> | unknown;
  writeClipboard: (text: string) => PromiseLike<void> | void;
  resolveFileUri?: (relPath: string) => unknown | null;
}

export interface SendToChatRequest {
  text: string;
  filePaths?: readonly string[];
  preserveFocus?: boolean;
}

/**
 * Copies citations to the clipboard and, on supported hosts (VS Code native chat),
 * pre-fills the chat input box without auto-submitting.
 */
export async function sendToChat(deps: ChatBridgeDeps, req: SendToChatRequest): Promise<SendToChatOutcome> {
  if (!req.text) return 'clipboard';
  await deps.writeClipboard(req.text);

  let commands: readonly string[];
  try {
    commands = await deps.getCommands();
  } catch {
    return 'clipboard';
  }

  if (!isSupportedChatHost(deps.appName, commands)) {
    return 'clipboard';
  }

  try {
    await deps.executeCommand(CHAT_OPEN_COMMAND, {
      query: req.text,
      isPartialQuery: true,
      preserveFocus: req.preserveFocus ?? true,
    });
  } catch {
    return 'clipboard';
  }

  if (req.filePaths?.length && deps.resolveFileUri && commands.includes(CHAT_ATTACH_FILE_COMMAND)) {
    const seen = new Set<string>();
    for (const relPath of req.filePaths) {
      if (!relPath || seen.has(relPath)) continue;
      seen.add(relPath);
      const uri = deps.resolveFileUri(relPath);
      if (!uri) continue;
      try {
        await deps.executeCommand(CHAT_ATTACH_FILE_COMMAND, uri);
      } catch {
        // Pre-fill already succeeded; ignore attachment failures on unsupported file types.
      }
    }
  }

  return 'prefilled';
}
