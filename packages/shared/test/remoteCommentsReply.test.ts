import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAdoCommentBody,
  formatJiraCommentBody,
} from '../src/remoteComments.ts';
import {
  REMOTE_IMAGE_MAX_BYTES,
  extractAdoImagesFromHtml,
  extractJiraImagesFromAdfOrMarkdown,
  formatJiraReplyMarkdown,
  markdownToAdoCommentHtml,
} from '../src/remoteCommentsReply.ts';

test('REMOTE_IMAGE_MAX_BYTES is 5 MB', () => {
  assert.equal(REMOTE_IMAGE_MAX_BYTES, 5 * 1024 * 1024);
});

test('markdownToAdoCommentHtml converts paragraphs, lists, inline formatting, and escapes XSS', () => {
  const md = [
    'First line with **bold**, *italic*, and `const x = a < b`.',
    'Second line in same para with [docs](https://example.com/docs?a=1&b=2).',
    '',
    '- Bullet one',
    '* Bullet two',
    '+ Bullet three',
    '',
    '1. Step one',
    '2. Step two',
    '',
    '<script>alert(1)</script> and [bad](javascript:alert(1))',
  ].join('\n');

  const html = markdownToAdoCommentHtml(md);
  assert.equal(
    html,
    [
      '<p>First line with <strong>bold</strong>, <em>italic</em>, and <code>const x = a &lt; b</code>.<br/>Second line in same para with <a href="https://example.com/docs?a=1&amp;b=2">docs</a>.</p>',
      '<ul><li>Bullet one</li><li>Bullet two</li><li>Bullet three</li></ul>',
      '<ol><li>Step one</li><li>Step two</li></ol>',
      '<p>&lt;script&gt;alert(1)&lt;/script&gt; and [bad](javascript:alert(1))</p>',
    ].join('')
  );
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript:'));
});

test('markdownToAdoCommentHtml adds ADO @mention with GUID or fallback and appends uploaded images', () => {
  const withGuid = markdownToAdoCommentHtml('Please check this.', {
    replyTo: { name: 'Alice Smith', accountId: '11111111-2222-3333-4444-555555555555' },
    uploadedImages: [
      { url: 'https://dev.azure.com/org/_apis/wit/attachments/10?fileName=shot.png', alt: 'Screenshot' },
      { url: 'javascript:alert(1)', alt: 'Bad' },
    ],
  });
  assert.equal(
    withGuid,
    '<p><a href="#" data-vss-mention="version:2.0,11111111-2222-3333-4444-555555555555">@Alice Smith</a> Please check this.</p>' +
      '<p><img src="https://dev.azure.com/org/_apis/wit/attachments/10?fileName=shot.png" alt="Screenshot" /></p>'
  );

  const listFirstFallback = markdownToAdoCommentHtml('- Fix retry\n- Add test', {
    replyTo: { name: '@Bob', accountId: 'bad"id<script>' },
  });
  assert.equal(
    listFirstFallback,
    '<p><strong>@Bob</strong></p><ul><li>Fix retry</li><li>Add test</li></ul>'
  );

  const noAccountId = markdownToAdoCommentHtml('Sounds good.', {
    replyTo: { name: 'Carol' },
  });
  assert.equal(noAccountId, '<p><strong>@Carol</strong> Sounds good.</p>');
});

test('formatJiraReplyMarkdown trims outer blank lines and appends uploaded image markdown', () => {
  const md = [
    '',
    '  ',
    'Looks good overall:',
    '- Update retry backoff',
    '  - Keep 3 attempts',
    '1. Verify staging logs',
    '',
    '',
  ].join('\n');

  const formatted = formatJiraReplyMarkdown(md, [
    { filename: 'trace.png', url: 'https://acme.atlassian.net/secure/attachment/9/trace.png' },
    { filename: 'local-only.png' },
    { filename: 'bad.png', url: 'javascript:alert(1)' },
  ]);

  assert.equal(
    formatted,
    [
      'Looks good overall:',
      '- Update retry backoff',
      '  - Keep 3 attempts',
      '1. Verify staging logs',
      '',
      '![trace.png](https://acme.atlassian.net/secure/attachment/9/trace.png)',
      '![local-only.png](local-only.png)',
      '![bad.png](bad.png)',
    ].join('\n')
  );
});

test('extractAdoImagesFromHtml and formatAdoCommentBody extract images and emit data-remote-img placeholders', () => {
  const rawHtml = [
    '<!-- <img src="https://example.com/hidden.png" /> -->',
    '<script><img src="https://example.com/script.png" /></script>',
    '<p>See <a href="https://example.com/ref" data-sb-remote-img="ado-img-0">ref</a></p>',
    '<p><img src="https://dev.azure.com/org/_apis/wit/attachments/1?fileName=ui.png" alt="UI mockup" /></p>',
    '<p><img src="javascript:alert(1)" alt="bad" /><img src="https://dev.azure.com/org/_apis/wit/attachments/2?fileName=flow.png" /></p>',
  ].join('');

  const extracted = extractAdoImagesFromHtml(rawHtml);
  assert.deepEqual(extracted, [
    {
      token: 'ado-img-0',
      url: 'https://dev.azure.com/org/_apis/wit/attachments/1?fileName=ui.png',
      alt: 'UI mockup',
    },
    {
      token: 'ado-img-1',
      url: 'https://dev.azure.com/org/_apis/wit/attachments/2?fileName=flow.png',
      alt: 'flow.png',
    },
  ]);

  const formatted = formatAdoCommentBody(rawHtml);
  assert.deepEqual(formatted.images, extracted);
  assert.match(
    formatted.bodyHtml,
    /<a href="https:\/\/example\.com\/ref" target="_blank" rel="noopener noreferrer">ref<\/a>/
  );
  assert.match(
    formatted.bodyHtml,
    /<a href="https:\/\/dev\.azure\.com\/org\/_apis\/wit\/attachments\/1\?fileName=ui\.png" target="_blank" rel="noopener noreferrer" data-remote-img="ado-img-0">View image in Azure DevOps \(UI mockup\)<\/a>/
  );
  assert.match(
    formatted.bodyHtml,
    /<a href="https:\/\/dev\.azure\.com\/org\/_apis\/wit\/attachments\/2\?fileName=flow\.png" target="_blank" rel="noopener noreferrer" data-remote-img="ado-img-1">View image in Azure DevOps<\/a>/
  );
});

test('extractJiraImagesFromAdfOrMarkdown and formatJiraCommentBody handle ADF mediaSingle and Markdown images', () => {
  const adf = {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'mediaSingle',
        content: [{ type: 'media', attrs: { id: 'att-101', alt: 'trace.png', collection: 'jira-files' } }],
      },
      {
        type: 'mediaGroup',
        content: [{ type: 'media', attrs: { id: 'att-102', url: '/secure/attachment/102/err.png', collection: 'attachments' } }],
      },
    ],
  };

  const ticketUrl = 'https://acme.atlassian.net/browse/PAY-42';
  const adfImages = extractJiraImagesFromAdfOrMarkdown(adf, ticketUrl);
  assert.deepEqual(adfImages, [
    { token: 'jira-img-0', attachmentId: 'att-101', alt: 'trace.png' },
    {
      token: 'jira-img-1',
      url: 'https://acme.atlassian.net/secure/attachment/102/err.png',
      attachmentId: 'att-102',
      alt: 'attachments',
    },
  ]);

  const formattedAdf = formatJiraCommentBody(adf, ticketUrl);
  assert.deepEqual(formattedAdf.images, adfImages);
  assert.match(
    formattedAdf.bodyHtml,
    /<a href="https:\/\/acme\.atlassian\.net\/browse\/PAY-42" target="_blank" rel="noopener noreferrer" data-remote-img="jira-img-0">View attachment in Jira \(trace\.png\)<\/a>/
  );
  assert.match(
    formattedAdf.bodyHtml,
    /<a href="https:\/\/acme\.atlassian\.net\/secure\/attachment\/102\/err\.png" target="_blank" rel="noopener noreferrer" data-remote-img="jira-img-1">View attachment in Jira<\/a>/
  );

  const formattedAdfNoTicket = formatJiraCommentBody(adf);
  assert.match(formattedAdfNoTicket.bodyHtml, /<span data-remote-img="jira-img-0">View attachment in Jira \(trace\.png\)<\/span>/);

  const md = [
    '```md',
    '![ignored](https://acme.atlassian.net/ignored.png)',
    '```',
    'Ignore `![inline-code](https://acme.atlassian.net/code.png)` too.',
    '![diagram](https://acme.atlassian.net/secure/attachment/10/diagram.png)',
    '- ![bad](javascript:alert(1))',
    '- ![rel](/secure/attachment/11/rel.png)',
  ].join('\n');

  const mdImages = extractJiraImagesFromAdfOrMarkdown(md, ticketUrl);
  assert.deepEqual(mdImages, [
    {
      token: 'jira-img-0',
      url: 'https://acme.atlassian.net/secure/attachment/10/diagram.png',
      alt: 'diagram',
    },
    {
      token: 'jira-img-1',
      url: 'https://acme.atlassian.net/secure/attachment/11/rel.png',
      alt: 'rel',
    },
  ]);

  const formattedMd = formatJiraCommentBody(md, ticketUrl);
  assert.deepEqual(formattedMd.images, mdImages);
  assert.match(
    formattedMd.bodyHtml,
    /<a href="https:\/\/acme\.atlassian\.net\/secure\/attachment\/10\/diagram\.png" target="_blank" rel="noopener noreferrer" data-remote-img="jira-img-0">View attachment in Jira \(diagram\)<\/a>/
  );
  assert.match(
    formattedMd.bodyHtml,
    /<a href="https:\/\/acme\.atlassian\.net\/secure\/attachment\/11\/rel\.png" target="_blank" rel="noopener noreferrer" data-remote-img="jira-img-1">View attachment in Jira \(rel\)<\/a>/
  );
});
