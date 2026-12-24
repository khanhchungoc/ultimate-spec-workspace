import { expect, test, type Page } from '@playwright/test';
import { buildDocx } from './docxFixture';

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

  test('shows a Word file as pages, with its layout and pictures', async ({ page }) => {
    const base64 = await buildDocx();
    await page.evaluate(
      async ({ folder, base64 }) => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        const writable = await (await dir.getFileHandle('srs.docx', { create: true })).createWritable();
        await writable.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
        await writable.close();
      },
      { folder: FOLDER, base64 }
    );
    await openFile(page, 'srs.docx');

    // The page break, saved twice as Word does, makes one new page. The landscape section makes one more.
    const pages = page.locator('.sb-docx-preview section.docx');
    await expect(pages).toHaveCount(3);
    const ratio = async (index: number) => {
      const box = (await pages.nth(index).boundingBox())!;
      return box.width / box.height;
    };
    expect(await ratio(0)).toBeCloseTo(210 / 297, 1);
    expect(await ratio(2)).toBeCloseTo(297 / 210, 1);

    // Each page has the header, with its own number at the right margin.
    for (const index of [0, 1, 2]) {
      await expect(pages.nth(index).locator('header')).toHaveText(`SRSPage ${index + 1} of 3`);
    }
    const header = pages.nth(0).locator('header p');
    const number = header.locator('span', { hasText: '3' }).last();
    const [headerBox, numberBox] = [(await header.boundingBox())!, (await number.boundingBox())!];
    expect(Math.abs(headerBox.x + headerBox.width - numberBox.x - numberBox.width)).toBeLessThan(4);

    // PNG, EMF, the EMF of an embedded object, two pictures in a group, and a TIFF with a note.
    const pictures = pages.nth(1).locator('img, image');
    await expect(pictures).toHaveCount(6);
    const sources = await pictures.evaluateAll((els) =>
      els.map((el) => (el.getAttribute('src') ?? el.getAttribute('href') ?? '').split(/[;,]/)[0])
    );
    expect(sources.sort()).toEqual([
      ...Array(3).fill('data:image/png'),
      ...Array(3).fill('data:image/svg+xml'),
    ]);
    const broken = await pages
      .locator('img')
      .evaluateAll((els) => els.filter((el) => !(el as HTMLImageElement).naturalWidth).length);
    expect(broken).toBe(0);
    await expect(pages.nth(1).getByAltText('Picture without a preview')).toHaveCount(1);

    // The file cannot run a script.
    await expect(pages.nth(2).locator('a', { hasText: 'good' })).toHaveAttribute('href', 'https://example.com/');
    await expect(pages.nth(2).locator('a', { hasText: 'bad' })).not.toHaveAttribute('href');
  });
});
