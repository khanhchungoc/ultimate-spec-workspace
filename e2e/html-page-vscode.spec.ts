import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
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

/** Shows a page in the preview frame of a host page with the VS Code policy. */
async function showInVscodePage(page: Page, html: string): Promise<void> {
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
}

test('an HTML page shows its local files under the rules of the VS Code page', async ({ page }) => {
  const fileOf = (rel: string) => ASSET_PAGE[path.posix.join('pages', rel)];
  const html = await embedPageAssets(ASSET_PAGE['pages/report.html'], {
    size: async (rel) => fileOf(rel).length,
    read: async (rel) => new TextEncoder().encode(fileOf(rel)),
  });
  await showInVscodePage(page, html);
  await expect.poll(() => assetPageStates(page)).toEqual([ASSET_PAGE_LOADED]);
});

test('an HTML page that uses features the preview frame blocks still runs', async ({ page }) => {
  await showInVscodePage(
    page,
    `<!doctype html><html><head></head><body><p id="out"></p><script>
      const out = [];
      history.replaceState(null, '', '#1a'); out.push(location.hash);
      history.pushState(null, '', '?tab=2'); out.push(location.href);
      history.replaceState(null, '', '#1b'); out.push(location.href);
      localStorage.setItem('n', 1); localStorage.m = 2;
      out.push(localStorage.getItem('n') + localStorage.m, localStorage.getItem('none'), localStorage.length, sessionStorage.length);
      document.cookie = 'a=1'; out.push(document.cookie);
      document.getElementById('out').textContent = JSON.stringify(out);
    </script></body></html>`
  );
  await expect(page.frameLocator('iframe').locator('#out')).toHaveText(
    JSON.stringify(['#1a', 'about:srcdoc?tab=2', 'about:srcdoc?tab=2#1b', '12', null, 2, 0, ''])
  );
});
