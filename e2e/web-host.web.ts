import { expect, test, type Page } from '@playwright/test';

const FOLDER = 'web-e2e';
const FIXTURES: Record<string, string> = {
  'index.md': '# Index\n\nOpening paragraph.\n\nSee [the rules](rules.md).\n',
  'rules.md': '# Rules\n\nRule one.\n',
  'page.html':
    '<!doctype html><html><body><p id="out">before script</p>' +
    '<script>document.getElementById("out").textContent = "changed by script";</script></body></html>\n',
  'form.pdf':
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Size 4/Root 1 0 R>>\n%%EOF',
};

/** Fills a private browser folder (OPFS) and hands it to the app in place of the folder picker. */
async function openFolder(page: Page): Promise<void> {
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, files }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [name, text] of Object.entries(files)) {
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      }
    },
    { folder: FOLDER, files: FIXTURES }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();
}

/** The file's text in the folder, or null when there is no such file. */
function readFile(page: Page, name: string): Promise<string | null> {
  return page.evaluate(
    async ({ folder, name }) => {
      try {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        return await (await (await dir.getFileHandle(name)).getFile()).text();
      } catch (err) {
        if ((err as DOMException).name === 'NotFoundError') return null;
        // A save was replacing the file at this moment: callers poll, so they read it again.
        if ((err as DOMException).name === 'NotReadableError') return '(being saved)';
        throw err;
      }
    },
    { folder: FOLDER, name }
  );
}

async function openFile(page: Page, name: string): Promise<void> {
  // The address hash is how the web host opens a given file.
  await page.evaluate((file) => {
    location.hash = new URLSearchParams({ file }).toString();
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, name);
}

test.describe('@web web host', () => {
  let errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await openFolder(page);
  });

  test.afterEach(() => {
    expect(errors, `Unexpected page or console errors: ${errors.join('; ')}`).toEqual([]);
  });

  test('the Outline is at the top of File info and follows the open file', async ({ page }) => {
    const para = 'Text of the section.\n\n'.repeat(30);
    await page.evaluate(
      async ({ folder, text }) => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        const writable = await (await dir.getFileHandle('long.md', { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      },
      { folder: FOLDER, text: `# Long\n\n${para}## Middle\n\n${para}## End\n\n${para}` }
    );
    await openFile(page, 'long.md');
    const outline = page.locator('#app #sb-rp-pane-outline .sb-fb-outline');
    const middle = outline.getByRole('button', { name: 'Middle' });
    await middle.click();
    await expect(page.locator('#app .sb-doc h2', { hasText: 'Middle' })).toBeInViewport();
    // The highlight follows the scroll position.
    await page.locator('#app .sb-doc h2', { hasText: 'End' }).evaluate((el) => el.scrollIntoView());
    await expect(outline.getByRole('button', { name: 'End' })).toHaveAttribute('aria-current', 'location');

    // A file with one heading folds the section; the file details stay visible below it.
    await openFile(page, 'rules.md');
    await expect(outline.getByRole('button', { name: /Outline/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(outline.getByRole('button', { name: 'Middle' })).toHaveCount(0);
    await expect(page.locator('#app #sb-rp-pane-outline .sb-info-card')).toBeVisible();

    // A page without a right panel shows no outline.
    await openFile(page, 'page.html');
    await expect(page.locator('#app .sb-fb-outline')).toHaveCount(0);
  });

  test('the side panel is docked when wide, and covers the page until dismissed when narrow', async ({ page }) => {
    await openFile(page, 'rules.md');
    const panel = page.locator('#app #sb-right-panel');
    const button = page.locator('#app #sb-right-panel-btn');
    const doc = page.locator('#app #sb-doc');
    const box = async (target: typeof panel) => (await target.boundingBox())!;
    const pageWidth = () => page.evaluate(() => document.documentElement.clientWidth);

    // Wide, also on a large screen: no gap at the toolbar, the right edge or the bottom, and no covered text.
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: 720 });
      await expect(panel).toBeVisible();
      const [p, bar, d] = [await box(panel), await box(page.locator('#app .sb-toolbar')), await box(doc)];
      expect(Math.abs(p.y - (bar.y + bar.height))).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y + p.height - 720)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.x + p.width - (await pageWidth()))).toBeLessThanOrEqual(1);
      expect(d.x + d.width).toBeLessThanOrEqual(p.x + 1);
    }

    // Narrow: starts closed, and opening it does not squeeze the page.
    await page.setViewportSize({ width: 800, height: 720 });
    await expect(panel).toBeHidden();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    const closedWidth = (await box(doc)).width;
    await button.click();
    await expect(panel).toBeVisible();
    expect((await box(doc)).width).toBe(closedWidth);
    const p = await box(panel);
    expect(Math.abs(p.x + p.width - (await pageWidth()))).toBeLessThanOrEqual(1);

    // A press inside keeps it open. Esc closes it and returns the focus. A press on the page closes it.
    await panel.getByRole('tab', { name: 'Comments' }).click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
    await button.click();
    await expect(panel).toBeVisible();
    await doc.click({ position: { x: 60, y: 400 } });
    await expect(panel).toBeHidden();

    // Closing it in the narrow view did not close it in the wide view.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(panel).toBeVisible();
  });

  test('opens a folder and renders a spec', async ({ page }) => {
    await openFile(page, 'index.md');
    await expect(page.locator('#app .sb-doc h1')).toContainText('Index');
    await expect(page.locator('#app .sb-doc a', { hasText: 'the rules' })).toBeVisible();
  });

  test('saves an edit to the file', async ({ page }) => {
    await openFile(page, 'index.md');
    const paragraph = page.locator('#app .sb-block[data-block-type="paragraph"]').first();
    await paragraph.click();
    await expect(paragraph).toHaveClass(/sb-editing/);
    await page.keyboard.press('End');
    await page.keyboard.type(' SAVED');
    await page.keyboard.press('Control+s');
    await expect.poll(() => readFile(page, 'index.md')).toBe(FIXTURES['index.md'].replace('paragraph.', 'paragraph. SAVED'));
  });

  test('renames a file and updates links to it', async ({ page }) => {
    await openFile(page, 'index.md');
    await expect(page.locator('#app .sb-doc h1')).toContainText('Index');
    const row = page.locator('#app .sb-tree-item[data-open-path="rules.md"]').first();
    if (!(await row.isVisible())) await page.locator('#app .sb-drawer-toggle').first().click();
    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Rename/ }).click();
    const input = page.locator('#app .sb-fb-name-input');
    await input.fill('policy.md');
    await input.press('Enter');
    await page.locator('.sb-dialog').getByRole('button', { name: 'Update links', exact: true }).click();

    await expect.poll(() => readFile(page, 'index.md')).toBe(FIXTURES['index.md'].replace('(rules.md)', '(policy.md)'));
    await expect.poll(() => readFile(page, 'policy.md')).toBe(FIXTURES['rules.md']);
    await expect.poll(() => readFile(page, 'rules.md')).toBeNull();
  });

  test('shows a PDF page at full width, read by a worker the page started', async ({ page }) => {
    const workerUrls: string[] = [];
    page.on('worker', (worker) => workerUrls.push(worker.url()));
    await openFile(page, 'form.pdf');
    const canvas = page.locator('#app .sb-pdf-canvas');
    await expect(canvas).toBeVisible();
    const docWidth = (await page.locator('#app #sb-doc').boundingBox())!.width;
    expect((await canvas.boundingBox())!.width).toBeCloseTo(docWidth, 0);
    expect(workerUrls.filter((url) => url.startsWith('blob:'))).toHaveLength(1);
  });

  test('runs an HTML page’s own script in the preview', async ({ page }) => {
    await openFile(page, 'page.html');
    // The preview may nest frames, so look in every frame of the page.
    await expect
      .poll(async () => {
        const texts = await Promise.all(
          page.frames().slice(1).map((frame) => frame.locator('#out').textContent({ timeout: 500 }).catch(() => null))
        );
        return texts.find((text) => text !== null) ?? null;
      })
      .toBe('changed by script');
  });
});
