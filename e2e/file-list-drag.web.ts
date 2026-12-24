import { expect, test } from '@playwright/test';

test('@web dragging a file to the edge of the list, or past it, scrolls the list', async ({ page }) => {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('drag-e2e', { create: true });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('drag-e2e', { create: true });
    for (let i = 0; i < 60; i++) await dir.getFileHandle(`spec-${String(i).padStart(2, '0')}.md`, { create: true });
  });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();
  const list = page.locator('.sb-tree-wrap > .sb-tree');
  if (!(await list.isVisible())) await page.locator('#sb-drawer-btn').click();
  await expect(list.locator('.sb-tree-item')).toHaveCount(60);
  await expect(list.locator('.sb-tree-item').nth(2)).toBeVisible();
  const scrollTop = () => list.evaluate((el) => el.scrollTop);

  // `hover` waits until the list has stopped redrawing and moving.
  await list.locator('.sb-tree-item').nth(2).hover();
  const box = (await list.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 4 });
  const hold = (y: number) => async () => {
    await page.mouse.move(box.x + 80, y);
    await page.mouse.move(box.x + 81, y);
    return scrollTop();
  };
  await expect.poll(hold(box.y + box.height - 10)).toBeGreaterThan(200);
  // Above the list, over the search row.
  await expect.poll(hold(box.y - 12)).toBe(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});
