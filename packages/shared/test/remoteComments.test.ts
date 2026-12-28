import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAdoCommentBody,
  formatJiraCommentBody,
  formatRemoteCommentForChat,
  learnRemoteTrackerRule,
  parseRemoteTicketUrl,
  resolveSpecRemoteReference,
  type RemoteCommentItem,
  type RemoteTicketRef,
} from '../src/remoteComments.ts';

test('parseRemoteTicketUrl parses ADO edit, view, visualstudio, self-hosted, and query links', () => {
  const cloudEdit = parseRemoteTicketUrl('https://dev.azure.com/contoso/My%20Project/_workitems/edit/12345');
  assert.deepEqual(cloudEdit, {
    platform: 'ado',
    id: '12345',
    url: 'https://dev.azure.com/contoso/My%20Project/_workitems/edit/12345',
    orgUrl: 'https://dev.azure.com/contoso',
    project: 'My Project',
  });

  const cloudNoProj = parseRemoteTicketUrl('https://dev.azure.com/contoso/_workitems/view/1001');
  assert.deepEqual(cloudNoProj, {
    platform: 'ado',
    id: '1001',
    url: 'https://dev.azure.com/contoso/_workitems/edit/1001',
    orgUrl: 'https://dev.azure.com/contoso',
  });

  const vsCom = parseRemoteTicketUrl('https://contoso.visualstudio.com/Platform/_workitems/edit/555');
  assert.deepEqual(vsCom, {
    platform: 'ado',
    id: '555',
    url: 'https://contoso.visualstudio.com/Platform/_workitems/edit/555',
    orgUrl: 'https://contoso.visualstudio.com',
    project: 'Platform',
  });

  const selfHosted = parseRemoteTicketUrl('https://tfs.acme.local/tfs/DefaultCollection/Core%20API/_workitems/view/42');
  assert.deepEqual(selfHosted, {
    platform: 'ado',
    id: '42',
    url: 'https://tfs.acme.local/tfs/DefaultCollection/Core%20API/_workitems/edit/42',
    orgUrl: 'https://tfs.acme.local/tfs/DefaultCollection',
    project: 'Core API',
  });

  const boardLink = parseRemoteTicketUrl('https://dev.azure.com/contoso/App/_boards/board/t/Team/Stories?workitem=9876');
  assert.deepEqual(boardLink, {
    platform: 'ado',
    id: '9876',
    url: 'https://dev.azure.com/contoso/App/_workitems/edit/9876',
    orgUrl: 'https://dev.azure.com/contoso',
    project: 'App',
  });
});

test('parseRemoteTicketUrl parses Jira browse, issues, selectedIssue, and wrapped URLs', () => {
  const browse = parseRemoteTicketUrl('See [Spec ticket](https://acme.atlassian.net/browse/proj-123).');
  assert.deepEqual(browse, {
    platform: 'jira',
    id: 'PROJ-123',
    url: 'https://acme.atlassian.net/browse/PROJ-123',
    site: 'acme.atlassian.net',
  });

  const issues = parseRemoteTicketUrl('<https://jira.internal.corp:8443/issues/ENG_2-99>');
  assert.deepEqual(issues, {
    platform: 'jira',
    id: 'ENG_2-99',
    url: 'https://jira.internal.corp:8443/browse/ENG_2-99',
    site: 'jira.internal.corp',
  });

  const board = parseRemoteTicketUrl('"https://acme.atlassian.net/jira/software/projects/PAY/boards/7?selectedIssue=pay-88"');
  assert.deepEqual(board, {
    platform: 'jira',
    id: 'PAY-88',
    url: 'https://acme.atlassian.net/browse/PAY-88',
    site: 'acme.atlassian.net',
  });

  assert.equal(parseRemoteTicketUrl('https://github.com/org/repo/issues/123'), null);
  assert.equal(parseRemoteTicketUrl('not a url'), null);
});

test('resolveSpecRemoteReference excludes relation keys and follows priority order', () => {
  const content = [
    '---',
    'title: Checkout',
    'depends_on: https://acme.atlassian.net/browse/DEP-1',
    'parent-id: https://dev.azure.com/org/proj/_workitems/edit/111',
    'links:',
    '  related: https://acme.atlassian.net/browse/REL-2',
    '  blocked_by:',
    '    - https://acme.atlassian.net/browse/BLK-3',
    '  jira: https://acme.atlassian.net/browse/CHK-42',
    '---',
    '# Checkout',
    '**Ticket:** https://dev.azure.com/org/proj/_workitems/edit/999',
    '## Overview',
    'Body text',
  ].join('\n');

  const resolved = resolveSpecRemoteReference({ path: 'specs/checkout.md', content });
  assert.equal(resolved.kind, 'resolved');
  if (resolved.kind === 'resolved') {
    assert.equal(resolved.ref.platform, 'jira');
    assert.equal(resolved.ref.id, 'CHK-42');
    assert.equal(resolved.ref.source, 'frontmatter');
  }
});

test('resolveSpecRemoteReference handles ambiguity, preferredUrlField, headers, siblings, and platform filter', () => {
  const multiFrontmatter = [
    '---',
    'jira: https://acme.atlassian.net/browse/CHK-10',
    'ado: https://dev.azure.com/org/proj/_workitems/edit/200',
    '---',
    '# Spec',
  ].join('\n');

  const ambiguous = resolveSpecRemoteReference({ path: 'specs/a.md', content: multiFrontmatter });
  assert.equal(ambiguous.kind, 'ambiguous');
  if (ambiguous.kind === 'ambiguous') {
    assert.equal(ambiguous.candidates.length, 2);
  }

  const preferred = resolveSpecRemoteReference(
    { path: 'specs/a.md', content: multiFrontmatter },
    { preferredUrlField: 'ado' }
  );
  assert.equal(preferred.kind, 'resolved');
  if (preferred.kind === 'resolved') {
    assert.equal(preferred.ref.id, '200');
  }

  const filtered = resolveSpecRemoteReference(
    { path: 'specs/a.md', content: multiFrontmatter },
    { platform: 'jira' }
  );
  assert.equal(filtered.kind, 'resolved');
  if (filtered.kind === 'resolved') {
    assert.equal(filtered.ref.id, 'CHK-10');
  }

  const headerOnly = [
    '# Login Spec',
    '**Related:** https://acme.atlassian.net/browse/REL-1',
    '**ADO:** [AB#505](https://dev.azure.com/org/proj/_workitems/edit/505)',
    '## Details',
    'Ignore https://acme.atlassian.net/browse/BODY-99',
  ].join('\n');
  const fromHeader = resolveSpecRemoteReference({ path: 'specs/login.md', content: headerOnly });
  assert.equal(fromHeader.kind, 'resolved');
  if (fromHeader.kind === 'resolved') {
    assert.equal(fromHeader.ref.id, '505');
    assert.equal(fromHeader.ref.source, 'header');
  }

  const noRef = { path: 'specs/sub/spec.md', content: '# Empty\n## Overview\nNo link' };
  const fromSibling = resolveSpecRemoteReference({
    ...noRef,
    siblingFiles: [{ path: 'specs/sub/meta.md', content: 'Jira: https://acme.atlassian.net/browse/SIB-7' }],
  });
  assert.equal(fromSibling.kind, 'resolved');
  if (fromSibling.kind === 'resolved') {
    assert.equal(fromSibling.ref.id, 'SIB-7');
    assert.equal(fromSibling.ref.source, 'sibling');
  }
});

test('resolveSpecRemoteReference applies saved rules and handles disabled/unresolved states', () => {
  const disabled = resolveSpecRemoteReference(
    { path: 'a.md', content: '---\njira: https://acme.atlassian.net/browse/CHK-1\n---' },
    { platform: 'disabled' }
  );
  assert.deepEqual(disabled, { kind: 'unresolved' });

  const unresolvedSuggested = resolveSpecRemoteReference({
    path: 'specs/AB#777-auth.md',
    content: '# Auth flow\n## Scope\nText',
  });
  assert.deepEqual(unresolvedSuggested, { kind: 'unresolved', suggestedPlatform: 'ado' });

  const byRule = resolveSpecRemoteReference(
    { path: 'specs/feature.md', content: '---\nparent_id: 111\nplatform_id: 12345\n---\n# Feature' },
    {
      platform: 'ado',
      rule: {
        platform: 'ado',
        baseUrl: 'https://dev.azure.com/contoso/Core',
        matchKind: 'frontmatter',
        fieldKey: 'platform_id',
      },
    }
  );
  assert.equal(byRule.kind, 'resolved');
  if (byRule.kind === 'resolved') {
    assert.equal(byRule.ref.id, '12345');
    assert.equal(byRule.ref.url, 'https://dev.azure.com/contoso/Core/_workitems/edit/12345');
  }
});

test('learnRemoteTrackerRule learns rules across frontmatter, header, title, and filename and handles errors', () => {
  const adoUrl = 'https://dev.azure.com/contoso/My%20Proj/_workitems/edit/12345';
  const jiraUrl = 'https://acme.atlassian.net/browse/PAY-42';

  const invalid = learnRemoteTrackerRule({ path: 'a.md', content: '' }, 'https://example.com/nope');
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.reason, 'invalid_url');

  const wrongPlatform = learnRemoteTrackerRule({ path: 'a.md', content: '' }, jiraUrl, 'ado');
  assert.equal(wrongPlatform.ok, false);
  if (!wrongPlatform.ok) assert.equal(wrongPlatform.reason, 'wrong_platform');

  const fromFm = learnRemoteTrackerRule(
    { path: 'a.md', content: '---\nparent_id: 12345\nplatform_id: AB#12345\n---\n# Title' },
    adoUrl,
    'ado'
  );
  assert.equal(fromFm.ok, true);
  if (fromFm.ok) {
    assert.deepEqual(fromFm.rule, {
      platform: 'ado',
      baseUrl: 'https://dev.azure.com/contoso/My%20Proj',
      matchKind: 'frontmatter',
      fieldKey: 'platform_id',
    });
  }

  const fromHeader = learnRemoteTrackerRule(
    { path: 'a.md', content: 'Ticket: pay-42\n## Overview\nDetails' },
    jiraUrl,
    'jira'
  );
  assert.equal(fromHeader.ok, true);
  if (fromHeader.ok) {
    assert.deepEqual(fromHeader.rule, {
      platform: 'jira',
      baseUrl: 'https://acme.atlassian.net',
      matchKind: 'header',
      fieldKey: 'Ticket',
    });
  }

  const fromTitle = learnRemoteTrackerRule({ path: 'a.md', content: '# [PAY-42] Checkout\n## Body' }, jiraUrl);
  assert.equal(fromTitle.ok, true);
  if (fromTitle.ok) assert.equal(fromTitle.rule.matchKind, 'title');

  const fromPath = learnRemoteTrackerRule({ path: 'specs/12345/spec.md', content: '# Checkout' }, adoUrl);
  assert.equal(fromPath.ok, true);
  if (fromPath.ok) {
    assert.equal(fromPath.rule.matchKind, 'filename');
    const resolved = resolveSpecRemoteReference(
      { path: 'specs/999000/spec.md', content: '# Another' },
      { platform: 'ado', rule: fromPath.rule }
    );
    assert.equal(resolved.kind, 'resolved');
    if (resolved.kind === 'resolved') assert.equal(resolved.ref.id, '999000');
  }

  const noMatch = learnRemoteTrackerRule({ path: 'specs/other.md', content: '# Unrelated' }, jiraUrl);
  assert.equal(noMatch.ok, false);
  if (!noMatch.ok) assert.equal(noMatch.reason, 'no_match');
});

test('formatAdoCommentBody converts images to links, preserves safe HTML, and strips unsafe markup', () => {
  const html = [
    '<p>Please review <strong>section 2</strong>.</p>',
    '<ul><li>Item <em>one</em></li><li><a href="https://example.com" onclick="alert(1)">Ref</a></li></ul>',
    '<img src="https://dev.azure.com/org/_apis/wit/attachments/1?fileName=ui.png" alt="UI mockup" />',
    '<script>alert("xss")</script>',
    '<a href="javascript:alert(1)">bad</a>',
  ].join('');

  const formatted = formatAdoCommentBody(html);
  assert.match(formatted.bodyHtml, /<p>Please review <strong>section 2<\/strong>\.<\/p>/);
  assert.match(formatted.bodyHtml, /<a href="https:\/\/dev\.azure\.com\/org\/_apis\/wit\/attachments\/1\?fileName=ui\.png" target="_blank" rel="noopener noreferrer" data-remote-img="ado-img-0">View image in Azure DevOps \(UI mockup\)<\/a>/);
  assert.ok(!formatted.bodyHtml.includes('<script'));
  assert.ok(!formatted.bodyHtml.includes('onclick'));
  assert.ok(!formatted.bodyHtml.includes('javascript:'));
  assert.ok(formatted.bodyText.includes('View image in Azure DevOps (UI mockup)'));
  assert.ok(formatted.bodyText.includes('- Item one'));

  const plain = formatAdoCommentBody('First line\nSecond line\n\nNext paragraph');
  assert.equal(plain.bodyHtml, '<p>First line<br>Second line</p><p>Next paragraph</p>');
  assert.equal(plain.bodyText, 'First line\nSecond line\n\nNext paragraph');
});

test('formatJiraCommentBody handles ADF objects and Markdown/plain strings', () => {
  const adf = {
    type: 'doc',
    version: 1,
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Feedback' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'mention', attrs: { text: '@Alice' } },
          { type: 'text', text: ' check ' },
          { type: 'text', text: 'API', marks: [{ type: 'strong' }, { type: 'code' }] },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'docs', marks: [{ type: 'link', attrs: { href: 'https://example.com/docs' } }] },
        ],
      },
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fix retry' }] }] }],
      },
      { type: 'codeBlock', content: [{ type: 'text', text: 'const ok = true;' }] },
      { type: 'mediaSingle', content: [{ type: 'media', attrs: { id: 'm1', alt: 'trace.png' } }] },
    ],
  };

  const fromAdf = formatJiraCommentBody(adf, 'https://acme.atlassian.net/browse/PAY-42');
  assert.match(fromAdf.bodyHtml, /<h2>Feedback<\/h2>/);
  assert.match(fromAdf.bodyHtml, /<strong>@Alice<\/strong>/);
  assert.match(fromAdf.bodyHtml, /<code><strong>API<\/strong><\/code>/);
  assert.match(fromAdf.bodyHtml, /<a href="https:\/\/example\.com\/docs" target="_blank" rel="noopener noreferrer">docs<\/a>/);
  assert.match(fromAdf.bodyHtml, /<pre><code>const ok = true;<\/code><\/pre>/);
  assert.match(fromAdf.bodyHtml, /<a href="https:\/\/acme\.atlassian\.net\/browse\/PAY-42" target="_blank" rel="noopener noreferrer" data-remote-img="jira-img-0">View attachment in Jira \(trace\.png\)<\/a>/);
  assert.ok(fromAdf.bodyText.includes('@Alice check API docs'));
  assert.ok(fromAdf.bodyText.includes('- Fix retry'));

  const md = [
    '- **Bold** item with `code`',
    '+ Second bullet',
    '1. First step with *italic*',
    '![diagram](https://acme.atlassian.net/secure/attachment/10/diagram.png)',
  ].join('\n');
  const fromMd = formatJiraCommentBody(md);
  assert.match(fromMd.bodyHtml, /<ul><li><strong>Bold<\/strong> item with <code>code<\/code><\/li><li>Second bullet<\/li><\/ul>/);
  assert.match(fromMd.bodyHtml, /<ol><li>First step with <em>italic<\/em><\/li><\/ol>/);
  assert.match(fromMd.bodyHtml, /View attachment in Jira \(diagram\)/);
  assert.ok(fromMd.bodyText.includes('- Bold item with code'));
  assert.ok(fromMd.bodyText.includes('1. First step with italic'));
});

test('formatRemoteCommentForChat formats a clean Cite to AI snippet', () => {
  const ticket: RemoteTicketRef = {
    platform: 'ado',
    id: '12345',
    url: 'https://dev.azure.com/contoso/Core/_workitems/edit/12345',
    orgUrl: 'https://dev.azure.com/contoso',
    project: 'Core',
  };
  const comment: RemoteCommentItem = {
    id: 'c1',
    author: 'Alice',
    createdAt: '2026-12-28T09:00:00Z',
    bodyHtml: '<p>Update SLA</p>',
    bodyText: 'Update SLA\nInclude timeout case',
  };

  const snippet = formatRemoteCommentForChat('specs/auth/login.md', ticket, comment);
  assert.equal(
    snippet,
    [
      '@specs/auth/login.md',
      'Remote comment from Azure DevOps #12345 (https://dev.azure.com/contoso/Core/_workitems/edit/12345)',
      'Author: Alice | Date: 2026-12-28T09:00:00Z',
      '> Update SLA',
      '> Include timeout case',
    ].join('\n')
  );
});
