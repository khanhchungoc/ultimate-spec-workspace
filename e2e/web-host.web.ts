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
  'text.pdf': textPdf(0),
  'rotated.pdf': textPdf(90),
};

/** A one-page PDF with two lines of text. */
function textPdf(rotate: number): string {
  const content = 'BT /F1 20 Tf 20 60 Td (Hello PDF text) Tj 0 -30 Td (Second line) Tj ET';
  return (
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    `3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Rotate ${rotate}/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n` +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF'
  );
}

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

  test('File info shows the file details without an Outline', async ({ page }) => {
    await openFile(page, 'rules.md');
    await expect(page.locator('#app #sb-rp-pane-outline .sb-info-card')).toBeVisible();
    await expect(page.locator('#app #sb-rp-pane-outline').getByText('Outline', { exact: true })).toHaveCount(0);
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

  test('selects and copies PDF text that stays over the drawing when the panel changes width', async ({ page }) => {
    await openFile(page, 'text.pdf');
    const canvas = page.locator('#app .sb-pdf-canvas');
    const line = page.locator('#app .textLayer span', { hasText: 'Hello PDF text' });
    // The first line starts at 20 of 200 points from the left; its baseline is 40 of 100 points from the top.
    const expectOverDrawing = async () => {
      await expect
        .poll(async () => {
          const [c, l] = [(await canvas.boundingBox())!, (await line.boundingBox())!];
          const left = Math.abs((l.x - c.x) / c.width - 0.1);
          const baselineInside = l.y < c.y + c.height * 0.4 && l.y + l.height > c.y + c.height * 0.38;
          return left < 0.01 && baselineInside && Math.abs(l.height / c.height - 0.2) < 0.03;
        })
        .toBe(true);
    };
    await expectOverDrawing();
    await page.setViewportSize({ width: 800, height: 720 });
    await expectOverDrawing();

    const box = (await line.boundingBox())!;
    await page.mouse.move(box.x + 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('Hello PDF text');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.keyboard.press('Control+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Hello PDF text');
  });

  test('puts the text of a rotated PDF page over its drawing', async ({ page }) => {
    await openFile(page, 'rotated.pdf');
    const line = page.locator('#app .textLayer span', { hasText: 'Hello PDF text' });
    await expect(line).toBeVisible();
    const c = (await page.locator('#app .sb-pdf-canvas').boundingBox())!;
    const l = (await line.boundingBox())!;
    // Turned a quarter clockwise, the text runs down from 20 of 200 points, 60 of 100 points from the left.
    expect(l.height).toBeGreaterThan(l.width);
    expect((l.y - c.y) / c.height).toBeCloseTo(0.1, 1);
    expect(l.x).toBeLessThan(c.x + c.width * 0.62);
    expect(l.x + l.width).toBeGreaterThan(c.x + c.width * 0.6);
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
