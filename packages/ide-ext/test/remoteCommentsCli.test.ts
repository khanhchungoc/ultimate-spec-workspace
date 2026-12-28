import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWindowsCmdLine,
  createRemoteCommentsCli,
  findWindowsCliPath,
  type CliExecFn,
  type CliExecResult,
} from '../src/remoteCommentsCli.ts';
import {
  ADO_INSTALL_DOC_URL,
  JIRA_INSTALL_DOC_URL,
  createRemoteCommentsTerminal,
} from '../src/remoteCommentsTerminal.ts';

interface RecordedCall {
  command: string;
  args: readonly string[];
}

function makeMockExec(
  handler: (command: string, args: readonly string[], callIndex: number) => CliExecResult | Promise<CliExecResult>
): { exec: CliExecFn; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const exec: CliExecFn = async (command, args) => {
    const idx = calls.length;
    calls.push({ command, args });
    return handler(command, args, idx);
  };
  return { exec, calls };
}

test('ADO checkStatus reports cli_missing when az is not installed', async () => {
  const { exec } = makeMockExec(() => ({
    code: 1,
    stdout: '',
    stderr: 'spawn az ENOENT',
    errnoCode: 'ENOENT',
  }));
  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('ado');
  assert.equal(status.platform, 'ado');
  assert.equal(status.installed, false);
  assert.equal(status.authenticated, false);
  assert.equal(status.errorCode, 'cli_missing');
});

test('ADO checkStatus reports ado_extension_missing when azure-devops extension is absent', async () => {
  const { exec } = makeMockExec((_cmd, args) => {
    if (args[0] === '--version') return { code: 0, stdout: 'azure-cli 2.60.0', stderr: '' };
    if (args[0] === 'extension') {
      return { code: 1, stdout: '', stderr: 'The extension azure-devops is not installed.' };
    }
    throw new Error(`Unexpected args: ${args.join(' ')}`);
  });

  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('ado');
  assert.deepEqual(status, {
    platform: 'ado',
    installed: true,
    extensionInstalled: false,
    authenticated: false,
    errorCode: 'ado_extension_missing',
    message: 'Azure DevOps CLI extension is not installed.',
  });
});

test('ADO checkStatus reports not_authenticated when az account show fails', async () => {
  const { exec } = makeMockExec((_cmd, args) => {
    if (args[0] === '--version') return { code: 0, stdout: 'azure-cli 2.60.0', stderr: '' };
    if (args[0] === 'extension') return { code: 0, stdout: '{"name":"azure-devops"}', stderr: '' };
    if (args[0] === 'account') {
      return { code: 1, stdout: '', stderr: "ERROR: Please run 'az login' to setup account." };
    }
    throw new Error(`Unexpected args: ${args.join(' ')}`);
  });

  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('ado');
  assert.equal(status.installed, true);
  assert.equal(status.extensionInstalled, true);
  assert.equal(status.authenticated, false);
  assert.equal(status.errorCode, 'not_authenticated');
});

test('ADO checkStatus reports authenticated with account name', async () => {
  const { exec } = makeMockExec((_cmd, args) => {
    if (args[0] === '--version') return { code: 0, stdout: 'azure-cli 2.60.0', stderr: '' };
    if (args[0] === 'extension') return { code: 0, stdout: '{"name":"azure-devops"}', stderr: '' };
    if (args[0] === 'account') {
      return { code: 0, stdout: JSON.stringify({ user: { name: 'alex@contoso.com' } }), stderr: '' };
    }
    throw new Error(`Unexpected args: ${args.join(' ')}`);
  });

  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('ado');
  assert.deepEqual(status, {
    platform: 'ado',
    installed: true,
    extensionInstalled: true,
    authenticated: true,
    account: 'alex@contoso.com',
  });
});

test('Jira checkStatus reports cli_missing when twg is absent', async () => {
  const { exec } = makeMockExec(() => {
    throw Object.assign(new Error('spawn twg ENOENT'), { code: 'ENOENT' });
  });
  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('jira');
  assert.equal(status.platform, 'jira');
  assert.equal(status.installed, false);
  assert.equal(status.authenticated, false);
  assert.equal(status.errorCode, 'cli_missing');
});

test('Jira checkStatus detects unauthenticated state from twg doctor or profile fallback', async () => {
  const { exec } = makeMockExec((_cmd, args) => {
    if (args[0] === '--version') return { code: 0, stdout: 'twg 1.0.0', stderr: '' };
    if (args[0] === 'doctor') return { code: 1, stdout: '', stderr: 'Error: unknown flag: --basic' };
    if (args[0] === 'auth') return { code: 0, stdout: '[]', stderr: '' };
    throw new Error(`Unexpected args: ${args.join(' ')}`);
  });

  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('jira');
  assert.equal(status.installed, true);
  assert.equal(status.authenticated, false);
  assert.equal(status.errorCode, 'not_authenticated');
});

test('Jira checkStatus returns authenticated when twg doctor reports active account', async () => {
  const { exec } = makeMockExec((_cmd, args) => {
    if (args[0] === '--version') return { code: 0, stdout: 'twg 1.0.0', stderr: '' };
    if (args[0] === 'doctor') {
      return {
        code: 0,
        stdout: JSON.stringify({ authenticated: true, user: { email: 'ba@acme.com' } }),
        stderr: '',
      };
    }
    throw new Error(`Unexpected args: ${args.join(' ')}`);
  });

  const cli = createRemoteCommentsCli({ exec });
  const status = await cli.checkStatus('jira');
  assert.deepEqual(status, {
    platform: 'jira',
    installed: true,
    authenticated: true,
    account: 'ba@acme.com',
  });
});

test('ADO fetchComments parses comments, resolves missing project, caches, and respects forceRefresh', async () => {
  let clock = 1_000_000;
  const { exec, calls } = makeMockExec((_cmd, args) => {
    if (args[0] === 'devops' && args[1] === 'invoke') {
      if (!args.includes('project=Payments')) {
        return { code: 1, stdout: '', stderr: 'TF400486: project route parameter is required.' };
      }
      return {
        code: 0,
        stdout: JSON.stringify({
          comments: [
            {
              id: 101,
              createdBy: { displayName: 'Jamie Lee' },
              createdDate: '2026-12-01T10:00:00Z',
              modifiedDate: '2026-12-01T11:00:00Z',
              text: '<p>Please clarify retry limits.</p>',
            },
          ],
        }),
        stderr: '',
      };
    }
    if (args[0] === 'boards' && args[1] === 'work-item' && args[2] === 'show') {
      return { code: 0, stdout: JSON.stringify({ fields: { 'System.TeamProject': 'Payments' } }), stderr: '' };
    }
    throw new Error(`Unexpected args: ${args.join(' ')}`);
  });

  const cli = createRemoteCommentsCli({ exec, now: () => clock, ttlMs: 60_000 });
  const ticket = {
    platform: 'ado' as const,
    id: '4521',
    url: 'https://dev.azure.com/acme/Payments/_workitems/edit/4521',
    orgUrl: 'https://dev.azure.com/acme',
  };

  const first = await cli.fetchComments(ticket);
  assert.equal(first.ok, true);
  assert.equal(first.ticket.id, '4521');
  assert.equal(first.comments.length, 1);
  assert.equal(first.comments[0].id, '101');
  assert.equal(first.comments[0].author, 'Jamie Lee');
  assert.equal(first.comments[0].createdAt, '2026-12-01T10:00:00Z');
  assert.equal(first.comments[0].updatedAt, '2026-12-01T11:00:00Z');
  assert.ok(first.comments[0].bodyText.includes('Please clarify retry limits.'));
  assert.ok(first.comments[0].bodyHtml.includes('Please clarify retry limits.'));
  assert.equal(calls.length, 3);

  clock += 10_000;
  const cached = await cli.fetchComments(ticket);
  assert.equal(cached.ok, true);
  assert.equal(cached.fetchedAt, first.fetchedAt);
  assert.equal(calls.length, 3);

  clock += 5_000;
  const refreshed = await cli.fetchComments(ticket, { forceRefresh: true });
  assert.equal(refreshed.ok, true);
  assert.notEqual(refreshed.fetchedAt, first.fetchedAt);
  assert.equal(calls.length, 6);
});

test('ADO fetchComments classifies timeout, permission_denied, and not_found errors', async () => {
  const scenarios: { result: CliExecResult; expected: string }[] = [
    { result: { code: 1, stdout: '', stderr: '', killed: true, signal: 'SIGTERM' }, expected: 'timeout' },
    { result: { code: 1, stdout: '', stderr: 'VS30063: You are not authorized (403 Forbidden).' }, expected: 'permission_denied' },
    { result: { code: 1, stdout: '', stderr: 'TF401232: Work item 999 does not exist.' }, expected: 'not_found' },
  ];

  for (const s of scenarios) {
    const { exec } = makeMockExec(() => s.result);
    const cli = createRemoteCommentsCli({ exec });
    const res = await cli.fetchComments({
      platform: 'ado',
      id: '999',
      url: 'https://dev.azure.com/acme/Core/_workitems/edit/999',
      project: 'Core',
      orgUrl: 'https://dev.azure.com/acme',
    });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, s.expected);
    assert.ok(res.errorMessage);
    assert.deepEqual(res.comments, []);
  }
});

test('Jira fetchComments handles multiple JSON shapes, ADF + Markdown bodies, and caching', async () => {
  let clock = 5_000;
  const adfBody = {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ADF comment text' }] }],
  };

  const payloads = [
    {
      comments: [
        { id: 'c1', author: { displayName: 'Dana' }, created: '2026-12-02T09:00:00Z', body: adfBody },
        {
          id: 'c2',
          author: { name: 'sam' },
          created: '2026-12-02T10:00:00Z',
          updated: '2026-12-02T10:15:00Z',
          body: 'Markdown **bold** note',
        },
      ],
    },
    { data: { comments: [{ id: 'c3', author: { displayName: 'Pat' }, created: '2026-12-03T08:00:00Z', body: 'Nested data.comments' }] } },
    { data: [{ id: 'c4', author: { displayName: 'Riley' }, created: '2026-12-04T08:00:00Z', body: 'Array in data' }] },
    [{ id: 'c5', author: { displayName: 'Morgan' }, created: '2026-12-05T08:00:00Z', body: 'Top-level array' }],
  ];

  let callNum = 0;
  const { exec, calls } = makeMockExec((_cmd, args) => {
    assert.equal(args.includes('--site'), true);
    assert.equal(args.includes('https://acme.atlassian.net'), true);
    return { code: 0, stdout: JSON.stringify(payloads[callNum++]), stderr: '' };
  });

  const cli = createRemoteCommentsCli({ exec, now: () => clock, ttlMs: 30_000 });
  const baseTicket = {
    platform: 'jira' as const,
    id: 'PROJ-42',
    url: 'https://acme.atlassian.net/browse/PROJ-42',
    site: 'https://acme.atlassian.net',
  };

  const first = await cli.fetchComments(baseTicket);
  assert.equal(first.ok, true);
  assert.equal(first.comments.length, 2);
  assert.ok(first.comments[0].bodyText.includes('ADF comment text'));
  assert.ok(first.comments[0].bodyHtml.length > 0);
  assert.ok(first.comments[1].bodyText.includes('bold'));
  assert.ok(first.comments[1].bodyHtml.includes('<strong>bold</strong>'));

  const cached = await cli.fetchComments(baseTicket);
  assert.equal(cached.fetchedAt, first.fetchedAt);
  assert.equal(calls.length, 1);

  clock += 31_000;
  const shape2 = await cli.fetchComments(baseTicket);
  assert.equal(shape2.comments[0].id, 'c3');

  const shape3 = await cli.fetchComments({ ...baseTicket, id: 'PROJ-43', url: 'https://acme.atlassian.net/browse/PROJ-43' });
  assert.equal(shape3.comments[0].id, 'c4');

  const shape4 = await cli.fetchComments({ ...baseTicket, id: 'PROJ-44', url: 'https://acme.atlassian.net/browse/PROJ-44' });
  assert.equal(shape4.comments[0].id, 'c5');
});

test('logout runs platform logout command and clears only that platform cache', async () => {
  let clock = 1_000;
  const { exec, calls } = makeMockExec((cmd, args) => {
    if (args[0] === 'logout') return { code: 0, stdout: '', stderr: '' };
    if (cmd === 'az') {
      return {
        code: 0,
        stdout: JSON.stringify({ comments: [{ id: 1, text: 'ADO comment', createdDate: '2026-12-01T00:00:00Z' }] }),
        stderr: '',
      };
    }
    return {
      code: 0,
      stdout: JSON.stringify([{ id: 'j1', body: 'Jira comment', created: '2026-12-01T00:00:00Z' }]),
      stderr: '',
    };
  });

  const cli = createRemoteCommentsCli({ exec, now: () => clock });
  const adoTicket = {
    platform: 'ado' as const,
    id: '12',
    url: 'https://dev.azure.com/acme/Core/_workitems/edit/12',
    project: 'Core',
    orgUrl: 'https://dev.azure.com/acme',
  };
  const jiraTicket = {
    platform: 'jira' as const,
    id: 'CORE-12',
    url: 'https://acme.atlassian.net/browse/CORE-12',
    site: 'https://acme.atlassian.net',
  };

  await cli.fetchComments(adoTicket);
  await cli.fetchComments(jiraTicket);
  assert.equal(calls.length, 2);

  const logoutRes = await cli.logout('ado');
  assert.equal(logoutRes.ok, true);
  assert.deepEqual(calls[2], { command: 'az', args: ['logout'] });

  clock += 5_000;
  await cli.fetchComments(adoTicket);
  assert.equal(calls.length, 4);

  await cli.fetchComments(jiraTicket);
  assert.equal(calls.length, 4);

  const jiraLogoutRes = await cli.logout('jira');
  assert.equal(jiraLogoutRes.ok, true);
  assert.deepEqual(calls[4], { command: 'twg', args: ['logout'] });
});

test('fetchComments rejects malformed ticket IDs and non-HTTP URLs before invoking CLI', async () => {
  const { exec, calls } = makeMockExec(() => {
    throw new Error('CLI must not be called for invalid input');
  });
  const cli = createRemoteCommentsCli({ exec });

  const badInputs = [
    { platform: 'ado' as const, id: '123; rm -rf /', url: 'https://dev.azure.com/acme/_workitems/edit/123' },
    { platform: 'ado' as const, id: 'PROJ-1', url: 'https://dev.azure.com/acme/_workitems/edit/1' },
    { platform: 'ado' as const, id: '123', url: 'https://dev.azure.com/acme/_workitems/edit/123', orgUrl: 'file:///etc/passwd' },
    { platform: 'ado' as const, id: '123', url: 'https://dev.azure.com/acme/_workitems/edit/123', orgUrl: 'javascript:alert(1)' },
    { platform: 'jira' as const, id: '12345', url: 'https://acme.atlassian.net/browse/12345' },
    { platform: 'jira' as const, id: 'proj-12', url: 'https://acme.atlassian.net/browse/proj-12' },
    { platform: 'jira' as const, id: 'PROJ-1 --evil', url: 'https://acme.atlassian.net/browse/PROJ-1' },
    { platform: 'jira' as const, id: 'PROJ-1', url: 'https://acme.atlassian.net/browse/PROJ-1', site: 'ftp://acme.atlassian.net' },
    { platform: 'jira' as const, id: 'PROJ-1', url: 'https://acme.atlassian.net/browse/PROJ-1', site: '--help' },
  ];

  for (const bad of badInputs) {
    const res = await cli.fetchComments(bad);
    assert.equal(res.ok, false);
    assert.deepEqual(res.comments, []);
  }
  assert.equal(calls.length, 0);
});

test('remoteCommentsTerminal opens terminals for login/install and reports blocked preflight checks', async () => {
  const sent: { name?: string; shellPath?: string; text: string }[] = [];
  const fakeWindow = {
    createTerminal(opts: { name?: string; shellPath?: string }) {
      return {
        show() {},
        sendText(text: string) {
          sent.push({ name: opts.name, shellPath: opts.shellPath, text });
        },
      };
    },
  };

  let loggedOutPlatform: string | undefined;
  const fakeCli = {
    async logout(p: 'ado' | 'jira') {
      loggedOutPlatform = p;
      return { ok: true, message: 'Signed out' };
    },
  };

  const macMissingBrew = createRemoteCommentsTerminal({
    cli: fakeCli,
    window: fakeWindow,
    platform: 'darwin',
    exec: async () => ({ code: 1, stdout: '', stderr: 'ENOENT', errnoCode: 'ENOENT' }),
  });
  const blockedMac = await macMissingBrew.runAction('ado', 'install_cli');
  assert.equal(blockedMac.ok, false);
  assert.equal(blockedMac.blocked, true);
  assert.equal(blockedMac.installDocUrl, ADO_INSTALL_DOC_URL);

  const linuxMissingSudo = createRemoteCommentsTerminal({
    cli: fakeCli,
    window: fakeWindow,
    platform: 'linux',
    isRoot: () => false,
    exec: async (cmd) =>
      cmd === 'curl'
        ? { code: 0, stdout: 'curl 8.0', stderr: '' }
        : { code: 1, stdout: '', stderr: 'ENOENT', errnoCode: 'ENOENT' },
  });
  const blockedLinux = await linuxMissingSudo.runAction('ado', 'install_cli');
  assert.equal(blockedLinux.ok, false);
  assert.equal(blockedLinux.blocked, true);

  const winTerminal = createRemoteCommentsTerminal({
    cli: fakeCli,
    window: fakeWindow,
    platform: 'win32',
    exec: async () => ({ code: 0, stdout: 'v1.8', stderr: '' }),
  });
  const winAdo = await winTerminal.runAction('ado', 'install_cli');
  assert.equal(winAdo.ok, true);
  assert.equal(winAdo.openedTerminal, true);
  const winJira = await winTerminal.runAction('jira', 'install_cli');
  assert.equal(winJira.ok, true);
  assert.equal(winJira.openedTerminal, true);
  assert.equal(winJira.installDocUrl, JIRA_INSTALL_DOC_URL);

  await winTerminal.runAction('ado', 'login');
  await winTerminal.runAction('ado', 'install_ado_extension');
  await winTerminal.runAction('jira', 'logout');

  assert.equal(loggedOutPlatform, 'jira');
  assert.deepEqual(
    sent.map((s) => s.text),
    [
      'winget install -e --id Microsoft.AzureCLI',
      'irm https://teamwork-graph.atlassian.com/cli/install.ps1 | iex',
      'az login',
      'az extension add --name azure-devops',
    ]
  );
  assert.equal(sent[1].shellPath, 'powershell.exe');
});

test('buildWindowsCmdLine wraps command and args in outer quotes for cmd.exe /d /s /c', () => {
  const line = buildWindowsCmdLine('C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd', ['--version']);
  assert.equal(line, '""C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd" "--version""');
  const escaped = buildWindowsCmdLine('az.cmd', ['--org', 'https://dev.azure.com/acme/My%20Proj']);
  assert.equal(escaped, '""az.cmd" "--org" "https://dev.azure.com/acme/My%%20Proj""');
  assert.throws(() => buildWindowsCmdLine('az.cmd', ['--version\nwhoami']));
});

test('findWindowsCliPath locates az.cmd and twg.exe in standard Windows install folders', () => {
  const expectedAz = 'C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd';
  const foundAz = findWindowsCliPath(
    'az',
    { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
    (p) => p === expectedAz
  );
  assert.equal(foundAz, expectedAz);

  const expectedAz32 = 'C:\\Program Files (x86)\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd';
  const foundAz32 = findWindowsCliPath(
    'az',
    { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' },
    (p) => p === expectedAz32
  );
  assert.equal(foundAz32, expectedAz32);

  const expectedTwg = 'C:\\Users\\demo\\AppData\\Local\\twg\\twg.exe';
  const foundTwg = findWindowsCliPath(
    'twg',
    { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local', USERPROFILE: 'C:\\Users\\demo' },
    (p) => p === expectedTwg
  );
  assert.equal(foundTwg, expectedTwg);

  assert.equal(findWindowsCliPath('az', {}, () => false), null);
});
