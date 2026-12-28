import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRemoteCommentsCli, type CliExecFn, type CliExecResult } from '../src/remoteCommentsCli.ts';
import { createRemoteCommentsMedia } from '../src/remoteCommentsMedia.ts';

interface RecordedCliCall {
  command: string;
  args: readonly string[];
}

interface RecordedFetchCall {
  url: string;
  init?: RequestInit;
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'use-remote-media-test-'));
}

function makeMockExec(
  handler: (command: string, args: readonly string[], callIndex: number) => CliExecResult | Promise<CliExecResult>
): { exec: CliExecFn; calls: RecordedCliCall[] } {
  const calls: RecordedCliCall[] = [];
  const exec: CliExecFn = async (command, args) => {
    const idx = calls.length;
    calls.push({ command, args });
    return handler(command, args, idx);
  };
  return { exec, calls };
}

function makeMockFetch(
  handler: (url: string, init: RequestInit | undefined, callIndex: number) => Response | Promise<Response>
): { fetchFn: typeof fetch; calls: RecordedFetchCall[] } {
  const calls: RecordedFetchCall[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const idx = calls.length;
    calls.push({ url, init });
    return handler(url, init, idx);
  }) as typeof fetch;
  return { fetchFn, calls };
}

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_HEADER = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary');
const WEBP_HEADER = Buffer.from('RIFF\x10\x00\x00\x00WEBP', 'binary');

const ADO_TICKET = {
  platform: 'ado' as const,
  id: '4521',
  url: 'https://dev.azure.com/acme/Payments/_workitems/edit/4521',
  orgUrl: 'https://dev.azure.com/acme',
  project: 'Payments',
};

const JIRA_TICKET = {
  platform: 'jira' as const,
  id: 'PROJ-42',
  url: 'https://acme.atlassian.net/browse/PROJ-42',
  site: 'https://acme.atlassian.net',
};

test('ADO fetchImage caches bearer token for 5 minutes, caches image hits, and clears both on clearCache', async () => {
  let clock = 1_000_000;
  let tokenCounter = 0;
  const { exec, calls: cliCalls } = makeMockExec((cmd, args) => {
    assert.equal(cmd, 'az');
    assert.equal(args[0], 'account');
    assert.equal(args[1], 'get-access-token');
    tokenCounter += 1;
    return { code: 0, stdout: `token-${tokenCounter}\n`, stderr: '' };
  });

  const { fetchFn, calls: fetchCalls } = makeMockFetch((_url, init) => {
    const auth = new Headers(init?.headers).get('authorization');
    assert.ok(auth?.startsWith('Bearer token-'));
    return new Response(PNG_HEADER, {
      status: 200,
      headers: { 'content-type': 'image/png; charset=binary' },
    });
  });

  const media = createRemoteCommentsMedia({ exec, fetchFn, now: () => clock });
  const imgUrl1 = 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/att-1';
  const imgUrl2 = 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/att-2';

  const res1 = await media.fetchImage({ platform: 'ado', ticket: ADO_TICKET, imageUrl: imgUrl1 });
  assert.equal(res1.ok, true);
  assert.equal(res1.mimeType, 'image/png');
  assert.equal(res1.dataUrl, `data:image/png;base64,${PNG_HEADER.toString('base64')}`);
  assert.equal(cliCalls.length, 1);
  assert.equal(fetchCalls.length, 1);

  // Image cache hit: neither CLI nor fetch called.
  const cachedRes = await media.fetchImage({ platform: 'ado', ticket: ADO_TICKET, imageUrl: imgUrl1 });
  assert.equal(cachedRes.ok, true);
  assert.equal(cachedRes.dataUrl, res1.dataUrl);
  assert.equal(cliCalls.length, 1);
  assert.equal(fetchCalls.length, 1);

  // Different image within 5 minutes reuses cached bearer token.
  clock += 60_000;
  const res2 = await media.fetchImage({ platform: 'ado', ticket: ADO_TICKET, imageUrl: imgUrl2 });
  assert.equal(res2.ok, true);
  assert.equal(cliCalls.length, 1);
  assert.equal(fetchCalls.length, 2);

  // After 5 minutes, token refreshes for a new uncached image.
  clock += 5 * 60_000;
  const imgUrl3 = 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/att-3';
  const res3 = await media.fetchImage({ platform: 'ado', ticket: ADO_TICKET, imageUrl: imgUrl3 });
  assert.equal(res3.ok, true);
  assert.equal(cliCalls.length, 2);
  assert.equal(fetchCalls.length, 3);

  // clearCache('ado') clears both image cache and token cache.
  media.clearCache('ado');
  const resAfterClear = await media.fetchImage({ platform: 'ado', ticket: ADO_TICKET, imageUrl: imgUrl1 });
  assert.equal(resAfterClear.ok, true);
  assert.equal(cliCalls.length, 3);
  assert.equal(fetchCalls.length, 4);
});

test('ADO fetchImage rejects cross-host SSRF URLs, protocol downgrades, unsafe MIME types, and > 5 MB images', async () => {
  const { exec, calls: cliCalls } = makeMockExec(() => ({ code: 0, stdout: 'tok\n', stderr: '' }));
  let nextResponse: () => Response = () => new Response(PNG_HEADER, { status: 200, headers: { 'content-type': 'image/png' } });
  const { fetchFn, calls: fetchCalls } = makeMockFetch(() => nextResponse());

  const media = createRemoteCommentsMedia({ exec, fetchFn });

  // Third-party host SSRF must be blocked before calling az or fetch.
  const ssrf = await media.fetchImage({
    platform: 'ado',
    ticket: ADO_TICKET,
    imageUrl: 'https://evil.example.com/steal-token.png',
  });
  assert.equal(ssrf.ok, false);
  assert.match(ssrf.errorMessage ?? '', /host/i);
  assert.equal(cliCalls.length, 0);
  assert.equal(fetchCalls.length, 0);

  // Protocol downgrade from https orgUrl to http imageUrl must be blocked.
  const downgrade = await media.fetchImage({
    platform: 'ado',
    ticket: ADO_TICKET,
    imageUrl: 'http://dev.azure.com/acme/Payments/_apis/wit/attachments/att-1',
  });
  assert.equal(downgrade.ok, false);
  assert.equal(cliCalls.length, 0);
  assert.equal(fetchCalls.length, 0);

  // Reject SVG, HTML, and JS MIME types.
  for (const unsafeMime of ['image/svg+xml', 'text/html', 'application/javascript']) {
    nextResponse = () =>
      new Response('<svg onload="alert(1)"/>', { status: 200, headers: { 'content-type': unsafeMime } });
    const badMimeRes = await media.fetchImage({
      platform: 'ado',
      ticket: ADO_TICKET,
      imageUrl: `https://dev.azure.com/acme/Payments/_apis/wit/attachments/bad-${encodeURIComponent(unsafeMime)}`,
    });
    assert.equal(badMimeRes.ok, false);
    assert.match(badMimeRes.errorMessage ?? '', /unsupported|unsafe/i);
  }

  // Reject Content-Length > 5 MB.
  nextResponse = () =>
    new Response(PNG_HEADER, {
      status: 200,
      headers: { 'content-type': 'image/png', 'content-length': String(5 * 1024 * 1024 + 1) },
    });
  const bigHeaderRes = await media.fetchImage({
    platform: 'ado',
    ticket: ADO_TICKET,
    imageUrl: 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/big-header',
  });
  assert.equal(bigHeaderRes.ok, false);
  assert.match(bigHeaderRes.errorMessage ?? '', /5 MB/i);

  // Reject actual body > 5 MB even without Content-Length header.
  const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 0x41);
  nextResponse = () => new Response(oversized, { status: 200, headers: { 'content-type': 'image/png' } });
  const bigBodyRes = await media.fetchImage({
    platform: 'ado',
    ticket: ADO_TICKET,
    imageUrl: 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/big-body',
  });
  assert.equal(bigBodyRes.ok, false);
  assert.match(bigBodyRes.errorMessage ?? '', /5 MB/i);
});

test('ADO fetchImage evicts LRU entries past 30 items', async () => {
  const { exec } = makeMockExec(() => ({ code: 0, stdout: 'tok\n', stderr: '' }));
  const { fetchFn, calls: fetchCalls } = makeMockFetch(
    () => new Response(PNG_HEADER, { status: 200, headers: { 'content-type': 'image/png' } })
  );
  const media = createRemoteCommentsMedia({ exec, fetchFn });

  for (let i = 1; i <= 31; i++) {
    const res = await media.fetchImage({
      platform: 'ado',
      ticket: ADO_TICKET,
      imageUrl: `https://dev.azure.com/acme/Payments/_apis/wit/attachments/item-${i}`,
    });
    assert.equal(res.ok, true);
  }
  assert.equal(fetchCalls.length, 31);

  // Item 2 is still cached; item 1 was evicted.
  await media.fetchImage({
    platform: 'ado',
    ticket: ADO_TICKET,
    imageUrl: 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/item-2',
  });
  assert.equal(fetchCalls.length, 31);

  await media.fetchImage({
    platform: 'ado',
    ticket: ADO_TICKET,
    imageUrl: 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/item-1',
  });
  assert.equal(fetchCalls.length, 32);
});

test('Jira fetchImage downloads to temp file, detects magic bytes, cleans up temp files, and caches', async (t) => {
  const tmpDir = makeTempDir();
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const magicSamples: { id: string; url: string; bytes: Buffer; mime: string }[] = [
    {
      id: '10001',
      url: 'https://acme.atlassian.net/rest/api/3/attachment/content/10001',
      bytes: PNG_HEADER,
      mime: 'image/png',
    },
    {
      id: '10002',
      url: 'https://acme.atlassian.net/secure/attachment/10002/photo.jpg',
      bytes: JPEG_HEADER,
      mime: 'image/jpeg',
    },
    { id: '10003', url: 'https://acme.atlassian.net/other', bytes: GIF_HEADER, mime: 'image/gif' },
    { id: '10004', url: 'https://acme.atlassian.net/other2', bytes: WEBP_HEADER, mime: 'image/webp' },
  ];

  let activeSample = magicSamples[0];
  const { exec, calls } = makeMockExec((cmd, args) => {
    assert.equal(cmd, 'twg');
    assert.deepEqual(args.slice(0, 4), ['jira', 'workitem', 'attachment', 'download']);
    const outIdx = args.indexOf('--output-path');
    assert.ok(outIdx > -1);
    const outPath = args[outIdx + 1];
    fs.writeFileSync(outPath, activeSample.bytes);
    return { code: 0, stdout: '{}', stderr: '' };
  });

  const media = createRemoteCommentsMedia({ exec, tmpDir });

  for (const sample of magicSamples) {
    activeSample = sample;
    const req = sample.id === '10003' || sample.id === '10004'
      ? { platform: 'jira' as const, ticket: JIRA_TICKET, imageUrl: sample.url, attachmentId: sample.id }
      : { platform: 'jira' as const, ticket: JIRA_TICKET, imageUrl: sample.url };
    const res = await media.fetchImage(req);
    assert.equal(res.ok, true);
    assert.equal(res.mimeType, sample.mime);
    assert.equal(res.dataUrl, `data:${sample.mime};base64,${sample.bytes.toString('base64')}`);
    assert.deepEqual(fs.readdirSync(tmpDir), []);
  }
  assert.equal(calls.length, 4);

  // Cache hit does not invoke twg again.
  const hit = await media.fetchImage({ platform: 'jira', ticket: JIRA_TICKET, imageUrl: magicSamples[0].url });
  assert.equal(hit.ok, true);
  assert.equal(calls.length, 4);

  // Unsupported URL without attachment ID returns fallback error without calling twg.
  const unsupported = await media.fetchImage({
    platform: 'jira',
    ticket: JIRA_TICKET,
    imageUrl: 'https://cdn.example.com/external-diagram.png',
  });
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.errorMessage, 'Image cannot be downloaded via TWG CLI.');
  assert.equal(calls.length, 4);
});

test('Jira fetchImage rejects non-image magic bytes (e.g. SVG) and cleans up temp file', async (t) => {
  const tmpDir = makeTempDir();
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const { exec } = makeMockExec((_cmd, args) => {
    const outPath = args[args.indexOf('--output-path') + 1];
    fs.writeFileSync(outPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
    return { code: 0, stdout: '{}', stderr: '' };
  });

  const media = createRemoteCommentsMedia({ exec, tmpDir });
  const res = await media.fetchImage({
    platform: 'jira',
    ticket: JIRA_TICKET,
    imageUrl: 'https://acme.atlassian.net/rest/api/3/attachment/content/999',
  });
  assert.equal(res.ok, false);
  assert.match(res.errorMessage ?? '', /unsupported|unsafe/i);
  assert.deepEqual(fs.readdirSync(tmpDir), []);
});

test('ADO postComment renders multiline bullets and @mention HTML, uploads images, and clears comment cache', async (t) => {
  const tmpDir = makeTempDir();
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let postedJsonPayload: { text: string } | undefined;
  const clearedPlatforms: (string | undefined)[] = [];

  const { exec, calls: cliCalls } = makeMockExec((cmd, args) => {
    assert.equal(cmd, 'az');
    if (args[0] === 'boards' && args[1] === 'work-item' && args[2] === 'show') {
      return { code: 0, stdout: JSON.stringify({ fields: { 'System.TeamProject': 'Payments' } }), stderr: '' };
    }
    if (args[0] === 'account' && args[1] === 'get-access-token') {
      return { code: 0, stdout: 'ado-secret-token\n', stderr: '' };
    }
    if (args[0] === 'devops' && args[1] === 'invoke') {
      const inFile = args[args.indexOf('--in-file') + 1];
      postedJsonPayload = JSON.parse(fs.readFileSync(inFile, 'utf8')) as { text: string };
      assert.ok(args.includes('project=Payments'));
      assert.ok(args.includes('workItemId=4521'));
      assert.ok(args.includes('--http-method'));
      assert.ok(args.includes('POST'));
      return { code: 0, stdout: JSON.stringify({ id: 777 }), stderr: '' };
    }
    throw new Error(`Unexpected az call: ${args.join(' ')}`);
  });

  const { fetchFn, calls: fetchCalls } = makeMockFetch((url, init) => {
    assert.equal(url, 'https://dev.azure.com/acme/Payments/_apis/wit/attachments?fileName=diagram.png&api-version=7.1');
    assert.equal(init?.method, 'POST');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer ado-secret-token');
    assert.equal(headers.get('content-type'), 'application/octet-stream');
    return new Response(
      JSON.stringify({ url: 'https://dev.azure.com/acme/Payments/_apis/wit/attachments/uploaded-123' }),
      { status: 201, headers: { 'content-type': 'application/json' } }
    );
  });

  const media = createRemoteCommentsMedia({
    exec,
    fetchFn,
    tmpDir,
    clearCommentCache: (platform) => clearedPlatforms.push(platform),
  });

  const result = await media.postComment({
    ticket: {
      ...ADO_TICKET,
      url: 'https://dev.azure.com/acme/_workitems/edit/4521',
      project: undefined,
    },
    markdown: '- First item\n- Second item',
    replyTo: { accountId: 'user-guid-1', name: 'Jamie Lee' },
    images: [
      {
        name: '../diagram.png',
        mimeType: 'image/png',
        base64: PNG_HEADER.toString('base64'),
      },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.equal(cliCalls.length, 3);
  assert.deepEqual(clearedPlatforms, ['ado']);
  assert.deepEqual(fs.readdirSync(tmpDir), []);
  assert.ok(postedJsonPayload?.text);
  assert.match(postedJsonPayload.text, /<ul>/);
  assert.match(postedJsonPayload.text, /<li>First item<\/li>/);
  assert.match(postedJsonPayload.text, /<li>Second item<\/li>/);
  assert.match(postedJsonPayload.text, /user-guid-1/);
  assert.match(postedJsonPayload.text, /Jamie Lee/);
  assert.match(postedJsonPayload.text, /https:\/\/dev\.azure\.com\/acme\/Payments\/_apis\/wit\/attachments\/uploaded-123/);
});

test('Jira postComment writes multiline bullets via --body-file, passes --parent-id, and invalidates cache', async (t) => {
  const tmpDir = makeTempDir();
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let sentBody = '';
  const clearedPlatforms: (string | undefined)[] = [];

  const { exec, calls } = makeMockExec((cmd, args) => {
    assert.equal(cmd, 'twg');
    assert.deepEqual(args.slice(0, 5), ['jira', 'workitem', 'comment', 'create', 'PROJ-42']);
    const bodyFile = args[args.indexOf('--body-file') + 1];
    sentBody = fs.readFileSync(bodyFile, 'utf8');
    assert.equal(args[args.indexOf('--parent-id') + 1], 'c-101');
    assert.equal(args[args.indexOf('--site') + 1], 'https://acme.atlassian.net');
    return { code: 0, stdout: JSON.stringify({ id: 'c-102' }), stderr: '' };
  });

  const media = createRemoteCommentsMedia({
    exec,
    tmpDir,
    clearCommentCache: (platform) => clearedPlatforms.push(platform),
  });

  const res = await media.postComment({
    ticket: JIRA_TICKET,
    parentId: 'c-101',
    markdown: '- Point one\n- Point two',
  });

  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(clearedPlatforms, ['jira']);
  assert.deepEqual(fs.readdirSync(tmpDir), []);
  assert.match(sentBody, /- Point one/);
  assert.match(sentBody, /- Point two/);
});

test('Jira postComment returns imageUploadBlocked: true when twg attachment upload fails and cleans up temp file', async (t) => {
  const tmpDir = makeTempDir();
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const clearedPlatforms: (string | undefined)[] = [];
  const { exec, calls } = makeMockExec((cmd, args) => {
    assert.equal(cmd, 'twg');
    if (args.includes('attachment')) {
      return { code: 1, stdout: '', stderr: 'Error: unknown command "attachment"' };
    }
    throw new Error('comment create must not run when attachment upload is blocked');
  });

  const media = createRemoteCommentsMedia({
    exec,
    tmpDir,
    clearCommentCache: (platform) => clearedPlatforms.push(platform),
  });

  const res = await media.postComment({
    ticket: JIRA_TICKET,
    markdown: 'See attached screenshot',
    images: [
      {
        name: 'shot.png',
        mimeType: 'image/png',
        base64: PNG_HEADER.toString('base64'),
      },
    ],
  });

  assert.equal(res.ok, false);
  assert.equal(res.imageUploadBlocked, true);
  assert.match(res.errorMessage ?? '', /not supported or blocked/i);
  assert.equal(calls.length, 1);
  assert.deepEqual(clearedPlatforms, []);
  assert.deepEqual(fs.readdirSync(tmpDir), []);
});

test('postComment rejects empty comments, invalid parentId, and oversized or non-image pasted uploads', async () => {
  const { exec, calls } = makeMockExec(() => {
    throw new Error('CLI must not be invoked on invalid input');
  });
  const media = createRemoteCommentsMedia({ exec });

  const empty = await media.postComment({ ticket: JIRA_TICKET, markdown: '   ' });
  assert.equal(empty.ok, false);

  const badParent = await media.postComment({
    ticket: JIRA_TICKET,
    markdown: 'Hello',
    parentId: '123; rm -rf /',
  });
  assert.equal(badParent.ok, false);

  const badMime = await media.postComment({
    ticket: ADO_TICKET,
    markdown: 'See image',
    images: [{ name: 'evil.svg', mimeType: 'image/svg+xml', base64: Buffer.from('<svg/>').toString('base64') }],
  });
  assert.equal(badMime.ok, false);

  const tooLarge = await media.postComment({
    ticket: ADO_TICKET,
    markdown: 'Huge',
    images: [{ name: 'big.png', mimeType: 'image/png', base64: Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString('base64') }],
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(calls.length, 0);
});

test('remoteCommentsCli extracts authorId and non-empty images on ADO and Jira comments', async () => {
  const { exec } = makeMockExec((cmd) => {
    if (cmd === 'az') {
      return {
        code: 0,
        stdout: JSON.stringify({
          comments: [
            {
              id: 1,
              createdBy: { id: 'ado-guid-9', displayName: 'Alex' },
              createdDate: '2026-12-10T00:00:00Z',
              text: '<p>See <img src="https://dev.azure.com/acme/Payments/_apis/wit/attachments/a1" alt="arch"></p>',
            },
          ],
        }),
        stderr: '',
      };
    }
    return {
      code: 0,
      stdout: JSON.stringify({
        comments: [
          {
            id: 'j-1',
            author: { accountId: 'jira-acc-7', displayName: 'Sam' },
            created: '2026-12-10T01:00:00Z',
            body: '![mock](/secure/attachment/555/mock.png)',
          },
        ],
      }),
      stderr: '',
    };
  });

  const cli = createRemoteCommentsCli({ exec });
  const adoRes = await cli.fetchComments(ADO_TICKET);
  assert.equal(adoRes.ok, true);
  assert.equal(adoRes.comments[0].authorId, 'ado-guid-9');
  assert.equal(adoRes.comments[0].images?.length, 1);
  assert.equal(adoRes.comments[0].images?.[0].alt, 'arch');

  const jiraRes = await cli.fetchComments(JIRA_TICKET);
  assert.equal(jiraRes.ok, true);
  assert.equal(jiraRes.comments[0].authorId, 'jira-acc-7');
  assert.equal(jiraRes.comments[0].images?.length, 1);
  assert.equal(jiraRes.comments[0].images?.[0].url, 'https://acme.atlassian.net/secure/attachment/555/mock.png');
});
