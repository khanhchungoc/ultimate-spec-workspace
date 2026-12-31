import { expect, test } from '@playwright/test';
import { openFile, openFolder } from './webFolder';

const LINE = 'The password must be long enough.\n\n';
const LONG = `# Long\n\n${LINE.repeat(20)}## Rules\n\n![Pic](pic.svg)\n\n${LINE.repeat(20)}## Audit\n\nSee [short](short.md).\n`;
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#369"/></svg>';

test('@web a preview sheet: find, outline, copy path and closing the image viewer', async ({ page }) => {
  await openFolder(page, {
    'hub.md': '# Hub\n\nSee [the long one](long.md). password\n',
    'long.md': LONG,
    'short.md': '# Short\n\nOnly one heading.\n',
    'pic.svg': PIC,
  });
  await openFile(page, 'hub.md');
  const app = page.locator('#app');
  await app.getByRole('link', { name: 'the long one' }).click();
  const sheet = app.locator('.sb-link-modal');
  await expect(sheet).toContainText('Audit');
  const highlights = () => page.evaluate(() => [...(CSS as unknown as { highlights: Map<string, { size: number }> }).highlights].map(([name, h]) => `${name}:${h.size}`));

  // Find works inside the sheet, without replace, and Escape closes only the bar.
  await page.keyboard.press('Control+h');
  await expect(page.locator('.sb-find-bar:visible')).toHaveCount(0);
  await page.keyboard.press('Control+f');
  const bar = sheet.locator('.sb-find-bar');
  await page.keyboard.type('password');
  await expect(bar.locator('.sb-find-count')).toHaveText('1 of 40');
  await page.keyboard.press('Control+h');
  await expect(page.locator('.sb-find-replace-row:visible, .sb-find-toggle-replace:visible')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(sheet).toBeVisible();
  expect(await highlights()).toEqual([]);

  // Outline dots follow the headings of the shown file.
  await expect(sheet.locator('.sb-dots-rail i')).toHaveCount(3);

  await sheet.locator('.sb-link-modal-title').click();
  await expect(sheet.locator('.sb-link-modal-copied')).toHaveText('Copied');

  // The image viewer: a drag keeps it, a click beside the image closes it, the sheet stays.
  await sheet.locator('img.spec-inline-img').click();
  const viewer = page.locator('.sb-lightbox-backdrop');
  const box = (await viewer.locator('img').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(20, 300, { steps: 4 });
  await page.mouse.up();
  await expect(viewer).toHaveCount(1);
  await page.mouse.click(20, 600);
  await expect(viewer).toHaveCount(0);
  await expect(sheet).toBeVisible();

  // Another file in the sheet: the search goes away, and one heading gets no dots.
  await page.keyboard.press('Control+f');
  await page.keyboard.type('password');
  await sheet.getByRole('link', { name: 'short' }).click();
  await expect(sheet).toContainText('Only one heading.');
  await expect(bar).toBeHidden();
  await expect(sheet.locator('.sb-dots')).toBeHidden();
  expect(await highlights()).toEqual([]);

  // Closing the sheet with an open search leaves no marks on the page.
  await sheet.getByRole('button', { name: 'Back' }).click();
  await expect(sheet.locator('.sb-dots')).toBeVisible();
  await page.keyboard.press('Control+f');
  await sheet.getByRole('button', { name: 'Close preview' }).click();
  await expect(sheet).toHaveCount(0);
  expect(await highlights()).toEqual([]);
});
