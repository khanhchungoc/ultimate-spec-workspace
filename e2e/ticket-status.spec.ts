import { expect, test, type Page } from '@playwright/test';

const HOST = '#spec-editor-host';
const link = (n: number) => `jira: https://acme.atlassian.net/browse/PAY-${n}`;
const spec = (fields: string[], title: string) => `---\n${fields.join('\n')}\n---\n\n# ${title}\n`;
/** A long status, a short one, one that cannot be read, and a spec that names two tickets. */
const sample = {
  delayMs: 2500,
  files: {
    'specs/pay/epic.md': spec(['type: epic', 'id: EPIC-1', 'status: In Progress', link(1)], 'Payments'),
    'specs/pay/a/story.md': spec(['type: story', 'id: PAY-2', 'status: In Review', link(2)], 'Pay by card'),
    'specs/pay/b/story.md': spec(['type: story', 'id: PAY-3', 'status: Draft', link(3)], 'Send a receipt'),
    'specs/pay/c/story.md': spec(['type: story', 'id: PAY-4', 'status: Done', link(4), link(5).replace('jira', 'other')], 'Refund'),
  },
  statuses: {
    'PAY-1': { status: 'Done' },
    'PAY-2': { status: 'Waiting for the customer to confirm the amount and the date' },
    'PAY-3': { error: 'Sign in first.' },
  },
};

/** Where everything on the page is. What is inside the box of a ticket mark may change. */
const boxes = (page: Page) =>
  page.locator(`${HOST} .sb-bp`).evaluate((root) =>
    [...root.querySelectorAll('*')]
      .filter((el) => !el.closest('.sb-bp-ticket-slot > *, svg *'))
      .map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return `${el.tagName} ${el.getAttribute('class')} ${x} ${y} ${width} ${height}`;
      })
  );

test('the ticket statuses arrive without moving the board or the list', async ({ page }) => {
  await page.addInitScript((value) => Object.assign(window, { __TICKET_SAMPLE__: value }), sample);
  for (const view of ['board', 'list']) {
    await page.goto('/?tickets&home');
    await page.evaluate(() => (window as unknown as { __DEMO__: { openSpec(path: string): void } }).__DEMO__.openSpec('specs/pay/epic.md'));
    await page.locator(`${HOST} [data-bp-tab="${view}"]`).click();
    const marks = page.locator(`${HOST} .sb-bp-ticket-slot`);
    const labels = page.locator(`${HOST} .sb-bp-ticket[data-state="ok"]`);
    await expect(marks).toHaveCount(4);
    // The visuals and the description are read after the first draw.
    await page.waitForTimeout(500);
    await expect(labels).toHaveCount(0);
    const before = await boxes(page);
    await expect(labels).toHaveText(['Done', 'Waiting for the customer to confirm the amount and the date']);
    expect(await boxes(page)).toEqual(before);
  }
});
