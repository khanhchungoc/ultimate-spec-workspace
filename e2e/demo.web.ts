import { expect, test } from '@playwright/test';

// The public demo page: no folder access, no storage, sample files only.
test.describe('@web demo', () => {
  test('opens the sample files, their board, and a diagram', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto('/');
    await page.getByRole('link', { name: 'Try the demo with sample specs' }).click();
    await expect(page).toHaveURL(/\/demo\//);
    await expect(page.locator('#sb-doc')).toContainText('Welcome to the RoomFlow demo');
    await page.getByRole('heading', { name: 'Use it with your own files' }).scrollIntoViewIfNeeded();
    await expect(page.locator('#sb-doc svg[aria-roledescription], #sb-doc iframe').first()).toBeVisible();

    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    await page.locator('.sb-tree-item[data-spec-key]', { hasText: 'Room Booking' }).locator('.sb-tree-item-label').click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room Booking');
    await page.locator('.sb-bp-cover', { hasText: 'Check in to a booking' }).click();
    await expect(page.locator('#sb-doc')).toContainText('Acceptance Criteria');

    await page.goto('/demo/#file=requirements/output/epic-01-room-booking/diagrams/book-a-room-flow.html');
    await page.reload();
    await expect(page.locator('#sb-doc iframe').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
