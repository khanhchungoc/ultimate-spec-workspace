import { expect, test } from '@playwright/test';
import { openFile, openFolder, readFile } from './webFolder';

const DOC = '# Doc\n\nAlpha with [alpha link](rules.md) end.\n';

test('@web a link in the section being edited: click opens it, right click edits it', async ({ page }) => {
  await openFolder(page, { 'doc.md': DOC });
  await openFile(page, 'doc.md');
  const app = page.locator('#app');
  await app.locator('.sb-block', { hasText: 'Alpha with' }).click({ position: { x: 5, y: 8 } });
  const editing = app.locator('.sb-editing');
  await expect(editing).toBeVisible();
  const link = editing.getByRole('link');
  const sheet = app.locator('.sb-link-modal');

  await link.click();
  await expect(sheet).toContainText('Rule one.');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  // The typing goes back into the section, at the clicked spot.
  await page.keyboard.type('Q');
  await expect(link).toContainText('Q');

  await link.click({ button: 'right' });
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(true);
  await page.locator('.sb-actionbar [aria-label="Insert link"]').click();
  await expect(page.locator('.sb-link-url')).toHaveValue('rules.md');
  await page.locator('.sb-link-url').fill('other.md');
  await page.locator('.sb-link-apply').click();
  await app.locator('#sb-save-btn').click();
  await expect.poll(() => readFile(page, 'doc.md')).toContain('](other.md) end.');
});
