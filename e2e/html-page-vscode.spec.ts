import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { embedPageAssets } from '../packages/ui-core/src/diagrams/pageAssets.ts';
import { prepareSandboxedSrcdoc } from '../packages/ui-core/src/diagrams/htmlPreview.ts';
import { ASSET_PAGE, ASSET_PAGE_LOADED, assetPageStates } from './htmlPageFixture';

const NONCE = 'dGVzdA==';

/** The security policy that the VS Code host gives its page. Preview frames inside the page get it too. */
function vscodePolicy(): string {
  const source = fs.readFileSync(path.resolve(__dirname, '../packages/ide-ext/src/extension.ts'), 'utf8');
  const body = source.slice(source.indexOf('function getWebviewHtml('));
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(body)![1];
  const filled = policy.replaceAll('${webview.cspSource}', 'https://host.example').replaceAll('${nonce}', NONCE);
  expect(filled).not.toContain('${');
  return filled;
}

test('an HTML page shows its local files under the rules of the VS Code page', async ({ page }) => {
  const fileOf = (rel: string) => ASSET_PAGE[path.posix.join('pages', rel)];
  const html = await embedPageAssets(ASSET_PAGE['pages/report.html'], {
    size: async (rel) => fileOf(rel).length,
    read: async (rel) => new TextEncoder().encode(fileOf(rel)),
  });
  // The host document is only asked for its nonce.
  const doc = { querySelector: () => ({ nonce: NONCE, getAttribute: () => NONCE }) } as unknown as Document;
  const srcdoc = prepareSandboxedSrcdoc(html, { doc, allowScripts: true });

  // Needs a real address: Google Chrome crashes when a frame of a blank page gets its content.
  const address = 'https://vscode-page.example/';
  await page.route(address, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${vscodePolicy()}"></head>` +
        '<body><iframe sandbox="allow-scripts"></iframe></body></html>',
    })
  );
  await page.goto(address);
  await page.locator('iframe').evaluate((frame, text) => void ((frame as HTMLIFrameElement).srcdoc = text), srcdoc);
  await expect.poll(() => assetPageStates(page)).toEqual([ASSET_PAGE_LOADED]);
});
