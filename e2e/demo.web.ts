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
    await page.locator('.sb-bp-cover', { hasText: 'Check in to a booking' }).click();
    await expect(page.getByRole('dialog')).toContainText('Acceptance Criteria');

    await page.goto('/demo/#file=.agent-artifacts/requirements/output/epic-01-room-booking/diagrams/book-a-room-flow.html');
    await page.reload();
    await expect(page.locator('#sb-doc iframe').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('@web demo: another page fades in, also from and to Home, but not the first page or the same one', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.id === 'sb-doc') document.documentElement.dataset.fades = String(Number(document.documentElement.dataset.fades ?? 0) + 1);
      return animate.call(this, frames, options);
    };
  });
  const fades = () => page.evaluate(() => Number(document.documentElement.dataset.fades ?? 0));
  await page.goto('/demo/');
  const doc = page.locator('#sb-doc');
  await expect(doc).toContainText('Welcome to the RoomFlow demo');
  expect(await fades()).toBe(0);

  await page.getByRole('button', { name: /home/i }).first().click();
  await expect(doc.locator('.sb-home-sheet').first()).toBeVisible();
  expect(await fades()).toBe(1);
  await doc.locator('.sb-home-sheet').first().click();
  await expect(doc).toContainText('Acceptance Criteria');
  expect(await fades()).toBe(2);

  await page.locator('.sb-tree-item[data-open-path="README.md"]').first().click();
  await expect(doc).toContainText('Welcome to the RoomFlow demo');
  expect(await fades()).toBe(3);
  await page.locator('.sb-tree-item[data-open-path="README.md"]').first().click();
  await page.waitForTimeout(300);
  expect(await fades()).toBe(3);

  // The board is one page, but each item on it counts as another one.
  const spec = (name: string) => page.locator('.sb-tree-item[data-spec-key]', { hasText: name }).locator('.sb-tree-item-label').first();
  await spec('Room Booking').click();
  await expect(page.locator('.sb-bp h1')).toContainText('Room Booking');
  expect(await fades()).toBe(4);
  await spec('Visitor Check-in').click();
  await expect(page.locator('.sb-bp h1')).toContainText('Visitor Check-in');
  expect(await fades()).toBe(5);
  await spec('Visitor Check-in').click();
  await page.waitForTimeout(300);
  expect(await fades()).toBe(5);
  await page.locator('#sb-nav-back').click();
  await expect(page.locator('.sb-bp h1')).toContainText('Room Booking');
  expect(await fades()).toBe(6);
});

test('@web demo: a folder in the file list slides open and closed', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.classList.contains('sb-tree-children')) document.documentElement.dataset.slides = String(Number(document.documentElement.dataset.slides ?? 0) + 1);
      return animate.call(this, frames, options);
    };
  });
  const slides = () => page.evaluate(() => Number(document.documentElement.dataset.slides ?? 0));
  await page.goto('/demo/');
  const row = page.locator('.sb-tree-dir[data-toggle-dir=".agent-artifacts"]');
  const children = page.locator('.sb-tree-children[data-dir-children=".agent-artifacts"]');
  await row.click();
  await expect(children).toBeVisible();
  expect(await slides()).toBe(1);
  await row.click();
  await expect(children).toHaveCount(0);
  expect(await slides()).toBe(2);
});

test('@web demo: the stories inside a board card slide open and closed', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.classList.contains('sb-bp-fold')) document.documentElement.dataset.slides = String(Number(document.documentElement.dataset.slides ?? 0) + 1);
      return animate.call(this, frames, options);
    };
  });
  const slides = () => page.evaluate(() => Number(document.documentElement.dataset.slides ?? 0));
  await page.goto('/demo/');
  await page.locator('.sb-tree-item[data-spec-key=":all"]').click();
  const card = page.locator('.sb-bp-card', { hasText: 'Room Booking' });
  const button = card.getByRole('button', { name: /stories in Room Booking/ });
  await button.click();
  await expect(card.locator('.sb-bp-fold')).toContainText('Search available rooms');
  expect(await slides()).toBe(1);
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(card.locator('.sb-bp-fold')).toHaveCount(0);
  expect(await slides()).toBe(2);
  await expect(button).toBeFocused();
  // A second press during the motion counts.
  await button.click();
  await button.dispatchEvent('click');
  await button.dispatchEvent('click');
  await page.waitForTimeout(400);
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(card.locator('.sb-bp-fold')).toBeVisible();
});

// One demo for each spec framework: its page, its README, its board and one card.
const demos = [
  { slug: 'bmad', card: 'Check in to a booking', opens: 'Verification' },
  { slug: 'openspec', card: 'Add booking check in', opens: 'What Changes' },
  { slug: 'spec-kit', card: 'Check in to a booking', opens: 'Acceptance Scenarios' },
  { slug: 'kiro', card: 'Release no-show rooms', opens: 'User Story' },
  { slug: 'ai-dlc', card: 'Notify the host on arrival', opens: 'Acceptance Criteria' },
  { slug: 'superpowers', card: 'Booking Check-in', opens: 'Goal' },
  { slug: 'gsd', card: 'Release rooms without a check-in', opens: 'Add the scheduled release job' },
  { slug: 'backlog-md', card: 'Release no-show rooms', opens: 'Acceptance Criteria' },
];

test.describe('@web framework demos', () => {
  for (const { slug, card, opens } of demos) {
    test(`${slug}: README, board and one card`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(String(err)));
      await page.goto(`/demo/${slug}/`);
      await expect(page.locator('#sb-doc h1')).toContainText('RoomFlow as');
      await page.locator('.sb-tree-item[data-spec-key=":all"]').click();
      await expect(page.locator('.sb-bp-card').first()).toBeVisible();
      // The stories are inside the parent cards. The list opens all of them.
      await page.getByRole('button', { name: 'List', exact: true }).click();
      await page.getByRole('button', { name: 'Board options' }).click();
      const expand = page.getByRole('menuitem', { name: 'Expand all', exact: true });
      if (await expand.count()) await expand.click();
      else await page.keyboard.press('Escape');
      await page.locator('.sb-bp-list .sb-bp-name', { hasText: card }).first().click();
      await expect(page.getByRole('dialog')).toContainText(opens);
      expect(errors).toEqual([]);
    });
  }
});
