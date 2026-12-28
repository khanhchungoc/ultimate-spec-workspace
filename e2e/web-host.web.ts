import { expect, test, type Page } from '@playwright/test';
import { buildDocx } from './docxFixture';
import { ASSET_PAGE, ASSET_PAGE_LOADED, assetPageStates } from './htmlPageFixture';

const FOLDER = 'web-e2e';
const FIXTURES: Record<string, string> = {
  'index.md': '# Index\n\nOpening paragraph.\n\nSee [the rules](rules.md).\n',
  'flow.md': '# Flow\n\nText before.\n\n```mermaid\nflowchart LR\n  Web[Web app] --> API[Booking API]\n  API --> DB[Database]\n```\n\nText after.\n',
  'rules.md': '# Rules\n\nRule one.\n',
  'page.html':
    '<!doctype html><html><body><p id="out">before script</p>' +
    '<script>document.getElementById("out").textContent = "changed by script";</script></body></html>\n',
  'form.pdf':
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Size 4/Root 1 0 R>>\n%%EOF',
  'text.pdf': textPdf(0),
  'rotated.pdf': textPdf(90),
  'scan.pdf': scanPdf(),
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

/** A one-page PDF with one fax-coded picture, as scanners make them. Its left half is black. */
function scanPdf(): string {
  const picture = '2bcc3245fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc00400400>';
  const content = 'q 200 0 0 100 0 0 cm /Im1 Do Q';
  return (
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<</XObject<</Im1 5 0 R>>>>>>endobj\n' +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
    '5 0 obj<</Type/XObject/Subtype/Image/Width 400/Height 200/BitsPerComponent 1/ColorSpace/DeviceGray' +
    '/Filter[/ASCIIHexDecode/CCITTFaxDecode]/DecodeParms[null<</K -1/BlackIs1 true/Columns 400/Rows 200>>]' +
    `/Length ${picture.length}>>stream\n${picture}\nendstream endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF`
  );
}

/** Fills a private browser folder (OPFS) and hands it to the app in place of the folder picker. */
async function openFolder(page: Page, extra: Record<string, string> = {}): Promise<void> {
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, files }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [name, text] of Object.entries(files)) {
        const parts = name.split('/');
        let parent = dir;
        for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part, { create: true });
        // A name that ends with "/" is an empty folder.
        if (name.endsWith('/')) continue;
        const writable = await (await parent.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      }
    },
    { folder: FOLDER, files: { ...FIXTURES, ...extra } }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();
}

/** The file's text in the folder, or null when there is no such file. */
function readFile(page: Page, name: string): Promise<string | null> {
  return page.evaluate(
    async ({ folder, name }) => {
      try {
        const parts = name.split('/');
        let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
        return await (await (await dir.getFileHandle(parts[parts.length - 1])).getFile()).text();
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
      // Chromium reports the autofocus of a closed dialog inside a sandboxed diagram as an error.
      if (msg.type() === 'error' && !msg.text().startsWith('Blocked autofocusing')) errors.push(msg.text());
    });
    await openFolder(page);
  });

  test.afterEach(() => {
    expect(errors, `Unexpected page or console errors: ${errors.join('; ')}`).toEqual([]);
  });

  test('Cite to AI shows on a file, but not on the home page', async ({ page }) => {
    const cite = page.locator('#app #sb-review-btn');
    await expect(page.locator('#app .sb-home')).toBeVisible();
    await expect(cite).toBeHidden();
    await page.keyboard.press('Control+Shift+Q');
    await expect(page.locator('#app .sb-review-tray')).toHaveCount(0);
    await openFile(page, 'rules.md');
    await expect(cite).toBeVisible();
    await expect(cite).toHaveText('Cite to AI');
    await page.locator('#app #sb-nav-back').click();
    await expect(page.locator('#app .sb-home')).toBeVisible();
    await expect(cite).toBeHidden();
  });

  test('the open tabs list works with the keyboard only', async ({ page }) => {
    for (const name of ['index.md', 'rules.md', 'page.html']) {
      await openFile(page, name);
      await expect(page).toHaveURL(new RegExp(name));
    }
    await openFile(page, 'rules.md');
    const trigger = page.locator('#app #sb-open-tabs-btn');
    const menu = page.getByRole('menu', { name: 'Open tabs' });
    const tab = (name: string) => menu.locator('.sb-open-tab-row', { hasText: name }).locator('.sb-open-tab-btn');
    const focusedRow = () => page.evaluate(() => document.activeElement?.closest('.sb-open-tab-row')?.textContent ?? '');

    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect(tab('rules')).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');

    // Up and Down go from tab to tab, Right and Left to the close button and back.
    await page.keyboard.press('Home');
    const first = await focusedRow();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).toHaveAccessibleName(/^Close /);
    await page.keyboard.press('ArrowLeft');
    expect(await focusedRow()).toBe(first);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toHaveClass(/sb-open-tab-btn/);
    expect(await focusedRow()).not.toBe(first);

    // Closing a tab keeps the focus in the list.
    const count = await menu.locator('.sb-open-tab-row').count();
    await tab('index').focus();
    await page.keyboard.press('Delete');
    await expect(menu.locator('.sb-open-tab-row')).toHaveCount(count - 1);
    await expect(tab('index')).toHaveCount(0);
    await expect(menu.locator('.sb-open-tab-btn:focus')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    // Tab leaves the list and goes on in the toolbar.
    await page.keyboard.press('Enter');
    await expect(tab('rules')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.sb-toolbar')))).toBe(true);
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

  test('draws the picture of a scanned PDF page', async ({ page }) => {
    await openFile(page, 'scan.pdf');
    // One dot in each half of the drawing.
    await expect
      .poll(() =>
        page.locator('#app .sb-pdf-canvas').evaluate((el) => {
          const canvas = el as HTMLCanvasElement;
          const dot = (x: number) => canvas.getContext('2d')!.getImageData(canvas.width * x, canvas.height / 2, 1, 1).data[0];
          return [dot(0.25), dot(0.75)];
        })
      )
      .toEqual([0, 255]);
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

  test('an HTML page shows its local styles, pictures and scripts', async ({ page }) => {
    await page.evaluate(
      async ({ folder, files }) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        for (const [path, text] of Object.entries(files)) {
          const parts = path.split('/');
          let dir = root;
          for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
          const writable = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
          await writable.write(text);
          await writable.close();
        }
      },
      { folder: FOLDER, files: { ...ASSET_PAGE, 'specs/story.md': '# Story\n\n![Report](../pages/report.html)\n' } }
    );
    await openFile(page, 'pages/report.html');
    await expect.poll(() => assetPageStates(page)).toEqual([ASSET_PAGE_LOADED]);
    // The same page inside a spec in another folder.
    await openFile(page, 'specs/story.md');
    await expect(page.locator('#sb-doc .sb-diagram-page-iframe')).toBeVisible();
    await expect.poll(() => assetPageStates(page)).toEqual([ASSET_PAGE_LOADED]);
  });

  test('shows a diagram as part of the page, resizes it by its grip, and edits it over the whole window', async ({ page }) => {
    await openFile(page, 'flow.md');
    const card = page.locator('#sb-doc .sb-diagram-embed');
    const frame = card.locator('iframe');
    const node = card.frameLocator('iframe').getByText('Booking API').first();
    await expect(node).toBeVisible();
    const height = async () => Math.round((await frame.boundingBox())!.height);
    const start = await height();
    expect(start).toBeLessThan(220);

    // The grip shows only on hover, below the drawing, and the page does not move while it is dragged
    await page.mouse.move(5, 5);
    const grip = card.locator('.sb-diagram-resize-handle');
    const gripOpacity = () => grip.evaluate((el) => getComputedStyle(el, '::after').opacity);
    await expect.poll(gripOpacity).toBe('0');
    await card.hover();
    await expect.poll(gripOpacity).toBe('1');
    const box = (await grip.boundingBox())!;
    const frameBox = (await frame.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(frameBox.y + frameBox.height - 1);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 100, { steps: 4 });
    await page.mouse.up();
    expect(await height()).toBe(start + 100);
    await card.getByRole('button', { name: /^Fit/ }).click();
    expect(await height()).toBe(start);

    // The icon in a button shows the hand cursor too, not only the edge of the button
    for (const name of ['Edit diagram', 'Full screen']) {
      await expect(card.getByRole('button', { name }).locator('svg')).toHaveCSS('cursor', 'pointer');
    }

    // Zoom inside the page: a click wakes the diagram, Ctrl and the wheel zoom it
    const nodeWidth = async () => (await node.boundingBox())!.width;
    const before = await nodeWidth();
    await frame.click({ force: true, position: { x: 12, y: 12 } });
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    await expect.poll(nodeWidth).toBeGreaterThan(before);

    // Edit fills the window, Escape stays in the editor, and its own Save writes the file and keeps it open
    await card.getByRole('button', { name: 'Edit diagram' }).click();
    const viewport = page.viewportSize()!;
    await expect.poll(async () => (await card.boundingBox())!.width).toBe(viewport.width);
    await node.dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Rooms API');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await card.frameLocator('iframe').locator('#btn-save').click();
    await expect.poll(() => readFile(page, 'flow.md')).toContain('Rooms API');
    await expect(page.locator('#sb-doc .is-diagram-editing')).toBeVisible();
    await card.getByRole('button', { name: /^Done/ }).click();
    await expect(page.locator('#sb-doc .is-diagram-editing')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Edit diagram' })).toBeFocused();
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

    // Find reaches the pages: words split by Word, text boxes, and text on another page.
    await page.keyboard.press('Control+f');
    const find = page.locator('.sb-find-input');
    const count = page.locator('.sb-find-count');
    await find.fill('password');
    await expect(count).toHaveText('1 of 1');
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/docx-find.png` });
    await find.fill('boxed note');
    await expect(count).toHaveText('1 of 1');
    await find.fill('SRS');
    await expect(count).toHaveText('1 of 3');
    await find.fill('links');
    await expect(count).toHaveText('1 of 1');
    await expect(pages.nth(2).locator('p', { hasText: 'Links' })).toBeInViewport();
    await find.press('Escape');

    // The file cannot run a script.
    await expect(pages.nth(2).locator('a', { hasText: 'good' })).toHaveAttribute('href', 'https://example.com/');
    await expect(pages.nth(2).locator('a', { hasText: 'bad' })).not.toHaveAttribute('href');
  });
});

test('@web the address bar opens a folder from "…", and a pasted Markdown link with Enter', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Blocked autofocusing')) errors.push(msg.text());
  });
  const folders = [
    'product-requirements', 'authentication-and-identity', 'sign-up-and-onboarding-flows', 'regional-variants-europe',
    'business-account-verification', 'email-confirmation-journeys',
  ];
  const deep = `${folders.join('/')}/double-opt-in.md`;
  await openFolder(page, { [deep]: '# Double opt-in\n' });
  await openFile(page, deep);
  const bar = page.locator('#app .sb-addr-field');
  await expect(bar.locator('.sb-crumb-file')).toHaveText('double-opt-in.md');

  await bar.locator('.sb-crumb-more').click();
  await page.getByRole('menu', { name: 'Folders above' }).getByRole('menuitem', { name: folders[1] }).click();
  // The file list shows that folder, and the document stays.
  await expect(page.locator(`#app .sb-tree-item:has-text("${folders[2]}")`).first()).toBeVisible();
  await expect(page.locator('#app .sb-doc h1')).toContainText('Double opt-in');
  await expect(page.locator('#app .sb-addr-input')).not.toBeFocused();

  await page.keyboard.press('Control+l');
  await page.locator('#app .sb-addr-input').fill('[The rules](rules.md)');
  await page.keyboard.press('Enter');
  await expect(page.locator('#app .sb-doc h1')).toContainText('Rules');
  await expect(bar.locator('.sb-crumb-file')).toHaveText('rules.md');
  expect(errors).toEqual([]);
});

const GUIDE = '# Guide\n\nFirst paragraph.\n\n## Setup\n\nInstall it.\n\n## Usage\n\nRun it.\n';

/** Opens docs/guide.md, then the columns from the "docs" item of its path. */
async function openColumns(page: Page) {
  await openFolder(page, { 'docs/guide.md': GUIDE, 'docs/other.md': '# Other\n\n## Details\n\nText.\n', 'docs/empty/': '' });
  await openFile(page, 'docs/guide.md');
  await expect(page.locator('#app .sb-doc h1')).toContainText('Guide');
  await page.locator('#app .sb-addr-field .sb-crumb', { hasText: 'docs' }).click();
  const columns = page.locator('#app .sb-colb');
  await expect(columns).toBeVisible();
  return columns;
}

test('@web folder columns: a file opens behind them, a new file and a rename keep the place', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Blocked autofocusing')) errors.push(msg.text());
  });
  const columns = await openColumns(page);
  const row = (path: string) => columns.locator(`.sb-colb-row[data-open-path="${path}"], .sb-colb-row[data-toggle-dir="${path}"]`);
  const title = page.locator('#app .sb-doc h1');

  await row('docs/other.md').click();
  await expect(title).toContainText('Other');
  await expect(columns.locator('.sb-colb-heading')).toHaveText(['Other', 'Details']);

  await row('docs/empty').click();
  const empty = columns.locator('.sb-colb-col[data-dir-children="docs/empty"]');
  await expect(empty).toContainText('This folder is empty');
  await empty.click({ button: 'right', position: { x: 20, y: 150 } });
  await expect(page.getByRole('menuitem', { name: /New Folder/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Paste/ })).toBeVisible();
  await page.getByRole('menuitem', { name: /New File/ }).click();
  const input = columns.locator('.sb-fb-name-input');
  await input.fill('note.md');
  await input.press('Enter');
  await expect(row('docs/empty/note.md')).toBeVisible();
  await expect.poll(() => readFile(page, 'docs/empty/note.md')).not.toBeNull();

  await row('docs/empty').click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Rename/ }).click();
  await input.fill('filled');
  await input.press('Enter');
  await expect(row('docs/filled/note.md')).toBeVisible();
  await expect(row('docs/filled')).toHaveAttribute('aria-expanded', 'true');
  await expect(columns.locator('.sb-colb-title')).toHaveText('filled');

  await row('docs/guide.md').click();
  await expect(title).toContainText('Guide');
  await columns.locator('.sb-colb-heading', { hasText: 'Usage' }).click();
  await expect(columns).toHaveCount(0);
  await expect(page.locator('#app .sb-doc h2', { hasText: 'Usage' })).toBeInViewport();
  expect(errors).toEqual([]);
});

test('@web folder columns ask before they leave unsaved edits, and Cancel keeps the open file', async ({ page }) => {
  const columns = await openColumns(page);
  // The columns lie over the top of the page: edit first, then open them again.
  await page.keyboard.press('Escape');
  await expect(columns).toHaveCount(0);
  const paragraph = page.locator('#app .sb-block[data-block-type="paragraph"]').first();
  await paragraph.click();
  await expect(paragraph).toHaveClass(/sb-editing/);
  await page.keyboard.press('End');
  await page.keyboard.type(' UNSAVED');
  await page.locator('#app .sb-addr-field .sb-crumb', { hasText: 'docs' }).click();
  const guide = columns.locator('.sb-colb-row[data-open-path="docs/guide.md"]');
  const other = columns.locator('.sb-colb-row[data-open-path="docs/other.md"]');
  const dialog = page.getByRole('alertdialog', { name: 'Unsaved changes' });

  await other.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(columns).toBeVisible();
  await expect(guide).toHaveAttribute('aria-current', 'page');
  await expect(other).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#app .sb-doc')).toContainText('First paragraph. UNSAVED');

  await other.click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('#app .sb-doc h1')).toContainText('Other');
  await expect(other).toHaveAttribute('aria-current', 'page');
  await expect(columns).toBeVisible();
  expect(await readFile(page, 'docs/guide.md')).toBe(GUIDE);
});
