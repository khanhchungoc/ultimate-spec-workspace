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

    await page.locator('.sb-tree-item[data-spec-key=":all"]').click();
    await page.locator('.sb-tree-item[data-spec-key]', { hasText: 'Room Booking' }).locator('.sb-tree-item-label').click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room Booking');
    await page.locator('.sb-bp-full', { hasText: 'Check in to a booking' }).click();
    await expect(page.locator('#sb-doc')).toContainText('Acceptance Criteria');

    await page.goto('/demo/#file=.agent-artifacts/requirements/output/epic-01-room-booking/diagrams/book-a-room-flow.html');
    await page.reload();
    await expect(page.locator('#sb-doc iframe').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});

// One demo for each spec framework: its page, its README, its board and one card.
const demos = [
  { slug: 'bmad', card: 'Check in to a booking', opens: 'Tasks / Subtasks' },
  { slug: 'openspec', card: 'Add booking check in', opens: 'What Changes' },
  { slug: 'spec-kit', card: 'Check in to a booking', opens: 'Acceptance Scenarios' },
  { slug: 'kiro', card: 'Release no-show rooms', opens: 'User Story' },
  { slug: 'ai-dlc', lanes: ['visitor-check-in', 'kiosk'], card: 'Notify the host on arrival', opens: 'Acceptance criteria' },
  { slug: 'superpowers', card: 'Booking Check-in', opens: 'Goal' },
  { slug: 'gsd', lanes: ['Check in'], card: 'Release rooms without a check-in', opens: 'Add the scheduled release job' },
  { slug: 'backlog-md', card: 'Release no-show rooms', opens: 'Acceptance Criteria' },
];

test.describe('@web framework demos', () => {
  for (const { slug, lanes = [], card, opens } of demos) {
    test(`${slug}: README, board and one card`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(String(err)));
      await page.goto(`/demo/${slug}/`);
      await expect(page.locator('#sb-doc h1')).toContainText('RoomFlow as');
      await page.locator('.sb-tree-item[data-spec-key=":all"]').click();
      // These boards start with all their lanes closed.
      for (const lane of lanes) await page.locator('.sb-bp').getByText(lane, { exact: true }).click();
      await page.locator('.sb-bp-full', { hasText: card }).first().click();
      await expect(page.locator('#sb-doc')).toContainText(opens);
      expect(errors).toEqual([]);
    });
  }
});
