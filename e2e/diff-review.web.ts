import { expect, test, type Page } from '@playwright/test';
import { FOLDER, openFile, openFolder, readFile } from './webFolder';

const OLD = '# Doc\n\nAlpha [rules link](rules.md) old words stay.\n\n- keep one\n- drop this bullet\n\n## End\n\nTail.\n';
const NEW =
  '# Doc\n\nAlpha [rules link](rules.md) new words stay.\n\n- keep one\n\n## Extra\n\nAdded paragraph here.\n\n- extra one\n- extra two\n\n## End\n\nTail.\n';

async function writeOutside(page: Page, text: string): Promise<void> {
  await page.evaluate(
    async ({ folder, text }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
      const writable = await (await dir.getFileHandle('doc.md')).createWritable();
      await writable.write(text);
      await writable.close();
      window.dispatchEvent(new Event('focus'));
    },
    { folder: FOLDER, text }
  );
}

test('@web outside changes: clicking and selecting keep them, and one bullet is restored alone', async ({ page }) => {
  page.setDefaultTimeout(5000);
  await openFolder(page, { 'doc.md': OLD });
  await openFile(page, 'doc.md');
  const app = page.locator('#app');
  const doc = app.locator('#sb-doc');
  // The setting is inside a closed part of the settings menu: press it without opening the menu.
  await app.locator('[data-diff-flag="on"]').dispatchEvent('click');
  // The first reviewed copy is taken a moment after the setting turns on.
  await page.waitForTimeout(2000);
  await writeOutside(page, NEW);
  const changes = doc.locator('.sb-diff-line.is-changed');
  await expect(changes.first()).toBeVisible();
  const total = await changes.count();
  // Highlighted blocks count as lines of the file, so no filler lines appear between them.
  await expect(doc.locator('.sb-blank-line')).toHaveCount(0);

  await doc.locator('del', { hasText: 'old' }).click();
  await doc.locator('.sb-diff-line.is-del', { hasText: 'drop this' }).click();
  await expect(doc.locator('.sb-editing')).toHaveCount(0);
  await expect(changes).toHaveCount(total);

  const added = doc.locator('ins', { hasText: 'Added paragraph' });
  const box = (await added.boundingBox())!;
  await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2);
  await expect(doc.locator('.sb-editing')).toBeVisible();
  await page.keyboard.type('Q');
  await expect(doc.locator('.sb-editing')).toHaveText('Added paragraph here.Q');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(doc.locator('.sb-editing')).toHaveCount(0);
  await expect(changes).toHaveCount(total);

  // Selecting text, and the format shortcut on it, accept and change nothing.
  const words = (await doc.locator('ins', { hasText: 'extra one' }).boundingBox())!;
  await page.mouse.move(words.x + 2, words.y + words.height / 2);
  await page.mouse.down();
  await page.mouse.move(words.x + words.width - 2, words.y + words.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()!.toString())).toContain('xtra');
  await page.keyboard.press('Control+b');
  await expect(doc.locator('.sb-editing')).toHaveCount(0);
  await expect(changes).toHaveCount(total);
  expect(await readFile(page, 'doc.md')).toBe(NEW);

  const bullet = doc.locator('li', { hasText: 'extra two' });
  await bullet.hover();
  await bullet.locator('[data-diff-item-act="reject"]').click();
  await expect.poll(() => readFile(page, 'doc.md')).toBe(NEW.replace('- extra two\n', ''));
});
