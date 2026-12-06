import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_ATTACH_FILE_COMMAND,
  CHAT_OPEN_COMMAND,
  isSupportedChatHost,
  sendToChat,
} from '../src/chatBridge.ts';

test('isSupportedChatHost enables VS Code with chat.open and disables custom-chat forks', () => {
  assert.equal(isSupportedChatHost('Visual Studio Code', [CHAT_OPEN_COMMAND]), true);
  assert.equal(isSupportedChatHost('Visual Studio Code - Insiders', [CHAT_OPEN_COMMAND]), true);
  assert.equal(isSupportedChatHost('Visual Studio Code', []), false);
  assert.equal(isSupportedChatHost('Cursor', [CHAT_OPEN_COMMAND]), false);
  assert.equal(isSupportedChatHost('Kiro', [CHAT_OPEN_COMMAND]), false);
  assert.equal(isSupportedChatHost('Antigravity', [CHAT_OPEN_COMMAND]), false);
  assert.equal(isSupportedChatHost('Windsurf', [CHAT_OPEN_COMMAND]), false);
});

test('sendToChat writes clipboard and pre-fills VS Code chat without stealing focus by default', async () => {
  const clipboard: string[] = [];
  const calls: Array<{ cmd: string; args: unknown[] }> = [];

  const outcome = await sendToChat(
    {
      appName: 'Visual Studio Code',
      getCommands: async () => [CHAT_OPEN_COMMAND, CHAT_ATTACH_FILE_COMMAND],
      executeCommand: async (cmd, ...args) => {
        calls.push({ cmd, args });
      },
      writeClipboard: async (text) => {
        clipboard.push(text);
      },
      resolveFileUri: (rel) => ({ path: rel }),
    },
    {
      text: 'Cited notes:\n- spec.md:L1',
      filePaths: ['.spec-review/s1/snip-1.png', '.spec-review/s1/snip-1.png', 'missing.png'],
    }
  );

  assert.equal(outcome, 'prefilled');
  assert.deepEqual(clipboard, ['Cited notes:\n- spec.md:L1']);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], {
    cmd: CHAT_OPEN_COMMAND,
    args: [{ query: 'Cited notes:\n- spec.md:L1', isPartialQuery: true, preserveFocus: true }],
  });
  assert.deepEqual(calls[1], { cmd: CHAT_ATTACH_FILE_COMMAND, args: [{ path: '.spec-review/s1/snip-1.png' }] });
});

test('sendToChat falls back to clipboard on unsupported hosts without executing chat commands', async () => {
  const clipboard: string[] = [];
  let executed = 0;

  const outcome = await sendToChat(
    {
      appName: 'Kiro',
      getCommands: async () => [CHAT_OPEN_COMMAND],
      executeCommand: async () => {
        executed++;
      },
      writeClipboard: async (text) => {
        clipboard.push(text);
      },
    },
    { text: 'Cited notes:\n- spec.md:L1', preserveFocus: false }
  );

  assert.equal(outcome, 'clipboard');
  assert.deepEqual(clipboard, ['Cited notes:\n- spec.md:L1']);
  assert.equal(executed, 0);
});

test('sendToChat returns clipboard when chat.open throws and skips empty text', async () => {
  const clipboard: string[] = [];

  const emptyOutcome = await sendToChat(
    {
      appName: 'Visual Studio Code',
      getCommands: async () => [CHAT_OPEN_COMMAND],
      executeCommand: async () => undefined,
      writeClipboard: async (text) => {
        clipboard.push(text);
      },
    },
    { text: '' }
  );
  assert.equal(emptyOutcome, 'clipboard');
  assert.equal(clipboard.length, 0);

  const errOutcome = await sendToChat(
    {
      appName: 'Visual Studio Code',
      getCommands: async () => [CHAT_OPEN_COMMAND],
      executeCommand: async () => {
        throw new Error('chat unavailable');
      },
      writeClipboard: async (text) => {
        clipboard.push(text);
      },
    },
    { text: 'Note 1' }
  );
  assert.equal(errOutcome, 'clipboard');
  assert.deepEqual(clipboard, ['Note 1']);
});
